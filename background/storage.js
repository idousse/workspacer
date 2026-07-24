// Persistence layer. Window IDs are NOT stable across browser restarts —
// Chrome's session restore recreates windows but assigns them brand new
// IDs, and there is no way for an extension to tag a window with a
// persistent identity that survives a restart. So everything keyed by
// windowId here (mainWindowId, backgroundWindowId) is treated as a
// volatile, session-scoped cache. workspaceId (a uuid) is the only stable
// identity. See background/index.js onStartup for how this gets reset.

const STORAGE_KEY = "workspacerState";
// Prior storage key, from before the extension was renamed to Workspacer.
// read() falls back to it so an existing install's workspaces survive the
// rename; the first write() moves everything onto the new key.
const LEGACY_STORAGE_KEY = "vividWorkspacesState";

// Curated default set, not an exhaustive emoji table — keeps the picker
// small and scannable instead of dumping hundreds of options on the user.
const DEFAULT_EMOJIS = [
  "❤️", "✨", "😊", "🎁", "😂",
  "🎉", "👍", "✅", "⭐", "👉",
  "😉", "🥰", "👀", "🤔", "😢",
  "🥳", "💵", "✈️", "📚", "🧠"
];

const FALLBACK_ICON = "💼"; // used for workspaces created before icons existed

function uuid() {
  return crypto.randomUUID();
}

/**
 * {
 *   mainWindowId: number | null,
 *   activeWorkspaceId: string | null,
 *   order: string[],
 *   customEmojis: string[],   // user-added emojis, shown alongside DEFAULT_EMOJIS in the picker
 *   workspaces: {
 *     [id]: { id, title, icon: string, backgroundWindowId: number | null, createdAt }
 *   }
 * }
 */
function emptyState() {
  return { mainWindowId: null, activeWorkspaceId: null, order: [], customEmojis: [], workspaces: {} };
}

async function read() {
  const result = await chrome.storage.local.get([STORAGE_KEY, LEGACY_STORAGE_KEY]);
  // Prefer the current key; fall back to the pre-rename key so existing
  // installs keep their workspaces. write() always persists to STORAGE_KEY,
  // so this legacy fallback naturally stops mattering after the first save.
  const state = result[STORAGE_KEY] || result[LEGACY_STORAGE_KEY] || emptyState();
  // Backfill fields that didn't exist in older saved state (e.g.
  // customEmojis predates the emoji-icon feature) so callers never have to
  // null-check them.
  if (!state.customEmojis) state.customEmojis = [];
  return state;
}

async function write(state) {
  await chrome.storage.local.set({ [STORAGE_KEY]: state });
}

// mutate() does read -> modify -> write. If two callers run this
// concurrently (e.g. a rapid double-click, or a window-closed event firing
// mid-switch), the second one can read state from before the first one's
// write landed, then overwrite it — a classic lost-update race that
// silently corrupts the workspace list. queueMutation forces every
// mutate() call to wait for the previous one to fully finish before it
// starts its own read, so they're never interleaved.
let queue = Promise.resolve();

function queueMutation(fn) {
  const result = queue.then(fn);
  // Keep the chain alive even if this mutation throws, so one failure
  // doesn't permanently jam every mutation after it.
  queue = result.catch(() => {});
  return result;
}

/** Read-modify-write helper so callers never have to remember to persist. */
async function mutate(mutator) {
  return queueMutation(async () => {
    const state = await read();
    const result = mutator(state);
    await write(state);
    return result !== undefined ? result : state;
  });
}

export const Storage = {
  DEFAULT_EMOJIS,
  FALLBACK_ICON,
  uuid,
  emptyState,
  read,
  write,
  mutate
};

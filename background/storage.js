// Persistence layer. Window IDs are NOT stable across browser restarts —
// Chrome's session restore recreates windows but assigns them brand new
// IDs, and there is no way for an extension to tag a window with a
// persistent identity that survives a restart. So everything keyed by
// windowId here (mainWindowId, backgroundWindowId) is treated as a
// volatile, session-scoped cache. workspaceId (a uuid) is the only stable
// identity. See background/index.js onStartup for how this gets reset.

const STORAGE_KEY = "vividWorkspacesState";

const COLORS = [
  "#1a73e8", "#1e8e3e", "#d93025", "#f9ab00",
  "#9334e6", "#d01884", "#007b83", "#fa903e"
];

function uuid() {
  return crypto.randomUUID();
}

/**
 * {
 *   mainWindowId: number | null,
 *   activeWorkspaceId: string | null,
 *   order: string[],
 *   workspaces: {
 *     [id]: { id, title, color, backgroundWindowId: number | null, createdAt }
 *   }
 * }
 */
function emptyState() {
  return { mainWindowId: null, activeWorkspaceId: null, order: [], workspaces: {} };
}

async function read() {
  const result = await chrome.storage.local.get(STORAGE_KEY);
  return result[STORAGE_KEY] || emptyState();
}

async function write(state) {
  await chrome.storage.local.set({ [STORAGE_KEY]: state });
}

/** Read-modify-write helper so callers never have to remember to persist. */
async function mutate(mutator) {
  const state = await read();
  const result = mutator(state);
  await write(state);
  return result !== undefined ? result : state;
}

export const Storage = {
  COLORS,
  uuid,
  emptyState,
  read,
  write,
  mutate
};

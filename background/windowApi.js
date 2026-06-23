// Thin wrapper around chrome.windows / chrome.tabs calls. Centralizes
// error handling so one failed call (e.g. a window the user closed by hand)
// doesn't throw out of an event listener and take down the worker.

async function safeCall(fn, fallback = null) {
  try {
    return await fn();
  } catch (err) {
    console.error("[VividWorkspaces]", err.message);
    return fallback;
  }
}

// Like safeCall, but for calls whose whole job is to ask "does this still
// exist?" — Chrome's only way to answer "no" is to throw ("No window with
// id: X"). That's an expected, anticipated result, not a failure, so it
// shouldn't be logged at error severity; it would otherwise look like a
// bug every time a workspace's window has simply been closed.
async function safeProbe(fn, fallback = null) {
  try {
    return await fn();
  } catch {
    return fallback;
  }
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export const WindowApi = {
  async windowExists(windowId) {
    if (windowId == null) return false;
    const win = await safeProbe(() => chrome.windows.get(windowId));
    return win != null;
  },

  async getWindow(windowId) {
    if (windowId == null) return null;
    return safeProbe(() => chrome.windows.get(windowId));
  },

  /**
   * Normal (non-popup/devtools) windows, excluding incognito ones.
   * windowTypes:["normal"] alone isn't enough — Chrome marks incognito
   * windows as type "normal" too, just with incognito:true. If an
   * incognito window got picked as the managed "main" window, every
   * workspace switch would try to move tabs across the incognito/regular
   * boundary, which Chrome flatly refuses — those moves would silently
   * fail via safeCall, leaving things in a broken half-state.
   */
  async getAllNormalWindows() {
    const windows = await safeCall(() => chrome.windows.getAll({ windowTypes: ["normal"] }), []);
    return windows.filter((w) => !w.incognito);
  },

  async tabsInWindow(windowId, query = {}) {
    return safeCall(() => chrome.tabs.query({ windowId, ...query }), []);
  },

  /**
   * Create a new window seeded with a single existing tab, then minimize
   * it. Done as two separate calls, with a short delay between them, on
   * purpose: passing state:"minimized" directly into windows.create()
   * alongside tabId is unreliable across Chrome/Brave versions (silently
   * ignored, or applied to the wrong window, on some platforms) — there's
   * a known Chromium timing issue where minimizing a window immediately
   * after creation can race the window's own initialization. The delay
   * gives the new window time to fully materialize before we touch its
   * state, which avoids that race.
   */
  async createWindowFromTab(tabId) {
    const win = await safeCall(() => chrome.windows.create({ tabId, focused: false }));
    if (!win) return null;
    await delay(60);
    await safeCall(() => chrome.windows.update(win.id, { state: "minimized" }));
    return win;
  },

  async moveTabs(tabIds, windowId) {
    if (!tabIds || tabIds.length === 0) return;
    return safeCall(() => chrome.tabs.move(tabIds, { windowId, index: -1 }));
  },

  async removeWindow(windowId) {
    return safeCall(() => chrome.windows.remove(windowId));
  },

  async focusWindow(windowId) {
    return safeCall(() => chrome.windows.update(windowId, { focused: true, state: "normal" }));
  },

  async minimizeWindow(windowId) {
    return safeCall(() => chrome.windows.update(windowId, { state: "minimized" }));
  },

  async setAutoDiscardable(tabId, autoDiscardable) {
    return safeCall(() => chrome.tabs.update(tabId, { autoDiscardable }));
  },

  async activateTab(tabId) {
    return safeCall(() => chrome.tabs.update(tabId, { active: true }));
  },

  async createTab(windowId) {
    return safeCall(() => chrome.tabs.create({ windowId, active: false }));
  },

  async getTab(tabId) {
    return safeCall(() => chrome.tabs.get(tabId));
  }
};

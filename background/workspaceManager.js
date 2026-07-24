// Core workspace logic. A workspace is 1 real Chrome window. Exactly one
// window — mainWindowId — is ever visible/focused; that window's tabs ARE
// the active workspace's tabs. Every other workspace's tabs live in their
// own minimized window. Switching workspaces means physically moving tabs
// between these windows with chrome.tabs.move(), which never reloads a
// tab — it keeps the same tab object, just relocates it. That's what makes
// a paused YouTube video stay paused at the same timestamp across a switch.
//
// Pinned tabs are excluded from all of this: they never move, they just
// stay in whichever window they already are (almost always main), visible
// regardless of active workspace — same behavior as Chrome itself gives
// pinned tabs.

import { Storage } from "./storage.js";
import { WindowApi } from "./windowApi.js";

function notifyPanel(message) {
  // The panel may not be open; sendMessage rejects with "Could not
  // establish connection" in that case, which is expected, not an error.
  chrome.runtime.sendMessage(message).catch(() => {});
}

function isAudible(tab) {
  return Boolean(tab.audible) && !tab.mutedInfo?.muted;
}

/** Pick the first palette emoji not already in use by an existing workspace, cycling if they're all taken. */
function pickIcon(state, palette) {
  const used = Object.values(state.workspaces).map((w) => w.icon);
  return palette.find((e) => !used.includes(e)) || palette[state.order.length % palette.length];
}

export const WorkspaceManager = {
  /**
   * First-run / post-restart bootstrap. Window IDs from the previous
   * session are dead, so we cannot trust any backgroundWindowId or
   * mainWindowId in storage — Chrome's session restore brings windows back
   * but they get new IDs and the extension has no way to tag a window with
   * a persistent identity. We deliberately reset to a single "Main"
   * workspace wrapping whatever the active window's current tabs are.
   * Other workspaces survive in storage as metadata (title/color) but with
   * backgroundWindowId cleared — they show up as "empty" in the panel and
   * get a fresh window the next time the user assigns tabs to them or
   * switches to them.
   */
  async bootstrap() {
    const windows = await WindowApi.getAllNormalWindows();
    const focused = windows.find((w) => w.focused) || windows[0];
    if (!focused) {
      // Either no windows at all, or the only open windows are incognito
      // (deliberately excluded — see getAllNormalWindows). Nothing to
      // manage until a regular window exists; bootstrap() runs again on
      // the next onInstalled/onStartup.
      console.warn("[VividWorkspaces] bootstrap: no eligible (non-incognito) window found, skipping");
      return;
    }

    const prior = await Storage.read();

    await Storage.mutate((state) => {
      state.mainWindowId = focused.id;
      for (const id of Object.keys(state.workspaces)) {
        state.workspaces[id].backgroundWindowId = null;
      }
      if (state.order.length === 0) {
        const id = Storage.uuid();
        state.workspaces[id] = {
          id,
          title: "Main",
          icon: Storage.DEFAULT_EMOJIS[0],
          backgroundWindowId: null,
          createdAt: Date.now()
        };
        state.order.push(id);
        state.activeWorkspaceId = id;
      } else {
        // Keep existing workspace list/order/colors, just point "active"
        // at whichever one was active before (now living in the live
        // main window), or fall back to the first one.
        state.activeWorkspaceId = prior.activeWorkspaceId && state.workspaces[prior.activeWorkspaceId]
          ? prior.activeWorkspaceId
          : state.order[0];
      }
    });

    // Protect every tab currently in main from being discarded — they
    // represent the (only) active workspace right now.
    const tabs = await WindowApi.tabsInWindow(focused.id);
    for (const tab of tabs) {
      await WindowApi.setAutoDiscardable(tab.id, false);
    }

    notifyPanel({ type: "workspaces-changed" });
  },

  async getState() {
    return Storage.read();
  },

  /**
   * Create a workspace. If fromCurrentTabs is true, the given tabIds
   * (assumed to currently be in the main window) are physically moved out
   * into the new workspace's background window — they leave the visible
   * tab strip immediately. Otherwise the workspace starts empty and gets
   * its window lazily, the first time it's switched to or a tab is
   * dropped on it.
   */
  async createWorkspace({ title, icon, tabIds } = {}) {
    const state = await Storage.read();
    const id = Storage.uuid();
    const palette = [...Storage.DEFAULT_EMOJIS, ...state.customEmojis];
    const pickedIcon = icon || pickIcon(state, palette);

    let backgroundWindowId = null;
    if (tabIds && tabIds.length > 0) {
      const [first, ...rest] = tabIds;
      const win = await WindowApi.createWindowFromTab(first);
      if (win) {
        backgroundWindowId = win.id;
        await WindowApi.moveTabs(rest, win.id);
      }
    }

    await Storage.mutate((s) => {
      s.workspaces[id] = {
        id,
        title: title || "New Workspace",
        icon: pickedIcon,
        backgroundWindowId,
        createdAt: Date.now()
      };
      s.order.push(id);
    });

    notifyPanel({ type: "workspaces-changed" });
    return id;
  },

  /**
   * Adopt a window the user already has open (one they made with Cmd/Ctrl+N,
   * not something this extension created) as a brand-new workspace. Unlike
   * createWorkspace, there's no tab-moving for the new workspace's own
   * content — the window itself simply BECOMES the new main window, so its
   * tabs never move and never reload. The previously-active workspace's
   * tabs get evacuated out of the old main window into their own
   * background window first, exactly like a normal switchWorkspace.
   */
  async adoptWindowAsWorkspace(windowId, title) {
    const win = await WindowApi.getWindow(windowId);
    if (!win) {
      console.warn("[VividWorkspaces] adoptWindowAsWorkspace: window not found", windowId);
      return false;
    }
    if (win.incognito) {
      console.warn("[VividWorkspaces] adoptWindowAsWorkspace: refusing to adopt an incognito window");
      return false;
    }

    const state = await Storage.read();
    if (windowId === state.mainWindowId) {
      console.warn("[VividWorkspaces] adoptWindowAsWorkspace: window is already the active workspace");
      return false;
    }
    const alreadyTracked = Object.values(state.workspaces).some((w) => w.backgroundWindowId === windowId);
    if (alreadyTracked) {
      console.warn("[VividWorkspaces] adoptWindowAsWorkspace: window already belongs to a workspace");
      return false;
    }

    const outgoingId = state.activeWorkspaceId;
    let outgoingWindowId = null;

    // Evacuate the current main window's tabs (if any) before repointing
    // mainWindowId — same reasoning as switchWorkspace: never let a window
    // hit zero tabs, and never lose the outgoing workspace's content.
    if (outgoingId && await WindowApi.windowExists(state.mainWindowId)) {
      const oldTabs = await WindowApi.tabsInWindow(state.mainWindowId, { pinned: false });
      const oldTabIds = oldTabs.map((t) => t.id);
      if (oldTabIds.length > 0) {
        const [first, ...rest] = oldTabIds;
        const evacWin = await WindowApi.createWindowFromTab(first);
        if (!evacWin) {
          console.error("[VividWorkspaces] adoptWindowAsWorkspace: failed to evacuate current workspace's tabs, aborting adopt");
          return false;
        }
        outgoingWindowId = evacWin.id;
        await WindowApi.moveTabs(rest, evacWin.id);
        for (const tabId of oldTabIds) {
          await WindowApi.setAutoDiscardable(tabId, true);
        }
      }
    }

    const newId = Storage.uuid();
    const palette = [...Storage.DEFAULT_EMOJIS, ...state.customEmojis];
    const pickedIcon = pickIcon(state, palette);

    const newTabs = await WindowApi.tabsInWindow(windowId, { pinned: false });
    for (const tab of newTabs) {
      await WindowApi.setAutoDiscardable(tab.id, false);
    }

    await Storage.mutate((s) => {
      if (outgoingId && s.workspaces[outgoingId]) {
        s.workspaces[outgoingId].backgroundWindowId = outgoingWindowId;
      }
      s.workspaces[newId] = {
        id: newId,
        title: title || "New Workspace",
        icon: pickedIcon,
        backgroundWindowId: null,
        createdAt: Date.now()
      };
      s.order.push(newId);
      s.mainWindowId = windowId;
      s.activeWorkspaceId = newId;
    });

    await WindowApi.focusWindow(windowId);
    notifyPanel({ type: "workspaces-changed" });
    return true;
  },

  /**
   * Merge an unmanaged window (one the user opened by hand) INTO an
   * existing workspace, rather than making it its own new workspace.
   * Three cases, all reload-free:
   *   - target is the active workspace: move the window's tabs into the
   *     visible main window; the now-empty source window closes itself.
   *   - target is inactive but already has a background window: move the
   *     tabs into that background window; the source window closes itself.
   *   - target is inactive and empty (no background window yet): don't move
   *     any tabs at all — just adopt the whole source window as that
   *     workspace's background window and minimize it.
   * Unlike the rest of the extension, this moves ALL tabs including pinned
   * ones, because "add this window" means the whole window's contents —
   * and leaving pinned tabs behind would keep the source window open.
   */
  async addWindowToWorkspace(windowId, targetWorkspaceId) {
    const win = await WindowApi.getWindow(windowId);
    if (!win) {
      console.warn("[VividWorkspaces] addWindowToWorkspace: window not found", windowId);
      return false;
    }
    if (win.incognito) {
      console.warn("[VividWorkspaces] addWindowToWorkspace: refusing an incognito window");
      return false;
    }

    const state = await Storage.read();
    const target = state.workspaces[targetWorkspaceId];
    if (!target) {
      console.warn("[VividWorkspaces] addWindowToWorkspace: unknown workspace", targetWorkspaceId);
      return false;
    }
    if (windowId === state.mainWindowId) {
      console.warn("[VividWorkspaces] addWindowToWorkspace: window is already the active workspace's window");
      return false;
    }
    if (Object.values(state.workspaces).some((w) => w.backgroundWindowId === windowId)) {
      console.warn("[VividWorkspaces] addWindowToWorkspace: window already belongs to a workspace");
      return false;
    }

    if (targetWorkspaceId === state.activeWorkspaceId) {
      if (!(await WindowApi.windowExists(state.mainWindowId))) {
        console.error("[VividWorkspaces] addWindowToWorkspace: active workspace's main window missing, aborting");
        return false;
      }
      const tabs = await WindowApi.tabsInWindow(windowId);
      const tabIds = tabs.map((t) => t.id);
      await WindowApi.moveTabs(tabIds, state.mainWindowId);
      for (const id of tabIds) await WindowApi.setAutoDiscardable(id, false);
      await WindowApi.focusWindow(state.mainWindowId);
    } else if (target.backgroundWindowId && await WindowApi.windowExists(target.backgroundWindowId)) {
      const tabs = await WindowApi.tabsInWindow(windowId);
      const tabIds = tabs.map((t) => t.id);
      await WindowApi.moveTabs(tabIds, target.backgroundWindowId);
      for (const id of tabIds) await WindowApi.setAutoDiscardable(id, true);
    } else {
      // Adopt the whole window as this empty workspace's background window.
      const tabs = await WindowApi.tabsInWindow(windowId);
      for (const tab of tabs) await WindowApi.setAutoDiscardable(tab.id, true);
      await WindowApi.minimizeWindow(windowId);
      await Storage.mutate((s) => { s.workspaces[targetWorkspaceId].backgroundWindowId = windowId; });
    }

    notifyPanel({ type: "workspaces-changed" });
    return true;
  },

  /**
   * Switch the active workspace. Order matters here: we bring the target
   * workspace's tabs (or a fresh blank tab, if it's empty) INTO main
   * first, while the outgoing tabs are still sitting there as a buffer —
   * only once main has the new content do we evacuate the old tabs out.
   * Doing it in the opposite order (evacuate, then refill) can transiently
   * drop the main window to zero tabs, which Chrome/Brave does not allow —
   * a window can never have zero tabs, so the browser reacts by minimizing
   * or otherwise hiding the window out from under us. That was the bug:
   * switching to an empty workspace made the entire window disappear.
   */
  async switchWorkspace(targetId) {
    const state = await Storage.read();
    if (!state.workspaces[targetId]) {
      console.warn("[VividWorkspaces] switchWorkspace: unknown workspace", targetId);
      return false;
    }
    if (targetId === state.activeWorkspaceId) {
      await WindowApi.focusWindow(state.mainWindowId);
      return true;
    }
    if (!(await WindowApi.windowExists(state.mainWindowId))) {
      console.error("[VividWorkspaces] switchWorkspace: main window missing, run bootstrap");
      return false;
    }

    const outgoingId = state.activeWorkspaceId;
    const oldTabs = await WindowApi.tabsInWindow(state.mainWindowId, { pinned: false });
    const oldTabIds = oldTabs.map((t) => t.id);

    // 1. Bring the target workspace's content into main FIRST, while the
    // outgoing tabs are still present (so main's tab count never hits 0).
    const target = state.workspaces[targetId];
    let targetTabIds = [];
    if (target.backgroundWindowId && await WindowApi.windowExists(target.backgroundWindowId)) {
      const tabs = await WindowApi.tabsInWindow(target.backgroundWindowId);
      targetTabIds = tabs.map((t) => t.id);
      await WindowApi.moveTabs(targetTabIds, state.mainWindowId);
      await WindowApi.removeWindow(target.backgroundWindowId);
    } else {
      // Empty workspace — give it one fresh tab so main isn't left blank.
      const newTab = await WindowApi.createTab(state.mainWindowId);
      if (!newTab) {
        console.error("[VividWorkspaces] switchWorkspace: failed to create blank tab for empty workspace, aborting switch");
        return false;
      }
      targetTabIds = [newTab.id];
    }

    // 2. Now evacuate the outgoing tabs out of main into their own window.
    // If this fails, we leave the target's tabs merged into main alongside
    // the outgoing ones rather than risk hiding the window — a visible
    // window with extra tabs is a far better failure mode than a hidden one.
    let outgoingWindowId = null;
    if (outgoingId && oldTabIds.length > 0) {
      const [first, ...rest] = oldTabIds;
      const win = await WindowApi.createWindowFromTab(first);
      if (!win) {
        console.error("[VividWorkspaces] switchWorkspace: failed to create evacuation window, aborting switch (target tabs remain merged into main)");
        return false;
      }
      outgoingWindowId = win.id;
      await WindowApi.moveTabs(rest, win.id);
      for (const tabId of oldTabIds) {
        // No longer the visible workspace — let Chrome reclaim memory
        // from it under pressure if needed.
        await WindowApi.setAutoDiscardable(tabId, true);
      }
    }

    for (const tabId of targetTabIds) {
      await WindowApi.setAutoDiscardable(tabId, false);
      await WindowApi.activateTab(tabId);
    }

    await Storage.mutate((s) => {
      if (outgoingId && s.workspaces[outgoingId]) {
        s.workspaces[outgoingId].backgroundWindowId = outgoingWindowId;
      }
      s.workspaces[targetId].backgroundWindowId = null;
      s.activeWorkspaceId = targetId;
    });

    await WindowApi.focusWindow(state.mainWindowId);
    notifyPanel({ type: "workspaces-changed" });
    return true;
  },

  async renameWorkspace(workspaceId, title) {
    const state = await Storage.read();
    if (!state.workspaces[workspaceId]) return false;
    await Storage.mutate((s) => { s.workspaces[workspaceId].title = title; });
    notifyPanel({ type: "workspaces-changed" });
    return true;
  },

  async setWorkspaceIcon(workspaceId, icon) {
    const state = await Storage.read();
    if (!state.workspaces[workspaceId]) return false;
    await Storage.mutate((s) => { s.workspaces[workspaceId].icon = icon; });
    notifyPanel({ type: "workspaces-changed" });
    return true;
  },

  /** Add a user-supplied emoji to the picker palette (deduped against the default set and existing custom ones). */
  async addCustomEmoji(emoji) {
    if (!emoji) return false;
    const state = await Storage.read();
    if (Storage.DEFAULT_EMOJIS.includes(emoji) || state.customEmojis.includes(emoji)) {
      return true; // already available, nothing to do
    }
    await Storage.mutate((s) => { s.customEmojis.push(emoji); });
    notifyPanel({ type: "workspaces-changed" });
    return true;
  },

  /**
   * Delete a workspace. The active workspace cannot be deleted directly —
   * its tabs are what's currently visible in main, and deleting "the thing
   * you're looking at" has no sane default, so the caller must switch away
   * first. Inactive workspaces: closeTabs=true closes the background
   * window (and its tabs) outright; otherwise its tabs are merged into the
   * currently active workspace's main window before the entry is dropped.
   */
  async deleteWorkspace(workspaceId, { closeTabs = false } = {}) {
    const state = await Storage.read();
    const ws = state.workspaces[workspaceId];
    if (!ws) return false;
    if (workspaceId === state.activeWorkspaceId) {
      console.warn("[VividWorkspaces] cannot delete the active workspace; switch away first");
      return false;
    }

    if (ws.backgroundWindowId && await WindowApi.windowExists(ws.backgroundWindowId)) {
      if (closeTabs) {
        await WindowApi.removeWindow(ws.backgroundWindowId);
      } else {
        const tabs = await WindowApi.tabsInWindow(ws.backgroundWindowId);
        await WindowApi.moveTabs(tabs.map((t) => t.id), state.mainWindowId);
        await WindowApi.removeWindow(ws.backgroundWindowId);
      }
    }

    await Storage.mutate((s) => {
      delete s.workspaces[workspaceId];
      s.order = s.order.filter((id) => id !== workspaceId);
    });
    notifyPanel({ type: "workspaces-changed" });
    return true;
  },

  /**
   * Move one tab into a different workspace, creating its window if
   * needed. Same zero-tab hazard as switchWorkspace applies here: if the
   * tab being moved is currently the last unpinned tab in main, moving it
   * straight out would drop main to 0 tabs and Chrome would react by
   * hiding/minimizing the window. So if that's about to happen, we create
   * a blank buffer tab in main FIRST, before evacuating the one being moved.
   */
  async moveTabToWorkspace(tabId, targetWorkspaceId) {
    const state = await Storage.read();
    const target = state.workspaces[targetWorkspaceId];
    if (!target) {
      console.warn("[VividWorkspaces] moveTabToWorkspace: unknown workspace", targetWorkspaceId);
      return false;
    }
    if (targetWorkspaceId === state.activeWorkspaceId) {
      await WindowApi.moveTabs([tabId], state.mainWindowId);
      notifyPanel({ type: "workspaces-changed" });
      return true;
    }

    const tab = await WindowApi.getTab(tabId);
    if (!tab) {
      console.warn("[VividWorkspaces] moveTabToWorkspace: tab not found", tabId);
      return false;
    }

    if (tab.windowId === state.mainWindowId) {
      const mainTabs = await WindowApi.tabsInWindow(state.mainWindowId, { pinned: false });
      if (mainTabs.length <= 1) {
        const buffer = await WindowApi.createTab(state.mainWindowId);
        if (!buffer) {
          console.error("[VividWorkspaces] moveTabToWorkspace: failed to create buffer tab, aborting move");
          return false;
        }
      }
    }

    if (target.backgroundWindowId && await WindowApi.windowExists(target.backgroundWindowId)) {
      await WindowApi.moveTabs([tabId], target.backgroundWindowId);
    } else {
      const win = await WindowApi.createWindowFromTab(tabId);
      if (!win) {
        console.error("[VividWorkspaces] moveTabToWorkspace: failed to create target window, aborting move");
        return false;
      }
      await Storage.mutate((s) => { s.workspaces[targetWorkspaceId].backgroundWindowId = win.id; });
    }
    notifyPanel({ type: "workspaces-changed" });
    return true;
  },

  /**
   * Snapshot for the panel: every workspace with its tab list (title,
   * favicon, url) pulled live from its window — works whether that window
   * is main (active) or minimized (inactive), since chrome.tabs.query
   * doesn't care about window visibility. requestingWindowId (the window
   * the popup was opened from) lets the panel offer "adopt this window as
   * a workspace" when that window isn't part of the system at all — not
   * main, not any workspace's background window.
   */
  async getSnapshot(requestingWindowId) {
    const state = await Storage.read();
    const workspaces = [];
    for (const id of state.order) {
      const ws = state.workspaces[id];
      if (!ws) continue;
      const windowId = id === state.activeWorkspaceId ? state.mainWindowId : ws.backgroundWindowId;
      const alive = await WindowApi.windowExists(windowId);
      const tabs = alive ? await WindowApi.tabsInWindow(windowId, { pinned: false }) : [];
      workspaces.push({
        id: ws.id,
        title: ws.title,
        icon: ws.icon || Storage.FALLBACK_ICON, // workspaces created before icons existed
        active: id === state.activeWorkspaceId,
        empty: !alive,
        // tab.audible alone is misleading: Chrome sets it true whenever a
        // tab is producing sound at the OS/media level, even if that tab
        // is actually muted (tab.mutedInfo.muted) — e.g. autoplaying ads
        // Brave's shields silence, or a background tab muted by the site
        // itself. Without the mutedInfo check, the icon lights up for
        // sound the user can't actually hear. Require both: producing
        // sound AND not muted.
        audible: tabs.some(isAudible),
        tabs: tabs.map((t) => ({ id: t.id, title: t.title, url: t.url, favIconUrl: t.favIconUrl, audible: isAudible(t) }))
      });
    }

    let unmanagedWindowId = null;
    if (requestingWindowId != null && requestingWindowId !== state.mainWindowId) {
      const isBackgroundWindow = Object.values(state.workspaces).some((w) => w.backgroundWindowId === requestingWindowId);
      if (!isBackgroundWindow) {
        const win = await WindowApi.getWindow(requestingWindowId);
        if (win && !win.incognito) unmanagedWindowId = requestingWindowId;
      }
    }

    return {
      activeWorkspaceId: state.activeWorkspaceId,
      mainWindowId: state.mainWindowId,
      workspaces,
      unmanagedWindowId,
      emojiPalette: [...Storage.DEFAULT_EMOJIS, ...state.customEmojis]
    };
  },

  /**
   * Recovery for when the main window itself gets closed. Promote a
   * surviving workspace window to be the new main (so its tabs become
   * visible again), or fall back to any other open normal window with no
   * workspace assigned (limbo, until the user switches).
   */
  async handleMainWindowClosed() {
    const state = await Storage.read();
    for (const id of state.order) {
      const ws = state.workspaces[id];
      if (ws.backgroundWindowId && await WindowApi.windowExists(ws.backgroundWindowId)) {
        const newMain = ws.backgroundWindowId;
        await WindowApi.focusWindow(newMain);
        await Storage.mutate((s) => {
          s.mainWindowId = newMain;
          s.activeWorkspaceId = id;
          s.workspaces[id].backgroundWindowId = null;
        });
        notifyPanel({ type: "workspaces-changed" });
        return;
      }
    }
    const windows = await WindowApi.getAllNormalWindows();
    if (windows.length > 0) {
      await Storage.mutate((s) => {
        s.mainWindowId = windows[0].id;
        s.activeWorkspaceId = null;
      });
      notifyPanel({ type: "workspaces-changed" });
    }
  },

  /** A background window the user closed by hand — its tabs are gone with it. */
  async handleBackgroundWindowClosed(windowId) {
    const state = await Storage.read();
    const ws = Object.values(state.workspaces).find((w) => w.backgroundWindowId === windowId);
    if (!ws) return;
    await Storage.mutate((s) => { s.workspaces[ws.id].backgroundWindowId = null; });
    notifyPanel({ type: "workspaces-changed" });
  }
};

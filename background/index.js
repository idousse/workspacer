// Service worker entry point. Wires Chrome events to WorkspaceManager and
// handles request/response messaging from the popup.
//
// No chrome.action.onClicked listener here: manifest.json sets a
// default_popup, and Chrome never fires onClicked when a popup is defined.
// It just opens the popup instead. That's the click handler.

import { WorkspaceManager } from "./workspaceManager.js";
import { Storage } from "./storage.js";

chrome.runtime.onInstalled.addListener((details) => {
  WorkspaceManager.bootstrap();
  // On a genuinely fresh install (not an update or a browser refresh), open
  // the welcome page once. It explains the two behaviors that otherwise
  // look like bugs: extra windows in the OS switcher, and workspaces
  // regrouping after a browser restart.
  if (details.reason === "install") {
    chrome.tabs.create({ url: chrome.runtime.getURL("welcome/welcome.html") });
  }
});

chrome.runtime.onStartup.addListener(() => {
  WorkspaceManager.bootstrap();
});

chrome.windows.onRemoved.addListener(async (windowId) => {
  const state = await Storage.read();
  if (windowId === state.mainWindowId) {
    await WorkspaceManager.handleMainWindowClosed();
  } else {
    await WorkspaceManager.handleBackgroundWindowClosed(windowId);
  }
});

chrome.commands.onCommand.addListener(async (command) => {
  if (command !== "switch-workspace-next" && command !== "switch-workspace-prev") return;
  const snapshot = await WorkspaceManager.getSnapshot();
  const ids = snapshot.workspaces.map((w) => w.id);
  if (ids.length === 0) return;
  const currentIndex = ids.indexOf(snapshot.activeWorkspaceId);
  const delta = command === "switch-workspace-next" ? 1 : -1;
  const nextIndex = (currentIndex + delta + ids.length) % ids.length;
  await WorkspaceManager.switchWorkspace(ids[nextIndex]);
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  handleMessage(message)
    .then(sendResponse)
    .catch((err) => sendResponse({ error: err.message }));
  return true; // keep the message channel open for the async response
});

async function handleMessage(message) {
  const { type, payload } = message;

  switch (type) {
    case "get-snapshot":
      return WorkspaceManager.getSnapshot(payload?.windowId);
    case "create-workspace":
      return { id: await WorkspaceManager.createWorkspace(payload) };
    case "adopt-window":
      return { ok: await WorkspaceManager.adoptWindowAsWorkspace(payload.windowId, payload.title) };
    case "add-window-to-workspace":
      return { ok: await WorkspaceManager.addWindowToWorkspace(payload.windowId, payload.workspaceId) };
    case "switch-workspace":
      return { ok: await WorkspaceManager.switchWorkspace(payload.workspaceId) };
    case "rename-workspace":
      return { ok: await WorkspaceManager.renameWorkspace(payload.workspaceId, payload.title) };
    case "set-workspace-icon":
      return { ok: await WorkspaceManager.setWorkspaceIcon(payload.workspaceId, payload.icon) };
    case "add-custom-emoji":
      return { ok: await WorkspaceManager.addCustomEmoji(payload.emoji) };
    case "delete-workspace":
      return { ok: await WorkspaceManager.deleteWorkspace(payload.workspaceId, payload) };
    case "move-tab-to-workspace":
      return { ok: await WorkspaceManager.moveTabToWorkspace(payload.tabId, payload.workspaceId) };
    default:
      throw new Error(`Unknown message type: ${type}`);
  }
}

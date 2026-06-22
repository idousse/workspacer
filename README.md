# Vivid Workspaces

True Vivaldi-style workspaces for Chrome/Brave, using real Chrome windows
instead of tab groups. Switching workspaces moves tabs between windows with
`chrome.tabs.move()` — the tab object is relocated, never destroyed and
recreated, so a paused YouTube video stays paused at the exact timestamp.

## How it works

- **1 workspace = 1 real Chrome window.** Exactly one window is ever
  visible/focused at a time — the "main" window — and its tabs are whatever
  workspace is currently active.
- **Every other workspace's tabs live in their own minimized window**,
  invisible but fully loaded in memory (no discard, no reload).
- **Switching** = move all tabs out of main into the outgoing workspace's
  window, then move the target workspace's tabs into main. Both moves are
  `chrome.tabs.move()`, so nothing reloads.
- **Pinned tabs** are excluded entirely — they never move and stay visible
  regardless of which workspace is active, same as native Chrome.
- **UI is a toolbar popup**, not a side panel — a small dropdown (like
  Vivaldi's workspace switcher) showing just name, tab count, and a check on
  the active one, plus a "+ New workspace" button. It closes automatically
  on click-away or after switching, the same as any other extension popup.

## Load it

1. `chrome://extensions` → enable Developer Mode.
2. "Load unpacked" → select this folder.
3. Click the toolbar icon (or `Ctrl+Shift+W`) to open the dropdown.

## Shortcuts

- `Ctrl+Shift+W` — open the popup
- `Ctrl+Shift+Down` / `Ctrl+Shift+Up` — switch to next/previous workspace (works even with the popup closed)

## Known limitations (read before relying on this)

- **State does not survive a browser restart.** Chrome's session restore
  brings windows back but assigns them new IDs, and there's no API for an
  extension to tag a window with a persistent identity. On every restart,
  the extension resets to a single "Main" workspace wrapping whatever tabs
  the active window currently has; other previously-created workspaces
  survive as empty metadata (name/color) and get a fresh window the next
  time you switch to them or drag a tab onto them. Your actual tabs are
  never lost — only the workspace *grouping* of tabs that were in
  background windows is forgotten, since those windows themselves don't
  survive restart with their identity intact.
- **Minimizing isn't free.** Tabs in minimized background windows are still
  fully loaded and using RAM — that's the explicit tradeoff for "no reload,
  ever." If you want Chrome to be able to reclaim memory from a workspace
  you're not using, you'd need to allow discarding on it, which conflicts
  with "videos stay paused at the exact position." This build always
  chooses no-discard over RAM savings.
- **Only one window is workspace-managed at a time** (the "main" window).
  If you manually open an extra Chrome window (Cmd/Ctrl+N), it's not
  tracked by the extension and won't show up as a workspace.
- **If you close a background window by hand** (e.g. via the OS taskbar or
  Mission Control), its tabs close with it — same as closing any window.
  The workspace entry survives but shows as empty.
- **If you close the main window**, the extension promotes another
  workspace's window to be the new main window (best-effort recovery); if
  none exist, it falls back to any other open window with no workspace
  assigned until you switch into one.

<div align="center">

<img src="icons/icon128.png" width="96" height="96" alt="Workspacer icon" />

# Workspacer

**Vivaldi-style browser workspaces for Chrome & Brave. Switch instantly, with nothing ever reloading.**

[![Available in the Chrome Web Store](https://img.shields.io/badge/Chrome%20Web%20Store-Install-4285F4?logo=googlechrome&logoColor=white)](https://chromewebstore.google.com/detail/workspacer/hkooobedikdgcbnhihnkpcgibmpkafma)
[![Manifest V3](https://img.shields.io/badge/Manifest-V3-4285F4)](https://developer.chrome.com/docs/extensions/mv3/intro/)
[![No data collected](https://img.shields.io/badge/data%20collected-none-1e8e3e)](#privacy)
[![License: MIT](https://img.shields.io/badge/License-MIT-informational)](LICENSE)

### [→ Install Workspacer from the Chrome Web Store](https://chromewebstore.google.com/detail/workspacer/hkooobedikdgcbnhihnkpcgibmpkafma)

Works in Google Chrome and Brave.

</div>

---

## Overview

Workspacer organizes your open tabs into named **workspaces** and lets you flip between them with a click or a keyboard shortcut. Unlike tab-group-based approaches, switching workspaces **never reloads a tab**: a paused video stays paused at the exact frame, a half-filled form keeps its input, and scroll position is preserved. Your other workspaces stay fully alive in the background, not frozen or discarded.

It's a single-window mental model backed by a deliberately unusual implementation (real browser windows), chosen specifically to guarantee zero reloads. That tradeoff, and how it's handled, is the interesting part; see [How it works](#how-it-works).

## Features

- **Instant, reload-free switching** between workspaces.
- **Emoji icons** per workspace, from a curated picker plus your own custom additions.
- **Create** workspaces empty or from an existing window.
- **Adopt an unmanaged window** (one you opened by hand) as a new workspace, or **merge it into an existing one**.
- **Move the current tab** to another workspace from the popup.
- **Rename**, **re-icon**, and **delete** workspaces inline.
- **Live audio indicator.** See at a glance which workspace is playing sound (and only when it's actually audible, not merely muted-but-playing).
- **Keyboard shortcuts** for toggling the popup and cycling workspaces.
- **Pinned tabs stay put** and remain visible across every workspace, matching native browser behavior.
- **Zero telemetry.** All state lives in `chrome.storage.local`; nothing leaves your machine.

## Installation

### From the Chrome Web Store (recommended)

1. Open the [Workspacer listing](https://chromewebstore.google.com/detail/workspacer/hkooobedikdgcbnhihnkpcgibmpkafma).
2. Click **Add to Chrome** (the same button works in Brave).
3. Click the Workspacer icon in your toolbar, or press <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>W</kbd>, to open the popup.

A welcome tab opens the first time so you know what to expect.

### From source (for development)

1. Clone or download this repository.
2. Open `chrome://extensions` (or `brave://extensions`).
3. Enable **Developer mode** (top-right).
4. Click **Load unpacked** and select the project folder.

## Using Workspacer

Open the popup (toolbar icon or <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>W</kbd>). Everything lives there:

- **Create a workspace:** click **+ New workspace**. It appears instantly with a default name, ready for you to type a new one. New tabs you open while it's active belong to it.
- **Switch:** click any workspace in the list. Your current tabs slip into the background (still loaded) and that workspace's tabs come to the front. Nothing reloads.
- **Give it an emoji:** click the icon on the left of a row and pick from the grid, or type/paste your own to add it.
- **Rename:** click the ✎ button (or the name) and type.
- **Move the current tab** into another workspace: click the ↪ button on that workspace's row.
- **Delete:** click ✕, then confirm. You choose whether its tabs close.
- **Add a window you already have open:** open the popup from that window and use **Add as new workspace**, or the ⊞ button to merge it into an existing workspace.
- **See what's making noise:** a 🔊 shows on whichever workspace is currently playing audible sound.

Pinned tabs stay visible in every workspace, just like normal.

## Keyboard shortcuts

| Action | Default shortcut |
| --- | --- |
| Open the Workspacer popup | <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>W</kbd> |
| Switch to next workspace | <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>↓</kbd> |
| Switch to previous workspace | <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>↑</kbd> |

Shortcuts are user-remappable at `chrome://extensions/shortcuts`.

## How it works

Browser extensions cannot hide a tab from its own window's tab strip. The only primitive that reliably keeps a tab **fully loaded but out of sight** (no reload, no discard) is to place it in a different window. Workspacer builds on that:

- **1 workspace = 1 real browser window.**
- Exactly one window is ever visible: the **main window**. Its tabs *are* the active workspace.
- Every other workspace lives in its own **minimized background window**, fully loaded in memory.
- **Switching** moves tabs between windows with `chrome.tabs.move()`, which *relocates* a tab object rather than destroying and recreating it. That single API guarantee is what preserves playback, scroll, and form state.

```mermaid
flowchart LR
    subgraph Screen["Visible"]
        M["Main window<br/>= active workspace"]
    end
    subgraph BG["Minimized background windows"]
        A["Workspace A"]
        B["Workspace B"]
    end
    M -- "switch to A" --> A
    A -. "tabs move in,<br/>current tabs move out" .-> M
```

The order of operations during a switch matters: the target workspace's tabs are moved **into** the main window *before* the outgoing tabs are moved out. A window is never allowed to reach zero tabs (browsers respond to an empty window by hiding or closing it), so the incoming tabs act as a buffer that keeps the window continuously populated.

### Persistence

Workspace metadata (name, icon, ordering) is stored in `chrome.storage.local` under a stable UUID per workspace. Window IDs are **not** persisted as identity: the browser assigns fresh window IDs on every restart, so they're treated as a volatile, session-scoped cache and rebuilt on startup rather than trusted across sessions.

## Project structure

```
workspacer/
├── manifest.json              # MV3 manifest, minimal permissions
├── background/
│   ├── index.js               # Service worker: event wiring + message router
│   ├── workspaceManager.js    # Core logic: create/switch/merge/delete, restore
│   ├── windowApi.js           # Thin, error-handled wrapper over chrome.windows/tabs
│   └── storage.js             # chrome.storage.local persistence + write serialization
├── popup/
│   ├── popup.html             # Popup markup + templates
│   ├── popup.css              # Popup styling
│   └── popup.js               # Popup controller
└── icons/                     # 16 / 32 / 48 / 128 px icons
```

One concern per file; the service worker stays thin and delegates all real logic to `workspaceManager.js`.

## Engineering notes

A few decisions worth calling out, since the naive version of each caused a real bug:

- **Never let a window hit zero tabs.** Both *switching* and *merging a tab into another workspace* insert or reorder tabs so the visible window always has at least one; otherwise the browser silently minimizes or closes it out from under the user.
- **Serialized storage writes.** `storage.js` funnels every read-modify-write through a promise queue. Without it, two near-simultaneous actions (a fast double-click, or a `windows.onRemoved` event firing mid-switch) could interleave and lose each other's updates: a classic lost-update race.
- **Incognito windows are excluded.** `windowTypes: ["normal"]` alone still includes incognito windows; they're filtered out explicitly, because moving tabs across the incognito boundary is forbidden and would fail silently.
- **Honest audio detection.** `tab.audible` is true even for muted-but-playing tabs; the indicator additionally checks `mutedInfo.muted` so it only lights up for sound you can actually hear.
- **Graceful degradation.** Every `chrome.*` call is wrapped so a single failure (e.g. a window the user closed by hand) can't throw out of an event listener and take down the service worker. Existence checks that are *expected* to fail are logged quietly, real failures loudly.

## Known limitations

These are inherent to what the extension APIs allow, and are documented rather than hidden:

- **State does not fully survive a browser restart.** Window identity isn't persistent across restarts, so after a restart the extension consolidates into a single active workspace; other workspaces persist as metadata (name/icon) and re-form their windows as you use them. No tabs are lost.
- **Background windows are still real windows.** They appear in the OS window switcher (⌘/Alt-Tab, Mission Control, taskbar). There is no API to hide a window from the OS.
- **Memory, not magic.** Keeping every workspace loaded is the whole point, but it does mean background workspaces continue to use RAM. That is the explicit tradeoff for "never reloads."
- **One managed window set.** Workspacer manages one visible window at a time; extra windows you open by hand are surfaced for adoption rather than silently absorbed.

## Privacy

Workspacer collects, transmits, and stores **no** personal data. All state is local to your browser (`chrome.storage.local`). It requests only the permissions it uses: `tabs`, `windows`, `storage`, and `commands`.

## Roadmap

- Drag-to-reorder workspaces.
- Direct "jump to workspace N" shortcuts.

## License

[MIT](LICENSE)

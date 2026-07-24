# Chrome Web Store listing — copy & paste

Everything you need to fill in the Developer Dashboard submission form.
Sections map to the fields Chrome asks for.

---

## Product name

```
Workspacer
```

## Summary (short description, max 132 characters)

```
Group your tabs into workspaces and switch instantly. Inactive tabs stay loaded, so nothing ever reloads.
```

## Category

Productivity  (subcategory: Workflow & Planning)

## Language

English

## Detailed description

```
Workspacer organizes your open tabs into named workspaces and lets you switch between them in one click, without ever reloading a tab.

Unlike tab groups, switching workspaces in Workspacer keeps every tab fully loaded. A paused video stays paused at the exact frame. A half-filled form keeps what you typed. Scroll position is preserved. Your other workspaces stay alive in the background instead of being frozen or reloaded.

FEATURES

• Instant, reload-free switching between workspaces
• A custom emoji icon for each workspace, from a curated picker or your own
• Create workspaces empty, or from a window you already have open
• Move the current tab into another workspace from the popup
• Rename, re-icon, and delete workspaces inline
• A live indicator showing which workspace is currently playing sound
• Keyboard shortcuts to open the popup and cycle between workspaces
• Pinned tabs stay visible across every workspace
• No accounts, no tracking. Everything stays on your device.

GOOD TO KNOW

Each inactive workspace lives in its own minimized window so its tabs stay loaded. You may therefore see extra browser windows in your window switcher (Alt-Tab, Mission Control, or the taskbar). That is your other workspaces waiting in the background, working as intended.

After restarting your browser, workspaces regroup into one. Your tabs all return and nothing is lost; browsers simply do not let an extension recognize windows across a restart, so you re-sort your tabs into workspaces and carry on.

Workspacer works in Google Chrome and Brave. It is open source: https://github.com/idousse/workspacer
```

## Privacy

**Single purpose (one sentence):**

```
Workspacer organizes a user's open browser tabs into switchable workspaces, keeping inactive workspaces loaded so that switching between them never reloads any tab.
```

**Permission justifications** (Chrome asks for each one):

- `tabs`
  ```
  Used to read the title, URL, favicon, and audible state of open tabs so the popup can show each workspace's tabs, and to move tabs between windows when the user switches workspaces. This data is only used to render the extension's own UI and is never transmitted anywhere.
  ```
- `windows`
  ```
  Workspaces are implemented as separate browser windows. The extension creates, minimizes, focuses, and queries windows to keep the active workspace visible while other workspaces stay loaded in the background.
  ```
- `storage`
  ```
  Used to save the user's workspace names, emoji icons, and ordering locally so they persist between browser sessions. No data leaves the device.
  ```
- `commands`
  ```
  Provides keyboard shortcuts to open the popup and to cycle to the next or previous workspace.
  ```
- Host permissions: **none requested.**
- Remote code: **No**, the extension runs only the code included in the package.

**Data usage — what to declare on the certification screen:**

- Does your extension collect or use any of the listed data types? **No** for
  every category (personally identifiable info, health, financial,
  authentication, personal communications, location, web history, user
  activity, website content). Workspacer reads open-tab metadata locally to
  render its own UI and stores only workspace names/icons locally; it
  transmits nothing.
- Certify: **you do NOT sell or transfer user data to third parties** ✓
- Certify: **you do NOT use or transfer data for purposes unrelated to the
  item's single purpose** ✓
- Certify: **you do NOT use or transfer data to determine creditworthiness
  or for lending** ✓

**Privacy policy URL:**

```
https://github.com/idousse/workspacer/blob/main/PRIVACY.md
```

---

## Assets checklist

| Asset | Requirement | Status |
| --- | --- | --- |
| Store icon | 128×128 PNG | ✅ included (`icons/icon128.png`) |
| Screenshot(s) | at least one, 1280×800 or 640×400 | ⏳ open `store/promo-screenshot.html`, see below |
| Small promo tile | 440×280 (optional) | optional |
| Package | ZIP of the extension | ✅ `workspacer.zip` (generated in the project root) |

### Producing the screenshot

Open `store/promo-screenshot.html` in your browser. It's already sized to
1280×800. Take a screenshot of the page (on macOS: Shift+Cmd+4, then Space,
then click the window; or use a full-page capture) and upload the resulting
PNG. You can make more than one and mix in real captures of your own popup
if you like.

---

## Submission checklist (the parts only you can do)

1. Go to the Chrome Web Store Developer Dashboard:
   https://chrome.google.com/webstore/devconsole
2. Pay the one-time **$5** developer registration fee (first time only).
3. Click **Add new item** and upload **`workspacer.zip`** from the project
   root.
4. Fill in the listing using the copy above (summary, description,
   category, language).
5. Upload the icon (auto-detected from the package) and your screenshot.
6. Complete the **Privacy practices** tab using the single purpose,
   permission justifications, data-usage answers, and privacy policy URL
   above.
7. Choose visibility (Public / Unlisted) and regions, then **Submit for
   review**.

Review typically takes anywhere from a few hours to a couple of weeks.
You'll get an email when it's approved or if they need changes.

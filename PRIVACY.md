# Privacy Policy for Workspacer

_Last updated: 2026_

Workspacer is a browser extension that organizes your open tabs into
switchable workspaces. This policy explains what it does and does not do
with your data. It is deliberately short, because Workspacer collects very
little.

## What Workspacer stores

Workspacer stores the following **locally on your device**, using the
browser's `chrome.storage.local` API:

- The names, emoji icons, and ordering of the workspaces you create.
- Which workspace is currently active, and an internal mapping to the
  browser windows that hold each workspace's tabs.

That is all. This information never leaves your browser.

## What Workspacer does NOT do

- It does **not** collect, transmit, or store your data on any server.
- It does **not** track your browsing history or your activity.
- It does **not** read, record, or send the contents of the web pages you
  visit.
- It does **not** use analytics, advertising, or any third-party services.
- It does **not** sell or share any data with anyone, because it holds none
  to share.

## Permissions and why they are needed

- **tabs / windows**: to display each workspace's tabs and to move tabs
  between windows when you switch workspaces. Tab titles, URLs, and
  favicons are read only to render the extension's own popup, and are never
  sent anywhere.
- **storage**: to save your workspace names, icons, and ordering locally so
  they persist between sessions.
- **commands**: to provide keyboard shortcuts.

## Data deletion

Because all data is local, removing the extension (or clearing the
browser's extension storage) permanently deletes everything Workspacer has
stored.

## Contact

Questions about this policy can be raised as an issue on the project's
public repository: <https://github.com/idousse/workspacer>.

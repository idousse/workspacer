// Popup controller — deliberately minimal: name, tab count, active check,
// click-to-switch, rename, delete, move-current-tab-here, + New. No tab
// lists or recolor UI here; recolor still exists in the background message
// API if a future settings surface needs it, but the popup itself stays a
// small dropdown like Vivaldi's, not a persistent panel.

const listEl = document.getElementById("workspaceList");
const newBtn = document.getElementById("newWorkspaceBtn");
const adoptBtn = document.getElementById("adoptWindowBtn");
const workspaceTemplate = document.getElementById("workspaceTemplate");

async function send(type, payload) {
  const response = await chrome.runtime.sendMessage({ type, payload });
  if (response && response.error) throw new Error(response.error);
  return response;
}

async function render() {
  // Tell the background which window this popup was opened from, so it can
  // tell us back whether that window is "unmanaged" — i.e. one the user
  // opened by hand (Cmd/Ctrl+N) that isn't main and isn't any workspace's
  // background window yet, and so could be offered up for adoption.
  const currentWindow = await chrome.windows.getCurrent();
  const snapshot = await send("get-snapshot", { windowId: currentWindow.id });

  adoptBtn.style.display = snapshot.unmanagedWindowId != null ? "block" : "none";
  adoptBtn.dataset.windowId = snapshot.unmanagedWindowId ?? "";

  listEl.innerHTML = "";

  for (const ws of snapshot.workspaces) {
    const node = workspaceTemplate.content.firstElementChild.cloneNode(true);
    node.classList.toggle("active", ws.active);
    node.classList.toggle("audible", ws.audible);
    node.querySelector(".color-dot").style.background = ws.color;
    node.querySelector(".ws-title").textContent = ws.title;
    node.querySelector(".ws-count").textContent = `${ws.tabs.length} tab${ws.tabs.length === 1 ? "" : "s"}`;

    node.addEventListener("click", async (e) => {
      if (e.target.closest("button")) return;
      if (ws.active) {
        window.close();
        return;
      }
      const result = await send("switch-workspace", { workspaceId: ws.id });
      if (!result || !result.ok) {
        alert("Could not switch workspace — check the background service worker console for details.");
        return;
      }
      window.close();
    });

    node.querySelector(".move-btn").addEventListener("click", async (e) => {
      e.stopPropagation();
      if (ws.active) return; // hidden for the active row anyway — nothing to move "into" where you already are
      const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!activeTab) {
        alert("Could not find the current tab.");
        return;
      }
      const result = await send("move-tab-to-workspace", { tabId: activeTab.id, workspaceId: ws.id });
      if (!result || !result.ok) {
        alert(`Could not move the tab into "${ws.title}" — check the background service worker console for details.`);
        return;
      }
      render();
    });

    node.querySelector(".rename-btn").addEventListener("click", (e) => {
      e.stopPropagation();
      startRename(node, ws);
    });

    node.querySelector(".delete-btn").addEventListener("click", async (e) => {
      e.stopPropagation();
      if (ws.active) return; // backend disallows deleting the active workspace; button is hidden for it anyway
      const tabCount = ws.tabs.length;
      const confirmed = confirm(
        `Delete "${ws.title}"? This will close ${tabCount} tab${tabCount === 1 ? "" : "s"}.`
      );
      if (!confirmed) return;
      await send("delete-workspace", { workspaceId: ws.id, closeTabs: true });
      render();
    });

    listEl.appendChild(node);
  }
}

/** Swap a workspace row's title span for an inline <input>, save on Enter/blur. */
function startRename(node, ws) {
  const titleEl = node.querySelector(".ws-title");
  const input = document.createElement("input");
  input.className = "ws-title-input";
  input.value = ws.title;

  titleEl.replaceWith(input);
  input.focus();
  input.select();

  let settled = false;
  const commit = async () => {
    if (settled) return;
    settled = true;
    const newTitle = input.value.trim();
    if (newTitle && newTitle !== ws.title) {
      await send("rename-workspace", { workspaceId: ws.id, title: newTitle });
    }
    render();
  };

  input.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "Enter") commit();
    if (e.key === "Escape") { settled = true; render(); }
  });
  input.addEventListener("click", (e) => e.stopPropagation());
  input.addEventListener("blur", commit);
}

newBtn.addEventListener("click", async () => {
  const title = prompt("Workspace name", "New Workspace");
  if (!title || !title.trim()) return;
  await send("create-workspace", { title: title.trim() });
  window.close();
});

adoptBtn.addEventListener("click", async () => {
  const windowId = Number(adoptBtn.dataset.windowId);
  if (!windowId) return;
  const title = prompt("Workspace name for this window", "New Workspace");
  if (!title || !title.trim()) return;
  const result = await send("adopt-window", { windowId, title: title.trim() });
  if (!result || !result.ok) {
    alert("Could not adopt this window — check the background service worker console for details.");
    return;
  }
  window.close();
});

render();

// Popup controller, deliberately minimal: emoji icon, name, tab count,
// active check, click-to-switch, rename, delete, move-current-tab-here,
// + New. No tab lists here; the popup itself stays a small dropdown like
// Vivaldi's, not a persistent panel.

const listEl = document.getElementById("workspaceList");
const newBtn = document.getElementById("newWorkspaceBtn");
const adoptBtn = document.getElementById("adoptWindowBtn");
const adoptForm = document.getElementById("adoptForm");
const adoptInput = document.getElementById("adoptInput");
const unmanagedBanner = document.getElementById("unmanagedBanner");
const errorBanner = document.getElementById("errorBanner");
const workspaceTemplate = document.getElementById("workspaceTemplate");
const iconPickerTemplate = document.getElementById("iconPickerTemplate");

let emojiPalette = [];
let errorTimer = null;

async function send(type, payload) {
  const response = await chrome.runtime.sendMessage({ type, payload });
  if (response && response.error) throw new Error(response.error);
  return response;
}

/**
 * Inline error banner, used instead of alert(). An extension popup closes
 * the moment it loses focus, and a native alert() steals focus, so the
 * popup would vanish out from under the dialog. This keeps the message
 * inside the popup. Auto-dismisses after a few seconds; click to dismiss.
 */
function showError(message) {
  errorBanner.textContent = message;
  errorBanner.style.display = "block";
  clearTimeout(errorTimer);
  errorTimer = setTimeout(() => { errorBanner.style.display = "none"; }, 5000);
}
errorBanner.addEventListener("click", () => { errorBanner.style.display = "none"; });

async function render() {
  // Tell the background which window this popup was opened from, so it can
  // tell us back whether that window is "unmanaged", i.e. one the user
  // opened by hand (Cmd/Ctrl+N) that isn't main and isn't any workspace's
  // background window yet, and so could be offered up for adoption.
  const currentWindow = await chrome.windows.getCurrent();
  const snapshot = await send("get-snapshot", { windowId: currentWindow.id });
  emojiPalette = snapshot.emojiPalette;

  const unmanagedWindowId = snapshot.unmanagedWindowId ?? null;
  unmanagedBanner.style.display = unmanagedWindowId != null ? "flex" : "none";
  adoptBtn.dataset.windowId = unmanagedWindowId ?? "";

  listEl.innerHTML = "";

  for (const ws of snapshot.workspaces) {
    const node = workspaceTemplate.content.firstElementChild.cloneNode(true);
    node.dataset.id = ws.id;
    node.classList.toggle("active", ws.active);
    node.classList.toggle("audible", ws.audible);
    node.classList.toggle("can-add-window", unmanagedWindowId != null);
    node.querySelector(".ws-icon").textContent = ws.icon;
    node.querySelector(".ws-title").textContent = ws.title;
    node.querySelector(".ws-count").textContent = `${ws.tabs.length} tab${ws.tabs.length === 1 ? "" : "s"}`;

    node.addEventListener("click", async (e) => {
      if (e.target.closest("button")) return;
      if (node.classList.contains("confirming")) return; // mid delete-confirm
      if (ws.active) {
        window.close();
        return;
      }
      const result = await send("switch-workspace", { workspaceId: ws.id });
      if (!result || !result.ok) {
        showError("Could not switch workspace. See the service worker console for details.");
        return;
      }
      window.close();
    });

    node.querySelector(".ws-icon").addEventListener("click", (e) => {
      e.stopPropagation();
      toggleIconPicker(node, ws);
    });

    node.querySelector(".move-btn").addEventListener("click", async (e) => {
      e.stopPropagation();
      if (ws.active) return; // hidden for the active row anyway, nothing to move "into" where you already are
      const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!activeTab) {
        showError("Could not find the current tab.");
        return;
      }
      const result = await send("move-tab-to-workspace", { tabId: activeTab.id, workspaceId: ws.id });
      if (!result || !result.ok) {
        showError(`Could not move the tab into "${ws.title}".`);
        return;
      }
      render();
    });

    node.querySelector(".add-window-btn").addEventListener("click", async (e) => {
      e.stopPropagation();
      if (unmanagedWindowId == null) return;
      const result = await send("add-window-to-workspace", {
        windowId: unmanagedWindowId,
        workspaceId: ws.id
      });
      if (!result || !result.ok) {
        showError(`Could not add this window to "${ws.title}".`);
        return;
      }
      // This popup lives in the window we just consumed, so it's about to
      // close on its own anyway, so close explicitly for a clean feel.
      window.close();
    });

    node.querySelector(".rename-btn").addEventListener("click", (e) => {
      e.stopPropagation();
      startRename(node, ws);
    });

    node.querySelector(".delete-btn").addEventListener("click", (e) => {
      e.stopPropagation();
      if (ws.active) return; // backend disallows deleting the active workspace; button is hidden for it anyway
      startDeleteConfirm(node, ws);
    });

    listEl.appendChild(node);
  }
}

/**
 * Replace a workspace row's contents with an inline "Cancel / Delete"
 * confirmation, instead of a native confirm() dialog (which would close the
 * popup by stealing focus). Cancel re-renders; Delete performs the delete.
 */
function startDeleteConfirm(node, ws) {
  const tabCount = ws.tabs.length;
  node.classList.add("confirming");
  node.innerHTML = "";

  const msg = document.createElement("span");
  msg.className = "confirm-msg";
  msg.textContent = `Delete? Closes ${tabCount} tab${tabCount === 1 ? "" : "s"}.`;

  const cancel = document.createElement("button");
  cancel.className = "confirm-cancel";
  cancel.textContent = "Cancel";
  cancel.addEventListener("click", (e) => { e.stopPropagation(); render(); });

  const del = document.createElement("button");
  del.className = "confirm-delete";
  del.textContent = "Delete";
  del.addEventListener("click", async (e) => {
    e.stopPropagation();
    const result = await send("delete-workspace", { workspaceId: ws.id, closeTabs: true });
    if (!result || !result.ok) {
      showError(`Could not delete "${ws.title}".`);
      return;
    }
    render();
  });

  node.append(msg, cancel, del);
}

/**
 * Show/hide the emoji grid right below a workspace row. Only one picker is
 * open at a time; opening a new one closes whichever was already open.
 */
function toggleIconPicker(node, ws) {
  const existing = listEl.querySelector(".icon-picker");
  const reopeningSameRow = existing && existing.previousElementSibling === node;
  if (existing) existing.remove();
  if (reopeningSameRow) return;

  const picker = iconPickerTemplate.content.firstElementChild.cloneNode(true);
  const grid = picker.querySelector(".icon-grid");

  for (const emoji of emojiPalette) {
    const btn = document.createElement("button");
    btn.className = "icon-option";
    btn.classList.toggle("selected", emoji === ws.icon);
    btn.textContent = emoji;
    btn.addEventListener("click", async (e) => {
      e.stopPropagation();
      await send("set-workspace-icon", { workspaceId: ws.id, icon: emoji });
      render();
    });
    grid.appendChild(btn);
  }

  const form = picker.querySelector(".add-emoji-form");
  const input = picker.querySelector(".add-emoji-input");
  form.addEventListener("click", (e) => e.stopPropagation());
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const emoji = input.value.trim();
    if (!emoji) return;
    await send("add-custom-emoji", { emoji });
    await send("set-workspace-icon", { workspaceId: ws.id, icon: emoji });
    render();
  });

  node.after(picker);
  input.focus();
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

// Create a workspace instantly with a default name (no prompt() dialog),
// then drop straight into inline rename on the new row so the user can type
// a name if they want. The popup stays open so they see the result.
newBtn.addEventListener("click", async () => {
  const result = await send("create-workspace", {});
  const id = result && result.id;
  await render();
  if (!id) return;
  const row = listEl.querySelector(`[data-id="${id}"]`);
  if (row) startRename(row, { id, title: "New Workspace" });
});

// Adopt the current unmanaged window as a new workspace. Reveal an inline
// name field (instead of prompt()); adopting consumes this window, so the
// name is captured here rather than renamed afterward.
adoptBtn.addEventListener("click", () => {
  adoptBtn.style.display = "none";
  adoptForm.style.display = "flex";
  adoptInput.value = "";
  adoptInput.focus();
});

adoptInput.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    adoptForm.style.display = "none";
    adoptBtn.style.display = "block";
  }
});

adoptForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const windowId = Number(adoptBtn.dataset.windowId);
  if (!windowId) return;
  const title = adoptInput.value.trim() || undefined; // backend defaults the name
  const result = await send("adopt-window", { windowId, title });
  if (!result || !result.ok) {
    showError("Could not adopt this window. See the service worker console for details.");
    return;
  }
  window.close();
});

render();

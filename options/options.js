import {
  isLocalHost,
  parseDownloadOrigin,
  sanitizeFolderName,
  folderNameFromTitle,
} from "../lib/host.js";
import {
  loadSettings,
  saveSettings,
  createRuleId,
  updateRule,
  deleteRule,
  upsertRule,
} from "../lib/storage.js";

const els = {
  enabled: document.getElementById("enabled"),
  defaultFolder: document.getElementById("defaultFolder"),
  localRules: document.getElementById("localRules"),
  siteRules: document.getElementById("siteRules"),
  localEmpty: document.getElementById("localEmpty"),
  siteEmpty: document.getElementById("siteEmpty"),
  pathPreview: document.getElementById("pathPreview"),
  status: document.getElementById("status"),
  btnAddLocal: document.getElementById("btnAddLocal"),
  btnAddSite: document.getElementById("btnAddSite"),
  btnReloadTabs: document.getElementById("btnReloadTabs"),
  dialog: document.getElementById("editDialog"),
  form: document.getElementById("editForm"),
  dialogTitle: document.getElementById("dialogTitle"),
  dialogHint: document.getElementById("dialogHint"),
  editMatch: document.getElementById("editMatch"),
  editFolder: document.getElementById("editFolder"),
  editSiteName: document.getElementById("editSiteName"),
  btnUseTitle: document.getElementById("btnUseTitle"),
};

let settings = null;
let editingId = null;
let preferLocal = false;

init();

async function init() {
  settings = await loadSettings();
  render();
  bind();
}

function bind() {
  els.enabled.addEventListener("change", async () => {
    settings.enabled = els.enabled.checked;
    await persist("已更新启用状态");
  });

  els.defaultFolder.addEventListener("change", async () => {
    settings.defaultFolder = sanitizeFolderName(els.defaultFolder.value, "");
    els.defaultFolder.value = settings.defaultFolder;
    await persist("已保存兜底文件夹");
  });

  els.btnAddLocal.addEventListener("click", () => openDialog({ preferLocal: true }));
  els.btnAddSite.addEventListener("click", () => openDialog({ preferLocal: false }));
  els.btnReloadTabs.addEventListener("click", scanOpenTabs);

  els.btnUseTitle.addEventListener("click", async () => {
    const title = await titleForMatch(els.editMatch.value.trim());
    if (!title) {
      flash("未找到匹配的打开标签页");
      return;
    }
    els.editSiteName.value = title;
    els.editFolder.value = folderNameFromTitle(title, els.editMatch.value.trim());
  });

  els.form.addEventListener("submit", (e) => {
    const match = els.editMatch.value.trim();
    if (!match) {
      e.preventDefault();
      flash("请填写匹配地址");
      return;
    }
    if (!els.editFolder.value.trim()) {
      const siteName = els.editSiteName.value.trim() || match;
      els.editFolder.value = folderNameFromTitle(siteName, match);
    }
  });

  els.dialog.addEventListener("close", async () => {
    if (els.dialog.returnValue !== "confirm") {
      editingId = null;
      return;
    }
    await saveDialog();
  });
}

function render() {
  els.enabled.checked = Boolean(settings.enabled);
  els.defaultFolder.value = settings.defaultFolder || "";

  const local = settings.rules.filter((r) => r.isLocal);
  const sites = settings.rules.filter((r) => !r.isLocal);

  els.localRules.innerHTML = local.map((r) => ruleCardHtml(r)).join("");
  els.siteRules.innerHTML = sites.map((r) => ruleCardHtml(r)).join("");
  els.localEmpty.hidden = local.length > 0;
  els.siteEmpty.hidden = sites.length > 0;

  const previewRule = local[0] || sites[0];
  els.pathPreview.textContent = previewRule?.folder || settings.defaultFolder || "站点名";

  bindCardEvents();
}

function ruleCardHtml(rule) {
  const badge = rule.userEdited
    ? `<span class="badge manual">已手动命名</span>`
    : `<span class="badge auto">跟随标题</span>`;
  return `
    <article class="rule-card" data-id="${rule.id}">
      <div class="rule-main">
        <p class="host">${escapeHtml(rule.matchKey)}${badge}</p>
        <p class="meta">
          站点名：${escapeHtml(rule.siteName || "—")}
          ${rule.isLocal ? " · 含端口，避免项目混淆" : ""}
        </p>
      </div>
      <label class="folder-field">
        <span>下载文件夹</span>
        <input data-action="folder" value="${escapeAttr(rule.folder)}" />
      </label>
      <div class="actions">
        <button type="button" class="btn ghost sm" data-action="refresh">读取标题</button>
        <button type="button" class="btn ghost sm" data-action="edit">编辑</button>
        <button type="button" class="btn danger sm" data-action="delete">删除</button>
      </div>
    </article>
  `;
}

function bindCardEvents() {
  document.querySelectorAll(".rule-card").forEach((card) => {
    const id = card.dataset.id;

    const folderInput = card.querySelector('[data-action="folder"]');
    folderInput.addEventListener("change", async () => {
      const folder = sanitizeFolderName(folderInput.value, "untitled");
      folderInput.value = folder;
      await updateRule(id, { folder, userEdited: true });
      settings = await loadSettings();
      render();
      flash("已更新文件夹名称");
    });

    card.querySelector('[data-action="edit"]').addEventListener("click", () => {
      const rule = settings.rules.find((r) => r.id === id);
      openDialog({ rule });
    });

    card.querySelector('[data-action="delete"]').addEventListener("click", async () => {
      const rule = settings.rules.find((r) => r.id === id);
      if (!confirm(`删除规则 ${rule?.matchKey || ""}？`)) return;
      settings = await deleteRule(id);
      render();
      flash("已删除规则");
    });

    card.querySelector('[data-action="refresh"]').addEventListener("click", async () => {
      const rule = settings.rules.find((r) => r.id === id);
      const title = await titleForMatch(rule.matchKey);
      if (!title) {
        flash("未找到打开中的对应页面");
        return;
      }
      const folder = folderNameFromTitle(title, rule.matchKey);
      await updateRule(id, {
        siteName: title,
        folder,
        userEdited: false,
      });
      settings = await loadSettings();
      render();
      flash(`已用标题更新为「${folder}」`);
    });
  });
}

function openDialog({ rule = null, preferLocal: localPref = false } = {}) {
  editingId = rule?.id || null;
  preferLocal = Boolean(rule?.isLocal ?? localPref);
  els.dialogTitle.textContent = rule ? "编辑规则" : preferLocal ? "添加本地规则" : "添加网站规则";
  els.dialogHint.textContent = preferLocal
    ? "本地地址请带上端口，例如 localhost:3100 或 192.168.1.8:8080"
    : "填写主机名即可，例如 github.com";
  els.editMatch.value = rule?.matchKey || (preferLocal ? "localhost:3100" : "");
  els.editFolder.value = rule?.folder || "";
  els.editSiteName.value = rule?.siteName || "";
  els.btnUseTitle.hidden = false;
  els.dialog.returnValue = "";
  els.dialog.showModal();
  els.editMatch.focus();
}

async function saveDialog() {
  const rawMatch = els.editMatch.value.trim();
  const origin = normalizeMatchInput(rawMatch, preferLocal);
  if (!origin) {
    flash("匹配地址无效");
    editingId = null;
    return;
  }

  const siteName = els.editSiteName.value.trim() || origin.displayHost;
  const folder = sanitizeFolderName(
    els.editFolder.value || folderNameFromTitle(siteName, origin.displayHost),
    origin.displayHost
  );

  if (editingId) {
    await updateRule(editingId, {
      matchKey: origin.matchKey,
      hostname: origin.hostname,
      port: origin.port,
      isLocal: origin.isLocal,
      folder,
      siteName,
      userEdited: true,
    });
  } else {
    const now = Date.now();
    settings.rules = [
      {
        id: createRuleId(),
        matchKey: origin.matchKey,
        hostname: origin.hostname,
        port: origin.port,
        isLocal: origin.isLocal,
        folder,
        siteName,
        userEdited: true,
        createdAt: now,
        updatedAt: now,
      },
      ...settings.rules.filter((r) => r.matchKey !== origin.matchKey),
    ];
    await saveSettings(settings);
  }

  settings = await loadSettings();
  render();
  flash("规则已保存");
  editingId = null;
}

function normalizeMatchInput(input, forceLocalHint) {
  let value = input.trim();
  if (!value) return null;
  if (!/^https?:\/\//i.test(value)) {
    value = `http://${value}`;
  }
  const origin = parseDownloadOrigin(value);
  if (!origin) return null;

  // 用户明确添加本地规则时，即使是 example.com 也尊重解析结果；
  // 若输入无端口且像本地，补默认端口已在 parse 中处理。
  if (forceLocalHint && !origin.isLocal && !isLocalHost(origin.hostname)) {
    // 允许手动把非常规地址当本地键（少见）；仍按解析结果
  }
  return origin;
}

async function titleForMatch(matchKey) {
  const fake = matchKey.includes("://") ? matchKey : `http://${matchKey}`;
  const origin = parseDownloadOrigin(fake);
  if (!origin) return "";
  try {
    const tabs = await chrome.tabs.query({});
    for (const tab of tabs) {
      if (!tab.url || !tab.title) continue;
      let u;
      try {
        u = new URL(tab.url);
      } catch {
        continue;
      }
      const host = u.hostname.replace(/^\[|\]$/g, "").toLowerCase();
      if (host !== origin.hostname.toLowerCase()) continue;
      const port = u.port || (u.protocol === "https:" ? "443" : "80");
      if (origin.isLocal && String(port) !== String(origin.port)) continue;
      if (!origin.isLocal || String(port) === String(origin.port)) {
        return tab.title;
      }
    }
  } catch (err) {
    console.warn(err);
  }
  return "";
}

async function scanOpenTabs() {
  const tabs = await chrome.tabs.query({});
  let added = 0;
  for (const tab of tabs) {
    if (!tab.url) continue;
    const origin = parseDownloadOrigin(tab.url);
    if (!origin) continue;
    const exists = settings.rules.some((r) => r.matchKey === origin.matchKey);
    if (exists) continue;
    const folder = folderNameFromTitle(tab.title || origin.displayHost, origin.displayHost);
    await upsertRule({
      matchKey: origin.matchKey,
      hostname: origin.hostname,
      port: origin.port,
      isLocal: origin.isLocal,
      folder,
      siteName: tab.title || folder,
      userEdited: false,
    });
    added += 1;
  }
  settings = await loadSettings();
  render();
  flash(added ? `已从标签页导入 ${added} 条规则` : "没有可新增的标签页规则");
}

async function persist(msg) {
  await saveSettings(settings);
  flash(msg);
}

function flash(msg) {
  els.status.textContent = msg;
  clearTimeout(flash._t);
  flash._t = setTimeout(() => {
    els.status.textContent = "";
  }, 2600);
}

function escapeHtml(str) {
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function escapeAttr(str) {
  return escapeHtml(str).replaceAll("'", "&#39;");
}

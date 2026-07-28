import {
  isLocalHost,
  parseDownloadOrigin,
  sanitizeFolderName,
  folderNameFromTitle,
  isWeakFolderName,
} from "../lib/host.js";
import {
  loadSettings,
  saveSettings,
  createRuleId,
  updateRule,
  deleteRule,
  deleteRules,
  batchUpdateRules,
  dedupeRulesByMatchKey,
  normalizeAllFolders,
  upsertRule,
  loadLastRoute,
} from "../lib/storage.js";

const els = {
  enabled: document.getElementById("enabled"),
  defaultFolder: document.getElementById("defaultFolder"),
  localRules: document.getElementById("localRules"),
  siteRules: document.getElementById("siteRules"),
  localEmpty: document.getElementById("localEmpty"),
  siteEmpty: document.getElementById("siteEmpty"),
  pathPreview: document.getElementById("pathPreview"),
  lastRoute: document.getElementById("lastRoute"),
  status: document.getElementById("status"),
  btnAddLocal: document.getElementById("btnAddLocal"),
  btnAddSite: document.getElementById("btnAddSite"),
  btnReloadTabs: document.getElementById("btnReloadTabs"),
  selectAll: document.getElementById("selectAll"),
  selectedCount: document.getElementById("selectedCount"),
  btnBatchFolder: document.getElementById("btnBatchFolder"),
  btnBatchMerge: document.getElementById("btnBatchMerge"),
  btnBatchDelete: document.getElementById("btnBatchDelete"),
  btnDedupe: document.getElementById("btnDedupe"),
  btnNormalize: document.getElementById("btnNormalize"),
  btnAddMulti: document.getElementById("btnAddMulti"),
  folderGroups: document.getElementById("folderGroups"),
  folderSuggestions: document.getElementById("folderSuggestions"),
  dialog: document.getElementById("editDialog"),
  form: document.getElementById("editForm"),
  dialogTitle: document.getElementById("dialogTitle"),
  dialogHint: document.getElementById("dialogHint"),
  editMatch: document.getElementById("editMatch"),
  editFolder: document.getElementById("editFolder"),
  editSiteName: document.getElementById("editSiteName"),
  btnUseTitle: document.getElementById("btnUseTitle"),
  batchFolderDialog: document.getElementById("batchFolderDialog"),
  batchFolderInput: document.getElementById("batchFolderInput"),
};

let settings = null;
let editingId = null;
let preferLocal = false;
let multiMode = false;
const selectedIds = new Set();

init();

async function init() {
  settings = await loadSettings();
  const fixed = await migrateWeakFolders(settings);
  if (fixed > 0) {
    settings = await loadSettings();
  }
  render();
  bind();
  await renderLastRoute();
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.ddr_last_route) renderLastRoute();
  });
  if (fixed > 0) {
    flash(`已自动纠正 ${fixed} 条弱文件夹名（如 o2o）`);
  }
}

async function renderLastRoute() {
  if (!els.lastRoute) return;
  const last = await loadLastRoute();
  if (!last) {
    els.lastRoute.textContent =
      "下载一次后，这里会显示上次分流依据（用于排查 iframe/CDN）。";
    return;
  }
  const when = last.at ? new Date(last.at).toLocaleString() : "";
  const lines = [
    `上次分流 ${when}`,
    `结果：${last.matchKey || "—"} → 文件夹「${last.folder || "—"}」`,
    `依据：${last.source || "—"} ${last.note ? `（${last.note}）` : ""}`,
    last.referrer ? `referrer：${shortUrl(last.referrer)}` : "referrer：（空）",
    last.finalUrl || last.url
      ? `下载：${shortUrl(last.finalUrl || last.url)}`
      : "",
  ].filter(Boolean);
  els.lastRoute.textContent = lines.join(" · ");
}

function shortUrl(u) {
  try {
    const x = new URL(u);
    return x.hostname + (x.pathname.length > 40 ? x.pathname.slice(0, 40) + "…" : x.pathname);
  } catch {
    return String(u || "").slice(0, 80);
  }
}

/** 打开设置页时，把误锁成子域名前缀的文件夹名纠正掉 */
async function migrateWeakFolders(current) {
  let fixed = 0;
  const now = Date.now();
  const nextRules = current.rules.map((r) => {
    if (!isWeakFolderName(r.folder, r.matchKey || r.hostname)) return r;
    const nextFolder = folderNameFromTitle(r.siteName || "", r.matchKey || r.hostname);
    if (!nextFolder || nextFolder === r.folder) return r;
    if (isWeakFolderName(nextFolder, r.matchKey || r.hostname)) return r;
    fixed += 1;
    return {
      ...r,
      folder: nextFolder,
      userEdited: false,
      updatedAt: now,
    };
  });
  if (!fixed) return 0;
  await saveSettings({ ...current, rules: nextRules });
  return fixed;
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
  els.btnAddMulti.addEventListener("click", () => openDialog({ preferLocal: false, multiMode: true }));
  els.btnReloadTabs.addEventListener("click", scanOpenTabs);

  els.selectAll.addEventListener("change", () => {
    const checked = els.selectAll.checked;
    selectedIds.clear();
    if (checked) {
      settings.rules.forEach((r) => selectedIds.add(r.id));
    }
    render();
  });

  els.btnBatchFolder.addEventListener("click", () => {
    if (!selectedIds.size) return;
    els.batchFolderInput.value = "";
    els.batchFolderDialog.returnValue = "";
    els.batchFolderDialog.showModal();
    els.batchFolderInput.focus();
  });

  els.batchFolderDialog.addEventListener("close", async () => {
    if (els.batchFolderDialog.returnValue !== "confirm") return;
    const folder = sanitizeFolderName(els.batchFolderInput.value, "");
    if (!folder) {
      flash("请填写文件夹名称");
      return;
    }
    const count = selectedIds.size;
    settings = await batchUpdateRules([...selectedIds], { folder, userEdited: true });
    selectedIds.clear();
    render();
    flash(`已将 ${count} 条规则设为「${folder}」`);
  });

  els.btnBatchMerge.addEventListener("click", async () => {
    if (selectedIds.size < 2) {
      flash("请至少选择 2 条规则进行合并");
      return;
    }
    const picked = settings.rules.filter((r) => selectedIds.has(r.id));
    const suggested =
      picked.find((r) => r.userEdited)?.folder ||
      mostCommonFolder(picked) ||
      picked[0].folder ||
      "";
    const input = prompt("合并到同一文件夹，请输入文件夹名：", suggested);
    if (input === null) return;
    const folder = sanitizeFolderName(input, suggested || "shared");
    settings = await batchUpdateRules([...selectedIds], { folder, userEdited: true });
    selectedIds.clear();
    render();
    flash(`已合并 ${picked.length} 条规则到「${folder}」`);
  });

  els.btnBatchDelete.addEventListener("click", async () => {
    if (!selectedIds.size) return;
    if (!confirm(`确认删除选中的 ${selectedIds.size} 条规则？`)) return;
    settings = await deleteRules([...selectedIds]);
    selectedIds.clear();
    render();
    flash("已批量删除");
  });

  els.btnDedupe.addEventListener("click", async () => {
    const { settings: next, removed } = await dedupeRulesByMatchKey();
    settings = next;
    selectedIds.clear();
    render();
    flash(removed ? `已去除 ${removed} 条重复规则` : "没有重复规则");
  });

  els.btnNormalize.addEventListener("click", async () => {
    const { settings: next, changed } = await normalizeAllFolders();
    settings = next;
    render();
    flash(changed ? `已规范化 ${changed} 个文件夹名` : "文件夹名已全部合规");
  });

  els.btnUseTitle.addEventListener("click", async () => {
    const firstLine = els.editMatch.value.trim().split(/\n/).map((s) => s.trim()).filter(Boolean)[0];
    if (!firstLine) {
      flash("请先填写匹配地址");
      return;
    }
    const title = await titleForMatch(firstLine);
    if (!title) {
      flash("未找到匹配的打开标签页");
      return;
    }
    els.editSiteName.value = title;
    els.editFolder.value = folderNameFromTitle(title, firstLine);
  });

  els.form.addEventListener("submit", (e) => {
    const lines = parseMatchLines(els.editMatch.value);
    if (!lines.length) {
      e.preventDefault();
      flash("请填写至少一个匹配地址");
      return;
    }
    if (!els.editFolder.value.trim()) {
      const siteName = els.editSiteName.value.trim() || lines[0];
      els.editFolder.value = folderNameFromTitle(siteName, lines[0]);
    }
  });

  els.dialog.addEventListener("close", async () => {
    if (els.dialog.returnValue !== "confirm") {
      editingId = null;
      multiMode = false;
      return;
    }
    await saveDialog();
  });
}

function render() {
  els.enabled.checked = Boolean(settings.enabled);
  els.defaultFolder.value = settings.defaultFolder || "";

  // 清理已不存在的选中项
  const validIds = new Set(settings.rules.map((r) => r.id));
  [...selectedIds].forEach((id) => {
    if (!validIds.has(id)) selectedIds.delete(id);
  });

  const local = settings.rules.filter((r) => r.isLocal);
  const sites = settings.rules.filter((r) => !r.isLocal);
  const folderCount = countByFolder(settings.rules);

  els.localRules.innerHTML = local.map((r) => ruleCardHtml(r, folderCount)).join("");
  els.siteRules.innerHTML = sites.map((r) => ruleCardHtml(r, folderCount)).join("");
  els.localEmpty.hidden = local.length > 0;
  els.siteEmpty.hidden = sites.length > 0;

  const previewRule = local[0] || sites[0];
  els.pathPreview.textContent = previewRule?.folder || settings.defaultFolder || "站点名";

  els.selectedCount.textContent = `已选 ${selectedIds.size}`;
  const hasSel = selectedIds.size > 0;
  els.btnBatchFolder.disabled = !hasSel;
  els.btnBatchMerge.disabled = selectedIds.size < 2;
  els.btnBatchDelete.disabled = !hasSel;
  els.selectAll.checked =
    settings.rules.length > 0 && selectedIds.size === settings.rules.length;
  els.selectAll.indeterminate =
    selectedIds.size > 0 && selectedIds.size < settings.rules.length;

  renderFolderGroups(folderCount);
  renderFolderSuggestions();
  bindCardEvents();
}

function ruleCardHtml(rule, folderCount) {
  const badge = rule.userEdited
    ? `<span class="badge manual">已手动命名</span>`
    : `<span class="badge auto">跟随标题</span>`;
  const shared = folderCount.get(rule.folder) || 0;
  const sharedBadge =
    shared > 1 ? `<span class="badge shared">同文件夹 ${shared}</span>` : "";
  const checked = selectedIds.has(rule.id) ? "checked" : "";
  return `
    <article class="rule-card" data-id="${rule.id}">
      <label class="rule-check">
        <input type="checkbox" data-action="select" ${checked} />
      </label>
      <div class="rule-main">
        <p class="host">${escapeHtml(rule.matchKey)}${badge}${sharedBadge}</p>
        <p class="meta">${escapeHtml(rule.siteName || "—")}</p>
      </div>
      <label class="folder-field">
        <input
          class="folder-chip"
          data-action="folder"
          value="${escapeAttr(rule.folder)}"
          list="folderSuggestions"
          aria-label="下载文件夹"
        />
      </label>
      <div class="actions">
        <button type="button" class="btn link" data-action="refresh">读取标题</button>
        <button type="button" class="btn link" data-action="edit">编辑</button>
        <button type="button" class="btn link danger" data-action="delete">删除</button>
      </div>
    </article>
  `;
}

function renderFolderGroups(folderCount) {
  const shared = [...folderCount.entries()]
    .filter(([, n]) => n > 1)
    .sort((a, b) => b[1] - a[1]);

  if (!shared.length) {
    els.folderGroups.innerHTML =
      '<p class="empty group-empty">暂无多域名共用文件夹。勾选规则后点「合并到同一文件夹」，或添加时多行填写域名。</p>';
    return;
  }

  els.folderGroups.innerHTML = shared
    .map(
      ([folder, count]) => `
        <button type="button" class="folder-group-card" data-select-folder="${escapeAttr(folder)}" title="选中这组规则">
          <p class="group-folder">${escapeHtml(folder)}</p>
          <p class="group-meta">${count} 个域名</p>
        </button>
      `
    )
    .join("");

  els.folderGroups.querySelectorAll("[data-select-folder]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const folder = btn.getAttribute("data-select-folder");
      selectedIds.clear();
      settings.rules.filter((r) => r.folder === folder).forEach((r) => selectedIds.add(r.id));
      render();
      flash(`已选中「${folder}」下的规则`);
    });
  });
}

function renderFolderSuggestions() {
  const folders = [...new Set(settings.rules.map((r) => r.folder).filter(Boolean))].sort();
  els.folderSuggestions.innerHTML = folders
    .map((f) => `<option value="${escapeAttr(f)}"></option>`)
    .join("");
}

function bindCardEvents() {
  document.querySelectorAll(".rule-card").forEach((card) => {
    const id = card.dataset.id;

    card.querySelector('[data-action="select"]').addEventListener("change", (e) => {
      if (e.target.checked) selectedIds.add(id);
      else selectedIds.delete(id);
      render();
    });

    const folderInput = card.querySelector('[data-action="folder"]');
    const commitFolder = async () => {
      const folder = sanitizeFolderName(folderInput.value, "untitled");
      folderInput.value = folder;
      const rule = settings.rules.find((r) => r.id === id);
      if (rule && rule.folder === folder && rule.userEdited) return;
      await updateRule(id, { folder, userEdited: true });
      settings = await loadSettings();
      render();
      flash("已更新文件夹名称");
    };
    folderInput.addEventListener("change", commitFolder);
    folderInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        folderInput.blur();
      }
    });

    card.querySelector('[data-action="edit"]').addEventListener("click", () => {
      const rule = settings.rules.find((r) => r.id === id);
      openDialog({ rule });
    });

    card.querySelector('[data-action="delete"]').addEventListener("click", async () => {
      const rule = settings.rules.find((r) => r.id === id);
      if (!confirm(`删除规则 ${rule?.matchKey || ""}？`)) return;
      settings = await deleteRule(id);
      selectedIds.delete(id);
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

function openDialog({ rule = null, preferLocal: localPref = false, multiMode: forceMulti = false } = {}) {
  editingId = rule?.id || null;
  preferLocal = Boolean(rule?.isLocal ?? localPref);
  multiMode = Boolean(forceMulti || !rule);

  if (rule) {
    els.dialogTitle.textContent = "编辑规则";
    els.dialogHint.textContent =
      "可改成多行域名：保存后这些域名都会使用同一文件夹；当前规则会更新为首行，其余新增。";
    els.editMatch.value = rule.matchKey;
    els.editFolder.value = rule.folder || "";
    els.editSiteName.value = rule.siteName || "";
  } else if (forceMulti) {
    els.dialogTitle.textContent = "多域名 → 同一文件夹";
    els.dialogHint.textContent = "每行一个域名或 localhost:端口，全部下载到下方同一文件夹";
    els.editMatch.value = "";
    els.editFolder.value = "";
    els.editSiteName.value = "";
  } else {
    els.dialogTitle.textContent = preferLocal ? "添加本地规则" : "添加网站规则";
    els.dialogHint.textContent = preferLocal
      ? "本地地址请带上端口。多个地址换行填写可共用文件夹。"
      : "填写主机名。多个域名换行填写可共用同一文件夹。";
    els.editMatch.value = preferLocal ? "localhost:3100" : "";
    els.editFolder.value = "";
    els.editSiteName.value = "";
  }

  els.btnUseTitle.hidden = false;
  els.dialog.returnValue = "";
  els.dialog.showModal();
  els.editMatch.focus();
}

async function saveDialog() {
  const lines = parseMatchLines(els.editMatch.value);
  const origins = [];
  for (const line of lines) {
    const origin = normalizeMatchInput(line, preferLocal);
    if (!origin) {
      flash(`匹配地址无效：${line}`);
      editingId = null;
      multiMode = false;
      return;
    }
    origins.push(origin);
  }
  if (!origins.length) {
    flash("请填写至少一个匹配地址");
    editingId = null;
    multiMode = false;
    return;
  }

  const siteName = els.editSiteName.value.trim() || origins[0].displayHost;
  const folder = sanitizeFolderName(
    els.editFolder.value || folderNameFromTitle(siteName, origins[0].displayHost),
    origins[0].displayHost
  );

  const now = Date.now();
  let rules = [...settings.rules];

  // 编辑单条时：首行更新原规则，其余行新增/覆盖同 matchKey
  if (editingId) {
    const first = origins[0];
    rules = rules.map((r) => {
      if (r.id !== editingId) return r;
      return {
        ...r,
        matchKey: first.matchKey,
        hostname: first.hostname,
        port: first.port,
        isLocal: first.isLocal,
        folder,
        siteName,
        userEdited: true,
        updatedAt: now,
      };
    });
    for (const origin of origins.slice(1)) {
      rules = upsertRuleInList(rules, origin, folder, siteName, now);
    }
  } else {
    for (const origin of origins) {
      rules = upsertRuleInList(rules, origin, folder, siteName, now);
    }
  }

  settings.rules = rules;
  await saveSettings(settings);
  settings = await loadSettings();
  render();
  flash(
    origins.length > 1
      ? `已保存 ${origins.length} 个域名到「${folder}」`
      : "规则已保存"
  );
  editingId = null;
  multiMode = false;
}

function upsertRuleInList(rules, origin, folder, siteName, now) {
  const idx = rules.findIndex((r) => r.matchKey === origin.matchKey);
  if (idx >= 0) {
    const next = [...rules];
    next[idx] = {
      ...next[idx],
      hostname: origin.hostname,
      port: origin.port,
      isLocal: origin.isLocal,
      folder,
      siteName: siteName || next[idx].siteName,
      userEdited: true,
      updatedAt: now,
    };
    return next;
  }
  return [
    {
      id: createRuleId(),
      matchKey: origin.matchKey,
      hostname: origin.hostname,
      port: origin.port,
      isLocal: origin.isLocal,
      folder,
      siteName: siteName || origin.displayHost,
      userEdited: true,
      createdAt: now,
      updatedAt: now,
    },
    ...rules,
  ];
}

function parseMatchLines(text) {
  return String(text || "")
    .split(/[\n,;，；]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function normalizeMatchInput(input, forceLocalHint) {
  let value = input.trim();
  if (!value) return null;
  if (!/^https?:\/\//i.test(value)) {
    value = `http://${value}`;
  }
  const origin = parseDownloadOrigin(value);
  if (!origin) return null;
  if (forceLocalHint && !origin.isLocal && !isLocalHost(origin.hostname)) {
    // 仍按解析结果
  }
  return origin;
}

function countByFolder(rules) {
  const map = new Map();
  for (const r of rules) {
    if (!r.folder) continue;
    map.set(r.folder, (map.get(r.folder) || 0) + 1);
  }
  return map;
}

function mostCommonFolder(rules) {
  const map = countByFolder(rules);
  let best = "";
  let n = 0;
  for (const [folder, count] of map) {
    if (count > n) {
      best = folder;
      n = count;
    }
  }
  return best;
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
  }, 2800);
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

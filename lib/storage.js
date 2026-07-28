import { sanitizeFolderName } from "./host.js";

const STORAGE_KEY = "ddr_settings";
const LAST_ROUTE_KEY = "ddr_last_route";

export const DEFAULT_SETTINGS = {
  enabled: true,
  /** 未匹配规则时的兜底子目录，空字符串表示直接落在下载根目录 */
  defaultFolder: "",
  rules: [],
};

export async function loadSettings() {
  const data = await chrome.storage.local.get(STORAGE_KEY);
  const raw = data[STORAGE_KEY] || {};
  return {
    ...DEFAULT_SETTINGS,
    ...raw,
    rules: Array.isArray(raw.rules) ? raw.rules : [],
  };
}

export async function saveSettings(settings) {
  const next = {
    enabled: Boolean(settings.enabled),
    defaultFolder: String(settings.defaultFolder || "").trim(),
    rules: Array.isArray(settings.rules) ? settings.rules : [],
  };
  await chrome.storage.local.set({ [STORAGE_KEY]: next });
  return next;
}

export async function saveLastRoute(info) {
  try {
    await chrome.storage.local.set({ [LAST_ROUTE_KEY]: info });
  } catch (err) {
    console.warn("[ddr] saveLastRoute", err);
  }
}

export async function loadLastRoute() {
  const data = await chrome.storage.local.get(LAST_ROUTE_KEY);
  return data[LAST_ROUTE_KEY] || null;
}

export function createRuleId() {
  if (globalThis.crypto?.randomUUID) return crypto.randomUUID();
  return `r_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

export function findRule(settings, matchKey) {
  return settings.rules.find((r) => r.matchKey === matchKey) || null;
}

export async function upsertRule(partial) {
  const settings = await loadSettings();
  const existing = findRule(settings, partial.matchKey);
  const now = Date.now();

  if (existing) {
    const next = {
      ...existing,
      ...partial,
      id: existing.id,
      updatedAt: now,
    };
    settings.rules = settings.rules.map((r) => (r.id === existing.id ? next : r));
    await saveSettings(settings);
    return next;
  }

  const created = {
    id: createRuleId(),
    matchKey: partial.matchKey,
    hostname: partial.hostname,
    port: partial.port || "",
    isLocal: Boolean(partial.isLocal),
    folder: partial.folder,
    siteName: partial.siteName || partial.folder,
    userEdited: Boolean(partial.userEdited),
    createdAt: now,
    updatedAt: now,
  };
  settings.rules = [created, ...settings.rules];
  await saveSettings(settings);
  return created;
}

export async function updateRule(id, patch) {
  const settings = await loadSettings();
  let updated = null;
  settings.rules = settings.rules.map((r) => {
    if (r.id !== id) return r;
    updated = {
      ...r,
      ...patch,
      id: r.id,
      updatedAt: Date.now(),
    };
    return updated;
  });
  if (!updated) throw new Error("规则不存在");
  await saveSettings(settings);
  return updated;
}

export async function deleteRule(id) {
  const settings = await loadSettings();
  settings.rules = settings.rules.filter((r) => r.id !== id);
  await saveSettings(settings);
  return settings;
}

export async function deleteRules(ids) {
  const idSet = new Set(ids);
  const settings = await loadSettings();
  settings.rules = settings.rules.filter((r) => !idSet.has(r.id));
  await saveSettings(settings);
  return settings;
}

export async function batchUpdateRules(ids, patch) {
  const idSet = new Set(ids);
  const settings = await loadSettings();
  const now = Date.now();
  settings.rules = settings.rules.map((r) => {
    if (!idSet.has(r.id)) return r;
    return {
      ...r,
      ...patch,
      id: r.id,
      updatedAt: now,
    };
  });
  await saveSettings(settings);
  return settings;
}

/** 按 matchKey 去重，保留最近更新的一条 */
export async function dedupeRulesByMatchKey() {
  const settings = await loadSettings();
  const best = new Map();
  for (const rule of settings.rules) {
    const prev = best.get(rule.matchKey);
    if (!prev || (rule.updatedAt || 0) >= (prev.updatedAt || 0)) {
      best.set(rule.matchKey, rule);
    }
  }
  const before = settings.rules.length;
  settings.rules = [...best.values()];
  await saveSettings(settings);
  return { settings, removed: before - settings.rules.length };
}

/** 规范化所有文件夹名 */
export async function normalizeAllFolders() {
  const settings = await loadSettings();
  let changed = 0;
  const now = Date.now();
  settings.rules = settings.rules.map((r) => {
    const folder = sanitizeFolderName(r.folder, "untitled");
    if (folder === r.folder) return r;
    changed += 1;
    return { ...r, folder, updatedAt: now };
  });
  await saveSettings(settings);
  return { settings, changed };
}

import { parseDownloadOrigin, folderNameFromTitle, sanitizeFolderName } from "./lib/host.js";
import { loadSettings, findRule, upsertRule } from "./lib/storage.js";

chrome.action.onClicked.addListener(() => {
  chrome.runtime.openOptionsPage();
});

chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason === "install") {
    chrome.runtime.openOptionsPage();
  }
});

chrome.downloads.onDeterminingFilename.addListener((item, suggest) => {
  handleDownload(item, suggest).catch((err) => {
    console.error("[ddr] handleDownload failed", err);
    suggest({ filename: item.filename, conflictAction: "uniquify" });
  });
  return true;
});

async function handleDownload(item, suggest) {
  const settings = await loadSettings();
  if (!settings.enabled) {
    suggest({ filename: item.filename, conflictAction: "uniquify" });
    return;
  }

  const origin = await resolveOrigin(item);
  if (!origin) {
    const fallback = sanitizeFolderName(settings.defaultFolder, "");
    suggest({
      filename: joinPath(fallback, item.filename),
      conflictAction: "uniquify",
    });
    return;
  }

  let rule = findRule(settings, origin.matchKey);
  const tabInfo = await findRelatedTab(origin, item);

  if (!rule) {
    const siteName = tabInfo?.title || origin.displayHost;
    const folder = folderNameFromTitle(siteName, origin.displayHost);
    rule = await upsertRule({
      matchKey: origin.matchKey,
      hostname: origin.hostname,
      port: origin.port,
      isLocal: origin.isLocal,
      folder,
      siteName: String(siteName || folder).trim(),
      userEdited: false,
    });
  } else if (tabInfo?.title) {
    // 同步最近检测到的站点名；未手动改过文件夹名时，本地规则可用新标题刷新
    const patch = { siteName: tabInfo.title };
    if (origin.isLocal && !rule.userEdited) {
      const nextFolder = folderNameFromTitle(tabInfo.title, origin.displayHost);
      if (nextFolder && nextFolder !== rule.folder) {
        patch.folder = nextFolder;
      }
    }
    rule = await upsertRule({
      matchKey: rule.matchKey,
      hostname: rule.hostname,
      port: rule.port,
      isLocal: rule.isLocal,
      folder: patch.folder || rule.folder,
      siteName: patch.siteName,
      userEdited: rule.userEdited,
    });
  }

  const folder = sanitizeFolderName(rule.folder, origin.displayHost);
  suggest({
    filename: joinPath(folder, item.filename),
    conflictAction: "uniquify",
  });
}

async function resolveOrigin(item) {
  const candidates = [item.finalUrl, item.url, item.referrer].filter(Boolean);
  for (const candidate of candidates) {
    const origin = parseDownloadOrigin(candidate);
    if (origin) return origin;
  }

  // blob / data 下载：尝试从发起标签页推断
  if (item.referrer) {
    const origin = parseDownloadOrigin(item.referrer);
    if (origin) return origin;
  }

  try {
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    if (tab?.url) {
      return parseDownloadOrigin(tab.url);
    }
  } catch {
    // ignore
  }
  return null;
}

async function findRelatedTab(origin, item) {
  try {
    const tabs = await chrome.tabs.query({});
    const targetHost = origin.hostname.toLowerCase();
    const targetPort = String(origin.port || "");

    const scored = [];
    for (const tab of tabs) {
      if (!tab.url) continue;
      let u;
      try {
        u = new URL(tab.url);
      } catch {
        continue;
      }
      const host = u.hostname.replace(/^\[|\]$/g, "").toLowerCase();
      if (host !== targetHost) continue;
      const port = u.port || (u.protocol === "https:" ? "443" : u.protocol === "http:" ? "80" : "");
      if (origin.isLocal && String(port) !== targetPort) continue;

      let score = 10;
      if (item.referrer && tab.url.startsWith(item.referrer.slice(0, 64))) score += 5;
      if (tab.active) score += 3;
      scored.push({ tab, score });
    }

    scored.sort((a, b) => b.score - a.score);
    const best = scored[0]?.tab;
    if (!best) return null;
    return { title: best.title || "", url: best.url || "" };
  } catch (err) {
    console.warn("[ddr] findRelatedTab", err);
    return null;
  }
}

function joinPath(folder, filename) {
  const name = filename || "download";
  if (!folder) return name;
  return `${folder.replace(/\/+$/, "")}/${name}`;
}

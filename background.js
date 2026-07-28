import {
  parseDownloadOrigin,
  folderNameFromTitle,
  sanitizeFolderName,
  isWeakFolderName,
  fileBasename,
  sameSiteHint,
  isCdnLikeHost,
} from "./lib/host.js";
import { loadSettings, findRule, upsertRule, saveLastRoute } from "./lib/storage.js";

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
    suggest({ filename: fileBasename(item.filename), conflictAction: "uniquify" });
  });
  return true;
});

async function handleDownload(item, suggest) {
  const settings = await loadSettings();
  if (!settings.enabled) {
    suggest({ filename: fileBasename(item.filename), conflictAction: "uniquify" });
    return;
  }

  const { origin, debug } = await resolveOrigin(item);
  if (!origin) {
    const fallback = sanitizeFolderName(settings.defaultFolder, "");
    await saveLastRoute({
      ...debug,
      folder: fallback || "(下载根目录)",
      reason: "未解析到域名",
    });
    suggest({
      filename: joinPath(fallback, item.filename),
      conflictAction: "uniquify",
    });
    return;
  }

  let rule = findRule(settings, origin.matchKey);
  const tabInfo = await findRelatedTab(origin, item);
  const baseName = fileBasename(item.filename);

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
  } else {
    rule = await maybeRefreshRule(rule, origin, tabInfo);
  }

  const folder = sanitizeFolderName(rule.folder, origin.displayHost);
  await saveLastRoute({
    ...debug,
    matchKey: origin.matchKey,
    folder,
    siteName: rule.siteName || "",
    file: baseName,
  });

  suggest({
    filename: joinPath(folder, baseName),
    conflictAction: "uniquify",
  });
}

/**
 * 同步站点名；纠正弱文件夹名（如误锁成 o2o）。
 * 弱名即使 userEdited=true 也纠正——那不是有意义的手动命名。
 */
async function maybeRefreshRule(rule, origin, tabInfo) {
  if (!tabInfo?.title) return rule;

  const patch = {};
  if (tabInfo.title && tabInfo.title !== rule.siteName) {
    patch.siteName = tabInfo.title;
  }

  const nextFolder = folderNameFromTitle(tabInfo.title, origin.displayHost);
  const weak = isWeakFolderName(rule.folder, origin.displayHost);
  const better =
    nextFolder &&
    nextFolder !== rule.folder &&
    !isWeakFolderName(nextFolder, origin.displayHost);

  const shouldRefreshFolder =
    better && (weak || (origin.isLocal && !rule.userEdited));

  if (shouldRefreshFolder) {
    patch.folder = nextFolder;
    if (weak) patch.userEdited = false;
  }

  if (!Object.keys(patch).length) return rule;

  return upsertRule({
    matchKey: rule.matchKey,
    hostname: rule.hostname,
    port: rule.port,
    isLocal: rule.isLocal,
    folder: patch.folder || rule.folder,
    siteName: patch.siteName || rule.siteName,
    userEdited: patch.userEdited !== undefined ? patch.userEdited : rule.userEdited,
  });
}

/**
 * 解析分流用的「业务站点」来源。
 *
 * 优先级（贴合用户感知的地址栏）：
 * 1. 地址栏 vs referrer 不一致（典型：o2o 页里嵌 yly iframe）→ 用当前标签页
 * 2. 有用的 referrer（非 CDN、且 ≠ 下载域名）
 * 3. 下载是 CDN 时回退当前标签页
 * 4. 下载 URL 本身
 */
async function resolveOrigin(item) {
  const debug = {
    at: Date.now(),
    referrer: item.referrer || "",
    url: item.url || "",
    finalUrl: item.finalUrl || "",
    source: "",
    note: "",
  };

  const downloadOrigin =
    parseDownloadOrigin(item.url) || parseDownloadOrigin(item.finalUrl) || null;
  const referrerOrigin = item.referrer ? parseDownloadOrigin(item.referrer) : null;
  const tabOrigin = await getActiveTabOrigin();

  // 0) iframe：地址栏是 o2o.jd.com，referrer 却是嵌套的 yly.jd.com
  //    用户认为自己在 o2o 下载，应以标签页为准
  if (tabOrigin && referrerOrigin && shouldPreferTabOverReferrer(tabOrigin, referrerOrigin, downloadOrigin)) {
    debug.source = "activeTab";
    debug.note = `地址栏 ${tabOrigin.hostname} 与 iframe/referrer ${referrerOrigin.hostname} 不一致，使用地址栏`;
    return { origin: tabOrigin, debug };
  }

  // 1) 有用的 referrer：必须是「业务页」，不能是文件服务器自己
  if (referrerOrigin && isUsefulPageOrigin(referrerOrigin, downloadOrigin)) {
    debug.source = "referrer";
    debug.note = "发起页与下载域名不同，且不像 CDN";
    return { origin: referrerOrigin, debug };
  }
  if (referrerOrigin && !isUsefulPageOrigin(referrerOrigin, downloadOrigin)) {
    debug.note = `忽略 referrer（${referrerOrigin.hostname} 像 CDN/与下载同域）`;
  }

  // 2) 当前标签页：下载为 CDN / blob / 同站时，用标签页当业务站
  if (tabOrigin) {
    const blobish = isBlobishDownload(item);
    const related =
      !downloadOrigin || sameSiteHint(tabOrigin.hostname, downloadOrigin.hostname);
    const tabBetterThanCdn =
      downloadOrigin &&
      isCdnLikeHost(downloadOrigin.hostname) &&
      !isCdnLikeHost(tabOrigin.hostname) &&
      sameSiteHint(tabOrigin.hostname, downloadOrigin.hostname);

    if (blobish || tabBetterThanCdn || (related && !isCdnLikeHost(tabOrigin.hostname))) {
      debug.source = "activeTab";
      debug.note =
        debug.note ||
        (tabBetterThanCdn
          ? "下载是 CDN，改用当前标签业务域"
          : "使用当前标签页");
      return { origin: tabOrigin, debug };
    }
  }

  // 3) 退回下载 URL（直链打开 CDN 文件等）
  if (downloadOrigin) {
    debug.source = "downloadUrl";
    debug.note = debug.note || "无可用页面上下文，使用下载地址";
    return { origin: downloadOrigin, debug };
  }

  if (referrerOrigin) {
    debug.source = "referrer-fallback";
    return { origin: referrerOrigin, debug };
  }

  debug.source = "none";
  return { origin: null, debug };
}

/** 地址栏与 referrer 不同宿主时，判断是否应采信地址栏（嵌套 iframe 业务域） */
function shouldPreferTabOverReferrer(tabOrigin, referrerOrigin, downloadOrigin) {
  const tabHost = tabOrigin.hostname.toLowerCase();
  const refHost = referrerOrigin.hostname.toLowerCase();
  if (tabHost === refHost) return false;
  if (isCdnLikeHost(tabHost)) return false;

  // 同公司主域：o2o.jd.com 页内嵌 yly.jd.com iframe
  if (sameSiteHint(tabHost, refHost)) return true;

  // 下载落在地址栏同站 CDN：storage.jd.com + 标签 o2o.jd.com
  if (
    downloadOrigin &&
    sameSiteHint(tabHost, downloadOrigin.hostname) &&
    (isCdnLikeHost(downloadOrigin.hostname) || sameSiteHint(refHost, downloadOrigin.hostname))
  ) {
    return true;
  }
  return false;
}

function isUsefulPageOrigin(pageOrigin, downloadOrigin) {
  if (!pageOrigin) return false;
  if (isCdnLikeHost(pageOrigin.hostname)) return false;
  if (
    downloadOrigin &&
    pageOrigin.hostname.toLowerCase() === downloadOrigin.hostname.toLowerCase()
  ) {
    // referrer 与文件同域 → CDN 自指，不是业务页
    return false;
  }
  return true;
}

function isBlobishDownload(item) {
  return [item.url, item.finalUrl].some((u) => /^blob:|^data:/i.test(String(u || "")));
}

async function getActiveTabOrigin() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    if (!tab?.url) return null;
    return parseDownloadOrigin(tab.url);
  } catch {
    return null;
  }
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
      const port = u.port || (u.protocol === "https:" ? "443" : u.protocol === "http:" ? "80" : "");

      let score = 0;
      if (host === targetHost) {
        if (origin.isLocal && String(port) !== targetPort) continue;
        score = 30;
      } else if (sameSiteHint(host, targetHost) && !isCdnLikeHost(host)) {
        // 同主域的业务标签（o2o ↔ storage）用于取标题
        score = 15;
      } else {
        continue;
      }

      if (item.referrer && tab.url.startsWith(item.referrer.slice(0, 64))) score += 5;
      if (tab.active) score += 3;
      if (!isCdnLikeHost(host)) score += 2;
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
  const name = fileBasename(filename);
  if (!folder) return name;
  return `${folder.replace(/\/+$/, "")}/${name}`;
}

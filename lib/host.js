/** 判断是否为本地 / 内网调试地址 */
export function isLocalHost(hostname) {
  if (!hostname) return false;
  const host = hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (host === "localhost" || host === "127.0.0.1" || host === "::1") return true;
  if (/^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host)) return true;
  if (/^192\.168\.\d{1,3}\.\d{1,3}$/.test(host)) return true;
  if (/^172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}$/.test(host)) return true;
  return false;
}

/** 从 URL 解析主机信息；本地地址保留端口 */
export function parseDownloadOrigin(urlString) {
  try {
    const url = new URL(urlString);
    if (!url.hostname || url.protocol === "blob:" || url.protocol === "data:") {
      return null;
    }
    const hostname = url.hostname.replace(/^\[|\]$/g, "");
    const port = url.port || defaultPort(url.protocol);
    const local = isLocalHost(hostname);
    const matchKey = local ? `${hostname}:${port}` : hostname;
    return {
      hostname,
      port,
      protocol: url.protocol,
      isLocal: local,
      matchKey,
      displayHost: local ? `${hostname}:${port}` : hostname,
    };
  } catch {
    return null;
  }
}

function defaultPort(protocol) {
  if (protocol === "https:") return "443";
  if (protocol === "http:") return "80";
  return "";
}

/** 清洗为可用文件夹名 */
export function sanitizeFolderName(name, fallback = "untitled") {
  const cleaned = String(name || "")
    .replace(/[\\/:*?"<>|]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^\.+/, "")
    .slice(0, 80);
  return cleaned || fallback;
}

/** 从页面标题推导文件夹名 */
export function folderNameFromTitle(title, fallbackHost) {
  let t = String(title || "").trim();
  // 常见后缀：Xxx - App / Xxx | App
  t = t.replace(/\s*[-–—|·•]\s*.+$/, "").trim() || t;
  t = t.replace(/\s*[丨｜]\s*.+$/, "").trim() || t;
  return sanitizeFolderName(t, sanitizeFolderName(fallbackHost, "local"));
}

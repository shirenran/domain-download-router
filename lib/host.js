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

/** 仅接受 http(s)，避免 chrome-extension / file / about 建垃圾规则 */
export function isHttpProtocol(protocol) {
  return protocol === "http:" || protocol === "https:";
}

/** 从 URL 解析主机信息；本地地址保留端口 */
export function parseDownloadOrigin(urlString) {
  try {
    const url = new URL(urlString);
    if (!url.hostname || !isHttpProtocol(url.protocol)) {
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

/** 去掉路径，只留文件名 */
export function fileBasename(filename) {
  const name = String(filename || "download").replace(/^.*[\\/]/, "").trim();
  return name || "download";
}

/** 主机名第一段，如 o2o.jd.com → o2o */
export function hostLabel(hostname) {
  return String(hostname || "")
    .replace(/^\[|\]$/g, "")
    .split(":")[0]
    .split(".")[0]
    .toLowerCase();
}

/**
 * 标题是否像弱文件夹名（空 / 只是子域名前缀 / 极短 ASCII）
 * 例：o2o、cdn、www；中文短名如「全渠道」不算弱
 */
export function isWeakFolderName(folder, displayHost) {
  const f = String(folder || "").trim().toLowerCase();
  if (!f) return true;
  const label = hostLabel(displayHost);
  if (label && f === label) return true;
  if (/^[a-z0-9._-]{1,3}$/i.test(f)) return true;
  return false;
}

/**
 * 从页面标题推导文件夹名。
 * 标题常见「o2o - 全渠道履约平台」：不要死取分隔符前一段（会得到无意义的 o2o），
 * 应选更有描述性的一段，并跳过与子域名相同的短前缀。
 */
export function folderNameFromTitle(title, fallbackHost) {
  const raw = String(title || "").trim();
  const fallback = sanitizeFolderName(fallbackHost, "local");
  if (!raw) return fallback;

  const parts = raw
    .split(/\s*[-–—|·•丨｜]\s*/)
    .map((p) => p.trim())
    .filter(Boolean);

  let picked = raw;
  if (parts.length >= 2) {
    const ranked = [...parts].sort((a, b) => b.length - a.length);
    picked =
      ranked.find((p) => !isWeakFolderName(p, fallbackHost)) || ranked[0];
  }

  const folder = sanitizeFolderName(picked, fallback);
  // 若仍弱（例如标题本身就是 "o2o"），退回主机名
  if (isWeakFolderName(folder, fallbackHost) && fallback && !isWeakFolderName(fallback, fallbackHost)) {
    return fallback;
  }
  return folder;
}

/** 粗略主域：a.b.c.com → b.c.com；a.com → a.com */
export function registrableHint(hostname) {
  const parts = String(hostname || "")
    .replace(/^\[|\]$/g, "")
    .toLowerCase()
    .split(".")
    .filter(Boolean);
  if (parts.length <= 2) return parts.join(".");
  return parts.slice(-2).join(".");
}

export function sameSiteHint(hostA, hostB) {
  const a = String(hostA || "").toLowerCase();
  const b = String(hostB || "").toLowerCase();
  if (!a || !b) return false;
  if (a === b) return true;
  return registrableHint(a) === registrableHint(b);
}

/**
 * 像对象存储 / CDN / 静态资源域名（不宜作为「业务站点」分流键）
 * 例：storage.jd.com、cdn.example.com
 */
export function isCdnLikeHost(hostname) {
  const host = String(hostname || "").toLowerCase();
  if (!host) return false;
  const label = hostLabel(host);
  if (
    /^(storage|storages|cdn|cdn\d*|static|statics|assets|asset|oss|s3|download|downloads|file|files|img|image|images|media|res|resource|resources|dl|obj|object|bucket)$/i.test(
      label
    )
  ) {
    return true;
  }
  // 路径型对象存储常见多级：xxx.storage.jd.com 已由 label=xxx 覆盖不到时
  if (/(^|\.)(storage|cdn|oss|s3|static)\./i.test(host)) return true;
  return false;
}


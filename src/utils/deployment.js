const CUSTOM_API_BASE_KEY = "iptv-api-base-url";

export const isStaticDeployment =
  import.meta.env.VITE_STATIC_DEPLOYMENT === "true";

export const envApiBaseUrl = (import.meta.env.VITE_API_BASE_URL || "")
  .trim()
  .replace(/\/+$/, "");

export const publicCorsProxyUrl =
  "https://streamrelay.sapis.workers.dev/proxy?url=";

export function isHttpsPage() {
  return (
    typeof window !== "undefined" && window.location.protocol === "https:"
  );
}

export function getCustomApiBaseUrl() {
  try {
    const raw = localStorage.getItem(CUSTOM_API_BASE_KEY);
    return raw ? raw.trim().replace(/\/+$/, "") : "";
  } catch {
    return "";
  }
}

export function setCustomApiBaseUrl(url) {
  const normalized = (url || "")
    .trim()
    .replace(/\/api(?:\/stream-proxy)?\/?$/i, "")
    .replace(/\/+$/, "");
  try {
    if (normalized) {
      localStorage.setItem(CUSTOM_API_BASE_KEY, normalized);
    } else {
      localStorage.removeItem(CUSTOM_API_BASE_KEY);
    }
  } catch {
    // Ignore storage errors
  }
  return normalized;
}

export function getApiBaseUrl() {
  return getCustomApiBaseUrl() || envApiBaseUrl;
}

export function hasServerProxy() {
  return !isStaticDeployment || Boolean(getApiBaseUrl());
}

export const apiBaseUrl = getApiBaseUrl();
export const shouldUseServerProxy = hasServerProxy();

export function buildApiUrl(path) {
  const base = getApiBaseUrl();
  return base ? `${base}${path}` : path;
}

export function buildPublicProxyUrl(targetUrl) {
  if (!targetUrl) return targetUrl;
  return `${publicCorsProxyUrl}${encodeURIComponent(targetUrl)}`;
}

/**
 * Checks whether an http:// stream URL is eligible for automatic https:// upgrade
 * on HTTPS pages (domain hostname with default port 80 or no explicit port).
 */
export function upgradeHttpToHttpsIfEligible(rawUrl) {
  if (!rawUrl || typeof rawUrl !== "string") return null;
  const trimmed = rawUrl.trim();
  if (!/^http:\/\//i.test(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    const isIpv4 = /^\d+\.\d+\.\d+\.\d+$/.test(parsed.hostname);
    const isIpv6 = parsed.hostname.startsWith("[");
    if (isIpv4 || isIpv6) return null;
    if (parsed.port && parsed.port !== "80") return null;
    parsed.protocol = "https:";
    parsed.port = "";
    return parsed.toString();
  } catch {
    return null;
  }
}

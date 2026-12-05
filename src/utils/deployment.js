export const isStaticDeployment =
  import.meta.env.VITE_STATIC_DEPLOYMENT === "true";

export const apiBaseUrl = (import.meta.env.VITE_API_BASE_URL || "")
  .trim()
  .replace(/\/+$/, "");

export const shouldUseServerProxy = !isStaticDeployment || Boolean(apiBaseUrl);

export function buildApiUrl(path) {
  return apiBaseUrl ? `${apiBaseUrl}${path}` : path;
}

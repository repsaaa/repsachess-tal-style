const APP_METHODS = new Set(["GET", "HEAD"]);

function originOf(value) {
  if (!value) return null;
  try { return new URL(value).origin; } catch { return null; }
}

function isAllowedAppRequest({ url, method, appOrigin, developmentOrigin } = {}) {
  let target;
  try { target = new URL(url); } catch { return false; }

  const requestMethod = String(method || "").toUpperCase();
  if (!APP_METHODS.has(requestMethod)) return false;

  const localOrigin = originOf(appOrigin);
  const devOrigin = originOf(developmentOrigin);
  if ((localOrigin && target.origin === localOrigin) || (devOrigin && target.origin === devOrigin)) return true;

  return requestMethod === "GET" && target.protocol === "https:" && target.hostname === "lichess.org" &&
    target.port === "" && !target.username && !target.password && target.pathname === "/api/cloud-eval";
}

module.exports = { isAllowedAppRequest };

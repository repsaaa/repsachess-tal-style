const { app, BrowserWindow, Menu } = require("electron");
const fs = require("node:fs/promises");
const http = require("node:http");
const path = require("node:path");
const { isAllowedAppRequest } = require("./network-policy.cjs");

let server;

const mimeTypes = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".ico": "image/x-icon",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".wasm": "application/wasm",
  ".webmanifest": "application/manifest+json"
};

async function serveApp() {
  const root = path.join(app.getAppPath(), "dist", "app");
  server = http.createServer(async (request, response) => {
    try {
      if (request.method !== "GET" && request.method !== "HEAD") {
        response.writeHead(405, { "Content-Type": "text/plain; charset=utf-8", "Allow": "GET, HEAD" });
        response.end("Method not allowed.");
        return;
      }
      const requestUrl = new URL(request.url || "/", "http://127.0.0.1");
      const relativePath = decodeURIComponent(requestUrl.pathname).replace(/^\/+/, "");
      let filename = path.resolve(root, relativePath || "index.html");
      if (!filename.startsWith(root + path.sep) && filename !== path.join(root, "index.html")) {
        response.writeHead(403);
        response.end("Forbidden");
        return;
      }

      let contents;
      try {
        const stat = await fs.stat(filename);
        if (!stat.isFile()) throw new Error("Not a file.");
        contents = await fs.readFile(filename);
      } catch {
        if (requestUrl.pathname !== "/" && requestUrl.pathname !== "/index.html" && request.headers.accept?.includes("text/html") !== true) {
          response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8", "X-Content-Type-Options": "nosniff" });
          response.end("Not found.");
          return;
        }
        filename = path.join(root, "index.html");
        contents = await fs.readFile(filename);
      }

      response.writeHead(200, {
        "Content-Type": mimeTypes[path.extname(filename)] || "application/octet-stream",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "no-referrer",
        "Permissions-Policy": "camera=(), microphone=(), geolocation=(), display-capture=()",
        "X-Frame-Options": "DENY",
        "Content-Security-Policy": "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self' https://lichess.org; manifest-src 'self'; object-src 'none'; base-uri 'self'; form-action 'none'; frame-src 'none'; frame-ancestors 'none'",
        "Cross-Origin-Opener-Policy": "same-origin",
        "Cross-Origin-Embedder-Policy": "require-corp"
      });
      response.end(request.method === "HEAD" ? undefined : contents);
    } catch (error) {
      response.writeHead(500);
      response.end("Unable to load repsachess.");
      console.error(error);
    }
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  return "http://127.0.0.1:" + address.port + "/";
}

async function createWindow() {
  const window = new BrowserWindow({
    width: 1320,
    height: 900,
    minWidth: 360,
    minHeight: 640,
    backgroundColor: "#101311",
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  const contents = window.webContents;
  const developmentUrl = process.env.VITE_DEV_SERVER_URL;
  const allowedOrigin = developmentUrl ? new URL(developmentUrl).origin : null;
  contents.session.webRequest.onBeforeRequest({ urls: ["http://*/*", "https://*/*"] }, (details, callback) => {
    const appOrigin = server ? "http://127.0.0.1:" + server.address().port : null;
    callback({ cancel: !isAllowedAppRequest({
      url: details.url,
      method: details.method,
      appOrigin,
      developmentOrigin: allowedOrigin
    }) });
  });
  contents.session.webRequest.onBeforeSendHeaders({ urls: ["https://lichess.org/api/cloud-eval*"] }, (details, callback) => {
    const requestHeaders = { ...details.requestHeaders };
    for (const header of Object.keys(requestHeaders)) {
      if (header.toLowerCase() === "user-agent") delete requestHeaders[header];
    }
    requestHeaders["User-Agent"] = "repsachess/" + app.getVersion() + " (+https://github.com/repsaaa/repsachess-tal-style)";
    callback({ requestHeaders });
  });
  contents.setWindowOpenHandler(() => ({ action: "deny" }));
  contents.on("will-navigate", (event, url) => {
    let targetOrigin;
    try { targetOrigin = new URL(url).origin; } catch { targetOrigin = ""; }
    const appOrigin = server ? "http://127.0.0.1:" + server.address().port : null;
    if (targetOrigin !== appOrigin && targetOrigin !== allowedOrigin) event.preventDefault();
  });
  contents.on("will-attach-webview", (event) => event.preventDefault());

  await window.loadURL(developmentUrl || await serveApp());
}

app.whenReady().then(async () => {
  Menu.setApplicationMenu(null);
  const session = require("electron").session.defaultSession;
  session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  session.setPermissionCheckHandler(() => false);
  await createWindow();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (server) server.close();
  if (process.platform !== "darwin") app.quit();
});

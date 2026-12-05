const { app, BrowserWindow, Menu } = require("electron");
const fs = require("node:fs/promises");
const http = require("node:http");
const path = require("node:path");

let server;

const mimeTypes = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".ico": "image/x-icon",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".wasm": "application/wasm",
  ".webmanifest": "application/manifest+json"
};

async function serveApp() {
  const root = path.join(app.getAppPath(), "dist", "app");
  server = http.createServer(async (request, response) => {
    try {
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
        contents = await fs.readFile(filename);
      } catch {
        filename = path.join(root, "index.html");
        contents = await fs.readFile(filename);
      }

      response.writeHead(200, {
        "Content-Type": mimeTypes[path.extname(filename)] || "application/octet-stream",
        "Cache-Control": "no-store",
        "Cross-Origin-Opener-Policy": "same-origin",
        "Cross-Origin-Embedder-Policy": "require-corp"
      });
      response.end(contents);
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

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  await window.loadURL(devUrl || await serveApp());
}

app.whenReady().then(async () => {
  Menu.setApplicationMenu(null);
  await createWindow();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (server) server.close();
  if (process.platform !== "darwin") app.quit();
});

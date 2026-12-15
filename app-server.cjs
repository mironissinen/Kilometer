const http = require("node:http");
const fs = require("node:fs/promises");
const path = require("node:path");
const store = require("./data-store.cjs");
const { calculateLeaseBreakdown } = require("./lease-calculator.cjs");

const root = __dirname;
const staticFiles = new Set(["index.html", "styles.css", "app.js"]);
const mimeTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
};

function sendJson(response, status, value) {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "X-Content-Type-Options": "nosniff",
  });
  response.end(JSON.stringify(value));
}

async function readJsonBody(request) {
  let body = "";
  for await (const chunk of request) {
    body += chunk;
    if (body.length > 100_000) {
      const error = new Error("Request body is too large.");
      error.status = 413;
      throw error;
    }
  }
  try {
    return JSON.parse(body);
  } catch {
    const error = new Error("Request body must be valid JSON.");
    error.status = 400;
    throw error;
  }
}

async function handleApi(request, response, pathname) {
  const parts = pathname.split("/").filter(Boolean);
  if (parts[1] === "data" && parts.length === 2 && request.method === "GET") {
    return sendJson(response, 200, await store.getData());
  }
  if (parts[1] === "reset" && parts.length === 2 && request.method === "POST") {
    return sendJson(response, 200, await store.resetData());
  }
  if (parts[1] === "calculate-lease" && parts.length === 2 && request.method === "POST") {
    return sendJson(response, 200, calculateLeaseBreakdown(await readJsonBody(request)));
  }

  const collection = parts[1];
  if (!store.collections.includes(collection)) return sendJson(response, 404, { error: "Unknown API route." });
  if (parts.length === 2 && request.method === "GET") {
    return sendJson(response, 200, await store.listRecords(collection));
  }
  if (parts.length === 2 && request.method === "POST") {
    return sendJson(response, 201, await store.createRecord(collection, await readJsonBody(request)));
  }
  if (parts.length === 3 && request.method === "PUT") {
    return sendJson(response, 200, await store.updateRecord(collection, decodeURIComponent(parts[2]), await readJsonBody(request)));
  }
  if (parts.length === 3 && request.method === "DELETE") {
    return sendJson(response, 200, await store.deleteRecord(collection, decodeURIComponent(parts[2])));
  }
  return sendJson(response, 405, { error: "Method not allowed." });
}

function createServer() {
  return http.createServer(async (request, response) => {
    let pathname;
    try {
      pathname = decodeURIComponent(new URL(request.url, "http://localhost").pathname);
      if (pathname.startsWith("/api/")) {
        await handleApi(request, response, pathname);
        return;
      }
      const filename = pathname === "/" ? "index.html" : path.basename(pathname);
      if (!staticFiles.has(filename)) {
        response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
        response.end("Not found");
        return;
      }
      const content = await fs.readFile(path.join(root, filename));
      response.writeHead(200, {
        "Content-Type": mimeTypes[path.extname(filename)],
        "X-Content-Type-Options": "nosniff",
      });
      response.end(content);
    } catch (error) {
      if (!error.status || error.status >= 500) console.error("Request failed.", error);
      if (!response.headersSent) sendJson(response, error.status || 500, { error: error.message });
      else response.destroy(error);
    }
  });
}

if (require.main === module) {
  const port = Number(process.env.PORT) || 4174;
  const server = createServer();
  store.initialize()
    .then(() => server.listen(port, "127.0.0.1", () => {
      console.log(`Grud demo running at http://127.0.0.1:${port}`);
    }))
    .catch((error) => {
      console.error("Could not initialize demo data.", error);
      process.exitCode = 1;
    });
}

module.exports = { createServer };

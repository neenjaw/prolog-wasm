import { createServer } from "node:http";
import { extname, join, resolve, sep } from "node:path";
import { existsSync, readFileSync, statSync } from "node:fs";

function contentType(path) {
  const types = {
    ".css": "text/css",
    ".html": "text/html",
    ".js": "text/javascript",
    ".json": "application/json",
    ".wasm": "application/wasm",
  };
  return types[extname(path)] ?? "application/octet-stream";
}

export async function serveBuiltDirectory(outputDirectory) {
  const server = createServer((request, response) => {
    const pathname = decodeURIComponent(new URL(request.url ?? "/", "http://localhost").pathname);
    const requestedPath = pathname === "/" ? "/index.html" : pathname;
    let file = resolve(outputDirectory, `.${requestedPath}`);
    if (!file.startsWith(`${outputDirectory}${sep}`)) {
      response.writeHead(400).end();
      return;
    }
    if (existsSync(file) && statSync(file).isDirectory()) file = join(file, "index.html");
    if (!existsSync(file)) {
      response.writeHead(404).end();
      return;
    }
    response.writeHead(200, { "content-type": contentType(file) });
    response.end(readFileSync(file));
  });

  await new Promise((resolveListen, rejectListen) => {
    server.once("error", rejectListen);
    server.listen(0, "127.0.0.1", resolveListen);
  });
  const address = server.address();
  if (!address || typeof address === "string") {
    throw new Error("Static test server did not bind to a TCP port.");
  }
  return { server, origin: `http://127.0.0.1:${address.port}` };
}

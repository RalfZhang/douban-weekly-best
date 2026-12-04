#!/usr/bin/env node
// Serve dist/ on http://localhost:4321 for a local check (run `npm run build` first).
// It maps /2026/ to /2026/index.html and uses 404.html, like Cloudflare does.

import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../dist/', import.meta.url));
const port = Number(process.env.PORT ?? 4321);
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
};

async function tryRead(path) {
  try {
    return await readFile(path);
  } catch {
    return null;
  }
}

createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, 'http://localhost').pathname));
  const file = join(root, path.endsWith('/') ? `${path}index.html` : path);
  if (!file.startsWith(root)) {
    res.writeHead(403).end();
    return;
  }
  const body = await tryRead(file);
  if (body) {
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(body);
  } else if (!extname(path) && (await tryRead(join(root, path, 'index.html')))) {
    res.writeHead(308, { location: `${path}/` }).end();
  } else {
    res.writeHead(404, { 'content-type': TYPES['.html'] }).end((await tryRead(join(root, '404.html'))) ?? 'Not found');
  }
}).listen(port, () => console.log(`Preview: http://localhost:${port}/`));

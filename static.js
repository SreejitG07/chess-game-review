// Serves the public folder, compressed and with caching checks.
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const { promisify } = require('node:util');
const zlib = require('node:zlib');

const brotli = promisify(zlib.brotliCompress);
const ROOT = path.join(__dirname, 'public');
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.wasm': 'application/wasm', '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2',
};
const cache = new Map(); // file -> { mtime, etag, data, small: Promise }

async function load(file) {
  const { mtimeMs, size } = await fs.stat(file);
  let entry = cache.get(file);
  if (entry?.mtime !== mtimeMs || entry.data.length !== size) {
    const data = await fs.readFile(file);
    entry = { mtime: mtimeMs, data, etag: `"${crypto.createHash('sha256').update(data).digest('base64url').slice(0, 20)}"` };
    cache.set(file, entry);
  }
  return entry;
}

const compressed = (entry) => (entry.small ??= brotli(entry.data, {
  params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 7 },
}));

exports.serveFile = async function serveFile(req, pathname, res) {
  if (!['GET', 'HEAD'].includes(req.method)) { res.writeHead(405, { Allow: 'GET, HEAD' }).end(); return; }
  let file;
  try {
    file = path.join(ROOT, decodeURIComponent(pathname.endsWith('/') ? `${pathname}index.html` : pathname));
  } catch {
    res.writeHead(400).end();
    return;
  }
  if (!file.startsWith(ROOT + path.sep) || file.includes('\0')) { res.writeHead(403).end(); return; }
  try {
    const entry = await load(file);
    const type = TYPES[path.extname(file)] || 'application/octet-stream';
    const headers = { 'Content-Type': type, 'Cache-Control': 'no-cache', ETag: entry.etag, Vary: 'Accept-Encoding' };
    if (req.headers['if-none-match']?.replace(/W\//g, '').includes(entry.etag)) { res.writeHead(304, headers).end(); return; }
    let body = entry.data;
    if (!type.startsWith('font') && /\bbr\b/.test(req.headers['accept-encoding'] || '')) {
      body = await compressed(entry);
      headers['Content-Encoding'] = 'br';
    }
    res.writeHead(200, { ...headers, 'Content-Length': body.length });
    res.end(req.method === 'HEAD' ? undefined : body);
  } catch (e) {
    if (!['ENOENT', 'EISDIR', 'ENOTDIR'].includes(e.code)) console.error(e);
    res.writeHead(404, { 'Content-Type': 'text/plain' }).end('Not found');
  }
};

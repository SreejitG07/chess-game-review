// Starts the site. The engine has to be loaded over http, not file://.
//   PORT              port to listen on (5178)
//   HOST              address to listen on (127.0.0.1, this computer only)
//   WIFI=1            opens the site to the local network and shows its address in invites
//   CLIENT_IP_HEADER  header in which the hosting service puts the visitor's address
const http = require('node:http');
const os = require('node:os');
const { createGames } = require('./games.js');
const { serveFile } = require('./static.js');

const SECURITY = {
  'Content-Security-Policy': [
    "default-src 'self'", "connect-src 'self' https://api.chess.com https://lichess.org", "script-src 'self' 'wasm-unsafe-eval'", "img-src 'self' data: https://images.chesscomfiles.com https://i.ytimg.com",
    "frame-src https://www.youtube-nocookie.com",
    "object-src 'none'", "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'",
  ].join('; '),
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin', // keeps private game links out of other sites' logs
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
};

/** Addresses other devices on the same network can use. */
const lanAddresses = (port) => Object.values(os.networkInterfaces()).flat()
  .filter((a) => a.family === 'IPv4' && !a.internal).map((a) => `http://${a.address}:${port}`);

exports.start = async function start({ port, host, wifi = false, ipHeader, limits }) {
  const games = await createGames({ ipHeader, limits });
  const server = http.createServer({ headersTimeout: 15000, requestTimeout: 30000 }, (req, res) => {
    let url;
    try { url = new URL(req.url, 'http://localhost'); } catch { res.writeHead(400).end(); return; }
    for (const [name, value] of Object.entries(SECURITY)) res.setHeader(name, value);
    if (req.headers['x-forwarded-proto'] === 'https') res.setHeader('Strict-Transport-Security', 'max-age=31536000');
    if (url.pathname === '/healthz') res.writeHead(200, { 'Content-Type': 'text/plain' }).end('ok');
    else if (url.pathname === '/api/info') {
      res.writeHead(200, { 'Content-Type': 'application/json' })
        .end(JSON.stringify({ addresses: wifi ? lanAddresses(server.address().port) : [] }));
    } else if (/^\/api\/games(\/|$)/.test(url.pathname)) games.handle(req, res, url);
    else serveFile(req, url.pathname, res);
  });
  server.on('close', games.close);
  await new Promise((resolve, reject) => { server.once('error', reject).listen(port, host, resolve); });
  return server;
};

if (require.main === module) {
  const { env } = process;
  const port = Number(env.PORT) || 5178;
  const wifi = env.WIFI === '1';
  const host = env.HOST || (wifi ? '0.0.0.0' : '127.0.0.1');
  exports.start({ port, host, wifi, ipHeader: env.CLIENT_IP_HEADER }).then((server) => {
    console.log(`Rookwise is running at http://localhost:${port}`);
    if (wifi) lanAddresses(port).forEach((a) => console.log(`On your Wi-Fi: ${a}`));
    for (const signal of ['SIGTERM', 'SIGINT']) {
      process.on(signal, () => { server.close(); server.closeAllConnections(); process.exit(0); });
    }
  }, (e) => {
    if (e.code !== 'EADDRINUSE') throw e;
    console.error(`Port ${port} is busy. Try: PORT=5179 npm start`);
    process.exit(1);
  });
}

// Per-visitor request limits, kept in memory.
const net = require('node:net');

/** Allows `max` calls per key in each `windowMs` period. */
exports.createLimiter = function createLimiter(max, windowMs) {
  let counts = new Map();
  setInterval(() => { counts = new Map(); }, windowMs).unref();
  return (key) => {
    const n = (counts.get(key) || 0) + 1;
    counts.set(key, n);
    return n <= max;
  };
};

/**
 * Who a request comes from. Behind a host's proxy every connection has the proxy's address, so
 * `header` names the one the host fills in itself. Never use a header that visitors can set.
 */
exports.visitor = function visitor(req, header) {
  const given = header && req.headers[header.toLowerCase()];
  let ip = typeof given === 'string' && net.isIP(given.trim()) ? given.trim() : req.socket.remoteAddress || '';
  ip = ip.replace(/^::ffff:(?=\d+\.)/, '');
  if (!net.isIPv6(ip)) return ip;
  // One home or phone usually owns a whole /64 of IPv6 addresses, so count it as one visitor.
  const [head, tail] = ip.split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const full = tail === undefined ? left : [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right];
  return `${full.slice(0, 4).map((p) => parseInt(p, 16).toString(16)).join(':')}::/64`;
};

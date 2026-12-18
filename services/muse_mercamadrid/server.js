'use strict';

const http = require('node:http');
const fs = require('node:fs');
const {
  FIXED_PROVIDER,
  isValidSha256Hex,
  verifyBearerToken,
  parseWindow,
  buildMercamadridSummary,
  createRateLimiter,
} = require('./lib/mercamadrid');

const ENDPOINT_PATH = '/api/muse/mercamadrid';
const MAX_URL_LENGTH = 2048;
const MAX_BODY_BYTES = 1024;
const PROJECT_ID = 'pedidos-rail-app-2025-87f2c';

function sendJson(res, status, body, extraHeaders = {}) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Content-Length': Buffer.byteLength(payload, 'utf8'),
    ...extraHeaders,
  });
  res.end(payload);
}

function createHandler({
  fetchOrders,
  allowedHashes,
  refSalt = '',
  checkRateLimit = createRateLimiter(),
  log = (entry) => process.stdout.write(`${JSON.stringify(entry)}\n`),
}) {
  return async function handleRequest(req, res) {
    const startMs = Date.now();
    const method = req.method || 'GET';
    const rawUrl = req.url || '/';

    let parsedUrl;
    let pathname = '/';
    try {
      if (rawUrl.length > MAX_URL_LENGTH) {
        sendJson(res, 414, { error: 'URI too long' });
        log({ ts: new Date().toISOString(), method, path: '<too_long>', status: 414, latency_ms: Date.now() - startMs });
        return;
      }
      parsedUrl = new URL(rawUrl, 'http://localhost');
      pathname = parsedUrl.pathname;
    } catch {
      sendJson(res, 400, { error: 'Malformed URL' });
      log({ ts: new Date().toISOString(), method, path: '<malformed>', status: 400, latency_ms: Date.now() - startMs });
      return;
    }

    const finish = (status, body, extra = {}, meta = {}) => {
      sendJson(res, status, body, extra);
      log({
        ts: new Date().toISOString(),
        method,
        path: pathname,
        status,
        latency_ms: Date.now() - startMs,
        ...meta,
      });
    };

    const contentLength = parseInt(req.headers['content-length'] || '0', 10);
    if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
      finish(413, { error: 'Payload too large' });
      return;
    }

    if (pathname !== ENDPOINT_PATH) {
      finish(404, { error: 'Not found' });
      return;
    }

    if (method !== 'GET') {
      finish(405, { error: 'Method not allowed' }, { Allow: 'GET' });
      return;
    }

    const clientKey = (req.socket && req.socket.remoteAddress) || 'unknown';
    const rl = checkRateLimit(clientKey);
    if (!rl.allowed) {
      finish(429, { error: 'Too many requests' }, { 'Retry-After': String(rl.retryAfterSec) });
      return;
    }

    // Reject token in query string before checking header
    for (const k of parsedUrl.searchParams.keys()) {
      if (['token', 'api_key', 'apikey', 'key', 'access_token', 'auth'].includes(k.toLowerCase())) {
        finish(401, { error: 'Token in query string is not allowed' });
        return;
      }
    }

    if (!verifyBearerToken(req.headers.authorization, allowedHashes)) {
      finish(401, { error: 'Unauthorized' }, { 'WWW-Authenticate': 'Bearer' });
      return;
    }

    const win = parseWindow(parsedUrl.searchParams);
    if (win.error) {
      finish(win.status, { error: win.error });
      return;
    }

    try {
      const docs = await fetchOrders(win.sinceDate, win.untilDate);
      const summary = buildMercamadridSummary(docs, {
        sinceMs: win.sinceMs,
        untilMs: win.untilMs,
        refSalt,
      });
      finish(200, summary, {}, { pedidos_incluidos: summary.pedidos_incluidos });
    } catch (err) {
      finish(500, { error: 'Internal server error' }, {}, { error_code: err && err.code ? String(err.code) : 'INTERNAL' });
    }
  };
}

function loadAllowedHashes(env = process.env) {
  const hashes = [];
  if (isValidSha256Hex(env.MUSE_TOKEN_HASH)) hashes.push(env.MUSE_TOKEN_HASH.trim().toLowerCase());
  if (isValidSha256Hex(env.MUSE_TOKEN_HASH_PREV)) hashes.push(env.MUSE_TOKEN_HASH_PREV.trim().toLowerCase());
  return hashes;
}

function startServer() {
  const admin = require('firebase-admin');
  const allowedHashes = loadAllowedHashes(process.env);
  if (allowedHashes.length === 0) {
    process.stderr.write('FATAL: MUSE_TOKEN_HASH (64-char SHA-256 hex) is required\n');
    process.exit(1);
  }

  const saPath = process.env.GOOGLE_APPLICATION_CREDENTIALS || '/run/secrets/gcp-sa.json';
  if (!fs.existsSync(saPath)) {
    process.stderr.write(`FATAL: Service account file not found at ${saPath}\n`);
    process.exit(1);
  }

  admin.initializeApp({
    credential: admin.credential.cert(require(saPath)),
    projectId: PROJECT_ID,
  });
  const db = admin.firestore();

  const fetchOrders = async (sinceDate, untilDate) => {
    const snap = await db
      .collection('pedidos')
      .where('proveedor', '==', FIXED_PROVIDER)
      .where('fecha', '>=', admin.firestore.Timestamp.fromDate(sinceDate))
      .where('fecha', '<=', admin.firestore.Timestamp.fromDate(untilDate))
      .orderBy('fecha', 'desc')
      .get();
    return snap.docs.map((doc) => ({ id: doc.id, data: doc.data() }));
  };

  const port = parseInt(process.env.PORT || '3100', 10);
  const host = process.env.HOST || '0.0.0.0';
  const rateMax = parseInt(process.env.RATE_LIMIT_MAX || '15', 10);
  const rateWindowMs = parseInt(process.env.RATE_LIMIT_WINDOW_MS || '60000', 10);

  const handler = createHandler({
    fetchOrders,
    allowedHashes,
    refSalt: process.env.MUSE_REF_SALT || '',
    checkRateLimit: createRateLimiter({ maxRequests: rateMax, windowMs: rateWindowMs }),
  });

  const server = http.createServer(handler);
  server.requestTimeout = 10_000;
  server.headersTimeout = 5_000;
  server.keepAliveTimeout = 5_000;

  server.listen(port, host, () => {
    process.stdout.write(`${JSON.stringify({ ts: new Date().toISOString(), event: 'listening', host, port })}\n`);
  });

  const shutdown = () => {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(1), 5000).unref();
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

if (require.main === module) {
  startServer();
}

module.exports = { createHandler, loadAllowedHashes, ENDPOINT_PATH };

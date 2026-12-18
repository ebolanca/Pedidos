'use strict';

const crypto = require('node:crypto');

const FIXED_PROVIDER = 'Mercamadrid';
const FIXED_TIMEZONE = 'Europe/Madrid';
const MAX_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
const DUPLICATE_WINDOW_MS = 10 * 60 * 1000;

const WATCHED_PRODUCTS = Object.freeze({
  MERCAMADRI_aguacates: Object.freeze({
    id: 'MERCAMADRI_aguacates',
    nombre: 'Aguacates',
    unidad: 'Caja',
    formato_envase: '12 uds',
    grupo: 'hermanos_montes',
  }),
  MERCAMADRI_naranjas: Object.freeze({
    id: 'MERCAMADRI_naranjas',
    nombre: 'Naranjas',
    unidad: 'Caja',
    formato_envase: '13,3 kg',
    grupo: 'basilio',
  }),
  MERCAMADRI_platanomachoverde: Object.freeze({
    id: 'MERCAMADRI_platanomachoverde',
    nombre: 'Plátano Macho verde',
    unidad: 'Caja',
    formato_envase: '22 kg',
    grupo: 'basilio',
  }),
  MERCAMADRI_limas: Object.freeze({
    id: 'MERCAMADRI_limas',
    nombre: 'Limas',
    unidad: 'Caja',
    formato_envase: null,
    grupo: 'basilio',
  }),
});

const WATCHED_IDS = Object.freeze(Object.keys(WATCHED_PRODUCTS));
const ALLOWED_QUERY_KEYS = new Set(['since', 'until']);
const FORBIDDEN_TOKEN_KEYS = new Set(['token', 'api_key', 'apikey', 'key', 'access_token', 'auth']);
const ISO_WITH_TZ_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/;
const SHA256_HEX_RE = /^[0-9a-f]{64}$/i;

function isValidSha256Hex(value) {
  return typeof value === 'string' && SHA256_HEX_RE.test(value.trim());
}

function sha256Hex(input) {
  return crypto.createHash('sha256').update(String(input), 'utf8').digest('hex');
}

function safeEqualHex(aHex, bHex) {
  if (!isValidSha256Hex(aHex) || !isValidSha256Hex(bHex)) return false;
  const aBuf = Buffer.from(aHex.trim().toLowerCase(), 'hex');
  const bBuf = Buffer.from(bHex.trim().toLowerCase(), 'hex');
  if (aBuf.length !== bBuf.length) return false;
  return crypto.timingSafeEqual(aBuf, bBuf);
}

function verifyBearerToken(authHeader, allowedHashes) {
  if (typeof authHeader !== 'string') return false;
  const match = /^Bearer\s+(\S+)$/.exec(authHeader.trim());
  if (!match) return false;
  const token = match[1];
  if (token.length === 0 || token.length > 512) return false;
  const incomingHash = sha256Hex(token);
  const hashes = Array.isArray(allowedHashes) ? allowedHashes : [];
  let matched = false;
  for (const h of hashes) {
    if (safeEqualHex(incomingHash, h)) matched = true;
  }
  return matched;
}

function parseWindow(searchParams) {
  const keys = Array.from(searchParams.keys());
  for (const k of keys) {
    if (FORBIDDEN_TOKEN_KEYS.has(k.toLowerCase())) {
      return { error: 'Token in query string is not allowed', status: 401 };
    }
    if (!ALLOWED_QUERY_KEYS.has(k)) {
      return { error: 'Unexpected query parameter', status: 400 };
    }
  }
  const sinceRaw = searchParams.get('since');
  const untilRaw = searchParams.get('until');
  if (!sinceRaw || !untilRaw) {
    return { error: 'Query parameters since and until are required (ISO 8601 with timezone)', status: 400 };
  }
  if (!ISO_WITH_TZ_RE.test(sinceRaw) || !ISO_WITH_TZ_RE.test(untilRaw)) {
    return { error: 'Invalid ISO 8601 timestamp format (timezone required)', status: 400 };
  }
  const sinceMs = Date.parse(sinceRaw);
  const untilMs = Date.parse(untilRaw);
  if (!Number.isFinite(sinceMs) || !Number.isFinite(untilMs)) {
    return { error: 'Invalid date value', status: 400 };
  }
  if (untilMs < sinceMs) {
    return { error: 'Parameter until must be >= since', status: 400 };
  }
  if (untilMs - sinceMs > MAX_WINDOW_MS) {
    return { error: 'Window exceeds maximum of 7 days', status: 400 };
  }
  return { sinceMs, untilMs, sinceDate: new Date(sinceMs), untilDate: new Date(untilMs) };
}

const madridPartsFmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: FIXED_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
  timeZoneName: 'longOffset',
});

function formatMadridIso(ms) {
  const parts = madridPartsFmt.formatToParts(new Date(ms));
  const map = {};
  for (const p of parts) map[p.type] = p.value;
  const hour = map.hour === '24' ? '00' : map.hour;
  let offset = map.timeZoneName || 'GMT+00:00';
  offset = offset === 'GMT' ? '+00:00' : offset.replace(/^GMT/, '');
  return `${map.year}-${map.month}-${map.day}T${hour}:${map.minute}:${map.second}${offset}`;
}

function extractFechaMs(fecha) {
  if (!fecha) return null;
  if (typeof fecha.toDate === 'function') {
    const d = fecha.toDate();
    return d instanceof Date && Number.isFinite(d.getTime()) ? d.getTime() : null;
  }
  if (typeof fecha.toMillis === 'function') {
    const m = fecha.toMillis();
    return Number.isFinite(m) ? m : null;
  }
  if (fecha instanceof Date) {
    return Number.isFinite(fecha.getTime()) ? fecha.getTime() : null;
  }
  if (typeof fecha._seconds === 'number') {
    return fecha._seconds * 1000 + Math.floor((fecha._nanoseconds || 0) / 1e6);
  }
  if (typeof fecha.seconds === 'number') {
    return fecha.seconds * 1000 + Math.floor((fecha.nanoseconds || 0) / 1e6);
  }
  return null;
}

function makeOpaqueRef(docId, refSalt) {
  const digest = refSalt
    ? crypto.createHmac('sha256', String(refSalt)).update(String(docId), 'utf8').digest('hex')
    : crypto.createHash('sha256').update(`muse-ref:v1:${String(docId)}`, 'utf8').digest('hex');
  return `ref_${digest.slice(0, 16)}`;
}

function roundQty(n) {
  return Math.round(n * 1000) / 1000;
}

function detectDuplicates(entriesByProduct) {
  const duplicates = [];
  for (const prodId of WATCHED_IDS) {
    const entries = entriesByProduct[prodId];
    if (!entries || entries.length < 2) continue;
    // entries already sorted ascending by fechaMs, ref
    const byQty = new Map();
    for (const e of entries) {
      const key = String(e.cantidad);
      if (!byQty.has(key)) byQty.set(key, []);
      byQty.get(key).push(e);
    }
    for (const group of byQty.values()) {
      if (group.length < 2) continue;
      let cluster = [group[0]];
      for (let i = 1; i < group.length; i++) {
        if (group[i].fechaMs - cluster[cluster.length - 1].fechaMs < DUPLICATE_WINDOW_MS) {
          cluster.push(group[i]);
        } else {
          if (cluster.length >= 2) {
            duplicates.push({
              id: prodId,
              cantidad: cluster[0].cantidad,
              motivo: 'misma_cantidad_en_menos_de_10_min',
              refs: cluster.map((x) => x.ref),
            });
          }
          cluster = [group[i]];
        }
      }
      if (cluster.length >= 2) {
        duplicates.push({
          id: prodId,
          cantidad: cluster[0].cantidad,
          motivo: 'misma_cantidad_en_menos_de_10_min',
          refs: cluster.map((x) => x.ref),
        });
      }
    }
  }
  return duplicates;
}

function buildMercamadridSummary(docs, { sinceMs, untilMs, refSalt = '' }) {
  const entriesByProduct = {};
  const includedRefs = new Set();

  for (const doc of docs) {
    if (!doc || !doc.id || !doc.data) continue;
    const d = doc.data;
    if (d.proveedor !== FIXED_PROVIDER) continue;
    if (d.estado !== 'enviado') continue;
    const fechaMs = extractFechaMs(d.fecha);
    if (fechaMs === null || fechaMs < sinceMs || fechaMs > untilMs) continue;

    const items = d.items;
    if (!items || typeof items !== 'object') continue;

    const ref = makeOpaqueRef(doc.id, refSalt);
    let hasWatched = false;
    for (const prodId of WATCHED_IDS) {
      if (!Object.prototype.hasOwnProperty.call(items, prodId)) continue;
      const qty = typeof items[prodId] === 'number' ? items[prodId] : parseFloat(items[prodId]);
      if (!Number.isFinite(qty) || qty <= 0) continue;
      const cleanQty = roundQty(qty);
      if (!entriesByProduct[prodId]) entriesByProduct[prodId] = [];
      entriesByProduct[prodId].push({
        ref,
        fechaMs,
        fecha_madrid: formatMadridIso(fechaMs),
        cantidad: cleanQty,
      });
      hasWatched = true;
    }
    if (hasWatched) includedRefs.add(ref);
  }

  for (const prodId of Object.keys(entriesByProduct)) {
    entriesByProduct[prodId].sort((a, b) => a.fechaMs - b.fechaMs || a.ref.localeCompare(b.ref));
  }

  const grupos = {
    hermanos_montes: { items: [] },
    basilio: { items: [] },
  };

  for (const prodId of WATCHED_IDS) {
    const entries = entriesByProduct[prodId];
    if (!entries || entries.length === 0) continue;
    const meta = WATCHED_PRODUCTS[prodId];
    const total = roundQty(entries.reduce((acc, e) => acc + e.cantidad, 0));
    grupos[meta.grupo].items.push({
      id: meta.id,
      nombre: meta.nombre,
      unidad: meta.unidad,
      formato_envase: meta.formato_envase,
      cantidad_total: total,
      desglose: entries.map((e) => ({
        ref: e.ref,
        fecha_madrid: e.fecha_madrid,
        cantidad: e.cantidad,
      })),
    });
  }

  const posibles_duplicados = detectDuplicates(entriesByProduct);
  const pedidos_incluidos = includedRefs.size;

  const digestPayload = JSON.stringify({
    proveedor: FIXED_PROVIDER,
    pedidos_incluidos,
    grupos,
    posibles_duplicados,
  });
  const digest = `sha256:${sha256Hex(digestPayload)}`;

  return {
    ventana: {
      desde: formatMadridIso(sinceMs),
      hasta: formatMadridIso(untilMs),
      tz: FIXED_TIMEZONE,
    },
    pedidos_incluidos,
    digest,
    grupos,
    posibles_duplicados,
  };
}

function createRateLimiter({ maxRequests = 15, windowMs = 60_000, now = () => Date.now() } = {}) {
  const buckets = new Map();
  return function checkRateLimit(key) {
    const ts = now();
    let bucket = buckets.get(key);
    if (!bucket || ts >= bucket.resetAt) {
      bucket = { count: 0, resetAt: ts + windowMs };
      buckets.set(key, bucket);
    }
    bucket.count += 1;
    // Periodic bound on map size
    if (buckets.size > 1000) {
      for (const [k, v] of buckets.entries()) {
        if (ts >= v.resetAt) buckets.delete(k);
      }
    }
    return {
      allowed: bucket.count <= maxRequests,
      retryAfterSec: Math.max(1, Math.ceil((bucket.resetAt - ts) / 1000)),
    };
  };
}

module.exports = {
  FIXED_PROVIDER,
  FIXED_TIMEZONE,
  MAX_WINDOW_MS,
  DUPLICATE_WINDOW_MS,
  WATCHED_PRODUCTS,
  WATCHED_IDS,
  isValidSha256Hex,
  sha256Hex,
  verifyBearerToken,
  parseWindow,
  formatMadridIso,
  makeOpaqueRef,
  buildMercamadridSummary,
  createRateLimiter,
};

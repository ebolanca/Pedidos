'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const {
  sha256Hex,
  verifyBearerToken,
  parseWindow,
  formatMadridIso,
  buildMercamadridSummary,
  createRateLimiter,
} = require('../lib/mercamadrid');
const { createHandler } = require('../server');

const TEST_TOKEN = 'test-secret-token-32bytes-minimum-value';
const TEST_TOKEN_PREV = 'previous-secret-token-for-rotation';
const TEST_HASH = sha256Hex(TEST_TOKEN);
const TEST_HASH_PREV = sha256Hex(TEST_TOKEN_PREV);
const TEST_SALT = 'unit-test-salt';

const SAMPLE_DOCS = [
  {
    id: '2026-12-18_112718_Mercamadrid_Amina_vp8l',
    data: {
      proveedor: 'Mercamadrid',
      estado: 'enviado',
      fecha: new Date('2026-12-18T10:27:18.000Z'), // 11:27:18 CET
      fecha_corta: '2026-12-18',
      usuario: 'Amina',
      email: 'amina@example.com',
      notas: { MERCAMADRI_naranjas: 'nota privada' },
      items: { MERCAMADRI_naranjas: 15, MERCAMADRI_tomates: 4 },
    },
  },
  {
    id: '2026-12-18_112754_Mercamadrid_Amina_9qgp',
    data: {
      proveedor: 'Mercamadrid',
      estado: 'enviado',
      fecha: new Date('2026-12-18T10:27:54.000Z'), // 36s later
      fecha_corta: '2026-12-18',
      usuario: 'Amina',
      email: 'amina@example.com',
      items: { MERCAMADRI_naranjas: 15 },
    },
  },
  {
    id: '2026-12-18_203910_Mercamadrid_Jazmn_624t',
    data: {
      proveedor: 'Mercamadrid',
      estado: 'enviado',
      fecha: new Date('2026-12-18T19:39:10.000Z'), // 20:39:10 CET
      fecha_corta: '2026-12-18',
      usuario: 'Jazmín',
      email: 'jazmin@example.com',
      items: {
        MERCAMADRI_naranjas: 15,
        MERCAMADRI_aguacates: 2,
        MERCAMADRI_platanomachoverde: 1,
        MERCAMADRI_cebollas: 99,
      },
    },
  },
  {
    id: 'DEL_1797600000000_Mercamadrid',
    data: {
      proveedor: 'Mercamadrid',
      estado: 'borrado',
      fecha: new Date('2026-12-18T12:00:00.000Z'),
      items: { MERCAMADRI_aguacates: 10 },
    },
  },
  {
    id: '2026-12-18_130000_Makro_Roberto_abcd',
    data: {
      proveedor: 'Makro',
      estado: 'enviado',
      fecha: new Date('2026-12-18T12:00:00.000Z'),
      items: { MERCAMADRI_limas: 5 },
    },
  },
];

async function withServer(handler, fn) {
  const server = http.createServer(handler);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  try {
    await fn(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test('verifyBearerToken: valid, previous rotation, invalid, missing', () => {
  assert.equal(verifyBearerToken(`Bearer ${TEST_TOKEN}`, [TEST_HASH]), true);
  assert.equal(verifyBearerToken(`Bearer ${TEST_TOKEN_PREV}`, [TEST_HASH, TEST_HASH_PREV]), true);
  assert.equal(verifyBearerToken('Bearer wrong-token', [TEST_HASH]), false);
  assert.equal(verifyBearerToken(`Basic ${TEST_TOKEN}`, [TEST_HASH]), false);
  assert.equal(verifyBearerToken(undefined, [TEST_HASH]), false);
  assert.equal(verifyBearerToken(`Bearer ${TEST_TOKEN}`, []), false);
});

test('parseWindow: requires since/until with TZ, rejects >7d and extra params', () => {
  assert.equal(parseWindow(new URLSearchParams('')).status, 400);
  assert.equal(parseWindow(new URLSearchParams('since=2026-12-17T00:00:00&until=2026-12-18T00:00:00Z')).status, 400);
  assert.equal(parseWindow(new URLSearchParams('since=2026-12-18T00:00:00Z&until=2026-12-17T00:00:00Z')).status, 400);
  assert.equal(parseWindow(new URLSearchParams('since=2026-12-01T00:00:00Z&until=2026-12-08T00:00:01Z')).status, 400);
  assert.equal(parseWindow(new URLSearchParams('since=2026-12-17T00:00:00Z&until=2026-12-18T00:00:00Z&proveedor=Makro')).status, 400);
  assert.equal(parseWindow(new URLSearchParams('since=2026-12-17T00:00:00Z&until=2026-12-18T00:00:00Z&token=abc')).status, 401);

  const ok = parseWindow(new URLSearchParams('since=2026-12-01T00:00:00Z&until=2026-12-08T00:00:00Z'));
  assert.equal(ok.error, undefined);
});

test('cruce medianoche UTC/CET usa Timestamp y formatea Europe/Madrid', () => {
  const midnightDoc = {
    id: '2026-12-11_005333_Mercamadrid_Aarn_sdzq',
    data: {
      proveedor: 'Mercamadrid',
      estado: 'enviado',
      fecha: { toDate: () => new Date('2026-12-11T23:53:33.000Z') }, // 2026-12-12 00:53:33 CET
      fecha_corta: '2026-12-11', // UTC bug in client - must be ignored
      items: { MERCAMADRI_limas: 2 },
    },
  };
  assert.equal(formatMadridIso(Date.parse('2026-12-11T23:53:33.000Z')), '2026-12-12T00:53:33+01:00');
  const res = buildMercamadridSummary([midnightDoc], {
    sinceMs: Date.parse('2026-12-12T00:00:00+01:00'),
    untilMs: Date.parse('2026-12-12T06:00:00+01:00'),
    refSalt: TEST_SALT,
  });
  assert.equal(res.pedidos_incluidos, 1);
  assert.equal(res.grupos.basilio.items[0].id, 'MERCAMADRI_limas');
  assert.equal(res.grupos.basilio.items[0].desglose[0].fecha_madrid, '2026-12-12T00:53:33+01:00');
});

test('agrupacion, whitelist, exclusion borrado, duplicados <10m, sin PII y digest estable', () => {
  const opts = {
    sinceMs: Date.parse('2026-12-17T00:00:00+01:00'),
    untilMs: Date.parse('2026-12-18T22:00:00+01:00'),
    refSalt: TEST_SALT,
  };
  const res1 = buildMercamadridSummary(SAMPLE_DOCS, opts);
  const res2 = buildMercamadridSummary([...SAMPLE_DOCS].reverse(), {
    ...opts,
    untilMs: Date.parse('2026-12-18T23:00:00+01:00'),
  });

  assert.equal(res1.pedidos_incluidos, 3);
  assert.equal(res1.digest, res2.digest);
  assert.equal(res1.grupos.hermanos_montes.items.length, 1);
  assert.equal(res1.grupos.hermanos_montes.items[0].cantidad_total, 2);

  const basilioIds = res1.grupos.basilio.items.map((i) => i.id);
  assert.deepEqual(basilioIds, ['MERCAMADRI_naranjas', 'MERCAMADRI_platanomachoverde']);
  assert.equal(res1.grupos.basilio.items[0].cantidad_total, 45);
  assert.equal(res1.grupos.basilio.items[0].desglose.length, 3);

  assert.equal(res1.posibles_duplicados.length, 1);
  assert.equal(res1.posibles_duplicados[0].id, 'MERCAMADRI_naranjas');
  assert.equal(res1.posibles_duplicados[0].cantidad, 15);
  assert.equal(res1.posibles_duplicados[0].refs.length, 2);

  const raw = JSON.stringify(res1);
  for (const forbidden of ['Amina', 'Jazm', 'example.com', 'vp8l', '9qgp', '624t', 'tomates', 'cebollas', 'nota privada', 'order_id']) {
    assert.equal(raw.includes(forbidden), false, `Found forbidden string: ${forbidden}`);
  }
});

test('HTTP matrix: 401, 405, 404, 429, 200, no CORS, Cache-Control no-store', async () => {
  let nowMs = 1_000_000;
  const logs = [];
  const handler = createHandler({
    fetchOrders: async () => SAMPLE_DOCS,
    allowedHashes: [TEST_HASH],
    refSalt: TEST_SALT,
    checkRateLimit: createRateLimiter({ maxRequests: 3, windowMs: 60_000, now: () => nowMs }),
    log: (e) => logs.push(e),
  });

  const qs = 'since=2026-12-17T00%3A00%3A00%2B01%3A00&until=2026-12-18T22%3A00%3A00%2B01%3A00';
  await withServer(handler, async (base) => {
    const r404 = await fetch(`${base}/api/otra`);
    assert.equal(r404.status, 404);

    const r405 = await fetch(`${base}/api/muse/mercamadrid?${qs}`, { method: 'POST' });
    assert.equal(r405.status, 405);
    assert.equal(r405.headers.get('allow'), 'GET');

    const r401a = await fetch(`${base}/api/muse/mercamadrid?${qs}`);
    assert.equal(r401a.status, 401);

    const r401b = await fetch(`${base}/api/muse/mercamadrid?${qs}`, {
      headers: { Authorization: 'Bearer nope' },
    });
    assert.equal(r401b.status, 401);

    const r200 = await fetch(`${base}/api/muse/mercamadrid?${qs}`, {
      headers: { Authorization: `Bearer ${TEST_TOKEN}` },
    });
    assert.equal(r200.status, 200);
    assert.equal(r200.headers.get('cache-control'), 'no-store');
    assert.equal(r200.headers.get('access-control-allow-origin'), null);

    // 4th call exceeds maxRequests=3
    const r429 = await fetch(`${base}/api/muse/mercamadrid?${qs}`, {
      headers: { Authorization: `Bearer ${TEST_TOKEN}` },
    });
    assert.equal(r429.status, 429);
  });

  // Logs must never contain token or query string
  const logsStr = JSON.stringify(logs);
  assert.equal(logsStr.includes(TEST_TOKEN), false);
  assert.equal(logsStr.includes('nope'), false);
  assert.equal(logsStr.includes('since='), false);
});

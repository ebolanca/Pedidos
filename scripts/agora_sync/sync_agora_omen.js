/*
 * scripts/agora_sync/sync_agora_omen.js
 * Sincronizador centralizado para OMEN (Node.js / PM2).
 * Se conecta por SSH de solo lectura a ELRAIL (.\AGORA -> igtpos),
 * descarga el mapeo de Firestore y las recetas de Google Sheets,
 * explota el consumo real de ingredientes y actualiza Firestore.
 *
 * Modos:
 *   node scripts/agora_sync/sync_agora_omen.js           -> Sincronizacion puntual (ultimos 4 dias diarios + resumen 30d)
 *   node scripts/agora_sync/sync_agora_omen.js --full    -> Incluye los 30 dias en agora_consumo_diario
 *   node scripts/agora_sync/sync_agora_omen.js --daemon  -> Modo PM2: ejecuta todos los dias a las 04:00
 */

if (!process.env.TZ) {
    process.env.TZ = 'Europe/Madrid';
}

const fs = require('fs');
const os = require('os');
const path = require('path');
const https = require('https');
const admin = require('firebase-admin');
const { Client: SshClient } = require('ssh2');

const SYNC_HOUR = 4;   // 04:00 AM (cafeteria cerrada; abre a las 06:00)
const SYNC_MINUTE = 0;

const PREFIXES = [
    'bebida cerveza ', 'bebida ', 'tapa ', 'racion ', 'desayuno ',
    'hamburguesa ', 'ensalada ', 'campero ', 'montado ', 'japo ',
    'postre ', 'sandwich ', 'tosta ', 'combi ', 'salsa ', 'hot dog '
];

const ELRAIL_PINNED_HOST_SHA256 = new Set([
    'fef32f451a6b662560784879c67a34d8be043fafb9795bb3faa2246fc5b788df', // ssh-ed25519
    '337555f3b0802f058d2cf25fa1f4cc42b4be6e00cc55bfb54f6ee827a687ece1', // ecdsa-sha2-nistp256
    '180170229e6d5802d400075c76ad072f8fee5d9df25d0da1a41a685c45c9c12a'  // ssh-rsa
]);

function initFirestore() {
    const candidates = [
        process.env.GOOGLE_APPLICATION_CREDENTIALS,
        '/home/roberto/.secrets/pedidos-service-account.json',
        path.resolve(__dirname, '../../pedidos-service-account.json'),
        path.resolve(__dirname, '../../../pedidos-service-account.json'),
        path.resolve(process.cwd(), 'pedidos-service-account.json')
    ].filter(Boolean);
    const saPath = candidates.find(p => fs.existsSync(p));
    if (!saPath) {
        throw new Error('No se encuentra pedidos-service-account.json');
    }
    if (!admin.apps.length) {
        admin.initializeApp({ credential: admin.credential.cert(require(saPath)) });
    }
    return admin.firestore();
}

function loadSshConfig() {
    const candidates = [
        process.env.ELRAIL_SSH_CONFIG,
        '/home/roberto/.secrets/elrail-ssh.json',
        path.resolve(__dirname, '../../elrail-ssh.json'),
        path.resolve(__dirname, '../../../elrail-ssh.json'),
        path.resolve(process.cwd(), 'elrail-ssh.json')
    ].filter(Boolean);
    const cfgPath = candidates.find(p => fs.existsSync(p));
    const fileCfg = cfgPath ? JSON.parse(fs.readFileSync(cfgPath, 'utf8')) : {};
    const host = process.env.ELRAIL_HOST || fileCfg.host;
    const port = parseInt(process.env.ELRAIL_PORT || fileCfg.port || '22', 10);
    const username = process.env.ELRAIL_USER || fileCfg.username;
    const password = process.env.ELRAIL_PASS || fileCfg.password;
    if (!host || !username || !password) {
        throw new Error('Falta configuracion SSH de ELRAIL (elrail-ssh.json o ELRAIL_HOST/USER/PASS)');
    }
    const allowedHashes = process.env.ELRAIL_HOST_SHA256
        ? new Set(process.env.ELRAIL_HOST_SHA256.split(',').map(h => h.trim().toLowerCase()).filter(Boolean))
        : ELRAIL_PINNED_HOST_SHA256;
    return {
        host,
        port,
        username,
        password,
        readyTimeout: 15000,
        keepaliveInterval: 10000,
        keepaliveCountMax: 3,
        hostHash: 'sha256',
        hostVerifier: (hashedKey) => {
            const ok = allowedHashes.has(String(hashedKey || '').toLowerCase());
            if (!ok) {
                console.error(`❌ [SSH] Huella SHA-256 inesperada para ${host}: ${hashedKey}`);
            }
            return ok;
        }
    };
}

function norm(s) {
    if (!s) return '';
    return s.toString().trim().toLowerCase()
        .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, ' ').trim();
}

function normKeyWithPipe(s) {
    if (!s) return '';
    const parts = s.toString().split('|');
    return parts.length > 1 ? `${norm(parts[0])}|${norm(parts[1])}` : norm(s);
}

function stripPrefix(s) {
    const n = norm(s);
    for (const p of PREFIXES) {
        if (n.startsWith(p)) return n.slice(p.length).trim();
    }
    return n;
}

function parseEsNum(s) {
    if (s === null || s === undefined || s === '') return 0;
    if (typeof s === 'number') return Number.isFinite(s) ? s : 0;
    const clean = s.toString().replace(/[€"\s]/g, '').replace(',', '.').trim();
    const val = parseFloat(clean);
    return Number.isFinite(val) ? val : 0;
}

function round2(n) {
    return Math.round(n * 100) / 100;
}

function localDateStr(dateObj = new Date()) {
    const y = dateObj.getFullYear();
    const m = String(dateObj.getMonth() + 1).padStart(2, '0');
    const d = String(dateObj.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
}

function addDaysStr(baseDate, deltaDays) {
    const d = new Date(baseDate.getTime());
    d.setDate(d.getDate() + deltaDays);
    return localDateStr(d);
}

function fetchUrl(url, maxRedirects = 5) {
    return new Promise((resolve, reject) => {
        const req = https.get(url, { headers: { 'User-Agent': 'RailAgoraSync/1.0' }, timeout: 20000 }, (res) => {
            if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && maxRedirects > 0) {
                res.resume();
                return resolve(fetchUrl(res.headers.location, maxRedirects - 1));
            }
            if (res.statusCode !== 200) {
                res.resume();
                return reject(new Error(`HTTP ${res.statusCode} al descargar ${url}`));
            }
            const chunks = [];
            res.on('data', c => chunks.push(c));
            res.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
        });
        req.on('timeout', () => {
            req.destroy(new Error(`Timeout HTTP (20s) al descargar ${url}`));
        });
        req.on('error', reject);
    });
}

function parseCsv(csv) {
    const rows = [];
    let curRow = [];
    let cur = '';
    let inQuotes = false;

    for (let i = 0; i < csv.length; i++) {
        const ch = csv[i];
        if (inQuotes) {
            if (ch === '"') {
                if (i + 1 < csv.length && csv[i + 1] === '"') {
                    cur += '"';
                    i++;
                } else {
                    inQuotes = false;
                }
            } else {
                cur += ch;
            }
        } else if (ch === '"') {
            inQuotes = true;
        } else if (ch === ',') {
            curRow.push(cur);
            cur = '';
        } else if (ch === '\r') {
            // ignorar CR
        } else if (ch === '\n') {
            curRow.push(cur);
            cur = '';
            rows.push(curRow);
            curRow = [];
        } else {
            cur += ch;
        }
    }
    if (cur.length > 0 || curRow.length > 0) {
        curRow.push(cur);
        rows.push(curRow);
    }
    return rows;
}

async function loadPriceList(sheetId, priceListGid) {
    const url = `https://docs.google.com/spreadsheets/d/${sheetId}/export?format=csv&gid=${priceListGid}`;
    const rows = parseCsv(await fetchUrl(url));
    const map = new Map();
    for (let i = 2; i < rows.length; i++) {
        const r = rows[i];
        if (!r || !r[0] || !r[0].trim()) continue;
        const nombre = r[0].trim();
        const key = norm(nombre);
        if (!key || map.has(key)) continue;
        map.set(key, {
            nombre,
            cantidad: r[1] ? parseEsNum(r[1]) : 0,
            unidad: r[2] ? r[2].trim() : '',
            proveedor: r[7] ? r[7].trim() : ''
        });
    }
    return map;
}

function addRecipeLine(rec, qtyStr, ing) {
    const ning = norm(ing);
    if (ning === 'peso total') {
        const v = parseEsNum(qtyStr);
        if (v > 0) { rec.batchYield = v; rec.isUnitBatch = false; }
        return;
    }
    if (ning === 'unidades total') {
        const v = parseEsNum(qtyStr);
        if (v > 0) { rec.batchYield = v; rec.isUnitBatch = true; }
        return;
    }
    if (ning === 'desperdicio') return;

    const q = parseEsNum(qtyStr);
    if (q > 0) rec.lines.push({ qty: q, ingredient: ing.trim() });
}

async function loadBomTabs(sheetId, bomTabs) {
    const bomByNorm = new Map();
    const bomByStripped = new Map();

    await Promise.all(bomTabs.map(async (tab) => {
        const url = `https://docs.google.com/spreadsheets/d/${sheetId}/export?format=csv&gid=${tab.gid}`;
        const rows = parseCsv(await fetchUrl(url));
        let current = null;

        for (let i = 1; i < rows.length; i++) {
            const r = rows[i];
            const c0 = (r[0] || '').trim();
            const c1 = (r[1] || '').trim();
            const c2 = (r[2] || '').trim();

            if (!c0 && !c1 && !c2) {
                current = null;
                continue;
            }
            if (c0) {
                const rk = norm(c0);
                if (!bomByNorm.has(rk)) {
                    current = { tab: tab.name, name: c0, batchYield: 1.0, isUnitBatch: false, lines: [] };
                    bomByNorm.set(rk, current);
                    if (tab.name !== 'Recetas comida') {
                        const sk = stripPrefix(c0);
                        if (!bomByStripped.has(sk)) bomByStripped.set(sk, []);
                        bomByStripped.get(sk).push(current);
                    }
                } else {
                    current = bomByNorm.get(rk);
                }
                if (c2) addRecipeLine(current, c1, c2);
            } else if (current && c2) {
                addRecipeLine(current, c1, c2);
            }
        }
    }));

    return { bomByNorm, bomByStripped };
}

function queryAgoraViaSsh(sshCfg) {
    const psScript = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$ErrorActionPreference = 'Stop'
$conn = New-Object System.Data.SqlClient.SqlConnection("Server=.\\AGORA;Database=igtpos;Integrated Security=True;Connection Timeout=20;")
$conn.Open()

$cMax = $conn.CreateCommand()
$cMax.CommandText = "SELECT CONVERT(varchar(19), MAX(CreationDate), 126) FROM Ticket"
$lastTicket = [string]$cMax.ExecuteScalar()
Write-Output ("LASTTICKET\`t" + $lastTicket)

$c1 = $conn.CreateCommand()
$c1.CommandTimeout = 60
$c1.CommandText = @"
SELECT
    CONVERT(varchar(10), ps.BusinessDay, 23) AS BusinessDayStr,
    f.Name AS FamilyName,
    p.Id AS ProductId,
    p.Name AS ProductName,
    ps.SaleFormatName,
    ps.SaleFormatRatio,
    ps.TicketLineType,
    ps.IsLine,
    SUM(ps.Quantity) AS Qty,
    SUM(ps.NetAmount) AS NetAmt
FROM getProductSales(0) ps
INNER JOIN SaleFormat sf ON ps.SaleFormatId = sf.Id
INNER JOIN Product p ON p.Id = sf.ProductId
INNER JOIN Family f ON p.FamilyId = f.Id
WHERE ps.BusinessDay >= DATEADD(day, -30, CAST(GETDATE() AS DATE))
GROUP BY CONVERT(varchar(10), ps.BusinessDay, 23), f.Name, p.Id, p.Name, ps.SaleFormatName, ps.SaleFormatRatio, ps.TicketLineType, ps.IsLine
"@
$r1 = $c1.ExecuteReader()
while ($r1.Read()) {
    Write-Output ("LINE\`t" + $r1["BusinessDayStr"] + "\`t" + $r1["FamilyName"] + "\`t" + $r1["ProductId"] + "\`t" + $r1["ProductName"] + "\`t" + $r1["SaleFormatName"] + "\`t" + $r1["SaleFormatRatio"] + "\`t" + $r1["TicketLineType"] + "\`t" + $r1["IsLine"] + "\`t" + $r1["Qty"] + "\`t" + $r1["NetAmt"])
}
$r1.Close()

$c2 = $conn.CreateCommand()
$c2.CommandTimeout = 60
$c2.CommandText = @"
SELECT
    CONVERT(varchar(10), i.BusinessDay, 23) AS BusinessDayStr,
    l.ProductName AS BaseProduct,
    l.SaleFormatName AS BaseFormat,
    a.ProductName AS AddinName,
    SUM(l.Quantity) AS Qty
FROM TicketLineAddin a
INNER JOIN TicketLine l ON a.TicketLineId = l.Id AND l.IsCancelled = 0
INNER JOIN Ticket t ON l.TicketId = t.Id
INNER JOIN InvoiceItem ii ON ii.TicketId = t.Id
INNER JOIN Invoice i ON ii.InvoiceId = i.Id
WHERE i.BusinessDay >= DATEADD(day, -30, CAST(GETDATE() AS DATE))
GROUP BY CONVERT(varchar(10), i.BusinessDay, 23), l.ProductName, l.SaleFormatName, a.ProductName
"@
$r2 = $c2.ExecuteReader()
while ($r2.Read()) {
    Write-Output ("ADDIN\`t" + $r2["BusinessDayStr"] + "\`t" + $r2["BaseProduct"] + "\`t" + $r2["BaseFormat"] + "\`t" + $r2["AddinName"] + "\`t" + $r2["Qty"])
}
$r2.Close()
$conn.Close()
`;

    const encoded = Buffer.from(psScript, 'utf16le').toString('base64');
    return new Promise((resolve, reject) => {
        const conn = new SshClient();
        let settled = false;
        const finish = (err, result) => {
            if (settled) return;
            settled = true;
            clearTimeout(execTimer);
            if (err) reject(err);
            else resolve(result);
        };
        const execTimer = setTimeout(() => {
            try { conn.end(); } catch (_) {}
            finish(new Error('SSH timeout global (120000ms) esperando respuesta de PowerShell en ELRAIL'));
        }, 120000);

        conn.on('ready', () => {
            conn.exec(`powershell -NoProfile -EncodedCommand ${encoded}`, (err, stream) => {
                if (err) {
                    conn.end();
                    return finish(err);
                }
                let out = '';
                let errOut = '';
                stream.on('data', d => { out += d.toString('utf8'); });
                stream.stderr.on('data', d => { errOut += d.toString('utf8'); });
                stream.on('close', (code) => {
                    conn.end();
                    if (code !== 0) {
                        return finish(new Error(`SSH comando fallo (code ${code}): ${errOut}`));
                    }
                    finish(null, parseSqlOutput(out));
                });
            });
        }).on('error', (err) => finish(err)).connect(sshCfg);
    });
}

function parseSqlOutput(raw) {
    let lastTicketAt = '';
    const sales = [];
    const addins = [];

    for (const line of raw.split(/\r?\n/)) {
        if (!line) continue;
        const p = line.split('\t');
        if (p[0] === 'LASTTICKET') {
            lastTicketAt = (p[1] || '').trim();
        } else if (p[0] === 'LINE' && p.length >= 11) {
            sales.push({
                businessDay: p[1],
                family: p[2],
                productId: parseInt(p[3], 10) || 0,
                product: p[4],
                format: p[5] || '',
                ratio: parseEsNum(p[6]) || 1,
                lineType: parseInt(p[7], 10) || 0,
                isLine: p[8] === 'True' || p[8] === '1',
                qty: parseEsNum(p[9]),
                netAmount: parseEsNum(p[10])
            });
        } else if (p[0] === 'ADDIN' && p.length >= 6) {
            addins.push({
                businessDay: p[1],
                baseProduct: p[2],
                baseFormat: p[3] || '',
                addinName: p[4],
                qty: parseEsNum(p[5])
            });
        }
    }
    return { lastTicketAt, sales, addins };
}

function findRecipe(family, product, format, aliasMap, bomByNorm, bomByStripped) {
    const np = norm(product);
    const nf = norm(format);

    if (nf && aliasMap.has(`${np}|${nf}`)) {
        const rec = bomByNorm.get(norm(aliasMap.get(`${np}|${nf}`)));
        if (rec) return rec;
    }
    if (aliasMap.has(np)) {
        const rec = bomByNorm.get(norm(aliasMap.get(np)));
        if (rec) return rec;
    }

    const exact = bomByNorm.get(np);
    if (exact && exact.tab !== 'Recetas comida') return exact;

    let cands = bomByStripped.get(np);
    if (!cands && np.endsWith(' qr')) {
        cands = bomByStripped.get(np.slice(0, -3).trim());
    }
    if (cands && cands.length > 0) {
        const nfam = norm(family);
        const match = cands.find(c => {
            const ntab = norm(c.tab);
            return ntab.includes(nfam) || nfam.includes(ntab) || (nfam === 'tapas qr' && ntab === 'tapas');
        });
        return match || cands[0];
    }
    return null;
}

function addIngredient(dayMap, displayNames, ingName, qty) {
    if (!ingName || Math.abs(qty) < 1e-6) return;
    const k = norm(ingName);
    if (!k) return;
    if (!displayNames.has(k)) displayNames.set(k, ingName.trim());
    dayMap.set(k, (dayMap.get(k) || 0) + qty);
}

function explodeRecipe(entry, mult, dayMap, displayNames, bomByNorm, priceItems, depth = 0) {
    if (depth > 3 || !entry) return;
    const effMult = ((depth > 0 || entry.tab === 'Recetas comida') && entry.batchYield > 0)
        ? (mult / entry.batchYield)
        : mult;

    for (const line of entry.lines) {
        const ning = norm(line.ingredient);
        const subRec = bomByNorm.get(ning);
        const isMassOrValidSub = subRec && (
            !subRec.isUnitBatch ||
            (line.qty <= 20 && !priceItems.has(ning)) ||
            (subRec.tab === 'Recetas comida' && !subRec.isUnitBatch && subRec.batchYield >= 20)
        );
        const shouldRecurse = isMassOrValidSub && (subRec.tab === 'Recetas comida' || !priceItems.has(ning));

        if (shouldRecurse) {
            explodeRecipe(subRec, effMult * line.qty, dayMap, displayNames, bomByNorm, priceItems, depth + 1);
        } else {
            addIngredient(dayMap, displayNames, line.ingredient, effMult * line.qty);
        }
    }
}

async function runSync({ fullDaily = false } = {}) {
    const startMs = Date.now();
    console.log(`[${new Date().toISOString()}] Iniciando sincronizacion Agora (OMEN -> SSH ELRAIL -> Firestore, full=${fullDaily})...`);

    const db = initFirestore();
    const sshCfg = loadSshConfig();

    const mapeoSnap = await db.collection('agora_config').doc('mapeo').get();
    if (!mapeoSnap.exists) {
        throw new Error('No existe agora_config/mapeo en Firestore. Ejecuta seed_agora_config.js primero.');
    }
    const cfg = mapeoSnap.data();

    const aliasMap = new Map();
    for (const [k, v] of Object.entries(cfg.agoraToReceta || {})) {
        aliasMap.set(normKeyWithPipe(k), v);
    }

    const directOverrides = new Map();
    for (const [k, list] of Object.entries(cfg.directOverrideIngredients || {})) {
        directOverrides.set(norm(k), list);
    }

    const addinRules = (cfg.addinReglas || []).map(r => ({
        ...r,
        normAddin: norm(r.addin),
        normBase: norm(r.baseContains || '')
    }));

    const [priceItems, { bomByNorm, bomByStripped }, agoraData] = await Promise.all([
        loadPriceList(cfg.sheetId, cfg.priceListGid),
        loadBomTabs(cfg.sheetId, cfg.bomTabs || []),
        queryAgoraViaSsh(sshCfg)
    ]);

    console.log(`  Sheets: ${priceItems.size} ingredientes, ${bomByNorm.size} recetas | SQL: ${agoraData.sales.length} lineas, ${agoraData.addins.length} addins | Ultimo ticket: ${agoraData.lastTicketAt}`);

    const now = new Date();
    const todayStr = localDateStr(now);
    const cutoff7dStr = addDaysStr(now, -7);
    const cutoff14dStr = addDaysStr(now, -14);

    const dailyIngs = new Map();
    const displayNames = new Map();
    const directSales = new Map();
    const unmapped14d = new Map();
    let totalQty14d = 0;
    let mappedQty14d = 0;

    for (const row of agoraData.sales) {
        if (!row.isLine || row.lineType === 1) continue;

        const pKey = norm(row.product);
        if (!directSales.has(pKey)) {
            directSales.set(pKey, { nombre: row.product, familia: row.family, qtyHoy: 0, qty7d: 0, qty14d: 0, qty30d: 0, net30d: 0 });
        }
        const ds = directSales.get(pKey);
        const effQty = row.qty * row.ratio;
        if (row.businessDay === todayStr) ds.qtyHoy += effQty;
        if (row.businessDay >= cutoff7dStr) ds.qty7d += effQty;
        if (row.businessDay >= cutoff14dStr) ds.qty14d += effQty;
        ds.qty30d += effQty;
        ds.net30d += row.netAmount;

        const is14d = row.businessDay >= cutoff14dStr;
        if (is14d) totalQty14d += row.qty;

        if (!dailyIngs.has(row.businessDay)) dailyIngs.set(row.businessDay, new Map());
        const dayMap = dailyIngs.get(row.businessDay);

        if (directOverrides.has(pKey)) {
            if (is14d) mappedQty14d += row.qty;
            for (const ov of directOverrides.get(pKey)) {
                addIngredient(dayMap, displayNames, ov.ing, row.qty * ov.qty);
            }
            continue;
        }

        const rec = findRecipe(row.family, row.product, row.format, aliasMap, bomByNorm, bomByStripped);
        if (rec) {
            if (is14d) mappedQty14d += row.qty;
            const fmtMult = norm(row.format).includes('media racion') ? 0.5 : 1.0;
            explodeRecipe(rec, row.qty * fmtMult, dayMap, displayNames, bomByNorm, priceItems, 0);
        } else if (is14d) {
            const uKey = `${pKey}|${norm(row.format)}`;
            if (!unmapped14d.has(uKey)) {
                unmapped14d.set(uKey, { nombre: row.product, familia: row.family, formato: row.format, qty14d: 0, net14d: 0 });
            }
            const u = unmapped14d.get(uKey);
            u.qty14d += row.qty;
            u.net14d += row.netAmount;
        }
    }

    for (const a of agoraData.addins) {
        if (!dailyIngs.has(a.businessDay)) dailyIngs.set(a.businessDay, new Map());
        const dayMap = dailyIngs.get(a.businessDay);
        const na = norm(a.addinName);
        const nb = norm(a.baseProduct);

        for (const rule of addinRules) {
            if (na !== rule.normAddin) continue;
            if (rule.normBase && !nb.includes(rule.normBase)) continue;

            if (rule.tipo === 'replace') {
                addIngredient(dayMap, displayNames, rule.addIng, a.qty * rule.addQty);
                addIngredient(dayMap, displayNames, rule.removeIng, -a.qty * rule.removeQty);
            } else if (rule.tipo === 'add') {
                addIngredient(dayMap, displayNames, rule.addIng, a.qty * rule.addQty);
            } else if (rule.tipo === 'recipe') {
                const rec = bomByNorm.get(norm(rule.recipeName));
                if (rec) explodeRecipe(rec, a.qty, dayMap, displayNames, bomByNorm, priceItems, 0);
            }
        }
    }

    // Limpiar cantidades <= 0 y construir resumenes
    const ingTotals = {};
    const diasObj = {};

    for (const [dayStr, dayMap] of Array.from(dailyIngs.entries()).sort((a, b) => a[0].localeCompare(b[0]))) {
        const cleanDay = {};
        const isHoy = dayStr === todayStr;
        const is7d = dayStr >= cutoff7dStr;
        const is14d = dayStr >= cutoff14dStr;

        for (const [k, rawVal] of dayMap.entries()) {
            const val = round2(rawVal);
            if (val <= 0) continue;
            cleanDay[k] = val;

            if (!ingTotals[k]) {
                const pi = priceItems.get(k);
                ingTotals[k] = {
                    nombre: displayNames.get(k) || (pi ? pi.nombre : k),
                    unidadSheet: pi ? pi.unidad : '',
                    cantidadSheet: pi ? pi.cantidad : 0,
                    proveedorSheet: pi ? pi.proveedor : '',
                    qtyHoy: 0,
                    qty7d: 0,
                    qty14d: 0,
                    qty30d: 0
                };
            }
            if (isHoy) ingTotals[k].qtyHoy = round2(ingTotals[k].qtyHoy + val);
            if (is7d) ingTotals[k].qty7d = round2(ingTotals[k].qty7d + val);
            if (is14d) ingTotals[k].qty14d = round2(ingTotals[k].qty14d + val);
            ingTotals[k].qty30d = round2(ingTotals[k].qty30d + val);
        }
        diasObj[dayStr] = cleanDay;
    }

    const ventasDirectasObj = {};
    Array.from(directSales.entries())
        .sort((a, b) => b[1].qty30d - a[1].qty30d)
        .slice(0, 120)
        .forEach(([k, v]) => {
            ventasDirectasObj[k] = {
                nombre: v.nombre,
                familia: v.familia,
                qtyHoy: round2(v.qtyHoy),
                qty7d: round2(v.qty7d),
                qty14d: round2(v.qty14d),
                qty30d: round2(v.qty30d),
                net30d: round2(v.net30d)
            };
        });

    const sinMapearTop = Array.from(unmapped14d.values())
        .sort((a, b) => b.qty14d - a.qty14d)
        .slice(0, 25)
        .map(u => ({
            nombre: u.nombre,
            familia: u.familia,
            formato: u.formato,
            qty14d: round2(u.qty14d),
            net14d: round2(u.net14d)
        }));

    const pct = totalQty14d > 0 ? Math.round((mappedQty14d * 1000) / totalQty14d) / 10 : 0;

    // Escritura en Firestore
    await db.collection('agora_consumo').doc('resumen_actual').set({
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        hoyFecha: todayStr,
        lastTicketAt: agoraData.lastTicketAt,
        origenSync: `OMEN (${os.hostname()})`,
        cobertura: {
            unidadesTotales14d: Math.round(totalQty14d * 10) / 10,
            unidadesMapeadas14d: Math.round(mappedQty14d * 10) / 10,
            porcentaje: pct,
            sinMapearTop
        },
        ingredientes: ingTotals,
        ventasDirectas: ventasDirectasObj
    });

    await db.collection('agora_consumo').doc('ultimos_30_dias').set({
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        dias: diasObj
    });

    const minDailyUpload = fullDaily ? '0000-00-00' : addDaysStr(now, -3);
    const daysToUpload = Object.keys(diasObj).filter(d => d >= minDailyUpload).sort();

    // Batch write (max 500 por batch; aqui son <= 31)
    const batch = db.batch();
    for (const dayStr of daysToUpload) {
        const ingDoc = {};
        for (const [k, qty] of Object.entries(diasObj[dayStr])) {
            ingDoc[k] = {
                nombre: displayNames.get(k) || k,
                qty
            };
        }
        batch.set(db.collection('agora_consumo_diario').doc(dayStr), {
            fecha: dayStr,
            updatedAt: admin.firestore.FieldValue.serverTimestamp(),
            ingredientes: ingDoc
        });
    }
    await batch.commit();

    const elapsed = ((Date.now() - startMs) / 1000).toFixed(1);
    console.log(`✅ Sync completado en ${elapsed}s: ${Object.keys(ingTotals).length} ingredientes, ${daysToUpload.length} docs diarios, cobertura 14d = ${pct}%.`);
}

function scheduleNextRun() {
    const now = new Date();
    const next = new Date(now.getFullYear(), now.getMonth(), now.getDate(), SYNC_HOUR, SYNC_MINUTE, 0, 0);
    if (next <= now) {
        next.setDate(next.getDate() + 1);
    }
    const msUntil = next.getTime() - now.getTime();
    console.log(`🕒 Proxima ejecucion programada: ${next.toLocaleString('es-ES')} (en ${(msUntil / 3600000).toFixed(2)} horas)`);

    setTimeout(async () => {
        try {
            await runSync({ fullDaily: false });
        } catch (err) {
            console.error('❌ Error en sincronizacion diaria 04:00:', err);
        } finally {
            scheduleNextRun();
        }
    }, msUntil);
}

async function main() {
    const args = process.argv.slice(2);
    const isDaemon = args.includes('--daemon');
    const isFull = args.includes('--full');
    const runOnStart = args.includes('--run-now');

    if (isDaemon) {
        console.log(`🚀 Modo Daemon PM2 activado (ejecucion diaria a las ${String(SYNC_HOUR).padStart(2, '0')}:${String(SYNC_MINUTE).padStart(2, '0')}).`);
        if (runOnStart) {
            try {
                await runSync({ fullDaily: isFull });
            } catch (err) {
                console.error('❌ Error en ejecucion inicial:', err);
            }
        }
        scheduleNextRun();
    } else {
        await runSync({ fullDaily: isFull });
        process.exit(0);
    }
}

main().catch(err => {
    console.error('❌ Error fatal en sync_agora_omen:', err);
    process.exit(1);
});

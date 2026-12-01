/*
 * scripts/invoices/fill_missing_prices_from_facturas.js
 * Rellena el campo `precio` (e `iva` si falta) en Firestore para los productos
 * del catálogo que actualmente están "Sin Precio" y tienen precio real en facturas (6m).
 */
const fs = require('fs');
const path = require('path');
const admin = require('firebase-admin');

const sa = require(path.resolve(__dirname, '../../pedidos-service-account.json'));
if (!admin.apps.length) {
    admin.initializeApp({ credential: admin.credential.cert(sa) });
}
const db = admin.firestore();

const ENRICHED_JSON = 'C:/Users/MSI Roberto/.gemini/antigravity/brain/9d514ff0-8cd9-4e88-a482-3591fbab306c/scratch/enriched_catalog_6m.json';

function hasValidPrice(val) {
    if (val === undefined || val === null) return false;
    const str = val.toString().trim().replace(',', '.');
    if (!str) return false;
    const n = parseFloat(str);
    return Number.isFinite(n) && n > 0;
}

async function main() {
    const raw = JSON.parse(fs.readFileSync(ENRICHED_JSON, 'utf8'));
    const enriched = raw.enriched || [];

    const refs = enriched.map(item =>
        db.collection('proveedores').doc(item.prov).collection('productos').doc(item.id)
    );
    const snaps = await db.getAll(...refs);

    const nowIso = new Date().toISOString();
    const updates = [];
    let skippedWithPrice = 0;
    let skippedNoInvoicePrice = 0;

    for (let i = 0; i < enriched.length; i++) {
        const item = enriched[i];
        const snap = snaps[i];
        if (!snap.exists) continue;

        const data = snap.data() || {};
        if (hasValidPrice(data.precio)) {
            skippedWithPrice++;
            continue;
        }

        const fi = item.facturaInfo || {};
        const pFactura = Number(fi.precioEnvaseSinIva);
        if (!Number.isFinite(pFactura) || pFactura <= 0) {
            skippedNoInvoicePrice++;
            continue;
        }

        const newPriceStr = pFactura.toFixed(2);
        const patch = {
            precio: newPriceStr,
            precioAnterior: data.precio || ''
        };

        const existingIva = parseFloat(data.iva);
        if ((!Number.isFinite(existingIva) || existingIva === 0) && Number.isFinite(Number(fi.ivaPct)) && Number(fi.ivaPct) > 0) {
            patch.iva = Number(fi.ivaPct);
        }

        const hist = Array.isArray(data.historialPrecios) ? data.historialPrecios.slice(-4) : [];
        hist.push({ fecha: nowIso, precio: newPriceStr });
        patch.historialPrecios = hist;

        updates.push({
            ref: snap.ref,
            prov: item.prov,
            nombre: item.nombre,
            precio: newPriceStr,
            iva: patch.iva !== undefined ? patch.iva : (data.iva || 0),
            patch
        });
    }

    for (let i = 0; i < updates.length; i += 400) {
        const batch = db.batch();
        for (const u of updates.slice(i, i + 400)) {
            batch.set(u.ref, u.patch, { merge: true });
        }
        await batch.commit();
    }

    console.log(`Productos revisados (enlazados a facturas): ${enriched.length}`);
    console.log(`Ya tenían precio (respetados): ${skippedWithPrice}`);
    console.log(`Sin precio válido en factura: ${skippedNoInvoicePrice}`);
    console.log(`Precios rellenados desde facturas: ${updates.length}`);
    for (const u of updates.slice(0, 15)) {
        console.log(`  + [${u.prov}] ${u.nombre}: ${u.precio} € (IVA ${u.iva}%)`);
    }
}

main().catch(err => {
    console.error('❌ Error:', err);
    process.exit(1);
});

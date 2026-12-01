/*
 * scripts/invoices/upload_facturas_firestore.js
 * Sube a Firestore el enriquecimiento real de 6 meses de facturas (2026-06 a 2026-11):
 * - facturaInfo en cada producto enlazado de proveedores/{prov}/productos/{id}
 * - Resumen agregado en agora_consumo/facturas_historico_6m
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

async function main() {
    const raw = JSON.parse(fs.readFileSync(ENRICHED_JSON, 'utf8'));
    const enriched = raw.enriched || [];
    const aggItems = raw.agg_items || [];

    console.log(`Subiendo facturaInfo (6 meses) a ${enriched.length} productos en Firestore...`);

    for (let i = 0; i < enriched.length; i += 400) {
        const batch = db.batch();
        const slice = enriched.slice(i, i + 400);
        for (const item of slice) {
            const ref = db.collection('proveedores').doc(item.prov).collection('productos').doc(item.id);
            batch.set(ref, { facturaInfo: item.facturaInfo }, { merge: true });
        }
        await batch.commit();
    }

    const byProv = {};
    for (const it of aggItems) {
        const p = it.provPedidos || 'Otros';
        if (!byProv[p]) byProv[p] = { proveedor: p, articulosUnicos: 0, compras: 0, importeNeto6m: 0 };
        byProv[p].articulosUnicos += 1;
        byProv[p].compras += it.compras || 0;
        byProv[p].importeNeto6m = Math.round((byProv[p].importeNeto6m + (it.importeTotal6m || 0)) * 100) / 100;
    }

    const topItems = aggItems
        .slice()
        .sort((a, b) => (b.importeTotal6m || 0) - (a.importeTotal6m || 0))
        .slice(0, 120)
        .map(x => ({
            proveedor: x.provPedidos,
            descripcion: x.descripcion,
            unidad: x.unidad,
            compras: x.compras,
            cadenciaDiasMedia: x.cadenciaDiasMedia || 0,
            bultosTotal: Math.round((x.bultosTotal || 0) * 100) / 100,
            cantidadNetaTotal: Math.round((x.cantidadNetaTotal || 0) * 100) / 100,
            ultimoPrecioSinIva: Math.round((x.ultimoPrecioEnvaseSinIva || 0) * 100) / 100,
            ivaPct: x.ivaPct || 0,
            importeTotal6m: Math.round((x.importeTotal6m || 0) * 100) / 100,
            ultimaFecha: x.ultimaFecha || ''
        }));

    await db.collection('agora_consumo').doc('facturas_historico_6m').set({
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        rango: '2026-06 a 2026-11',
        facturasProcesadas: raw.totalFacturas || 0,
        totalNeto6m: raw.totalSpend6m || 0,
        gastoMensual: raw.monthlySpend || {},
        productosEnlazados: enriched.length,
        resumenPorProveedor: Object.values(byProv).sort((a, b) => b.importeNeto6m - a.importeNeto6m),
        topArticulos: topItems
    });

    console.log(`✅ Firestore actualizado: ${enriched.length} productos con facturaInfo (6m) y agora_consumo/facturas_historico_6m.`);
}

main().catch(err => {
    console.error('❌ Error:', err);
    process.exit(1);
});

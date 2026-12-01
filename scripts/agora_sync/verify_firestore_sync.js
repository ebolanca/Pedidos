/*
 * scripts/agora_sync/verify_firestore_sync.js
 * Verifica las colecciones agora_config, agora_consumo y agora_consumo_diario en Firestore.
 */
const admin = require('firebase-admin');
const path = require('path');

const sa = require(path.resolve(__dirname, '../../pedidos-service-account.json'));
if (!admin.apps.length) {
    admin.initializeApp({ credential: admin.credential.cert(sa) });
}
const db = admin.firestore();

async function main() {
    const cfg = await db.collection('agora_config').doc('mapeo').get();
    console.log('1. agora_config/mapeo:', cfg.exists ? `OK (${Object.keys(cfg.data().agoraToReceta || {}).length} alias)` : 'NO EXISTE');

    const res = await db.collection('agora_consumo').doc('resumen_actual').get();
    if (!res.exists) {
        console.log('2. agora_consumo/resumen_actual: NO EXISTE');
    } else {
        const d = res.data();
        const ings = d.ingredientes || {};
        const dir = d.ventasDirectas || {};
        console.log(`2. agora_consumo/resumen_actual: OK`);
        console.log(`   lastTicketAt: ${d.lastTicketAt} | hoyFecha: ${d.hoyFecha} | origenSync: ${d.origenSync || '-'}`);
        console.log(`   cobertura 14d: ${d.cobertura.porcentaje}% (${d.cobertura.unidadesMapeadas14d}/${d.cobertura.unidadesTotales14d})`);
        console.log(`   ingredientes trackeados: ${Object.keys(ings).length} | ventasDirectas: ${Object.keys(dir).length}`);

        const top5 = Object.values(ings).sort((a, b) => b.qty14d - a.qty14d).slice(0, 8);
        console.log('   Top 8 ingredientes (14d):');
        top5.forEach(x => console.log(`     - ${x.nombre}: hoy=${x.qtyHoy}, 7d=${x.qty7d}, 14d=${x.qty14d}, 30d=${x.qty30d} (${x.cantidadSheet} ${x.unidadSheet} | ${x.proveedorSheet})`));
    }

    const u30 = await db.collection('agora_consumo').doc('ultimos_30_dias').get();
    if (u30.exists) {
        const dias = Object.keys(u30.data().dias || {}).sort();
        console.log(`3. agora_consumo/ultimos_30_dias: OK (${dias.length} dias: ${dias[0]} .. ${dias[dias.length - 1]})`);
    } else {
        console.log('3. agora_consumo/ultimos_30_dias: NO EXISTE');
    }

    const diariosSnap = await db.collection('agora_consumo_diario').get();
    console.log(`4. agora_consumo_diario: ${diariosSnap.size} documentos diarios`);
}

main().catch(err => {
    console.error('Error:', err);
    process.exit(1);
});

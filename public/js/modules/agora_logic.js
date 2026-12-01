/* =============================================================
   AGORA_LOGIC.JS - Motor de Consumo Real (Ágora + Facturas)
   Calcula reposición real, stock ideal por días hasta próxima
   compra, enfriamiento de no-trazables y avisos visuales.
   ============================================================= */

import { db } from './firebase-init.js';
import { HOLIDAY_PROVIDERS } from './holiday_alerts.js';

let _cachePromise = null;
let _resumenActual = null;
let _ultimos30Dias = null;

const ALIAS_PROD_TO_ING = {
    'vasos cafe llevar 20cl': 'vaso cafe 20cl',
    'tapas cafe 20cl': 'tapa cafe 20cl',
    'aguacates': 'aguacate',
    'patatas 25 kg': 'patatas fritas',
    'cebollas 10 kilos': 'cebolla blanca',
    'queso mix': 'queso rallado',
    'queso parmigiano': 'queso grana padano',
    'jamon serrano fileteado': 'jamon serrano lonchas',
    'pan perrito xxl': 'pan maxi hot dog',
    'arandanos congelados': 'arandanos',
    'tortillas de maiz para tacos': 'tortilla de maiz 12 cm',
    'picatostes ajo perejil': 'picatostes',
    'chuleta de aguja': 'chuletas de cerdo'
};

export function normAgoraKey(str) {
    if (!str) return '';
    return str.toString().trim().toLowerCase()
        .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, ' ').trim();
}

function parseEsNum(v) {
    if (v === null || v === undefined || v === '') return 0;
    if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
    const n = parseFloat(v.toString().replace(',', '.').trim());
    return Number.isFinite(n) ? n : 0;
}

function isKgUnit(u) {
    const nu = normAgoraKey(u);
    return nu === 'kg' || nu === 'kilo' || nu === 'kilos';
}

function isLiterUnit(u) {
    const nu = normAgoraKey(u);
    return nu === 'l' || nu === 'litro' || nu === 'litros';
}

function isUdUnit(u) {
    const nu = normAgoraKey(u);
    return nu === 'ud' || nu === 'uds' || nu === 'unidad' || nu === 'unidades';
}

export async function cargarDatosAgora(forceRefresh = false) {
    if (_cachePromise && !forceRefresh) return _cachePromise;

    _cachePromise = (async () => {
        try {
            const [resSnap, diasSnap] = await Promise.all([
                db.collection('agora_consumo').doc('resumen_actual').get(),
                db.collection('agora_consumo').doc('ultimos_30_dias').get()
            ]);
            _resumenActual = resSnap.exists ? resSnap.data() : null;
            _ultimos30Dias = diasSnap.exists ? diasSnap.data() : null;
        } catch (err) {
            console.warn('No se pudo cargar agora_consumo (se mantiene cálculo histórico):', err);
            _resumenActual = null;
            _ultimos30Dias = null;
        }
        return { resumen: _resumenActual, ultimos30Dias: _ultimos30Dias };
    })();

    return _cachePromise;
}

/**
 * Calcula los días que faltan desde hoy hasta la siguiente compra habitual
 * del proveedor según HOLIDAY_PROVIDERS (mínimo 2, defecto 7).
 */
export function calcularDiasHastaProximaCompra(proveedor, hoy = new Date()) {
    const cfg = HOLIDAY_PROVIDERS[proveedor];
    if (!cfg || !Array.isArray(cfg.diasCompra) || cfg.diasCompra.length === 0) {
        return 7;
    }
    const hoyDow = hoy.getDay();
    let minDias = 7;
    for (let offset = 1; offset <= 7; offset++) {
        const dow = (hoyDow + offset) % 7;
        if (cfg.diasCompra.includes(dow)) {
            minDias = offset;
            break;
        }
    }
    return Math.max(2, minDias);
}

function resolverClaveAgora(prod, resumen) {
    if (!resumen) return null;
    const ings = resumen.ingredientes || {};
    const directas = resumen.ventasDirectas || {};

    const customId = prod.agoraConfig && prod.agoraConfig.ingredienteId
        ? normAgoraKey(prod.agoraConfig.ingredienteId)
        : '';

    if (customId) {
        if (ings[customId]) return { tipo: 'ingrediente', key: customId, data: ings[customId] };
        if (directas[customId]) return { tipo: 'directa', key: customId, data: directas[customId] };
    }

    const np = normAgoraKey(prod.nombre);
    const alias = ALIAS_PROD_TO_ING[np] || np;

    if (ings[alias]) return { tipo: 'ingrediente', key: alias, data: ings[alias] };
    if (directas[alias]) return { tipo: 'directa', key: alias, data: directas[alias] };
    if (directas[np]) return { tipo: 'directa', key: np, data: directas[np] };

    return null;
}

function resolverFactorEnvase(prod, match) {
    if (prod.agoraConfig && parseEsNum(prod.agoraConfig.factorEnvase) > 0) {
        return parseEsNum(prod.agoraConfig.factorEnvase);
    }

    const fi = prod.facturaInfo || null;
    const esc = prod.escandalloInfo || null;

    if (match.tipo === 'directa') {
        // Ventas directas siempre vienen en unidades de venta (ej. 1 botella, 1 lata)
        if (fi && parseEsNum(fi.unidadesPorEnvase) > 1) return parseEsNum(fi.unidadesPorEnvase);
        if (esc && isUdUnit(esc.unidad) && parseEsNum(esc.cantidad) > 0) return parseEsNum(esc.cantidad);
        if (fi && isUdUnit(fi.unidadMedida) && parseEsNum(fi.cantidadPorEnvase) > 0) return parseEsNum(fi.cantidadPorEnvase);
        return 1;
    }

    // Para ingredientes de recetas: cantidadPorEnvase en factura/escandallo suele estar en kg, L o uds;
    // en agora_consumo los ingredientes de peso/volumen vienen en gramos/ml.
    const cap = (fi && parseEsNum(fi.cantidadPorEnvase) > 0)
        ? parseEsNum(fi.cantidadPorEnvase)
        : (esc ? parseEsNum(esc.cantidad) : 0);
    const unit = (fi && fi.unidadMedida) ? fi.unidadMedida : (esc ? esc.unidad : '');

    if (cap > 0) {
        if (isKgUnit(unit) || isLiterUnit(unit)) return cap * 1000;
        if (isUdUnit(unit)) {
            if (fi && parseEsNum(fi.unidadesPorEnvase) > 1 && cap <= 1) {
                return parseEsNum(fi.unidadesPorEnvase);
            }
            return cap;
        }
    }

    // Último recurso si el sheet indicaba unidadSheet
    const uSheet = match.data.unidadSheet || '';
    const qSheet = parseEsNum(match.data.cantidadSheet);
    if (qSheet > 0) {
        if (isKgUnit(uSheet) || isLiterUnit(uSheet)) return qSheet * 1000;
        if (isUdUnit(uSheet)) return qSheet;
    }
    return 0;
}

function sumarConsumoDesdeFecha(ultimos30Dias, keyIng, desdeFechaStr) {
    if (!ultimos30Dias || !ultimos30Dias.dias || !desdeFechaStr) return null;
    let total = 0;
    let diasContados = 0;
    for (const [fecha, mapa] of Object.entries(ultimos30Dias.dias)) {
        if (fecha > desdeFechaStr && mapa && mapa[keyIng] > 0) {
            total += mapa[keyIng];
            diasContados++;
        }
    }
    return { total, diasContados };
}

function diasEntreFechas(fechaIsoCorta, hoy = new Date()) {
    if (!fechaIsoCorta) return null;
    const d = new Date(fechaIsoCorta + 'T00:00:00');
    if (isNaN(d.getTime())) return null;
    const hoyMid = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate());
    return Math.max(0, Math.round((hoyMid.getTime() - d.getTime()) / (1000 * 60 * 60 * 24)));
}

/**
 * Calcula las métricas de Ágora + Facturas para todos los productos del proveedor activo.
 * @param {Array} products
 * @param {string} proveedor
 * @param {Array} orderDocs - documentos históricos de colección 'pedidos' para ese proveedor
 * @returns {Object} mapa { [prodId]: insight }
 */
export function calcularInsightsProveedor(products, proveedor, orderDocs = []) {
    const insights = {};
    const hoy = new Date();
    const diasProxCompra = calcularDiasHastaProximaCompra(proveedor, hoy);

    // Último pedido enviado de este proveedor y última fecha por producto
    let ultimaFechaProveedor = null;
    const ultimaFechaPorProd = {};

    orderDocs.forEach(doc => {
        const data = typeof doc.data === 'function' ? doc.data() : doc;
        if (!data || data.estado === 'borrado') return;
        let fDate = data.fecha_corta || '';
        if (!fDate && data.fecha) {
            const dt = data.fecha.toDate ? data.fecha.toDate() : new Date(data.fecha);
            if (!isNaN(dt.getTime())) fDate = dt.toISOString().slice(0, 10);
        }
        if (!fDate) return;
        if (!ultimaFechaProveedor || fDate > ultimaFechaProveedor) {
            ultimaFechaProveedor = fDate;
        }
        const items = data.items || {};
        for (const [pid, qty] of Object.entries(items)) {
            if (parseEsNum(qty) > 0) {
                if (!ultimaFechaPorProd[pid] || fDate > ultimaFechaPorProd[pid]) {
                    ultimaFechaPorProd[pid] = fDate;
                }
            }
        }
    });

    products.forEach(p => {
        const fi = p.facturaInfo || null;
        const match = _resumenActual ? resolverClaveAgora(p, _resumenActual) : null;
        const factor = match ? resolverFactorEnvase(p, match) : 0;

        // Fecha más reciente de compra real (entre factura y pedido en Firestore)
        const fPed = ultimaFechaPorProd[p.id] || null;
        const fFac = (fi && fi.ultimaCompraFecha) ? fi.ultimaCompraFecha : null;
        let ultimaFecha = fPed;
        if (fFac && (!ultimaFecha || fFac > ultimaFecha)) ultimaFecha = fFac;

        const diasDesdeUltima = diasEntreFechas(ultimaFecha, hoy);
        const cadenciaConfig = p.agoraConfig && parseEsNum(p.agoraConfig.cadenciaMinDias) > 0
            ? parseEsNum(p.agoraConfig.cadenciaMinDias)
            : (fi && parseEsNum(fi.cadenciaDiasMedia) > 0 ? parseEsNum(fi.cadenciaDiasMedia) : 0);

        if (match && factor > 0) {
            const qty7dEnv = match.data.qty7d / factor;
            const qty14dEnv = match.data.qty14d / factor;
            const qty30dEnv = match.data.qty30d / factor;
            const mediaDiaria = qty14dEnv > 0 ? (qty14dEnv / 14) : (qty30dEnv / 30);

            // Consumo desde el último pedido del proveedor (solo para tipo ingrediente con ultimos_30_dias)
            let desdeUltimoEnv = null;
            if (match.tipo === 'ingrediente' && ultimaFechaProveedor && _ultimos30Dias) {
                const sumObj = sumarConsumoDesdeFecha(_ultimos30Dias, match.key, ultimaFechaProveedor);
                if (sumObj) desdeUltimoEnv = sumObj.total / factor;
            }

            // Stock ideal = consumo para días hasta próxima compra + 15% colchón
            const rawIdeal = mediaDiaria * diasProxCompra * 1.15;
            let idealEnvases = rawIdeal <= 0.15 ? 0 : Math.max(1, Math.ceil(rawIdeal));

            // Sugerencia directa: reponer lo salido desde último pedido (o 7d si no hay fecha reciente)
            const baseDirecta = (desdeUltimoEnv !== null) ? desdeUltimoEnv : qty7dEnv;
            let sugeridoEnvases = baseDirecta <= 0.2 ? 0 : Math.max(1, Math.round(baseDirecta));

            // Tope de cordura frente a compras reales de facturas (6 meses = ~26 semanas)
            let desfaseEscandallo = false;
            if (fi && parseEsNum(fi.bultos6Meses) > 0) {
                const mediaSemanalFactura = parseEsNum(fi.bultos6Meses) / 26;
                const topeCordura = Math.max(3, Math.ceil(mediaSemanalFactura * 3));
                if (sugeridoEnvases > topeCordura || idealEnvases > topeCordura) {
                    desfaseEscandallo = true;
                    sugeridoEnvases = Math.max(1, Math.round(mediaSemanalFactura));
                    idealEnvases = Math.max(1, Math.ceil(mediaSemanalFactura * (diasProxCompra / 7) * 1.15));
                }
            }

            insights[p.id] = {
                tipo: 'agora',
                ingredienteNombre: match.data.nombre || p.nombre,
                factorEnvase: factor,
                qty7dEnv: parseFloat(qty7dEnv.toFixed(1)),
                qty14dEnv: parseFloat(qty14dEnv.toFixed(1)),
                desdeUltimoEnv: desdeUltimoEnv !== null ? parseFloat(desdeUltimoEnv.toFixed(1)) : null,
                ultimaFechaProveedor,
                idealEnvases,
                sugeridoEnvases,
                desfaseEscandallo,
                diasProxCompra,
                diasDesdeUltima,
                cadenciaDias: cadenciaConfig
            };
        } else if (diasDesdeUltima !== null || cadenciaConfig > 0) {
            // Producto sin trazabilidad TPV (limpieza, menaje, consumibles lentos)
            const enEnfriamiento = (cadenciaConfig >= 7 && diasDesdeUltima !== null && diasDesdeUltima < (cadenciaConfig * 0.75));
            insights[p.id] = {
                tipo: 'cadencia',
                diasDesdeUltima,
                ultimaFecha,
                cadenciaDias: cadenciaConfig,
                enEnfriamiento
            };
        }
    });

    return insights;
}

/**
 * Devuelve un aviso visual no bloqueante si la cantidad introducida supera
 * claramente el ritmo real de Ágora o cae dentro del enfriamiento de no-trazables.
 */
export function evaluarAvisoCantidad(insight, qty) {
    const q = parseEsNum(qty);
    if (!insight || q <= 0) return null;

    if (insight.tipo === 'agora') {
        const ref14 = insight.qty14dEnv || 0;
        if (ref14 === 0 && q >= 2) {
            return {
                nivel: 'warn',
                texto: `⚠️ Sin salidas registradas en Ágora (14d)`
            };
        }
        if (ref14 > 0 && q > Math.max(2, ref14 * 1.5)) {
            return {
                nivel: 'danger',
                texto: `⚠️ Consumo 14d en Ágora: ${ref14} (estás pidiendo ${q})`
            };
        }
    } else if (insight.tipo === 'cadencia') {
        if (insight.enEnfriamiento) {
            return {
                nivel: 'danger',
                texto: `🛑 Comprado hace ${insight.diasDesdeUltima}d (dura ~${Math.round(insight.cadenciaDias)}d)`
            };
        }
    }
    return null;
}

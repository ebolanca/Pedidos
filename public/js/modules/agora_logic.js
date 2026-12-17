/* =============================================================
   AGORA_LOGIC.JS - Motor de Consumo Real (Ágora + Facturas)
   Calcula reposición real, stock ideal por días hasta próxima
   compra, enfriamiento de no-trazables y avisos visuales.
   ============================================================= */

import { db } from './firebase-init.js?v=13.4.7';
import { HOLIDAY_PROVIDERS } from './holiday_alerts.js?v=13.4.7';

let _cachePromise = null;
let _resumenActual = null;
let _ultimos30Dias = null;

const ALIAS_PROD_TO_ING = {
    'vasos cafe llevar 20cl': 'vaso cafe 20cl',
    'tapas cafe 20cl': 'tapa cafe 20cl',
    'aguacates': 'aguacate',
    'patatas': 'patatas fritas',
    'patatas 25 kg': 'patatas fritas',
    'cebollas': 'cebolla blanca',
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

export function parseNumberSafe(v) {
    if (v === null || v === undefined || v === '') return 0;
    if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
    const n = parseFloat(String(v).replace(',', '.').trim());
    return Number.isFinite(n) ? n : 0;
}

function parseEsNum(v) {
    return parseNumberSafe(v);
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

function isContainerUnit(u) {
    return /\b(saco|sacos|caja|cajas|paquete|paquetes|bolsa|bolsas|bandeja|bandejas|garrafa|garrafas|pack|packs|cart[oó]n|cartones)\b/i.test(String(u || ''));
}

function isSimpleUnit(u) {
    return isKgUnit(u) || isLiterUnit(u) || isUdUnit(u);
}

function convertToBaseGml(num, unitStr) {
    if (!Number.isFinite(num) || num <= 0) return 0;
    const u = normAgoraKey(unitStr);
    if (u === 'kg' || u === 'kilo' || u === 'kilos' || u === 'l' || u === 'litro' || u === 'litros') {
        return num * 1000;
    }
    if (u === 'cl') return num * 10;
    if (u === 'g' || u === 'gr' || u === 'gramo' || u === 'gramos' || u === 'ml') {
        return num;
    }
    return 0;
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

export function resolverFactorEnvase(prod, match) {
    // Nivel 1: Override manual desde Admin (máxima prioridad)
    if (prod.agoraConfig && parseNumberSafe(prod.agoraConfig.factorEnvase) > 0) {
        return parseNumberSafe(prod.agoraConfig.factorEnvase);
    }

    const texto = `${prod.formatoEnvase || ''} ${prod.nombre || ''} ${prod.unidad || ''}`;
    const esContenedor = isContainerUnit(prod.unidad || '');

    // Nivel 2: Parser explícito de bulto en prod.nombre + prod.unidad
    const multiMatch = texto.match(/(\d+)\s*[x×]\s*(\d+(?:[.,]\d+)?)\s*(kg|kilos?|g|gr|gramos?|l|litros?|cl|ml)\b/i);
    if (multiMatch) {
        const mult = parseInt(multiMatch[1], 10);
        const mag = parseNumberSafe(multiMatch[2]);
        const unit = multiMatch[3];
        if (mult > 0) {
            if (match.tipo === 'directa') return mult;
            const baseVal = convertToBaseGml(mag, unit);
            if (baseVal > 0) return mult * baseVal;
        }
    }

    if (match.tipo === 'directa') {
        const contQtyMatch = texto.match(/(?:caja|pack|paquete|bolsa|bandeja)\s*(?:de\s*)?(\d+)\b/i)
            || texto.match(/(\d+)\s*(?:uds?|unidades?)\b/i);
        if (contQtyMatch) {
            const n = parseInt(contQtyMatch[1], 10);
            if (n > 0) return n;
        }
    } else {
        // match.tipo === 'ingrediente': buscar magnitud en g/ml/kg/L/cl
        const packMatch = String(prod.unidad || '').match(/(?:caja|pack|paquete|bolsa|bandeja)\s*(?:de\s*)?(\d+)\b/i);
        const packCount = packMatch ? parseInt(packMatch[1], 10) : 1;

        const magRe = /(\(\s*)?(\d+(?:[.,]\d+)?)\s*(kg|kilos?|g|gr|gramos?|l|litros?|cl|ml)\b(\s*\))?/gi;
        let m;
        let firstValid = 0;
        let parenTotal = 0;
        while ((m = magRe.exec(texto)) !== null) {
            const rawValGml = convertToBaseGml(parseNumberSafe(m[2]), m[3]);
            if (rawValGml <= 0) continue;
            const enParentesis = Boolean(m[1] && m[4]);

            // Peso total explícito entre paréntesis en contenedores (ej. "(6 kg)" en "Caja 69 uds (6 kg)")
            if (enParentesis && esContenedor && rawValGml >= 500) {
                if (!parenTotal) parenTotal = rawValGml;
                continue;
            }

            // Si hay multiplicador explícito en unidad (ej. "Caja 12" + "1 L" -> 12000 ml)
            const valGml = (!enParentesis && packCount > 1) ? (packCount * rawValGml) : rawValGml;

            // Regla anti-error: en contenedores sin packCount > 1, ignorar formatos individuales < 500 g/ml si no van entre paréntesis
            if (esContenedor && packCount <= 1 && valGml < 500 && !enParentesis) continue;
            if (!firstValid) firstValid = valGml;
        }
        if (parenTotal > 0) return parenTotal;
        if (firstValid > 0) return firstValid;
    }

    // Nivel 3: escandalloInfo
    const esc = prod.escandalloInfo || null;
    const escCant = esc ? parseNumberSafe(esc.cantidad) : 0;
    const escUnit = esc ? (esc.unidad || '') : '';
    if (escCant > 0) {
        if (match.tipo === 'directa') {
            if (isUdUnit(escUnit)) return escCant;
        } else {
            if (isKgUnit(escUnit) || isLiterUnit(escUnit)) return escCant * 1000;
            if (isUdUnit(escUnit)) return escCant;
        }
    }

    // Nivel 4: facturaInfo saneado
    const fi = prod.facturaInfo || null;
    if (match.tipo === 'directa') {
        if (fi && parseNumberSafe(fi.unidadesPorEnvase) > 0) {
            return parseNumberSafe(fi.unidadesPorEnvase);
        }
    } else if (fi && parseNumberSafe(fi.cantidadPorEnvase) > 0) {
        const cap = parseNumberSafe(fi.cantidadPorEnvase);
        const um = fi.unidadMedida || '';
        const mult = (isKgUnit(um) || isLiterUnit(um)) ? 1000 : (isUdUnit(um) ? 1 : 0);
        if (mult > 0) {
            const val = cap * mult;
            if (val >= 50) return val;
        }
    }

    // Nivel 5: Fallback seguro según prod.unidad
    if (isSimpleUnit(prod.unidad || '')) {
        const uSheet = match.data ? (match.data.unidadSheet || '') : '';
        const qSheet = match.data ? parseNumberSafe(match.data.cantidadSheet) : 0;
        if (qSheet > 0) {
            if (isKgUnit(uSheet) || isLiterUnit(uSheet)) return qSheet * 1000;
            if (isUdUnit(uSheet)) return qSheet;
        }
        if (isKgUnit(prod.unidad) || isLiterUnit(prod.unidad)) return 1000;
        if (isUdUnit(prod.unidad)) return 1;
    }

    // Contenedor sin factor fiable -> 0 (nunca sugerir kilos sueltos como si fueran sacos/cajas)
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

        const enEnfriamiento = (cadenciaConfig >= 7 && diasDesdeUltima !== null && diasDesdeUltima < (cadenciaConfig * 0.75));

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

            // Sugerencia directa: redondeo al bulto entero más cercano si supera 0.25 bultos
            const baseDirecta = (desdeUltimoEnv !== null) ? desdeUltimoEnv : qty7dEnv;
            let sugeridoEnvases = baseDirecta <= 0.25 ? 0 : Math.max(1, Math.round(baseDirecta));

            // Tope de cordura frente a compras reales de facturas (6 meses = ~26 semanas)
            let desfaseEscandallo = false;
            if (fi && parseNumberSafe(fi.bultos6Meses) > 0) {
                const mediaSemanalFactura = parseNumberSafe(fi.bultos6Meses) / 26;
                const topeCordura = Math.max(3, Math.ceil(mediaSemanalFactura * 3));
                if (sugeridoEnvases > topeCordura || idealEnvases > topeCordura) {
                    desfaseEscandallo = true;
                    sugeridoEnvases = Math.max(1, Math.round(mediaSemanalFactura));
                    idealEnvases = Math.max(1, Math.ceil(mediaSemanalFactura * (diasProxCompra / 7) * 1.15));
                }
            }

            insights[p.id] = {
                tipo: 'agora',
                sinFactorEnvase: false,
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
                ultimaFecha,
                cadenciaDias: cadenciaConfig,
                enEnfriamiento
            };
        } else if (match && factor <= 0) {
            // Contenedor trazable sin factor fiable: no calcular sugerencia en bultos, conservar cadencia
            insights[p.id] = {
                tipo: 'agora',
                sinFactorEnvase: true,
                ingredienteNombre: match.data.nombre || p.nombre,
                factorEnvase: 0,
                sugeridoEnvases: 0,
                idealEnvases: 0,
                diasDesdeUltima,
                ultimaFecha,
                cadenciaDias: cadenciaConfig,
                enEnfriamiento
            };
        } else if (diasDesdeUltima !== null || cadenciaConfig > 0) {
            // Producto sin trazabilidad TPV (limpieza, menaje, consumibles lentos)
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

    if (insight.tipo === 'agora' && !insight.sinFactorEnvase) {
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
    } else if (insight.tipo === 'cadencia' || insight.sinFactorEnvase) {
        if (insight.enEnfriamiento) {
            return {
                nivel: 'danger',
                texto: `🛑 Comprado hace ${insight.diasDesdeUltima}d (dura ~${Math.round(insight.cadenciaDias)}d)`
            };
        }
    }
    return null;
}

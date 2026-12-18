/* =============================================================
   MAIN.JS - Lógica Principal (Modular)
   ============================================================= */

// IMPORTACIONES DE MÓDULOS
import { firebaseConfig, ADMIN_EMAILS, MAPA_USUARIOS } from './config.js?v=13.4.9';
import { CURRENT_CLIENT_VERSION } from './modules/constants.js?v=13.4.9';
import { haptic, updateConnectionStatus, redirectToLogin, escapeHtml } from './modules/utils.js?v=13.4.9';
import { db, auth } from './modules/firebase-init.js?v=13.4.9';
import { ejecutarMantenimientoPedidos } from './modules/maintenance.js?v=13.4.9';
import { renderHolidayAlerts } from './modules/holiday_alerts.js?v=13.4.9';
import { cargarDatosAgora, calcularInsightsProveedor, evaluarAvisoCantidad } from './modules/agora_logic.js?v=13.4.9';




// --- INICIALIZACIÓN FIREBASE MOVIDA A MODULES/FIREBASE-INIT.JS ---
// let db = firebase.firestore(); // Ahora importado
// let auth = firebase.auth();   // Ahora importado



// IMPORTANTE: Cambia esto cada vez que subas cambios para forzar la actualización en los móviles
// (Ahora importado de modules/constants.js)
// const CURRENT_CLIENT_VERSION = "11.15"; // COMENTADO POR REFACTOR


let currentUser, userRole, userName, currentProv, currentLectorProv, userAllowedNames = [];
let allProducts = [], cart = {}, cartNotes = {}, favorites = new Set();
let suggestions = {};
let agoraInsights = {};
let gestionRailSug = null;
let v8_inputMode = 'direct'; // 'direct' | 'inventory'
let inventoryCounts = {}; // { [pid]: number }
let blindCounts = {}; // { [pid]: number } conteo ciego de stock en local
let idealStocks = {}; // { [pid]: number }
let idealLabels = {}; // { [pid]: string }
let v8_filter = 'todos', v8_expanded = true, v8_expandedId = null;
let v8_unsub = null, v8_dash_unsub = null;
let writeDebounceTimer = null;
let v9_currentData = {};
let v9_checkedIds = new Set();
let currentHistoryPedido = null;
let v9_sortMode = 'category';
let v8_cat_status = {};


// --- FUNCIONES UTILITARIAS ---
window.onerror = function (message, source, lineno, colno, error) {
    const loader = document.getElementById('loading-screen');
    if (loader) loader.style.display = 'none';
};

// haptic, updateConnectionStatus, redirectToLogin MOVIDOS A modules/utils.js

window.addEventListener('online', updateConnectionStatus);
window.addEventListener('offline', updateConnectionStatus);
updateConnectionStatus();

// --- TOAST NOTIFICATIONS (NO BLOQUEANTE) ---
let toastTimer = null;
function showToast(text, type = "success", duration = 3500) {
    let container = document.getElementById("toast-container");
    if (!container) {
        container = document.createElement("div");
        container.id = "toast-container";
        container.className = "toast-container";
        container.innerHTML = `
            <div id="toast-element" class="toast">
                <span id="toast-icon" class="material-icons-round toast-icon"></span>
                <span id="toast-text"></span>
            </div>
        `;
        document.body.appendChild(container);
    }
    const element = document.getElementById("toast-element") || container.querySelector(".toast");
    const icon = document.getElementById("toast-icon") || container.querySelector(".toast-icon");
    const textEl = document.getElementById("toast-text") || container.querySelector("#toast-text");

    if (textEl) textEl.innerHTML = text.replace(/\n/g, '<br>');
    if (element) element.className = `toast ${type}`;
    
    let iconName = "check_circle";
    if (type === "error") iconName = "error";
    else if (type === "warning") iconName = "warning";
    else if (type === "info") iconName = "info";
    if (icon) icon.innerText = iconName;

    container.classList.add("active");

    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
        container.classList.remove("active");
    }, duration);
}
window.showToast = showToast;




// --- LÓGICA DE INICIO ---

/* main.js - Función iniciarApp */
function iniciarApp() {
    auth.onAuthStateChanged(async user => {
        const loader = document.getElementById('loading-screen');
        if (loader) loader.style.display = "none";

        if (user) {
            if (user.isAnonymous) {
                user.delete().catch(() => auth.signOut());
                return;
            }

            const userEmail = user.email || '';
            if (!userEmail) { redirectToLogin(); return; }

            currentUser = userEmail.trim().toLowerCase().replace(/\s/g, '');

            try {
                const personalDoc = await db.collection("personal").doc(currentUser).get();
                if (personalDoc.exists) {
                    const data = personalDoc.data();
                    userRole = data.rol || "worker";
                    userName = data.nombre || `Usuario (${currentUser})`;
                } else {
                    // Fallback para transición: si no está en Firebase, usar config.js
                    if (ADMIN_EMAILS.includes(currentUser)) userRole = "admin";
                    else userRole = "worker";
                    userName = MAPA_USUARIOS[currentUser] || `Usuario (${currentUser})`;
                }
            } catch (e) {
                console.error("Error al cargar datos del usuario desde Firestore:", e);
                // Fallback de emergencia
                if (ADMIN_EMAILS.includes(currentUser)) userRole = "admin";
                else userRole = "worker";
                userName = MAPA_USUARIOS[currentUser] || `Usuario (${currentUser})`;
            }

            userAllowedNames = [userName];

            // Buscar si el usuario actual está cubriendo a alguien de vacaciones
            try {
                const snapSustitutos = await db.collection("personal").where("sustituto", "==", userName).get();
                if (!snapSustitutos.empty) {
                    snapSustitutos.forEach(doc => {
                        const data = doc.data();
                        if (data.nombre && !userAllowedNames.includes(data.nombre)) {
                            userAllowedNames.push(data.nombre);
                        }
                    });
                    const cubriendoA = userAllowedNames.filter(n => n !== userName).join(", ");
                    if (cubriendoA) {
                        console.log(`ℹ️ Usuario ${userName} está cubriendo las vacaciones de: ${cubriendoA}`);
                        let avisoEl = document.getElementById("v8-vacacionesAviso");
                        if (!avisoEl) {
                            const header = document.querySelector(".header, .v8-header, header, .app-header");
                            if (header) {
                                avisoEl = document.createElement("div");
                                avisoEl.id = "v8-vacacionesAviso";
                                avisoEl.style.cssText = "background: #fff7ed; color: #c2410c; padding: 8px 12px; font-size: 13px; font-weight: 600; text-align: center; border-bottom: 1px solid #ffedd5; display: flex; align-items: center; justify-content: center; gap: 6px;";
                                header.after(avisoEl);
                            }
                        }
                        if (avisoEl) {
                            avisoEl.innerHTML = `<span class="material-icons-round" style="font-size: 18px;">beach_access</span> Cubriendo vacaciones de: <strong>${cubriendoA}</strong> (Acceso a sus productos y proveedores habilitado)`;
                        }
                    }
                }
            } catch (errSust) {
                console.warn("Error al verificar sustituciones por vacaciones:", errSust);
            }

            let displayName = userName;

            if (document.getElementById("v8-userDisplay")) {
                document.getElementById("v8-userDisplay").innerText = displayName;
            }
            const avatarEl = document.getElementById("v8-userAvatar");
            if (avatarEl) avatarEl.innerText = (displayName || "?").trim().charAt(0).toUpperCase();

            const accName = document.getElementById("accountSheetName");
            if (accName) accName.innerText = displayName;
            const accRole = document.getElementById("accountSheetRole");
            if (accRole) accRole.innerText = userRole === 'admin' ? "Administrador" : "Personal";

            const verStr = `v${CURRENT_CLIENT_VERSION}`;
            const verAcc = document.getElementById("dl-version-account");
            const verMenu = document.getElementById("dl-version-menu");
            if (verAcc) verAcc.innerText = verStr;
            if (verMenu) verMenu.innerText = verStr;

            // --- ACTIVAMOS VIGILANTE ---
            initVersionWatcher();

            initV8_GestionMode();

            // --- MANTENIMIENTO: Desactivado para conservar todo el histórico de pedidos ---
            // if (userRole === 'admin') {
            //     setTimeout(() => ejecutarMantenimientoPedidos(30), 5000);
            // }

        } else {
            redirectToLogin();
        }
    });
}

// Iniciamos de forma segura
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', iniciarApp);
} else {
    iniciarApp();
}

function cerrarSesion() {
    haptic();
    auth.signOut().then(() => window.location.reload());
}

// --- FUNCIONES NUEVAS PARA CAMBIO DE MODO ---

function v8_entrarModoLector() {
    haptic();
    document.getElementById('app-mode-gestion').classList.add('hidden');
    // Reiniciamos el lector visual
    initV9_VisualMode();
    
    // Refrescamos la vista de Gestión actual por si hubo cambios de otro encargado
    const provSelect = document.getElementById("v8-proveedor");
    if (provSelect && provSelect.value) {
        // Llamamos a cambiarProveedor para recargar los borradores y productos
        v8_cambiarProveedor();
    }
}

function v9_salirModoLector() {
    haptic();
    document.getElementById('app-mode-visual').classList.add('hidden');
    // Aseguramos que la vista interna del lector (productos) también se cierre
    document.getElementById('v9-view-prods').classList.add('hidden');
    document.getElementById('v9-view-provs').classList.remove('hidden');

    // Volvemos a mostrar gestión
    document.getElementById('app-mode-gestion').classList.remove('hidden');
}

// --- MODO GESTIÓN (TRABAJADORES/ADMIN) ---

function initV8_GestionMode() {
    document.getElementById('app-mode-gestion').classList.remove('hidden');

    // Alertas de festivos a 7 días vista
    renderHolidayAlerts('holiday-alerts-gestion');

    // Texto del rol
    document.getElementById('v8-roleDisplay').innerText = userRole === 'admin' ? "Administrador" : "Personal";

    // Mostrar accesos Admin en menú de cuenta y menú contextual
    const adminBtns = document.getElementById("v8-admin-buttons");
    const menuLectorBtn = document.getElementById("v8-menu-lector-btn");
    if (userRole === 'admin') {
        if (adminBtns) adminBtns.classList.remove("hidden");
        if (menuLectorBtn) menuLectorBtn.classList.remove("hidden");
    } else {
        if (adminBtns) adminBtns.classList.add("hidden");
        if (menuLectorBtn) menuLectorBtn.classList.add("hidden");
    }

    cargarFavoritos();
    v8_cargarProveedores();
    v8_cargarDashboardHistorial();
}

function cargarFavoritos() {
    const key = `favs_${currentUser}`;
    const saved = localStorage.getItem(key);
    if (saved) favorites = new Set(JSON.parse(saved));
}
function toggleFav(id) {
    haptic();
    if (favorites.has(id)) favorites.delete(id); else favorites.add(id);
    localStorage.setItem(`favs_${currentUser}`, JSON.stringify([...favorites]));
    v8_renderTabla();
}

async function v8_cargarProveedores() {
    const sel = document.getElementById("v8-proveedor");
    if (!sel) return;
    sel.innerHTML = '<option value="">Cargando...</option>';
    try {
        const snap = await db.collection("proveedores").get();
        const normalize = (s) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
        const allowedNames = (userAllowedNames && userAllowedNames.length > 0) ? userAllowedNames : [userName];
        let list = [];

        for (const doc of snap.docs) {
            const d = doc.data();
            const resp = d.responsables || [];
            const isAllowed = Array.isArray(resp) && resp.some(r => allowedNames.some(name => normalize(r).includes(normalize(name))));

            if (userRole === 'admin') {
                list.push(doc.id);
            } else if (isAllowed || resp.includes("Todos")) {
                // Si es un trabajador, verificamos si tiene algún producto del que se encargue
                const snapProds = await doc.ref.collection("productos").get();
                let hasOwnProduct = false;
                
                snapProds.forEach(pDoc => {
                    const pData = pDoc.data();
                    const pResp = pData.responsable ? pData.responsable.trim() : "Todos";
                    if (pResp === "Todos" || allowedNames.some(name => normalize(pResp).includes(normalize(name)))) {
                        hasOwnProduct = true;
                    }
                });
                
                if (hasOwnProduct) {
                    list.push(doc.id);
                }
            }
        }

        sel.innerHTML = '<option value="">-- Selecciona Proveedor --</option>';
        list.sort().forEach(p => sel.innerHTML += `<option value="${p}">${p}</option>`);
    } catch (err) {
        console.error("Error cargando proveedores:", err);
        sel.innerHTML = '<option value="">Error cargando</option>';
    }
}

function v8_cargarDashboardHistorial() {
    const dashList = document.getElementById("v8-dash-list");
    if (!dashList) return;
    
    dashList.innerHTML = "<div style='text-align:center;padding:10px'>Cargando...</div>";

    if (v8_dash_unsub) { v8_dash_unsub(); v8_dash_unsub = null; }

    let q = db.collection("pedidos");
    if (userRole === 'worker') {
        q = q.where("email", "==", currentUser);
    }

    // 2. ACTIVAR ESCUCHA
    // NOTA: Si esta consulta falla (ej. por datos corruptos o falta de campo fecha),
    // usaremos un fallback automático.
    v8_dash_unsub = q.orderBy("fecha", "desc").limit(12).onSnapshot(snap => {
        v8_renderDashResults(snap, dashList);
    }, err => {
        console.warn("⚠️ Fallo en consulta ordenada, intentando fallback...", err);
        // Fallback: Carga sin ordenación (Firestore devolverá por ID si no hay índice)
        v8_dash_unsub = q.limit(12).onSnapshot(snap => {
            v8_renderDashResults(snap, dashList, true);
        }, err2 => {
            dashList.innerHTML = "<div style='text-align:center;padding:15px;color:red'>Error crítico de conexión.</div>";
        });
    });
}

function v8_renderDashResults(snap, dashList, isFallback = false) {
    // Indicador siempre visible
    const isFromCache = snap.metadata.fromCache;
    const cacheLabel = isFromCache ? ' <span style="font-size:9px; color:orange">(offline)</span>' : ' <span style="font-size:9px; color:green">(live)</span>';
    const fallbackLabel = isFallback ? ' <span style="font-size:9px; color:red">(fallback)</span>' : '';
    
    const titleEl = document.querySelector(".v50-dash-title");
    if (titleEl) titleEl.innerHTML = `Últimos Pedidos ${cacheLabel}${fallbackLabel}`;

    if (snap.empty) {
        dashList.innerHTML = "<div style='text-align:center;padding:15px;color:#999'>No hay actividad reciente.</div>";
        return;
    }

    let html = "";
    snap.forEach(doc => {
        const d = doc.data();
        // Fallback para fecha si no existe el campo o no es Timestamp
        let dateObj = new Date();
        if (d.fecha && d.fecha.toDate) dateObj = d.fecha.toDate();
        else if (d.fecha_corta) dateObj = new Date(d.fecha_corta);

        const fechaStr = dateObj.toLocaleDateString("es-ES", { day: '2-digit', month: '2-digit' });
        const horaStr = dateObj.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        const esBorrado = d.estado === "borrado";
        
        const claseCard = esBorrado ? "v50-hist-card deleted" : "v50-hist-card";
        const claseStatus = esBorrado ? "v50-hist-status deleted" : "v50-hist-status";
        const textoStatus = esBorrado ? "CANCELADO" : "Enviado ✅";

        let userLine = "";
        if (userRole === 'admin' && !esBorrado) {
            userLine = `<div class="v50-hist-user">👤 ${d.usuario || (d.email || 'Admin')}</div>`;
        }

        html += `
        <div class="${claseCard}">
            <div class="v50-hist-left" onclick="v8_verDetalleDesdeDashboard('${d.id_unico}')">
                <div class="v50-hist-date">📅 ${fechaStr} ${horaStr}</div>
                ${userLine}
                <div class="v50-hist-prov">${d.proveedor}</div>
            </div>
            <div class="${claseStatus}">${textoStatus}</div>
            <div class="hist-delete-btn" onclick="event.stopPropagation(); v8_eliminarPedidoHistorial('${d.id_unico}', true)">
                <span class="material-icons-round">delete</span>
            </div>
        </div>`;
    });
    dashList.innerHTML = html;
}

function v8_cambiarProveedor() {
    if (v8_unsub) { v8_unsub(); v8_unsub = null; }
    currentProv = document.getElementById("v8-proveedor").value;
    const dashPanel = document.getElementById("v8-dashboard-panel");
    const prodArea = document.getElementById("v8-product-area");
    const bottomBar = document.getElementById("v8-bottom-bar");

    const searchInput = document.getElementById("v8-search-input");
    if (searchInput) searchInput.value = "";
    const clearBtn = document.getElementById("v8-clear-search");
    if (clearBtn) clearBtn.classList.add("hidden");
    v8_expandedId = null;
    v8_filter = 'todos';
    v8_actualizarChipsFiltroUI();

    if (!currentProv) {
        dashPanel.classList.remove("hidden");
        prodArea.classList.add("hidden");
        bottomBar.classList.add("hidden");
        v8_cargarDashboardHistorial();
        return;
    }

    dashPanel.classList.add("hidden");
    prodArea.classList.remove("hidden");
    bottomBar.classList.remove("hidden");
    const menuTitle = document.getElementById("menuSheetTitle");
    if (menuTitle) menuTitle.innerText = `Opciones · ${currentProv}`;
    document.getElementById("v8-tabla-wrapper").innerHTML = v8_renderSkeleton();
    
    cart = {}; cartNotes = {}; suggestions = {}; agoraInsights = {}; inventoryCounts = {}; blindCounts = {}; idealStocks = {}; idealLabels = {}; v8_inputMode = 'direct';
    v8_actualizarModoEntradaUI();

    db.collection("proveedores").doc(currentProv).collection("productos").get()
        .then(async snapProds => {
            let temp = [];
            snapProds.forEach(doc => {
                const d = doc.data();
                const r = d.responsable || "Todos";
                temp.push({ id: doc.id, ...d, responsable: r });
            });

            allProducts = temp;
            v8_activarSyncRealTime();
            v8_calcularSugerenciasBackground();
        })
        .catch(err => {
            document.getElementById("v8-tabla-wrapper").innerHTML = '<div style="padding:20px;text-align:center;color:red">Error cargando productos.</div>';
        });
}

function v8_activarSyncRealTime() {
    const docRef = db.collection("borradores").doc(currentProv);
    v8_unsub = docRef.onSnapshot(doc => {
        if (doc.exists) {
            const data = doc.data();
            cart = data.items || {};
            cartNotes = data.notas || {};
        } else {
            cart = {}; cartNotes = {};
        }
        if (!writeDebounceTimer) {
            v8_renderTabla();
        }
    });
}

function v8_utf8ToHex(str) {
    try {
        const bytes = new TextEncoder().encode(str);
        let hex = '';
        for (let i = 0; i < bytes.length; i++) {
            hex += bytes[i].toString(16).padStart(2, '0');
        }
        return hex;
    } catch (e) {
        return encodeURIComponent(str).replace(/%/g, '');
    }
}

function v8_hexToUtf8(hex) {
    try {
        if (!hex || hex.length % 2 !== 0) return null;
        const bytes = new Uint8Array(hex.length / 2);
        for (let i = 0; i < hex.length; i += 2) {
            bytes[i / 2] = parseInt(hex.substring(i, i + 2), 16);
        }
        return new TextDecoder().decode(bytes);
    } catch (e) {
        return null;
    }
}

function v8_formatProductName(str) {
    if (!str || typeof str !== 'string') return "";
    let s = str.trim();
    if (!s) return "";
    // Si viene todo en mayúsculas (y tiene más de 2 caracteres), pasarlo a minúsculas para unificar con el estilo del catálogo
    if (s === s.toUpperCase() && s.length > 2) {
        s = s.toLowerCase();
    }
    // Asegurar primera letra en mayúscula
    return s.charAt(0).toUpperCase() + s.slice(1);
}

function v8_getNombreManual(id) {
    if (!id || typeof id !== 'string') return "Manual";
    if (!id.startsWith("manual_")) return id;

    const parts = id.split('_');
    // Nuevo formato seguro: manual_{timestamp}_hex_{hexString}
    if (parts.length >= 4 && parts[2] === 'hex') {
        const decoded = v8_hexToUtf8(parts[3]);
        if (decoded) return v8_formatProductName(decoded);
    }

    // Compatibilidad con manuales antiguos (ej: manual_1712345678_TORTILLAS_DE_TRIGO)
    if (parts.length >= 3) {
        const legacyName = parts.slice(2).join(' ').replace(/_/g, ' ');
        return v8_formatProductName(legacyName);
    }

    return "Producto Manual";
}

function v8_anadirManual() {
    haptic();
    if (!currentProv) return alert("Selecciona primero un proveedor.");
    const nombreRaw = prompt("📝 Nombre del producto nuevo:");
    if (!nombreRaw) return;
    const nombre = v8_formatProductName(nombreRaw);
    if (!nombre) return;
    const cantStr = prompt("📦 Cantidad:");
    if (!cantStr) return;
    const cant = parseFloat(cantStr);
    if (isNaN(cant) || cant <= 0) return alert("Cantidad inválida");

    const hexName = v8_utf8ToHex(nombre);
    const idManual = `manual_${Date.now()}_hex_${hexName}`;
    cart[idManual] = cant;

    v8_setQty(idManual, cant);
}

function v8_aplicarAvisoFila(pid, qty, rowOpt = null) {
    const warnEl = document.getElementById(`warn_${pid}`);
    const row = rowOpt || (warnEl ? warnEl.closest('.v8-row') : null);
    const ins = agoraInsights ? agoraInsights[pid] : null;
    const aviso = evaluarAvisoCantidad(ins, qty);
    if (warnEl) {
        if (aviso) {
            warnEl.className = `v8-agora-warn ${aviso.nivel}`;
            warnEl.innerText = aviso.texto;
        } else {
            warnEl.className = '';
            warnEl.innerText = '';
        }
    }
    if (row) {
        if (aviso) row.classList.add('v8-row-warn');
        else row.classList.remove('v8-row-warn');
    }
}

function v8_formatearUnidadDisplay(unidad, formatoEnvase) {
    const unitBase = (unidad || '').toString().trim();
    const fmtEnv = (formatoEnvase || '').toString().trim();
    if (!fmtEnv) return unitBase;
    const normU = unitBase.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const normF = fmtEnv.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const coreNum = normF.match(/^\d+(?:[.,]\d+)?/);
    const alreadyInUnit = normU.includes(normF) || (coreNum && new RegExp(`\\b${coreNum[0]}\\b`).test(normU));
    if (alreadyInUnit) return unitBase;
    return unitBase ? `${unitBase} · ${fmtEnv}` : fmtEnv;
}

function v8_getPrecioBulto(prod) {
    if (!prod || prod.precio === undefined || prod.precio === null || prod.precio === "") return 0;
    const precioBase = typeof prod.precio === 'number'
        ? prod.precio
        : (parseFloat(prod.precio.toString().replace(',', '.')) || 0);
    if (!Number.isFinite(precioBase) || precioBase <= 0) return 0;
    if (prod.precioPorUnidadBase !== true) return precioBase;

    const fmt = (prod.formatoEnvase || '').toString().trim();
    const fi = prod.facturaInfo || null;
    const esc = prod.escandalloInfo || null;
    const ag = prod.agoraConfig || null;

    let cantidadBulto = 0;

    // 1. Multipack explícito en formatoEnvase (ej. "6×1,5 L", "6x2 L", "6×1 kg") → 6 uds
    const mMulti = fmt.match(/(\d+)\s*[x×]\s*(\d+(?:[.,]\d+)?)/i);
    if (mMulti) {
        cantidadBulto = parseFloat(mMulti[1]) || 0;
    }

    // 2. Unidades explícitas en formatoEnvase (ej. "24 uds", "12 uds")
    if (!cantidadBulto) {
        const mUds = fmt.match(/(\d+(?:[.,]\d+)?)\s*(?:uds?|unidades?)\b/i);
        if (mUds) {
            cantidadBulto = parseFloat(mUds[1].replace(',', '.')) || 0;
        }
    }

    // 3. facturaInfo.unidadesPorEnvase si > 1 y no hay formato de peso/vol en kg/L
    if (!cantidadBulto && fi && parseFloat(fi.unidadesPorEnvase) > 1 && !/\b(kg|kilos?|l|litros?)\b/i.test(fmt)) {
        cantidadBulto = parseFloat(fi.unidadesPorEnvase) || 0;
    }

    // 4. facturaInfo.cantidadPorEnvase (más preciso para kg/L variables como 13.333 kg o 9.493 kg)
    if (!cantidadBulto && fi && parseFloat(fi.cantidadPorEnvase) > 0) {
        cantidadBulto = parseFloat(fi.cantidadPorEnvase) || 0;
    }

    // 5. Magnitud en formatoEnvase (kg/L/g/ml/cl)
    if (!cantidadBulto && fmt) {
        const mMag = fmt.match(/(\d+(?:[.,]\d+)?)\s*(kg|kilos?|gr?|gramos?|l|litros?|cl|ml)\b/i);
        if (mMag) {
            const val = parseFloat(mMag[1].replace(',', '.')) || 0;
            const u = mMag[2].toLowerCase();
            if (u.startsWith('k') || u === 'l' || u.startsWith('litro')) cantidadBulto = val;
            else if (u.startsWith('g') || u === 'ml') cantidadBulto = val / 1000;
            else if (u === 'cl') cantidadBulto = val / 100;
        }
    }

    // 6. agoraConfig.factorEnvase (normalizado a kg/L si >= 100 y unidad de peso/vol)
    if (!cantidadBulto && ag && parseFloat(ag.factorEnvase) > 0) {
        const f = parseFloat(ag.factorEnvase);
        cantidadBulto = f >= 100 ? (f / 1000) : f;
    }

    // 7. escandalloInfo.cantidad
    if (!cantidadBulto && esc && esc.cantidad) {
        cantidadBulto = parseFloat(String(esc.cantidad).replace(',', '.')) || 0;
    }

    return cantidadBulto > 0 ? (precioBase * cantidadBulto) : precioBase;
}

function v8_actualizarDockSummary() {
    let totalCoste = 0;
    let itemsOcultos = 0;
    const activeEntries = Object.entries(cart).filter(([, q]) => parseFloat(q) > 0);
    const totalCount = activeEntries.length;

    for (const [id, qty] of activeEntries) {
        const p = allProducts.find(x => x.id === id);
        if (p) {
            const r = p.responsable ? p.responsable.trim() : "Todos";
            const allowedNames = (userAllowedNames && userAllowedNames.length > 0) ? userAllowedNames : [userName];
            const isVisible = (userRole === 'admin' || r === "Todos" || allowedNames.some(name => r.includes(name)));
            if (!isVisible) itemsOcultos++;

            const precioBulto = v8_getPrecioBulto(p);
            if (precioBulto > 0) {
                const ivaPct = parseFloat(p.iva) || 0;
                const precioConIva = precioBulto * (1 + (ivaPct / 100));
                const qtyVal = parseFloat(qty) || 0;
                if (qtyVal > 0) totalCoste += precioConIva * qtyVal;
            }
        }
    }

    const countEl = document.getElementById("v8-totalCount");
    const costEl = document.getElementById("v8-totalCost");
    const sendBtn = document.getElementById("v8-send-btn");

    if (countEl) {
        countEl.innerText = totalCount === 1 ? "1 artículo" : `${totalCount} artículos`;
    }
    if (sendBtn) {
        sendBtn.disabled = totalCount === 0;
    }
    if (costEl) {
        if (totalCount === 0) {
            costEl.innerText = "Toca + para añadir";
            costEl.classList.remove("cost");
        } else if (userRole === 'admin') {
            const hiddenTxt = itemsOcultos > 0 ? ` (+${itemsOcultos} otros)` : "";
            costEl.innerText = `Est. ${totalCoste.toFixed(2)} € (IVA incl.)${hiddenTxt}`;
            costEl.classList.add("cost");
        } else {
            const hiddenTxt = itemsOcultos > 0 ? ` · +${itemsOcultos} de otros` : "";
            costEl.innerText = `Borrador guardado${hiddenTxt}`;
            costEl.classList.remove("cost");
        }
    }
}

function v8_actualizarValoresEnTabla() {
    allProducts.forEach(p => {
        const qty = cart[p.id] || "";
        const inp = document.getElementById(`inp_${p.id}`);
        v8_aplicarAvisoFila(p.id, qty);
        if (inp && document.activeElement !== inp) { inp.value = qty; }
        if (inp) {
            const row = inp.closest('.v8-row');
            if (row) {
                if (qty) row.classList.add('v8-row-qty');
                else row.classList.remove('v8-row-qty');
            }
        }
    });
    v8_actualizarDockSummary();
}

function v8_escribirEnBorrador(revisadoPorUsuario = true) {
    if (writeDebounceTimer) clearTimeout(writeDebounceTimer);
    const provTarget = currentProv;
    const revisadoFlag = Boolean(revisadoPorUsuario);
    writeDebounceTimer = setTimeout(() => {
        const docRef = db.collection("borradores").doc(provTarget);
        const payload = {
            items: cart,
            notas: cartNotes,
            lastUpdate: new Date(),
            user: userName,
            revisadoPorUsuario: revisadoFlag
        };
        docRef.get().then(snap => {
            if (snap.exists) {
                docRef.update(payload).then(() => { writeDebounceTimer = null; });
            } else {
                docRef.set(payload).then(() => { writeDebounceTimer = null; });
            }
        }).catch(e => console.error("Error guardando:", e));
    }, 500);
}

function v8_setQty(id, val) {
    const oldQty = cart[id] || 0;
    let newQty = 0;
    if (val === "" || val === null || val === undefined) {
        delete cart[id];
        newQty = 0;
    } else {
        const numVal = parseFloat(val);
        if (isNaN(numVal) || numVal <= 0) { delete cart[id]; newQty = 0; }
        else { cart[id] = numVal; newQty = numVal; }
    }

    v8_autoGestionPeso(id, newQty, oldQty);
    v8_actualizarValoresEnTabla();
    v8_escribirEnBorrador();
    v8_renderTabla();
}

function v8_stepQty(id, delta, ev) {
    if (ev) ev.stopPropagation();
    haptic('light');
    const curr = parseFloat(cart[id]) || 0;
    const next = Math.max(0, parseFloat((curr + delta).toFixed(2)));
    v8_setQty(id, next > 0 ? next : "");
}

function v8_actualizarModoEntradaUI() {
    const modeLabel = document.getElementById('v8-menu-mode-label');
    const modePill = document.getElementById('v8-inv-mode-pill');
    if (modeLabel) {
        modeLabel.innerText = v8_inputMode === 'inventory'
            ? "Cambiar a Pedir Directo"
            : "Cambiar a Contar Stock (Tengo)";
    }
    if (modePill) {
        if (v8_inputMode === 'inventory') modePill.classList.remove('hidden');
        else modePill.classList.add('hidden');
    }
}

function v8_toggleModoEntrada() {
    v8_cambiarModoEntrada(v8_inputMode === 'direct' ? 'inventory' : 'direct');
}

function v8_cambiarModoEntrada(mode) {
    haptic('light');
    v8_inputMode = mode;
    v8_actualizarModoEntradaUI();
    showToast(mode === 'direct' ? "Modo: Pedir Directo" : "Modo: Contar Stock (Tengo)", "info");
    v8_renderTabla();
}

function v8_getStockObjetivo(id) {
    const grLinea = (gestionRailSug && gestionRailSug.mapById) ? gestionRailSug.mapById[id] : null;
    if (grLinea) {
        const obj = (parseFloat(grLinea.existencias) || 0) + (parseFloat(grLinea.cantidad) || 0);
        if (obj > 0) return obj;
    }
    const ins = agoraInsights ? agoraInsights[id] : null;
    if (ins && ins.tipo === 'agora' && !ins.sinFactorEnvase) {
        const refAgora = Math.max(parseFloat(ins.idealEnvases) || 0, Math.ceil(parseFloat(ins.qty7dEnv) || 0));
        if (refAgora > 0) return refAgora;
    }
    if (idealStocks[id] !== undefined && parseFloat(idealStocks[id]) > 0) {
        return parseFloat(idealStocks[id]);
    }
    if (suggestions[id] !== undefined && parseFloat(suggestions[id]) > 0) {
        return parseFloat(suggestions[id]);
    }
    return 1;
}

function v8_setBlindStock(id, val) {
    const oldQty = cart[id] || 0;
    if (val === "" || val === null || val === undefined) {
        delete blindCounts[id];
        delete cart[id];
    } else {
        const numVal = parseFloat(String(val).replace(',', '.'));
        if (isNaN(numVal) || numVal < 0) {
            delete blindCounts[id];
            delete cart[id];
        } else {
            blindCounts[id] = numVal;
            const objetivo = v8_getStockObjetivo(id);
            const pedir = Math.max(0, Math.ceil(objetivo - numVal));
            if (pedir > 0) cart[id] = pedir;
            else delete cart[id];
        }
    }
    v8_autoGestionPeso(id, cart[id] || 0, oldQty);
    v8_escribirEnBorrador();
    v8_renderTabla();
}

function v8_stepBlindStock(id, delta, ev) {
    if (ev) ev.stopPropagation();
    haptic('light');
    const curr = blindCounts[id] !== undefined ? parseFloat(blindCounts[id]) : 0;
    const next = Math.max(0, parseFloat((curr + delta).toFixed(2)));
    v8_setBlindStock(id, next);
}

function v8_setInventory(id, val) {
    const oldQty = cart[id] || 0;
    if (val === "" || val === null || val === undefined) {
        delete inventoryCounts[id];
        delete cart[id];
    } else {
        const numVal = parseFloat(val);
        if (isNaN(numVal) || numVal < 0) {
            delete inventoryCounts[id];
            delete cart[id];
        } else {
            inventoryCounts[id] = numVal;
            const ideal = (idealStocks[id] !== undefined) ? idealStocks[id] : (suggestions[id] || 0);
            const necesidad = Math.max(0, ideal - numVal);
            if (necesidad > 0) {
                cart[id] = parseFloat(necesidad.toFixed(2));
            } else {
                delete cart[id];
            }
        }
    }

    const needBadge = document.getElementById(`need_badge_${id}`);
    const needVal = cart[id] || 0;
    if (needBadge) {
        needBadge.innerText = needVal;
        if (needVal > 0) needBadge.classList.add('active');
        else needBadge.classList.remove('active');
    }

    v8_autoGestionPeso(id, cart[id] || 0, oldQty);
    v8_actualizarValoresEnTabla();
    v8_escribirEnBorrador();
}

function v8_autoGestionPeso(id, newQty, oldQty) {
    if (!currentProv) return;
    if (newQty <= 0) {
        v8_actualizarPesoProducto(id, "");
    } else {
        const p = allProducts.find(x => x.id === id);
        if (p) {
            const currentWeight = (p.peso && parseFloat(p.peso) > 0) ? parseFloat(p.peso) : null;
            if (currentWeight === null || currentWeight === oldQty) {
                v8_actualizarPesoProducto(id, newQty);
            }
        }
    }
}

function v8_borrarBorrador() {
    haptic('heavy');
    if (confirm("¿Estás seguro de borrar TODO el pedido de " + currentProv + "?\n\nSe registrará en el historial como CANCELADO.")) {

        const d = new Date().toISOString().split('T')[0];
        const idBorrado = `DEL_${Date.now()}_${currentProv.replace(/[^a-zA-Z0-9]/g, '')}`;

        db.collection("pedidos").doc(idBorrado).set({
            id_unico: idBorrado,
            usuario: userName,
            email: currentUser,
            proveedor: currentProv,
            fecha: new Date(),
            fecha_corta: d,
            estado: "borrado",
            items: {}
        }).then(() => {
            cart = {}; cartNotes = {};
            db.collection("borradores").doc(currentProv).delete();
            v8_renderTabla();
            alert("🗑️ Lista borrada y evento registrado en historial.");
        });
    }
}

function v8_guardarNotaInline(id, val) {
    const clean = (val || "").trim();
    if (clean) cartNotes[id] = clean;
    else delete cartNotes[id];
    v8_escribirEnBorrador();
    v8_renderTabla();
    showToast(clean ? "Nota guardada" : "Nota eliminada", "info", 1800);
}

function v8_toggleExpand(id) {
    haptic('light');
    v8_expandedId = (v8_expandedId === id) ? null : id;
    v8_renderTabla();
}

function v8_abrirSheet(id) {
    haptic('light');
    const el = document.getElementById(id);
    if (el) el.classList.add('open');
}

function v8_cerrarSheet(id) {
    const el = document.getElementById(id);
    if (el) el.classList.remove('open');
}

function v8_getConteosCiegosPendientes() {
    if (userRole === 'admin' || !Array.isArray(allProducts)) return [];
    const normalize = (s) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    const allowedNames = (userAllowedNames && userAllowedNames.length > 0) ? userAllowedNames : [userName];
    return allProducts.filter(p => {
        if (p.conteoCiego !== true || p.esManual) return false;
        const r = p.responsable ? p.responsable.trim() : "Todos";
        if (r !== "Todos") {
            const rNorm = normalize(r);
            if (!allowedNames.some(name => rNorm.includes(normalize(name)))) return false;
        }
        const val = blindCounts[p.id];
        return val === undefined || val === null || val === "" || isNaN(parseFloat(val));
    });
}

function v8_esProductoVisibleParaUsuario(pid) {
    if (!pid) return false;
    if (pid.startsWith('manual_')) return true;
    if (userRole === 'admin') return true;
    const p = allProducts.find(x => x.id === pid);
    if (!p) return false;
    const r = p.responsable ? p.responsable.trim() : "Todos";
    if (r === "Todos") return true;
    const normalize = (s) => String(s).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    const allowedNames = (userAllowedNames && userAllowedNames.length > 0) ? userAllowedNames : [userName];
    const rNorm = normalize(r);
    return allowedNames.some(name => rNorm.includes(normalize(name)));
}

let v8_openingSendSheet = false;

async function v8_abrirHojaEnvio() {
    if (v8_openingSendSheet) return;
    v8_openingSendSheet = true;
    try {
        haptic();
        const activeEntries = Object.entries(cart).filter(([pid, q]) => parseFloat(q) > 0 && v8_esProductoVisibleParaUsuario(pid));
        if (activeEntries.length === 0) {
            showToast("⚠️ El pedido está vacío", "warning");
            return;
        }
        const pendientes = v8_getConteosCiegosPendientes();
        if (pendientes.length > 0) {
            const lista = pendientes.map(p => `• ${p.nombre || p.id}`).join('\n');
            const msg = `⚠️ Faltan ${pendientes.length} producto(s) de conteo ciego por contar:\n\n${lista}\n\nSi no queda ninguno, introduce 0.\n\n¿Continuar sin contarlos?`;
            if (!confirm(msg)) return;
        }

        const hoy = new Date().toISOString().split('T')[0];
        const duplicados = new Map();
        try {
            const snapHoy = await db.collection("pedidos").where("fecha_corta", "==", hoy).get();
            snapHoy.forEach(doc => {
                const data = doc.data();
                if (!data || data.proveedor !== currentProv) return;

                let hora = '--:--';
                const fechaDate = data.fecha?.toDate?.();
                if (fechaDate instanceof Date && !isNaN(fechaDate)) {
                    hora = `${String(fechaDate.getHours()).padStart(2, '0')}:${String(fechaDate.getMinutes()).padStart(2, '0')}`;
                } else {
                    const hhmmss = doc.id.split('_')[1] || '';
                    if (hhmmss.length >= 4) hora = `${hhmmss.slice(0, 2)}:${hhmmss.slice(2, 4)}`;
                }
                const usuario = data.usuario || 'Alguien';

                for (const [pid] of activeEntries) {
                    const rawQty = data.items_detalle?.[pid]?.cantidad ?? data.items?.[pid];
                    const prevQty = parseFloat(rawQty);
                    if (prevQty > 0) {
                        if (!duplicados.has(pid)) {
                            const nombre = pid.startsWith('manual_')
                                ? v8_getNombreManual(pid)
                                : (data.items_detalle?.[pid]?.nombre || allProducts.find(x => x.id === pid)?.nombre || pid);
                            duplicados.set(pid, { nombre, ocurrencias: [] });
                        }
                        duplicados.get(pid).ocurrencias.push(`${rawQty} (${usuario}, ${hora})`);
                    }
                }
            });
        } catch (err) {
            console.warn("Aviso comprobando duplicados:", err);
        }

        if (duplicados.size > 0) {
            const lineasDup = Array.from(duplicados.values())
                .map(item => `• ${item.nombre}: ${item.ocurrencias.join(', ')}`)
                .join('\n');
            const msgDup = `⚠️ POSIBLE PEDIDO DUPLICADO (${currentProv} · hoy)\n\nYa se han pedido hoy estos productos:\n${lineasDup}\n\n¿Seguro que quieres volver a pedirlos?`;
            if (!confirm(msgDup)) return;
        }

        const titleEl = document.getElementById('sendSheetTitle');
        if (titleEl) titleEl.innerText = `Confirmar lista · ${currentProv}`;

        const summaryEl = document.getElementById('sendSheetSummary');
        if (summaryEl) {
            const lines = activeEntries.map(([pid, q]) => {
                if (pid.startsWith('manual_')) {
                    return `• <strong>${q} ud</strong> — ${escapeHtml(v8_getNombreManual(pid))} <em>(Extra)</em>`;
                }
                const p = allProducts.find(x => x.id === pid);
                const unit = p && p.unidad ? ` ${escapeHtml(p.unidad)}` : '';
                const name = p ? escapeHtml(p.nombre) : escapeHtml(pid);
                return `• <strong>${q}${unit}</strong> — ${name}`;
            });
            summaryEl.innerHTML = lines.join('<br>');
        }
        v8_abrirSheet('sendSheet');
    } finally {
        v8_openingSendSheet = false;
    }
}

function v8_copiarListaActual() {
    haptic('light');
    if (Object.keys(cart).length === 0) {
        showToast("⚠️ La lista está vacía", "warning");
        return;
    }
    const texto = v8_generarTextoResumen();
    navigator.clipboard.writeText(texto).then(() => {
        showToast("📋 Texto copiado al portapapeles", "success");
        v8_cerrarSheet('sendSheet');
    }).catch(() => {
        showToast("No se pudo copiar automáticamente", "error");
    });
}
window.v8_copiarListaActual = v8_copiarListaActual;

async function v8_confirmarEnvio(canal) {
    const btns = ['btnSendSaveOnly', 'btnSendWhatsapp', 'btnSendEmail']
        .map(id => document.getElementById(id))
        .filter(Boolean);
    btns.forEach(b => { b.disabled = true; });

    try {
        // Construir el texto resumen ANTES de que guardarPedidoFinal() limpie el carrito
        const textoResumen = (canal === 'whatsapp' || canal === 'email')
            ? v8_generarTextoResumen()
            : null;

        // REGLA CRÍTICA: Guardar siempre en Firestore primero antes de abrir WhatsApp o Email
        const guardado = await guardarPedidoFinal();
        if (!guardado) return;
        v8_cerrarSheet('sendSheet');
        if (canal === 'whatsapp' || canal === 'email') {
            v8_compartir(canal, textoResumen);
        }
    } finally {
        btns.forEach(b => { b.disabled = false; });
    }
}

async function v8_actualizarPrecioProducto(idProd, rawValue) {
    if (!currentProv) return;

    let val = parseFloat(rawValue.toString().replace(',', '.'));
    if (isNaN(val)) val = 0;
    const nuevoPrecio = val.toFixed(2);

    const prodRef = db.collection("proveedores").doc(currentProv).collection("productos").doc(idProd);

    try {
        const doc = await prodRef.get();
        if (doc.exists) {
            const data = doc.data();
            const oldPrice = data.precio || "";
            let history = data.historialPrecios || [];

            if (oldPrice !== nuevoPrecio) {
                const now = new Date();
                const lastEntry = history.length > 0 ? history[history.length - 1] : null;
                let isCorrection = false;

                if (lastEntry && lastEntry.fecha) {
                    const lastTime = new Date(lastEntry.fecha).getTime();
                    const diffMins = (now.getTime() - lastTime) / 60000;
                    if (diffMins < 5) isCorrection = true;
                }

                if (isCorrection) {
                    history[history.length - 1] = {
                        fecha: now.toISOString(),
                        precio: nuevoPrecio
                    };
                    await prodRef.update({
                        precio: nuevoPrecio,
                        precioAnterior: data.precioAnterior || oldPrice,
                        historialPrecios: history
                    });
                } else {
                    history.push({ fecha: now.toISOString(), precio: nuevoPrecio });
                    if (history.length > 5) history = history.slice(-5);

                    await prodRef.update({
                        precio: nuevoPrecio,
                        precioAnterior: oldPrice,
                        historialPrecios: history
                    });
                }

                const p = allProducts.find(x => x.id === idProd);
                if (p) {
                    p.precio = nuevoPrecio;
                    if (!isCorrection) p.precioAnterior = oldPrice;
                    p.historialPrecios = history;
                }
                v8_renderTabla();
                showToast(`Precio actualizado: ${nuevoPrecio} €`, "success", 2000);
            }
        }
    } catch (e) { }
}

function v8_actualizarPesoProducto(idProd, nuevoPeso) {
    if (!currentProv || userRole !== 'admin') return;
    db.collection("proveedores").doc(currentProv).collection("productos").doc(idProd)
        .update({ peso: nuevoPeso })
        .then(() => {
            const p = allProducts.find(x => x.id === idProd);
            if (p) p.peso = nuevoPeso;
            v8_actualizarDockSummary();
        })
        .catch(e => console.error("Error al guardar peso:", e));
}

function v8_filtrarProductos() {
    const inp = document.getElementById("v8-search-input");
    const clearBtn = document.getElementById("v8-clear-search");
    if (clearBtn && inp) {
        if (inp.value.trim().length > 0) clearBtn.classList.remove("hidden");
        else clearBtn.classList.add("hidden");
    }
    v8_renderTabla();
    if (inp) inp.focus();
}

function v8_limpiarBusqueda() {
    const inp = document.getElementById("v8-search-input");
    const clearBtn = document.getElementById("v8-clear-search");
    if (inp) inp.value = "";
    if (clearBtn) clearBtn.classList.add("hidden");
    v8_renderTabla();
}

function v8_actualizarChipsFiltroUI() {
    const btnTodos = document.getElementById("v8-btnTodos");
    const btnPedido = document.getElementById("v8-btnPedido");
    const btnFav = document.getElementById("v8-btnFav");
    if (btnTodos) btnTodos.classList.toggle("active", v8_filter === 'todos');
    if (btnPedido) btnPedido.classList.toggle("active", v8_filter === 'pedido');
    if (btnFav) btnFav.classList.toggle("active", v8_filter === 'favoritos');
}

function v8_setFiltro(f) {
    haptic('light');
    v8_filter = f || 'todos';
    v8_actualizarChipsFiltroUI();
    v8_renderTabla();
}

function v8_verHistorialPrecios(idProd) {
    const p = allProducts.find(x => x.id === idProd);
    if (!p) return;

    const modal = document.getElementById("modalPrecioHistorial");
    if (!modal) return;

    document.getElementById("tituloHistorialPrecio").innerText = `📈 Historial: ${p.nombre}`;
    const listaDiv = document.getElementById("listaPreciosHistorial");
    listaDiv.innerHTML = "";

    const history = p.historialPrecios || [];
    if (history.length === 0) {
        listaDiv.innerHTML = "<div style='padding:25px; text-align:center; color:#94a3b8; font-size:13px;'>No hay cambios de precio registrados aún.</div>";
    } else {
        let html = '';
        [...history].reverse().forEach(h => {
            const date = new Date(h.fecha).toLocaleDateString("es-ES", { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
            const precioVal = typeof h.precio === 'number' ? h.precio.toFixed(2) : parseFloat(h.precio).toFixed(2);
            html += `
                <div style="display:flex; justify-content:space-between; align-items:center; padding:10px 14px; border-bottom:1px solid #f1f5f9; font-size:13px;">
                    <span style="color:#64748b;">${date}</span>
                    <span style="font-weight:700; color:#0f172a; font-size:14px; background:#f8fafc; padding:2px 8px; border-radius:6px; border:1px solid #e2e8f0;">${precioVal} €</span>
                </div>
            `;
        });
        listaDiv.innerHTML = html;
    }

    modal.classList.add("active");
}

function v8_verInfoEscandallo(idProd) {
    const p = allProducts.find(x => x.id === idProd);
    if (!p) return;

    const modal = document.getElementById("modalEscandalloInfo");
    if (!modal) return;

    document.getElementById("tituloEscandalloInfo").innerText = p.nombre;
    const contentDiv = document.getElementById("contenidoEscandalloInfo");

    const esc = p.escandalloInfo || {};
    const precioBase = typeof p.precio === 'number' ? p.precio : (parseFloat(p.precio) || 0);
    const ivaVal = parseFloat(p.iva) || 0;
    const precioConIva = (precioBase * (1 + ivaVal / 100)).toFixed(2);

    const cantidadNum = esc.cantidad ? parseFloat(esc.cantidad.toString().replace(',', '.')) : (p.peso ? parseFloat(p.peso) : null);
    const cantidadStr = esc.cantidad || (cantidadNum ? cantidadNum.toString() : '1');
    const unidadStr = esc.unidad || p.unidad || 'Unidad';

    // Singularizar unidad
    let unidadSingular = unidadStr.toLowerCase();
    if (unidadSingular.endsWith('es')) unidadSingular = unidadSingular.slice(0, -2);
    else if (unidadSingular.endsWith('s') && unidadSingular.length > 3) unidadSingular = unidadSingular.slice(0, -1);
    if (unidadSingular === 'kilo') unidadSingular = 'kg';

    // Precios totales de caja / artículo
    const pTotalSinIva = esc.precioSinIva ? parseFloat(esc.precioSinIva) : precioBase;
    const pTotalConIva = esc.precioConIva ? parseFloat(esc.precioConIva) : parseFloat(precioConIva);

    // Precios unitarios (por unidad, kg o litro)
    let pUnitSinIva = esc.precioKgSinIva ? parseFloat(esc.precioKgSinIva) : null;
    let pUnitConIva = esc.precioKgConIva ? parseFloat(esc.precioKgConIva) : null;

    if (pUnitSinIva === null && cantidadNum && cantidadNum > 0 && pTotalSinIva > 0) {
        pUnitSinIva = Math.round((pTotalSinIva / cantidadNum) * 100) / 100;
    }
    if (pUnitConIva === null && cantidadNum && cantidadNum > 0 && pTotalConIva > 0) {
        pUnitConIva = Math.round((pTotalConIva / cantidadNum) * 100) / 100;
    }

    const prov = esc.proveedor || p.supplierId || p.proveedor || currentProv || '-';
    const cat = esc.categoria || p.categoria || '-';

    const fi = p.facturaInfo || null;
    const ins = agoraInsights ? agoraInsights[p.id] : null;
    let facturaHtml = '';
    if (fi) {
        facturaHtml = `
            <div style="background:#fffbeb; border:1px solid #fde68a; padding:12px 14px; border-radius:12px;">
                <div style="font-size:11px; color:#92400e; font-weight:700; text-transform:uppercase; margin-bottom:6px;">🧾 Última Factura Real</div>
                <div style="font-size:12px; color:#78350f; display:grid; grid-template-columns:1fr 1fr; gap:6px;">
                    <div>Fecha: <b>${fi.ultimaCompraFecha || '-'}</b></div>
                    <div>Compras (6m): <b>${fi.compras6Meses ?? fi.numCompras6m ?? 0}</b></div>
                    <div>Cadencia media: <b>${fi.cadenciaDiasMedia ? Math.round(fi.cadenciaDiasMedia) + ' días' : '-'}</b></div>
                    <div>Envase factura: <b>${fi.cantidadPorEnvase || '-'} ${fi.unidadMedida || ''}</b></div>
                </div>
            </div>`;
    }
    let agoraHtml = '';
    if (ins && ins.tipo === 'agora') {
        agoraHtml = `
            <div style="background:#f0f9ff; border:1px solid #bae6fd; padding:12px 14px; border-radius:12px;">
                <div style="font-size:11px; color:#0369a1; font-weight:700; text-transform:uppercase; margin-bottom:6px;">📊 Consumo Real Ágora</div>
                <div style="font-size:12px; color:#0c4a6e; display:grid; grid-template-columns:1fr 1fr; gap:6px;">
                    <div>Últimos 7 días: <b>${ins.qty7dEnv} env.</b></div>
                    <div>Últimos 14 días: <b>${ins.qty14dEnv} env.</b></div>
                    <div>Desde último pedido: <b>${ins.desdeUltimoEnv !== null ? ins.desdeUltimoEnv + ' env.' : '-'}</b></div>
                    <div>Ideal (${ins.diasProxCompra}d): <b>${ins.idealEnvases} env.</b></div>
                </div>
            </div>`;
    } else if (ins && ins.tipo === 'cadencia') {
        agoraHtml = `
            <div style="background:#fef2f2; border:1px solid #fecaca; padding:12px 14px; border-radius:12px;">
                <div style="font-size:11px; color:#991b1b; font-weight:700; text-transform:uppercase; margin-bottom:4px;">⏱️ Historial de Reposición</div>
                <div style="font-size:12px; color:#7f1d1d;">Última compra hace <b>${ins.diasDesdeUltima !== null ? ins.diasDesdeUltima + 'd' : '-'}</b> · Cadencia habitual: <b>${ins.cadenciaDias ? Math.round(ins.cadenciaDias) + 'd' : '-'}</b></div>
            </div>`;
    }

    contentDiv.innerHTML = `
        <div style="display:flex; flex-direction:column; gap:12px; font-size:13px; color:#334155;">
            <div style="background:#f8fafc; padding:12px 14px; border-radius:12px; border:1px solid #e2e8f0; display:flex; justify-content:space-between; align-items:center;">
                <div>
                    <span style="font-size:11px; color:#64748b; font-weight:700; text-transform:uppercase;">Proveedor</span>
                    <div style="font-size:15px; font-weight:700; color:#0f172a;">${prov}</div>
                </div>
                <div style="text-align:right;">
                    <span style="font-size:11px; color:#64748b; font-weight:700; text-transform:uppercase;">Categoría</span>
                    <div style="font-size:13px; font-weight:600; color:#475569;">${cat}</div>
                </div>
            </div>

            <!-- Presentación del paquete / caja -->
            <div style="background:#f0fdf4; border:1px solid #bbf7d0; padding:14px; border-radius:12px; display:flex; align-items:center; justify-content:space-between;">
                <div>
                    <span style="font-size:11px; color:#166534; font-weight:700; text-transform:uppercase;">📦 Contenido / Envase</span>
                    <div style="font-size:18px; font-weight:800; color:#15803d; margin-top:2px;">${cantidadStr} ${unidadStr}</div>
                </div>
                <div style="text-align:right;">
                    <span style="font-size:11px; color:#166534; font-weight:600;">Unidad de medida</span>
                    <div style="font-size:14px; font-weight:700; color:#166534;">${unidadStr}</div>
                </div>
            </div>

            <!-- PRECIO UNITARIO (Por cada unidad / kg / litro) -->
            ${(pUnitSinIva !== null || pUnitConIva !== null) ? `
            <div style="background:#eff6ff; border:1px solid #bfdbfe; padding:14px; border-radius:12px;">
                <div style="font-size:11px; color:#1e40af; font-weight:700; text-transform:uppercase; margin-bottom:8px;">
                    ⚖️ Precio por ${unidadSingular} (Desglose)
                </div>
                <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px;">
                    <div style="background:white; padding:10px 12px; border-radius:10px; border:1px solid #dbeafe;">
                        <span style="font-size:11px; color:#64748b; font-weight:600;">Sin IVA</span>
                        <div style="font-size:17px; font-weight:800; color:#0284c7; margin-top:2px;">${(pUnitSinIva !== null ? pUnitSinIva.toFixed(2) : '-')} € <span style="font-size:11px; font-weight:500; color:#64748b;">/${unidadSingular}</span></div>
                    </div>
                    <div style="background:white; padding:10px 12px; border-radius:10px; border:1px solid #dbeafe;">
                        <span style="font-size:11px; color:#64748b; font-weight:600;">Con IVA (${ivaVal}%)</span>
                        <div style="font-size:17px; font-weight:800; color:#1d4ed8; margin-top:2px;">${(pUnitConIva !== null ? pUnitConIva.toFixed(2) : '-')} € <span style="font-size:11px; font-weight:500; color:#64748b;">/${unidadSingular}</span></div>
                    </div>
                </div>
            </div>` : ''}

            <!-- PRECIO TOTAL DE CAJA / ARTÍCULO -->
            <div style="background:#f8fafc; border:1px solid #e2e8f0; padding:14px; border-radius:12px;">
                <div style="font-size:11px; color:#475569; font-weight:700; text-transform:uppercase; margin-bottom:8px;">
                    🏷️ Precio Total del Artículo / Caja
                </div>
                <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px;">
                    <div>
                        <span style="font-size:11px; color:#64748b;">Total Sin IVA</span>
                        <div style="font-size:16px; font-weight:700; color:#16a34a; margin-top:2px;">${pTotalSinIva.toFixed(2)} €</div>
                    </div>
                    <div>
                        <span style="font-size:11px; color:#64748b;">Total Con IVA (${ivaVal}%)</span>
                        <div style="font-size:16px; font-weight:700; color:#0f172a; margin-top:2px;">${pTotalConIva.toFixed(2)} €</div>
                    </div>
                </div>
            </div>
            ${facturaHtml}
            ${agoraHtml}
                    </div>
                </div>
            </div>
        </div>
    `;

    modal.classList.add("active");
}

function formatearUnidadEnvase(unidad, cantidad) {
    const uRaw = (unidad || '').toString().trim();
    const esSingular = Math.abs(parseFloat(cantidad) - 1) < 0.001;
    const base = uRaw.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

    if (/\bsaco/.test(base)) return esSingular ? 'saco' : 'sacos';
    if (/\bcaja/.test(base)) return esSingular ? 'caja' : 'cajas';
    if (/\bpaquete/.test(base)) return esSingular ? 'paquete' : 'paquetes';
    if (/\bgarrafa/.test(base)) return esSingular ? 'garrafa' : 'garrafas';
    if (/\bbolsa/.test(base)) return esSingular ? 'bolsa' : 'bolsas';
    if (/\bbandeja/.test(base)) return esSingular ? 'bandeja' : 'bandejas';
    if (/\bpack/.test(base)) return esSingular ? 'pack' : 'packs';
    if (/\bcarton/.test(base)) return esSingular ? 'cartón' : 'cartones';
    if (/\bbotella/.test(base)) return esSingular ? 'botella' : 'botellas';
    if (/\bbrick/.test(base)) return esSingular ? 'brick' : 'bricks';
    if (/\bbote/.test(base)) return esSingular ? 'bote' : 'botes';
    if (/\blata/.test(base)) return esSingular ? 'lata' : 'latas';
    if (/\b(kg|kilo)/.test(base)) return 'kg';
    if (/\b(litro|^l\b)/.test(base)) return 'L';
    return esSingular ? 'ud' : 'uds';
}

function v8_renderTabla() {
    const wrapper = document.getElementById("v8-tabla-wrapper");

    if (document.activeElement && document.activeElement.tagName === 'INPUT' &&
        (document.activeElement.classList.contains('v8-qty-simple') || document.activeElement.classList.contains('dl-note-input') || document.activeElement.classList.contains('dl-price-input'))) {
        if (!wrapper.querySelector('.skeleton-row')) {
            v8_actualizarValoresEnTabla();
            return;
        }
    }

    wrapper.innerHTML = "";

    if (gestionRailSug) {
        const banner = document.createElement("div");
        banner.className = "v8-gr-banner";
        const oriTxt = gestionRailSug.orientativo ? " · Orientativo" : "";
        const btnHtml = gestionRailSug.aplicada
            ? `<span style="font-weight:700; color:#065F46;">✓ Aplicada</span>`
            : `<button type="button" class="v8-gr-banner-btn" onclick="v8_aplicarSugerenciaGestionRail()">Aplicar</button>`;
        banner.innerHTML = `<div><strong>Sugerencia GestionRail</strong> (${gestionRailSug.lineas.length} prod.)${oriTxt}</div>${btnHtml}`;
        wrapper.appendChild(banner);
    }

    const groups = {};
    let hasItems = false;
    const searchEl = document.getElementById("v8-search-input");
    const searchText = searchEl ? searchEl.value.toLowerCase().trim() : "";

    const normalize = (s) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    const esAdmin = (userRole === 'admin');
    const allowedNames = (userAllowedNames && userAllowedNames.length > 0) ? userAllowedNames : [userName];

    // Contadores para los chips de filtro
    let countVisibleAll = 0;
    let countVisibleCart = 0;
    let countVisibleFav = 0;

    const allIds = new Set(allProducts.map(p => p.id));
    for (const [id, qty] of Object.entries(cart)) {
        if (!allIds.has(id) && id.startsWith("manual_") && parseFloat(qty) > 0) {
            countVisibleAll++;
            countVisibleCart++;
            const realName = v8_getNombreManual(id);
            if (searchText && !realName.toLowerCase().includes(searchText)) continue;
            if (v8_filter === 'favoritos') continue;
            const manualProd = { id: id, nombre: realName, unidad: "Extra manual", categoria: "Extras Manuales", esManual: true, responsable: "Todos" };
            if (!groups[manualProd.categoria]) groups[manualProd.categoria] = [];
            groups[manualProd.categoria].push(manualProd);
            hasItems = true;
        }
    }

    allProducts.forEach(p => {
        const r = p.responsable ? p.responsable.trim() : "Todos";
        let isVisible = false;
        if (esAdmin || r === "Todos") {
            isVisible = true;
        } else {
            const rNorm = normalize(r);
            if (allowedNames.some(name => rNorm.includes(normalize(name)))) isVisible = true;
        }
        if (!isVisible) return;

        countVisibleAll++;
        if (cart[p.id] > 0) countVisibleCart++;
        if (favorites.has(p.id)) countVisibleFav++;

        if (searchText && !p.nombre.toLowerCase().includes(searchText)) return;
        if (v8_filter === 'pedido' && !cart[p.id]) return;
        if (v8_filter === 'favoritos' && !favorites.has(p.id)) return;

        const cat = p.categoria || "General";
        if (!groups[cat]) groups[cat] = [];
        groups[cat].push(p);
        hasItems = true;
    });

    const elCTodos = document.getElementById("v8-countTodos");
    const elCPed = document.getElementById("v8-countPedido");
    const elCFav = document.getElementById("v8-countFav");
    if (elCTodos) elCTodos.innerText = countVisibleAll;
    if (elCPed) elCPed.innerText = countVisibleCart;
    if (elCFav) elCFav.innerText = countVisibleFav;

    if (!hasItems) {
        wrapper.innerHTML = `<div style="text-align:center; padding:36px 20px; color:var(--text-muted); font-size:14px;">No hay productos que coincidan con el filtro actual.</div>`;
        v8_actualizarDockSummary();
        return;
    }

    let catKeys = Object.keys(groups).sort();
    if (catKeys.includes("Extras Manuales")) {
        catKeys = catKeys.filter(c => c !== "Extras Manuales");
        catKeys.unshift("Extras Manuales");
    }

    catKeys.forEach(cat => {
        const cid = cat.replace(/\W/g, '_');
        let isExpandedCat = v8_expanded || searchText !== "";
        if (searchText === "" && v8_cat_status[cid] !== undefined) {
            isExpandedCat = v8_cat_status[cid];
        }

        const header = document.createElement("div");
        header.className = "v8-cat-header" + (!isExpandedCat ? " collapsed" : "");
        header.id = `head_${cid}`;
        header.innerHTML = `<span>${escapeHtml(cat)}</span>`;
        header.onclick = () => v8_toggleCat(cid);
        wrapper.appendChild(header);

        const catContainer = document.createElement("div");
        catContainer.className = `dl-cat-group cat-group-${cid}`;
        if (!isExpandedCat) catContainer.style.display = 'none';

        groups[cat].sort((a, b) => a.nombre.localeCompare(b.nombre));

        groups[cat].forEach(p => {
            const isFav = favorites.has(p.id);
            const qty = cart[p.id] || "";
            const qtyNum = parseFloat(qty) || 0;
            const noteVal = cartNotes[p.id] || "";
            const isCardExp = (v8_expandedId === p.id);

            const row = document.createElement("article");
            row.className = `v8-row${p.esManual ? ' v8-row-manual' : ''}${qtyNum > 0 ? ' v8-row-qty' : ''}${isCardExp ? ' expanded' : ''}`;

            const precioBaseStr = (p.precio !== undefined && p.precio !== null) ? p.precio.toString() : "";
            const precioNum = precioBaseStr ? (typeof p.precio === 'number' ? p.precio : parseFloat(precioBaseStr.replace(',', '.'))) : NaN;
            const pesoVal = (p.peso !== undefined && p.peso !== null) ? parseFloat(p.peso) : 0;
            const ivaVal = parseFloat(p.iva) || 0;

            const ins = agoraInsights ? agoraInsights[p.id] : null;
            const grLinea = (gestionRailSug && gestionRailSug.mapById) ? gestionRailSug.mapById[p.id] : null;
            const sugVal = grLinea ? grLinea.cantidad : (suggestions[p.id] || 0);

            const esConteoCiegoPersonal = (p.conteoCiego === true && !esAdmin && !p.esManual);
            const esConteoCiegoAdmin = (p.conteoCiego === true && esAdmin && !p.esManual);

            // Dato 3: Badge único conciso (Conteo ciego > GestionRail > Ágora > Cadencia > Sugerencia > Sin precio Admin)
            let refPillHtml = "";
            if (esConteoCiegoPersonal) {
                refPillHtml = `<span class="dl-ref-pill blind">Conteo ciego</span>`;
            } else if (grLinea) {
                const stTxt = (esAdmin && grLinea.existencias !== undefined) ? `Stock ${grLinea.existencias} · ` : '';
                refPillHtml = `<span class="dl-ref-pill gr">${stTxt}Sug. ${grLinea.cantidad}</span>`;
            } else if (ins && ins.tipo === 'agora' && !ins.sinFactorEnvase) {
                const qtyFmt = Number.isInteger(ins.qty7dEnv)
                    ? String(ins.qty7dEnv)
                    : String(ins.qty7dEnv).replace('.', ',');
                const unidadTxt = formatearUnidadEnvase(p.unidad, ins.qty7dEnv);
                const sugPart = ins.sugeridoEnvases > 0 ? ` · Sug. ${ins.sugeridoEnvases}` : '';
                refPillHtml = `<span class="dl-ref-pill neutral">7d: ${qtyFmt} ${unidadTxt}${sugPart}</span>`;
            } else if (ins && (ins.tipo === 'cadencia' || ins.sinFactorEnvase) && (ins.diasDesdeUltima !== null || ins.cadenciaDias > 0)) {
                const pillCls = ins.enEnfriamiento ? 'warn' : 'neutral';
                const dTxt = ins.diasDesdeUltima !== null ? `Hace ${ins.diasDesdeUltima}d` : 'Sin compra rec.';
                const cTxt = ins.cadenciaDias > 0 ? ` · ~${Math.round(ins.cadenciaDias)}d` : '';
                refPillHtml = `<span class="dl-ref-pill ${pillCls}">${dTxt}${cTxt}</span>`;
            } else if (sugVal > 0 && !p.esManual) {
                refPillHtml = `<span class="dl-ref-pill gr">Sug. ${sugVal}</span>`;
            } else if (esAdmin && !p.esManual && (isNaN(precioNum) || precioNum <= 0)) {
                refPillHtml = `<span class="dl-ref-pill warn">Sin precio</span>`;
            }
            if (esConteoCiegoAdmin) {
                refPillHtml = `<span class="dl-ref-pill blind">Conteo ciego</span>${refPillHtml ? ' ' + refPillHtml : ''}`;
            }

            // Dato 4: Selector táctil 44x44 px (Conteo Ciego / Contar Stock / Pedir Directo)
            let controlAreaHtml = "";
            if (esConteoCiegoPersonal) {
                const hasBlind = blindCounts[p.id] !== undefined;
                const blindVal = hasBlind ? blindCounts[p.id] : "";
                const blindNum = hasBlind ? parseFloat(blindVal) : 0;
                const needActiveClass = qtyNum > 0 ? 'active' : '';
                controlAreaHtml = `
                    <div class="dl-blind-wrap" onclick="event.stopPropagation()">
                        <span class="dl-blind-label">Stock en el almacén (sin la barra)</span>
                        <div class="dl-blind-row">
                            <div class="dl-stepper">
                                <button type="button" class="dl-step-btn minus" onclick="v8_stepBlindStock('${p.id}', -1, event)" ${(!hasBlind || blindNum <= 0) ? 'disabled' : ''} aria-label="Restar stock">−</button>
                                <input type="number" inputmode="decimal" class="v8-qty-simple" value="${blindVal}" id="blind_${p.id}"
                                       placeholder="?" onfocus="this.select()" onchange="v8_setBlindStock('${p.id}', this.value)" aria-label="Stock en el almacén (sin la barra)">
                                <button type="button" class="dl-step-btn plus" onclick="v8_stepBlindStock('${p.id}', 1, event)" aria-label="Sumar stock">+</button>
                            </div>
                            <div class="dl-blind-need ${needActiveClass}" id="blind_need_${p.id}">
                                <span style="font-size:9px; font-weight:700; opacity:0.8;">PEDIR</span>
                                ${hasBlind
                                    ? `<input type="number" inputmode="decimal" min="0" value="${qtyNum}" onfocus="this.select()" onchange="v8_setQty('${p.id}', this.value)" aria-label="Ajustar cantidad a pedir" style="width:40px; border:none; background:transparent; text-align:center; font-size:15px; font-weight:800; color:inherit; outline:none; padding:0;">`
                                    : `<span style="font-size:15px; font-weight:800;">—</span>`}
                            </div>
                        </div>
                    </div>
                `;
            } else if (v8_inputMode === 'inventory') {
                const stockTengo = (inventoryCounts[p.id] !== undefined) ? inventoryCounts[p.id] : "";
                const needActiveClass = (qtyNum > 0) ? 'active' : '';
                controlAreaHtml = `
                    <div class="v8-inv-controls" onclick="event.stopPropagation()">
                        <div class="v8-inv-block">
                            <span class="v8-inv-label">Tengo</span>
                            <input type="number" inputmode="decimal" class="v8-qty-inv" value="${stockTengo}" id="inv_${p.id}"
                                   placeholder="0" onfocus="this.select()" oninput="v8_setInventory('${p.id}', this.value)">
                        </div>
                        <div class="v8-inv-arrow">➔</div>
                        <div class="v8-need-block">
                            <span class="v8-need-label">Pedir</span>
                            <span class="v8-need-badge ${needActiveClass}" id="need_badge_${p.id}">${qtyNum > 0 ? qtyNum : 0}</span>
                        </div>
                    </div>
                `;
            } else {
                controlAreaHtml = `
                    <div class="dl-stepper" onclick="event.stopPropagation()">
                        <button type="button" class="dl-step-btn minus" onclick="v8_stepQty('${p.id}', -1, event)" ${qtyNum <= 0 ? 'disabled' : ''} aria-label="Restar">−</button>
                        <input type="number" inputmode="decimal" class="v8-qty-simple" value="${qty}" id="inp_${p.id}"
                               placeholder="0" onfocus="this.select()" onchange="v8_setQty('${p.id}', this.value)" aria-label="Cantidad">
                        <button type="button" class="dl-step-btn plus" onclick="v8_stepQty('${p.id}', 1, event)" aria-label="Sumar">+</button>
                    </div>
                `;
            }

            // Panel expandible Admin (precio editable, IVA, subtotal, factura 6m, historial)
            let adminDrawerHtml = "";
            if (esAdmin && !p.esManual) {
                const precioBulto = v8_getPrecioBulto(p);
                const precioConIva = precioBulto > 0 ? (precioBulto * (1 + ivaVal / 100)) : null;
                const subtotalStr = (precioConIva && qtyNum > 0) ? `${(precioConIva * qtyNum).toFixed(2)} €` : '—';
                const precioLbl = p.precioPorUnidadBase === true ? 'Precio base (€/u)' : 'Precio base (€)';
                const conIvaLbl = p.precioPorUnidadBase === true ? `Bulto IVA (${ivaVal}%)` : `Con IVA (${ivaVal}%)`;
                const fi = p.facturaInfo || null;
                const hist = Array.isArray(p.historialPrecios) ? [...p.historialPrecios].reverse().slice(0, 3) : [];

                const facturaMiniHtml = fi ? `
                    <div class="dl-history-mini">
                        <div class="dl-history-row">
                            <span>Últ. factura: <strong>${escapeHtml(fi.ultimaCompraFecha || '-')}</strong></span>
                            <span>6m: <strong>${fi.bultos6Meses ?? fi.compras6Meses ?? 0}</strong> · ${fi.cadenciaDiasMedia ? Math.round(fi.cadenciaDiasMedia) + 'd' : '-'}</span>
                        </div>
                    </div>` : '';

                const histMiniHtml = hist.length > 0 ? `
                    <div class="dl-history-mini">
                        <div style="font-size:10px; font-weight:700; color:var(--text-muted); text-transform:uppercase;">Historial de precios</div>
                        ${hist.map(h => {
                            const fStr = h.fecha ? new Date(h.fecha).toLocaleDateString("es-ES", { day: '2-digit', month: 'short' }) : '-';
                            const pVal = parseFloat(h.precio);
                            return `<div class="dl-history-row"><span>${fStr}</span><strong>${!isNaN(pVal) ? pVal.toFixed(2) + ' €' : '-'}</strong></div>`;
                        }).join('')}
                    </div>` : '';

                adminDrawerHtml = `
                    <div class="dl-admin-panel" onclick="event.stopPropagation()">
                        <div class="dl-admin-grid">
                            <div class="dl-admin-metric">
                                <label>${precioLbl}</label>
                                <input type="number" step="0.01" class="dl-price-input" id="prc_${p.id}" value="${!isNaN(precioNum) ? precioNum.toFixed(2) : ''}" placeholder="0.00" onchange="v8_actualizarPrecioProducto('${p.id}', this.value)">
                            </div>
                            <div class="dl-admin-metric">
                                <label>${conIvaLbl}</label>
                                <div class="dl-metric-val">${precioConIva ? precioConIva.toFixed(2) + ' €' : '—'}</div>
                            </div>
                            <div class="dl-admin-metric">
                                <label>Subtotal</label>
                                <div class="dl-metric-val success">${subtotalStr}</div>
                            </div>
                        </div>
                        ${facturaMiniHtml}
                        ${histMiniHtml}
                        <button type="button" class="dl-link-btn" onclick="v8_verInfoEscandallo('${p.id}')">
                            <span class="material-icons-round" style="font-size:15px;">info</span> Ver ficha completa / Escandallo
                        </button>
                    </div>
                `;
            }

            const sugDrawerBtn = (sugVal > 0 && !p.esManual && !esConteoCiegoPersonal)
                ? `<button type="button" class="dl-drawer-chip sug-apply" onclick="v8_setQty('${p.id}', ${sugVal})">Usar sugerencia (${sugVal})</button>`
                : '';

            const unitDisplay = v8_formatearUnidadDisplay(p.unidad, p.formatoEnvase);

            row.innerHTML = `
                <div class="dl-card-main" onclick="v8_toggleExpand('${p.id}')">
                    <div class="dl-card-info">
                        <div class="dl-name-line">
                            <span class="v8-prod-name">${escapeHtml(p.nombre)}</span>
                            ${isFav ? '<span class="dl-dot fav" title="Favorito"></span>' : ''}
                            ${noteVal ? '<span class="dl-dot note" title="Con nota"></span>' : ''}
                        </div>
                        <div class="dl-subline">
                            <span class="v8-prod-unit">${escapeHtml(unitDisplay)}</span>
                            ${refPillHtml ? `<span class="dl-sep">·</span>${refPillHtml}` : ''}
                        </div>
                        <div id="warn_${p.id}"></div>
                    </div>
                    ${controlAreaHtml}
                </div>
                <div class="dl-card-drawer" onclick="event.stopPropagation()">
                    <div class="dl-drawer-actions">
                        <button type="button" class="dl-drawer-chip ${isFav ? 'fav-active' : ''}" onclick="toggleFav('${p.id}')">
                            ${isFav ? '★ En favoritos' : '☆ Marcar favorito'}
                        </button>
                        ${sugDrawerBtn}
                    </div>
                    <input type="text" class="dl-note-input" placeholder="Añadir nota opcional para este producto..." value="${escapeHtml(noteVal)}" onchange="v8_guardarNotaInline('${p.id}', this.value)">
                    ${adminDrawerHtml}
                </div>
            `;

            catContainer.appendChild(row);
            v8_aplicarAvisoFila(p.id, qty, row);
        });

        wrapper.appendChild(catContainer);
    });

    v8_actualizarDockSummary();
}

function v8_toggleCat(cid) {
    const el = document.querySelector(`.cat-group-${cid}`);
    const head = document.getElementById(`head_${cid}`);
    if (el) {
        if (el.style.display === 'none') {
            el.style.display = 'flex';
            v8_cat_status[cid] = true;
            if (head) head.classList.remove('collapsed');
        } else {
            el.style.display = 'none';
            v8_cat_status[cid] = false;
            if (head) head.classList.add('collapsed');
        }
    }
}
function v8_toggleFiltro(f) { v8_setFiltro(v8_filter === f ? 'todos' : f); }

function v8_aplicarSugerenciaGestionRail() {
    if (!gestionRailSug || !Array.isArray(gestionRailSug.lineas)) return;
    const blindIds = new Set(allProducts.filter(p => p.conteoCiego === true).map(p => p.id));
    gestionRailSug.lineas.forEach(l => {
        if (userRole !== 'admin' && blindIds.has(l.producto_id)) return; // No precargar en conteo ciego para personal
        if (l.cantidad > 0) cart[l.producto_id] = l.cantidad;
    });
    gestionRailSug.aplicada = true;
    v8_escribirEnBorrador();
    v8_renderTabla();
    v8_actualizarValoresEnTabla();
    if (typeof showToast === 'function') showToast("✅ Sugerencia de GestionRail aplicada", "success", 2500);
}
window.v8_aplicarSugerenciaGestionRail = v8_aplicarSugerenciaGestionRail;

async function v8_cargarSugerenciaGestionRail(prov, snapHistDocs = []) {
    gestionRailSug = null;
    if (!prov) return;
    try {
        let docSnap = await db.collection("sugerencias").doc(prov).get();
        if (!docSnap.exists) {
            const allSug = await db.collection("sugerencias").get();
            const targetNorm = prov.trim().toLowerCase();
            docSnap = allSug.docs.find(d => d.id.trim().toLowerCase() === targetNorm) || null;
        }
        if (!docSnap || !docSnap.exists) return;

        const data = docSnap.data() || {};
        const hoy = new Date().toISOString().slice(0, 10);
        if (data.para && data.para < hoy) return;

        const genMs = data.generado ? new Date(data.generado).getTime() : 0;
        const yaPedido = snapHistDocs.some(d => {
            const pd = typeof d.data === 'function' ? d.data() : d;
            if (!pd || pd.estado !== 'enviado') return false;
            if (data.para && pd.fecha_corta && pd.fecha_corta >= data.para) return true;
            if (genMs && pd.fecha) {
                const pMs = pd.fecha.toMillis ? pd.fecha.toMillis() : new Date(pd.fecha).getTime();
                if (pMs > genMs) return true;
            }
            return false;
        });

        const validIds = new Set(allProducts.map(p => p.id));
        const lineas = (Array.isArray(data.lineas) ? data.lineas : [])
            .filter(l => l && l.producto_id && validIds.has(l.producto_id) && Number(l.cantidad) > 0)
            .map(l => ({ ...l, cantidad: Number(l.cantidad) }));

        if (lineas.length === 0) return;

        const mapById = {};
        lineas.forEach(l => { mapById[l.producto_id] = l; });

        const borradorVacio = Object.keys(cart).length === 0;
        gestionRailSug = {
            para: data.para || hoy,
            orientativo: !!data.orientativo,
            lineas,
            mapById,
            aplicada: borradorVacio && !yaPedido,
            yaPedido
        };

        if (borradorVacio && !yaPedido) {
            const blindIds = new Set(allProducts.filter(p => p.conteoCiego === true).map(p => p.id));
            let precargados = 0;
            lineas.forEach(l => {
                if (userRole !== 'admin' && blindIds.has(l.producto_id)) return; // No precargar en conteo ciego para personal
                cart[l.producto_id] = l.cantidad;
                precargados++;
            });
            if (precargados > 0) v8_escribirEnBorrador(false);
        }
        if (!(document.activeElement && document.activeElement.tagName === 'INPUT')) {
            v8_renderTabla();
        } else {
            v8_actualizarValoresEnTabla();
        }
    } catch (e) {
        console.warn("No se pudo cargar sugerencias/" + prov + ":", e);
    }
}

function v8_calcularSugerenciasBackground() {
    Promise.all([
        db.collection("pedidos").where("proveedor", "==", currentProv).get(),
        cargarDatosAgora()
    ])
        .then(([snapHist]) => {
            agoraInsights = calcularInsightsProveedor(allProducts, currentProv, snapHist.docs || []);
            // Aunque snapHist esté vacío, aplicamos insights de Ágora y facturas

            const ahora = new Date();
            const hoyDiaSemana = ahora.getDay(); // 0=Dom, 1=Lun, ..., 6=Sab
            // En hostelería: Jueves a Domingo se considera ciclo de fin de semana (terraza/abastecimiento fuerte)
            // Lunes a Miércoles se considera ciclo de entre semana
            const esFinDeSemana = (hoyDiaSemana === 4 || hoyDiaSemana === 5 || hoyDiaSemana === 6 || hoyDiaSemana === 0);

            // Ordenamos pedidos cronológicamente del más reciente al más antiguo
            const docs = snapHist.docs.slice().sort((a, b) => {
                const fa = a.data().fecha ? (a.data().fecha.toMillis ? a.data().fecha.toMillis() : new Date(a.data().fecha).getTime()) : 0;
                const fb = b.data().fecha ? (b.data().fecha.toMillis ? b.data().fecha.toMillis() : new Date(b.data().fecha).getTime()) : 0;
                return fb - fa;
            });

            // Acumuladores separados para ventana reciente (últimas 2 semanas) y ventana histórica (> 14 días)
            const sumReciente = {};
            const weightReciente = {};
            const countReciente = {};

            const sumAntiguo = {};
            const weightAntiguo = {};
            const countAntiguo = {};

            docs.forEach(doc => {
                const data = doc.data();
                const items = data.items || {};

                // Fecha y antigüedad en días
                let fechaPedido = ahora;
                if (data.fecha && data.fecha.toDate) fechaPedido = data.fecha.toDate();
                else if (data.fecha) fechaPedido = new Date(data.fecha);
                else if (data.fecha_corta) fechaPedido = new Date(data.fecha_corta);

                const diasAntiguedad = Math.max(0, (ahora - fechaPedido) / (1000 * 60 * 60 * 24));
                const diaSemanaPedido = fechaPedido.getDay();
                const pedidoEsFinDeSemana = (diaSemanaPedido === 4 || diaSemanaPedido === 5 || diaSemanaPedido === 6 || diaSemanaPedido === 0);

                // Multiplicador por afinidad de ciclo (finde vs entre semana)
                const multCiclo = (esFinDeSemana === pedidoEsFinDeSemana) ? 2.0 : 0.5;

                // Clasificación por ventana temporal:
                // Reciente (últimas 2 semanas / <= 14 días): refleja el clima actual y consumo real frío/otoño
                // Antiguo (> 14 días): pedidos históricos de verano/septiembre
                const esReciente = (diasAntiguedad <= 14);

                let pesoTemporal = 1.0;
                if (esReciente) {
                    // Últimos 7 días: peso 1.0. De 8 a 14 días: peso 0.85
                    pesoTemporal = (diasAntiguedad <= 7) ? 1.0 : 0.85;
                } else {
                    // Decay temporal progresivo para datos históricos
                    if (diasAntiguedad <= 28) pesoTemporal = 0.50;
                    else if (diasAntiguedad <= 45) pesoTemporal = 0.30;
                    else pesoTemporal = 0.15;
                }

                const pesoDoc = pesoTemporal * multCiclo;

                for (const [pid, qty] of Object.entries(items)) {
                    const q = parseFloat(qty);
                    if (q > 0) {
                        if (esReciente) {
                            sumReciente[pid] = (sumReciente[pid] || 0) + (q * pesoDoc);
                            weightReciente[pid] = (weightReciente[pid] || 0) + pesoDoc;
                            countReciente[pid] = (countReciente[pid] || 0) + 1;
                        } else {
                            sumAntiguo[pid] = (sumAntiguo[pid] || 0) + (q * pesoDoc);
                            weightAntiguo[pid] = (weightAntiguo[pid] || 0) + pesoDoc;
                            countAntiguo[pid] = (countAntiguo[pid] || 0) + 1;
                        }
                    }
                }
            });

            // Factor de contención estacional preventiva de otoño (-30%)
            // Solo se aplica preventivamente sobre datos antiguos de verano cuando NO hay datos recientes
            const FACTOR_TRANSICION_OTONO = 0.70;

            const todosPids = new Set([...Object.keys(weightReciente), ...Object.keys(weightAntiguo)]);

            todosPids.forEach(pid => {
                const wReciente = weightReciente[pid] || 0;
                const wAntiguo = weightAntiguo[pid] || 0;
                const cReciente = countReciente[pid] || 0;

                let mediaFinal = 0;
                let tipoOrigen = "";
                let tooltip = "";

                if (wReciente > 0 && cReciente >= 2) {
                    // Si ya hay 2 o más pedidos en las últimas 2 semanas frías/lluviosas,
                    // replicamos directamente esas semanas SIN aplicar descuento extra
                    mediaFinal = sumReciente[pid] / wReciente;
                    tipoOrigen = "Ideal reciente";
                    tooltip = `Replicando últimas 2 semanas (${mediaFinal.toFixed(1)})`;
                } else if (wReciente > 0 && wAntiguo > 0) {
                    // Transición adaptativa: 1 pedido reciente y datos antiguos
                    const mediaRec = sumReciente[pid] / wReciente;
                    const mediaAnt = (sumAntiguo[pid] / wAntiguo) * FACTOR_TRANSICION_OTONO;
                    // Prioridad 75% a la semana reciente fría y 25% al histórico corregido
                    mediaFinal = (mediaRec * 0.75) + (mediaAnt * 0.25);
                    tipoOrigen = "Ideal adaptado";
                    tooltip = `Adaptado: reciente (${mediaRec.toFixed(1)}) + histórico corregido (${mediaAnt.toFixed(1)})`;
                } else if (wReciente > 0) {
                    // Solo 1 pedido reciente
                    mediaFinal = sumReciente[pid] / wReciente;
                    tipoOrigen = "Ideal reciente";
                    tooltip = `Basado en última semana (${mediaFinal.toFixed(1)})`;
                } else if (wAntiguo > 0) {
                    // Sin pedidos en las últimas 2 semanas: datos de verano
                    // Aplicamos factor preventivo de otoño (-30%) para evitar sobrestock
                    mediaFinal = (sumAntiguo[pid] / wAntiguo) * FACTOR_TRANSICION_OTONO;
                    tipoOrigen = "Ideal temporada (-30%)";
                    tooltip = `Estimación preventiva cambio temporada (-30%): ${mediaFinal.toFixed(1)}`;
                }

                // Redondeo prudente para evitar sobrestock en cambio estacional
                let valorSugerido = 0;
                if (mediaFinal <= 0.3) {
                    valorSugerido = 0;
                } else if (mediaFinal < 1) {
                    valorSugerido = 1;
                } else {
                    valorSugerido = Math.floor(mediaFinal + 0.35);
                }

                suggestions[pid] = valorSugerido > 0 ? valorSugerido : null;
                idealStocks[pid] = valorSugerido > 0 ? valorSugerido : 0;
                idealLabels[pid] = `${tipoOrigen}: ${valorSugerido}`;

                // Si ya había inventario puesto, recalcular necesidad al vuelo
                if (inventoryCounts[pid] !== undefined) {
                    const stockTengo = inventoryCounts[pid];
                    const necesidad = Math.max(0, (idealStocks[pid] || 0) - stockTengo);
                    if (necesidad > 0) cart[pid] = parseFloat(necesidad.toFixed(2));
                    else delete cart[pid];

                    const needBadge = document.getElementById(`need_badge_${pid}`);
                    if (needBadge) {
                        needBadge.innerText = cart[pid] || 0;
                        if ((cart[pid] || 0) > 0) needBadge.classList.add('active');
                        else needBadge.classList.remove('active');
                    }
                }

                // Actualizar botón sugerencia en modo directo
                const sugSlot = document.getElementById(`sug_${pid}`);
                if (sugSlot && suggestions[pid] > 0) {
                    sugSlot.innerHTML = `<button class="v8-btn-sug" onclick="v8_setQty('${pid}', ${suggestions[pid]})" title="${tooltip}">${suggestions[pid]}</button>`;
                }

                // Actualizar badge ideal en modo inventario
                const idealLbl = document.getElementById(`ideal_lbl_${pid}`);
                if (idealLbl) {
                    idealLbl.innerText = `${tipoOrigen}: ${valorSugerido}`;
                }
            });

            v8_actualizarValoresEnTabla();
            // Aplicar capa de consumo real Ágora y enfriamiento de cadencia (facturas 6m)
            allProducts.forEach(p => {
                const pid = p.id;
                const ins = agoraInsights ? agoraInsights[pid] : null;
                if (!ins) return;

                let sugFinal = suggestions[pid] || 0;
                let idealFinal = idealStocks[pid] || 0;
                let lblFinal = idealLabels[pid] || '';
                let tooltip = '';

                if (ins.tipo === 'agora' && !ins.sinFactorEnvase) {
                    sugFinal = ins.sugeridoEnvases > 0 ? ins.sugeridoEnvases : 0;
                    idealFinal = ins.idealEnvases;
                    lblFinal = `Ideal Ágora (${ins.diasProxCompra}d): ${idealFinal}`;
                    tooltip = `7d: ${ins.qty7dEnv} | 14d: ${ins.qty14dEnv}` + (ins.desdeUltimoEnv !== null ? ` | Desde último: ${ins.desdeUltimoEnv}` : '');
                } else if ((ins.tipo === 'cadencia' || ins.sinFactorEnvase) && ins.enEnfriamiento) {
                    sugFinal = 0;
                    idealFinal = 0;
                    lblFinal = `Comprado hace ${ins.diasDesdeUltima}d (dura ~${Math.round(ins.cadenciaDias)}d)`;
                    tooltip = lblFinal;
                } else {
                    return;
                }

                suggestions[pid] = sugFinal > 0 ? sugFinal : null;
                idealStocks[pid] = idealFinal;
                idealLabels[pid] = lblFinal;

                if (inventoryCounts[pid] !== undefined) {
                    const stockTengo = inventoryCounts[pid];
                    const necesidad = Math.max(0, idealFinal - stockTengo);
                    if (necesidad > 0) cart[pid] = parseFloat(necesidad.toFixed(2));
                    else delete cart[pid];

                    const needBadge = document.getElementById(`need_badge_${pid}`);
                    if (needBadge) {
                        needBadge.innerText = cart[pid] || 0;
                        if ((cart[pid] || 0) > 0) needBadge.classList.add('active');
                        else needBadge.classList.remove('active');
                    }
                }

                const sugSlot = document.getElementById(`sug_${pid}`);
                if (sugSlot) {
                    if (suggestions[pid] > 0 && !p.esManual) {
                        sugSlot.innerHTML = `<button class="v8-btn-sug" onclick="v8_setQty('${pid}', ${suggestions[pid]})" title="${tooltip}">${suggestions[pid]}</button>`;
                    } else {
                        sugSlot.innerHTML = '';
                    }
                }

                const idealLbl = document.getElementById(`ideal_lbl_${pid}`);
                if (idealLbl) idealLbl.innerText = lblFinal;
            });

            if (Object.keys(agoraInsights || {}).length > 0 && !(document.activeElement && document.activeElement.tagName === 'INPUT')) {
                v8_renderTabla();
            } else {
                v8_actualizarValoresEnTabla();
            }
            v8_cargarSugerenciaGestionRail(currentProv, snapHist.docs || []);
        }).catch(e => { console.warn("Error en cálculo adaptativo de sugerencias:", e); });
}

function v8_compartir(metodo, textoPrecalculado = null) {
    haptic();
    if (!textoPrecalculado && Object.keys(cart).length === 0) return alert("El pedido está vacío.");
    const texto = textoPrecalculado || v8_generarTextoResumen();

    if (metodo === 'whatsapp') {
        const storageKey = `rail_contact_wa_${currentProv}`;
        let phone = localStorage.getItem(storageKey);
        if (!phone) {
            phone = prompt(`📱 Introduce el teléfono de ${currentProv} (con prefijo 34):`, "34");
            if (!phone) return;
            localStorage.setItem(storageKey, phone.replace(/\D/g, ''));
        }
        const url = `https://wa.me/${phone}?text=${encodeURIComponent(texto)}`;
        window.location.href = url;
    }
    else if (metodo === 'email') {
        if (currentProv.toLowerCase().includes("reyes") && currentProv.toLowerCase().includes("magos")) {
            const subject = `PEDIDO DE: ${userName.toUpperCase()} - ${currentProv}`;
            const url = `mailto:bodegareyesmagos@hotmail.com?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(texto)}`;
            window.location.href = url;
            return;
        }

        const storageKey = `rail_contact_mail_${currentProv}`;
        let email = localStorage.getItem(storageKey);
        if (!email) {
            email = prompt(`📧 Introduce el email de ${currentProv}:`, "");
            if (!email) return;
            localStorage.setItem(storageKey, email.trim());
        }
        const subject = `Pedido ${currentProv} - ${userName}`;
        const url = `mailto:${email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(texto)}`;
        window.location.href = url;
    }
}

function guardarPedidoFinal() {
    haptic();
    const itemsPropios = {};
    const itemsRestantes = {};
    for (const [pid, qty] of Object.entries(cart)) {
        if (parseFloat(qty) > 0) {
            if (v8_esProductoVisibleParaUsuario(pid)) {
                itemsPropios[pid] = qty;
            } else {
                itemsRestantes[pid] = qty;
            }
        }
    }
    if (Object.keys(itemsPropios).length === 0) {
        showToast("⚠️ El pedido está vacío", "warning");
        return Promise.resolve(false);
    }

    const notasPropias = {};
    const notasRestantes = {};
    for (const [pid, nota] of Object.entries(cartNotes || {})) {
        if (v8_esProductoVisibleParaUsuario(pid)) {
            notasPropias[pid] = nota;
        } else {
            notasRestantes[pid] = nota;
        }
    }

    const btn = document.getElementById('v8-send-btn');
    const origHtml = btn ? btn.innerHTML : '';
    if (btn) {
        btn.innerText = "Guardando...";
        btn.disabled = true;
    }
    const ahora = new Date();
    const d = ahora.toISOString().split('T')[0];
    const pad2 = (n) => String(n).padStart(2, '0');
    const hhmmss = `${pad2(ahora.getHours())}${pad2(ahora.getMinutes())}${pad2(ahora.getSeconds())}`;
    const rnd = Math.random().toString(36).slice(2, 6);
    const id = `${d}_${hhmmss}_${currentProv.replace(/[^a-zA-Z0-9]/g, '')}_${userName.replace(/[^a-zA-Z0-9]/g, '')}_${rnd}`;

    // Metadatos de fecha y estacionalidad para análisis inteligente futuro
    const diasSemana = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
    const meses = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
    const diaNum = ahora.getDay() === 0 ? 7 : ahora.getDay();
    const mesNum = ahora.getMonth() + 1;

    // Cálculo de semana ISO del año (1-53)
    const dUTC = new Date(Date.UTC(ahora.getFullYear(), ahora.getMonth(), ahora.getDate()));
    const dayOfWeek = dUTC.getUTCDay() || 7;
    dUTC.setUTCDate(dUTC.getUTCDate() + 4 - dayOfWeek);
    const startOfYear = new Date(Date.UTC(dUTC.getUTCFullYear(), 0, 1));
    const semanaAnio = Math.ceil((((dUTC - startOfYear) / 86400000) + 1) / 7);

    // Temporada
    let temporada = "invierno";
    if (mesNum >= 3 && mesNum <= 5) temporada = "primavera";
    else if (mesNum >= 6 && mesNum <= 8) temporada = "verano";
    else if (mesNum >= 9 && mesNum <= 11) temporada = "otoño";

    // Instantánea descriptiva de los productos para que el histórico sea autónomo y permanente
    const snapshotItems = {};
    for (const [pid, qty] of Object.entries(itemsPropios)) {
        if (qty > 0) {
            if (pid.startsWith("manual_")) {
                snapshotItems[pid] = {
                    nombre: v8_getNombreManual(pid),
                    unidad: "ud",
                    categoria: "Manual",
                    cantidad: qty
                };
            } else {
                const p = allProducts.find(x => x.id === pid);
                snapshotItems[pid] = {
                    nombre: p ? p.nombre : pid,
                    unidad: p && p.unidad ? p.unidad : "ud",
                    categoria: p && p.categoria ? p.categoria : "General",
                    cantidad: qty
                };
            }
        }
    }

    const blindSnapshot = { ...blindCounts };
    const cartSnapshot = { ...itemsPropios };

    return db.collection("pedidos").doc(id).set({
        id_unico: id,
        usuario: userName,
        email: currentUser,
        proveedor: currentProv,
        fecha: firebase.firestore.FieldValue.serverTimestamp(),
        fecha_corta: d,
        dia_semana: diasSemana[ahora.getDay()],
        dia_semana_num: diaNum,
        semana_anio: semanaAnio,
        mes: mesNum,
        mes_nombre: meses[ahora.getMonth()],
        anio: ahora.getFullYear(),
        temporada: temporada,
        ciclo: (ahora.getDay() === 4 || ahora.getDay() === 5 || ahora.getDay() === 6 || ahora.getDay() === 0) ? 'finde' : 'semana',
        es_fin_de_semana: (ahora.getDay() === 4 || ahora.getDay() === 5 || ahora.getDay() === 6 || ahora.getDay() === 0),
        total_items: Object.keys(itemsPropios).length,
        items_detalle: snapshotItems,
        estado: "enviado",
        items: itemsPropios,
        notas: notasPropias
    }).then(() => {
        // Registrar conteos ciegos realizados en la colección conteos_stock
        const blindEntries = Object.entries(blindSnapshot).filter(([, v]) => v !== undefined && v !== "" && !isNaN(parseFloat(v)));
        if (blindEntries.length > 0) {
            blindEntries.forEach(([pid, stockContadoRaw]) => {
                const p = allProducts.find(x => x.id === pid);
                const grLinea = (gestionRailSug && gestionRailSug.mapById) ? gestionRailSug.mapById[pid] : null;
                const stockContado = Number(parseFloat(stockContadoRaw).toFixed(2));
                const stockTeorico = (grLinea && grLinea.existencias !== undefined && grLinea.existencias !== null)
                    ? Number(parseFloat(grLinea.existencias).toFixed(2))
                    : null;
                const diferencia = stockTeorico !== null ? Number((stockContado - stockTeorico).toFixed(2)) : null;
                const cantidadPedida = Number(parseFloat(cartSnapshot[pid] || 0).toFixed(2));

                db.collection("conteos_stock").add({
                    fecha: firebase.firestore.FieldValue.serverTimestamp(),
                    fecha_corta: d,
                    proveedor: currentProv,
                    producto_id: pid,
                    producto_nombre: p ? p.nombre : pid,
                    stock_contado: stockContado,
                    stock_teorico_sistema: stockTeorico,
                    diferencia: diferencia,
                    cantidad_pedida: cantidadPedida,
                    usuario: userName,
                    email: currentUser
                }).catch(err => console.warn("Aviso guardando conteo ciego:", err));
            });
        }

        // Cancelar cualquier escritura pendiente del borrador
        if (writeDebounceTimer) {
            clearTimeout(writeDebounceTimer);
            writeDebounceTimer = null;
        }

        // Resetear carrito, notas y conteos en memoria
        cart = { ...itemsRestantes };
        cartNotes = { ...notasRestantes };
        inventoryCounts = {};
        blindCounts = {};

        // Vaciar inmediatamente borradores/{proveedor} en Firestore
        if (currentProv) {
            db.collection("borradores").doc(currentProv).set({
                items: itemsRestantes,
                notas: notasRestantes,
                revisadoPorUsuario: false,
                lastUpdate: firebase.firestore.FieldValue.serverTimestamp(),
                user: userName
            }, { merge: true }).catch(err => console.warn("Aviso vaciando borrador tras envío:", err));
        }

        // Refrescar UI a 0 ítems
        v8_renderTabla();
        v8_actualizarDockSummary();

        haptic('success');
        if (!navigator.onLine) {
            showToast("📴 Guardado OFFLINE. Se subirá al recuperar conexión.", "info", 4000);
        } else {
            showToast("✅ Pedido guardado en Historial y borrador vaciado", "success", 3500);
        }
        if (btn) {
            btn.innerHTML = '<span>¡Guardado!</span>';
            setTimeout(() => {
                btn.innerHTML = origHtml || '<span>Confirmar lista</span><span class="material-icons-round" style="font-size:18px;">check_circle</span>';
                btn.disabled = Object.entries(cart).filter(([pid, q]) => parseFloat(q) > 0 && v8_esProductoVisibleParaUsuario(pid)).length === 0;
            }, 1800);
        }
        return true;
    }).catch(e => {
        haptic('error');
        showToast("❌ Error al guardar: " + e.message, "error", 4000);
        if (btn) {
            btn.innerHTML = origHtml || '<span>Confirmar lista</span><span class="material-icons-round" style="font-size:18px;">check_circle</span>';
            btn.disabled = false;
        }
        return false;
    });
}

function v8_generarTextoResumen(pedidoData = null) {
    const items = pedidoData ? pedidoData.items : cart;
    const notes = pedidoData ? pedidoData.notas : cartNotes;
    const prov = pedidoData ? pedidoData.proveedor : currentProv;
    const user = pedidoData ? pedidoData.usuario : userName;

    let dateStr = "";
    if (pedidoData && pedidoData.fecha) {
        try { dateStr = pedidoData.fecha.toDate().toLocaleDateString("es-ES", { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); } catch (e) { }
    } else {
        dateStr = new Date().toLocaleDateString("es-ES", { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    }

    let t = `📝 PEDIDO ${prov}\n`;
    t += `👤 ${user} | 📅 ${dateStr}\n`;
    t += `--------------------------------\n`;

    const lineas = [];
    const manuales = [];

    // Preparamos el catálogo de nombres para búsqueda rápida
    // (Esto ayuda si allProducts no tiene el dato pero podemos deducirlo)
    const productMap = {};
    if (allProducts && allProducts.length > 0) {
        allProducts.forEach(p => productMap[p.id] = p.nombre);
    }

    for (const [pid, qty] of Object.entries(items)) {
        if (!pedidoData && !v8_esProductoVisibleParaUsuario(pid)) continue;
        if (qty > 0) {
            if (pid.startsWith("manual_")) {
                const nombre = v8_getNombreManual(pid);
                const nota = notes && notes[pid] ? ` (👀 ${notes[pid]})` : "";
                manuales.push({ nombre, qty, unidad: "ud", nota });
            } else {
                // INTENTO DE BUSCAR NOMBRE REAL
                let nombre = pid; // Valor por defecto: el ID

                // 1. Buscamos en la lista cargada actualmente
                if (productMap[pid]) {
                    nombre = productMap[pid];
                }
                // 2. Si es el Lector y tenemos datos cargados ahí
                else if (v9_currentData && v9_currentData.catalogoNombres && v9_currentData.catalogoNombres[pid]) {
                    nombre = v9_currentData.catalogoNombres[pid];
                }

                // Recuperamos unidad y nota
                const pObj = allProducts.find(x => x.id === pid);
                const unidad = pObj ? (pObj.unidad || "") : "";
                const nombreFmt = /\b1\s*l\b/i.test(unidad) ? nombre.replace(/\s+litro$/i, "") : nombre;
                const nota = notes && notes[pid] ? ` (👀 ${notes[pid]})` : "";

                lineas.push({ nombre: nombreFmt, qty, unidad, nota });
            }
        }
    }

    if (manuales.length > 0) {
        t += `--- EXTRAS MANUALES ---\n`;
        manuales.forEach(l => { t += `▪️ ${l.qty} ${l.unidad} - ${l.nombre}${l.nota}\n`; });
        t += `\n`;
    }

    lineas.sort((a, b) => a.nombre.localeCompare(b.nombre));
    lineas.forEach(l => { t += `▪️ ${l.qty} ${l.unidad} - ${l.nombre}${l.nota}\n`; });
    t += `--------------------------------`;
    if (prov === 'Reyes magos') {
        t += `\n⚠️ NOTA: Todas las botellas son formato 1 LITRO salvo las indicadas en 0,70 L.`;
    }
    return t;
}

// --- HISTORIAL & MODALES ---

function v8_historialSimple() {
    haptic();
    console.log("📜 Abriendo historial para:", currentProv);
    document.getElementById("historialProvName").innerText = currentProv;
    const listContent = document.getElementById("historialListContent");
    listContent.innerHTML = "<div style='text-align:center;padding:10px;color:#999'>Cargando...</div>";

    // USAR CLASE ACTIVE
    const modalHist = document.getElementById("modalHistorialSimple");
    if (modalHist) {
        modalHist.style.display = "";
        modalHist.classList.add("active");
    }

    db.collection("pedidos")
        .where("proveedor", "==", currentProv)
        .orderBy("fecha", "desc") // Sort by date descending
        .limit(30) // Increased limit
        .get()
        .then(snap => {
            console.log("📜 Docs encontrados:", snap.size);
            if (snap.empty) {
                listContent.innerHTML = "<div style='text-align:center;padding:20px;color:#999'>No hay historial reciente para este proveedor.</div>";
                return;
            }

            let pedidos = [];
            snap.forEach(doc => pedidos.push(doc.data()));
            console.log("📜 Datos raw:", pedidos);

            // Filter out 'deleted' orders if you only want to show sent ones,
            // or keep them but style different. The user said "historial del pedido... no funciona".
            // If they want to see valid orders, we should typically filter.
            // But let's keep visual indication if it was deleted/cancelled.
            // Actually, the previous code filtered them out: pedidos = pedidos.filter(p => p.estado !== 'borrado');
            // But if all 20 were deleted, it showed nothing.

            // Let's SHOW them but mark as deleted, so the user knows "ah, it's there but cancelled".
            // OR if strictly requested "no works", maybe they want to see the active ones.
            // Let's filter but fetch more to ensure we find active ones.

            const validPedidos = pedidos.filter(p => p.estado !== 'borrado');

            if (validPedidos.length === 0) {
                listContent.innerHTML = "<div style='text-align:center;padding:20px;color:#999'>Se encontraron pedidos pero todos están cancelados/borrados.</div>";
                return;
            }

            let html = "";
            window.tempPedidosHistorial = validPedidos;

            validPedidos.forEach((d, index) => {
                let fechaStr = "Fecha desconocida";
                try {
                    if (d.fecha && d.fecha.toDate) {
                        fechaStr = d.fecha.toDate().toLocaleDateString("es-ES", { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
                    }
                } catch (e) { }

                const itemsCount = d.items ? Object.keys(d.items).length : 0;

                html += `
             <div class="hist-item-simple">
                 <div class="hist-item-content" onclick="v8_verDetalleHistorial(${index})">
                     <div>${fechaStr}</div>
                     <span>👤 ${d.usuario} - ${itemsCount} productos</span>
                 </div>
                 <div class="hist-delete-btn" onclick="event.stopPropagation(); v8_eliminarPedidoHistorial('${d.id_unico}')">
                    <span class="material-icons-round">delete</span>
                 </div>
             </div>`;
            });

            listContent.innerHTML = html;
        })
        .catch(err => {
            console.error(err);
            listContent.innerHTML = `<div style='text-align:center;padding:20px;color:red'>
              Error cargando historial.<br><small>Posible falta de índice en Firebase. Revisa la consola.</small>
          </div>`;
        });
}

function v8_eliminarPedidoHistorial(idPedido, esDashboard = false) {
    haptic();
    if (userRole !== 'admin') {
        alert("Solo los administradores pueden eliminar pedidos ya enviados.");
        return;
    }
    if (!confirm("¿Borrar definitivamente este pedido del historial?\n\n(Desaparecerá de la lista)")) return;

    db.collection("pedidos").doc(idPedido).delete().then(() => {
        if (esDashboard) v8_cargarDashboardHistorial();
        else v8_historialSimple();
    }).catch(err => {
        alert("Error al borrar: " + err.message);
    });
}

async function v8_mostrarModalDetalle(pedido) {
    currentHistoryPedido = pedido;

    const modalHist = document.getElementById("modalHistorialSimple");
    const modalDet = document.getElementById("modalDetallePedido");

    if (modalHist) {
        modalHist.style.display = "";
        modalHist.classList.remove("active");
    }
    if (modalDet) {
        modalDet.style.display = "";
        modalDet.classList.add("active");
    }

    let fechaStr = "";
    try { fechaStr = pedido.fecha.toDate().toLocaleDateString("es-ES", { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); } catch (e) { }

    document.getElementById("detalleTitulo").innerText = `${pedido.proveedor} (${fechaStr})`;
    document.getElementById("detallePedidoContent").innerHTML = "<div style='text-align:center;padding:20px'>Buscando nombres reales...</div>";

    let catalogoMap = {};

    if (currentProv === pedido.proveedor && allProducts.length > 0) {
        allProducts.forEach(p => catalogoMap[p.id] = p.nombre);
    } else {
        try {
            const snap = await db.collection("proveedores").doc(pedido.proveedor).collection("productos").get();
            snap.forEach(doc => {
                catalogoMap[doc.id] = doc.data().nombre;
            });
        } catch (e) { console.log("Error cargando catálogo auxiliar", e); }
    }

    renderDetalleConNombres(pedido, catalogoMap);
}

function renderDetalleConNombres(pedido, catalogoMap) {
    let itemsHtml = `<div style="padding:5px; color:#555; font-family:'Inter',sans-serif">`;
    itemsHtml += `<div style="margin-bottom:10px; font-weight:700; color:#333; font-size:15px">👤 ${pedido.usuario}</div>`;

    const items = pedido.items || {};
    const notes = pedido.notas || {};
    const lineas = [];

    for (const [pid, qty] of Object.entries(items)) {
        if (qty > 0) {
            let nombre = catalogoMap[pid] || pid;
            let unidad = "";
            let nota = notes[pid] || "";

            if (pid.startsWith("manual_")) {
                nombre = v8_getNombreManual(pid);
                unidad = "ud";
            }

            lineas.push({ nombre, qty, unidad, nota });
        }
    }

    lineas.sort((a, b) => a.nombre.localeCompare(b.nombre));

    lineas.forEach(l => {
        let noteBlock = "";
        if (l.nota) noteBlock = `<div style="margin-top:2px; font-size:12px; color:#007bff; font-weight:600">📝 ${l.nota}</div>`;

        itemsHtml += `
        <div style="padding:8px 0; border-bottom:1px solid #eee; font-size:14px">
            <div style="display:flex; justify-content:space-between">
                <span>${l.nombre}</span>
                <strong style="color:#007bff; margin-left:10px; white-space:nowrap">${l.qty} ${l.unidad}</strong>
            </div>
            ${noteBlock}
        </div>`;
    });

    itemsHtml += `</div>`;
    document.getElementById("detallePedidoContent").innerHTML = itemsHtml;
}

function v8_verDetalleHistorial(index) {
    const pedido = window.tempPedidosHistorial[index];
    if (!pedido) return;
    v8_mostrarModalDetalle(pedido);
}

function v8_copiarTextoHistorial() {
    if (!currentHistoryPedido) return;
    const texto = v8_generarTextoResumen(currentHistoryPedido);
    navigator.clipboard.writeText(texto).then(() => {
        showToast("📋 Texto copiado al portapapeles", "success");
    }).catch(err => {
        showToast("No se pudo copiar automáticamente", "error");
    });
}

// --- MODO LECTOR (VISUAL) ---
let v9_providerSources = {};

function v9_getChecksKey(sourceId) {
    return `lector_checks_${sourceId || currentLectorProv || 'default'}`;
}

function v9_getFechaDiaActual() {
    return new Date().toISOString().slice(0, 10);
}

function v9_getProdCheckKey(prov, fechaDia, prodId) {
    return `lector_check_${prov}_${fechaDia}_${prodId}`;
}

function v9_loadCheckedIdsForItems(prov, fechaDia, prodIds, legacySourceId = null) {
    v9_checkedIds.clear();
    if (!prov || !fechaDia) return;
    try {
        if (legacySourceId) {
            const raw = localStorage.getItem(v9_getChecksKey(legacySourceId));
            if (raw) {
                const arr = JSON.parse(raw);
                if (Array.isArray(arr)) arr.forEach(id => v9_checkedIds.add(id));
            }
        }
        (prodIds || []).forEach(pid => {
            if (localStorage.getItem(v9_getProdCheckKey(prov, fechaDia, pid)) === '1') {
                v9_checkedIds.add(pid);
            }
        });
    } catch (e) { }
}

function v9_clearChecksForProviderDay(prov, fechaDia, prodIds = []) {
    if (!prov || !fechaDia) return;
    try {
        const prefix = `lector_check_${prov}_${fechaDia}_`;
        const toRemove = new Set();
        for (let i = 0; i < localStorage.length; i++) {
            const k = localStorage.key(i);
            if (k && k.startsWith(prefix)) toRemove.add(k);
        }
        (prodIds || []).forEach(pid => toRemove.add(v9_getProdCheckKey(prov, fechaDia, pid)));
        toRemove.forEach(k => localStorage.removeItem(k));
    } catch (e) { }
}

function v9_getDismissedOrders() {
    try {
        const raw = localStorage.getItem('lector_dismissed_orders');
        const arr = raw ? JSON.parse(raw) : [];
        return new Set(Array.isArray(arr) ? arr : []);
    } catch (e) {
        return new Set();
    }
}

function v9_dismissOrders(orderIds) {
    const list = Array.isArray(orderIds) ? orderIds : [orderIds];
    const valid = list.filter(Boolean);
    if (valid.length === 0) return;
    try {
        const set = v9_getDismissedOrders();
        valid.forEach(id => set.add(id));
        const arr = [...set].slice(-100);
        localStorage.setItem('lector_dismissed_orders', JSON.stringify(arr));
    } catch (e) { }
}

function v9_formatHoraCorta(fechaField) {
    try {
        let dt = null;
        if (fechaField && typeof fechaField.toDate === 'function') dt = fechaField.toDate();
        else if (fechaField) dt = new Date(fechaField);
        if (dt && !isNaN(dt.getTime())) {
            return dt.toLocaleTimeString("es-ES", { hour: '2-digit', minute: '2-digit' });
        }
    } catch (e) { }
    return '';
}

function v9_formatFechaCorta(fechaField, fechaCortaStr) {
    try {
        let dt = null;
        if (fechaField && typeof fechaField.toDate === 'function') dt = fechaField.toDate();
        else if (fechaField) dt = new Date(fechaField);
        else if (fechaCortaStr) dt = new Date(fechaCortaStr + 'T12:00:00');
        if (dt && !isNaN(dt.getTime())) {
            return dt.toLocaleDateString("es-ES", { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
        }
    } catch (e) { }
    return fechaCortaStr || '';
}

function v9_getFechaMs(d) {
    if (!d) return 0;
    if (d.fecha && typeof d.fecha.toMillis === 'function') return d.fecha.toMillis();
    if (d.fecha && typeof d.fecha.toDate === 'function') return d.fecha.toDate().getTime();
    if (d.fecha) {
        const t = new Date(d.fecha).getTime();
        if (!isNaN(t)) return t;
    }
    if (d.fecha_corta) {
        const t = new Date(d.fecha_corta + 'T12:00:00').getTime();
        if (!isNaN(t)) return t;
    }
    return 0;
}

function initV9_VisualMode() {
    document.getElementById('app-mode-visual').classList.remove('hidden');

    // Alertas de festivos a 7 días vista en lector
    renderHolidayAlerts('holiday-alerts-lector');

    // Carga borradores activos y últimos pedidos enviados (48h)
    v9_cargarProveedoresResumen();
}

function v9_toggleSortMode() {
    haptic();
    const btn = document.getElementById('v9-sort-icon');
    if (v9_sortMode === 'category') {
        v9_sortMode = 'alpha';
        if (btn) {
            btn.innerText = 'sort_by_alpha';
            btn.title = 'Orden actual: Alfabético (clic para ordenar por categorías)';
        }
        showToast("Orden: Alfabético", "info");
    } else {
        v9_sortMode = 'category';
        if (btn) {
            btn.innerText = 'category';
            btn.title = 'Orden actual: Categorías (clic para ordenar alfabéticamente)';
        }
        showToast("Orden: Por Categorías", "info");
    }
    v9_renderListaLector();
}

async function v9_userCanSeeItems(provId, activePids) {
    if (userRole === 'admin') return true;
    if (activePids.some(k => k.startsWith("manual_"))) return true;
    try {
        const normalize = (s) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
        const allowedNames = (userAllowedNames && userAllowedNames.length > 0) ? userAllowedNames : [userName];
        const snapProds = await db.collection("proveedores").doc(provId).collection("productos").get();
        let hasOwn = false;
        snapProds.forEach(pDoc => {
            if (activePids.includes(pDoc.id)) {
                const pData = pDoc.data();
                const pResp = pData.responsable ? pData.responsable.trim() : "Todos";
                if (pResp === "Todos" || allowedNames.some(name => normalize(pResp).includes(normalize(name)))) {
                    hasOwn = true;
                }
            }
        });
        return hasOwn;
    } catch (err) {
        console.error(`Error al filtrar productos de ${provId}:`, err);
        return false;
    }
}

async function v9_cargarProveedoresResumen() {
    const cont = document.getElementById("v9-prov-list");
    cont.innerHTML = "<div style='text-align:center;padding:20px'>Buscando pedidos...</div>";

    const DEFAULT_LECTOR_PROVS = ["Chinos", "Inde", "Vecino", "Mercadona", "Mercamadrid", "Supeco", "Makro"];
    const VENTANA_48H_MS = 48 * 60 * 60 * 1000;
    const ahoraMs = Date.now();
    const dismissedOrders = v9_getDismissedOrders();
    v9_providerSources = {};

    try {
        const [snapProvsConfig, snapBorradores, snapPedidos] = await Promise.all([
            db.collection("proveedores").get(),
            db.collection("borradores").get(),
            db.collection("pedidos").orderBy("fecha", "desc").limit(40).get()
        ]);

        const lectorProvsSet = new Set();
        snapProvsConfig.forEach(pDoc => {
            const pData = pDoc.data();
            if (pData.enLector === true || (pData.enLector === undefined && DEFAULT_LECTOR_PROVS.includes(pDoc.id))) {
                lectorProvsSet.add(pDoc.id);
            }
        });

        // 1. Borradores activos (lista en curso con artículos > 0)
        for (const doc of snapBorradores.docs) {
            if (!lectorProvsSet.has(doc.id)) continue;
            const data = doc.data() || {};
            const items = data.items || {};
            const activePids = Object.keys(items).filter(k => parseFloat(items[k]) > 0);
            if (activePids.length === 0) continue;

            if (await v9_userCanSeeItems(doc.id, activePids)) {
                const key = `borrador::${doc.id}`;
                const autor = data.user ? String(data.user).trim() : '';
                v9_providerSources[key] = {
                    key,
                    proveedor: doc.id,
                    sourceType: 'borrador',
                    sourceId: `borrador_${doc.id}`,
                    sourceLabel: autor ? `En curso (${autor})` : 'En curso',
                    count: activePids.length,
                    data
                };
            }
        }

        // 2. Agrupar virtualmente por proveedor TODOS los pedidos confirmados de las últimas 48h (sin alterar Firestore)
        const groupedConfirmed = {};
        for (const pDoc of snapPedidos.docs) {
            const d = pDoc.data() || {};
            if (d.estado === 'borrado') continue;
            const prov = d.proveedor;
            if (!prov || !lectorProvsSet.has(prov)) continue;
            if (dismissedOrders.has(pDoc.id)) continue;

            const fechaMs = v9_getFechaMs(d);
            if (!fechaMs || (ahoraMs - fechaMs) > VENTANA_48H_MS) continue;

            const items = d.items || {};
            const activePids = Object.keys(items).filter(k => parseFloat(items[k]) > 0);
            if (activePids.length === 0) continue;

            if (await v9_userCanSeeItems(prov, activePids)) {
                if (!groupedConfirmed[prov]) groupedConfirmed[prov] = [];
                groupedConfirmed[prov].push({
                    id: pDoc.id,
                    fechaMs,
                    fecha: d.fecha,
                    fecha_corta: d.fecha_corta,
                    horaTxt: v9_formatHoraCorta(d.fecha),
                    usuario: d.usuario ? String(d.usuario).trim() : '',
                    items,
                    notas: d.notas || {}
                });
            }
        }

        const fechaDiaHoy = v9_getFechaDiaActual();
        for (const [prov, orders] of Object.entries(groupedConfirmed)) {
            // Orden cronológico ascendente para mostrar (12:38 Amina + 14:58 Roberto)
            orders.sort((a, b) => (a.fechaMs || 0) - (b.fechaMs || 0));

            const mergedItems = {};
            const mergedNotas = {};
            const itemBreakdown = {};

            orders.forEach(ord => {
                for (const [pid, rawQty] of Object.entries(ord.items || {})) {
                    const q = parseFloat(rawQty);
                    if (isNaN(q) || q <= 0) continue;
                    mergedItems[pid] = parseFloat(((mergedItems[pid] || 0) + q).toFixed(2));
                    if (!itemBreakdown[pid]) itemBreakdown[pid] = [];
                    itemBreakdown[pid].push(q);
                }
                for (const [pid, noteTxt] of Object.entries(ord.notas || {})) {
                    const cleanN = String(noteTxt || '').trim();
                    if (!cleanN) continue;
                    if (!mergedNotas[pid]) mergedNotas[pid] = cleanN;
                    else if (!mergedNotas[pid].includes(cleanN)) mergedNotas[pid] += ` / ${cleanN}`;
                }
            });

            let sourceLabel = '';
            if (orders.length === 1) {
                const o = orders[0];
                const fechaFmt = v9_formatFechaCorta(o.fecha, o.fecha_corta);
                const autorPed = o.usuario ? ` (${o.usuario})` : '';
                sourceLabel = `Confirmado${fechaFmt ? ' · ' + fechaFmt : ''}${autorPed}`;
            } else {
                const parts = orders.map(o => `${o.horaTxt || o.fecha_corta || ''} ${o.usuario || ''}`.trim());
                sourceLabel = `Confirmado · ${orders.length} pedidos (${parts.join(' + ')})`;
            }

            const key = `pedido::${prov}`;
            v9_providerSources[key] = {
                key,
                proveedor: prov,
                sourceType: 'pedido',
                sourceId: orders.length === 1 ? orders[0].id : `grupo_${prov}_${fechaDiaHoy}`,
                orderIds: orders.map(o => o.id),
                fechaDia: fechaDiaHoy,
                sourceLabel,
                fechaMs: orders[orders.length - 1].fechaMs || 0,
                count: Object.keys(mergedItems).length,
                data: {
                    items: mergedItems,
                    notas: mergedNotas,
                    _itemBreakdown: itemBreakdown
                }
            };
        }

        cont.innerHTML = "";
        const sortedKeys = Object.keys(v9_providerSources).sort((a, b) => {
            const sa = v9_providerSources[a];
            const sb = v9_providerSources[b];
            const cmpProv = sa.proveedor.localeCompare(sb.proveedor);
            if (cmpProv !== 0) return cmpProv;
            // Dentro del mismo proveedor: primero Confirmado ('pedido'), luego En curso ('borrador')
            if (sa.sourceType !== sb.sourceType) return sa.sourceType === 'pedido' ? -1 : 1;
            return 0;
        });

        if (sortedKeys.length === 0) {
            cont.innerHTML = "<div style='text-align:center;padding:24px;color:var(--text-muted)'>No hay listas activas ni pedidos confirmados en las últimas 48 h.</div>";
            return;
        }

        sortedKeys.forEach(key => {
            const src = v9_providerSources[key];
            const div = document.createElement("div");
            div.className = "v9-card";

            const safeKeyAttr = key.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
            const delTitle = src.sourceType === 'pedido'
                ? 'Ocultar lista del Lector (conserva historial)'
                : 'Vaciar lista en curso';
            const badgeColor = src.sourceType === 'pedido' ? 'var(--success-text)' : 'var(--accent-text)';
            const badgeBg = src.sourceType === 'pedido' ? 'var(--success-soft)' : 'var(--accent-soft)';

            const btnDel = `<div onclick="event.stopPropagation(); v9_borrarBorradorDirecto('${safeKeyAttr}')" title="${delTitle}" style="background:#FEF2F2; width:36px; height:36px; border-radius:50%; display:flex; align-items:center; justify-content:center; color:#DC2626; cursor:pointer"><span class="material-icons-round" style="font-size:20px">delete</span></div>`;

            div.setAttribute("onclick", `v9_abrirProveedorResumen('${safeKeyAttr}')`);

            div.innerHTML = `
               <div style="display:flex; flex-direction:column; gap:4px; min-width:0;">
                   <div style="font-weight:700; font-size:16px; color:var(--text-primary);">${escapeHtml(src.proveedor)}</div>
                   <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
                       <span style="font-size:11px; font-weight:600; color:${badgeColor}; background:${badgeBg}; padding:2px 8px; border-radius:99px;">${escapeHtml(src.sourceLabel)}</span>
                       <span style="font-size:12px; color:var(--text-muted);">${src.count} arts.</span>
                   </div>
               </div>
               <div style="display:flex; align-items:center; gap:10px; flex-shrink:0;">
                   ${btnDel}
                   <span class="material-icons-round" style="color:var(--text-muted)">chevron_right</span>
               </div>
            `;
            cont.appendChild(div);
        });
    } catch (e) {
        console.error(e);
        cont.innerHTML = "<div style='text-align:center;color:red;padding:20px'>Error cargando lista: " + e.message + "</div>";
    }
}

function v9_borrarBorradorDirecto(sourceKeyOrProv) {
    haptic();
    const src = v9_providerSources[sourceKeyOrProv];
    const provName = src ? src.proveedor : sourceKeyOrProv;

    if (src && src.sourceType === 'pedido') {
        const orderIds = (src.orderIds && src.orderIds.length > 0) ? src.orderIds : [src.sourceId];
        const msgCount = orderIds.length > 1 ? `los ${orderIds.length} pedidos confirmados` : `el pedido confirmado`;
        if (!confirm(`Ocultar de este móvil ${msgCount} de ${provName} y limpiar los tachados?\n\nEl historial en Firestore no se modificará.`)) return;
        const fechaDia = src.fechaDia || v9_getFechaDiaActual();
        v9_clearChecksForProviderDay(provName, fechaDia, Object.keys(src.data?.items || {}));
        try { localStorage.removeItem(v9_getChecksKey(src.sourceId)); } catch (e) { }
        v9_dismissOrders(orderIds);
        showToast("✅ Ocultado de este móvil (historial intacto)", "info");
        v9_cargarProveedoresResumen();
        return;
    }

    if (!confirm(`⚠️ ¿Vaciar lista en curso compartida de ${provName}?\n\nDesaparecerá para todos los usuarios.`)) return;

    db.collection("borradores").doc(provName).delete()
        .then(() => {
            v9_clearChecksForProviderDay(`borrador_${provName}`, v9_getFechaDiaActual(), Object.keys(src?.data?.items || {}));
            try { localStorage.removeItem(v9_getChecksKey(`borrador_${provName}`)); } catch (e) { }
            v9_cargarProveedoresResumen();
        })
        .catch(e => {
            console.log("Error borrando:", e);
            v9_cargarProveedoresResumen();
        });
}

async function v9_abrirProveedorResumen(sourceKeyOrProv) {
    const cachedSrc = v9_providerSources[sourceKeyOrProv] || null;
    const provName = cachedSrc ? cachedSrc.proveedor : sourceKeyOrProv;
    currentLectorProv = provName;
    document.getElementById("v9-view-provs").classList.add("hidden");
    document.getElementById("v9-view-prods").classList.remove("hidden");
    document.getElementById("v9-prov-title").innerText = provName;
    document.getElementById("v9-prod-list").innerHTML = "<div style='padding:20px;text-align:center'>Cargando detalle...</div>";
    v9_checkedIds.clear();

    const sortBtn = document.getElementById('v9-sort-icon');
    if (sortBtn) {
        sortBtn.innerText = (v9_sortMode === 'category') ? 'category' : 'sort_by_alpha';
        sortBtn.title = (v9_sortMode === 'category') ? 'Orden actual: Categorías (clic para ordenar alfabéticamente)' : 'Orden actual: Alfabético (clic para ordenar por categorías)';
    }

    try {
        let sourceType = null;
        let sourceId = null;
        let sourceLabel = '';
        let sourceData = null;

        if (cachedSrc && cachedSrc.sourceType === 'pedido') {
            // Abrir exactamente este pedido confirmado
            sourceType = 'pedido';
            sourceId = cachedSrc.sourceId;
            sourceLabel = cachedSrc.sourceLabel;
            sourceData = cachedSrc.data;
        } else if (cachedSrc && cachedSrc.sourceType === 'borrador') {
            // Refrescar el borrador en vivo desde Firestore
            const bDoc = await db.collection("borradores").doc(provName).get();
            const bd = bDoc.exists ? (bDoc.data() || {}) : (cachedSrc.data || {});
            const bItems = bd.items || {};
            if (Object.keys(bItems).some(k => parseFloat(bItems[k]) > 0)) {
                sourceType = 'borrador';
                sourceId = `borrador_${provName}`;
                const autor = bd.user ? String(bd.user).trim() : '';
                sourceLabel = autor ? `En curso (${autor})` : 'En curso';
                sourceData = bd;
            }
        } else {
            // Fallback por nombre de proveedor directo
            const bDoc = await db.collection("borradores").doc(provName).get();
            if (bDoc.exists) {
                const bd = bDoc.data() || {};
                const bItems = bd.items || {};
                if (Object.keys(bItems).some(k => parseFloat(bItems[k]) > 0)) {
                    sourceType = 'borrador';
                    sourceId = `borrador_${provName}`;
                    const autor = bd.user ? String(bd.user).trim() : '';
                    sourceLabel = autor ? `En curso (${autor})` : 'En curso';
                    sourceData = bd;
                }
            }
            if (!sourceData) {
                const pedSnap = await db.collection("pedidos").orderBy("fecha", "desc").limit(40).get();
                for (const pDoc of pedSnap.docs) {
                    const pd = pDoc.data() || {};
                    if (pd.proveedor === provName && pd.estado !== 'borrado') {
                        const pItems = pd.items || {};
                        if (Object.keys(pItems).some(k => parseFloat(pItems[k]) > 0)) {
                            sourceType = 'pedido';
                            sourceId = pDoc.id;
                            const fechaFmt = v9_formatFechaCorta(pd.fecha, pd.fecha_corta);
                            sourceLabel = `Confirmado${fechaFmt ? ' · ' + fechaFmt : ''}`;
                            sourceData = pd;
                            break;
                        }
                    }
                }
            }
        }

        if (!sourceData) {
            document.getElementById("v9-prod-list").innerHTML = "<div style='padding:24px;text-align:center;color:var(--text-muted)'>No hay borrador activo ni pedido enviado reciente para este proveedor.</div>";
            return;
        }

        v9_currentData = {
            ...sourceData,
            _sourceType: sourceType,
            _sourceId: sourceId,
            _orderIds: (cachedSrc && cachedSrc.orderIds) ? cachedSrc.orderIds : (sourceType === 'pedido' ? [sourceId] : []),
            _fechaDia: (cachedSrc && cachedSrc.fechaDia) ? cachedSrc.fechaDia : v9_getFechaDiaActual(),
            _checkScope: sourceType === 'pedido' ? provName : `borrador_${provName}`,
            _sourceLabel: sourceLabel,
            _itemBreakdown: (sourceData && sourceData._itemBreakdown) ? sourceData._itemBreakdown : {},
            catalogoNombres: {},
            catalogoCategorias: {},
            catalogoUnidades: {},
            catalogoPrecios: {},
            catalogoPesos: {},
            catalogoIvas: {},
            catalogoResponsables: {},
            catalogoProductos: {}
        };

        // Restaurar tachados persistidos por proveedor, día y producto (estables si entra otro pedido)
        v9_loadCheckedIdsForItems(v9_currentData._checkScope, v9_currentData._fechaDia, Object.keys(sourceData.items || {}), sourceId);

        try {
            const snapCat = await db.collection("proveedores").doc(provName).collection("productos").get();
            snapCat.forEach(d => {
                const data = d.data();
                v9_currentData.catalogoNombres[d.id] = data.nombre;
                v9_currentData.catalogoCategorias[d.id] = data.categoria || "General";
                v9_currentData.catalogoUnidades[d.id] = data.unidad || "";
                v9_currentData.catalogoPrecios[d.id] = data.precio || "";
                v9_currentData.catalogoPesos[d.id] = data.peso || "1";
                v9_currentData.catalogoIvas[d.id] = data.iva || 0;
                v9_currentData.catalogoResponsables[d.id] = data.responsable || "Todos";
                v9_currentData.catalogoProductos[d.id] = { id: d.id, ...data };
            });
        } catch (e) { }

        v9_renderListaLector();

    } catch (e) { document.getElementById("v9-prod-list").innerHTML = "Error: " + e.message; }
}

function v9_renderListaLector() {
    const items = v9_currentData.items || {};
    const notas = v9_currentData.notas || {};
    const catalogo = v9_currentData.catalogoNombres || {};
    const categorias = v9_currentData.catalogoCategorias || {};
    const precios = v9_currentData.catalogoPrecios || {};
    const ivas = v9_currentData.catalogoIvas || {};
    const productosMap = v9_currentData.catalogoProductos || {};

    let totalLector = 0;
    for (let k in items) {
        const qtyItem = parseFloat(items[k]) || 0;
        if (qtyItem > 0) {
            const prodObj = productosMap[k] || { precio: precios[k] };
            const pBulto = v8_getPrecioBulto(prodObj);
            if (pBulto > 0) {
                const ivaVal = parseFloat(ivas[k]) || 0;
                const pConIva = pBulto * (1 + ivaVal / 100);
                totalLector += pConIva * qtyItem;
            }
        }
    }

    const tituloDiv = document.getElementById("v9-prov-title");
    const srcLabel = v9_currentData._sourceLabel || 'Borrador sin enviar';
    const estTxt = totalLector > 0 ? ` · Est: ${totalLector.toFixed(2)} €` : '';
    tituloDiv.innerHTML = `${escapeHtml(currentLectorProv)} <div style="font-size:12px; color:var(--text-secondary); margin-top:1px; font-weight:500;">${escapeHtml(srcLabel)}<span style="color:var(--success); font-weight:700;">${estTxt}</span></div>`;

    let lista = [];

    for (let k in items) {
        if (items[k] > 0) {
            // Filtrar por responsable en el Lector
            const r = v9_currentData.catalogoResponsables ? (v9_currentData.catalogoResponsables[k] || "Todos") : "Todos";
            let isVisible = false;
            if (userRole === 'admin' || r === "Todos" || k.startsWith("manual_")) {
                isVisible = true;
            } else {
                const normalize = (s) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
                const rNorm = normalize(r);
                const allowedNames = (userAllowedNames && userAllowedNames.length > 0) ? userAllowedNames : [userName];
                if (allowedNames.some(name => rNorm.includes(normalize(name)))) isVisible = true;
            }

            if (!isVisible) continue;

            let nombreReal = catalogo[k];
            let categoriaReal = categorias[k] || "General";
            let precioReal = v9_currentData.catalogoPrecios ? v9_currentData.catalogoPrecios[k] : "";

            if (!nombreReal) {
                if (k.startsWith("manual_")) {
                    nombreReal = v8_getNombreManual(k) + " (M)";
                    categoriaReal = "Manual";
                }
                else { const parts = k.split('_'); nombreReal = parts.length > 2 ? parts.slice(2).join(' ').replace(/_/g, ' ') : k; }
            }
            const tieneNota = notas[k] ? true : false;
            const textoNota = notas[k] || "";

            lista.push({
                id: k,
                nombre: nombreReal,
                categoria: categoriaReal,
                precio: precioReal,
                cantidad: items[k],
                tieneNota: tieneNota,
                textoNota: textoNota,
                checked: v9_checkedIds.has(k)
            });
        }
    }

    lista.sort((a, b) => {
        if (a.checked !== b.checked) return a.checked ? 1 : -1;
        if (v9_sortMode === 'category') {
            const catCompare = a.categoria.localeCompare(b.categoria);
            if (catCompare !== 0) return catCompare;
        }
        return a.nombre.localeCompare(b.nombre);
    });

    let html = "";
    if (lista.length === 0) html = "<div style='text-align:center;padding:20px;color:#999'>Lista vacía.</div>";

    let lastCat = "";
    let insideGroup = false;

    lista.forEach(item => {
        if (v9_sortMode === 'category' && item.categoria !== lastCat && !item.checked) {
            if (insideGroup) {
                html += `</div>`;
            }
            const cid = item.categoria.replace(/\W/g, '_');
            html += `<div class="v8-cat-header" style="background:#eee; margin-top:10px; font-size:12px" onclick="v9_toggleCat('${cid}')">${item.categoria}</div>`;
            html += `<div id="v9-cat-grp-${cid}" style="display:block">`;
            lastCat = item.categoria;
            insideGroup = true;
        } else if (item.checked && insideGroup) {
            html += `</div>`;
            insideGroup = false;
        }

        const checkedClass = item.checked ? "checked" : "";
        const activeClass = item.checked ? "active" : "";
        const checkIcon = item.checked ? "remove_shopping_cart" : "check";

        let noteHtml = "";
        if (item.tieneNota) {
            noteHtml = `<div class="v9-alert-note" onclick="alert('NOTA: ${item.textoNota.replace(/'/g, "")}')">⚠️ LEER NOTA</div>`;
        }

        const prodObj = productosMap[item.id] || { precio: item.precio, unidad: v9_currentData.catalogoUnidades?.[item.id] || "" };
        const ivaVal = parseFloat(ivas[item.id]) || 0;
        const pBulto = v8_getPrecioBulto(prodObj);
        const unitDisplayLector = v8_formatearUnidadDisplay(prodObj.unidad, prodObj.formatoEnvase);
        const breakdownArr = v9_currentData._itemBreakdown ? v9_currentData._itemBreakdown[item.id] : null;
        const breakdownBadgeHtml = (Array.isArray(breakdownArr) && breakdownArr.length > 1)
            ? `<span style="display:inline-block; font-size:11px; font-weight:700; color:#92400E; background:#FEF3C7; padding:1px 6px; border-radius:99px; margin-left:6px; vertical-align:middle;" title="Suma de varios pedidos confirmados">${escapeHtml(breakdownArr.join(' + '))}</span>`
            : '';

        const subParts = [];
        if (unitDisplayLector) subParts.push(escapeHtml(unitDisplayLector));
        if (pBulto > 0) {
            const pFinal = (pBulto * (1 + ivaVal / 100)).toFixed(2);
            subParts.push(`<strong style="color:var(--success-text, #15803d);">${pFinal}€</strong>`);
        }
        const finalPriceHtml = subParts.length > 0
            ? `<div class="v9-prod-price-final" style="color:var(--text-secondary, #475569); font-size:12px; font-weight:500; margin-top:2px;">${subParts.join(' · ')}${breakdownBadgeHtml}</div>`
            : (breakdownBadgeHtml ? `<div style="margin-top:2px;">${breakdownBadgeHtml}</div>` : "");

        // --- CORRECCIÓN: Buscamos el nombre real en la lista global ---
        const prodReal = productosMap[item.id] || allProducts.find(p => p.id === item.id);
        const nombreMostrado = prodReal ? prodReal.nombre : (item.nombre || item.id);
        // --------------------------------------------------------------

        html += `
        <div class="v9-card-prod ${checkedClass}">
            <div class="v9-prod-left">
                <div style="display:flex; flex-direction:column;">
                    <div class="v9-prod-name">
                        ${nombreMostrado}
                    </div>
                    ${finalPriceHtml}
                    ${noteHtml}
                </div>
            </div>
            <div class="v9-prod-right">
                <div class="v9-qty-badge">${item.cantidad}</div>
                <button class="v9-check-btn ${activeClass}" onclick="v9_toggleCheck('${item.id}')">
                    <span class="material-icons-round">${checkIcon}</span>
                </button>
            </div>
        </div>`;
    });

    if (insideGroup) {
        html += `</div>`;
    }

    document.getElementById("v9-prod-list").innerHTML = html;
}

window.v9_toggleCat = function(cid) {
    if (typeof haptic === 'function') haptic('light'); else if (window.haptic) window.haptic('light');
    const el = document.getElementById(`v9-cat-grp-${cid}`);
    if (el) {
        el.style.display = (el.style.display === 'none') ? 'block' : 'none';
    }
};

function v9_toggleCheck(id) {
    haptic();
    const isNowChecked = !v9_checkedIds.has(id);
    if (isNowChecked) v9_checkedIds.add(id);
    else v9_checkedIds.delete(id);
    if (v9_currentData && v9_currentData._checkScope && v9_currentData._fechaDia) {
        try {
            const key = v9_getProdCheckKey(v9_currentData._checkScope, v9_currentData._fechaDia, id);
            if (isNowChecked) localStorage.setItem(key, '1');
            else localStorage.removeItem(key);
        } catch (e) { }
    }
    v9_renderListaLector();
}

async function v9_borrarPedidoActual() {
    haptic();
    if (!currentLectorProv) return;

    // Si es un pedido o grupo confirmado, SOLO limpia checks locales y oculta todos los orderIds en este móvil (NUNCA borra el historial)
    if (v9_currentData && v9_currentData._sourceType === 'pedido') {
        const orderIds = (v9_currentData._orderIds && v9_currentData._orderIds.length > 0)
            ? v9_currentData._orderIds
            : (v9_currentData._sourceId ? [v9_currentData._sourceId] : []);
        const msgCount = orderIds.length > 1 ? `los ${orderIds.length} pedidos confirmados` : `el pedido confirmado`;
        if (!confirm(`Ocultar de este móvil ${msgCount} de ${currentLectorProv} y limpiar tachados?\n\nEl historial en Firestore se conservará intacto.`)) return;
        try {
            v9_clearChecksForProviderDay(v9_currentData._checkScope || currentLectorProv, v9_currentData._fechaDia || v9_getFechaDiaActual(), Object.keys(v9_currentData.items || {}));
            if (v9_currentData._sourceId) {
                localStorage.removeItem(v9_getChecksKey(v9_currentData._sourceId));
            }
            v9_dismissOrders(orderIds);
            v9_checkedIds.clear();
            showToast("✅ Ocultado de este móvil (historial intacto)", "info");
            v9_volverInicio();
            v9_cargarProveedoresResumen();
        } catch (e) { alert("Error: " + e.message); }
        return;
    }

    if (!confirm(`⚠️ ¿Vaciar lista en curso compartida de ${currentLectorProv}?\n\nEsto borrará la lista para todos los usuarios.`)) return;
    try {
        await db.collection("borradores").doc(currentLectorProv).delete();
        v9_clearChecksForProviderDay(`borrador_${currentLectorProv}`, v9_currentData._fechaDia || v9_getFechaDiaActual(), Object.keys(v9_currentData.items || {}));
        try { localStorage.removeItem(v9_getChecksKey(`borrador_${currentLectorProv}`)); } catch (e) { }
        v9_checkedIds.clear();
        v9_volverInicio();
        v9_cargarProveedoresResumen();
        v8_cargarDashboardHistorial();
    } catch (e) { alert("Error: " + e.message); }
}

// ==========================================
// 📤 COMPARTIR LISTADO DE PROVEEDOR (MODO LECTOR)
// ==========================================
function v9_abrirModalCompartir() {
    haptic();
    const modal = document.getElementById('modalCompartirLector');
    if (!modal) return;

    const provNameEl = document.getElementById('compartirLectorProvName');
    if (provNameEl) provNameEl.innerText = currentLectorProv || 'Proveedor';

    const chk = document.getElementById('chk-compartir-solo-pendientes');
    if (chk) chk.checked = false;

    v9_actualizarTextoCompartirModal();
    modal.classList.add('active');
}

function cerrarModalCompartirLector() {
    const modal = document.getElementById('modalCompartirLector');
    if (modal) modal.classList.remove('active');
}

function v9_generarTextoCompartirLector(soloPendientes = false) {
    const prov = currentLectorProv || "Proveedor";
    const items = v9_currentData.items || {};
    const notas = v9_currentData.notas || {};
    const catalogo = v9_currentData.catalogoNombres || {};
    const categorias = v9_currentData.catalogoCategorias || {};
    const unidades = v9_currentData.catalogoUnidades || {};

    let lineas = [];
    for (let k in items) {
        const qty = items[k];
        if (qty > 0) {
            const isChecked = v9_checkedIds.has(k);
            if (soloPendientes && isChecked) continue;

            let nombreReal = catalogo[k];
            let catReal = categorias[k] || "General";
            let unidadReal = unidades[k] || "";

            if (!nombreReal) {
                if (k.startsWith("manual_")) {
                    nombreReal = v8_getNombreManual(k) + " (M)";
                    catReal = "Manual";
                } else {
                    const parts = k.split('_');
                    nombreReal = parts.length > 2 ? parts.slice(2).join(' ').replace(/_/g, ' ') : k;
                }
            }

            const nombreFmt = /\b1\s*l\b/i.test(unidadReal) ? nombreReal.replace(/\s+litro$/i, "") : nombreReal;
            const nota = notas[k] ? ` (Nota: ${notas[k]})` : "";
            lineas.push({
                id: k,
                nombre: nombreFmt,
                cantidad: qty,
                unidad: unidadReal,
                categoria: catReal,
                nota: nota,
                checked: isChecked
            });
        }
    }

    if (lineas.length === 0) {
        return "";
    }

    const ahora = new Date();
    const fechaStr = ahora.toLocaleDateString("es-ES", { day: '2-digit', month: '2-digit', year: 'numeric' });
    const horaStr = ahora.toLocaleTimeString("es-ES", { hour: '2-digit', minute: '2-digit' });

    let t = `📋 *LISTADO: ${prov.toUpperCase()}*\n`;
    t += `📅 ${fechaStr} ${horaStr} | 👤 ${userName || 'El Raíl'}\n`;
    if (soloPendientes) {
        t += `🔍 _(Solo productos pendientes de tachar)_\n`;
    }
    t += `--------------------------------\n`;

    if (v9_sortMode === 'category') {
        const porCat = {};
        lineas.forEach(l => {
            if (!porCat[l.categoria]) porCat[l.categoria] = [];
            porCat[l.categoria].push(l);
        });

        Object.keys(porCat).sort().forEach(cat => {
            t += `\n*${cat.toUpperCase()}*\n`;
            porCat[cat].sort((a, b) => a.nombre.localeCompare(b.nombre));
            porCat[cat].forEach(l => {
                const mark = l.checked ? "✅" : "▫️";
                const u = l.unidad ? ` ${l.unidad}` : "";
                t += `${mark} ${l.cantidad}${u} - ${l.nombre}${l.nota}\n`;
            });
        });
    } else {
        lineas.sort((a, b) => a.nombre.localeCompare(b.nombre));
        lineas.forEach(l => {
            const mark = l.checked ? "✅" : "▫️";
            const u = l.unidad ? ` ${l.unidad}` : "";
            t += `${mark} ${l.cantidad}${u} - ${l.nombre}${l.nota}\n`;
        });
    }

    t += `\n--------------------------------\n`;
    t += `📦 Total productos: ${lineas.length}`;
    return t;
}

function v9_actualizarTextoCompartirModal() {
    const chk = document.getElementById('chk-compartir-solo-pendientes');
    const soloPendientes = chk ? chk.checked : false;
    const txt = v9_generarTextoCompartirLector(soloPendientes);
    const textarea = document.getElementById('compartirLectorTexto');
    const countBadge = document.getElementById('compartir-count-badge');

    if (textarea) {
        textarea.value = txt || "No hay productos con cantidad en este listado.";
    }

    if (countBadge) {
        const totalItems = (txt.match(/^(?:✅|▫️)/gm) || []).length;
        countBadge.innerText = `${totalItems} items`;
    }
}

function v9_enviarCompartirCanal(canal) {
    haptic();
    const textarea = document.getElementById('compartirLectorTexto');
    const texto = textarea ? textarea.value.trim() : "";

    if (!texto || texto.startsWith("No hay productos")) {
        showToast("⚠️ El listado está vacío", "warning");
        return;
    }

    const prov = currentLectorProv || "Proveedor";

    if (canal === 'whatsapp') {
        const url = `https://api.whatsapp.com/send?text=${encodeURIComponent(texto)}`;
        window.open(url, '_blank');
    } else if (canal === 'telegram') {
        const url = `https://t.me/share/url?url=${encodeURIComponent(window.location.origin)}&text=${encodeURIComponent(texto)}`;
        window.open(url, '_blank');
    } else if (canal === 'copiar') {
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(texto).then(() => {
                showToast("📋 Listado copiado al portapapeles", "success");
            }).catch(() => {
                textarea.select();
                document.execCommand('copy');
                showToast("📋 Listado copiado", "success");
            });
        } else {
            textarea.select();
            document.execCommand('copy');
            showToast("📋 Listado copiado", "success");
        }
    } else if (canal === 'nativo') {
        if (navigator.share) {
            navigator.share({
                title: `Listado ${prov} - El Raíl`,
                text: texto
            }).catch(e => {
                if (e.name !== 'AbortError') console.warn(e);
            });
        } else {
            if (navigator.clipboard && navigator.clipboard.writeText) {
                navigator.clipboard.writeText(texto).then(() => {
                    showToast("📋 Dispositivo sin menú nativo: Copiado al portapapeles", "info");
                });
            } else {
                textarea.select();
                document.execCommand('copy');
                showToast("📋 Copiado al portapapeles", "info");
            }
        }
    } else if (canal === 'email') {
        const subject = `Listado ${prov} - El Raíl`;
        const url = `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(texto)}`;
        window.location.href = url;
    }
}

function v9_volverInicio() {
    document.getElementById("v9-view-prods").classList.add("hidden");
    document.getElementById("v9-view-provs").classList.remove("hidden");
}

// ==========================================
// 🛡️ VIGILANTE DE VERSIÓN (AUTO-UPDATE)
// ==========================================
function compareSemver(vA, vB) {
    const a = String(vA || '').replace(/^v/i, '').split('.').map(n => parseInt(n, 10) || 0);
    const b = String(vB || '').replace(/^v/i, '').split('.').map(n => parseInt(n, 10) || 0);
    const len = Math.max(a.length, b.length, 3);
    for (let i = 0; i < len; i++) {
        const diff = (a[i] || 0) - (b[i] || 0);
        if (diff !== 0) return diff;
    }
    return 0;
}

function initVersionWatcher() {
    db.collection("system").doc("config").onSnapshot((doc) => {
        if (doc.exists) {
            const serverVersion = doc.data().version;

            // Usamos la variable global correcta
            console.log(`📡 Verificando: App [${CURRENT_CLIENT_VERSION}] vs Server [${serverVersion}]`);

            // SI LA VERSIÓN DEL SERVIDOR ES MAYOR (SemVer real) -> EL CLIENTE ESTÁ OBSOLETO -> ACTUALIZAMOS
            if (serverVersion && compareSemver(serverVersion, CURRENT_CLIENT_VERSION) > 0) {
                console.warn("⚠️ NUEVA VERSIÓN DISPONIBLE. ACTUALIZANDO...");
                forceUpdate(serverVersion);
            } else if (serverVersion) {
                try { sessionStorage.removeItem('rail_reset_guard'); } catch (e) {}
                if (serverVersion !== CURRENT_CLIENT_VERSION) {
                    console.log("ℹ️ Versión local diferente pero no obsoleta (Probablemente más nueva). No se fuerza recarga.");
                }
            }
        }
    });
}

let isForceUpdating = false;

async function forceUpdate(newVersion) {
    if (isForceUpdating || window.__railResetting) return;

    const GUARD_KEY = 'rail_reset_guard';
    const MAX_ATTEMPTS = 3;
    const MIN_INTERVAL_MS = 15000;
    const verKey = String(newVersion || CURRENT_CLIENT_VERSION || 'auto');
    let nextCount = 1;

    // Protección anti-bucle: máximo 3 intentos por versión en la sesión, mínimo 15 s entre intentos
    try {
        const prev = sessionStorage.getItem(GUARD_KEY);
        if (prev) {
            const info = JSON.parse(prev);
            if (info && info.v === verKey) {
                const prevCount = parseInt(info.count, 10) || 1;
                if (prevCount >= MAX_ATTEMPTS) {
                    let failDiv = document.getElementById('force-update-modal');
                    if (!failDiv) {
                        failDiv = document.createElement('div');
                        failDiv.id = 'force-update-modal';
                        failDiv.style.cssText = 'position:fixed;inset:0;background:rgba(15,23,42,0.96);z-index:999999;display:flex;flex-direction:column;align-items:center;justify-content:center;color:#fff;font-family:-apple-system,BlinkMacSystemFont,sans-serif;text-align:center;padding:24px;';
                        document.body.appendChild(failDiv);
                    }
                    failDiv.innerHTML = '<div style="font-size:20px;font-weight:700;margin-bottom:8px;">No se ha podido cargar la app.</div><div style="opacity:.85;font-size:15px;max-width:320px;">Cierra esta ventana y vuelve a abrirla.</div>';
                    return;
                }
                if ((Date.now() - (info.t || 0)) < MIN_INTERVAL_MS) {
                    console.warn("⚠️ Recarga omitida por intervalo mínimo (15 s) para v" + verKey);
                    return;
                }
                nextCount = prevCount + 1;
            }
        }
        sessionStorage.setItem(GUARD_KEY, JSON.stringify({ v: verKey, count: nextCount, t: Date.now() }));
    } catch (e) {}

    isForceUpdating = true;
    window.__railResetting = true;

    // 1. Pantalla de bloqueo visual
    let alertDiv = document.getElementById('force-update-modal');
    if (!alertDiv) {
        alertDiv = document.createElement('div');
        alertDiv.id = 'force-update-modal';
        alertDiv.style.cssText = `
            position: fixed; top: 0; left: 0; width: 100%; height: 100%;
            background: rgba(33, 37, 41, 0.98); z-index: 99999;
            display: flex; flex-direction: column; align-items: center; justify-content: center;
            color: white; font-family: sans-serif; text-align: center; padding: 20px;
        `;

        alertDiv.innerHTML = `
            <span class="material-icons-round" style="font-size: 64px; margin-bottom: 20px; color: #4ade80;">rocket_launch</span>
            <h2 style="font-size: 24px; font-weight: 700; margin: 0;">Actualizando...</h2>
            <p style="opacity: 0.8; margin-top: 10px; font-size: 16px;">Instalando versión ${newVersion}</p>
            <div class="spinner-update" style="margin-top: 20px; width: 40px; height: 40px; border: 4px solid rgba(255,255,255,0.3); border-top: 4px solid #fff; border-radius: 50%; animation: spin 1s linear infinite;"></div>
            <style>@keyframes spin { 0% { transform: rotate(0deg); } 100% { transform: rotate(360deg); } }</style>
        `;
        document.body.appendChild(alertDiv);
    }

    try {
        // 2. Desregistrar Service Workers
        if ('serviceWorker' in navigator) {
            const regs = await navigator.serviceWorker.getRegistrations();
            await Promise.all(regs.map(r => r.unregister()));
        }

        // 3. Borrar todas las cachés
        if ('caches' in window) {
            const keys = await caches.keys();
            await Promise.all(keys.map(k => caches.delete(k)));
        }
    } catch (e) {
        console.warn("Error al limpiar caché:", e);
    }

    // 4. Redirección con versión y timestamp para romper caché HTTP en iOS Safari
    setTimeout(() => {
        const cleanUrl = window.location.origin + window.location.pathname + '?v=' + encodeURIComponent(newVersion || '') + '&_t=' + Date.now();
        window.location.replace(cleanUrl);
    }, 900);
}

// Función para ver detalle desde el Dashboard (Pantalla Principal)
async function v8_verDetalleDesdeDashboard_v2(idUnique) {
    haptic();
    console.log("🔍 Ver detalle dashboard:", idUnique);

    const modalDet = document.getElementById("modalDetallePedido");
    if (modalDet) {
        modalDet.style.display = "";
        modalDet.classList.add("active");
    }
    document.getElementById("detalleTitulo").innerText = "Cargando...";
    document.getElementById("detallePedidoContent").innerHTML = "<div style='text-align:center;padding:20px'>Cargando...</div>";

    try {
        const snap = await db.collection("pedidos").where("id_unico", "==", idUnique).limit(1).get();
        if (snap.empty) {
            document.getElementById("detallePedidoContent").innerHTML = "<div style='padding:20px'>Pedido no encontrado</div>";
            return;
        }

        const data = snap.docs[0].data();
        await v8_mostrarModalDetalle(data);
    } catch (e) {
        console.error(e);
        document.getElementById("detallePedidoContent").innerHTML = "Error cargando detalle: " + e.message;
    }
}



function v8_renderSkeleton() {
    let html = "";
    // Generar 12 filas de skeleton
    for(let i=0; i<12; i++) {
        const widthTitle = Math.floor(Math.random() * (70 - 40 + 1) + 40); // 40% a 70%
        html += `
            <div class="skeleton-row">
                <div style="flex:1; padding-right:15px">
                    <div class="skeleton skeleton-text" style="width: ${widthTitle}%"></div>
                    <div class="skeleton skeleton-text" style="width: 30px; height: 12px"></div>
                </div>
                <div class="skeleton skeleton-qty"></div>
            </div>
        `;
    }
    return html;
}

/* =========================================================
   EXPOSICIÓN GLOBAL PARA HTML
   (Necesario porque 'type=module' aísla el scope)
   ========================================================= */

window.cerrarSesion = cerrarSesion;
window.v8_cambiarProveedor = v8_cambiarProveedor;
window.v8_filtrarProductos = v8_filtrarProductos;
window.v8_limpiarBusqueda = v8_limpiarBusqueda;
window.v8_setFiltro = v8_setFiltro;
window.v8_toggleFiltro = v8_toggleFiltro;
window.v8_borrarBorrador = v8_borrarBorrador;
window.v8_anadirManual = v8_anadirManual;
window.v8_getNombreManual = v8_getNombreManual;
window.v8_formatProductName = v8_formatProductName;
window.v8_historialSimple = v8_historialSimple;
window.v8_compartir = v8_compartir;
window.guardarPedidoFinal = guardarPedidoFinal;
window.v8_copiarTextoHistorial = v8_copiarTextoHistorial;
window.v9_volverInicio = v9_volverInicio;
window.v9_abrirModalCompartir = v9_abrirModalCompartir;
window.cerrarModalCompartirLector = cerrarModalCompartirLector;
window.v9_actualizarTextoCompartirModal = v9_actualizarTextoCompartirModal;
window.v9_enviarCompartirCanal = v9_enviarCompartirCanal;
window.v9_toggleSortMode = v9_toggleSortMode;
window.v9_borrarPedidoActual = v9_borrarPedidoActual;
window.v8_eliminarPedidoHistorial = v8_eliminarPedidoHistorial;
window.v8_verDetalleDesdeDashboard = v8_verDetalleDesdeDashboard_v2;
window.toggleFav = toggleFav;
window.v8_guardarNotaInline = v8_guardarNotaInline;
window.v8_toggleExpand = v8_toggleExpand;
window.v8_abrirSheet = v8_abrirSheet;
window.v8_cerrarSheet = v8_cerrarSheet;
window.v8_abrirHojaEnvio = v8_abrirHojaEnvio;
window.v8_confirmarEnvio = v8_confirmarEnvio;
window.v8_stepQty = v8_stepQty;
window.v8_toggleModoEntrada = v8_toggleModoEntrada;
window.v8_actualizarPesoProducto = v8_actualizarPesoProducto;
window.v8_actualizarPrecioProducto = v8_actualizarPrecioProducto;
window.v8_verHistorialPrecios = v8_verHistorialPrecios;
window.v8_verInfoEscandallo = v8_verInfoEscandallo;
window.v8_setQty = v8_setQty;
window.v8_toggleCat = v8_toggleCat;
window.v8_verDetalleHistorial = v8_verDetalleHistorial;
window.v9_borrarBorradorDirecto = v9_borrarBorradorDirecto;
window.v9_abrirProveedorResumen = v9_abrirProveedorResumen;
window.v9_toggleCheck = v9_toggleCheck;
window.v8_entrarModoLector = v8_entrarModoLector;
window.v9_salirModoLector = v9_salirModoLector;
window.v8_cambiarModoEntrada = v8_cambiarModoEntrada;
window.v8_setInventory = v8_setInventory;
window.v8_setBlindStock = v8_setBlindStock;
window.v8_stepBlindStock = v8_stepBlindStock;

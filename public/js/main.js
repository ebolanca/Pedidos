/* =============================================================
   MAIN.JS - Lógica Principal (Modular)
   ============================================================= */

// IMPORTACIONES DE MÓDULOS
import { firebaseConfig, ADMIN_EMAILS, MAPA_USUARIOS } from './config.js?v=12.2.4';
import { CURRENT_CLIENT_VERSION } from './modules/constants.js?v=12.2.4';
import { haptic, updateConnectionStatus, redirectToLogin, escapeHtml } from './modules/utils.js?v=12.2.4';
import { db, auth } from './modules/firebase-init.js?v=12.2.4';
import { ejecutarMantenimientoPedidos } from './modules/maintenance.js?v=12.2.4';
import { renderHolidayAlerts } from './modules/holiday_alerts.js?v=12.2.4';
import { initAssistant, getAssistantFooterHtml, toggleAssistantModal } from './modules/assistant.js?v=12.2.4';
import { cargarDatosAgora, calcularInsightsProveedor, evaluarAvisoCantidad } from './modules/agora_logic.js?v=12.2.4';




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
let idealStocks = {}; // { [pid]: number }
let idealLabels = {}; // { [pid]: string }
let v8_filter = 'todos', v8_expanded = true;
let v8_unsub = null, v8_dash_unsub = null;
let writeDebounceTimer = null;
let v9_currentData = {};
let v9_checkedIds = new Set();
let currentHistoryPedido = null;
let v9_sortMode = 'category';
let currentIVAProduct = null;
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

            // --- BARRA DE VERSIÓN ---
            const debugBar = document.getElementById("debug-bar");
            if (debugBar) debugBar.innerText = `v${CURRENT_CLIENT_VERSION} | ${displayName}`;

            // --- ACTIVAMOS VIGILANTE ---
            initVersionWatcher();

            initV8_GestionMode();

            // --- ASISTENTE VIRTUAL DE PEDIDOS ---
            try {
                initAssistant({ name: displayName, role: userRole });
            } catch (errAssist) {
                console.warn("Aviso iniciando asistente:", errAssist);
            }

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

    // --- BLOQUE QUE FALTA: MOSTRAR BOTONES ADMIN ---
    const adminBtns = document.getElementById("v8-admin-buttons");
    if (userRole === 'admin') {
        // Si soy admin, quito la clase hidden para que se vean
        if (adminBtns) adminBtns.classList.remove("hidden");
    } else {
        // Si no, me aseguro de que estén ocultos
        if (adminBtns) adminBtns.classList.add("hidden");
    }
    // -----------------------------------------------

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
    const footHtml = typeof getAssistantFooterHtml === 'function' ? getAssistantFooterHtml() : '';
    html += footHtml;
    dashList.innerHTML = html;
}

function v8_verDetalleDesdeDashboard(idUnico) {
    db.collection("pedidos").doc(idUnico).get().then(doc => {
        if (doc.exists) {
            currentHistoryPedido = doc.data();
            v8_mostrarModalDetalle(currentHistoryPedido);
        }
    });
}

function v8_cambiarProveedor() {
    if (v8_unsub) { v8_unsub(); v8_unsub = null; }
    currentProv = document.getElementById("v8-proveedor").value;
    const dashPanel = document.getElementById("v8-dashboard-panel");
    const prodArea = document.getElementById("v8-product-area");
    const bottomBar = document.getElementById("v8-bottom-bar");

    document.getElementById("v8-search-input").value = "";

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
    document.getElementById("v8-tabla-wrapper").innerHTML = v8_renderSkeleton();
    
    cart = {}; cartNotes = {}; suggestions = {}; agoraInsights = {}; inventoryCounts = {}; idealStocks = {}; idealLabels = {}; v8_inputMode = 'direct';
    const btnDirect = document.getElementById('v8-btnModeDirect');
    const btnInv = document.getElementById('v8-btnModeInventory');
    if (btnDirect) btnDirect.classList.add('active');
    if (btnInv) btnInv.classList.remove('active');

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
            document.getElementById("v8-totalCount").innerText = Object.keys(cart).length;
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

function v8_actualizarValoresEnTabla() {
    allProducts.forEach(p => {
        const qty = cart[p.id] || "";
        const note = cartNotes[p.id] || "";
        const inp = document.getElementById(`inp_${p.id}`);
        const noteIcon = document.getElementById(`note_${p.id}`);
        v8_aplicarAvisoFila(p.id, qty);
        if (inp && document.activeElement !== inp) { inp.value = qty; }
        if (inp) {
            const row = inp.closest('.v8-row');
            if (qty) { row.classList.add('v8-row-qty'); }
            else { row.classList.remove('v8-row-qty'); }
        }
        if (noteIcon) {
            if (note) noteIcon.classList.add('has-note'); else noteIcon.classList.remove('has-note');
        }
    });
    document.getElementById("v8-totalCount").innerText = Object.keys(cart).length;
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

function v8_add(id, amount) {
    haptic('success');
    const oldQty = cart[id] || 0;
    let current = cart[id] || 0;
    let nuevo = current + amount;
    if (nuevo <= 0) {
        delete cart[id];
        nuevo = 0;
        const inp = document.getElementById(`inp_${id}`);
        if (inp) inp.value = "";
    } else {
        cart[id] = parseFloat(nuevo.toFixed(2));
    }

    v8_autoGestionPeso(id, nuevo, oldQty);
    v8_actualizarValoresEnTabla();
    v8_escribirEnBorrador();
    v8_renderTabla();
}

function v8_cambiarModoEntrada(mode) {
    haptic('light');
    v8_inputMode = mode;
    const btnDirect = document.getElementById('v8-btnModeDirect');
    const btnInv = document.getElementById('v8-btnModeInventory');
    if (btnDirect && btnInv) {
        if (mode === 'direct') {
            btnDirect.classList.add('active');
            btnInv.classList.remove('active');
            showToast("Modo: Pedir Directo", "info");
        } else {
            btnInv.classList.add('active');
            btnDirect.classList.remove('active');
            showToast("Modo: Contar Stock (Tengo)", "info");
        }
    }
    v8_renderTabla();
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

function v8_editarNota(id, nombreProd) {
    const actual = cartNotes[id] || "";
    const nueva = prompt(`Nota para ${nombreProd}:`, actual);
    if (nueva !== null) {
        if (nueva.trim()) cartNotes[id] = nueva.trim();
        else delete cartNotes[id];
        v8_actualizarValoresEnTabla();
        v8_escribirEnBorrador();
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
                // v8_renderTabla(); -> REMOVED
                if (typeof v8_updateRowUI === 'function') v8_updateRowUI(idProd);
                else v8_renderTabla();
            }
        }
    } catch (e) { }
}

function v8_actualizarPesoProducto(idProd, nuevoPeso) {
    if (!currentProv) return;
    db.collection("proveedores").doc(currentProv).collection("productos").doc(idProd)
        .update({ peso: nuevoPeso })
        .then(() => {
            const p = allProducts.find(x => x.id === idProd);
            if (p) p.peso = nuevoPeso;
            // v8_renderTabla(); -> REMOVED
            if (typeof v8_updateRowUI === 'function') v8_updateRowUI(idProd);
            else v8_renderTabla();
        })
        .catch(e => console.error("Error al guardar peso:", e));
}

function v8_actualizarIVAProducto(idProd, val) {
    if (!currentProv) return;
    let n = parseFloat(val);
    if (isNaN(n) || n < 0) n = 0;

    const p = allProducts.find(x => x.id === idProd);
    if (p) p.iva = n;

    v8_renderTabla();

    db.collection("proveedores").doc(currentProv).collection("productos").doc(idProd)
        .update({ iva: n })
        .catch(e => console.error("Error guardando IVA:", e));
}

function v8_filtrarProductos() { v8_renderTabla(); document.getElementById("v8-search-input").focus(); }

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

function v8_renderTabla() {
    const wrapper = document.getElementById("v8-tabla-wrapper");

    // Si hay un input activo, no renderizamos todo de nuevo (para evitar perder el foco)
    // A MENOS que el contenedor solo tenga el "skeleton" (carga inicial)
    // Si hay un input activo, no renderizamos todo de nuevo (para evitar perder el foco)
    // A MENOS que el contenedor solo tenga el "skeleton" (carga inicial)
    if (document.activeElement && document.activeElement.tagName === 'INPUT' && document.activeElement.classList.contains('v8-qty-simple')) {
        if (!wrapper.querySelector('.skeleton-row')) {
            v8_actualizarValoresEnTabla();
            return;
        }
    }

    // Limpieza total del contenedor
    wrapper.innerHTML = "";

    if (gestionRailSug) {
        const banner = document.createElement("div");
        banner.className = "v8-gr-banner";
        const oriTxt = gestionRailSug.orientativo ? " · Cantidades orientativas" : "";
        const btnHtml = gestionRailSug.aplicada
            ? `<span style="font-weight:700; color:#1d4ed8;">✓ Precargada</span>`
            : `<button type="button" class="v8-gr-banner-btn" onclick="v8_aplicarSugerenciaGestionRail()">Aplicar</button>`;
        banner.innerHTML = `<div>📋 <b>Sugerencia GestionRail</b> (${gestionRailSug.lineas.length} prod.)${oriTxt}</div>${btnHtml}`;
        wrapper.appendChild(banner);
    }
    const groups = {};
    let hasItems = false;
    const searchEl = document.getElementById("v8-search-input");
    const searchText = searchEl ? searchEl.value.toLowerCase().trim() : "";

    let totalCoste = 0;
    let itemsOcultos = 0;

    for (const [id, qty] of Object.entries(cart)) {
        const p = allProducts.find(x => x.id === id);
        if (p) {
            const r = p.responsable ? p.responsable.trim() : "Todos";
            const allowedNames = (userAllowedNames && userAllowedNames.length > 0) ? userAllowedNames : [userName];
            const isVisible = (userRole === 'admin' || r === "Todos" || allowedNames.some(name => r.includes(name)));

            if (!isVisible) itemsOcultos++;

            if (p.precio !== undefined && p.precio !== null && p.precio !== "") {
                const precioBase = typeof p.precio === 'number' ? p.precio : (parseFloat(p.precio.toString().replace(',', '.')) || 0);
                const ivaPct = parseFloat(p.iva) || 0;

                const precioConIva = precioBase * (1 + (ivaPct / 100));
                const factorFinal = (p.peso && parseFloat(p.peso) > 0) ? parseFloat(p.peso) : parseFloat(qty);

                if (precioBase > 0) {
                    totalCoste += precioConIva * factorFinal;
                }
            }
        }
    }

    let hiddenMsg = "";
    if (itemsOcultos > 0) hiddenMsg = `(+${itemsOcultos} de otros)`;

    document.getElementById("v8-totalCount").innerHTML = `${Object.keys(cart).length} <span style="font-size:10px">${hiddenMsg}</span> <span style="opacity:0.5; margin:0 5px">|</span> <span style="color:#28a745">${totalCoste.toFixed(2)}€</span>`;

    const allIds = new Set(allProducts.map(p => p.id));
    for (const [id, qty] of Object.entries(cart)) {
        if (!allIds.has(id) && id.startsWith("manual_")) {
            const realName = v8_getNombreManual(id);
            if (searchText && !realName.toLowerCase().includes(searchText)) continue;
            const manualProd = { id: id, nombre: realName, unidad: "Manual", categoria: "📌 Extras / Manual", esManual: true, responsable: "Todos" };
            if (!groups[manualProd.categoria]) groups[manualProd.categoria] = [];
            groups[manualProd.categoria].push(manualProd);
            hasItems = true;
        }
    }

    const normalize = (s) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    
    allProducts.forEach(p => {
        const r = p.responsable ? p.responsable.trim() : "Todos";
        
        let isVisible = false;
        if (userRole === 'admin' || r === "Todos") {
            isVisible = true;
        } else {
            const rNorm = normalize(r);
            const allowedNames = (userAllowedNames && userAllowedNames.length > 0) ? userAllowedNames : [userName];
            if (allowedNames.some(name => rNorm.includes(normalize(name)))) isVisible = true;
        }

        if (!isVisible) return;

        if (searchText && !p.nombre.toLowerCase().includes(searchText)) return;
        if (v8_filter === 'pedido' && !cart[p.id]) return;
        if (v8_filter === 'favoritos' && !favorites.has(p.id)) return;

        const cat = p.categoria || "General";
        if (!groups[cat]) groups[cat] = [];
        groups[cat].push(p); hasItems = true;
    });

    if (!hasItems) {
        const foot = typeof getAssistantFooterHtml === 'function' ? getAssistantFooterHtml() : '';
        wrapper.innerHTML = `<div style="text-align:center; padding:30px; color:#999">Nada que mostrar</div>` + foot;
        return;
    }

    let catKeys = Object.keys(groups).sort();
    if (catKeys.includes("📌 Extras / Manual")) { catKeys = catKeys.filter(c => c !== "📌 Extras / Manual"); catKeys.unshift("📌 Extras / Manual"); }

    const esAdmin = (userRole === 'admin');

    catKeys.forEach(cat => {
        const cid = cat.replace(/\W/g, '_');
        let isExpanded = v8_expanded || searchText !== "";
        if (searchText === "" && v8_cat_status[cid] !== undefined) {
            isExpanded = v8_cat_status[cid];
        }

        const header = document.createElement("div");
        header.className = "v8-cat-header" + (!isExpanded ? " collapsed" : "");
        header.id = `head_${cid}`;
        header.innerHTML = `<span>${cat}</span>`;
        header.onclick = () => v8_toggleCat(cid);
        wrapper.appendChild(header);

        const catContainer = document.createElement("div");
        catContainer.className = `cat-group-${cid}`;
        if (!isExpanded) catContainer.style.display = 'none';

        groups[cat].sort((a, b) => a.nombre.localeCompare(b.nombre));

        groups[cat].forEach(p => {
            const isFav = favorites.has(p.id);
            const qty = cart[p.id] || "";
            const hasNote = cartNotes[p.id] ? "has-note" : "";
            const rowClass = p.esManual ? 'v8-row v8-row-manual' : `v8-row ${qty ? 'v8-row-qty' : ''}`;

            const row = document.createElement("div");
            row.className = rowClass;

            let sugHtml = `<div class="v8-suggestion" id="sug_${p.id}"></div>`;
            if (suggestions[p.id] > 0 && !p.esManual) sugHtml = `<div class="v8-suggestion" id="sug_${p.id}"><button class="v8-btn-sug" onclick="v8_setQty('${p.id}', ${suggestions[p.id]})">${suggestions[p.id]}</button></div>`;

            const precioBaseStr = (p.precio !== undefined && p.precio !== null) ? p.precio.toString() : "";
            const pesoVal = (p.peso !== undefined && p.peso !== null) ? p.peso.toString() : "";
            const ivaVal = parseFloat(p.iva) || 0;

            let htmlPrecio = "";
            let rowTotalHtml = "";

            // CALCULO DE TOTALES VISUALES
            if (qty > 0 && precioBaseStr) {
                const pNum = typeof p.precio === 'number' ? p.precio : parseFloat(precioBaseStr.replace(',', '.'));
                const precioFinalUnitario = pNum * (1 + (ivaVal / 100));
                const multiplicador = (pesoVal && parseFloat(pesoVal) > 0) ? parseFloat(pesoVal) : parseFloat(qty);

                if (!isNaN(pNum)) {
                    const totalRow = (precioFinalUnitario * multiplicador).toFixed(2);
                    let infoIva = ivaVal > 0 ? `<span style="font-size:9px; color:#666"> (IVA ${ivaVal}%)</span>` : '';
                    rowTotalHtml = `<span class="v8-badge-total" id="badge_${p.id}">= ${totalRow}€${infoIva}</span>`;
                }
            }

            let controlAreaHtml = "";
            let idealBadgeHtml = "";
            const ins = agoraInsights ? agoraInsights[p.id] : null;
            const grLinea = (gestionRailSug && gestionRailSug.mapById) ? gestionRailSug.mapById[p.id] : null;
            let agoraMetaHtml = "";
            if (grLinea) {
                const stTxt = grLinea.existencias !== undefined ? `Stock: <b>${grLinea.existencias}</b>` : '';
                const gsTxt = grLinea.gasto_semana !== undefined ? `Gasto/sem: <b>${grLinea.gasto_semana}</b>` : '';
                const sep = (stTxt && gsTxt) ? ' · ' : '';
                if (stTxt || gsTxt) agoraMetaHtml = `<div class="v8-agora-meta" id="agmeta_${p.id}">${stTxt}${sep}${gsTxt}</div>`;
            } else if (ins && ins.tipo === 'agora') {
                const desdeTxt = ins.desdeUltimoEnv !== null ? ` · Desde último: <b>${ins.desdeUltimoEnv}</b>` : '';
                agoraMetaHtml = `<div class="v8-agora-meta" id="agmeta_${p.id}">Ágora 7d: <b>${ins.qty7dEnv}</b>${desdeTxt}</div>`;
            } else if (ins && ins.tipo === 'cadencia') {
                const coolCls = ins.enEnfriamiento ? ' cooldown' : '';
                const dTxt = ins.diasDesdeUltima !== null ? `Hace ${ins.diasDesdeUltima}d` : 'Sin compra rec.';
                const cTxt = ins.cadenciaDias > 0 ? ` · Dura ~${Math.round(ins.cadenciaDias)}d` : '';
                agoraMetaHtml = `<div class="v8-agora-meta${coolCls}" id="agmeta_${p.id}">${dTxt}${cTxt}</div>`;
            }
            const warnHtml = `<div id="warn_${p.id}"></div>`;

            if (v8_inputMode === 'inventory') {
                const idealVal = (idealStocks[p.id] !== undefined) ? idealStocks[p.id] : (suggestions[p.id] || 0);
                const stockTengo = (inventoryCounts[p.id] !== undefined) ? inventoryCounts[p.id] : "";
                const needQty = cart[p.id] || 0;
                const needActiveClass = (needQty > 0) ? 'active' : '';

                const idealText = idealLabels[p.id] || (idealVal > 0 ? `Ideal: ${idealVal}` : 'Sin histórico');
                idealBadgeHtml = `<div class="v8-ideal-tag" id="ideal_lbl_${p.id}">${idealText}</div>`;

                controlAreaHtml = `
                    <div class="v8-inv-controls">
                        <div class="v8-inv-block">
                            <span class="v8-inv-label">Tengo</span>
                            <input type="number" inputmode="decimal" class="v8-qty-inv" value="${stockTengo}" id="inv_${p.id}" 
                                   placeholder="0" onfocus="this.select()" oninput="v8_setInventory('${p.id}', this.value)">
                        </div>
                        <div class="v8-inv-arrow">➔</div>
                        <div class="v8-need-block">
                            <span class="v8-need-label">Pedir</span>
                            <span class="v8-need-badge ${needActiveClass}" id="need_badge_${p.id}">${needQty > 0 ? needQty : 0}</span>
                        </div>
                    </div>
                `;
            } else {
                controlAreaHtml = `
                    <div style="display:flex; align-items:center; gap:8px">
                        ${sugHtml}
                        <input type="number" inputmode="decimal" class="v8-qty-simple" value="${qty}" id="inp_${p.id}" 
                            placeholder="0" onfocus="this.select()" onkeyup="v8_setQty('${p.id}', this.value)" onchange="v8_setQty('${p.id}', this.value)">
                    </div>
                `;
            }

            // SI ES ADMIN (quiebrakanto), VE TODA LA HERRAMIENTA
            if (esAdmin) {
                let semaforoHtml = "";
                if (p.precioAnterior && precioBaseStr) {
                    const currentP = typeof p.precio === 'number' ? p.precio : parseFloat(precioBaseStr.replace(',', '.'));
                    const prevP = typeof p.precioAnterior === 'number' ? p.precioAnterior : parseFloat(p.precioAnterior.toString().replace(',', '.'));
                    if (!isNaN(currentP) && !isNaN(prevP)) {
                        if (currentP > prevP) semaforoHtml = `<span class="material-icons-round" style="font-size:16px; color:#dc3545; margin-left:2px" title="Subió de precio">thumb_down</span>`;
                        else if (currentP < prevP) semaforoHtml = `<span class="material-icons-round" style="font-size:16px; color:#28a745; margin-left:2px" title="Bajó de precio">thumb_up</span>`;
                    }
                }

                const escandalloInfoIconHtml = `<span class="material-icons-round" style="font-size:18px; color:#0284c7; margin-left:4px; cursor:pointer; vertical-align:middle;" title="Ver formato e info de Escandallo" onclick="event.stopPropagation(); v8_verInfoEscandallo('${p.id}')">info</span>`;
                const historyIconHtml = `<span class="material-icons-round" style="font-size:18px; color:#6366f1; margin-left:4px; cursor:pointer; vertical-align:middle;" title="Ver historial de precios" onclick="event.stopPropagation(); v8_verHistorialPrecios('${p.id}')">show_chart</span>`;

                let labelPrecioFinal = "";
                if (precioBaseStr && ivaVal > 0) {
                    const baseNum = typeof p.precio === 'number' ? p.precio : parseFloat(precioBaseStr.replace(',', '.'));
                    if (!isNaN(baseNum)) {
                        const final = (baseNum * (1 + ivaVal / 100)).toFixed(2);
                        labelPrecioFinal = `<div class="v8-price-final-label" id="lblUnit_${p.id}">Total: ${final}€</div>`;
                    }
                }

                row.innerHTML = `
                    <div class="v8-row-main">
                        <div class="v8-prod-info">
                            <span class="v8-star ${isFav ? 'fav' : ''}" onclick="toggleFav('${p.id}')">★</span>
                            <div class="v8-text-col">
                                <div class="v8-name-row" style="display:flex; align-items:center">
                                    <div class="v8-prod-name">${escapeHtml(p.nombre)}</div>
                                    <span class="material-icons-round v8-note-icon ${hasNote}" id="note_${p.id}" onclick="v8_editarNota('${p.id}', '${p.nombre.replace(/'/g, "")}')">edit</span>
                                </div>
                                ${idealBadgeHtml}
                                ${agoraMetaHtml}
                                ${warnHtml}
                            </div>
                        </div>
                        ${controlAreaHtml}
                    </div>
                    <div class="v8-row-details">
                        <span class="v8-prod-unit">${p.unidad || ''}</span>
                        <div class="v8-admin-details-area" style="display:flex; align-items:center; gap:6px;">
                            <div style="display:flex; align-items:center">
                                <span style="color:var(--success); font-size:12px; margin-right:1px">€</span>
                                <input type="text" value="${precioBaseStr}" placeholder="Base" class="v8-input-sm v8-input-price" id="prc_${p.id}" onchange="v8_actualizarPrecioProducto('${p.id}', this.value)" onclick="event.stopPropagation()">
                            </div>
                            ${labelPrecioFinal}
                            ${semaforoHtml}
                            ${escandalloInfoIconHtml}
                            ${historyIconHtml}
                            ${rowTotalHtml}
                        </div>
                    </div>
                `;

            } else {
                // SI ES TRABAJADOR
                row.className = rowClass + " v8-row-simple";

                row.innerHTML = `
                    <div class="v8-prod-info">
                        <span class="v8-star ${isFav ? 'fav' : ''}" onclick="toggleFav('${p.id}')">★</span>
                        <div class="v8-text-col">
                            <div class="v8-name-row" style="display:flex; align-items:center">
                                <div class="v8-prod-name">${escapeHtml(p.nombre)}</div>
                                <span class="material-icons-round v8-note-icon ${hasNote}" id="note_${p.id}" onclick="v8_editarNota('${p.id}', '${p.nombre.replace(/'/g, "")}')">edit</span>
                            </div>
                            ${idealBadgeHtml}
                            ${agoraMetaHtml}
                            ${warnHtml}
                            <div style="display:flex; align-items:center; margin-top:4px;">
                                <span class="v8-prod-unit">${p.unidad || ''}</span>
                            </div>
                        </div>
                    </div>
                    ${controlAreaHtml}
                `;
            }

            catContainer.appendChild(row);
            v8_aplicarAvisoFila(p.id, qty, row);
        });
        wrapper.appendChild(catContainer);
    });

    // Botón Asistente IA al fondo después del último producto
    const footHtml = typeof getAssistantFooterHtml === 'function' ? getAssistantFooterHtml() : '';
    if (footHtml) {
        const footerDiv = document.createElement("div");
        footerDiv.innerHTML = footHtml;
        if (footerDiv.firstElementChild) {
            wrapper.appendChild(footerDiv.firstElementChild);
        }
    }
    document.getElementById("v8-totalCount").innerText = Object.keys(cart).length;
}

function v8_toggleCat(cid) {
    const el = document.querySelector(`.cat-group-${cid}`);
    const head = document.getElementById(`head_${cid}`);
    if (el) {
        if (el.style.display === 'none') {
            el.style.display = 'block';
            v8_cat_status[cid] = true;
            if (head) head.classList.remove('collapsed');
        } else {
            el.style.display = 'none';
            v8_cat_status[cid] = false;
            if (head) head.classList.add('collapsed');
        }
    }
}
function v8_toggleFiltro(f) { haptic('light'); v8_filter = (v8_filter === f) ? 'todos' : f; v8_renderTabla(); }
function v8_toggleExpansion() { haptic('light'); v8_expanded = !v8_expanded; v8_renderTabla(); }

function v8_aplicarSugerenciaGestionRail() {
    if (!gestionRailSug || !Array.isArray(gestionRailSug.lineas)) return;
    gestionRailSug.lineas.forEach(l => {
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
        if (yaPedido) return;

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
            aplicada: borradorVacio
        };

        if (borradorVacio) {
            lineas.forEach(l => { cart[l.producto_id] = l.cantidad; });
            v8_escribirEnBorrador(false);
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

                if (ins.tipo === 'agora') {
                    sugFinal = ins.sugeridoEnvases > 0 ? ins.sugeridoEnvases : 0;
                    idealFinal = ins.idealEnvases;
                    lblFinal = `Ideal Ágora (${ins.diasProxCompra}d): ${idealFinal}`;
                    tooltip = `Ágora 7d: ${ins.qty7dEnv} | 14d: ${ins.qty14dEnv}` + (ins.desdeUltimoEnv !== null ? ` | Desde último: ${ins.desdeUltimoEnv}` : '');
                } else if (ins.tipo === 'cadencia' && ins.enEnfriamiento) {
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

function v8_compartir(metodo) {
    haptic();
    if (Object.keys(cart).length === 0) return alert("El pedido está vacío.");
    const texto = v8_generarTextoResumen();

    if (metodo === 'whatsapp') {
        const storageKey = `rail_contact_wa_${currentProv}`;
        let phone = localStorage.getItem(storageKey);
        if (!phone) {
            phone = prompt(`📱 Introduce el teléfono de ${currentProv} (con prefijo 34):`, "34");
            if (!phone) return;
            localStorage.setItem(storageKey, phone.replace(/\D/g, ''));
        }
        const url = `https://wa.me/${phone}?text=${encodeURIComponent(texto)}`;
        window.open(url, '_blank');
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
    if (Object.keys(cart).length === 0) {
        showToast("⚠️ El pedido está vacío", "warning");
        return;
    }

    const btn = document.querySelector('.v8-send-btn');
    if (btn) {
        btn.innerText = "...";
        btn.disabled = true;
    }
    const ahora = new Date();
    const d = ahora.toISOString().split('T')[0];
    const id = `${d}_${currentProv.replace(/[^a-zA-Z0-9]/g, '')}_${userName.replace(/[^a-zA-Z0-9]/g, '')}`;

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
    for (const [pid, qty] of Object.entries(cart)) {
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

    db.collection("pedidos").doc(id).set({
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
        total_items: Object.keys(cart).length,
        items_detalle: snapshotItems,
        estado: "enviado",
        items: cart,
        notas: cartNotes
    }, { merge: true }).then(() => {
        if (currentProv) {
            db.collection("borradores").doc(currentProv).update({
                revisadoPorUsuario: firebase.firestore.FieldValue.delete()
            }).catch(() => {});
        }
        haptic('success');
        if (!navigator.onLine) {
            showToast("📴 Guardado OFFLINE. Se subirá al recuperar conexión.", "info", 4000);
        } else {
            showToast("✅ Pedido enviado y guardado en Historial", "success", 3500);
        }
        if (btn) {
            btn.innerText = "¡ENVIADO!";
            setTimeout(() => {
                btn.innerText = "ENVIAR";
                btn.disabled = false;
            }, 2000);
        }
    }).catch(e => {
        haptic('error');
        showToast("❌ Error al enviar: " + e.message, "error", 4000);
        if (btn) {
            btn.innerText = "ENVIAR";
            btn.disabled = false;
        }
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

function v8_cargarPedidoHistorial() {
    if (!currentHistoryPedido) return;
    const provSelect = document.getElementById("v8-proveedor");
    provSelect.value = currentHistoryPedido.proveedor;

    if (provSelect.value !== currentHistoryPedido.proveedor) {
        showToast("⚠️ No tienes acceso a este proveedor o no existe en tu lista", "warning");
        return;
    }

    if (!confirm("⚠️ ¿Quieres CARGAR estos productos en tu lista actual?\n\nSe sobreescribirá lo que tengas ahora mismo en el borrador.")) return;

    v8_cambiarProveedor();

    setTimeout(() => {
        cart = { ...currentHistoryPedido.items };
        cartNotes = { ...currentHistoryPedido.notas };

        v8_renderTabla();
        v8_escribirEnBorrador();

        const modalDet = document.getElementById("modalDetallePedido");
        if (modalDet) {
            modalDet.style.display = "";
            modalDet.classList.remove("active");
        }
        showToast("✅ Pedido cargado correctamente", "success");
    }, 500);
}

// --- MODO LECTOR (VISUAL) ---

/* main.js - Función initV9_VisualMode corregida */

function initV9_VisualMode() {
    document.getElementById('app-mode-visual').classList.remove('hidden');

    // Alertas de festivos a 7 días vista en lector
    renderHolidayAlerts('holiday-alerts-lector');

    // Solo cargamos los borradores pendientes, NO el historial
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

async function v9_cargarProveedoresResumen() {
    const cont = document.getElementById("v9-prov-list");
    cont.innerHTML = "<div style='text-align:center;padding:20px'>Buscando pedidos...</div>";

    const DEFAULT_LECTOR_PROVS = ["Chinos", "Inde", "Vecino", "Mercadona", "Mercamadrid", "Supeco", "Makro"];

    try {
        // Cargar proveedores habilitados en el lector desde Firestore
        const snapProvsConfig = await db.collection("proveedores").get();
        const lectorProvsSet = new Set();
        snapProvsConfig.forEach(pDoc => {
            const pData = pDoc.data();
            if (pData.enLector === true || (pData.enLector === undefined && DEFAULT_LECTOR_PROVS.includes(pDoc.id))) {
                lectorProvsSet.add(pDoc.id);
            }
        });

        const snap = await db.collection("borradores").get();
        const provs = [];

        const normalize = (s) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
        const userNormalized = normalize(userName);

        for (const doc of snap.docs) {
            if (lectorProvsSet.has(doc.id)) {
                if (userRole === 'admin') {
                    provs.push(doc.id);
                } else {
                    const data = doc.data();
                    const items = data.items || {};
                    const activePids = Object.keys(items).filter(k => items[k] > 0);

                    if (activePids.length > 0) {
                        if (activePids.some(k => k.startsWith("manual_"))) {
                            provs.push(doc.id);
                        } else {
                            try {
                                const snapProds = await db.collection("proveedores").doc(doc.id).collection("productos").get();
                                let hasOwnProduct = false;
                                snapProds.forEach(pDoc => {
                                    if (activePids.includes(pDoc.id)) {
                                        const pData = pDoc.data();
                                        const pResp = pData.responsable ? pData.responsable.trim() : "Todos";
                                        const allowedNames = (userAllowedNames && userAllowedNames.length > 0) ? userAllowedNames : [userName];
                                        if (pResp === "Todos" || allowedNames.some(name => normalize(pResp).includes(normalize(name)))) {
                                            hasOwnProduct = true;
                                        }
                                    }
                                });
                                if (hasOwnProduct) {
                                    provs.push(doc.id);
                                }
                            } catch (err) {
                                console.error(`Error al filtrar borrador del proveedor ${doc.id}:`, err);
                            }
                        }
                    }
                }
            }
        }

        cont.innerHTML = "";
        const sorted = provs.sort();

        if (sorted.length === 0) {
            cont.innerHTML = "<div style='text-align:center;padding:20px;color:#999'>No hay listas activas.<br><small>Si acabas de borrar una, crea un pedido nuevo desde el Admin.</small></div>";
            return;
        }

        sorted.forEach(p => {
            const div = document.createElement("div");
            div.className = "v9-card";

            // Botón de borrar con stopPropagation
            let btnDel = `<div onclick="event.stopPropagation(); v9_borrarBorradorDirecto('${p}')" style="background:#ffebee; width:36px; height:36px; border-radius:50%; display:flex; align-items:center; justify-content:center; color:#d32f2f; cursor:pointer"><span class="material-icons-round" style="font-size:20px">delete</span></div>`;

            // Click principal
            div.setAttribute("onclick", `v9_abrirProveedorResumen('${p}')`);

            div.innerHTML = `
               <div style="font-weight:600; font-size:16px">${p}</div>
               <div style="display:flex; align-items:center; gap:10px">
                   ${btnDel}
                   <span class="material-icons-round" style="color:#ccc">chevron_right</span>
               </div>
            `;
            cont.appendChild(div);
        });
    } catch (e) {
        console.error(e);
        cont.innerHTML = "<div style='text-align:center;color:red;padding:20px'>Error cargando lista: " + e.message + "</div>";
    }
}

function v9_borrarBorradorDirecto(provName) {
    haptic();
    if (!confirm(`⚠️ ¿Borrar la lista de ${provName}?\n(Desaparecerá para todos)`)) return;

    db.collection("borradores").doc(provName).delete()
        .then(() => {
            v9_cargarProveedoresResumen();
        })
        .catch(e => {
            console.log("Error borrando:", e);
            v9_cargarProveedoresResumen();
        });
}

/*
function v9_cargarHistorialDashboard() {
   // ... (Function disabled - Duplicate of v8_cargarDashboardHistorial)
   console.warn("Legacy function v9_cargarHistorialDashboard called - Ignoring");
}
*/

async function v9_abrirProveedorResumen(provName) {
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
        const doc = await db.collection("borradores").doc(provName).get();
        if (!doc.exists) { document.getElementById("v9-prod-list").innerHTML = "Borrador vacío."; return; }

        v9_currentData = doc.data();
        v9_currentData.catalogoNombres = {};
        v9_currentData.catalogoCategorias = {};
        v9_currentData.catalogoUnidades = {};
        v9_currentData.catalogoPrecios = {};
        v9_currentData.catalogoPesos = {};
        v9_currentData.catalogoIvas = {};
        v9_currentData.catalogoResponsables = {};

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
    const pesos = v9_currentData.catalogoPesos || {};
    const ivas = v9_currentData.catalogoIvas || {};

    let totalLector = 0;
    for (let k in items) {
        if (items[k] > 0 && (precios[k] !== undefined && precios[k] !== null && precios[k] !== "")) {
            const pBase = typeof precios[k] === 'number' ? precios[k] : parseFloat(precios[k].toString().replace(',', '.'));
            const ivaVal = parseFloat(ivas[k]) || 0;

            // CALCULO v94: Base + IVA
            const pConIva = pBase * (1 + ivaVal / 100);

            const pPeso = (pesos[k] && parseFloat(pesos[k]) > 0) ? parseFloat(pesos[k]) : parseFloat(items[k]);

            if (!isNaN(pBase)) totalLector += pConIva * pPeso;
        }
    }

    const tituloDiv = document.getElementById("v9-prov-title");
    if (!tituloDiv.innerHTML.includes("Est:")) {
        tituloDiv.innerHTML = `${currentLectorProv} <div style="font-size:13px; color:#28a745; margin-top:-2px; font-weight:600">Est: ${totalLector.toFixed(2)}€</div>`;
    } else {
        tituloDiv.innerHTML = `${currentLectorProv} <div style="font-size:13px; color:#28a745; margin-top:-2px; font-weight:600">Est: ${totalLector.toFixed(2)}€</div>`;
    }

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

        const precioVal = item.precio !== undefined && item.precio !== null ? item.precio : "";
        const ivaVal = parseFloat(ivas[item.id]) || 0;

        let finalPriceHtml = "";
        const precNum = typeof precioVal === 'number' ? precioVal : parseFloat(precioVal.toString().replace(',', '.'));

        // Calculo SOLO VISUAL: Base * (1 + IVA)
        if (!isNaN(precNum) && precNum > 0) {
            const pFinal = (precNum * (1 + ivaVal / 100)).toFixed(2);
            finalPriceHtml = `<div class="v9-prod-price-final">${pFinal}€</div>`;
        }

        // --- CORRECCIÓN: Buscamos el nombre real en la lista global ---
        const prodReal = allProducts.find(p => p.id === item.id);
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

    const footHtml = typeof getAssistantFooterHtml === 'function' ? getAssistantFooterHtml() : '';
    html += footHtml;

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
    if (v9_checkedIds.has(id)) v9_checkedIds.delete(id);
    else v9_checkedIds.add(id);
    v9_renderListaLector();
}

async function v9_borrarPedidoActual() {
    haptic();
    if (!currentLectorProv) return;
    if (!confirm(`⚠️ ¿CONFIRMAS QUE HA LLEGADO LA MERCANCÍA?\n\nEsto borrará la lista de ${currentLectorProv} para todos.`)) return;
    try {
        await db.collection("borradores").doc(currentLectorProv).delete();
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
function initVersionWatcher() {
    db.collection("system").doc("config").onSnapshot((doc) => {
        if (doc.exists) {
            const serverVersion = doc.data().version;

            // Usamos la variable global correcta
            console.log(`📡 Verificando: App [${CURRENT_CLIENT_VERSION}] vs Server [${serverVersion}]`);

            // SI LA VERSIÓN DEL SERVIDOR ES MAYOR -> EL CLIENTE ESTÁ OBSOLETO -> ACTUALIZAMOS
            // (Evitamos bucles si el cliente es más nuevo que el servidor, p.ej. en desarrollo o si falla el script de sync)
            if (serverVersion && parseFloat(serverVersion) > parseFloat(CURRENT_CLIENT_VERSION)) {
                console.warn("⚠️ NUEVA VERSIÓN DISPONIBLE. ACTUALIZANDO...");
                forceUpdate(serverVersion);
            } else if (serverVersion && serverVersion !== CURRENT_CLIENT_VERSION) {
                 console.log("ℹ️ Versión local diferente pero no obsoleta (Probablemente más nueva). No se fuerza recarga.");
            }
        }
    });
}

let isForceUpdating = false;

async function forceUpdate(newVersion) {
    if (isForceUpdating) return;
    isForceUpdating = true;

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

    // 4. Redirección con timestamp para romper caché HTTP en móviles
    setTimeout(() => {
        const cleanUrl = window.location.origin + window.location.pathname + '?_t=' + Date.now();
        window.location.replace(cleanUrl);
    }, 1200);
}

// --- ARRANQUE DE LA APP ---
// (Esto es vital, si no está, la app no hace nada)
iniciarApp();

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
window.v8_toggleFiltro = v8_toggleFiltro;
window.v8_toggleExpansion = v8_toggleExpansion;
window.v8_borrarBorrador = v8_borrarBorrador;
window.v8_anadirManual = v8_anadirManual;
window.v8_getNombreManual = v8_getNombreManual;
window.v8_formatProductName = v8_formatProductName;
window.v8_historialSimple = v8_historialSimple;
window.v8_compartir = v8_compartir;
window.guardarPedidoFinal = guardarPedidoFinal;
window.v8_copiarTextoHistorial = v8_copiarTextoHistorial;
window.v8_cargarPedidoHistorial = v8_cargarPedidoHistorial;
window.v9_volverInicio = v9_volverInicio;
window.v9_abrirModalCompartir = v9_abrirModalCompartir;
window.cerrarModalCompartirLector = cerrarModalCompartirLector;
window.v9_actualizarTextoCompartirModal = v9_actualizarTextoCompartirModal;
window.v9_enviarCompartirCanal = v9_enviarCompartirCanal;
window.toggleAssistantModal = toggleAssistantModal;
window.v9_toggleSortMode = v9_toggleSortMode;
window.v9_borrarPedidoActual = v9_borrarPedidoActual;
window.v8_eliminarPedidoHistorial = v8_eliminarPedidoHistorial;
window.v8_verDetalleDesdeDashboard = v8_verDetalleDesdeDashboard_v2;
window.toggleFav = toggleFav;
window.v8_editarNota = v8_editarNota;
window.v8_actualizarPesoProducto = v8_actualizarPesoProducto;
window.v8_actualizarPrecioProducto = v8_actualizarPrecioProducto;
window.v8_verHistorialPrecios = v8_verHistorialPrecios;
window.v8_verInfoEscandallo = v8_verInfoEscandallo;
window.v8_actualizarIVAProducto = v8_actualizarIVAProducto;
window.v8_setQty = v8_setQty;
window.v8_toggleCat = v8_toggleCat;
window.v8_verDetalleHistorial = v8_verDetalleHistorial;
window.v9_borrarBorradorDirecto = v9_borrarBorradorDirecto;
window.v9_abrirProveedorResumen = v9_abrirProveedorResumen;
window.v9_toggleCheck = v9_toggleCheck;
window.v8_entrarModoLector = v8_entrarModoLector;
window.v9_salirModoLector = v9_salirModoLector;

// === HERRAMIENTAS DEL LECTOR (FAB + CALCULADORA + COMPARADOR) ===

// Estado de la calculadora
let calcExpression = "";
let calcResult = 0;
let calcHistory = JSON.parse(localStorage.getItem("rail_calc_history") || "[]");
let unitHistory = JSON.parse(localStorage.getItem("rail_unit_history") || "[]");

// Toggle FAB Speed Dial
function toggleToolsFab() {
    haptic();
    const fab = document.getElementById("toolsFab");
    const icon = document.getElementById("toolsFabIcon");
    if (!fab || !icon) return;
    fab.classList.toggle("open");
    icon.textContent = fab.classList.contains("open") ? "close" : "build";
}

// Abrir/Cerrar Calculadora
function openCalculator() {
    haptic();
    toggleToolsFab();
    document.getElementById("modalCalculadora").classList.add("active");
    renderCalcHistory();
}

function closeCalculator() {
    document.getElementById("modalCalculadora").classList.remove("active");
}

// Funciones de la Calculadora
function calcNum(n) {
    haptic('light');
    if (calcExpression === "0" && n !== ".") calcExpression = "";
    calcExpression += n;
    updateCalcDisplay();
}

function calcOp(op) {
    haptic('light');
    if (calcExpression === "") calcExpression = "0";
    const lastChar = calcExpression.slice(-1);
    if (["+", "-", "*", "/"].includes(lastChar)) {
        calcExpression = calcExpression.slice(0, -1);
    }
    calcExpression += op;
    updateCalcDisplay();
}

function calcClear() {
    haptic();
    calcExpression = "";
    calcResult = 0;
    updateCalcDisplay();
}

function calcBackspace() {
    haptic('light');
    calcExpression = calcExpression.slice(0, -1);
    updateCalcDisplay();
}

function calcPercent() {
    haptic('light');
    try {
        const val = eval(calcExpression);
        calcExpression = String(val / 100);
        updateCalcDisplay();
    } catch (e) { }
}

function calcEquals() {
    haptic('success');
    try {
        const original = calcExpression;
        calcResult = eval(calcExpression);
        // Redondear a 2 decimales
        calcResult = Math.round(calcResult * 100) / 100;
        
        // Guardar en historial
        const displayOp = original
            .replace(/\*/g, "×")
            .replace(/\//g, "÷")
            .replace(/-/g, "−");
        calcHistory.unshift({ expr: displayOp, result: calcResult });
        if (calcHistory.length > 10) calcHistory.pop();
        localStorage.setItem("rail_calc_history", JSON.stringify(calcHistory));
        
        calcExpression = String(calcResult);
        updateCalcDisplay();
        renderCalcHistory();
    } catch (e) {
        document.getElementById("calcDisplay").textContent = "Error";
    }
}

function updateCalcDisplay() {
    const display = document.getElementById("calcDisplay");
    const formatted = calcExpression
        .replace(/\*/g, "×")
        .replace(/\//g, "÷")
        .replace(/-/g, "−");
    display.textContent = formatted || "0";
}

function renderCalcHistory() {
    const list = document.getElementById("calcHistoryList");
    if (calcHistory.length === 0) {
        list.innerHTML = '<div style="color:#999; font-size:12px">Sin historial</div>';
        return;
    }
    list.innerHTML = calcHistory.map(h => `
        <div class="calc-history-item">
            <span>${h.expr}</span>
            <span class="calc-history-result">= ${h.result}</span>
        </div>
    `).join("");
}

function copyCalcResult() {
    haptic('success');
    const result = calcExpression || "0";
    navigator.clipboard.writeText(result).then(() => {
        alert("📋 Copiado: " + result);
    });
}

// === COMPARADOR €/UNIDAD ===

function openUnitCalculator() {
    haptic();
    toggleToolsFab();
    document.getElementById("modalUnitCalc").classList.add("active");
    renderUnitHistory();
}

function closeUnitCalculator() {
    document.getElementById("modalUnitCalc").classList.remove("active");
}

function calculateUnitPrice() {
    const price = parseFloat(document.getElementById("unitPrice").value);
    const qty = parseFloat(document.getElementById("unitQty").value);
    const unit = document.getElementById("unitType").value;
    const resultDiv = document.getElementById("unitResult");
    
    if (isNaN(price) || isNaN(qty) || qty <= 0 || price <= 0) {
        resultDiv.innerHTML = '';
        return;
    }
    
    // Convertir a unidad base (kg o L)
    let baseQty = qty;
    let baseUnit = unit;
    let fractionUnit = "";
    let fractionQty = 100;
    
    switch (unit) {
        case "g":
            baseQty = qty / 1000;
            baseUnit = "kg";
            fractionUnit = "100g";
            break;
        case "ml":
            baseQty = qty / 1000;
            baseUnit = "L";
            fractionUnit = "100ml";
            break;
        case "cl":
            baseQty = qty / 100;
            baseUnit = "L";
            fractionUnit = "100ml";
            fractionQty = 100;
            break;
        case "kg":
            fractionUnit = "100g";
            break;
        case "L":
            fractionUnit = "100ml";
            break;
        case "ud":
            fractionUnit = "";
            break;
    }
    
    const pricePerBase = price / baseQty;
    const priceRounded = Math.round(pricePerBase * 100) / 100;
    
    let secondaryHtml = "";
    if (fractionUnit && baseUnit !== "ud") {
        const priceFraction = pricePerBase / 10;
        secondaryHtml = `<div class="unit-result-secondary">📦 ${priceFraction.toFixed(2)} €/${fractionUnit}</div>`;
    }
    
    resultDiv.innerHTML = `
        <div class="unit-result-main">💰 ${priceRounded.toFixed(2)} €/${baseUnit}</div>
        ${secondaryHtml}
    `;
}

function copyUnitResult() {
    haptic('success');
    const resultDiv = document.getElementById("unitResult");
    const mainResult = resultDiv.querySelector(".unit-result-main");
    if (mainResult) {
        const text = mainResult.textContent.replace("💰 ", "");
        navigator.clipboard.writeText(text).then(() => {
            alert("📋 Copiado: " + text);
        });
    }
}

function saveUnitCalc() {
    haptic('success');
    const price = parseFloat(document.getElementById("unitPrice").value);
    const qty = parseFloat(document.getElementById("unitQty").value);
    const unit = document.getElementById("unitType").value;
    
    if (isNaN(price) || isNaN(qty) || qty <= 0 || price <= 0) {
        alert("Introduce datos válidos primero");
        return;
    }
    
    // Calcular precio base
    let baseQty = qty;
    let baseUnit = unit;
    
    switch (unit) {
        case "g": baseQty = qty / 1000; baseUnit = "kg"; break;
        case "ml": baseQty = qty / 1000; baseUnit = "L"; break;
        case "cl": baseQty = qty / 100; baseUnit = "L"; break;
    }
    
    const pricePerBase = (price / baseQty).toFixed(2);
    
    unitHistory.unshift({
        desc: `${qty}${unit} × ${price.toFixed(2)}€`,
        result: `${pricePerBase} €/${baseUnit}`
    });
    
    if (unitHistory.length > 10) unitHistory.pop();
    localStorage.setItem("rail_unit_history", JSON.stringify(unitHistory));
    
    renderUnitHistory();
    
    // Limpiar campos
    document.getElementById("unitPrice").value = "";
    document.getElementById("unitQty").value = "";
    document.getElementById("unitResult").innerHTML = '';
    
    alert("✅ Guardado en historial");
}

function renderUnitHistory() {
    const list = document.getElementById("unitHistoryList");
    if (unitHistory.length === 0) {
        list.innerHTML = '<div style="color:#999; font-size:12px">Sin historial</div>';
        return;
    }
    list.innerHTML = unitHistory.map(h => `
        <div class="unit-history-item">
            <div class="unit-hist-desc">${h.desc}</div>
            <div class="unit-hist-result">→ ${h.result}</div>
        </div>
    `).join("");
}

// --- UTILIDADES DE MANTENIMIENTO ---
async function v8_limpiarCacheSystem() {
    if(!confirm("⚠️ ¿BORRAR TODA LA CACHÉ Y DATOS LOCALES?\n\nEsto solucionará problemas de sincronización en este PC, pero tendrás que volver a iniciar sesión.")) return;
    
    try {
        // 1. Desregistrar Service Workers
        if ('serviceWorker' in navigator) {
            const regs = await navigator.serviceWorker.getRegistrations();
            for(let r of regs) await r.unregister();
        }
        
        // 2. Limpiar Caché de la API de Caches
        if ('caches' in window) {
            const keys = await caches.keys();
            for(let k of keys) await caches.delete(k);
        }

        // 3. Finalizar Firestore y limpiar persistencia
        // (Intentamos hacerlo elegante)
        await db.terminate();
        await db.clearPersistence();

        alert("✅ Caché técnica borrada. Reiniciando App...");
        window.location.reload(true);
    } catch (e) {
        alert("Error limpiando: " + e.message);
        window.location.reload(true);
    }
}

// Exportar funciones de herramientas al scope global
window.toggleToolsFab = toggleToolsFab;
window.openCalculator = openCalculator;
window.closeCalculator = closeCalculator;
window.calcNum = calcNum;
window.calcOp = calcOp;
window.calcClear = calcClear;
window.calcBackspace = calcBackspace;
window.calcPercent = calcPercent;
window.calcEquals = calcEquals;
window.copyCalcResult = copyCalcResult;
window.openUnitCalculator = openUnitCalculator;
window.closeUnitCalculator = closeUnitCalculator;
window.calculateUnitPrice = calculateUnitPrice;
window.copyUnitResult = copyUnitResult;
window.saveUnitCalc = saveUnitCalc;
window.v8_limpiarCacheSystem = v8_limpiarCacheSystem;
window.v8_cambiarModoEntrada = v8_cambiarModoEntrada;
window.v8_setInventory = v8_setInventory;

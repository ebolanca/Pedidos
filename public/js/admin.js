/* public/js/admin.js - Gestor de Catálogo y Parámetros optimizado para móviles */
import { firebaseConfig, ADMIN_EMAILS, MAPA_USUARIOS } from './config.js?v=13.4.4';

// Inicializar Firebase
if (!firebase.apps.length) firebase.initializeApp(firebaseConfig);
const db = firebase.firestore();
const auth = firebase.auth();

// Variables de estado local
const DEFAULT_LECTOR_PROVS = ["Chinos", "Inde", "Vecino", "Mercadona", "Mercamadrid", "Supeco", "Makro"];
let allProducts = [];
let allSuppliers = [];
let uniqueCategories = [];
let uniqueResponsibles = [];
let activeTab = 'productos';
let selectionMode = false;
let selectedProductIds = new Set();

// --- 1. CONTROL DE ACCESO (AUTENTICACIÓN) ---
auth.onAuthStateChanged(async user => {
    if (user) {
        const email = user.email ? user.email.trim().toLowerCase() : '';
        if (!ADMIN_EMAILS.map(e => e.toLowerCase()).includes(email)) {
            alert("Acceso denegado: No tienes permisos de administrador.");
            auth.signOut().then(() => {
                window.location.href = "login.html";
            });
            return;
        }

        // AUTO-MIGRACIÓN DE MAPA_USUARIOS A FIRESTORE SI ESTÁ VACÍO
        try {
            const personalRef = db.collection("personal");
            const snapshot = await personalRef.limit(1).get();
            if (snapshot.empty) {
                console.log("Migrando MAPA_USUARIOS a Firestore...");
                const batch = db.batch();
                for (const [correo, nombre] of Object.entries(MAPA_USUARIOS)) {
                    batch.set(personalRef.doc(correo), {
                        email: correo,
                        nombre: nombre,
                        rol: ADMIN_EMAILS.includes(correo) ? "admin" : "worker"
                    });
                }
                await batch.commit();
                console.log("Migración de personal completada.");
            }
        } catch(e) {
            console.error("Error en auto-migración de personal:", e);
        }

        // Obtener nombre del usuario actual desde Firestore
        let nombreAdmin = 'Admin';
        try {
            const docUser = await db.collection("personal").doc(email).get();
            if (docUser.exists) {
                nombreAdmin = docUser.data().nombre || 'Admin';
            } else {
                // Si no existe pero es admin, lo agregamos
                await db.collection("personal").doc(email).set({
                    email: email,
                    nombre: MAPA_USUARIOS[email] || 'Admin',
                    rol: 'admin'
                });
                nombreAdmin = MAPA_USUARIOS[email] || 'Admin';
            }
        } catch(e) {
            console.error("Error al cargar datos del usuario admin:", e);
            nombreAdmin = MAPA_USUARIOS[email] || 'Admin'; // fallback
        }

        document.getElementById("authStatus").innerHTML = `
            <span style="color:#10b981; font-weight:600; display:flex; align-items:center; gap:4px">
                <span class="material-icons-round" style="font-size:16px">admin_panel_settings</span>
                ${nombreAdmin}
            </span>
        `;
        habilitarBotonesCSV();
        inicializarGestor();
    } else {
        window.location.href = "login.html";
    }
});

function habilitarBotonesCSV() {
    const btnImport = document.getElementById("btnImport");
    if (btnImport) {
        btnImport.innerText = "🚀 PROCESAR IMPORTACIÓN CSV";
        btnImport.disabled = false;
    }
}

// --- 2. INICIALIZACIÓN Y CARGA DE DATOS ---
async function inicializarGestor() {
    try {
        // Cargar responsables desde Firestore (colección personal)
        const personalSnap = await db.collection("personal").get();
        let staffNames = [];
        if (!personalSnap.empty) {
            personalSnap.forEach(doc => {
                const data = doc.data();
                if (data.nombre) staffNames.push(data.nombre);
            });
            staffNames = Array.from(new Set(staffNames));
        } else {
            // Fallback si por alguna razón falla la carga
            staffNames = Array.from(new Set(Object.values(MAPA_USUARIOS)));
        }
        
        staffNames.sort((a, b) => a.localeCompare(b));
        uniqueResponsibles = ['Todos', ...staffNames];

        // Llenar select de responsables en modal de productos
        const respSelect = document.getElementById("prod-responsible");
        if (respSelect) {
            respSelect.innerHTML = "";
            uniqueResponsibles.forEach(r => {
                const opt = document.createElement("option");
                opt.value = r;
                opt.innerText = r;
                respSelect.appendChild(opt);
            });
        }

        // --- ACTUALIZAR LA VERSIÓN DEL SISTEMA EN FIRESTORE ---
        const CLIENT_VERSION = "13.4.3";
        try {
            await db.collection("system").doc("config").set({
                version: CLIENT_VERSION,
                updatedAt: firebase.firestore.FieldValue.serverTimestamp()
            }, { merge: true });
            console.log("✅ Versión del sistema sincronizada con Firestore:", CLIENT_VERSION);
        } catch (verErr) {
            console.warn("⚠️ No se pudo sincronizar la versión del sistema en Firestore:", verErr);
        }

        await cargarDatos();
        
        // Ejecutar migración silenciosa en segundo plano para limpiar responsables antiguos
        setTimeout(ejecutarMigracionResponsables, 2000);

        // Verificar sincronización automática de precios de los lunes
        setTimeout(verificarYSincronizarPreciosLunesAutomatico, 3500);
    } catch (e) {
        console.error("Error al inicializar el gestor:", e);
        showToast("Error al cargar la base de datos", "error");
    }
}

async function ejecutarMigracionResponsables() {
    try {
        let batch = db.batch();
        let ops = 0;
        let countProds = 0;
        let countProvs = 0;

        // 1. Migrar responsables en la colección de proveedores
        const snapProvs = await db.collection("proveedores").get();
        for (const doc of snapProvs.docs) {
            const data = doc.data();
            let responsables = data.responsables || [];
            let changedProv = false;
            
            const index = responsables.findIndex(r => r === "Jazmín y Aarón" || r === "Jazmín y Aaron");
            if (index !== -1) {
                responsables.splice(index, 1);
                if (!responsables.includes("Jazmín")) responsables.push("Jazmín");
                if (!responsables.includes("Aarón")) responsables.push("Aarón");
                changedProv = true;
            }

            // También normalizar cualquier "Aaron" sin acento a "Aarón"
            const aaronIndex = responsables.indexOf("Aaron");
            if (aaronIndex !== -1) {
                responsables[aaronIndex] = "Aarón";
                changedProv = true;
            }

            if (changedProv) {
                // Eliminar posibles duplicados
                responsables = [...new Set(responsables)];
                batch.update(doc.ref, { responsables: responsables });
                ops++;
                countProvs++;
            }

            // 2. Migrar productos de este proveedor
            const snapProds = await doc.ref.collection("productos").get();
            for (const pDoc of snapProds.docs) {
                const pData = pDoc.data();
                let needUpdate = false;
                let newResponsable = pData.responsable;

                if (pData.responsable === "Jazmín y Aarón" || pData.responsable === "Jazmín y Aaron") {
                    newResponsable = "Aarón";
                    needUpdate = true;
                } else if (pData.responsable === "Aaron") {
                    newResponsable = "Aarón";
                    needUpdate = true;
                }

                if (needUpdate) {
                    batch.update(pDoc.ref, { responsable: newResponsable });
                    ops++;
                    countProds++;
                }

                if (ops >= 450) {
                    await batch.commit();
                    batch = db.batch();
                    ops = 0;
                }
            }
        }

        if (ops > 0) {
            await batch.commit();
        }

        if (countProds > 0 || countProvs > 0) {
            console.log(`✅ MIGRACIÓN: Se actualizaron ${countProds} productos y ${countProvs} proveedores con responsables dobles o sin tilde a 'Aarón' / 'Jazmín'.`);
            showToast(`Migrados ${countProds} productos antiguos a Aarón`, "success");
            await cargarDatos();
        }
    } catch (e) {
        console.error("Error al ejecutar migración de responsables:", e);
    }
}

async function cargarDatos() {
    // Preservar valores de filtros antes de vaciar/recargar
    const filterProv = document.getElementById("filter-proveedor");
    const filterCat = document.getElementById("filter-categoria");
    const filterProvEncargado = document.getElementById("filter-prov-encargado");
    const prevFilterProvVal = filterProv ? filterProv.value : "";
    const prevFilterCatVal = filterCat ? filterCat.value : "";
    const prevFilterProvEncargadoVal = filterProvEncargado ? filterProvEncargado.value : "";

    // Mostrar cargando
    document.getElementById("prods-loading").style.display = "flex";
    document.getElementById("prods-grid").style.display = "none";
    document.getElementById("prods-empty").style.display = "none";
    document.getElementById("provs-loading").style.display = "flex";
    document.getElementById("provs-grid").style.display = "none";
    document.getElementById("provs-empty").style.display = "none";

    try {
        // 1. Cargar proveedores
        const snapProvs = await db.collection("proveedores").get();
        allSuppliers = [];
        const responsablesSet = new Set();
        snapProvs.forEach(doc => {
            const data = doc.data();
            let isEnLector = data.enLector;
            if (isEnLector === undefined) {
                isEnLector = DEFAULT_LECTOR_PROVS.includes(doc.id);
                // Guardar en Firestore para persistir el valor migrado
                doc.ref.set({ enLector: isEnLector }, { merge: true }).catch(console.error);
            }
            allSuppliers.push({
                id: doc.id,
                ...data,
                enLector: isEnLector
            });
            if (data.responsables && Array.isArray(data.responsables)) {
                data.responsables.forEach(r => {
                    if (r !== "Todos") responsablesSet.add(r);
                });
            }
        });
        allSuppliers.sort((a, b) => a.id.localeCompare(b.id));

        // Llenar select de encargados en la pestaña de proveedores
        if (filterProvEncargado) {
            filterProvEncargado.innerHTML = '<option value="">-- Todos los Encargados --</option>';
            const uniqueResponsables = Array.from(responsablesSet).sort();
            uniqueResponsables.forEach(r => {
                filterProvEncargado.innerHTML += `<option value="${r}">${r}</option>`;
            });
            filterProvEncargado.value = prevFilterProvEncargadoVal;
        }

        // Llenar select de proveedores en los filtros
        const prodProvSelect = document.getElementById("prod-supplier");
        if (filterProv) {
            filterProv.innerHTML = '<option value="">-- Todos los Proveedores --</option>';
            allSuppliers.forEach(s => {
                filterProv.innerHTML += `<option value="${s.id}">${s.id}</option>`;
            });
            // Restaurar filtro
            filterProv.value = prevFilterProvVal;
        }
        if (prodProvSelect) {
            prodProvSelect.innerHTML = '<option value="">-- Selecciona Proveedor --</option>';
            allSuppliers.forEach(s => {
                prodProvSelect.innerHTML += `<option value="${s.id}">${s.id}</option>`;
            });
        }

        // 2. Cargar todos los productos de todos los proveedores
        allProducts = [];
        const categoriesSet = new Set();

        for (const prov of allSuppliers) {
            const snapProds = await db.collection("proveedores").doc(prov.id).collection("productos").get();
            snapProds.forEach(doc => {
                const data = doc.data();
                allProducts.push({
                    id: doc.id,
                    supplierId: prov.id,
                    ...data
                });
                if (data.categoria) categoriesSet.add(data.categoria.trim());
            });
        }

        // Cargar categorías únicas
        uniqueCategories = Array.from(categoriesSet);
        uniqueCategories.sort();

        // Llenar select de categorías en los filtros
        if (filterCat) {
            filterCat.innerHTML = '<option value="">-- Todas las Categorías --</option>';
            uniqueCategories.forEach(c => {
                filterCat.innerHTML += `<option value="${c}">${c}</option>`;
            });
            // Restaurar filtro
            filterCat.value = prevFilterCatVal;
        }

        // Ocultar spinners y renderizar
        document.getElementById("prods-loading").style.display = "none";
        document.getElementById("provs-loading").style.display = "none";

        renderProductos();
        renderProveedores();

    } catch (e) {
        console.error("Error al cargar datos desde Firestore:", e);
        showToast("Error al cargar datos", "error");
    }
}

// --- 3. RENDERIZACIÓN ---

function renderProductos() {
    const grid = document.getElementById("prods-grid");
    const emptyState = document.getElementById("prods-empty");
    grid.innerHTML = "";

    const searchVal = document.getElementById("prod-search").value.toLowerCase().trim();
    const filterProvVal = document.getElementById("filter-proveedor").value;
    const filterCatVal = document.getElementById("filter-categoria").value;
    const onlyNoPrice = document.getElementById("filter-no-price")?.checked || false;

    const filtered = allProducts.filter(p => {
        const matchesSearch = p.nombre ? p.nombre.toLowerCase().includes(searchVal) : false;
        const matchesProv = filterProvVal ? p.supplierId === filterProvVal : true;
        const matchesCat = filterCatVal ? p.categoria === filterCatVal : true;
        const matchesNoPrice = !onlyNoPrice || (!p.precio || parseFloat(p.precio) <= 0 || isNaN(parseFloat(p.precio)));
        return matchesSearch && matchesProv && matchesCat && matchesNoPrice;
    });

    // Ordenar alfabéticamente
    filtered.sort((a, b) => (a.nombre || '').localeCompare(b.nombre || ''));

    if (filtered.length === 0) {
        grid.style.display = "none";
        emptyState.style.display = "block";
        return;
    }

    emptyState.style.display = "none";
    grid.style.display = "grid";

    filtered.forEach(p => {
        const card = document.createElement("div");
        
        const isSelected = selectedProductIds.has(p.id);
        if (isSelected) {
            card.className = "product-card selected";
        } else {
            card.className = "product-card";
        }

        const hasPrecio = p.precio && parseFloat(p.precio) > 0;
        const precioStr = hasPrecio ? `${parseFloat(p.precio).toFixed(2)}€` : 'Sin Precio';
        const precioBadgeStyle = hasPrecio ? '' : 'style="background:#fef3c7; color:#92400e; border:1px solid #fde68a;"';
        const ivaStr = p.iva ? `(IVA ${p.iva}%)` : '';

        if (selectionMode) {
            const checkIcon = isSelected ? 'check_box' : 'check_box_outline_blank';
            card.innerHTML = `
                <span class="material-icons-round card-checkbox-icon" onclick="event.stopPropagation(); toggleSelectProduct('${p.id}')">${checkIcon}</span>
                <div class="card-header" onclick="toggleSelectProduct('${p.id}')" style="cursor: pointer;">
                    <h4 class="card-title" style="padding-right: 28px;">${p.nombre}</h4>
                    <div class="card-subtitle">${p.supplierId}</div>
                </div>
                <div class="card-details" onclick="toggleSelectProduct('${p.id}')" style="cursor: pointer; flex-grow: 1;">
                    <span class="badge badge-blue">
                        <span class="material-icons-round" style="font-size: 12px">label</span>
                        ${p.categoria || 'General'}
                    </span>
                    <span class="badge badge-orange">
                        <span class="material-icons-round" style="font-size: 12px">person</span>
                        ${p.responsable || 'Todos'}
                    </span>
                    <span class="badge badge-gray">
                        <span class="material-icons-round" style="font-size: 12px">inventory</span>
                        1 ${p.unidad || 'ud'}
                    </span>
                    <span class="badge badge-green" ${precioBadgeStyle}>
                        <span class="material-icons-round" style="font-size: 12px">payments</span>
                        ${precioStr} ${ivaStr}
                    </span>
                </div>
            `;
        } else {
            card.innerHTML = `
                <button class="btn-delete-card" style="position: absolute; top: 12px; right: 12px; border: none; background: #fee2e2; color: #ef4444; width: 32px; height: 32px; border-radius: 50%; display: flex; justify-content: center; align-items: center; cursor: pointer;" onclick="event.stopPropagation(); borrarProductoConfirmar('${p.id}', '${p.supplierId}', '${p.nombre.replace(/'/g, "\\'")}')">
                    <span class="material-icons-round" style="font-size: 18px">delete</span>
                </button>
                <div class="card-header" onclick="abrirModalProducto('${p.id}')" style="cursor: pointer;">
                    <h4 class="card-title">${p.nombre}</h4>
                    <div class="card-subtitle">${p.supplierId}</div>
                </div>
                <div class="card-details" onclick="abrirModalProducto('${p.id}')" style="cursor: pointer; flex-grow: 1;">
                    <span class="badge badge-blue">
                        <span class="material-icons-round" style="font-size: 12px">label</span>
                        ${p.categoria || 'General'}
                    </span>
                    <span class="badge badge-orange">
                        <span class="material-icons-round" style="font-size: 12px">person</span>
                        ${p.responsable || 'Todos'}
                    </span>
                    <span class="badge badge-gray">
                        <span class="material-icons-round" style="font-size: 12px">inventory</span>
                        1 ${p.unidad || 'ud'}
                    </span>
                    <span class="badge badge-green" ${precioBadgeStyle}>
                        <span class="material-icons-round" style="font-size: 12px">payments</span>
                        ${precioStr} ${ivaStr}
                    </span>
                </div>
                <div class="card-actions">
                    <button class="btn-card-action btn-edit" onclick="abrirModalProducto('${p.id}')">
                        <span class="material-icons-round">edit</span> Editar
                    </button>
                </div>
            `;
        }
        grid.appendChild(card);
    });
}

function renderProveedores() {
    const grid = document.getElementById("provs-grid");
    const emptyState = document.getElementById("provs-empty");
    const filterEncargadoVal = document.getElementById("filter-prov-encargado") ? document.getElementById("filter-prov-encargado").value : "";
    grid.innerHTML = "";

    let filteredSuppliers = allSuppliers;
    if (filterEncargadoVal) {
        filteredSuppliers = allSuppliers.filter(s => {
            const responsables = s.responsables || [];
            return responsables.includes("Todos") || responsables.includes(filterEncargadoVal);
        });
    }

    if (filteredSuppliers.length === 0) {
        grid.style.display = "none";
        emptyState.style.display = "block";
        return;
    }

    emptyState.style.display = "none";
    grid.style.display = "grid";

    filteredSuppliers.forEach(s => {
        const card = document.createElement("div");
        card.className = "supplier-card";

        const responsables = s.responsables || [];
        const isTodosAllowed = responsables.includes("Todos");
        
        let tagsHtml = "";
        if (isTodosAllowed) {
            tagsHtml = `<span class="badge badge-orange" style="font-weight:600">Todos (Cualquiera del personal)</span>`;
        } else if (responsables.length === 0) {
            tagsHtml = `<span class="badge badge-gray" style="font-style: italic">Nadie asignado (Solo administradores)</span>`;
        } else {
            responsables.forEach(r => {
                tagsHtml += `<span class="badge badge-blue">${r}</span> `;
            });
        }

        // Obtener recuento de productos
        const count = allProducts.filter(p => p.supplierId === s.id).length;
        const isLectorActive = s.enLector === true;

        card.innerHTML = `
            <button class="btn-lector-card ${isLectorActive ? 'active' : 'inactive'}" 
                    title="${isLectorActive ? 'Activo en Lector (Click para desactivar)' : 'Inactivo en Lector (Click para activar)'}" 
                    onclick="event.stopPropagation(); toggleProveedorLector('${s.id}', this)">
                <span class="material-icons-round" style="font-size: 18px">qr_code_scanner</span>
            </button>
            <button class="btn-delete-card" style="position: absolute; top: 12px; right: 12px; border: none; background: #fee2e2; color: #ef4444; width: 32px; height: 32px; border-radius: 50%; display: flex; justify-content: center; align-items: center; cursor: pointer;" onclick="event.stopPropagation(); borrarProveedorConfirmar('${s.id}')">
                <span class="material-icons-round" style="font-size: 18px">delete</span>
            </button>
            <div class="card-header">
                <h4 class="card-title">${s.id}</h4>
                <div class="card-subtitle clickable-prov-badge" 
                     style="background:#e0f2fe; color:#0369a1; cursor:pointer;" 
                     onclick="event.stopPropagation(); abrirModalProductosProveedor('${s.id}')"
                     title="Ver lista de productos de ${s.id}">
                    ${count} productos
                </div>
            </div>
            <div class="responsibles-list">
                <div class="responsibles-title">Autorizados para pedir:</div>
                <div class="responsibles-tags">
                    ${tagsHtml}
                </div>
            </div>
            <div class="card-actions">
                <button class="btn-card-action btn-edit" onclick="abrirModalProveedor('${s.id}')">
                    <span class="material-icons-round">edit</span> Configurar Responsables
                </button>
            </div>
        `;
        grid.appendChild(card);
    });
}

function filtrarCatalogo() {
    renderProductos();
}

function abrirModalProductosProveedor(provId) {
    if (!provId) return;

    // Filtrar los productos del proveedor actual
    const prods = allProducts.filter(p => p.supplierId === provId);
    prods.sort((a, b) => (a.nombre || '').localeCompare(b.nombre || ''));

    const modal = document.getElementById("modal-productos-proveedor");
    const titleEl = document.getElementById("modal-prov-prods-title");
    const contentEl = document.getElementById("modal-prov-prods-content");

    if (!modal || !titleEl || !contentEl) return;

    const countLabel = prods.length === 1 ? '1 producto' : `${prods.length} productos`;
    titleEl.innerText = `${provId} (${countLabel})`;

    if (prods.length === 0) {
        contentEl.innerHTML = `
            <div style="background: white; border: 1px solid var(--border); border-radius: var(--radius-md); padding: 32px 16px; text-align: center; color: var(--text-muted); font-size: 14px;">
                <span class="material-icons-round" style="font-size: 40px; color: #cbd5e1; display: block; margin-bottom: 8px;">inventory_2</span>
                No hay productos registrados para este proveedor.
            </div>
        `;
    } else {
        let itemsHtml = `<div style="background: white; border: 1px solid #e2e8f0; border-radius: 14px; padding: 4px 16px; box-shadow: 0 1px 3px rgba(0,0,0,0.02);">`;

        prods.forEach((p, idx) => {
            const isLast = idx === prods.length - 1;
            const borderStyle = isLast ? 'border-bottom: none;' : 'border-bottom: 1px solid #f1f5f9;';

            let extraInfo = '';
            if (p.precio && parseFloat(p.precio) > 0) {
                extraInfo = `<span style="font-weight: 700; color: #0284c7; font-size: 13px; white-space: nowrap; background: #f0f9ff; padding: 3px 8px; border-radius: 6px; border: 1px solid #e0f2fe;">${parseFloat(p.precio).toFixed(2)} €</span>`;
            } else if (p.unidad) {
                extraInfo = `<span style="font-weight: 600; color: #64748b; font-size: 12px; background: #f8fafc; padding: 3px 8px; border-radius: 6px; border: 1px solid #e2e8f0;">${p.unidad}</span>`;
            }

            let catSubtitle = '';
            if (p.categoria) {
                catSubtitle = `<span style="font-size: 11px; color: #64748b; font-weight: 500;">📁 ${p.categoria}</span>`;
            }

            itemsHtml += `
                <div style="padding: 10px 0; ${borderStyle} display: flex; justify-content: space-between; align-items: center; font-size: 14px; gap: 10px;">
                    <div style="display: flex; flex-direction: column; gap: 2px; flex: 1;">
                        <span style="font-weight: 600; color: #1e293b; line-height: 1.35;">${p.nombre}</span>
                        ${catSubtitle}
                    </div>
                    ${extraInfo}
                </div>
            `;
        });

        itemsHtml += `</div>`;
        contentEl.innerHTML = itemsHtml;
    }

    modal.classList.add("active");
}

function cerrarModalProductosProveedor() {
    const modal = document.getElementById("modal-productos-proveedor");
    if (modal) modal.classList.remove("active");
}


// --- 4. TABS & INTERFAZ ---
function switchTab(tab) {
    activeTab = tab;
    
    const panes = {
        'productos': document.getElementById("pane-productos"),
        'proveedores': document.getElementById("pane-proveedores"),
        'personal': document.getElementById("pane-personal")
    };
    
    const btns = {
        'productos': document.getElementById("tab-prods-btn"),
        'proveedores': document.getElementById("tab-provs-btn"),
        'personal': document.getElementById("tab-personal-btn")
    };

    Object.keys(panes).forEach(k => {
        if (panes[k]) panes[k].style.display = (k === tab) ? "block" : "none";
        if (btns[k]) {
            if (k === tab) btns[k].classList.add("active");
            else btns[k].classList.remove("active");
        }
    });

    if (tab === 'personal') {
        renderPersonal();
    }
}

function toggleBackupBody() {
    const body = document.getElementById("backup-body");
    const icon = document.getElementById("backup-icon");
    if (body.style.display === "none") {
        body.style.display = "block";
        icon.innerText = "keyboard_arrow_down";
    } else {
        body.style.display = "none";
        icon.innerText = "keyboard_arrow_right";
    }
}

// --- 5. OPERACIONES MODAL PRODUCTO ---
function abrirCrearNuevo() {
    if (activeTab === 'productos') {
        abrirModalProducto(null);
    } else {
        abrirModalProveedor(null);
    }
}

function abrirModalProducto(prodId) {
    const modal = document.getElementById("modal-producto");
    const title = document.getElementById("modal-prod-title");
    const form = document.getElementById("form-producto");
    
    form.reset();

    // Llenar selects
    const suppSelect = document.getElementById("prod-supplier");
    suppSelect.innerHTML = '<option value="">-- Selecciona Proveedor --</option>';
    allSuppliers.forEach(s => {
        suppSelect.innerHTML += `<option value="${s.id}">${s.id}</option>`;
    });

    if (prodId) {
        title.innerText = "Editar Producto";
        const prod = allProducts.find(p => p.id === prodId);
        if (prod) {
            document.getElementById("prod-id").value = prod.id;
            document.getElementById("prod-original-supplier").value = prod.supplierId;
            document.getElementById("prod-name").value = prod.nombre || '';
            document.getElementById("prod-price").value = prod.precio || '';
            document.getElementById("prod-unit").value = prod.unidad || '';
            document.getElementById("prod-formato-envase").value = prod.formatoEnvase || '';
            document.getElementById("prod-precio-base").checked = Boolean(prod.precioPorUnidadBase);
            document.getElementById("prod-conteo-ciego").checked = Boolean(prod.conteoCiego);
            document.getElementById("prod-category").value = prod.categoria || '';
            document.getElementById("prod-supplier").value = prod.supplierId;
            document.getElementById("prod-responsible").value = prod.responsable || 'Todos';
            const ac = prod.agoraConfig || {};
            document.getElementById("prod-agora-ing").value = ac.ingredienteId || '';
            const factorInput = document.getElementById("prod-agora-factor");
            factorInput.value = ac.factorEnvase || '';
            factorInput.dataset.autofilled = '';
            document.getElementById("prod-agora-cadencia").value = ac.cadenciaMinDias || '';
        }
    } else {
        title.innerText = "Nuevo Producto";
        document.getElementById("prod-id").value = "";
        document.getElementById("prod-original-supplier").value = "";
        document.getElementById("prod-formato-envase").value = "";
        document.getElementById("prod-precio-base").checked = false;
        document.getElementById("prod-conteo-ciego").checked = false;
        document.getElementById("prod-responsible").value = "Todos";
        document.getElementById("prod-agora-ing").value = "";
        const factorInput = document.getElementById("prod-agora-factor");
        factorInput.value = "";
        factorInput.dataset.autofilled = '';
        document.getElementById("prod-agora-cadencia").value = "";
    }

    modal.classList.add("active");
}

function cerrarModalProducto() {
    const modal = document.getElementById("modal-producto");
    modal.classList.remove("active");
}

function autoSugerirFactorDesdeFormato(rawVal) {
    const factorInput = document.getElementById("prod-agora-factor");
    if (!factorInput) return;
    if (factorInput.value.trim() && factorInput.dataset.autofilled !== 'true') return;

    const str = String(rawVal || '').trim();
    if (!str) {
        if (factorInput.dataset.autofilled === 'true') {
            factorInput.value = '';
            factorInput.dataset.autofilled = '';
        }
        return;
    }

    const parseN = (s) => parseFloat(String(s).replace(',', '.'));
    let factor = null;

    const multi = str.match(/(\d+)\s*[x×]\s*(\d+(?:[.,]\d+)?)\s*(kg|kilos?|g|gr|gramos?|l|litros?|cl|ml)\b/i);
    if (multi) {
        const n = parseInt(multi[1], 10);
        const mag = parseN(multi[2]);
        const u = multi[3].toLowerCase();
        const mult = (u.startsWith('k') || u.startsWith('l')) ? 1000 : (u === 'cl' ? 10 : 1);
        if (n > 0 && mag > 0) factor = Math.round(n * mag * mult);
    } else {
        const m = str.match(/(\d+(?:[.,]\d+)?)\s*(kg|kilos?|g|gr|gramos?|l|litros?|cl|ml|uds?|unidades?)\b/i);
        if (m) {
            const mag = parseN(m[1]);
            const u = m[2].toLowerCase();
            if (mag > 0) {
                if (u.startsWith('k') || u.startsWith('l')) factor = Math.round(mag * 1000);
                else if (u === 'cl') factor = Math.round(mag * 10);
                else factor = Math.round(mag);
            }
        }
    }

    if (factor && factor > 0) {
        factorInput.value = factor;
        factorInput.dataset.autofilled = 'true';
    }
}
window.autoSugerirFactorDesdeFormato = autoSugerirFactorDesdeFormato;

async function guardarProducto(event) {
    event.preventDefault();
    
    const id = document.getElementById("prod-id").value;
    const originalSupplier = document.getElementById("prod-original-supplier").value;
    const nombre = document.getElementById("prod-name").value.trim();
    const precioVal = document.getElementById("prod-price").value;
    const unidad = document.getElementById("prod-unit").value.trim();
    const formatoEnvase = (document.getElementById("prod-formato-envase")?.value || "").trim();
    const precioPorUnidadBase = Boolean(document.getElementById("prod-precio-base")?.checked);
    const conteoCiego = Boolean(document.getElementById("prod-conteo-ciego")?.checked);
    const categoria = document.getElementById("prod-category").value.trim();
    const proveedor = document.getElementById("prod-supplier").value;
    const responsable = document.getElementById("prod-responsible").value;
    const agoraIng = document.getElementById("prod-agora-ing").value.trim();
    const agoraFactorRaw = parseFloat(document.getElementById("prod-agora-factor").value);
    const agoraCadenciaRaw = parseFloat(document.getElementById("prod-agora-cadencia").value);

    if (!nombre || !unidad || !categoria || !proveedor || !responsable) {
        showToast("Por favor complete los campos obligatorios (*)", "error");
        return;
    }

    try {
        const isEdit = id !== "";
        let existingProd = isEdit ? allProducts.find(p => p.id === id) : {};
        
        // Estructurar el objeto de datos
        const dataToSave = {
            nombre: nombre,
            unidad: unidad,
            formatoEnvase: formatoEnvase || null,
            precioPorUnidadBase: precioPorUnidadBase,
            conteoCiego: conteoCiego,
            categoria: categoria,
            responsable: responsable,
            proveedor: proveedor,
            peso: existingProd.peso || "",
            iva: existingProd.iva || 0,
            agoraConfig: {
                ingredienteId: agoraIng || null,
                factorEnvase: (!isNaN(agoraFactorRaw) && agoraFactorRaw > 0) ? agoraFactorRaw : null,
                cadenciaMinDias: (!isNaN(agoraCadenciaRaw) && agoraCadenciaRaw > 0) ? agoraCadenciaRaw : null
            }
        };

        // Procesamiento del precio e historial de precios
        const newPriceStr = precioVal !== "" ? parseFloat(precioVal).toFixed(2) : "";
        const oldPriceStr = existingProd.precio || "";

        if (oldPriceStr !== newPriceStr) {
            let history = existingProd.historialPrecios || [];
            const now = new Date();
            history.push({ fecha: now.toISOString(), precio: newPriceStr });
            if (history.length > 5) history = history.slice(-5);
            
            dataToSave.precio = newPriceStr;
            dataToSave.precioAnterior = oldPriceStr;
            dataToSave.historialPrecios = history;
        } else {
            dataToSave.precio = existingProd.precio || "";
            dataToSave.precioAnterior = existingProd.precioAnterior || "";
            dataToSave.historialPrecios = existingProd.historialPrecios || [];
        }

        if (isEdit) {
            // Caso de edición
            if (originalSupplier !== proveedor) {
                // CAMBIÓ DE PROVEEDOR: se copia al nuevo y se elimina del viejo
                const newId = generarIdProducto(proveedor, nombre);
                if (existingProd.facturaInfo) dataToSave.facturaInfo = existingProd.facturaInfo;
                if (existingProd.escandalloInfo) dataToSave.escandalloInfo = existingProd.escandalloInfo;
                
                // 1. Guardar en el nuevo proveedor
                await db.collection("proveedores").doc(proveedor)
                    .collection("productos").doc(newId).set(dataToSave);
                
                // 2. Eliminar del viejo proveedor
                await db.collection("proveedores").doc(originalSupplier)
                    .collection("productos").doc(id).delete();
                
                showToast("Producto actualizado y trasladado", "success");
            } else {
                // Mismo proveedor, actualización normal
                await db.collection("proveedores").doc(proveedor)
                    .collection("productos").doc(id).set(dataToSave, { merge: true });
                showToast("Producto actualizado", "success");
            }
        } else {
            // Caso creación
            const newId = generarIdProducto(proveedor, nombre);
            
            // Verificar si ya existe un producto con el mismo ID en el proveedor
            const checkDoc = await db.collection("proveedores").doc(proveedor)
                .collection("productos").doc(newId).get();
            
            if (checkDoc.exists) {
                if (!confirm("Ya existe un producto similar. ¿Deseas sobreescribirlo?")) {
                    return;
                }
            }

            await db.collection("proveedores").doc(proveedor)
                .collection("productos").doc(newId).set(dataToSave);
            showToast("Producto creado correctamente", "success");
        }

        cerrarModalProducto();
        await cargarDatos();
    } catch (e) {
        console.error("Error al guardar producto:", e);
        showToast("Error al guardar el producto", "error");
    }
}

async function borrarProductoConfirmar(id, supplierId, name) {
    if (confirm(`¿Estás seguro de que deseas eliminar permanentemente el producto "${name}"?`)) {
        try {
            await db.collection("proveedores").doc(supplierId).collection("productos").doc(id).delete();
            showToast("Producto eliminado", "success");
            await cargarDatos();
        } catch (e) {
            console.error(e);
            showToast("Error al eliminar producto", "error");
        }
    }
}

// --- 6. OPERACIONES MODAL PROVEEDOR ---
function abrirModalProveedor(provId) {
    const modal = document.getElementById("modal-proveedor");
    const title = document.getElementById("modal-prov-title");
    const nameInput = document.getElementById("prov-name");
    const chkGrid = document.getElementById("prov-responsibles-checkboxes");
    
    document.getElementById("form-proveedor").reset();
    chkGrid.innerHTML = "";

    // Construir casillas de verificación
    uniqueResponsibles.forEach(r => {
        const div = document.createElement("div");
        div.className = "checkbox-label-wrapper";
        div.innerHTML = `
            <label class="checkbox-label">
                <input type="checkbox" class="checkbox-input" value="${r}" id="chk-resp-${r}">
                <span>${r}</span>
            </label>
        `;
        chkGrid.appendChild(div);
    });

    if (provId) {
        title.innerText = "Configurar Proveedor";
        document.getElementById("prov-edit-mode").value = provId;
        nameInput.value = provId;
        nameInput.disabled = true; // No permitir cambiar la clave ID del documento

        const prov = allSuppliers.find(s => s.id === provId);
        if (prov) {
            const responsables = prov.responsables || [];
            responsables.forEach(r => {
                const el = document.getElementById(`chk-resp-${r}`);
                if (el) el.checked = true;
            });
        }
    } else {
        title.innerText = "Nuevo Proveedor";
        document.getElementById("prov-edit-mode").value = "";
        nameInput.value = "";
        nameInput.disabled = false;
        
        // Predeterminado marcar "Todos"
        const el = document.getElementById("chk-resp-Todos");
        if (el) el.checked = true;
    }

    modal.classList.add("active");
}

function cerrarModalProveedor() {
    const modal = document.getElementById("modal-proveedor");
    modal.classList.remove("active");
}

async function guardarProveedor(event) {
    event.preventDefault();
    
    const editModeId = document.getElementById("prov-edit-mode").value;
    const nombre = document.getElementById("prov-name").value.trim();

    if (!nombre) {
        showToast("Introduce el nombre del proveedor", "error");
        return;
    }

    // Obtener responsables marcados
    const checked = [];
    uniqueResponsibles.forEach(r => {
        const el = document.getElementById(`chk-resp-${r}`);
        if (el && el.checked) {
            checked.push(r);
        }
    });

    try {
        const provRef = db.collection("proveedores").doc(nombre);
        
        if (editModeId === "") {
            // Creación: comprobar duplicado
            const checkDoc = await provRef.get();
            if (checkDoc.exists) {
                showToast("Ya existe un proveedor con ese nombre", "error");
                return;
            }
        }

        await provRef.set({
            actual: new Date(),
            responsables: checked
        }, { merge: true });

        showToast("Proveedor guardado", "success");
        cerrarModalProveedor();
        await cargarDatos();
    } catch (e) {
        console.error("Error al guardar proveedor:", e);
        showToast("Error al guardar el proveedor", "error");
    }
}

async function borrarProveedorConfirmar(provId) {
    const prodsCount = allProducts.filter(p => p.supplierId === provId).length;
    let warningMsg = `¿Estás seguro de que deseas eliminar permanentemente el proveedor "${provId}"?`;
    if (prodsCount > 0) {
        warningMsg += `\n\n⚠️ ¡ATENCIÓN! Se eliminarán también los ${prodsCount} productos asociados a este proveedor. Esta acción no se puede deshacer.`;
    }

    if (confirm(warningMsg)) {
        try {
            let batch = db.batch();
            let ops = 0;

            // 1. Añadir borrado de los productos del sub-catálogo
            const prodsToDelete = allProducts.filter(p => p.supplierId === provId);
            for (const p of prodsToDelete) {
                const pRef = db.collection("proveedores").doc(provId).collection("productos").doc(p.id);
                batch.delete(pRef);
                ops++;
                if (ops >= 450) {
                    await batch.commit();
                    batch = db.batch();
                    ops = 0;
                }
            }

            // 2. Eliminar el documento del proveedor
            const provRef = db.collection("proveedores").doc(provId);
            batch.delete(provRef);
            ops++;

            await batch.commit();
            showToast("Proveedor y catálogo eliminados", "success");
            await cargarDatos();
        } catch (e) {
            console.error("Error al borrar proveedor:", e);
            showToast("Error al eliminar proveedor", "error");
        }
    }
}

async function toggleProveedorLector(provId, btnEl) {
    const prov = allSuppliers.find(s => s.id === provId);
    if (!prov) return;

    const newState = !prov.enLector;
    prov.enLector = newState;

    // Actualización visual inmediata
    if (btnEl) {
        btnEl.className = `btn-lector-card ${newState ? 'active' : 'inactive'}`;
        btnEl.title = newState ? 'Activo en Lector (Click para desactivar)' : 'Inactivo en Lector (Click para activar)';
    }

    try {
        await db.collection("proveedores").doc(provId).set({
            enLector: newState
        }, { merge: true });
        showToast(newState ? `"${provId}" añadido al lector` : `"${provId}" retirado del lector`, "success");
    } catch (e) {
        console.error("Error al actualizar estado del lector:", e);
        showToast("Error al guardar cambio del lector", "error");
        prov.enLector = !newState;
        if (btnEl) {
            btnEl.className = `btn-lector-card ${!newState ? 'active' : 'inactive'}`;
            btnEl.title = !newState ? 'Activo en Lector (Click para desactivar)' : 'Inactivo en Lector (Click para activar)';
        }
    }
}

// --- 7. NOTIFICACIONES TOAST ---
function showToast(text, type = "success") {
    const container = document.getElementById("toast-container");
    const element = document.getElementById("toast-element");
    const icon = document.getElementById("toast-icon");
    const textEl = document.getElementById("toast-text");

    textEl.innerText = text;
    element.className = `toast ${type}`;
    icon.innerText = type === "success" ? "check_circle" : "error";

    container.classList.add("active");
    
    setTimeout(() => {
        container.classList.remove("active");
    }, 3000);
}

// --- 8. PRESERVACIÓN DE IMPORTADOR CSV (RESPALDO / AVANZADO) ---

function generarIdProducto(provName, prodName) {
    if(!provName || !prodName) return "error_" + Date.now();
    const cleanProv = provName.trim().toUpperCase()
        .replace(/[^A-Z0-9]/g, "") 
        .substring(0, 10);
    const cleanProd = prodName.trim().toLowerCase()
        .normalize("NFD").replace(/[\u0300-\u036f]/g, "") 
        .replace(/[^a-z0-9]/g, ""); 
    return `${cleanProv}_${cleanProd}`;
}

function normalizarResponsable(resp) {
    if (!resp || resp.toLowerCase() === "responsable") return "Todos";
    const r = resp.toLowerCase();
    if(r.includes("flor")) return "Flor";
    if(r.includes("jose") || r.includes("josé")) return "Jose";
    if(r.includes("amina")) return "Amina";
    if(r.includes("aaron")) return "Aarón";
    if(r.includes("jazmin")) return "Jazmín";
    if(r.includes("jhoan")) return "Jhoan";
    return resp;
}

function leerArchivo(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.readAsText(file, "UTF-8"); 
        reader.onload = (e) => resolve(e.target.result);
        reader.onerror = (e) => reject(e);
    });
}

function csvToArray(text) {
    let p = '', row = [''], ret = [row], i = 0, r = 0, s = !0, l;
    for (l of text) {
        if ('"' === l) {
            if (s && l === p) row[i] += l;
            s = !s;
        } else if (',' === l && s) l = row[++i] = '';
        else if ('\n' === l && s) {
            if ('\r' === p) row[i] = row[i].slice(0, -1);
            row = ret[++r] = [l = '']; i = 0;
        } else row[i] += l;
        p = l;
    }
    return ret;
}

async function procesarImportacion() {
    const btn = document.getElementById("btnImport");
    const status = document.getElementById("status");
    const fileInput = document.getElementById("fileUpload");
    const textArea = document.getElementById("csvData");

    let rawData = "";

    if (fileInput && fileInput.files.length > 0) {
        try {
            status.style.display = "block";
            status.className = "status info";
            status.innerHTML = "📂 Leyendo archivo...";
            rawData = await leerArchivo(fileInput.files[0]);
        } catch (e) {
            return alert("Error al leer archivo: " + e.message);
        }
    } else if (textArea) {
        rawData = textArea.value.trim();
    }

    if(!rawData) return alert("❌ Selecciona un archivo CSV o pega el contenido.");

    btn.disabled = true;
    status.innerHTML = "Analizando estructura inteligente...";
    status.style.display = "block";

    try {
        const filas = csvToArray(rawData);
        const datosPorProveedor = {};
        let proveedorActual = "Sin Proveedor"; 
        let totalProductos = 0;

        for(let i=0; i<filas.length; i++) {
            const cols = filas[i];
            const col0 = cols[0] ? cols[0].toString().trim() : "";
            
            if(!col0 || col0.toLowerCase() === "nombre") continue; 

            const esLineaProveedor = (!cols[2] || cols[2].trim() === "") && (!cols[3] || cols[3].trim() === "");

            if (esLineaProveedor) {
                proveedorActual = col0.replace(/[:\.]/g, '').replace(/"/g, '').trim();
                if(!datosPorProveedor[proveedorActual]) {
                    datosPorProveedor[proveedorActual] = { prod: [], resp: new Set(["Roberto"]) };
                }
                continue;
            }

            const nombre = col0.replace(/"/g, '');
            const resp = normalizarResponsable(cols[3] || "Todos");
            
            if (!datosPorProveedor[proveedorActual]) {
                 datosPorProveedor[proveedorActual] = { prod: [], resp: new Set(["Roberto"]) };
            }

            const precioCSV = cols[5] ? cols[5].toString().trim() : "";
            const productoData = {
                nombre: nombre,
                unidad: cols[2] || "ud",
                responsable: resp,
                categoria: cols[4] || "General",
                proveedor: proveedorActual
            };

            if (precioCSV !== "") {
                productoData.precio = precioCSV;
            }

            datosPorProveedor[proveedorActual].prod.push({
                id: generarIdProducto(proveedorActual, nombre),
                data: productoData
            });
            datosPorProveedor[proveedorActual].resp.add(resp);
            totalProductos++;
        }

        let batch = db.batch(); 
        let op = 0;
        
        status.innerHTML = "Sincronizando base de datos global...";

        const todosLosIdsCSV = new Set();
        for (const dat of Object.values(datosPorProveedor)) {
            dat.prod.forEach(p => todosLosIdsCSV.add(p.id));
        }

        try {
            const snapProveedores = await db.collection("proveedores").get();
            for (const docProv of snapProveedores.docs) {
                const provRef = docProv.ref;
                const snapProds = await provRef.collection("productos").get();
                
                for (const docProd of snapProds.docs) {
                    if (!todosLosIdsCSV.has(docProd.id)) {
                        batch.delete(docProd.ref);
                        op++;
                        if (op >= 450) { await batch.commit(); batch = db.batch(); op = 0; }
                    }
                }
            }
        } catch(e) { console.error("Error en limpieza global:", e); }

        for (const [nom, dat] of Object.entries(datosPorProveedor)) {
            const provRef = db.collection("proveedores").doc(nom);
            batch.set(provRef, { actual: new Date(), responsables: Array.from(dat.resp) }, { merge: true });
            op++;
            if (op >= 450) { await batch.commit(); batch = db.batch(); op = 0; }

            for (const p of dat.prod) {
                batch.set(provRef.collection("productos").doc(p.id), p.data, { merge: true });
                op++;
                if (op >= 450) { await batch.commit(); batch = db.batch(); op = 0; }
            }
        }

        if (op > 0) await batch.commit();

        status.className = "status success";
        status.innerHTML = `✅ <b>IMPORTACIÓN COMPLETADA</b><br>Se han cargado ${totalProductos} productos en ${Object.keys(datosPorProveedor).length} proveedores.`;
        
        await cargarDatos();
        btn.innerText = "🚀 PROCESO FINALIZADO";
        setTimeout(() => { btn.disabled = false; btn.innerText = "🚀 PROCESAR OTRA VEZ"; fileInput.value = ""; }, 3000);

    } catch (e) {
        console.error(e);
        status.className = "status error";
        status.innerText = "❌ Error: " + e.message;
        btn.disabled = false;
    }
}

// --- 9. ACCIONES MASIVAS (BULK ACTIONS LOGIC) ---

function toggleSelectionMode(forceValue) {
    if (typeof forceValue === "boolean") {
        selectionMode = forceValue;
    } else {
        selectionMode = !selectionMode;
    }

    const btn = document.getElementById("btn-toggle-select-mode");
    const icon = document.getElementById("icon-toggle-select-mode");
    const lbl = document.getElementById("lbl-toggle-select-mode");
    const bulkBar = document.getElementById("bulk-actions-bar");

    selectedProductIds.clear();

    if (selectionMode) {
        if (btn) {
            btn.style.borderColor = "var(--primary)";
            btn.style.background = "var(--primary-light)";
            btn.style.color = "var(--primary)";
        }
        if (icon) {
            icon.innerText = "check_box";
            icon.style.color = "var(--primary)";
        }
        if (lbl) lbl.innerText = "Cancelar";
        if (bulkBar) bulkBar.style.display = "flex";
        document.body.classList.add("has-bulk-bar");
        document.getElementById("bulk-selected-count").innerText = "0 seleccionados";
    } else {
        if (btn) {
            btn.style.borderColor = "var(--border)";
            btn.style.background = "var(--bg-card)";
            btn.style.color = "var(--text-main)";
        }
        if (icon) {
            icon.innerText = "check_box_outline_blank";
            icon.style.color = "var(--text-muted)";
        }
        if (lbl) lbl.innerText = "Seleccionar";
        if (bulkBar) bulkBar.style.display = "none";
        document.body.classList.remove("has-bulk-bar");
    }

    renderProductos();
}

function toggleSelectProduct(id) {
    if (selectedProductIds.has(id)) {
        selectedProductIds.delete(id);
    } else {
        selectedProductIds.add(id);
    }

    renderProductos();
    
    const count = selectedProductIds.size;
    document.getElementById("bulk-selected-count").innerText = `${count} seleccionado${count !== 1 ? 's' : ''}`;
}

async function borrarSeleccionadosConfirmar() {
    const count = selectedProductIds.size;
    if (count === 0) {
        showToast("No hay productos seleccionados", "error");
        return;
    }

    if (confirm(`¿Estás seguro de que deseas eliminar permanentemente los ${count} productos seleccionados? Esta acción no se puede deshacer.`)) {
        try {
            let batch = db.batch();
            let op = 0;

            for (const prodId of selectedProductIds) {
                const prod = allProducts.find(p => p.id === prodId);
                if (prod) {
                    const ref = db.collection("proveedores").doc(prod.supplierId).collection("productos").doc(prodId);
                    batch.delete(ref);
                    op++;

                    if (op >= 450) {
                        await batch.commit();
                        batch = db.batch();
                        op = 0;
                    }
                }
            }

            if (op > 0) await batch.commit();

            showToast(`Se han eliminado ${count} productos`, "success");
            toggleSelectionMode(false);
            await cargarDatos();
        } catch (e) {
            console.error("Error en borrado masivo:", e);
            showToast("Error al eliminar los productos", "error");
        }
    }
}

function abrirBulkEditModal() {
    const count = selectedProductIds.size;
    if (count === 0) {
        showToast("No hay productos seleccionados", "error");
        return;
    }

    const modal = document.getElementById("modal-bulk-edit");
    const form = document.getElementById("form-bulk-edit");
    form.reset();

    // Rellenar proveedores select
    const suppSelect = document.getElementById("bulk-supplier");
    suppSelect.innerHTML = '<option value="">-- Mantener actual --</option>';
    allSuppliers.forEach(s => {
        suppSelect.innerHTML += `<option value="${s.id}">${s.id}</option>`;
    });

    // Rellenar responsables select
    const respSelect = document.getElementById("bulk-responsible");
    respSelect.innerHTML = '<option value="">-- Mantener actual --</option>';
    uniqueResponsibles.forEach(r => {
        respSelect.innerHTML += `<option value="${r}">${r}</option>`;
    });

    modal.classList.add("active");
}

function cerrarBulkEditModal() {
    const modal = document.getElementById("modal-bulk-edit");
    modal.classList.remove("active");
}

async function guardarBulkEdit(event) {
    event.preventDefault();

    const count = selectedProductIds.size;
    const targetSupplier = document.getElementById("bulk-supplier").value;
    const targetResponsible = document.getElementById("bulk-responsible").value;
    const targetCategory = document.getElementById("bulk-category").value.trim();

    if (!targetSupplier && !targetResponsible && !targetCategory) {
        showToast("No has seleccionado ningún cambio a realizar", "error");
        return;
    }

    if (confirm(`Se aplicarán los cambios a ${count} productos. ¿Continuar?`)) {
        try {
            let batch = db.batch();
            let op = 0;

            for (const prodId of selectedProductIds) {
                const prod = allProducts.find(p => p.id === prodId);
                if (!prod) continue;

                // Construimos la actualización
                const updates = {};
                if (targetResponsible) updates.responsable = targetResponsible;
                if (targetCategory) updates.categoria = targetCategory;

                const originalSupplier = prod.supplierId;
                const newSupplier = targetSupplier || originalSupplier;

                if (originalSupplier !== newSupplier) {
                    // CAMBIO DE PROVEEDOR (Traslado):
                    // 1. Clonar producto en la nueva colección
                    const newId = generarIdProducto(newSupplier, prod.nombre || 'Sin nombre');
                    
                    const clonedData = {
                        nombre: prod.nombre || 'Sin nombre',
                        unidad: prod.unidad || 'ud',
                        categoria: targetCategory || prod.categoria || 'General',
                        responsable: targetResponsible || prod.responsable || 'Todos',
                        proveedor: newSupplier,
                        precio: prod.precio || "",
                        precioAnterior: prod.precioAnterior || "",
                        historialPrecios: prod.historialPrecios || [],
                        peso: prod.peso || "",
                        iva: prod.iva || 0
                    };

                    const newRef = db.collection("proveedores").doc(newSupplier).collection("productos").doc(newId);
                    batch.set(newRef, clonedData);
                    op++;

                    // 2. Eliminar de la antigua colección
                    const oldRef = db.collection("proveedores").doc(originalSupplier).collection("productos").doc(prodId);
                    batch.delete(oldRef);
                    op++;
                } else {
                    // Mismo proveedor, actualización normal de propiedades
                    if (Object.keys(updates).length > 0) {
                        const ref = db.collection("proveedores").doc(originalSupplier).collection("productos").doc(prodId);
                        batch.update(ref, updates);
                        op++;
                    }
                }

                if (op >= 450) {
                    await batch.commit();
                    batch = db.batch();
                    op = 0;
                }
            }

            if (op > 0) await batch.commit();

            showToast(`Se han actualizado ${count} productos`, "success");
            cerrarBulkEditModal();
            toggleSelectionMode(false);
            await cargarDatos();
        } catch (e) {
            console.error("Error en edición masiva:", e);
            showToast("Error al guardar cambios", "error");
        }
    }
}

// Exportación de funciones al HTML
window.switchTab = switchTab;
window.toggleBackupBody = toggleBackupBody;
window.abrirCrearNuevo = abrirCrearNuevo;
window.abrirModalProducto = abrirModalProducto;
window.cerrarModalProducto = cerrarModalProducto;
window.guardarProducto = guardarProducto;
window.abrirModalProveedor = abrirModalProveedor;
window.cerrarModalProveedor = cerrarModalProveedor;
window.guardarProveedor = guardarProveedor;
window.filtrarCatalogo = filtrarCatalogo;
window.renderProveedores = renderProveedores;
window.borrarProductoConfirmar = borrarProductoConfirmar;
window.borrarProveedorConfirmar = borrarProveedorConfirmar;
window.toggleProveedorLector = toggleProveedorLector;
window.procesarImportacion = procesarImportacion;

// Nuevas exportaciones para acciones masivas
window.toggleSelectionMode = toggleSelectionMode;
window.toggleSelectProduct = toggleSelectProduct;
window.abrirBulkEditModal = abrirBulkEditModal;
window.cerrarBulkEditModal = cerrarBulkEditModal;
window.guardarBulkEdit = guardarBulkEdit;
window.borrarSeleccionadosConfirmar = borrarSeleccionadosConfirmar;
window.switchTab = switchTab;

// --- 9. GESTIÓN DE PERSONAL ---
async function renderPersonal() {
    const grid = document.getElementById("personal-grid");
    const loading = document.getElementById("personal-loading");
    
    grid.innerHTML = "";
    grid.style.display = "none";
    loading.style.display = "block";

    try {
        const snap = await db.collection("personal").get();
        loading.style.display = "none";
        grid.style.display = "grid";

        if (snap.empty) return;

        let optionsHtml = "";
        const personalList = [];

        snap.forEach(doc => {
            const data = doc.data();
            personalList.push(data);
            optionsHtml += `<option value="${data.email}">${data.nombre}</option>`;
        });

        // Guardamos opciones para el modal
        window.opcionesPersonalHtml = optionsHtml;

        personalList.sort((a,b) => (a.nombre||'').localeCompare(b.nombre||'')).forEach(p => {
            const card = document.createElement("div");
            card.className = "supplier-card";

            let vacacionBadge = "";
            let vacacionBtn = "";

            if (p.sustituto) {
                vacacionBadge = `
                    <div style="margin-top: 8px;">
                        <span class="badge badge-orange" style="font-weight:600; display: inline-flex; align-items: center; gap: 4px; padding: 6px 10px; border-radius: 6px; background: #fff7ed; color: #c2410c; border: 1px solid #ffedd5;">
                            <span class="material-icons-round" style="font-size: 16px;">beach_access</span> De vacaciones → Sustituye: <strong>${p.sustituto}</strong>
                        </span>
                    </div>
                `;
                vacacionBtn = `
                    <button class="btn-card-action" style="color: #d97706; border-color: #fcd34d; background: #fffbeb;" onclick="quitarSustituto('${p.email}')">
                        <span class="material-icons-round">event_available</span> Finalizar Vacaciones
                    </button>
                `;
            } else {
                vacacionBtn = `
                    <button class="btn-card-action" style="color: #0284c7; border-color: #bae6fd; background: #f0f9ff;" onclick="abrirModalSustituto('${p.email}', '${p.nombre}')">
                        <span class="material-icons-round">beach_access</span> Asignar Vacaciones
                    </button>
                `;
            }

            card.innerHTML = `
                <div class="card-header">
                    <h4 class="card-title">${p.nombre}</h4>
                    <div class="card-subtitle" style="background:#f1f5f9; color:#475569;">${p.email}</div>
                </div>
                ${vacacionBadge}
                <div class="card-actions" style="margin-top: 12px; display: flex; flex-direction: column; gap: 6px;">
                    ${vacacionBtn}
                    <button class="btn-card-action btn-edit" style="color: var(--danger); border-color: var(--danger);" onclick="abrirModalTransfer('${p.email}', '${p.nombre}')">
                        <span class="material-icons-round">person_remove</span> Dar de baja
                    </button>
                </div>
            `;
            grid.appendChild(card);
        });

    } catch (e) {
        console.error("Error al cargar personal", e);
        loading.style.display = "none";
        showToast("Error al cargar personal", "error");
    }
}

async function altaPersonal() {
    const emailInput = document.getElementById("nuevo-personal-email");
    const nameInput = document.getElementById("nuevo-personal-nombre");
    const email = emailInput.value.trim().toLowerCase();
    const name = nameInput.value.trim();

    if (!email || !name) {
        showToast("Rellena email y nombre", "error");
        return;
    }

    try {
        await db.collection("personal").doc(email).set({
            email: email,
            nombre: name,
            rol: "worker"
        });
        
        // Crear usuario en Firebase Auth sin desloguear al admin actual
        try {
            const secondaryApp = firebase.initializeApp(firebaseConfig, "SecondaryApp");
            await secondaryApp.auth().createUserWithEmailAndPassword(email, "rail2026");
            await secondaryApp.auth().signOut();
            await secondaryApp.delete();
            console.log("Usuario Auth creado exitosamente");
        } catch (authErr) {
            console.warn("El usuario ya existe en Auth o hubo un error:", authErr);
            // Si la app secundaria quedó viva por algún error, intentamos borrarla
            try {
                const appToDel = firebase.app("SecondaryApp");
                if (appToDel) await appToDel.delete();
            } catch(e){}
        }

        showToast("Encargado añadido con éxito", "success");
        emailInput.value = "";
        nameInput.value = "";
        
        // Actualizar responsable lists globally
        await inicializarGestor(); 
        renderPersonal();
    } catch (e) {
        console.error("Error al dar de alta", e);
        showToast("Error al guardar", "error");
    }
}

function abrirModalTransfer(email, nombre) {
    document.getElementById("transfer-old-email").value = email;
    document.getElementById("transfer-old-name").innerText = nombre;
    
    const select = document.getElementById("transfer-new-email");
    select.innerHTML = window.opcionesPersonalHtml || "";
    
    // Remover a sí mismo de las opciones
    for (let i = 0; i < select.options.length; i++) {
        if (select.options[i].value === email) {
            select.remove(i);
            break;
        }
    }

    document.getElementById("modal-transfer-personal").classList.add("active");
}

function cerrarModalTransfer() {
    document.getElementById("modal-transfer-personal").classList.remove("active");
}

async function confirmarTransferYBorrado() {
    const oldEmail = document.getElementById("transfer-old-email").value;
    const oldName = document.getElementById("transfer-old-name").innerText;
    const newEmail = document.getElementById("transfer-new-email").value;
    const selectEl = document.getElementById("transfer-new-email");
    const newName = selectEl.options[selectEl.selectedIndex] ? selectEl.options[selectEl.selectedIndex].text : "";

    if (!newEmail) {
        showToast("Selecciona un encargado destino", "error");
        return;
    }

    const btn = document.querySelector("#modal-transfer-personal .btn-primary");
    btn.disabled = true;
    btn.innerText = "Traspasando...";

    try {
        const batch = db.batch();

        // 1. Productos: cambiar responsable (iterando proveedores para evitar error de índice en collectionGroup)
        for (const prov of allSuppliers) {
            const snapProds = await db.collection("proveedores").doc(prov.id).collection("productos").where("responsable", "==", oldName).get();
            snapProds.forEach(doc => {
                batch.update(doc.ref, { responsable: newName });
            });
        }

        // 2. Proveedores: reemplazar oldName por newName
        const snapProvs = await db.collection("proveedores").where("responsables", "array-contains", oldName).get();
        snapProvs.forEach(doc => {
            const data = doc.data();
            let resp = data.responsables || [];
            resp = resp.filter(r => r !== oldName);
            if (!resp.includes(newName)) resp.push(newName);
            batch.update(doc.ref, { responsables: resp });
        });

        // 3. Borrar de personal
        batch.delete(db.collection("personal").doc(oldEmail));

        await batch.commit();

        showToast("Traspaso y baja completados", "success");
        cerrarModalTransfer();
        
        await inicializarGestor(); 
        renderPersonal();

    } catch (e) {
        console.error("Error en traspaso", e);
        showToast("Error en el traspaso", "error");
    } finally {
        btn.disabled = false;
        btn.innerHTML = `<span class="material-icons-round" style="font-size: 18px;">delete_forever</span> Traspasar y Borrar`;
    }
}

function abrirModalSustituto(email, nombre) {
    document.getElementById("sustituto-target-email").value = email;
    document.getElementById("sustituto-target-name").innerText = nombre;
    
    const select = document.getElementById("sustituto-select-email");
    select.innerHTML = window.opcionesPersonalHtml || "";
    
    // Remover a sí mismo de las opciones
    for (let i = 0; i < select.options.length; i++) {
        if (select.options[i].value === email) {
            select.remove(i);
            break;
        }
    }

    document.getElementById("modal-sustituto-personal").classList.add("active");
}

function cerrarModalSustituto() {
    document.getElementById("modal-sustituto-personal").classList.remove("active");
}

async function confirmarGuardarSustituto() {
    const targetEmail = document.getElementById("sustituto-target-email").value;
    const targetName = document.getElementById("sustituto-target-name").innerText;
    const selectEl = document.getElementById("sustituto-select-email");
    const subEmail = selectEl.value;
    const subName = selectEl.options[selectEl.selectedIndex] ? selectEl.options[selectEl.selectedIndex].text : "";

    if (!subEmail || !subName) {
        showToast("Selecciona un encargado sustituto", "error");
        return;
    }

    try {
        await db.collection("personal").doc(targetEmail).update({
            sustituto: subName,
            sustitutoEmail: subEmail
        });

        showToast(`${subName} asignado/a como sustituto/a de ${targetName}`, "success");
        cerrarModalSustituto();
        renderPersonal();
    } catch (e) {
        console.error("Error al asignar sustituto", e);
        showToast("Error al guardar sustituto", "error");
    }
}

async function quitarSustituto(email) {
    if (!confirm("¿Finalizar vacaciones y retirar el sustituto asignado?")) return;

    try {
        await db.collection("personal").doc(email).update({
            sustituto: firebase.firestore.FieldValue.delete(),
            sustitutoEmail: firebase.firestore.FieldValue.delete()
        });

        showToast("Vacaciones finalizadas. Sustitución retirada.", "success");
        renderPersonal();
    } catch (e) {
        console.error("Error al quitar sustituto", e);
        showToast("Error al actualizar estado", "error");
    }
}

window.renderPersonal = renderPersonal;
window.altaPersonal = altaPersonal;
window.abrirModalTransfer = abrirModalTransfer;
window.cerrarModalTransfer = cerrarModalTransfer;
window.confirmarTransferYBorrado = confirmarTransferYBorrado;
window.abrirModalSustituto = abrirModalSustituto;
window.cerrarModalSustituto = cerrarModalSustituto;
window.confirmarGuardarSustituto = confirmarGuardarSustituto;
window.quitarSustituto = quitarSustituto;

// ==========================================================================
// 📥 SINCRONIZACIÓN DE PRECIOS CON ESCANDALLO (GOOGLE SHEETS)
// ==========================================================================

const ESCANDALLO_CSV_URL = 'https://docs.google.com/spreadsheets/d/1B77f3gIVm-jx87fwy4nxM_8ZJp37V0eir6lyu_4ERME/gviz/tq?tqx=out:csv&gid=1786108103';
const SUPERMERCADOS_LIST = ['supeco', 'hiper usera', 'mercadona'];

let syncAnalisisResult = {
    cambiados: [],
    iguales: [],
    noEncontrados: []
};
let syncFiltroActivo = 'cambiados';

function normalizarTextoEscandallo(str) {
    if (!str) return '';
    return str.toString()
        .toLowerCase()
        .normalize("NFD").replace(/[\u0300-\u036f]/g, "") // quitar acentos
        .replace(/[^a-z0-9]/g, ' ') // solo alfanumérico
        .replace(/\s+/g, ' ')
        .trim();
}

function parsearPrecioEscandallo(str) {
    if (!str) return null;
    const cleaned = str.toString().replace(/[€\s"]/g, '').replace(',', '.');
    const num = parseFloat(cleaned);
    return (isNaN(num) || num <= 0) ? null : Math.round(num * 100) / 100;
}

function calcularTipoIVAEscandallo(precioSinIva, precioConIva) {
    if (!precioSinIva || !precioConIva || precioSinIva <= 0 || precioConIva <= 0) return null;
    const ratio = precioConIva / precioSinIva;
    if (ratio < 1.01) return 0;
    if (ratio <= 1.07) return 4;
    if (ratio <= 1.16) return 10;
    return 21;
}

function parsearCSVEscandallo(csvText) {
    const lines = csvText.split(/\r?\n/);
    const rows = [];
    
    for (let i = 1; i < lines.length; i++) {
        const line = lines[i].trim();
        if (!line) continue;
        
        // Parse CSV handling quotes and commas
        const cols = [];
        let inQuotes = false;
        let cur = '';
        for (let c = 0; c < line.length; c++) {
            const ch = line[c];
            if (ch === '"') {
                if (inQuotes && line[c+1] === '"') { cur += '"'; c++; }
                else { inQuotes = !inQuotes; }
            } else if (ch === ',' && !inQuotes) {
                cols.push(cur.trim());
                cur = '';
            } else {
                cur += ch;
            }
        }
        cols.push(cur.trim());
        
        const nombre = cols[0] ? cols[0].replace(/^"|"$/g, '').trim() : '';
        const formatoCantidad = cols[1] ? cols[1].replace(/^"|"$/g, '').trim() : '';
        const formatoUnidad = cols[2] ? cols[2].replace(/^"|"$/g, '').trim() : '';
        const precioSinIva = cols[3] ? parsearPrecioEscandallo(cols[3].replace(/^"|"$/g, '')) : null;
        const precioConIva = cols[4] ? parsearPrecioEscandallo(cols[4].replace(/^"|"$/g, '')) : null;
        const precioKgSinIva = cols[5] ? parsearPrecioEscandallo(cols[5].replace(/^"|"$/g, '')) : null;
        const precioKgConIva = cols[6] ? parsearPrecioEscandallo(cols[6].replace(/^"|"$/g, '')) : null;
        const proveedor = cols[7] ? cols[7].replace(/^"|"$/g, '').trim() : '';
        const categoria = cols[8] ? cols[8].replace(/^"|"$/g, '').trim() : '';
        
        if (nombre && proveedor) {
            const ivaCalculado = calcularTipoIVAEscandallo(precioSinIva, precioConIva);
            rows.push({
                nombre,
                normNombre: normalizarTextoEscandallo(nombre),
                proveedor,
                normProveedor: normalizarTextoEscandallo(proveedor),
                formatoCantidad,
                formatoUnidad,
                precioSinIva,
                precioConIva,
                precioKgSinIva,
                precioKgConIva,
                ivaCalculado,
                categoria
            });
        }
    }
    return rows;
}

async function abrirModalSyncEscandallo() {
    const modal = document.getElementById("modal-sync-escandallo");
    if (!modal) return;
    
    modal.classList.add("active");
    document.getElementById("sync-step-loading").style.display = "block";
    document.getElementById("sync-step-preview").style.display = "none";
    document.getElementById("sync-footer").style.display = "none";
    document.getElementById("sync-loading-text").innerText = "Descargando datos de Escandallo el Raíl...";

    try {
        const res = await fetch(ESCANDALLO_CSV_URL);
        if (!res.ok) throw new Error("No se pudo descargar la hoja (Status: " + res.status + ")");
        
        const csvText = await res.text();
        const sheetRows = parsearCSVEscandallo(csvText);
        console.log(`📊 Escandallo descargado: ${sheetRows.length} productos válidos.`);

        // Analizar coincidencias con los productos de la app
        analizarCatalogoVsEscandallo(sheetRows);

        document.getElementById("sync-step-loading").style.display = "none";
        document.getElementById("sync-step-preview").style.display = "block";
        document.getElementById("sync-footer").style.display = "flex";

        filtrarVistaSync('cambiados');
    } catch (e) {
        console.error("Error al sincronizar con Escandallo:", e);
        document.getElementById("sync-step-loading").innerHTML = `
            <div style="color: var(--danger); padding: 20px;">
                <span class="material-icons-round" style="font-size: 48px; margin-bottom: 10px;">error</span>
                <p style="font-weight: 700; font-size: 16px;">Error al conectar con Google Sheets</p>
                <p style="font-size: 13px; color: var(--text-muted); margin-top: 6px;">${e.message}</p>
                <button class="btn-card-action" style="margin-top: 16px;" onclick="cerrarModalSyncEscandallo()">Cerrar</button>
            </div>
        `;
    }
}

function cerrarModalSyncEscandallo() {
    const modal = document.getElementById("modal-sync-escandallo");
    if (modal) modal.classList.remove("active");
}

const DESCRIPTORS_NOISE = [
    'bebida', 'cerveza', 'salsa', 'envase', 'producto', 'caja', 'paquete', 'botella', 
    'pack', 'lata', 'barra', 'bolsa', 'bandeja', 'formato', 'con', 'sin', 'de', 
    'del', 'la', 'el', 'los', 'las', 'un', 'una', 'para', 'llevar', 'en'
];

const FLAVOR_COLORS = [
    'blue', 'pink', 'red', 'green', 'black', 'white', 'azul', 'rosa', 'rojo', 
    'limon', 'naranja', 'fresa', 'melocoton', 'maracuya', 'mango', 'pina', 'cola',
    'zero', 'light', 'original', 'clasica', 'tostada'
];

function obtenerPalabrasClave(str) {
    if (!str) return [];
    return str.toString().toLowerCase()
        .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z0-9]/g, ' ')
        .split(/\s+/)
        .map(w => {
            let res = w;
            if (res.endsWith('s') && res.length > 3) res = res.slice(0, -1);
            if (res.endsWith('ito') && res.length > 4) res = res.slice(0, -3) + 'o';
            if (res.endsWith('ita') && res.length > 4) res = res.slice(0, -3) + 'a';
            res = res.replace(/z/g, 'c').replace(/v/g, 'b');
            return res;
        })
        .filter(w => w && !DESCRIPTORS_NOISE.includes(w));
}

function extraerCapacidades(str) {
    if (!str) return [];
    const norm = str.toLowerCase().replace(/(\d+)\s+(cl|ml|kg|g|l|cm|ud)/g, '$1$2');
    return (norm.match(/\d+(?:[.,]\d+)?(?:cl|ml|kg|g|l|cm|ud)?/gi) || []).map(x => x.toLowerCase());
}

function calcularScoreCoincidencia(appStr, appUnit, sheetStr) {
    const wApp = obtenerPalabrasClave(appStr);
    const wSheet = obtenerPalabrasClave(sheetStr);
    if (wApp.length === 0 || wSheet.length === 0) return 0;

    const numApp = extraerCapacidades(appStr);
    const numSheet = extraerCapacidades(sheetStr);

    let numBonus = 0;
    if (numApp.length > 0 && numSheet.length > 0) {
        const numMatch = numApp.every(n => numSheet.includes(n));
        if (!numMatch) return 0;
        numBonus = 0.4;
    }

    let matches = 0;
    let coreBrandMatched = false;

    wApp.forEach(w => {
        const matchFound = wSheet.some(x => x === w || (w.length >= 4 && x.length >= 4 && (x.includes(w) || w.includes(x))));
        if (matchFound) {
            matches++;
            if (!FLAVOR_COLORS.includes(w)) {
                coreBrandMatched = true;
            }
        }
    });

    if (!coreBrandMatched && matches === 0) return 0;

    let score = (matches / Math.max(wApp.length, wSheet.length)) + numBonus;
    if (coreBrandMatched && wApp.some(w => FLAVOR_COLORS.includes(w)) && !wSheet.some(w => FLAVOR_COLORS.includes(w))) {
        score += 0.35;
    }

    const appEsCaja = (appUnit && appUnit.toLowerCase().includes('caja')) || appStr.toLowerCase().includes('caja');
    const sheetEsCaja = sheetStr.toLowerCase().includes('caja');
    if (appEsCaja && sheetEsCaja) score += 0.3;
    if (!appEsCaja && sheetEsCaja) score -= 0.2;

    return score;
}

function analizarCatalogoVsEscandallo(sheetRows) {
    const cambiados = [];
    const iguales = [];
    const noEncontrados = [];

    // Agrupar filas de la hoja por proveedor normalizado para búsqueda rápida
    const sheetByProv = new Map();
    for (const row of sheetRows) {
        if (!sheetByProv.has(row.normProveedor)) {
            sheetByProv.set(row.normProveedor, []);
        }
        sheetByProv.get(row.normProveedor).push(row);
    }

    // Iterar únicamente por los productos que existen en NUESTRA app
    for (const appProd of allProducts) {
        const prodProv = appProd.supplierId || appProd.proveedor || '';
        const normProv = normalizarTextoEscandallo(prodProv);
        const normProdName = normalizarTextoEscandallo(appProd.nombre);
        const appUnit = appProd.unidad || '';

        // Buscar las filas de ese proveedor en la hoja
        let candidates = sheetByProv.get(normProv) || [];
        if (candidates.length === 0) {
            for (const [sProv, list] of sheetByProv.entries()) {
                if (normProv && (sProv.includes(normProv) || normProv.includes(sProv))) {
                    candidates = list;
                    break;
                }
            }
        }

        // Buscar el producto que coincida con el nombre dentro de ese proveedor
        let match = null;
        if (candidates.length > 0) {
            // 1. Coincidencia exacta de nombre
            match = candidates.find(c => c.normNombre === normProdName);
            // 2. Si no, coincidencia donde uno contenga al otro si la longitud es similar
            if (!match) {
                match = candidates.find(c => {
                    return (c.normNombre.includes(normProdName) || normProdName.includes(c.normNombre)) &&
                           Math.abs(c.normNombre.length - normProdName.length) <= 6;
                });
            }
            // 3. Coincidencia inteligente por palabras clave, variantes y capacidad
            if (!match) {
                let bestScore = 0;
                let bestCand = null;
                for (const c of candidates) {
                    const score = calcularScoreCoincidencia(appProd.nombre, appUnit, c.nombre);
                    if (score > bestScore && score >= 0.5) {
                        bestScore = score;
                        bestCand = c;
                    }
                }
                if (bestCand) match = bestCand;
            }
        }

        if (match) {
            // Determinar si es supermercado (con IVA) o resto (sin IVA)
            const isSuper = SUPERMERCADOS_LIST.some(s => normProv.includes(s));
            const nuevoPrecio = isSuper ? match.precioConIva : match.precioSinIva;
            const precioActual = parseFloat(appProd.precio) || 0;
            const ivaActual = (appProd.iva !== undefined && appProd.iva !== null) ? parseInt(appProd.iva) : null;
            const nuevoIva = match.ivaCalculado;

            const escandalloInfo = {
                cantidad: match.formatoCantidad || '',
                unidad: match.formatoUnidad || '',
                precioSinIva: match.precioSinIva,
                precioConIva: match.precioConIva,
                precioKgSinIva: match.precioKgSinIva,
                precioKgConIva: match.precioKgConIva,
                proveedor: match.proveedor,
                categoria: match.categoria
            };

            if (nuevoPrecio !== null && nuevoPrecio > 0) {
                const hayCambioPrecio = Math.abs(nuevoPrecio - precioActual) >= 0.005;
                const hayCambioIva = (nuevoIva !== null && ivaActual !== nuevoIva);

                if (hayCambioPrecio || hayCambioIva) {
                    cambiados.push({
                        appProd,
                        nombre: appProd.nombre,
                        proveedor: prodProv,
                        precioActual,
                        nuevoPrecio,
                        diff: nuevoPrecio - precioActual,
                        tipoIva: isSuper ? 'Con IVA' : 'Sin IVA',
                        ivaActual,
                        nuevoIva,
                        escandalloInfo,
                        sheetName: match.nombre,
                        selected: true
                    });
                } else {
                    iguales.push({
                        appProd,
                        nombre: appProd.nombre,
                        proveedor: prodProv,
                        precio: nuevoPrecio,
                        iva: nuevoIva,
                        escandalloInfo,
                        tipoIva: isSuper ? 'Con IVA' : 'Sin IVA'
                    });
                }
            } else {
                noEncontrados.push({ appProd, nombre: appProd.nombre, proveedor: prodProv, razon: 'Sin precio en hoja' });
            }
        } else {
            noEncontrados.push({ appProd, nombre: appProd.nombre, proveedor: prodProv, razon: 'No encontrado en hoja' });
        }
    }

    syncAnalisisResult = { cambiados, iguales, noEncontrados };

    // Actualizar contadores
    document.getElementById("stat-count-changed").innerText = cambiados.length;
    document.getElementById("stat-count-same").innerText = iguales.length;
    document.getElementById("stat-count-notfound").innerText = noEncontrados.length;
}

function filtrarVistaSync(tipo) {
    syncFiltroActivo = tipo;
    
    // Marcar activo en cards
    document.getElementById("stat-btn-cambiados").classList.toggle("active", tipo === 'cambiados');
    document.getElementById("stat-btn-iguales").classList.toggle("active", tipo === 'iguales');
    document.getElementById("stat-btn-noencontrados").classList.toggle("active", tipo === 'no_encontrados');

    const titleEl = document.getElementById("sync-list-title");
    const btnConfirm = document.getElementById("btn-confirm-sync");

    if (tipo === 'cambiados') {
        titleEl.innerText = `Productos con Cambio de Precio / IVA (${syncAnalisisResult.cambiados.length})`;
        btnConfirm.style.display = "inline-flex";
        renderListaCambiados();
    } else if (tipo === 'iguales') {
        titleEl.innerText = `Productos con Mismo Precio al Día (${syncAnalisisResult.iguales.length})`;
        btnConfirm.style.display = "none";
        renderListaIguales();
    } else if (tipo === 'no_encontrados') {
        titleEl.innerText = `Productos de la App no encontrados en Escandallo (${syncAnalisisResult.noEncontrados.length})`;
        btnConfirm.style.display = "none";
        renderListaNoEncontrados();
    }
}

function renderListaCambiados() {
    const listContainer = document.getElementById("sync-items-list");
    if (syncAnalisisResult.cambiados.length === 0) {
        listContainer.innerHTML = `<div style="padding: 30px; text-align: center; color: var(--text-muted);">🎉 ¡Todos los precios e IVAs coinciden exactamente con el Escandallo!</div>`;
        document.getElementById("btn-confirm-sync").disabled = true;
        return;
    }

    document.getElementById("btn-confirm-sync").disabled = false;
    actualizarTextoBotonSync();

    let html = '';
    syncAnalisisResult.cambiados.forEach((item, idx) => {
        const diffText = (item.diff > 0 ? `+${item.diff.toFixed(2)}` : item.diff.toFixed(2)) + ' €';
        const diffClass = item.diff > 0 ? 'diff-up' : (item.diff < 0 ? 'diff-down' : 'diff-none');
        
        let ivaBadge = '';
        if (item.nuevoIva !== null && item.nuevoIva !== undefined) {
            ivaBadge = `<span style="background: #e0f2fe; color: #0369a1; padding: 1px 5px; border-radius: 3px; font-weight: 600; font-size: 10px;">IVA ${item.nuevoIva}%</span>`;
        }

        html += `
            <div class="sync-item-row">
                <input type="checkbox" id="chk-sync-${idx}" ${item.selected ? 'checked' : ''} onchange="toggleSyncItem(${idx}, this.checked)" style="width: 18px; height: 18px; cursor: pointer; accent-color: var(--success);">
                <div class="sync-item-info">
                    <div class="sync-item-name">${item.nombre}</div>
                    <div class="sync-item-supplier">
                        <span class="sync-item-supplier-tag">${item.proveedor}</span>
                        <span>• ${item.tipoIva}</span>
                        ${ivaBadge}
                    </div>
                </div>
                <div class="sync-item-prices">
                    <span class="price-old">${item.precioActual.toFixed(2)} €</span>
                    <span class="material-icons-round" style="font-size: 14px; color: #94a3b8;">arrow_forward</span>
                    <span class="price-new">${item.nuevoPrecio.toFixed(2)} €</span>
                    <span class="price-diff-badge ${diffClass}">${diffText}</span>
                </div>
            </div>
        `;
    });
    listContainer.innerHTML = html;
}

function renderListaIguales() {
    const listContainer = document.getElementById("sync-items-list");
    if (syncAnalisisResult.iguales.length === 0) {
        listContainer.innerHTML = `<div style="padding: 20px; text-align: center; color: var(--text-muted);">No hay productos en esta sección.</div>`;
        return;
    }

    let html = '';
    syncAnalisisResult.iguales.forEach(item => {
        let ivaBadge = '';
        if (item.iva !== null && item.iva !== undefined) {
            ivaBadge = `<span style="background: #f1f5f9; color: #475569; padding: 1px 5px; border-radius: 3px; font-weight: 600; font-size: 10px;">IVA ${item.iva}%</span>`;
        }

        html += `
            <div class="sync-item-row">
                <span class="material-icons-round" style="color: #10b981; font-size: 18px;">check_circle</span>
                <div class="sync-item-info">
                    <div class="sync-item-name">${item.nombre}</div>
                    <div class="sync-item-supplier">
                        <span class="sync-item-supplier-tag">${item.proveedor}</span>
                        <span>• ${item.tipoIva}</span>
                        ${ivaBadge}
                    </div>
                </div>
                <div class="sync-item-prices">
                    <span class="price-new">${item.precio.toFixed(2)} €</span>
                    <span class="price-diff-badge diff-none">Al día</span>
                </div>
            </div>
        `;
    });
    listContainer.innerHTML = html;
}

function renderListaNoEncontrados() {
    const listContainer = document.getElementById("sync-items-list");
    if (syncAnalisisResult.noEncontrados.length === 0) {
        listContainer.innerHTML = `<div style="padding: 20px; text-align: center; color: var(--text-muted);">Todos los productos de tu catálogo están en la hoja.</div>`;
        return;
    }

    let html = '';
    syncAnalisisResult.noEncontrados.forEach(item => {
        html += `
            <div class="sync-item-row">
                <span class="material-icons-round" style="color: #f59e0b; font-size: 18px;">help_outline</span>
                <div class="sync-item-info">
                    <div class="sync-item-name">${item.nombre}</div>
                    <div class="sync-item-supplier">
                        <span class="sync-item-supplier-tag">${item.proveedor}</span>
                        <span>• ${item.razon}</span>
                    </div>
                </div>
            </div>
        `;
    });
    listContainer.innerHTML = html;
}

function toggleSyncItem(index, isChecked) {
    if (syncAnalisisResult.cambiados[index]) {
        syncAnalisisResult.cambiados[index].selected = isChecked;
    }
    actualizarTextoBotonSync();
}

function actualizarTextoBotonSync() {
    const count = syncAnalisisResult.cambiados.filter(c => c.selected).length;
    const btnText = document.getElementById("btn-confirm-sync-text");
    const btn = document.getElementById("btn-confirm-sync");
    if (btnText) btnText.innerText = `Aplicar ${count} Cambios de Precio e IVA`;
    if (btn) btn.disabled = count === 0;
}

async function ejecutarAplicarCambiosPrecios() {
    const itemsToUpdate = syncAnalisisResult.cambiados.filter(c => c.selected);
    if (itemsToUpdate.length === 0) {
        showToast("No hay productos seleccionados para actualizar", "error");
        return;
    }

    if (!confirm(`¿Confirmas la actualización de ${itemsToUpdate.length} productos (precios e IVA) en Firestore?\n\nSe registrará automáticamente en el historial de precios.`)) {
        return;
    }

    const btn = document.getElementById("btn-confirm-sync");
    btn.disabled = true;
    btn.innerHTML = `<div class="spinner" style="width: 16px; height: 16px; border-width: 2px; margin-right: 6px;"></div> Guardando...`;

    try {
        let batch = db.batch();
        let ops = 0;
        let totalUpdated = 0;

        for (const item of itemsToUpdate) {
            const p = item.appProd;
            const provId = p.supplierId || p.proveedor;
            const ref = db.collection("proveedores").doc(provId).collection("productos").doc(p.id);

            const hist = Array.isArray(p.historialPrecios) ? [...p.historialPrecios] : [];
            hist.push({
                fecha: new Date().toISOString(),
                precio: item.nuevoPrecio
            });
            if (hist.length > 20) hist.shift();

            const updateData = {
                precio: item.nuevoPrecio,
                historialPrecios: hist,
                ultimaActualizacionPrecio: firebase.firestore.FieldValue.serverTimestamp()
            };
            if (item.nuevoIva !== null && item.nuevoIva !== undefined) {
                updateData.iva = item.nuevoIva;
                p.iva = item.nuevoIva;
            }
            if (item.escandalloInfo) {
                updateData.escandalloInfo = item.escandalloInfo;
                p.escandalloInfo = item.escandalloInfo;
                const escU = (item.escandalloInfo.unidad || '').toLowerCase();
                const isContainerU = /\b(saco|caja|paquete|bolsa|garrafa|bandeja|pack|cart[oó]n)\b/i.test(p.unidad || '');
                const escCant = parseFloat(String(item.escandalloInfo.cantidad || '').replace(',', '.')) || 0;
                if (isContainerU && /\b(kg|kilo|litro|^l$)\b/.test(escU) && escCant > 1 && p.precioPorUnidadBase === undefined) {
                    const pUnit = parseFloat(item.escandalloInfo.precioUnitarioSinIva) || 0;
                    if (pUnit > 0 && Math.abs(parseFloat(item.nuevoPrecio) - pUnit) < 0.05) {
                        updateData.precioPorUnidadBase = true;
                        p.precioPorUnidadBase = true;
                    }
                }
            }

            batch.update(ref, updateData);

            // Actualizar objeto local en memoria
            p.precio = item.nuevoPrecio;
            p.historialPrecios = hist;

            ops++;
            totalUpdated++;

            if (ops >= 400) {
                await batch.commit();
                batch = db.batch();
                ops = 0;
            }
        }

        if (ops > 0) {
            await batch.commit();
        }

        showToast(`✅ ${totalUpdated} precios e IVAs actualizados correctamente`, "success");
        cerrarModalSyncEscandallo();
        
        // Recargar vista de productos en pantalla
        filtrarCatalogo();
    } catch (e) {
        console.error("Error al aplicar cambios de precios:", e);
        showToast("Error al guardar precios: " + e.message, "error");
    } finally {
        btn.disabled = false;
        btn.innerHTML = `<span class="material-icons-round" style="font-size: 18px;">check_circle</span> <span id="btn-confirm-sync-text">Aplicar Cambios</span>`;
    }
}

// --- SINCRONIZACIÓN AUTOMÁTICA DE LOS LUNES (09:00 / Semanal) ---
async function verificarYSincronizarPreciosLunesAutomatico() {
    try {
        const hoy = new Date();
        const diaSemana = hoy.getDay(); // 0: Dom, 1: Lun, 2: Mar, ...
        const diasDesdeLunes = (diaSemana === 0 ? -6 : 1 - diaSemana);
        const fechaLunes = new Date(hoy);
        fechaLunes.setDate(hoy.getDate() + diasDesdeLunes);
        const lunesStr = fechaLunes.toISOString().split('T')[0]; // "YYYY-MM-DD"

        const docConfig = await db.collection("system").doc("config").get();
        const lastSyncMonday = docConfig.exists ? docConfig.data().lastSyncMonday : null;

        if (lastSyncMonday !== lunesStr) {
            console.log(`🕒 Lunes detectado (${lunesStr}). Iniciando sincronización automática de precios e IVA en segundo plano...`);
            await sincronizarEscandalloSilencioso(lunesStr);
        }
    } catch (e) {
        console.warn("Error en comprobación de sincronización semanal:", e);
    }
}

async function sincronizarEscandalloSilencioso(lunesStr) {
    try {
        const res = await fetch(ESCANDALLO_CSV_URL);
        if (!res.ok) return;
        const csvText = await res.text();
        const sheetRows = parsearCSVEscandallo(csvText);

        analizarCatalogoVsEscandallo(sheetRows);
        const itemsToUpdate = syncAnalisisResult.cambiados;

        if (itemsToUpdate.length > 0) {
            let batch = db.batch();
            let ops = 0;
            let total = 0;

            for (const item of itemsToUpdate) {
                const p = item.appProd;
                const provId = p.supplierId || p.proveedor;
                const ref = db.collection("proveedores").doc(provId).collection("productos").doc(p.id);

                const hist = Array.isArray(p.historialPrecios) ? [...p.historialPrecios] : [];
                hist.push({
                    fecha: new Date().toISOString(),
                    precio: item.nuevoPrecio
                });
                if (hist.length > 20) hist.shift();

                const updateData = {
                    precio: item.nuevoPrecio,
                    historialPrecios: hist,
                    ultimaActualizacionPrecio: firebase.firestore.FieldValue.serverTimestamp()
                };
                if (item.nuevoIva !== null && item.nuevoIva !== undefined) {
                    updateData.iva = item.nuevoIva;
                    p.iva = item.nuevoIva;
                }
                if (item.escandalloInfo) {
                    updateData.escandalloInfo = item.escandalloInfo;
                    p.escandalloInfo = item.escandalloInfo;
                    const escU = (item.escandalloInfo.unidad || '').toLowerCase();
                    const isContainerU = /\b(saco|caja|paquete|bolsa|garrafa|bandeja|pack|cart[oó]n)\b/i.test(p.unidad || '');
                    const escCant = parseFloat(String(item.escandalloInfo.cantidad || '').replace(',', '.')) || 0;
                    if (isContainerU && /\b(kg|kilo|litro|^l$)\b/.test(escU) && escCant > 1 && p.precioPorUnidadBase === undefined) {
                        const pUnit = parseFloat(item.escandalloInfo.precioUnitarioSinIva) || 0;
                        if (pUnit > 0 && Math.abs(parseFloat(item.nuevoPrecio) - pUnit) < 0.05) {
                            updateData.precioPorUnidadBase = true;
                            p.precioPorUnidadBase = true;
                        }
                    }
                }

                batch.update(ref, updateData);
                p.precio = item.nuevoPrecio;
                p.historialPrecios = hist;
                ops++;
                total++;

                if (ops >= 400) {
                    await batch.commit();
                    batch = db.batch();
                    ops = 0;
                }
            }

            if (ops > 0) await batch.commit();
            console.log(`✅ Sincronización automática de lunes: ${total} productos actualizados.`);
        }

        await db.collection("system").doc("config").set({
            lastSyncMonday: lunesStr,
            lastSyncDate: new Date().toISOString()
        }, { merge: true });

        filtrarCatalogo();
    } catch (err) {
        console.error("Error en sincronización automática silenciosa:", err);
    }
}

window.abrirModalSyncEscandallo = abrirModalSyncEscandallo;
window.cerrarModalSyncEscandallo = cerrarModalSyncEscandallo;
window.filtrarVistaSync = filtrarVistaSync;
window.toggleSyncItem = toggleSyncItem;
window.ejecutarAplicarCambiosPrecios = ejecutarAplicarCambiosPrecios;
window.verificarYSincronizarPreciosLunesAutomatico = verificarYSincronizarPreciosLunesAutomatico;
window.abrirModalProductosProveedor = abrirModalProductosProveedor;
window.cerrarModalProductosProveedor = cerrarModalProductosProveedor;
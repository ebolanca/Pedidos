# Estado del Proyecto: Pedidos

## 1. Identidad y Entorno Exacto

- **Estado:** Activo (`v13.4.4`)
- **Última actualización:** 2026-12-14
- **Propósito:** PWA de pedidos a proveedores y gestión de catálogo para Cafetería El Raíl, con interfaz **Daylight / Light-First**, Modo Lector dual (`48 h`), conteo ciego selectivo, panel Admin y sugerencias basadas en consumo real de Ágora TPV e histórico de facturas (6 meses).
- **Stack:** HTML/CSS/JS Vanilla + PWA (`public/sw.js`) + Firebase (`hosting` → `public/`, `firestore.rules`) + scripts Node (`firebase-admin`, `ssh2`).
- **Remoto GitHub:** `https://github.com/ebolanca/Pedidos.git` (rama `main`)
- **Ruta local MSI:** `C:\Users\MSI Roberto\Documents\GitHub\Pedidos`
- **Ruta exacta OMEN (`ssh omen`):** `/mnt/d/03_Trabajo/Pedidos`
- **Proyecto Firebase:** `pedidos-rail-app-2025-87f2c` (Firebase Hosting + Firestore)
- **Procesos / Automatizaciones:** PM2 OMEN `pedidos-agora-sync` (`/mnt/d/03_Trabajo/Pedidos/scripts/agora_sync/sync_agora_omen.js`, online) + GitHub Actions `.github/workflows/sync_prices_monday.yml`.
- **Datos en vivo:** `36` proveedores, `610` productos (`11` con `conteoCiego: true`, `21` con `precioPorUnidadBase: true`), `31/31` sugerencias Ágora válidas.
- **Credenciales locales (NO versionar):** MSI: `pedidos-service-account.json`, `scripts/pedidos-service-account.json`, `elrail-ssh.json` y `scripts/backups/` (ej. `pre_clean_names_v1332.json`). OMEN: `/home/roberto/.secrets/` (`0600`).

## 2. Mapa de Arquitectura (Ficheros Clave)

| Ruta | Responsabilidad |
| :--- | :--- |
| `public/index.html` | Interfaz PWA Daylight / Light-First («Confirmar lista» en 1 toque) y Modo Lector dual sin ocultación (`48 h`). |
| `public/css/styles.css` | Hoja de estilos principal de la PWA de pedidos. |
| `public/js/main.js` | Lógica cliente (`v8_getPrecioBulto()`, `v8_formatearUnidadDisplay()`, `v8_copiarListaActual()`, Modo Lector separado, conteo ciego, WhatsApp). |
| `public/sw.js` | Service Worker PWA (solo caché local resiliente, `fetch` con `cache: 'no-store'`, excluye orígenes externos y `version.json`). |
| `public/version.json` | Manifiesto de versión ligera consultado con `cache: 'no-store'` antes de cargar módulos JS (anti-caché iOS Safari). |
| `public/admin.html`, `public/js/admin.js` | Panel Admin de catálogo, `#prod-precio-base` y auto-detección Escandallo. |
| `public/js/modules/agora_logic.js` | Motor de sugerencias en bultos reales desde Ágora TPV (alias `patatas`/`cebollas`). |
| `public/js/modules/holiday_alerts.js` | Alertas de festivos y ajustes de ventana de pedidos. |
| `scripts/agora_sync/sync_agora_omen.js` | Worker PM2 `pedidos-agora-sync` en OMEN: lee Ágora TPV vía SSH y actualiza `sugerencias/*`. |
| `scripts/agora_sync/ecosystem.omen.config.js` | Definición PM2 del sincronizador Ágora en OMEN. |
| `.github/workflows/sync_prices_monday.yml` | Automatización semanal de sincronización de precios desde facturas. |
| `firebase.json` | Configuración Hosting (`public/`) y cabeceras `no-cache, no-store, must-revalidate`. |
| `firestore.rules` | Reglas Firestore de `pedidos-rail-app-2025-87f2c` con acceso `isGestionRail()`. |
| `package.json` | Dependencias (`firebase-admin`, `ssh2`) y versión activa (`13.4.3`). |

## 3. Contratos de Datos y Dependencias Cruzadas

| Colección / Tabla / Endpoint | Dueño de escritura | Quién lo lee | Regla de contrato |
| :--- | :--- | :--- | :--- |
| Firestore `proveedores` (`36` docs) | `public/admin.html` | `public/js/main.js`, `whatsapp-bot-horarios` | Campos operativos `diasPedido` y `avisarA` (en `22` proveedores). |
| Firestore `productos` (`610` docs) | `public/admin.html`, migraciones | `public/js/main.js`, `agora_logic.js` | Campos `formatoEnvase`, `factorEnvase`, `conteoCiego` (`11` críticos), `precioPorUnidadBase` (`21` refs). |
| Firestore `borradores/{prov}` | `public/js/main.js` | `public/js/main.js`, `whatsapp-bot-horarios` | Incluye `revisadoPorUsuario`; se vacía automáticamente al emitir el pedido. |
| Firestore `pedidos` y `conteos_stock` | `public/js/main.js` | Modo Lector (`48 h`, agrupación virtual por proveedor con suma + desglose `1 + 1` y borrador aparte), `GestionRail` (`isGestionRail()`) | ID único con hora (`YYYY-MM-DD_HHmmss_Prov_User_rnd`, siempre `create`); `lector_dismissed_orders` por grupo y `lector_check_{prov}_{dia}_{prodId}`; `conteos_stock` piloto ciego. |
| Firestore `sugerencias/*` (`31/31` docs) | `pedidos-agora-sync` (OMEN) | `public/js/modules/agora_logic.js` | Sugerencias en bultos reales calculadas desde consumo solo lectura de Ágora TPV. |
| Firestore `system/config` | Scripts de despliegue | `public/js/main.js`, `public/js/admin.js` | Versión activa (`13.4.4`, comparación SemVer real en `initVersionWatcher` + bootstrap `version.json`). Colección `asistente_pedidos_logs` cerrada. |

## 4. Comandos Operativos Validados

### Validación sintáctica local (solo lectura)

```bash
node --check public/js/main.js
node --check public/js/admin.js
node --check public/js/modules/agora_logic.js
```

### Despliegue Firebase acotado (`--project pedidos-rail-app-2025-87f2c` obligatorio)

```bash
firebase deploy --only hosting --project pedidos-rail-app-2025-87f2c
firebase deploy --only firestore:rules --project pedidos-rail-app-2025-87f2c
```

### Sincronización Git y verificación PM2 en OMEN

```bash
ssh omen "git -C /mnt/d/03_Trabajo/Pedidos pull --ff-only"
ssh omen "pm2 list | grep pedidos-agora-sync"
ssh omen "pm2 logs pedidos-agora-sync --lines 30 --nostream"
# Solo tras cambios aprobados en agora_sync/: ssh omen "pm2 restart pedidos-agora-sync"
```

## 5. Invariantes Críticas (Líneas Rojas)

- **Aislamiento de proyecto Firebase:** Jamás desplegar contra `alquiler-pisos-23550` ni ejecutar `firebase deploy` sin `--project pedidos-rail-app-2025-87f2c` y `--only`.
- **Seguridad y caché:** Preservar `isGestionRail()` en `firestore.rules`, cero API keys en cliente, `public/sw.js` sin interceptar peticiones externas y `Cache-Control: no-cache, no-store, must-revalidate` en `html|js|css|json` y `/sw.js`.
- **Contratos funcionales de cálculo:** Mantener `v8_getPrecioBulto()` y `v8_formatearUnidadDisplay()` respetando `precioPorUnidadBase` y `factorEnvase`, alias `patatas`/`cebollas` en `agora_logic.js` y envío WhatsApp vía `window.location.href`.
- **Respaldo de UI previa:** Conservar el tag Git `pre-ui-daylight-v13`.
- **Cero secretos ni backups en Git:** Nunca subir `*service-account*.json`, `elrail-ssh.json`, `.env` ni `scripts/backups/`.

## 6. Estado Actual y Deuda Técnica Abierta

- [x] `v13.4.4` desplegada en `pedidos-rail-app-2025-87f2c` (hardening anti-caché para iPhone/iOS Safari: `Cache-Control: no-cache, no-store, must-revalidate` también en raíz `/` en `firebase.json`, `public/version.json` + bootstrap inline con `window.__hardResetApp`, protección anti-bucle en `sessionStorage`, `pageshow`/BFCache + `visibilitychange`, watchdog `8 s` en `#loading-screen`, botón manual de limpieza en cuenta/login, `sw.js` solo local con `cache: 'no-store'` y `updateViaCache: 'none'`, `firebase-init.js` sin `synchronizeTabs` en iOS, imports versionados en `sync_version.js`); `main` limpio y sincronizado entre MSI y OMEN (`pedidos-agora-sync` online, `31/31` sugerencias válidas).
- [ ] Revisar los primeros registros reales en `conteos_stock` tras el piloto de los `11` productos críticos con `conteoCiego: true`.
- [ ] Conectar `Horarios/public-app/whatsapp-bot/pedidos_reminder.js` a `diasPedido`, `avisarA` y `revisadoPorUsuario`, y retirar la copia obsoleta `Pedidos/scripts/pedidos_reminder.js`.
- [ ] Completar manualmente `formatoEnvase` en `admin.html` para productos activos del Grupo C.
- [ ] Decidir limpieza de referencias duplicadas/residuales: `DIBECE_infusiontila`, `DIBECE_infusiontenegroconcanela`, `PASCUAL_nescafe` vs `VECINO_cafenescafemonodosis`, y `REYESMAGOS_cachaca` vs `REYESMAGOS_cachaza`.

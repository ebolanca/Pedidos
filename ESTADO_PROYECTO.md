# Estado del Proyecto: Pedidos

## 1. Cabecera
- **Última actualización:** 2026-12-11
- **Versión activa:** `v13.3.2`
- **Rama:** `main`
- **Proyecto Firebase / Plataforma:** `pedidos-rail-app-2025-87f2c` (Firebase Hosting + Firestore)

## 2. Resumen y Entorno Operativo
- **Propósito:** PWA de pedidos a proveedores y gestión de catálogo para Cafetería El Raíl, con interfaz **Daylight / Light-First**, Modo Lector dual (`48 h`), conteo ciego selectivo, panel Admin y sugerencias basadas en consumo real de Ágora TPV e histórico de facturas (6 meses).
- **Stack:** HTML/CSS/JS Vanilla + PWA (`public/sw.js`) + Firebase (`hosting` → `public/`, `firestore.rules`) + scripts Node (`firebase-admin`, `ssh2`).
- **Archivos clave:**
  - `public/index.html`, `public/css/styles.css`, `public/js/main.js`, `public/sw.js` (app cliente, Modo Lector dual y caché PWA).
  - `public/admin.html`, `public/js/admin.js` (panel Admin y auto-detección Escandallo).
  - `public/js/modules/agora_logic.js` + `holiday_alerts.js` (motor de sugerencias en bultos reales y festivos).
  - `scripts/agora_sync/sync_agora_omen.js` + `scripts/invoices/` (sincronización consumo Ágora y precios facturas).
- **Ruta local MSI:** `C:\Users\MSI Roberto\Documents\GitHub\Pedidos`
- **Ruta exacta OMEN (`ssh omen`):** `/mnt/d/03_Trabajo/Pedidos`
- **Procesos / Automatizaciones:**
  - PM2 OMEN: `pedidos-agora-sync` (`scripts/agora_sync/ecosystem.omen.config.js`).
  - GitHub Actions: `.github/workflows/sync_prices_monday.yml`.
- **Credenciales locales Admin SDK (NO versionar):**
  - MSI: `pedidos-service-account.json` y `scripts/pedidos-service-account.json`.
  - OMEN: `/home/roberto/.secrets/` (`0600`).

## 3. Mapa de Datos y Contratos entre Sistemas
- **Firestore (`pedidos-rail-app-2025-87f2c`):**
  - `proveedores` (`36` docs): campos operativos `diasPedido` y `avisarA` (en `22` proveedores).
  - `productos` (`610` docs): campos `formatoEnvase`, `factorEnvase`, `conteoCiego` (`11` críticos) y `precioPorUnidadBase` (`21` refs).
  - `borradores/{prov}`: estado temporal con `revisadoPorUsuario`, vaciado automáticamente al enviar el pedido.
  - `pedidos` / histórico: pedidos emitidos consumidos también por Modo Lector (`48 h`).
  - `sugerencias/*` (`31/31` docs): sugerencias de compra en bultos reales calculadas desde Ágora TPV.
  - `conteos_stock`: registros del piloto de conteo ciego selectivo.
  - `system/config`: versión activa (`13.3.2`). Colección `asistente_pedidos_logs` cerrada.
- **Dependencias entre sistemas:**
  - `pedidos-agora-sync` (OMEN) lee Ágora TPV vía SSH y escribe `sugerencias/*`.
  - `Horarios` (`whatsapp-bot-horarios` → `pedidos_reminder.js` / `pedidos_service.js`) lee/avisa sobre Firestore de `Pedidos`.
  - `GestionRail` tiene permiso de lectura cruzada en `firestore.rules` mediante `isGestionRail()`.

## 4. Invariantes Críticas (Líneas Rojas)
- **Despliegue Hosting acotado:** `firebase deploy --only hosting --project pedidos-rail-app-2025-87f2c`
- **Despliegue Reglas acotado:** `firebase deploy --only firestore:rules --project pedidos-rail-app-2025-87f2c`
- **Aislamiento de proyecto:** Jamás desplegar contra `alquiler-pisos-23550` ni ejecutar `firebase deploy` sin `--project` y `--only`.
- **Seguridad y caché:**
  - Preservar `isGestionRail()` en `firestore.rules`, cero API keys en cliente y protección XSS/borrado.
  - `public/sw.js` no debe interceptar peticiones externas; `Cache-Control: no-cache, no-store, must-revalidate` en `html|js|css|json` y `/sw.js`.
  - Nunca subir `*service-account*.json`, `.env` ni `scripts/backups/` (ej. `pre_clean_names_v1332.json`).
- **Contratos funcionales:**
  - Mantener `v8_getPrecioBulto()` y `v8_formatearUnidadDisplay()` respetando `precioPorUnidadBase` y `factorEnvase`, alias `patatas`/`cebollas` en `agora_logic.js`, WhatsApp vía `window.location.href` y `lector_dismissed_orders` por ID único.
  - Conservar tag de respaldo UI previa `pre-ui-daylight-v13`.

## 5. Estado Actual y Deuda Conocida
- **En producción:** `v13.3.2` y `firestore.rules` desplegadas y verificadas (`system/config`, Hosting, Rules y `admin.js` en `13.3.2`, HTTP `200`). Repos MSI y OMEN limpios y sincronizados en `main`.
- **Datos en vivo:** `36` proveedores / `610` productos (`99` nombres saneados, `11` con `conteoCiego: true`, `21` con `precioPorUnidadBase: true`); `sugerencias/*` (`04:40:45`) `31/31` válidas; `conteos_stock` habilitada.
- **Deuda conocida / limpiezas abiertas:**
  - `Dibece` conserva `DIBECE_infusiontila` y `DIBECE_infusiontenegroconcanela` (sin equivalente en `Teainfusion`).
  - Coexisten `PASCUAL_nescafe` con `VECINO_cafenescafemonodosis`, y `REYESMAGOS_cachaca` con `REYESMAGOS_cachaza`.
  - Completar manualmente `formatoEnvase` en `admin.html` para productos activos del Grupo C.
  - Retirar/unificar la copia obsoleta `Pedidos/scripts/pedidos_reminder.js` frente al bot vivo en `Horarios`.

## 6. Próximos Pasos y Última Sesión
- **Pendientes inmediatos:**
  - [ ] Revisar los primeros registros reales en `conteos_stock` tras el piloto de los `11` productos críticos.
  - [ ] Conectar `Horarios/public-app/whatsapp-bot/pedidos_reminder.js` a `diasPedido`, `avisarA` y `revisadoPorUsuario`, y retirar `Pedidos/scripts/pedidos_reminder.js`.
  - [ ] Completar `formatoEnvase` del Grupo C en `admin.html` y decidir limpieza de `DIBECE_infusion*`, `REYESMAGOS_cachaca` y `PASCUAL_nescafe`.
- **Última sesión (`2026-12-11`):**
  - Backup `scripts/backups/pre_clean_names_v1332.json` y migración de `114` docs (`99` nombres saneados, `21` marcados con `precioPorUnidadBase: true`, `factorEnvase: 100` en Canónigos/Rúcula).
  - Implementados `v8_getPrecioBulto()` y `v8_formatearUnidadDisplay()` en `main.js`, alias `patatas`/`cebollas` en `agora_logic.js` y `#prod-precio-base` + auto-detección Escandallo en `admin.html`/`admin.js`; desplegada `v13.3.2` y sincronizados MSI y OMEN.
- **Punto exacto de reanudación:** `v13.3.2` estable en producción; MSI y OMEN limpios en `main`.

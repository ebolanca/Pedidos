# Estado del Proyecto: Pedidos
> Última actualización: 2026-12-11 10:52 | Versión: v13.3.1 | Rama: main

## 1. Resumen y Arquitectura (Estable)
- **Propósito:** App PWA de pedidos a proveedores y gestión de catálogo para Raíl, con panel Admin y sugerencias basadas en consumo real de Ágora TPV e histórico de facturas (6 meses).
- **Stack / Despliegue:** HTML/CSS/JS Vanilla + PWA (`public/sw.js`) + Firebase (`--project pedidos-rail-app-2025-87f2c`, Firestore con `firestore.rules`) + scripts Node (`firebase-admin`, `ssh2`) en **OMEN** (PM2 `scripts/agora_sync/ecosystem.omen.config.js`) y GitHub Actions (`sync_prices_monday.yml`).
- **Puntos clave:**
  - `public/index.html`, `public/css/styles.css`, `public/js/main.js`, `public/admin.html`, `public/js/admin.js`, `public/sw.js` (app cliente Daylight UI, Modo Lector dual, conteo ciego selectivo, admin y caché PWA).
  - `public/js/modules/agora_logic.js` + `public/js/modules/holiday_alerts.js` (cálculo de sugerencias Ágora TPV en bultos reales y alertas de festivos).
  - `scripts/agora_sync/sync_agora_omen.js` y `scripts/invoices/` (sincronización de consumo Ágora y precios de facturas).

## 2. Decisiones Técnicas Vigentes
- 2026-12-01: Integración de consumo real Ágora TPV + histórico de facturas 6m con tope de cordura en sugerencias y relleno de precios faltantes.
- 2026-12-04 (`v12.0.0`): Hardening de seguridad (`firestore.rules`, retirada de API key en cliente), protección XSS/borrado y SW sin interceptar peticiones externas.
- 2026-12-10 (`v12.2.2`–`v12.2.4`): Catálogo ampliado y saneado (`36` proveedores / `610` productos), `diasPedido`/`avisarA` en 22 proveedores, `revisadoPorUsuario` en `borradores/{prov}`, normalización `Botella 1 L`/`0.70 L` en `Reyes magos`, lectura restaurada para `isGestionRail()`, y `sugerencias/*` 100% válidas.
- 2026-12-11 (`v13.0.0`–`v13.3.1`): Rediseño UI principal **Daylight / Light-First**, purga de código muerto y asistente IA (`asistente_pedidos_logs` cerrado), vaciado automático de `borradores/{prov}` tras envío, WhatsApp con `window.location.href`, retirada de `Cargar`, motor `agora_logic.js` en bultos reales (`Math.round` + multi-bulto + `formatoEnvase`), campo legible `formatoEnvase` en tarjetas/Admin/`209` productos, **Modo Lector dual** (`48 h`, tachados en `localStorage`, `lector_dismissed_orders` por ID único) y **conteo ciego selectivo** activo en piloto de `11` artículos críticos (con respaldo `agoraInsights` en `stockObjetivo`, ajuste manual de `PEDIR` y registro completo en `conteos_stock` incluyendo `cantidad_pedida: 0`). Tag de respaldo: `pre-ui-daylight-v13`.

## 3. Estado Actual (Prod / Local)
- **Funcionando:** `v13.3.1` y `firestore.rules` desplegadas en `pedidos-rail-app-2025-87f2c` (`system/config`, Hosting, Rules y `admin.js` verificados en `13.3.1`); `main...origin/main` y OMEN sincronizados. Catálogo Firestore en **36 proveedores / 610 productos** (`11` con `conteoCiego: true`); `sugerencias/*` (`04:40:45`) `31/31` válidas; `conteos_stock` habilitada.
- **Errores conocidos / Deuda:** `Dibece` conserva `DIBECE_infusiontila` y `DIBECE_infusiontenegroconcanela` (sin equivalente en `Teainfusion`). `PASCUAL_nescafe` coexiste con `VECINO_cafenescafemonodosis` y `REYESMAGOS_cachaca` con `REYESMAGOS_cachaza`.

## 4. Próximos Pasos (Pendiente)
- [ ] Revisar los primeros registros reales en `conteos_stock` tras el piloto de los `11` productos críticos.
- [ ] Conectar `Horarios/public-app/whatsapp-bot/pedidos_reminder.js` a `diasPedido`, `avisarA` y `revisadoPorUsuario` en Firestore (y unificar/retirar la copia obsoleta en `Pedidos/scripts/pedidos_reminder.js`).
- [ ] Completar a mano `formatoEnvase` en `admin.html` para los productos activos del Grupo C y decidir limpieza de `DIBECE_infusion*`, `REYESMAGOS_cachaca` y `PASCUAL_nescafe`.

## 5. Última Sesión (Contexto de Reanudación)
- **Hecho:**
  - Reforzado `v8_getStockObjetivo()` con respaldo de `agoraInsights` (cuando no hay sugerencia GestionRail), habilitado ajuste manual en `PEDIR` tras introducir el stock contado y verificado el registro completo de `conteos_stock` incluyendo `cantidad_pedida: 0`.
  - Activado piloto `conteoCiego: true` en `11` artículos críticos (`105`, `Dibece`, `Mahou`, `Coca cola`, `Cafento`, `Reyes magos`), desplegada `v13.3.1` en Hosting (HTTP `200` en 4 endpoints), subida a `main` y sincronizado OMEN.
- **Punto exacto donde se dejó:** `v13.3.1` en producción (Hosting) con piloto de 11 productos en conteo ciego y repos MSI/OMEN limpios y sincronizados en `main`.

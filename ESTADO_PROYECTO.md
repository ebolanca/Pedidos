# Estado del Proyecto: Pedidos
> Última actualización: 2026-12-11 08:38 | Versión: v13.2.0 | Rama: main

## 1. Resumen y Arquitectura (Estable)
- **Propósito:** App PWA de pedidos a proveedores y gestión de catálogo para Raíl, con panel Admin y sugerencias basadas en consumo real de Ágora TPV e histórico de facturas (6 meses).
- **Stack / Despliegue:** HTML/CSS/JS Vanilla + PWA (`public/sw.js`) + Firebase (`--project pedidos-rail-app-2025-87f2c`, Firestore con `firestore.rules`) + scripts Node (`firebase-admin`, `ssh2`) en **OMEN** (PM2 `scripts/agora_sync/ecosystem.omen.config.js`) y GitHub Actions (`sync_prices_monday.yml`).
- **Puntos clave:**
  - `public/index.html`, `public/css/styles.css`, `public/js/main.js`, `public/admin.html`, `public/js/admin.js`, `public/sw.js` (app cliente Daylight UI, admin y caché PWA).
  - `public/js/modules/agora_logic.js` + `public/js/modules/holiday_alerts.js` (cálculo de sugerencias Ágora TPV en bultos reales y alertas de festivos).
  - `scripts/agora_sync/sync_agora_omen.js` y `scripts/invoices/` (sincronización de consumo Ágora y precios de facturas).

## 2. Decisiones Técnicas Vigentes
- 2026-12-01: Integración de consumo real Ágora TPV + histórico de facturas 6m con tope de cordura en sugerencias y relleno de precios faltantes.
- 2026-12-04 (`v12.0.0`): Hardening de seguridad (`firestore.rules`, retirada de API key en cliente), protección XSS/borrado y SW sin interceptar peticiones externas.
- 2026-12-10 (`v12.2.2`–`v12.2.4`): Catálogo ampliado y saneado (`36` proveedores / `610` productos), `diasPedido`/`avisarA` en 22 proveedores, `revisadoPorUsuario` en `borradores/{prov}`, normalización `Botella 1 L`/`0.70 L` en `Reyes magos`, lectura restaurada para `isGestionRail()`, y `sugerencias/*` 100% válidas.
- 2026-12-11 (`v13.0.0`–`v13.2.0`): Rediseño UI principal **Daylight / Light-First**, purga de código muerto y asistente IA (`asistente_pedidos_logs` cerrado en `firestore.rules`), vaciado automático de `borradores/{prov}` tras envío, WhatsApp con `window.location.href`, retirada de `Cargar`, limpieza de 7 borradores residuales, motor `agora_logic.js` en bultos reales (`Math.round` + multi-bulto + `formatoEnvase`) e implantación del campo legible `formatoEnvase` en tarjetas, `admin.html` (auto-sugerencia de factor) y `208` productos Firestore (backup en `scripts/backups/` ignorado en Git). Tag de respaldo: `pre-ui-daylight-v13`.

## 3. Estado Actual (Prod / Local)
- **Funcionando:** `v13.2.0` y `firestore.rules` desplegadas en `pedidos-rail-app-2025-87f2c` (`system/config`, Hosting y `admin.js` verificados en `13.2.0`); `main...origin/main` y OMEN sincronizados. Catálogo Firestore en **36 proveedores / 610 productos** (`208` con `formatoEnvase`, `25` sospechosos del Grupo B excluidos); `sugerencias/*` (`04:40:45`) `31/31` válidas; `borradores/*` saneados.
- **Errores conocidos / Deuda:** `Dibece` conserva `DIBECE_infusiontila` y `DIBECE_infusiontenegroconcanela` (sin equivalente en `Teainfusion`). `PASCUAL_nescafe` coexiste con `VECINO_cafenescafemonodosis` y `REYESMAGOS_cachaca` con `REYESMAGOS_cachaza`.

## 4. Próximos Pasos (Pendiente)
- [ ] Conectar `Horarios/public-app/whatsapp-bot/pedidos_reminder.js` a `diasPedido`, `avisarA` y `revisadoPorUsuario` en Firestore (y unificar/retirar la copia obsoleta en `Pedidos/scripts/pedidos_reminder.js`).
- [ ] Completar a mano `formatoEnvase` en `admin.html` para los productos activos del Grupo C (`Chinos`, `Mercamadrid` Tomates/Limas/Jamón/Salmón) y los 25 sospechosos del Grupo B si se desea.
- [ ] Decidir si migrar a `Teainfusion` o retirar `DIBECE_infusiontila`/`DIBECE_infusiontenegroconcanela`, `REYESMAGOS_cachaca` y `PASCUAL_nescafe`, y confirmar encargado de `Jasa`.

## 5. Última Sesión (Contexto de Reanudación)
- **Hecho:**
  - Backup completo en `scripts/backups/pre_formato_envase_v1320.json` (`scripts/backups/` añadido a `.gitignore`) y migración segura de `formatoEnvase` a `208` productos (`MERCAMADRI_aguacates` `12 uds` / factor `12`, `MERCAMADRI_limones` `10 kg` / factor `10000` verificado en `facturas_historico_6m`, `99` Grupo A y `107` Grupo B limpios; `25` sospechosos sin tocar).
  - Integrado `formatoEnvase` en `agora_logic.js`, tarjetas de `main.js` (sin duplicar texto si ya está en `unidad`) y `admin.html`/`admin.js` (con auto-sugerencia de `#prod-agora-factor`); desplegada `v13.2.0` en Hosting (HTTP `200` en 4 endpoints), subida a `main` y sincronizado OMEN.
- **Punto exacto donde se dejó:** `v13.2.0` en producción (Hosting) y repos MSI/OMEN limpios y sincronizados en `main`.

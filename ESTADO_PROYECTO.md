# Estado del Proyecto: Pedidos
> Última actualización: 2026-12-11 07:37 | Versión: v13.0.0 | Rama: main

## 1. Resumen y Arquitectura (Estable)
- **Propósito:** App PWA de pedidos a proveedores y gestión de catálogo para Raíl, con panel Admin, asistente IA y sugerencias basadas en consumo real de Ágora TPV e histórico de facturas (6 meses).
- **Stack / Despliegue:** HTML/CSS/JS Vanilla + PWA (`public/sw.js`) + Firebase (`--project pedidos-rail-app-2025-87f2c`, Firestore con `firestore.rules`) + scripts Node (`firebase-admin`, `ssh2`) en **OMEN** (PM2 `scripts/agora_sync/ecosystem.omen.config.js`) y GitHub Actions (`sync_prices_monday.yml`).
- **Puntos clave:**
  - `public/index.html`, `public/css/styles.css`, `public/js/main.js`, `public/js/admin.js`, `public/sw.js` (app cliente Daylight UI, admin y caché PWA).
  - `public/js/modules/agora_logic.js` + `public/js/modules/assistant.js` (cálculo de sugerencias Ágora TPV y asistente).
  - `scripts/agora_sync/sync_agora_omen.js` y `scripts/invoices/` (sincronización de consumo Ágora y precios de facturas).

## 2. Decisiones Técnicas Vigentes
- 2026-12-01: Integración de consumo real Ágora TPV + histórico de facturas 6m con tope de cordura en sugerencias y relleno de precios faltantes.
- 2026-12-04 (`v12.0.0`): Hardening de seguridad (`firestore.rules`, retirada de API key en cliente), protección XSS/borrado y SW sin interceptar peticiones externas.
- 2026-12-10 (`v12.2.2`–`v12.2.4`): Catálogo ampliado y saneado (`36` proveedores / `610` productos), `diasPedido`/`avisarA` en 22 proveedores, `revisadoPorUsuario` en `borradores/{prov}`, normalización `Botella 1 L`/`0.70 L` en `Reyes magos`, lectura restaurada para `isGestionRail()`, y `sugerencias/*` 100% válidas.
- 2026-12-11 (`v13.0.0`): Rediseño UI principal **Daylight / Light-First** (paleta `#F8FAFC`/`#FFFFFF`/`#E2E8F0`, tarjetas con máx. 4 datos + stepper táctil `44×44 px` + panel expandible con nota inline y bloque Admin, dock único con menú `⋮` y hoja `Enviar pedido` que guarda en Firestore antes de abrir WhatsApp/Email), retirada de `#debug-bar`, purga de calculadora/comparador muertos y `ui_updates.js`, y tag de respaldo `pre-ui-daylight-v13`.

## 3. Estado Actual (Prod / Local)
- **Funcionando:** `v13.0.0` desplegada en Hosting `pedidos-rail-app-2025-87f2c` (`system/config` y `admin.js` alineados a `13.0.0`); `main...origin/main` y OMEN sincronizados. Catálogo Firestore intacto en **36 proveedores / 610 productos**.
- **Errores conocidos / Deuda:** `Dibece` conserva `DIBECE_infusiontila` y `DIBECE_infusiontenegroconcanela` (sin equivalente en `Teainfusion`). `PASCUAL_nescafe` coexiste con `VECINO_cafenescafemonodosis` y `REYESMAGOS_cachaca` con `REYESMAGOS_cachaza`.

## 4. Próximos Pasos (Pendiente)
- [ ] Conectar `Horarios/public-app/whatsapp-bot/pedidos_reminder.js` a `diasPedido`, `avisarA` y `revisadoPorUsuario` en Firestore (y unificar/retirar la copia obsoleta en `Pedidos/scripts/pedidos_reminder.js`).
- [ ] Decidir si migrar a `Teainfusion` o retirar `DIBECE_infusiontila` y `DIBECE_infusiontenegroconcanela`, además de `REYESMAGOS_cachaca` y `PASCUAL_nescafe`.
- [ ] Confirmar encargado de `Jasa` y completar precios faltantes (`JASA_hamburguesamixtacatering` y resto vía filtro *Solo Sin Precio* en Admin).

## 5. Última Sesión (Contexto de Reanudación)
- **Hecho:**
  - Auditoría UX empírica sobre últimos `100` pedidos de Firestore y maqueta `preview_pedidos_ui_clara.html`.
  - Migración completa de `index.html`, `styles.css` y `main.js` a UI Daylight `v13.0.0`, limpieza de código muerto (`ui_updates.js`, calculadora/comparador, doble `iniciarApp`, bug `#v8-totalCount`), alineación `CLIENT_VERSION` en `admin.js`, deploy `--only hosting` y sincronización OMEN.
- **Punto exacto donde se dejó:** `v13.0.0` en producción (Hosting), tag de respaldo `pre-ui-daylight-v13`, y repos MSI/OMEN limpios y sincronizados en `main`.

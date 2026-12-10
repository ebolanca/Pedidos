# Estado del Proyecto: Pedidos
> Última actualización: 2026-12-10 22:17 | Versión: v12.2.4 | Rama: main

## 1. Resumen y Arquitectura (Estable)
- **Propósito:** App PWA de pedidos a proveedores y gestión de catálogo para Raíl, con panel Admin, asistente IA y sugerencias basadas en consumo real de Ágora TPV e histórico de facturas (6 meses).
- **Stack / Despliegue:** HTML/CSS/JS Vanilla + PWA (`public/sw.js`) + Firebase (`--project pedidos-rail-app-2025-87f2c`, Firestore con `firestore.rules`) + scripts Node (`firebase-admin`, `ssh2`) en **OMEN** (PM2 `scripts/agora_sync/ecosystem.omen.config.js`) y GitHub Actions (`sync_prices_monday.yml`).
- **Puntos clave:**
  - `public/js/main.js`, `public/js/admin.js`, `public/js/ui_updates.js`, `public/sw.js` (app cliente, admin y caché PWA).
  - `public/js/modules/agora_logic.js` + `public/js/modules/assistant.js` (cálculo de sugerencias Ágora TPV y asistente).
  - `scripts/agora_sync/sync_agora_omen.js` y `scripts/invoices/` (sincronización de consumo Ágora y precios de facturas).

## 2. Decisiones Técnicas Vigentes
- 2026-12-01: Integración de consumo real Ágora TPV + histórico de facturas 6m con tope de cordura en sugerencias y relleno de precios faltantes.
- 2026-12-04 (`v12.0.0`): Hardening de seguridad (`firestore.rules`, retirada de API key en cliente), protección XSS/borrado y SW sin interceptar peticiones externas.
- 2026-12-10 (`v12.2.2`–`v12.2.3`): Catálogo ampliado (`36` proveedores), `diasPedido`/`avisarA` en 22 proveedores, `revisadoPorUsuario` en `borradores/{prov}`, alta `JASA_carneburgermixta`, normalización `Botella 1 L` / `0.70 L` y nota automática 1 L en `Reyes magos`.
- 2026-12-10 (`v12.2.4`): Limpieza visual de `" litro"` en resúmenes `1 L` (`main.js`) y purgas controladas en Firestore (`13` duplicados en `Sabormex`/`Dibece` + `6` infusiones en `Dibece` con equivalente confirmado en `Teainfusion`, conservando `DIBECE_infusiontila` y `DIBECE_infusiontenegroconcanela` al no existir en `Teainfusion`).

## 3. Estado Actual (Prod / Local)
- **Funcionando:** `v12.2.4` desplegada en Firebase Hosting (`pedidos-rail-app-2025-87f2c`, SW `rail-app-cache-v12.2.4`, `system/config` en `12.2.4`) y sincronizada en `main...origin/main`. Catálogo Firestore en **36 proveedores / 609 productos**.
- **Errores conocidos / Deuda:** `Dibece` conserva `DIBECE_infusiontila` y `DIBECE_infusiontenegroconcanela` (sin equivalente en `Teainfusion`). `PASCUAL_nescafe` coexiste con `VECINO_cafenescafemonodosis` y `REYESMAGOS_cachaca` con `REYESMAGOS_cachaza`.

## 4. Próximos Pasos (Pendiente)
- [ ] Conectar `Horarios/public-app/whatsapp-bot/pedidos_reminder.js` a `diasPedido`, `avisarA` y `revisadoPorUsuario` en Firestore (y unificar/retirar la copia obsoleta en `Pedidos/scripts/pedidos_reminder.js`).
- [ ] Decidir si migrar a `Teainfusion` o retirar `DIBECE_infusiontila` y `DIBECE_infusiontenegroconcanela`, además de `REYESMAGOS_cachaca` y `PASCUAL_nescafe`.
- [ ] Confirmar encargado de `Jasa` y completar precios faltantes vía filtro *Solo Sin Precio* en Admin.

## 5. Última Sesión (Contexto de Reanudación)
- **Hecho:**
  - Backup `C:\Users\MSI Roberto\Downloads\backup_pedidos_firestore_20261210_infusiones.json` (`548.0 KB`) y purga controlada de `6` infusiones en `Dibece` con equivalente confirmado en `Teainfusion` (`0` referencias activas).
  - Conservadas `DIBECE_infusiontenegroconcanela` y `DIBECE_infusiontila` por no existir en `Teainfusion`; conteo verificado en **`36` proveedores / `609` productos**.
- **Punto exacto donde se dejó:** `v12.2.4` en producción (`36` proveedores / `609` productos) y `main` limpio y sincronizado con `origin/main`.

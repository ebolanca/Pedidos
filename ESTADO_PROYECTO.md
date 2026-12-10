# Estado del Proyecto: Pedidos
> Última actualización: 2026-12-10 22:36 | Versión: v12.2.4 | Rama: main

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
- 2026-12-10 (`v12.2.2`–`v12.2.4`): Catálogo actualizado (`36` proveedores / `609` productos tras purgas controladas en `Sabormex` y `Dibece`), `diasPedido`/`avisarA` en 22 proveedores, `revisadoPorUsuario` en `borradores/{prov}`, normalización `Botella 1 L` / `0.70 L` + nota 1 L y limpieza visual `" litro"` en `Reyes magos`.
- 2026-12-10 (hotfix `firestore.rules`): Restaurada lectura (`allow read: if isSignedIn() || isGestionRail()`) en `pedidos`, `agora_consumo` y `agora_consumo_diario` (manteniendo cerradas escrituras y `personal`/`borradores`/`agora_config`/`system`), y `REYESMAGOS_rivessinmanzana` igualado a `unidad: "Botellas"`.

## 3. Estado Actual (Prod / Local)
- **Funcionando:** `v12.2.4` y `firestore.rules` desplegadas en `pedidos-rail-app-2025-87f2c`; sincronizado en `main...origin/main` y OMEN (`/mnt/d/03_Trabajo/Pedidos`). Catálogo Firestore en **36 proveedores / 609 productos**.
- **Errores conocidos / Deuda:** `Dibece` conserva `DIBECE_infusiontila` y `DIBECE_infusiontenegroconcanela` (sin equivalente en `Teainfusion`). `PASCUAL_nescafe` coexiste con `VECINO_cafenescafemonodosis` y `REYESMAGOS_cachaca` con `REYESMAGOS_cachaza`.

## 4. Próximos Pasos (Pendiente)
- [ ] Conectar `Horarios/public-app/whatsapp-bot/pedidos_reminder.js` a `diasPedido`, `avisarA` y `revisadoPorUsuario` en Firestore (y unificar/retirar la copia obsoleta en `Pedidos/scripts/pedidos_reminder.js`).
- [ ] Decidir si migrar a `Teainfusion` o retirar `DIBECE_infusiontila` y `DIBECE_infusiontenegroconcanela`, además de `REYESMAGOS_cachaca` y `PASCUAL_nescafe`.
- [ ] Confirmar encargado de `Jasa` y completar precios faltantes vía filtro *Solo Sin Precio* en Admin.

## 5. Última Sesión (Contexto de Reanudación)
- **Hecho:**
  - Restaurado `allow read: if isSignedIn() || isGestionRail();` en `pedidos`, `agora_consumo` y `agora_consumo_diario` en `firestore.rules` y desplegado `--only firestore:rules`.
  - Actualizado `REYESMAGOS_rivessinmanzana.unidad` de `"Cajas"` a `"Botellas"` (verificado junto a `REYESMAGOS_rivessinmelocoton`).
- **Punto exacto donde se dejó:** Reglas y catálogo desplegados (`36` proveedores / `609` productos) y `main` + OMEN sincronizados.

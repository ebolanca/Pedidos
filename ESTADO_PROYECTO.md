# Estado del Proyecto: Pedidos
> Última actualización: 2026-12-10 18:35 | Versión: v12.2.0 | Rama: main

## 1. Resumen y Arquitectura (Estable)
- **Propósito:** App PWA de pedidos a proveedores y gestión de catálogo para Raíl, con panel Admin, asistente IA y sugerencias basadas en consumo real de Ágora TPV e histórico de facturas (6 meses).
- **Stack / Despliegue:** HTML/CSS/JS Vanilla + PWA (`public/sw.js`) + Firebase (`--project pedidos-rail-app-2025-87f2c`, Firestore con `firestore.rules`) + scripts Node (`firebase-admin`, `ssh2`) en **OMEN** (PM2 `scripts/agora_sync/ecosystem.omen.config.js`) y GitHub Actions (`sync_prices_monday.yml`).
- **Puntos clave:**
  - `public/js/main.js`, `public/js/admin.js`, `public/js/ui_updates.js`, `public/sw.js` (app cliente, admin y caché PWA).
  - `public/js/modules/agora_logic.js` + `public/js/modules/assistant.js` (cálculo de sugerencias Ágora TPV y asistente).
  - `scripts/agora_sync/sync_agora_omen.js` y `scripts/invoices/` (sincronización de consumo Ágora y precios de facturas).

## 2. Decisiones Técnicas Vigentes
- 2026-12-01: Integración de consumo real Ágora TPV + histórico de facturas 6m con tope de cordura en sugerencias y relleno de precios faltantes.
- 2026-12-04: Service Worker corregido para no interceptar peticiones externas de Firestore; versión cliente igualada a servidor para evitar bucles de recarga.
- 2026-12-04 (`v12.0.0`): Hardening de seguridad (`firestore.rules`, retirada de API key en cliente), protección XSS/borrado y poda UI.
- 2026-12-04 (`v12.2.0`): Rediseño visual *Clean Ops* en móvil y filtro *Solo Sin Precio* en Admin.
- 2026-12-10: Migración masiva de catálogo Firestore (`34` proveedores / `615` productos, backup en `Downloads/backup_pedidos_firestore_20261210.json`): altas de `Cafento`, `Ibero express`, `Mahou`, `Jasa` y `Teorey`; `Mojitos` → `Teorey` (9 `TEOREY_*`); 10 traslados (`JASA_*`/`SUPECO_*`); purga de 2 duplicados en `Pascual` y 61 altas nuevas.
- 2026-12-10: Activada `Amina` en `responsables` de `Cafento`, `Ibero express` y `Mahou` (`Jasa` sigue en `["Roberto"]`), y guardados metadatos `diasPedido` y `avisarA` en 20 proveedores (validados 100% contra `personal/{email}.nombre`) para futuro uso en `pedidos_reminder.js`.

## 3. Estado Actual (Prod / Local)
- **Funcionando:** `v12.2.0` sincronizada en `main...origin/main`. Catálogo Firestore en **34 proveedores / 615 productos**; 20 proveedores ya cuentan con `diasPedido` y `avisarA` verificados.
- **Errores conocidos / Deuda:** `PASCUAL_nescafe` (sin precio, `Amina`) coexiste con `VECINO_cafenescafemonodosis` (`17.14`, `Amina`). Repo en OMEN (`/mnt/d/03_Trabajo/Pedidos`) sigue en `8fd6612`.

## 4. Próximos Pasos (Pendiente)
- [ ] Confirmar encargado de `Jasa` y completar precios faltantes vía filtro *Solo Sin Precio* en Admin.
- [ ] Adaptar `scripts/pedidos_reminder.js` para leer `diasPedido` y `avisarA` dinámicamente desde Firestore (revisando posibles desfases puntuales entre `responsables` y `avisarA` en `Argal`, `Hiper Usera` y `Vecino`).
- [ ] Sincronizar mapeo de `GestionRail` con los nuevos IDs (`TEOREY_*`, `JASA_*`, `SUPECO_*`) y valorar `PASCUAL_nescafe` + solapes `Sabormex`/`Ibero express` y `Dibece`/`Cafento`.

## 5. Última Sesión (Contexto de Reanudación)
- **Hecho:**
  - Actualizados `responsables: ["Roberto", "Amina"]` en `Cafento`, `Ibero express` y `Mahou` (`Jasa` mantenido en `["Roberto"]`).
  - Guardados `diasPedido` y `avisarA` en 20 proveedores en Firestore (`merge: true`, 0 errores de tildes/mayúsculas frente a `personal`).
- **Punto exacto donde se dejó:** Firestore verificado (`34` proveedores / `615` productos, 20 proveedores con agenda de avisos) y `main` limpio y sincronizado con `origin/main`.

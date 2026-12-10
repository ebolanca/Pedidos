# Estado del Proyecto: Pedidos
> Última actualización: 2026-12-10 19:57 | Versión: v12.2.0 | Rama: main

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
- 2026-12-10 (Tanda 1 + Agenda): Migración masiva (`30/556` → `34/615`), activación de `Amina` en `Cafento`/`Ibero express`/`Mahou` y carga de `diasPedido`/`avisarA` en 20 proveedores.
- 2026-12-10 (Tanda 2): Alta de `Comabu` (`["Roberto","Jazmín","Amina"]`, `L`) y `La casa de la carne` (`["Roberto","Jazmín"]`, `L/V`), suma de `Jose` a `Mahou`, 4 traslados de cervezas a `Mahou` con migración limpia de `borradores/Reyes magos` → `borradores/Mahou` (`FieldValue.delete()`), normalización `REYESMAGOS_limoncelo` → `"Limoncello"`, y 12 altas nuevas (`36` proveedores / `627` productos; `Mercadona/MERCADONA_pinaenagua` intacto).

## 3. Estado Actual (Prod / Local)
- **Funcionando:** `v12.2.0` sincronizada en `main...origin/main`. Catálogo Firestore verificado en **36 proveedores / 627 productos**; 22 proveedores con `diasPedido`/`avisarA` y borradores sin huérfanos.
- **Errores conocidos / Deuda:** `PASCUAL_nescafe` (sin precio, `Amina`) coexiste con `VECINO_cafenescafemonodosis` (`17.14`, `Amina`). Repo en OMEN (`/mnt/d/03_Trabajo/Pedidos`) sigue en `8fd6612`.

## 4. Próximos Pasos (Pendiente)
- [ ] Confirmar encargado de `Jasa` y completar precios faltantes vía filtro *Solo Sin Precio* en Admin.
- [ ] Adaptar `scripts/pedidos_reminder.js` para leer `diasPedido` y `avisarA` dinámicamente desde Firestore (revisando desfases en `Argal`, `Hiper Usera` y `Vecino`).
- [ ] Resincronizar catálogo de `GestionRail` con los nuevos IDs (`TEOREY_*`, `JASA_*`, `SUPECO_*`, `MAHOU_*`, `COMABU_*`, `LACASADELA_*`, `DIBECE_aguabotella`).

## 5. Última Sesión (Contexto de Reanudación)
- **Hecho:**
  - Backup Tanda 2 en `C:\Users\MSI Roberto\Downloads\backup_pedidos_firestore_20261210_tanda2.json` (`546.4 KB`).
  - Ejecutada Tanda 2 en Firestore (`34/615` → `36/627`): `Comabu`, `La casa de la carne`, `Jose` añadido a `Mahou`, 4 traslados a `Mahou` + limpieza de claves huérfanas en `borradores/Reyes magos` y `borradores/Pascual`, normalización de `Limoncello` y 12 altas nuevas.
- **Punto exacto donde se dejó:** Firestore verificado (`36` proveedores / `627` productos, borradores limpios) y `main` limpio y sincronizado con `origin/main`.

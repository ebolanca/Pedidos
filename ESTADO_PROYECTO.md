# Estado del Proyecto: Pedidos
> Última actualización: 2026-12-10 17:00 | Versión: v12.2.0 | Rama: main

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
- 2026-12-10: Migración masiva de catálogo Firestore tras cruce con GestionRail (`34` proveedores / `615` productos, backup en `Downloads/backup_pedidos_firestore_20261210.json`): altas de `Cafento`, `Ibero express`, `Mahou`, `Jasa` y `Teorey`; migración `Mojitos` → `Teorey` (9 `TEOREY_*`, `Mojitos` eliminado); 10 traslados (`JASA_*`/`SUPECO_*` + borradores) + purga de 2 mermeladas duplicadas en `Pascual`; alta de 61 productos nuevos (con precios/IVA de facturas/CSV donde existían).

## 3. Estado Actual (Prod / Local)
- **Funcionando:** `v12.2.0` sincronizada en `main...origin/main`. Catálogo Firestore verificado en **34 proveedores / 615 productos** (`Mojitos` eliminado; 4 falsos positivos y `REYESMAGOS_alhambra1925`, `REYESMAGOS_coronita`, `COMIMPORT_minishoyushodasalsasoja` intactos).
- **Errores conocidos / Deuda:** Existe `PASCUAL_nescafe` (sin precio, `Amina`) junto a `VECINO_cafenescafemonodosis` (`17.14`, `Amina`). Repo en OMEN (`/mnt/d/03_Trabajo/Pedidos`) sigue en `8fd6612` (pendiente `git pull` cuando se toque OMEN).

## 4. Próximos Pasos (Pendiente)
- [ ] Asignar responsables definitivos a los 4 proveedores nuevos (`Cafento`, `Ibero express`, `Mahou`, `Jasa`) y completar precios faltantes vía filtro *Solo Sin Precio* en Admin.
- [ ] Sincronizar mapeo de `GestionRail` con los nuevos IDs (`TEOREY_*`, `JASA_*`, `SUPECO_*`) para `sugerencias/{proveedor}`.
- [ ] Decidir si mantener o eliminar `PASCUAL_nescafe` (sin precio, `Amina`) y revisar solapes de `Sabormex` vs `Ibero express` y `Dibece` vs `Cafento`.

## 5. Última Sesión (Contexto de Reanudación)
- **Hecho:**
  - Auditoría completa de solo lectura (repo, OMEN, Firebase) y cruce de 66 altas + 17 traslados de GestionRail contra Firestore.
  - Backup íntegro en `C:\Users\MSI Roberto\Downloads\backup_pedidos_firestore_20261210.json` (`512.4 KB`) y ejecución verificada de migración masiva en Firestore (`30/556` → `34/615`).
- **Punto exacto donde se dejó:** Firestore en **34 proveedores / 615 productos**, temporales eliminados y `main` limpio y sincronizado con `origin/main`.

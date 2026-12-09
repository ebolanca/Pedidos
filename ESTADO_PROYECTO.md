# Estado del Proyecto: Pedidos
> Última actualización: 2026-12-09 14:10 | Versión: v12.2.0 | Rama: main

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
- 2026-12-09: Cierre de catálogo Firestore (`30` proveedores / `556` productos): `Teainfusion` sin tilde (`TEAINFUSIO_*`, `Bebidas y Cafés`, Amina), `Mojitos` (`["Roberto","Cristina"]`, 9 siropes en `Bodega y Alcoholes`), alta de Cristina en `personal`, `VECINO_cafenescafemonodosis` (Amina) y limpieza de monodosis duplicados en `Makro`.

## 3. Estado Actual (Prod / Local)
- **Funcionando:** `v12.2.0` sincronizada en `main...origin/main`. Catálogo Firestore en **30 proveedores / 556 productos**. Cristina activa en Firebase Auth y `personal` (`rol: "worker"`); Amina y Cristina listas para ver sus catálogos en móvil.
- **Errores conocidos / Deuda:** Existe `PASCUAL_nescafe` (sin precio, `Amina`) junto al nuevo `VECINO_cafenescafemonodosis` (`17.14`, `Amina`); valorar si conservar o retirar el de `Pascual`.

## 4. Próximos Pasos (Pendiente)
- [ ] Decidir si mantener o eliminar `PASCUAL_nescafe` (sin precio, asignado a Amina) tras el alta de `VECINO_cafenescafemonodosis`.
- [ ] Revisar `C:\Users\MSI Roberto\Downloads\propuesta_catalogo_limpia.csv` (199 filas depuradas) antes de importar el resto de proveedores/precios de facturas Q4.
- [ ] Completar precios faltantes en catálogo (`Sirope mojito fresa`, `Sirope mojito melón` y resto vía filtro *Solo Sin Precio*).

## 5. Última Sesión (Contexto de Reanudación)
- **Hecho:**
  - Verificada cuenta de Cristina en Firebase Auth y creado su documento en `personal` (`nombre: "Cristina"`, `rol: "worker"`).
  - Migrada `proveedores/Teainfusión` → `proveedores/Teainfusion` (`TEAINFUSIO_*`, categoría `Bebidas y Cafés`, borrada la anterior), eliminados `MAKRO_ketchupmonodosis`/`MAKRO_mayonesamonodosis`, creado `VECINO_cafenescafemonodosis` (Amina) y retirado `Jose` de `proveedores/Mojitos.responsables`.
- **Punto exacto donde se dejó:** Firestore verificado (`30` proveedores, `556` productos) y `main` limpio y sincronizado con `origin/main`.

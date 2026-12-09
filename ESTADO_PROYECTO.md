# Estado del Proyecto: Pedidos
> Última actualización: 2026-12-09 13:55 | Versión: v12.2.0 | Rama: main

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
- 2026-12-09: Alta de `Teainfusión` (8 prods, Amina), ampliación de `Mojitos` a 9 siropes (Cristina) conservando IDs `MOJITOS_*` existentes, y reasignación de monodosis de miércoles a Amina (`30` proveedores / `557` productos).

## 3. Estado Actual (Prod / Local)
- **Funcionando:** `v12.2.0` sincronizada en `main...origin/main`. Catálogo Firestore actualizado a **30 proveedores / 557 productos**. Operativos Clean Ops móvil, filtro *Solo Sin Precio*, reglas Firestore con UID `panel@majecruz.es`, SW y sync Ágora en OMEN.
- **Aviso operativo:** `"Cristina"` aún no tiene documento/email en la colección `personal` de Firestore (dar de alta en Admin → Personal con `nombre: "Cristina"` para que vea `Mojitos` en su móvil).

## 4. Próximos Pasos (Pendiente)
- [ ] Dar de alta el correo de **Cristina** en la colección `personal` (`nombre: "Cristina"`, `rol: "worker"`) para que vea sus 9 siropes de `Mojitos` en el móvil.
- [ ] Revisar `C:\Users\MSI Roberto\Downloads\propuesta_catalogo_limpia.csv` (199 filas depuradas) antes de importar el resto de proveedores/precios de facturas Q4.
- [ ] Completar precios faltantes en catálogo (`Sirope mojito fresa`, `Sirope mojito melón` y resto vía filtro *Solo Sin Precio*).

## 5. Última Sesión (Contexto de Reanudación)
- **Hecho:**
  - Estudio de viabilidad sobre `Facturas.zip` (848 PDFs, 85,7% texto seleccionable en Q4) y generación de borrador depurado `propuesta_catalogo_limpia.json`/`.csv` en `Downloads` (199 filas).
  - Actualización en Firestore: creada `proveedores/Teainfusión` (8 prods → `Amina`), actualizados/completados los 9 siropes de `proveedores/Mojitos` (→ `Cristina`, excluyendo Tarta helada) y reasignados a `Amina` los monodosis de Ketchup/Mayonesa (`Pascual`, `Makro`), Sal (`Disbesa`) y Aceite (`Cerroliva`).
- **Punto exacto donde se dejó:** Catálogo verificado en Firestore (`30` proveedores, `557` productos) y `ESTADO_PROYECTO.md` listo para commit/push en `main`.

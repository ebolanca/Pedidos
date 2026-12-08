# Estado del Proyecto: Pedidos
> Última actualización: 2026-12-08 22:07 | Versión: v12.2.0 | Rama: main

## 1. Resumen y Arquitectura (Estable)
- **Propósito:** App PWA de pedidos a proveedores y gestión de catálogo para Raíl, con panel Admin, asistente IA y sugerencias basadas en consumo real de Ágora TPV e histórico de facturas (6 meses).
- **Stack / Despliegue:** HTML/CSS/JS Vanilla + PWA (`public/sw.js`) + Firebase (`--project alquiler-pisos-23550`, `hosting:pedidos-rail-app-2025-87f2c`, Firestore con `firestore.rules`) + scripts Node (`firebase-admin`, `ssh2`) en **OMEN** (PM2 `scripts/agora_sync/ecosystem.omen.config.js`) y GitHub Actions (`sync_prices_monday.yml`).
- **Puntos clave:**
  - `public/js/main.js`, `public/js/admin.js`, `public/js/ui_updates.js`, `public/sw.js` (app cliente, admin y caché PWA).
  - `public/js/modules/agora_logic.js` + `public/js/modules/assistant.js` (cálculo de sugerencias Ágora TPV y asistente).
  - `scripts/agora_sync/sync_agora_omen.js` y `scripts/invoices/` (sincronización de consumo Ágora y precios de facturas).

## 2. Decisiones Técnicas Vigentes
- 2026-12-01: Integración de consumo real Ágora TPV + histórico de facturas 6m con tope de cordura en sugerencias y relleno de precios faltantes.
- 2026-12-04: Service Worker corregido para no interceptar peticiones externas de Firestore; versión cliente igualada a servidor para evitar bucles de recarga.
- 2026-12-04 (`v12.0.0`): Hardening de seguridad (`firestore.rules`, retirada de API key en cliente), protección XSS/borrado y poda UI.
- 2026-12-04 (`v12.2.0`): Rediseño visual *Clean Ops* en móvil y filtro *Solo Sin Precio* en Admin.

## 3. Estado Actual (Prod / Local)
- **Funcionando:** `v12.2.0` sincronizada en `main...origin/main` (working tree limpio). Operativos rediseño móvil Clean Ops, filtro *Solo Sin Precio*, reglas Firestore, SW sin bloqueo y sincronización Ágora en OMEN.
- **Errores conocidos / Deuda:** Ninguno registrado actualmente.

## 4. Próximos Pasos (Pendiente)
- [x] Recibir `UID` real de `panel@majecruz.es`, sustituir `UID_DEL_PANEL` en `firestore.rules` y desplegar reglas + hosting (`--project pedidos-rail-app-2025-87f2c`). (En espera pasiva hasta que `GestionRail` emita la primera sugerencia).
- [ ] Completar precios faltantes en catálogo aprovechando el nuevo filtro *Solo Sin Precio* en Admin.
- [ ] Validar comportamiento del nuevo diseño Clean Ops en móvil durante pedidos reales.

## 5. Última Sesión (Contexto de Reanudación)
- **Hecho:**
  - Commits `3588462`–`8fd6612` (`v11.81`–`v12.2.0`): arreglo SW, hardening de seguridad `v12.0.0`, rediseño móvil Clean Ops y filtro *Solo Sin Precio*.
  - Inicialización de `ESTADO_PROYECTO.md` como memoria viva del repositorio.
- **Punto exacto donde se dejó:** Working tree limpio en `main` (`8fd6612`), pendiente solo de incluir `ESTADO_PROYECTO.md` en el próximo commit normal.

# Estado del Proyecto: Pedidos
> Última actualización: 2026-12-10 22:06 | Versión: v12.2.3 | Rama: main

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
- 2026-12-10 (Tandas 1 y 2 + `v12.2.2`): Catálogo ampliado (`36` proveedores / `627` productos), `diasPedido`/`avisarA` en 22 proveedores, `responsables` alineados en `Argal`/`Hiper Usera`/`Vecino`, y flag `revisadoPorUsuario` en `borradores/{prov}`.
- 2026-12-10 (`v12.2.3`): Alta de `Jasa/JASA_carneburgermixta` (`Caja 69 uds (6 kg)`), normalización de `unidad` en `Reyes magos` (`40` → `"Botella 1 L"`, `3` Ruavieja → `"Botella 0.70 L"` manteniendo IDs) y nota automática de formato 1 L al generar pedidos de `Reyes magos` en `main.js`.

## 3. Estado Actual (Prod / Local)
- **Funcionando:** `v12.2.3` desplegada en Firebase Hosting (`pedidos-rail-app-2025-87f2c`, SW `rail-app-cache-v12.2.3`, `system/config` en `12.2.3`) y sincronizada en `main...origin/main` y OMEN (`/mnt/d/03_Trabajo/Pedidos`). Catálogo Firestore en **36 proveedores / 628 productos**.
- **Errores conocidos / Deuda:** `PASCUAL_nescafe` (sin precio, `Amina`) coexiste con `VECINO_cafenescafemonodosis` (`17.14`, `Amina`). Duplicado menor `REYESMAGOS_cachaca` vs `REYESMAGOS_cachaza` pendiente de unificar.

## 4. Próximos Pasos (Pendiente)
- [ ] Conectar `Horarios/public-app/whatsapp-bot/pedidos_reminder.js` a `diasPedido`, `avisarA` y `revisadoPorUsuario` en Firestore (y retirar/unificar la copia obsoleta en `Pedidos/scripts/pedidos_reminder.js`).
- [ ] Confirmar encargado de `Jasa` y completar precios faltantes (`JASA_carneburgermixta` y resto vía filtro *Solo Sin Precio* en Admin).
- [ ] Unificar `REYESMAGOS_cachaca` / `REYESMAGOS_cachaza` y valorar `PASCUAL_nescafe`.

## 5. Última Sesión (Contexto de Reanudación)
- **Hecho:**
  - Creado `proveedores/Jasa/productos/JASA_carneburgermixta` (`Caja 69 uds (6 kg)`, IVA `10`, sin precio).
  - Normalizada `unidad` en `Reyes magos` (`40` → `"Botella 1 L"`, `3` Ruavieja → `"Botella 0.70 L"`), añadida nota automática 1 L en `v8_generarTextoResumen` (`public/js/main.js`), desplegado Hosting `v12.2.3` y sincronizado repo en OMEN.
- **Punto exacto donde se dejó:** `v12.2.3` en producción (`36` proveedores / `628` productos) y `main` + OMEN sincronizados.

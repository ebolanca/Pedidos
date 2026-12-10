# Estado del Proyecto: Pedidos
> Última actualización: 2026-12-10 20:37 | Versión: v12.2.2 | Rama: main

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
- 2026-12-10 (Tandas 1 y 2): Catálogo ampliado y verificado en **`36` proveedores / `627` productos** (`Comabu`, `La casa de la carne`, `Cafento`, `Ibero express`, `Mahou`, `Jasa`, `Teorey`; `Mojitos` eliminado; 22 proveedores con `diasPedido`/`avisarA`).
- 2026-12-10 (`v12.2.2`): Alineados `responsables` en `Argal` (+`Flor`), `Hiper Usera` (+`Jazmín`) y `Vecino` (+`Miguel`), e implementado flag `revisadoPorUsuario` en `borradores/{prov}` (`false` al autocargar `sugerencias/{prov}`, `true` en edición manual, borrado limpio al enviar pedido) desplegado en Firebase Hosting.
- 2026-12-10 (Ola 1 Seguridad): Blindado `firestore.rules` (`isSignedIn()` exige alta en `personal/{email}` o `isAdmin()`, `pedidos` limita `create` al propio email y `update`/`delete` a `isAdmin()`, UID GestionRail `j4uRPgNTfzVpgGLZsixn6KtvMPj2` aislado solo a `read` en `proveedores`/`productos` y `write` validado en `sugerencias`).

## 3. Estado Actual (Prod / Local)
- **Funcionando:** `v12.2.2` desplegada en Firebase Hosting (`pedidos-rail-app-2025-87f2c`, SW `rail-app-cache-v12.2.2`, `system/config` en `12.2.2`) y sincronizada en `main...origin/main`. Catálogo Firestore en **36 proveedores / 627 productos**.
- **Errores conocidos / Deuda:** `PASCUAL_nescafe` (sin precio, `Amina`) coexiste con `VECINO_cafenescafemonodosis` (`17.14`, `Amina`). Repo en OMEN (`/mnt/d/03_Trabajo/Pedidos`) sigue en `8fd6612`. Bot de WhatsApp (`Horarios`) sigue sin tocar, operando en modo actual.

## 4. Próximos Pasos (Pendiente)
- [ ] Conectar `Horarios/public-app/whatsapp-bot/pedidos_reminder.js` a `diasPedido`, `avisarA` y `revisadoPorUsuario` en Firestore (y retirar/unificar la copia obsoleta en `Pedidos/scripts/pedidos_reminder.js`).
- [ ] Confirmar encargado de `Jasa` y completar precios faltantes vía filtro *Solo Sin Precio* en Admin.
- [ ] Sincronizar repo `Pedidos` en OMEN (`git pull`) cuando se haga el despliegue del bot.

## 5. Última Sesión (Contexto de Reanudación)
- **Hecho:**
  - Auditoría de seguridad en solo lectura (`Pedidos`, `Horarios` y `OMEN`) y ejecución de Ola 1 (reglas Firebase).
  - Endurecido y desplegado `firestore.rules` (`--only firestore:rules --project pedidos-rail-app-2025-87f2c`) tras verificar consultas reales en `main.js`/`admin.js`.
- **Punto exacto donde se dejó:** `v12.2.2` + `firestore.rules` blindado en producción y `main` limpio y sincronizado con `origin/main`.

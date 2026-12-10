# Estado del Proyecto: Pedidos
> Última actualización: 2026-12-10 21:02 | Versión: v12.2.2 | Rama: main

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
- 2026-12-10 (Ola 2 Seguridad): Migrados secretos en OMEN a `/home/roberto/.secrets/` (`0600` ext4) eliminando copias en `/mnt/d/03_Trabajo/`; endurecido `sync_agora_omen.js` con pinning SHA-256 de host key SSH de `ELRAIL`, `keepaliveInterval: 10000`, timeout global `120s` y timeout HTTP `20s`.
- 2026-12-10 (Ola 3 Seguridad): Cerrado perímetro en OMEN: 7 contenedores internos Docker en `127.0.0.1`, UFW activo (`ENABLED=yes`) y `DOCKER-USER` persistido en `/etc/ufw/after.rules` bloqueando nodos externos de Tailscale (`100.90.234.0`, `100.70.7.3`); verificados 11/11 PM2, Caddy HTTPS (`musicamix` `200`, `assistant` OK) y SSH saliente a `ELRAIL`.

## 3. Estado Actual (Prod / Local)
- **Funcionando:** `v12.2.2` desplegada en Firebase Hosting (`pedidos-rail-app-2025-87f2c`, SW `rail-app-cache-v12.2.2`, `system/config` en `12.2.2`) y sincronizada en `main...origin/main` (local MSI y OMEN `/mnt/d/03_Trabajo/Pedidos`). Catálogo Firestore en **36 proveedores / 627 productos**. `pedidos-agora-sync` online leyendo de `/home/roberto/.secrets/`.
- **Errores conocidos / Deuda:** `PASCUAL_nescafe` (sin precio, `Amina`) coexiste con `VECINO_cafenescafemonodosis` (`17.14`, `Amina`). Bot de WhatsApp (`Horarios`) sigue operando en modo actual (leyendo ya de `/home/roberto/.secrets/`).

## 4. Próximos Pasos (Pendiente)
- [ ] Conectar `Horarios/public-app/whatsapp-bot/pedidos_reminder.js` a `diasPedido`, `avisarA` y `revisadoPorUsuario` en Firestore (y retirar/unificar la copia obsoleta en `Pedidos/scripts/pedidos_reminder.js`).
- [ ] Confirmar encargado de `Jasa` y completar precios faltantes vía filtro *Solo Sin Precio* en Admin.
- [ ] Sincronizar repo `Pedidos` en OMEN (`git pull`) cuando se haga el despliegue del bot.

## 5. Última Sesión (Contexto de Reanudación)
- **Hecho:**
  - Olas 1–2: Blindado `firestore.rules` (`pedidos-rail-app-2025-87f2c`), endurecido `sync_agora_omen.js` (pinning SSH SHA-256, timeouts, `/home/roberto/.secrets/` `0600`) y purgadas copias NTFS en OMEN.
  - Ola 3 cerrada y verificada en vivo: 7 contenedores Docker en `127.0.0.1`, UFW activo + `DOCKER-USER` en `/etc/ufw/after.rules` (`100.90.234.0`/`100.70.7.3` bloqueados), 11/11 PM2 online, Caddy HTTPS (`HTTP/2 200` en `musicamix` vía `172.18.0.1:8087`) y TCP 22 saliente a `ELRAIL` OK.
- **Punto exacto donde se dejó:** `v12.2.2` + Olas 1, 2 y 3 cerradas en producción (Hosting + OMEN) y `main` limpio y sincronizado.

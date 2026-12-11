# Estado del Proyecto: Pedidos
> Última actualización: 2026-12-11 08:32 | Versión: v13.1.1 | Rama: main

## 1. Resumen y Arquitectura (Estable)
- **Propósito:** App PWA de pedidos a proveedores y gestión de catálogo para Raíl, con panel Admin y sugerencias basadas en consumo real de Ágora TPV e histórico de facturas (6 meses).
- **Stack / Despliegue:** HTML/CSS/JS Vanilla + PWA (`public/sw.js`) + Firebase (`--project pedidos-rail-app-2025-87f2c`, Firestore con `firestore.rules`) + scripts Node (`firebase-admin`, `ssh2`) en **OMEN** (PM2 `scripts/agora_sync/ecosystem.omen.config.js`) y GitHub Actions (`sync_prices_monday.yml`).
- **Puntos clave:**
  - `public/index.html`, `public/css/styles.css`, `public/js/main.js`, `public/js/admin.js`, `public/sw.js` (app cliente Daylight UI, admin y caché PWA).
  - `public/js/modules/agora_logic.js` + `public/js/modules/holiday_alerts.js` (cálculo de sugerencias Ágora TPV en bultos reales y alertas de festivos).
  - `scripts/agora_sync/sync_agora_omen.js` y `scripts/invoices/` (sincronización de consumo Ágora y precios de facturas).

## 2. Decisiones Técnicas Vigentes
- 2026-12-01: Integración de consumo real Ágora TPV + histórico de facturas 6m con tope de cordura en sugerencias y relleno de precios faltantes.
- 2026-12-04 (`v12.0.0`): Hardening de seguridad (`firestore.rules`, retirada de API key en cliente), protección XSS/borrado y SW sin interceptar peticiones externas.
- 2026-12-10 (`v12.2.2`–`v12.2.4`): Catálogo ampliado y saneado (`36` proveedores / `610` productos), `diasPedido`/`avisarA` en 22 proveedores, `revisadoPorUsuario` en `borradores/{prov}`, normalización `Botella 1 L`/`0.70 L` en `Reyes magos`, lectura restaurada para `isGestionRail()`, y `sugerencias/*` 100% válidas.
- 2026-12-11 (`v13.0.0`–`v13.1.1`): Rediseño UI principal **Daylight / Light-First** (tarjetas 4 datos + stepper `44×44 px` + panel expandible, dock único con guardado previo y `window.location.href` en WhatsApp/Email), purga de código muerto y asistente IA (`asistente_pedidos_logs` cerrado en `firestore.rules`), vaciado automático de `borradores/{prov}` tras envío, retirada de `Cargar`, limpieza de 7 borradores residuales y motor `agora_logic.js` en bultos reales (jerarquía 5 niveles con soporte multi-bulto `Caja 12`+`1 L`, `Math.round` al bulto más cercano, `sinFactorEnvase` y unidad real `sacos`/`cajas` en UI). Tag de respaldo: `pre-ui-daylight-v13`.

## 3. Estado Actual (Prod / Local)
- **Funcionando:** `v13.1.1` y `firestore.rules` desplegadas en `pedidos-rail-app-2025-87f2c` (`system/config`, Hosting y `admin.js` verificados en `13.1.1`); `main...origin/main` y OMEN sincronizados. Catálogo Firestore intacto en **36 proveedores / 610 productos**; `sugerencias/*` (`04:40:45`) `31/31` válidas (`0` huérfanas); `borradores/*` saneados.
- **Errores conocidos / Deuda:** `Dibece` conserva `DIBECE_infusiontila` y `DIBECE_infusiontenegroconcanela` (sin equivalente en `Teainfusion`). `PASCUAL_nescafe` coexiste con `VECINO_cafenescafemonodosis` y `REYESMAGOS_cachaca` con `REYESMAGOS_cachaza`.

## 4. Próximos Pasos (Pendiente)
- [ ] Conectar `Horarios/public-app/whatsapp-bot/pedidos_reminder.js` a `diasPedido`, `avisarA` y `revisadoPorUsuario` en Firestore (y unificar/retirar la copia obsoleta en `Pedidos/scripts/pedidos_reminder.js`).
- [ ] Decidir si migrar a `Teainfusion` o retirar `DIBECE_infusiontila` y `DIBECE_infusiontenegroconcanela`, además de `REYESMAGOS_cachaca` y `PASCUAL_nescafe`.
- [ ] Confirmar encargado de `Jasa` y completar precios faltantes (`JASA_hamburguesamixtacatering` y resto vía filtro *Solo Sin Precio* en Admin).

## 5. Última Sesión (Contexto de Reanudación)
- **Hecho:**
  - Refinado `resolverFactorEnvase()` (soporte `packCount * magnitud` en multi-bultos como `Caja 12` + `1 L` → `12000 ml`) y `calcularInsightsProveedor()` (`Math.max(1, Math.round(baseDirecta))` cuando `baseDirecta > 0.25`).
  - Simulación en vivo sobre `Mercamadrid` verificada (`Patatas 25 kg` → `7d: 4,5 sacos`, `Cebollas 10 kilos` → `7d: 1 saco`, `Aguacates` bloqueado con `sinFactorEnvase: true`), desplegada `v13.1.1` en Hosting (HTTP `200` verificado), subida a `main` y sincronizado OMEN.
- **Punto exacto donde se dejó:** `v13.1.1` en producción (Hosting) y repos MSI/OMEN limpios y sincronizados en `main`.

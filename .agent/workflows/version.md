---
description: Consultar la versión actual de la aplicación
---

# Versión App

Fuentes de verdad de versión en `Pedidos`:

1. `public/version.json` (campo `version`, consultado por el bootstrap anti-caché HTTP).
2. `public/js/modules/constants.js` (`CURRENT_CLIENT_VERSION`).
3. `public/sw.js` (`CACHE_NAME`).
4. Firestore `system/config.version` (único escritor: `scripts/sync_version.js`).

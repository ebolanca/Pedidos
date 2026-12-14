---
description: Sube la versión, despliega Hosting acotado a Firebase, sube a GitHub y sincroniza OMEN
---

# Step 1: Incrementar y Sincronizar Versión

```powershell
node scripts/sync_version.js
# O fijar versión concreta:
node scripts/sync_version.js 13.4.5
```

Sincroniza `public/js/modules/constants.js`, `public/sw.js`, `public/version.json`, HTMLs, módulos JS y Firestore `system/config`, y verifica que no queden restos de la versión anterior en `public/`.

# Step 2: Validar sintaxis JS

```powershell
node --check public/sw.js
node --check public/js/main.js
node --check public/js/admin.js
node --check public/js/login.js
node --check public/js/modules/firebase-init.js
node --check public/js/modules/agora_logic.js
node --check public/js/modules/holiday_alerts.js
```

# Step 3: Deploy acotado a Firebase Hosting (obligatorio `--only` y `--project`)

```powershell
firebase deploy --only hosting --project pedidos-rail-app-2025-87f2c
```

# Step 4: GitHub Push y Sincronización OMEN

```powershell
git add .
git commit -m "vX.Y.Z: <Resumen breve en español>"
git push origin main
ssh omen "git -C /mnt/d/03_Trabajo/Pedidos pull --ff-only"
```

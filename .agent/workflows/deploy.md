---
description: Sube la versión, despliega a Firebase y sube a GitHub
---

This workflow automates the deployment process by incrementing the application version, syncing it with Firestore, deploying to Firebase, and pushing changes to GitHub with a descriptive summary in Spanish.

# Step 1 & 2: Increment and Synchronize Version

1. **Run Sync Script**:
   ```powershell
   node scripts/sync_version.js
   ```
   (Automatically increments version across constants.js, sw.js, index.html, admin.html, main.js and Firestore system/config).
   Or specify a custom version:
   ```powershell
   node scripts/sync_version.js 11.78
   ```

# Step 3: Deploy to Firebase

1.  **Execute Deploy**:
    ```powershell
    firebase deploy
    ```

# Step 4: GitHub Push

1.  **Stage changes**:
    ```powershell
    git add .
    ```
2.  **Generate Spanish Summary**: Analyze the changes made (e.g., "Fix: Eliminados elementos fantasma y mejorada visibilidad de cabeceras").
3.  **Commit and Push**:
    - Use the format: `VERSION Resumen en Español` (e.g., `11.20 Fix: Eliminados elementos fantasma...`)
    - **Command**: `git commit -m "VERSION Resumen"`
    - **Push**: `git push origin main`

# Step 5: Final Report

1.  Confirm to the user that version `vXX.XX` is now live and pushed to GitHub.

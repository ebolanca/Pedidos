const admin = require('firebase-admin');
const path = require('path');
const fs = require('fs');

const root = path.resolve(__dirname, '..');
const constantsPath = path.join(root, 'public', 'js', 'modules', 'constants.js');
const swPath = path.join(root, 'public', 'sw.js');
const indexPath = path.join(root, 'public', 'index.html');
const adminPath = path.join(root, 'public', 'admin.html');
const mainJsPath = path.join(root, 'public', 'js', 'main.js');
const saPath = path.join(root, 'pedidos-service-account.json');

const PROJECT_ID = 'pedidos-rail-app-2025-87f2c';

function calculateNextVersion(current) {
    if (!current) return '1.0.0';
    const clean = current.replace(/^v/, '').trim();
    const parts = clean.split('.').map(Number);
    if (parts.length === 2) {
        let [major, minor] = parts;
        if (isNaN(major) || isNaN(minor)) return '1.0';
        minor += 1;
        return `${major}.${minor}`;
    } else if (parts.length === 3) {
        let [major, minor, patch] = parts;
        if (isNaN(major) || isNaN(minor) || isNaN(patch)) return '1.0.0';
        patch += 1;
        return `${major}.${minor}.${patch}`;
    }
    return '1.0';
}

async function syncVersion() {
    if (!fs.existsSync(constantsPath)) {
        console.error("❌ ERROR: No se encontró constants.js");
        process.exit(1);
    }

    const constantsContent = fs.readFileSync(constantsPath, 'utf8');
    const match = constantsContent.match(/export const CURRENT_CLIENT_VERSION = "([^"]+)";/);
    if (!match) {
        console.error("❌ ERROR: No se detectó CURRENT_CLIENT_VERSION en constants.js");
        process.exit(1);
    }

    const currentVersion = match[1];
    const targetArg = process.argv[2];
    let newVersion = targetArg ? targetArg.replace(/^v/, '').trim() : calculateNextVersion(currentVersion);

    console.log(`🚀 Sincronizando versión de Pedidos: v${currentVersion} ➔ v${newVersion}`);

    // 1. Actualizar constants.js
    let updatedConstants = constantsContent.replace(
        /export const CURRENT_CLIENT_VERSION = "([^"]+)";/,
        `export const CURRENT_CLIENT_VERSION = "${newVersion}";`
    );
    fs.writeFileSync(constantsPath, updatedConstants, 'utf8');
    console.log(` ✅ public/js/modules/constants.js`);

    // 2. Actualizar sw.js
    if (fs.existsSync(swPath)) {
        let swContent = fs.readFileSync(swPath, 'utf8');
        swContent = swContent.replace(
            /const CACHE_NAME = 'rail-app-cache-v[^']+';/,
            `const CACHE_NAME = 'rail-app-cache-v${newVersion}';`
        );
        fs.writeFileSync(swPath, swContent, 'utf8');
        console.log(` ✅ public/sw.js`);
    }

    // 3. Actualizar index.html (query params ?v=X.XX)
    if (fs.existsSync(indexPath)) {
        let indexContent = fs.readFileSync(indexPath, 'utf8');
        indexContent = indexContent.replace(/\?v=[0-9.]+/g, `?v=${newVersion}`);
        fs.writeFileSync(indexPath, indexContent, 'utf8');
        console.log(` ✅ public/index.html`);
    }

    // 4. Actualizar admin.html (query params ?v=X.XX)
    if (fs.existsSync(adminPath)) {
        let adminContent = fs.readFileSync(adminPath, 'utf8');
        adminContent = adminContent.replace(/\?v=[0-9.]+/g, `?v=${newVersion}`);
        fs.writeFileSync(adminPath, adminContent, 'utf8');
        console.log(` ✅ public/admin.html`);
    }

    // 5. Actualizar imports con query param en main.js
    if (fs.existsSync(mainJsPath)) {
        let mainContent = fs.readFileSync(mainJsPath, 'utf8');
        mainContent = mainContent.replace(/\?v=[0-9.]+/g, `?v=${newVersion}`);
        fs.writeFileSync(mainJsPath, mainContent, 'utf8');
        console.log(` ✅ public/js/main.js`);
    }

    // 6. Actualizar Firestore doc system/config
    if (fs.existsSync(saPath)) {
        try {
            if (!admin.apps.length) {
                admin.initializeApp({
                    credential: admin.credential.cert(saPath),
                    projectId: PROJECT_ID
                });
            }
            const db = admin.firestore();
            await db.collection("system").doc("config").set({
                version: newVersion,
                updatedAt: admin.firestore.FieldValue.serverTimestamp()
            }, { merge: true });
            console.log(` ✅ Firestore (system/config) actualizado a v${newVersion}`);
        } catch (err) {
            console.warn(` ⚠️ Error al actualizar Firestore con Service Account:`, err.message);
        }
    } else {
        console.warn(` ⚠️ No se encontró pedidos-service-account.json para actualizar Firestore.`);
    }

    console.log(`🎉 Versión sincronizada exitosamente: v${newVersion}\n`);
}

syncVersion().catch(err => {
    console.error("❌ Error en syncVersion:", err);
    process.exit(1);
});


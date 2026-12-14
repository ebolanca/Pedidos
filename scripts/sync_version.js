const admin = require('firebase-admin');
const path = require('path');
const fs = require('fs');

const root = path.resolve(__dirname, '..');
const constantsPath = path.join(root, 'public', 'js', 'modules', 'constants.js');
const swPath = path.join(root, 'public', 'sw.js');
const indexPath = path.join(root, 'public', 'index.html');
const adminPath = path.join(root, 'public', 'admin.html');
const loginPath = path.join(root, 'public', 'login.html');
const versionJsonPath = path.join(root, 'public', 'version.json');
const mainJsPath = path.join(root, 'public', 'js', 'main.js');
const modulesDir = path.join(root, 'public', 'js', 'modules');
const loginJsPath = path.join(root, 'public', 'js', 'login.js');
const adminJsPath = path.join(root, 'public', 'js', 'admin.js');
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

    // 2b. Actualizar public/version.json
    fs.writeFileSync(versionJsonPath, JSON.stringify({ version: newVersion }, null, 2) + '\n', 'utf8');
    console.log(` ✅ public/version.json`);

    // 3. Actualizar HTMLs (query params ?v=X.XX y window.__APP_VERSION__)
    for (const [label, htmlPath] of [
        ['public/index.html', indexPath],
        ['public/admin.html', adminPath],
        ['public/login.html', loginPath]
    ]) {
        if (fs.existsSync(htmlPath)) {
            let htmlContent = fs.readFileSync(htmlPath, 'utf8');
            htmlContent = htmlContent.replace(/\?v=[0-9.]+/g, `?v=${newVersion}`);
            htmlContent = htmlContent.replace(/window\.__APP_VERSION__\s*=\s*"[^"]+";/g, `window.__APP_VERSION__ = "${newVersion}";`);
            fs.writeFileSync(htmlPath, htmlContent, 'utf8');
            console.log(` ✅ ${label}`);
        }
    }

    // 4. Actualizar imports con query param en módulos JS (incluidos public/js/modules/*.js)
    const jsTargets = [
        ['public/js/main.js', mainJsPath],
        ['public/js/login.js', loginJsPath],
        ['public/js/admin.js', adminJsPath]
    ];
    if (fs.existsSync(modulesDir)) {
        for (const file of fs.readdirSync(modulesDir)) {
            if (file.endsWith('.js')) {
                jsTargets.push([`public/js/modules/${file}`, path.join(modulesDir, file)]);
            }
        }
    }
    for (const [label, jsPath] of jsTargets) {
        if (fs.existsSync(jsPath)) {
            let jsContent = fs.readFileSync(jsPath, 'utf8');
            const updatedJs = jsContent.replace(/\?v=[0-9.]+/g, `?v=${newVersion}`);
            if (updatedJs !== jsContent) {
                fs.writeFileSync(jsPath, updatedJs, 'utf8');
                console.log(` ✅ ${label}`);
            }
        }
    }

    // 5. Verificación estricta: cero apariciones restantes de la versión anterior en public/
    if (currentVersion !== newVersion) {
        const publicDir = path.join(root, 'public');
        const escapedOld = currentVersion.replace(/\./g, '\\.');
        const oldVerRegex = new RegExp(`(?<![0-9.])${escapedOld}(?![0-9.])`);
        const leftovers = [];

        function scanDir(dir) {
            for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
                const full = path.join(dir, entry.name);
                if (entry.isDirectory()) {
                    scanDir(full);
                } else if (/\.(html|js|json)$/i.test(entry.name)) {
                    const lines = fs.readFileSync(full, 'utf8').split(/\r?\n/);
                    lines.forEach((line, idx) => {
                        if (oldVerRegex.test(line)) {
                            leftovers.push(`${path.relative(root, full)}:${idx + 1}: ${line.trim()}`);
                        }
                    });
                }
            }
        }
        scanDir(publicDir);

        if (leftovers.length > 0) {
            console.error(`❌ ERROR: Quedan apariciones de la versión anterior (${currentVersion}) en public/:`);
            leftovers.forEach(l => console.error(`   - ${l}`));
            process.exit(1);
        }
        console.log(` ✅ Verificación public/: 0 apariciones restantes de ${currentVersion}`);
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


import { firebaseConfig } from '../config.js?v=13.4.4';
import { CURRENT_CLIENT_VERSION } from './constants.js?v=13.4.4';

// Inicializar Firebase
if (!firebase.apps.length) {
    firebase.initializeApp(firebaseConfig);
}

const db = firebase.firestore();
const auth = firebase.auth();

// Habilitar persistencia offline de forma segura sin bloquear la app.
// En iOS/Safari evitamos synchronizeTabs para prevenir bloqueos de IndexedDB al reanudar la PWA.
const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
try {
    if (!isIOS) {
        db.enablePersistence({ synchronizeTabs: true }).catch(err => {
            console.warn("Persistencia offline no disponible:", err ? (err.message || err.code) : err);
        });
    }
} catch (e) {
    console.warn("No se pudo habilitar persistencia:", e ? e.message : e);
}

export { db, auth };

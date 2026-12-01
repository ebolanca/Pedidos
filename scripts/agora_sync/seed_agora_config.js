/*
 * scripts/agora_sync/seed_agora_config.js
 * Inicializa / actualiza el documento de configuracion y mapeo
 * Agora -> Recetas Google Sheets -> Ingredientes en Firestore (agora_config/mapeo).
 *
 * Uso: node scripts/agora_sync/seed_agora_config.js
 */
const admin = require('firebase-admin');
const path = require('path');

const saPath = path.resolve(__dirname, '../../pedidos-service-account.json');
const serviceAccount = require(saPath);

if (!admin.apps.length) {
    admin.initializeApp({
        credential: admin.credential.cert(serviceAccount)
    });
}

const db = admin.firestore();

const CONFIG_DATA = {
    version: 1,
    sheetId: "1B77f3gIVm-jx87fwy4nxM_8ZJp37V0eir6lyu_4ERME",
    priceListGid: "1786108103",
    bomTabs: [
        { name: "Recetas comida", gid: "2025531655" },
        { name: "Bebidas", gid: "1335848795" },
        { name: "Camperos/Montados", gid: "690026662" },
        { name: "Desayunos", gid: "0" },
        { name: "Ensaladas", gid: "1913460256" },
        { name: "Hamburguesas", gid: "1806191829" },
        { name: "Hot-dogs y menús", gid: "481406248" },
        { name: "Japonesa", gid: "433211450" },
        { name: "Mexicana", gid: "1604091644" },
        { name: "Platos combinados", gid: "917209901" },
        { name: "Postres", gid: "355760692" },
        { name: "Raciones", gid: "804082617" },
        { name: "Sándwiches/Milanesas", gid: "938357645" },
        { name: "Salsas", gid: "675407300" },
        { name: "Tapas", gid: "2102024415" },
        { name: "Tostas", gid: "54360772" }
    ],
    // Clave normalizada: "producto" o "producto|formato" -> nombre exacto en pestanas de receta
    agoraToReceta: {
        "cafe con leche": "Bebida Café con leche",
        "cafe solo": "Bebida Café sólo",
        "cafe cortado": "Bebida Café con leche",
        "cafe manchado": "Bebida Café con leche",
        "cafes especiales": "Bebida Café con leche",
        "cafe llevar|pequeno": "Bebida Café con leche llevar 10 cl",
        "cafe llevar|mediano": "Bebida Café con leche llevar 20 cl",
        "cafe llevar|grande": "Bebida Café con leche llevar 30 cl",
        "cerveza jarra": "Bebida Cerveza barril Amstel jarra",
        "cerveza tubo": "Bebida Cerveza barril Amstel copa",
        "cerveza jarra radler": "Bebida Cerveza barril Radler jarra",
        "cerveza tubo radler": "Bebida Cerveza barril Radler copa",
        "cerveza tubo sin alcohol": "Bebida Cerveza barril Buckler copa",
        "cerveza jarra sin alcohol": "Bebida Cerveza barril Buckler jarra",
        "zumo naranja": "Bebida Zumo de naranja 31 cl",
        "zumo pina": "Bebida Zumo 20 cl",
        "zumo melocoton": "Bebida Zumo 20 cl",
        "tinto jarra": "Bebida Tinto de verano jarra",
        "cola cao": "Bebida Cola Cao",
        "croissant": "Desayuno croissant",
        "sandwich mixto": "Desayuno sándwich mixto",
        "pincho tortilla": "Tapa pincho de tortilla",
        "alitas": "Tapa alitas",
        "alitas qr": "Tapa alitas",
        "cheese bacon": "Tapa cheese bacon",
        "cheese bacon qr": "Tapa cheese bacon",
        "burger ternera": "Tapa burger ternera",
        "burger ternera qr": "Tapa burger ternera",
        "burger pollo": "Tapa burger pollo",
        "burger pollo qr": "Tapa burger pollo",
        "salchipapas": "Tapa salchipapas",
        "salchipapas qr": "Tapa salchipapas",
        "fingers pollo": "Tapa fingers",
        "fingers pollo qr": "Tapa fingers",
        "huevos rotos": "Tapa huevos rotos con jamón",
        "huevos rotos qr": "Tapa huevos rotos con jamón",
        "infusiones": "Bebida Infusiones resto",
        "coronita": "Bebida cerveza Corona",
        "sprite": "Bebida Sprite botella",
        "san miguel 0 0": "Bebida cerveza San Miguel 0,0 tostada",
        "mango": "Bebida Batidos clásicos",
        "mora": "Bebida Batidos clásicos",
        "patatas rail": "Ración patatas Raíl",
        "mahou clasica": "Bebida cerveza Mahou clásica",
        "heineken": "Bebida cerveza Heineken",
        "coca cola": "Bebida Coca-cola botella",
        "coca cola zero": "Bebida Coca-cola botella",
        "aquarius limon": "Bebida Aquarius botella",
        "aquarius naranja": "Bebida Aquarius botella",
        "fanta naranja": "Bebida Fanta botella",
        "fanta limon": "Bebida Fanta botella",
        "fuze tea": "Bebida Fuze tea pet 500",
        "tortitas|clasicas": "Postre tortitas clásicas",
        "tortitas|arandanos": "Postre tortitas arándanos",
        "tortitas|dulce leche": "Postre tortitas dulce leche",
        "tortitas|fresas": "Postre tortitas fresas",
        "oreo|oreo": "Bebida Batido Oreo",
        "alma": "Bebida Vino blanco Alma copa",
        "rueda": "Bebida Vino blanco Rueda copa"
    },
    // Reglas sobre TicketLineAddin (anadidos / modificadores de Agora)
    addinReglas: [
        { addin: "sin lactosa", baseContains: "", tipo: "replace", addIng: "Leche sin lactosa", addQty: 75, removeIng: "Leche entera", removeQty: 75 },
        { addin: "leche avena", baseContains: "", tipo: "replace", addIng: "Leche avena", addQty: 75, removeIng: "Leche entera", removeQty: 75 },
        { addin: "leche soja", baseContains: "", tipo: "replace", addIng: "Leche soja", addQty: 75, removeIng: "Leche entera", removeQty: 75 },
        { addin: "zumo naranja", baseContains: "", tipo: "add", addIng: "Naranjas", addQty: 250 },
        { addin: "con tomate", baseContains: "barrita", tipo: "add", addIng: "Tomate triturar", addQty: 65 },
        { addin: "con aceite", baseContains: "barrita", tipo: "add", addIng: "Aceite de oliva monodosis", addQty: 1 },
        { addin: "con mermelada", baseContains: "barrita", tipo: "add", addIng: "Mermelada melocotón", addQty: 1 },
        { addin: "media barrita", baseContains: "barrita", tipo: "add", addIng: "Pan pistolín 120 gr", addQty: -0.5 },
        { addin: "arepa frijoles", baseContains: "", tipo: "recipe", recipeName: "Arepa frijoles" },
        { addin: "arepa aguacate", baseContains: "", tipo: "add", addIng: "Aguacate", addQty: 30 }
    ],
    // Nota sobre barrita de pan: la base lleva pan, el tomate solo si lleva addin "con tomate"
    directOverrideIngredients: {
        "barrita de pan": [{ ing: "Pan pistolín 120 gr", qty: 1 }]
    },
    updatedAt: admin.firestore.FieldValue.serverTimestamp()
};

async function main() {
    await db.collection("agora_config").doc("mapeo").set(CONFIG_DATA, { merge: true });
    console.log("✅ Documento agora_config/mapeo guardado correctamente en Firestore.");
}

main().catch(err => {
    console.error("❌ Error guardando agora_config/mapeo:", err);
    process.exit(1);
});

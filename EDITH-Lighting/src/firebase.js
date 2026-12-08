
import { initializeApp } from "firebase/app";
import {
    getAuth,
    signInAnonymously
} from "firebase/auth";
import {
    getDatabase,
    ref,
    onValue,
    update
} from "firebase/database";

// E.D.I.T.H. Firebase configuration
const firebaseConfig = {
    apiKey: "AIzaSyAyREYJJ97yJcBwrTTAe-OKxPNJXCIEces",
    authDomain: "esp32-chatgpt-voice-terminal.firebaseapp.com",
    databaseURL: "https://esp32-chatgpt-voice-terminal-default-rtdb.asia-southeast1.firebasedatabase.app",
    projectId: "esp32-chatgpt-voice-terminal",
    storageBucket: "esp32-chatgpt-voice-terminal.firebasestorage.app",
    messagingSenderId: "769414360932",
    appId: "1:769414360932:web:94ef1cd91d3157d4d25471",
    measurementId: "G-PQ3V0NEKML"
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);

// Initialize services
const auth = getAuth(app);
const database = getDatabase(app);

// E.D.I.T.H. lighting database references
const commandsRef = ref(database, "edith/lighting/commands");
const statusRef = ref(database, "edith/lighting/status");

// Anonymous authentication
async function connectFirebase() {
    try {
        if (!auth.currentUser) {
            await signInAnonymously(auth);
        }

        console.log("E.D.I.T.H. Firebase connected!");
        return true;

    } catch (error) {
        console.error("Firebase connection error:", error);
        return false;
    }
}

// Send lighting commands
async function sendCommand(command) {
    try {
        if (!auth.currentUser) {
            throw new Error("Firebase is not authenticated.");
        }

        await update(commandsRef, command);
        console.log("Command sent:", command);

    } catch (error) {
        console.error("Command error:", error);
    }
}

// Listen for ESP32 status
function listenToStatus(callback) {
    return onValue(statusRef, (snapshot) => {
        callback(snapshot.val());
    });
}

// Listen for lighting commands
function listenToCommands(callback) {
    return onValue(commandsRef, (snapshot) => {
        callback(snapshot.val());
    });
}

export {
    app,
    auth,
    database,
    commandsRef,
    statusRef,
    connectFirebase,
    sendCommand,
    listenToStatus,
    listenToCommands
};

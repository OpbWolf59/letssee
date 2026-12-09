
import { initializeApp } from
"https://www.gstatic.com/firebasejs/11.6.0/firebase-app.js";

import {
    getDatabase,
    ref,
    update,
    onValue
} from
"https://www.gstatic.com/firebasejs/11.6.0/firebase-database.js";

// FIREBASE CONFIGURATION
const firebaseConfig = {
  apiKey: "AIzaSyAyREYJJ97yJcBwrTTAe-OKxPNJXCIEces",
  authDomain: "esp32-chatgpt-voice-terminal.firebaseapp.com",
  databaseURL: "https://esp32-chatgpt-voice-terminal-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "esp32-chatgpt-voice-terminal",
  storageBucket: "esp32-chatgpt-voice-terminal.firebasestorage.app",
  messagingSenderId: "769414360932",
  appId: "1:769414360932:web:251393dc83c9fa94d25471",
  measurementId: "G-56XKSVYX1V"
};

// INITIALIZE FIREBASE
const app = initializeApp(firebaseConfig);
const db = getDatabase(app);

// DATABASE PATHS
const commandRef = ref(db, "edith/lighting/commands");
const statusRef = ref(db, "edith/lighting/status");

// APPLICATION STATE
let power = true;
let mode = "normal";
let busy = false;

// ELEMENTS
const powerButton = document.getElementById("powerButton");
const powerText = document.getElementById("powerText");
const modeText = document.getElementById("modeText");

const toast = document.getElementById("toast");

// TOAST MESSAGE
function showToast(message) {
    toast.textContent = message;
    toast.classList.add("show");

    setTimeout(() => {
        toast.classList.remove("show");
    }, 1800);
}

// UPDATE DASHBOARD
function renderUI() {

    powerText.textContent =
        power ? "SYSTEM ON" : "SYSTEM OFF";

    powerButton.classList.toggle("on", power);

    powerButton.textContent = power ? "⏻" : "○";

    modeText.textContent =
        mode.toUpperCase() + " MODE";

    document.querySelectorAll(".mode-card")
        .forEach(button => {

            button.classList.toggle(
                "active",
                button.dataset.mode === mode
            );

        });
}

// SEND COMMAND TO FIREBASE
async function sendCommand() {

    if (busy) return;

    busy = true;

    powerButton.disabled = true;

    try {

        await update(commandRef, {
            power: power,
            mode: mode,
            updatedAt: Date.now()
        });

        showToast("COMMAND TRANSMITTED");

    } catch (error) {

        console.error("Firebase Error:", error);

        showToast("COMMAND FAILED");

    } finally {

        busy = false;
        powerButton.disabled = false;

    }
}

// POWER BUTTON
powerButton.addEventListener("click", async () => {

    power = !power;

    renderUI();

    await sendCommand();

});

// MODE BUTTONS
document.querySelectorAll(".mode-card")
    .forEach(button => {

        button.addEventListener("click", async () => {

            if (busy) return;

            mode = button.dataset.mode;

            renderUI();

            await sendCommand();

        });

    });


// BRIGHTNESS CONTROL
const brightnessSlider = document.getElementById("brightnessSlider");
const brightnessValue = document.getElementById("brightnessValue");

let brightness = 80;
let brightnessTimer = null;

function renderBrightness() {
    brightnessValue.textContent = Math.round((brightness / 255) * 100);

    const progress = (brightness / 255) * 100;
    brightnessSlider.style.setProperty(
        "--brightness-progress",
        `${progress}%`
    );
}

brightnessSlider.addEventListener("input", () => {
    brightness = Number(brightnessSlider.value);
    renderBrightness();

    // Debounce Firebase writes while the slider is moving.
    clearTimeout(brightnessTimer);
    brightnessTimer = setTimeout(async () => {
        try {
            await update(commandRef, {
                brightness: brightness,
                updatedAt: Date.now()
            });

            showToast("BRIGHTNESS UPDATED");
        } catch (error) {
            console.error("Brightness Error:", error);
            showToast("BRIGHTNESS UPDATE FAILED");
        }
    }, 180);
});

// Load the saved brightness value from Firebase.
onValue(commandRef, snapshot => {
    const commands = snapshot.val();

    if (
        commands &&
        Number.isFinite(Number(commands.brightness)) &&
        document.activeElement !== brightnessSlider
    ) {
        brightness = Math.max(
            0,
            Math.min(255, Number(commands.brightness))
        );

        brightnessSlider.value = brightness;
        renderBrightness();
    }
});

// ESP32 ONLINE STATUS
onValue(statusRef, snapshot => {

    const status = snapshot.val();

    const online =
        status && status.online === true;

    const dot =
        document.getElementById("connectionDot");

    const text =
        document.getElementById("connectionText");

    dot.className =
        online ? "connected" : "disconnected";

    text.textContent =
        online ? "ESP32 ONLINE" : "ESP32 OFFLINE";

    document.getElementById("deviceStatus")
        .textContent = online ? "ONLINE" : "OFFLINE";

}, error => {

    console.error("Status error:", error);

    document.getElementById("firebaseStatus")
        .textContent = "ERROR";

});

// FIREBASE CONNECTION INDICATOR
const connectedRef = ref(db, ".info/connected");

onValue(connectedRef, snapshot => {

    const connected = snapshot.val() === true;

    document.getElementById("firebaseStatus")
        .textContent = connected ? "CONNECTED" : "OFFLINE";

});

// INITIALIZE UI
renderUI();
renderBrightness();

console.log("E.D.I.T.H. Lighting Dashboard Ready");

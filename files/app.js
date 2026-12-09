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
let pending = false;
let brightness = 100;   // 0 - 100

// ELEMENTS
const powerButton = document.getElementById("powerButton");
const powerText = document.getElementById("powerText");
const modeText = document.getElementById("modeText");
const brightnessSlider = document.getElementById("brightnessSlider");
const brightnessValue = document.getElementById("brightnessValue");
const toast = document.getElementById("toast");

// TOAST MESSAGE
function showToast(message) {
    toast.textContent = message;
    toast.classList.add("show");
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => toast.classList.remove("show"), 1800);
}

// UPDATE DASHBOARD
function renderUI() {
    powerText.textContent = power ? "SYSTEM ON" : "SYSTEM OFF";
    powerButton.classList.toggle("on", power);
    powerButton.textContent = power ? "⏻" : "○";
    modeText.textContent = mode.toUpperCase() + " MODE";

    brightnessSlider.value = brightness;
    brightnessSlider.style.setProperty("--fill", brightness + "%");
    brightnessValue.textContent = brightness + "%";

    document.querySelectorAll(".mode-card").forEach(button => {
        button.classList.toggle("active", button.dataset.mode === mode);
    });
}

// SEND COMMAND TO FIREBASE
// silent = true skips the toast (used while dragging the slider)
async function sendCommand(silent = false) {
    if (busy) {
        pending = true;          // send the latest state as soon as the current write ends
        return true;
    }
    busy = true;
    if (!silent) powerButton.disabled = true;

    try {
        await update(commandRef, {
            power: power,
            mode: mode,
            brightness: brightness,
            updatedAt: Date.now()
        });
        if (!silent) showToast("COMMAND TRANSMITTED");
        return true;
    } catch (error) {
        console.error("Firebase Error:", error);
        showToast("COMMAND FAILED");
        return false;
    } finally {
        busy = false;
        powerButton.disabled = false;
        if (pending) {
            pending = false;
            sendCommand(true);
        }
    }
}

// POWER BUTTON
powerButton.addEventListener("click", async () => {
    power = !power;
    renderUI();
    await sendCommand();
});

// MODE BUTTONS
document.querySelectorAll(".mode-card").forEach(button => {
    button.addEventListener("click", async () => {
        if (busy) return;
        mode = button.dataset.mode;
        renderUI();
        await sendCommand();
    });
});

// BRIGHTNESS SLIDER
let sliderTimer = null;

brightnessSlider.addEventListener("input", () => {
    brightness = Number(brightnessSlider.value);
    if (!power) power = true;            // moving the slider wakes the system
    renderUI();

    clearTimeout(sliderTimer);           // stream updates while dragging, but not every pixel
    sliderTimer = setTimeout(() => sendCommand(true), 120);
});

brightnessSlider.addEventListener("change", () => {
    clearTimeout(sliderTimer);
    sendCommand();
});

// ESP32 ONLINE STATUS
onValue(statusRef, snapshot => {
    const status = snapshot.val();
    const online = status && status.online === true;

    document.getElementById("connectionDot").className =
        online ? "connected" : "disconnected";
    document.getElementById("connectionText").textContent =
        online ? "ESP32 ONLINE" : "ESP32 OFFLINE";
    document.getElementById("deviceStatus").textContent =
        online ? "ONLINE" : "OFFLINE";

}, error => {
    console.error("Status error:", error);
    document.getElementById("firebaseStatus").textContent = "ERROR";
});

// FIREBASE CONNECTION INDICATOR
onValue(ref(db, ".info/connected"), snapshot => {
    document.getElementById("firebaseStatus").textContent =
        snapshot.val() === true ? "CONNECTED" : "OFFLINE";
});


/* =========================================================
   VOICE CONTROL
   ========================================================= */

const GROQ_MODEL = "whisper-large-v3-turbo";
const GEMINI_MODEL = "gemini-2.5-flash";

const SILENCE_MS = 1300;      // stop after this much quiet once speech started
const MAX_RECORD_MS = 8000;   // hard stop
const SPEECH_THRESHOLD = 0.04;

// settings (stored in this browser only)
const settings = {
    provider: localStorage.getItem("edith_provider") || "groq",
    groqKey: localStorage.getItem("edith_groq_key") || "",
    geminiKey: localStorage.getItem("edith_gemini_key") || ""
};

// elements
const micButton = document.getElementById("micButton");
const micOverlay = document.getElementById("micOverlay");
const micState = document.getElementById("micState");
const micTranscript = document.getElementById("micTranscript");
const micStop = document.getElementById("micStop");
const micRetry = document.getElementById("micRetry");
const micCancel = document.getElementById("micCancel");
const webOrb = document.getElementById("webOrb");

const settingsButton = document.getElementById("settingsButton");
const settingsSheet = document.getElementById("settingsSheet");
const providerSelect = document.getElementById("providerSelect");
const groqKeyInput = document.getElementById("groqKey");
const geminiKeyInput = document.getElementById("geminiKey");

// recording state
let stream = null;
let recorder = null;
let chunks = [];
let audioCtx = null;
let rafId = null;
let maxTimer = null;
let cancelled = false;

function setMicUI(state, title, text) {
    micOverlay.dataset.state = state;
    micState.textContent = title;
    if (text !== undefined) micTranscript.textContent = text;
    micRetry.hidden = !(state === "error" || state === "nomatch");
}

function pickMimeType() {
    const options = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];
    return options.find(t => window.MediaRecorder && MediaRecorder.isTypeSupported(t)) || "";
}

async function startListening() {
    cancelled = false;
    chunks = [];

    const key = settings.provider === "groq" ? settings.groqKey : settings.geminiKey;
    micOverlay.hidden = false;

    if (!key) {
        setMicUI("error", "API KEY NEEDED",
            "Open the ⚙ settings and add your " +
            (settings.provider === "groq" ? "Groq" : "Gemini") + " key.");
        return;
    }

    if (!navigator.mediaDevices || !window.MediaRecorder) {
        setMicUI("error", "MIC NOT SUPPORTED", "This browser can't record audio. Try Chrome or Safari over HTTPS.");
        return;
    }

    try {
        stream = await navigator.mediaDevices.getUserMedia({
            audio: { echoCancellation: true, noiseSuppression: true }
        });
    } catch (err) {
        console.error(err);
        setMicUI("error", "MIC BLOCKED", "Allow microphone access in your browser, then try again.");
        return;
    }

    const mimeType = pickMimeType();
    recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
    recorder.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
    recorder.onstop = handleRecordingDone;
    recorder.start();

    setMicUI("listening", "LISTENING…", "Say “scan”, “kill”, “brightness 50”, or “lights off”.");
    watchLevel();
    maxTimer = setTimeout(stopListening, MAX_RECORD_MS);
}

// animates the web using the mic level, and auto-stops on silence
function watchLevel() {
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    const source = audioCtx.createMediaStreamSource(stream);
    const analyser = audioCtx.createAnalyser();
    analyser.fftSize = 512;
    source.connect(analyser);

    const data = new Uint8Array(analyser.fftSize);
    let heardSpeech = false;
    let lastLoud = performance.now();

    const tick = () => {
        analyser.getByteTimeDomainData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) {
            const v = (data[i] - 128) / 128;
            sum += v * v;
        }
        const rms = Math.sqrt(sum / data.length);
        webOrb.style.setProperty("--level", Math.min(rms * 6, 1).toFixed(3));

        const now = performance.now();
        if (rms > SPEECH_THRESHOLD) {
            heardSpeech = true;
            lastLoud = now;
        } else if (heardSpeech && now - lastLoud > SILENCE_MS) {
            stopListening();
            return;
        }
        rafId = requestAnimationFrame(tick);
    };
    tick();
}

function releaseMic() {
    cancelAnimationFrame(rafId);
    clearTimeout(maxTimer);
    webOrb.style.setProperty("--level", 0);
    if (stream) stream.getTracks().forEach(t => t.stop());
    stream = null;
    if (audioCtx) audioCtx.close().catch(() => {});
    audioCtx = null;
}

function stopListening() {
    if (recorder && recorder.state === "recording") recorder.stop();
    releaseMic();
}

function cancelListening() {
    cancelled = true;
    if (recorder && recorder.state === "recording") recorder.stop();
    releaseMic();
    micOverlay.hidden = true;
}

async function handleRecordingDone() {
    if (cancelled) return;

    const blob = new Blob(chunks, { type: recorder.mimeType || "audio/webm" });

    if (blob.size < 1500) {
        setMicUI("nomatch", "DIDN'T HEAR ANYTHING", "Tap try again and speak after the web lights up.");
        return;
    }

    setMicUI("thinking", "DECODING…", "Turning your voice into text.");

    try {
        const text = settings.provider === "groq"
            ? await transcribeGroq(blob)
            : await transcribeGemini(blob);

        if (cancelled) return;

        if (!text) {
            setMicUI("nomatch", "NO SPEECH FOUND", "Try again a little closer to the mic.");
            return;
        }

        micTranscript.textContent = "“" + text + "”";
        await applyVoiceCommand(text);

    } catch (err) {
        console.error("Transcription error:", err);
        setMicUI("error", "TRANSCRIPTION FAILED", err.message || "Check your API key and connection.");
    }
}

/* ---------- Speech to text ---------- */

async function transcribeGroq(blob) {
    const ext = blob.type.includes("mp4") ? "m4a" : blob.type.includes("ogg") ? "ogg" : "webm";
    const form = new FormData();
    form.append("file", blob, "command." + ext);
    form.append("model", GROQ_MODEL);
    form.append("response_format", "json");
    form.append("temperature", "0");
    // hint the vocabulary so "scan" doesn't become "can"
    form.append("prompt", "Lighting commands: normal, scan, kill, instant kill, lights on, lights off, brightness 50 percent, brighter, dimmer, maximum brightness.");

    const res = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", {
        method: "POST",
        headers: { Authorization: "Bearer " + settings.groqKey },
        body: form
    });

    if (!res.ok) throw new Error(await readApiError(res, "Groq"));
    const json = await res.json();
    return (json.text || "").trim();
}

async function transcribeGemini(blob) {
    const wav = await toWav16k(blob);
    const base64 = await blobToBase64(wav);

    const res = await fetch(
        "https://generativelanguage.googleapis.com/v1beta/models/" + GEMINI_MODEL + ":generateContent",
        {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "x-goog-api-key": settings.geminiKey
            },
            body: JSON.stringify({
                contents: [{
                    parts: [
                        { text: "Transcribe this short voice command exactly as spoken. Reply with the transcript only. If there is no speech, reply with an empty string." },
                        { inline_data: { mime_type: "audio/wav", data: base64 } }
                    ]
                }],
                generationConfig: { temperature: 0 }
            })
        }
    );

    if (!res.ok) throw new Error(await readApiError(res, "Gemini"));
    const json = await res.json();
    const parts = json?.candidates?.[0]?.content?.parts || [];
    return parts.map(p => p.text || "").join("").trim();
}

async function readApiError(res, name) {
    try {
        const j = await res.json();
        const msg = j?.error?.message || JSON.stringify(j);
        return name + " " + res.status + ": " + msg;
    } catch {
        return name + " error " + res.status;
    }
}

function blobToBase64(blob) {
    return new Promise((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(String(r.result).split(",")[1]);
        r.onerror = () => reject(new Error("Could not read audio"));
        r.readAsDataURL(blob);
    });
}

// Gemini doesn't accept webm/mp4 audio, so convert to 16 kHz mono WAV
async function toWav16k(blob) {
    const arrayBuffer = await blob.arrayBuffer();
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const decoded = await ctx.decodeAudioData(arrayBuffer);
    ctx.close().catch(() => {});

    const offline = new OfflineAudioContext(1, Math.ceil(decoded.duration * 16000), 16000);
    const src = offline.createBufferSource();
    src.buffer = decoded;
    src.connect(offline.destination);
    src.start();
    const rendered = await offline.startRendering();
    const pcm = rendered.getChannelData(0);

    const view = new DataView(new ArrayBuffer(44 + pcm.length * 2));
    const writeStr = (o, s) => { for (let i = 0; i < s.length; i++) view.setUint8(o + i, s.charCodeAt(i)); };

    writeStr(0, "RIFF");
    view.setUint32(4, 36 + pcm.length * 2, true);
    writeStr(8, "WAVE");
    writeStr(12, "fmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);        // PCM
    view.setUint16(22, 1, true);        // mono
    view.setUint32(24, 16000, true);
    view.setUint32(28, 32000, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeStr(36, "data");
    view.setUint32(40, pcm.length * 2, true);

    for (let i = 0; i < pcm.length; i++) {
        const s = Math.max(-1, Math.min(1, pcm[i]));
        view.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    }
    return new Blob([view], { type: "audio/wav" });
}

/* ---------- Text to command ---------- */

const POWER_OFF = /\b(turn off|power off|switch off|shut ?down|lights? off|lights out|go dark|deactivate|disable|sleep)\b/;
const POWER_ON  = /\b(turn on|power on|switch on|lights? on|wake up|activate|enable)\b/;

const MODE_WORDS = {
    kill:   /\b(kill|instant|red|venom|attack|danger|combat)\b/,
    scan:   /\b(scan|scanner|scanning|blue|cyan|spider ?sense|web|sense)\b/,
    normal: /\b(normal|white|steady|default|reset|standard|regular)\b/
};

// brightness vocabulary
const BRIGHT_CONTEXT = /\b(bright|brightness|brighter|dim|dimmer|dimmed|dimming|darker|intensity|level|percent)\b|\b(turn|make) it (up|down)\b/;
const UP_WORDS   = /\b(brighter|increase|raise|higher|more|up|boost)\b/;
const DOWN_WORDS = /\b(dimmer|dim|dimmed|decrease|reduce|lower|less|down|darker)\b/;
const STEP = 20;   // "brighter" / "dimmer" change by this many percent

const NUM_WORDS = {
    zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
    ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15,
    sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19
};
const TENS = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };

const clamp = n => Math.max(0, Math.min(100, Math.round(n)));

// "50", "fifty", "seventy five", "one hundred"
function findNumber(text) {
    const digits = text.match(/\b(\d{1,3})\b/);
    if (digits) return clamp(parseInt(digits[1], 10));

    if (/\bhundred\b/.test(text)) return 100;

    const tokens = text.split(" ");
    for (let i = 0; i < tokens.length; i++) {
        const t = tokens[i];
        if (Object.hasOwn(TENS, t)) {
            const next = Object.hasOwn(NUM_WORDS, tokens[i + 1]) ? NUM_WORDS[tokens[i + 1]] : 0;
            return TENS[t] + (next < 10 ? next : 0);
        }
        if (Object.hasOwn(NUM_WORDS, t)) return NUM_WORDS[t];
    }
    return null;
}

function parseBrightness(text) {
    if (!BRIGHT_CONTEXT.test(text)) return null;

    if (/\bhalf\b/.test(text)) return 50;
    if (/\bquarter\b/.test(text)) return 25;
    if (/\b(max|maximum|full|highest)\b/.test(text)) return 100;
    if (/\b(min|minimum|lowest)\b/.test(text)) return 5;

    const n = findNumber(text);
    const up = UP_WORDS.test(text);
    const down = DOWN_WORDS.test(text);

    if (n !== null) {
        // "increase brightness by 10" is relative, everything else is absolute
        if (/\bby\b/.test(text) && (up || down)) return clamp(brightness + (down && !up ? -n : n));
        return n;
    }
    if (down && !up) return clamp(brightness - STEP);
    if (up) return clamp(brightness + STEP);
    return null;
}

function parseCommand(raw) {
    const text = raw.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();

    if (POWER_OFF.test(text)) return { power: false };

    const result = {};
    if (POWER_ON.test(text)) result.power = true;

    // "kill" is checked first so "instant kill" wins over any stray words
    for (const m of ["kill", "scan", "normal"]) {
        if (MODE_WORDS[m].test(text)) { result.mode = m; break; }
    }

    const b = parseBrightness(text);
    if (b !== null) result.brightness = b;

    return Object.keys(result).length ? result : null;
}

async function applyVoiceCommand(text) {
    const cmd = parseCommand(text);

    if (!cmd) {
        setMicUI("nomatch", "NO MATCH",
            "“" + text + "” isn't a command. Try “scan”, “brightness 50”, “dimmer” or “lights off”.");
        return;
    }

    if (cmd.mode) {
        mode = cmd.mode;
        power = true;                    // picking a mode wakes the system
    }
    if (typeof cmd.brightness === "number") {
        brightness = cmd.brightness;
        power = true;
    }
    if (typeof cmd.power === "boolean") power = cmd.power;

    renderUI();
    const ok = await sendCommand();

    if (ok) {
        let label;
        if (cmd.power === false) {
            label = "SYSTEM OFF";
        } else {
            const parts = [];
            if (cmd.mode) parts.push(mode.toUpperCase() + " MODE");
            if (typeof cmd.brightness === "number") parts.push("BRIGHTNESS " + brightness + "%");
            label = parts.length ? parts.join(" + ") : "SYSTEM ON";
        }
        setMicUI("done", label, micTranscript.textContent);
        setTimeout(() => {
            if (micOverlay.dataset.state === "done") micOverlay.hidden = true;
        }, 1400);
    } else {
        setMicUI("error", "SEND FAILED", "Couldn't reach Firebase. Check your connection and try again.");
    }
}

/* ---------- Wiring ---------- */

micButton.addEventListener("click", startListening);
micStop.addEventListener("click", () => {
    if (recorder && recorder.state === "recording") stopListening();
});
micRetry.addEventListener("click", startListening);
micCancel.addEventListener("click", cancelListening);

// settings sheet
settingsButton.addEventListener("click", () => {
    providerSelect.value = settings.provider;
    groqKeyInput.value = settings.groqKey;
    geminiKeyInput.value = settings.geminiKey;
    settingsSheet.hidden = false;
});

document.getElementById("settingsClose").addEventListener("click", () => {
    settingsSheet.hidden = true;
});

document.getElementById("settingsSave").addEventListener("click", () => {
    settings.provider = providerSelect.value;
    settings.groqKey = groqKeyInput.value.trim();
    settings.geminiKey = geminiKeyInput.value.trim();

    localStorage.setItem("edith_provider", settings.provider);
    localStorage.setItem("edith_groq_key", settings.groqKey);
    localStorage.setItem("edith_gemini_key", settings.geminiKey);

    settingsSheet.hidden = true;
    showToast("VOICE SETTINGS SAVED");
});

document.addEventListener("keydown", e => {
    if (e.key === "Escape") {
        if (!micOverlay.hidden) cancelListening();
        settingsSheet.hidden = true;
    }
});

// INITIALIZE UI
renderUI();

console.log("E.D.I.T.H. Lighting Dashboard Ready");

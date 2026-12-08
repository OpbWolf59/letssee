// Import the functions you need from the SDKs you need
import { initializeApp } from "firebase/app";
import { getAnalytics } from "firebase/analytics";
// TODO: Add SDKs for Firebase products that you want to use
// https://firebase.google.com/docs/web/setup#available-libraries

// Your web app's Firebase configuration
// For Firebase JS SDK v7.20.0 and later, measurementId is optional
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
const analytics = getAnalytics(app);
import { initializeApp } from "https://www.gstatic.com/firebasejs/11.1.0/firebase-app.js";
import { getAuth, GoogleAuthProvider } from "https://www.gstatic.com/firebasejs/11.1.0/firebase-auth.js";
import {
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager
} from "https://www.gstatic.com/firebasejs/11.1.0/firebase-firestore.js";

// A Firebase web API key identifies the project; it is not a password.
// Data is protected by firestore.rules, which must be deployed.
export const firebaseConfig = {
  apiKey: "AIzaSyD5evokMFRDHc0NF8Gqkva6ujma3Qrwijs",
  authDomain: "noamane-plan.firebaseapp.com",
  projectId: "noamane-plan",
  storageBucket: "noamane-plan.firebasestorage.app",
  messagingSenderId: "743338092495",
  appId: "1:743338092495:web:fcaa053d7013e2bce094ba",
  measurementId: "G-KL9S31JNMB"
};

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app); // persists the session across restarts by default
export const googleProvider = new GoogleAuthProvider();

// Firestore keeps its own offline copy and queues writes until the network returns.
export const db = initializeFirestore(app, {
  localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() })
});

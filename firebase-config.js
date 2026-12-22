import { initializeApp } from "https://www.gstatic.com/firebasejs/11.1.0/firebase-app.js";
import {
  getAuth,
  GoogleAuthProvider,
  setPersistence,
  browserLocalPersistence
} from "https://www.gstatic.com/firebasejs/11.1.0/firebase-auth.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/11.1.0/firebase-firestore.js";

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
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
export const db = getFirestore(app);

await setPersistence(auth, browserLocalPersistence);

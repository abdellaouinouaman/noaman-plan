import {
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signInWithPopup,
  signOut,
  onAuthStateChanged,
  updateProfile
} from "https://www.gstatic.com/firebasejs/11.1.0/firebase-auth.js";
import { doc, setDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/11.1.0/firebase-firestore.js";
import { auth, googleProvider, db } from "./firebase-config.js";

async function ensureUserProfile(user) {
  const userRef = doc(db, "users", user.uid);
  await setDoc(
    userRef,
    {
      uid: user.uid,
      email: user.email || "",
      displayName: user.displayName || user.email?.split("@")[0] || "Friend",
      photoURL: user.photoURL || "",
      lastLoginAt: serverTimestamp()
    },
    { merge: true }
  );
}

export async function loginWithEmail(email, password) {
  const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
  await ensureUserProfile(cred.user);
  return cred.user;
}

export async function registerWithEmail(email, password, displayName = "") {
  const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
  if (displayName.trim()) {
    await updateProfile(cred.user, { displayName: displayName.trim() });
  }
  await ensureUserProfile(cred.user);
  return cred.user;
}

export async function loginWithGoogle() {
  const cred = await signInWithPopup(auth, googleProvider);
  await ensureUserProfile(cred.user);
  return cred.user;
}

export async function logoutUser() {
  await signOut(auth);
}

export function guardAuthRoute({ requireAuth = false, onAuthenticated = null } = {}) {
  onAuthStateChanged(auth, async (user) => {
    const path = window.location.pathname;
    const isPlanner = path.endsWith("/planner.html") || path.endsWith("planner.html");

    if (user) {
      if (!isPlanner && !requireAuth) {
        window.location.replace("./planner.html");
        return;
      }
      if (typeof onAuthenticated === "function") {
        onAuthenticated(user);
      }
    } else if (requireAuth || isPlanner) {
      window.location.replace("./index.html");
    }
  });
}

if (typeof window !== "undefined") {
  window.addEventListener("DOMContentLoaded", () => {
    const loginView = document.getElementById("loginView");
    if (!loginView) return;
    const hasAuthKey = Object.keys(localStorage).some(k => k.includes("firebase:authUser"));
    if (hasAuthKey) {
      loginView.classList.add("hidden");
      loginView.style.display = "none";
    }
  });
}
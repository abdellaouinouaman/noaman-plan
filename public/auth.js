import {
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signInWithPopup,
  sendPasswordResetEmail,
  signOut,
  onAuthStateChanged,
  updateProfile
} from "https://www.gstatic.com/firebasejs/11.1.0/firebase-auth.js";
import { doc, setDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/11.1.0/firebase-firestore.js";
import { auth, googleProvider, db } from "./firebase-config.js";

// Set while sign-in or sign-up is still running, so the route guard does not
// navigate away before the athlete's name and profile are saved.
let pendingFlow = null;
let signingOut = false;

function saveProfile(user) {
  // Not awaited: offline, this promise only settles once the server answers.
  const write = setDoc(
    doc(db, "users", user.uid),
    {
      uid: user.uid,
      email: user.email || "",
      displayName: user.displayName || user.email?.split("@")[0] || "Friend",
      photoURL: user.photoURL || "",
      lastLoginAt: serverTimestamp()
    },
    { merge: true }
  ).catch((err) => console.warn("Profile not saved:", err));
  return Promise.race([write, new Promise((resolve) => setTimeout(resolve, 2500))]);
}

function runFlow(steps) {
  // The flag must exist before the first SDK call. steps() is still called
  // synchronously, because browsers only allow a sign-in popup straight from a click.
  let finished;
  pendingFlow = new Promise((resolve) => (finished = resolve));
  return steps().finally(finished);
}

export function loginWithEmail(email, password) {
  return runFlow(async () => {
    const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
    try { await Promise.race([saveProfile(cred.user), new Promise(r => setTimeout(r, 2500))]); } catch (_) {}
    return cred.user;
  });
}

export function registerWithEmail(email, password, displayName = "") {
  return runFlow(async () => {
    const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
    const name = displayName.trim().slice(0, 80);
    if (name) {
      // The account already exists here, so a failed rename must not look like a failed sign-up.
      await updateProfile(cred.user, { displayName: name }).catch((err) => console.warn(err));
    }
    try { await Promise.race([saveProfile(cred.user), new Promise(r => setTimeout(r, 2500))]); } catch (_) {}
    return cred.user;
  });
}

export function loginWithGoogle() {
  return runFlow(async () => {
    const cred = await signInWithPopup(auth, googleProvider);
    try { await Promise.race([saveProfile(cred.user), new Promise(r => setTimeout(r, 2500))]); } catch (_) {}
    return cred.user;
  });
}

export function resetPassword(email) {
  return sendPasswordResetEmail(auth, email);
}

/** beforeLeave runs after sign-out and before the redirect (used to wipe the offline copy). */
export async function logoutUser(beforeLeave) {
  signingOut = true;
  try {
    await signOut(auth);
  } catch (err) {
    signingOut = false;
    throw err;
  }
  try {
    await beforeLeave?.();
  } finally {
    window.location.replace("./index.html");
  }
}

export function guardAuthRoute({ requireAuth = false, onAuthenticated = null } = {}) {
  onAuthStateChanged(auth, async (user) => {
    if (signingOut) return;
    if (!requireAuth) {
      if (!user) return;
      try {
        await Promise.race([
          pendingFlow,
          new Promise((resolve) => setTimeout(resolve, 2500))
        ]);
      } catch (_) {}
      if (!window.location.pathname.endsWith("/planner.html") && !window.location.pathname.endsWith("planner.html")) {
        window.location.replace("./planner.html");
      }
    } else if (user) {
      onAuthenticated?.(user);
    } else {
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
import {
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signInWithPopup,
  sendPasswordResetEmail,
  signOut,
  onAuthStateChanged,
  updateProfile
} from "https://www.gstatic.com/firebasejs/11.1.0/firebase-auth.js";
import { doc, getDoc, setDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/11.1.0/firebase-firestore.js";
import { auth, googleProvider, db } from "./firebase-config.js";

const PROFILE_TIMEOUT_MS = 2500;
const CREATE_PASSWORD_PAGE = "./create-password.html";
const PLANNER_PAGE = "./planner.html";
const LOGIN_PAGE = "./index.html";

// Set while sign-in or sign-up is still running, so the route guard does not
// navigate away before the athlete's name and profile are saved.
let pendingFlow = null;
let signingOut = false;

function withTimeout(promise, ms = PROFILE_TIMEOUT_MS) {
  let timerId;
  const timeout = new Promise((resolve) => {
    timerId = setTimeout(resolve, ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timerId));
}

function saveProfile(user, extra = {}) {
  if (!user?.uid) return Promise.resolve();
  // Not awaited: offline, this promise only settles once the server answers.
  const write = setDoc(
    doc(db, "users", user.uid),
    {
      uid: user.uid,
      email: user.email || "",
      displayName: user.displayName || user.email?.split("@")[0] || "Friend",
      photoURL: user.photoURL || "",
      lastLoginAt: serverTimestamp(),
      ...extra
    },
    { merge: true }
  ).catch((err) => console.warn("Profile not saved:", err));
  return withTimeout(write);
}

async function needsPasswordSetup(user) {
  if (!user?.uid) return false;
  // Email/password accounts already have a password.
  const hasPasswordProvider = user.providerData?.some((p) => p.providerId === "password");
  if (hasPasswordProvider) return false;

  try {
    const snap = await withTimeout(getDoc(doc(db, "users", user.uid)), 1800);
    if (snap?.exists() && snap.data()?.hasPassword === true) {
      return false;
    }
  } catch (_) {}

  try {
    if (sessionStorage.getItem(`pw_set_${user.uid}`) === "1") return false;
  } catch (_) {}

  return true;
}

function runFlow(steps) {
  // The flag must exist before the first SDK call. steps() is still called
  // synchronously, because browsers only allow a sign-in popup straight from a click.
  let finished;
  pendingFlow = new Promise((resolve) => (finished = resolve));
  return steps().finally(() => {
    finished?.();
    pendingFlow = null;
  });
}

export function loginWithEmail(email, password) {
  return runFlow(async () => {
    const cleanEmail = String(email || "").trim();
    if (!cleanEmail) throw new Error("Email is required.");
    const cred = await signInWithEmailAndPassword(auth, cleanEmail, password);
    await saveProfile(cred.user, { hasPassword: true });
    return cred.user;
  });
}

export function registerWithEmail(email, password, displayName = "") {
  return runFlow(async () => {
    const cleanEmail = String(email || "").trim();
    if (!cleanEmail) throw new Error("Email is required.");
    const cred = await createUserWithEmailAndPassword(auth, cleanEmail, password);
    const name = String(displayName || "").trim().slice(0, 80);
    if (name) {
      // The account already exists here, so a failed rename must not look like a failed sign-up.
      await updateProfile(cred.user, { displayName: name }).catch((err) => console.warn(err));
    }
    await saveProfile(cred.user, { hasPassword: true });
    return cred.user;
  });
}

export function loginWithGoogle() {
  return runFlow(async () => {
    const cred = await signInWithPopup(auth, googleProvider);
    await saveProfile(cred.user);
    const mustCreatePassword = await needsPasswordSetup(cred.user);
    try {
      sessionStorage.setItem("pending_password_setup", mustCreatePassword ? "1" : "0");
    } catch (_) {}
    return cred.user;
  });
}

export function markPasswordCreated(user = auth.currentUser) {
  if (!user?.uid) return Promise.resolve();
  try {
    sessionStorage.setItem(`pw_set_${user.uid}`, "1");
    sessionStorage.removeItem("pending_password_setup");
  } catch (_) {}
  return saveProfile(user, { hasPassword: true, passwordUpdatedAt: serverTimestamp() });
}

export function resetPassword(email) {
  const cleanEmail = String(email || "").trim();
  if (!cleanEmail) return Promise.reject(new Error("Email is required."));
  return sendPasswordResetEmail(auth, cleanEmail);
}

export function getCurrentUser() {
  return auth.currentUser;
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
    signingOut = false;
    try {
      sessionStorage.removeItem("pending_password_setup");
    } catch (_) {}
    window.location.replace(LOGIN_PAGE);
  }
}

function isOnPage(filename) {
  const path = window.location.pathname;
  return path.endsWith(`/${filename}`) || path.endsWith(filename);
}

export function guardAuthRoute({ requireAuth = false, allowPasswordSetup = false, onAuthenticated = null } = {}) {
  let handled = false;
  return onAuthStateChanged(auth, async (user) => {
    if (signingOut) return;

    if (!requireAuth) {
      if (!user) return;
      if (pendingFlow) {
        await withTimeout(pendingFlow).catch(() => {});
      }
      const mustCreatePassword = await needsPasswordSetup(user);
      const target = mustCreatePassword ? CREATE_PASSWORD_PAGE : PLANNER_PAGE;
      if (!isOnPage(target.slice(2))) {
        window.location.replace(target);
      }
      return;
    }

    if (user) {
      const mustCreatePassword = await needsPasswordSetup(user);
      if (mustCreatePassword && !allowPasswordSetup) {
        if (!isOnPage("create-password.html")) {
          window.location.replace(CREATE_PASSWORD_PAGE);
        }
        return;
      }
      if (!handled) {
        handled = true;
        onAuthenticated?.(user);
      }
    } else {
      handled = false;
      window.location.replace(LOGIN_PAGE);
    }
  });
}

if (typeof window !== "undefined") {
  window.addEventListener("DOMContentLoaded", () => {
    const loginView = document.getElementById("loginView");
    if (!loginView) return;
    try {
      const hasAuthKey = Object.keys(localStorage).some((k) => k.includes("firebase:authUser"));
      if (hasAuthKey) {
        loginView.classList.add("hidden");
        loginView.style.display = "none";
      }
    } catch (_) {}
  });
}
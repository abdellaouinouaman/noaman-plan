import {
  guardAuthRoute,
  loginWithEmail,
  registerWithEmail,
  loginWithGoogle,
  resetPassword
} from "./auth.js";

const $ = (id) => document.getElementById(id);
let mode = "login";

guardAuthRoute({ requireAuth: false });

const quotes = [
  "Consistency Wins",
  "No Shortcuts Today",
  "Execute The Plan",
  "Earn Every Rep"
];

if ($("dailyQuotePill")) {
  $("dailyQuotePill").textContent = quotes[new Date().getDate() % quotes.length];
}

function updateNetwork() {
  const badge = $("networkBadge");
  if (!badge) return;
  badge.textContent = navigator.onLine ? "Online" : "Offline";
  badge.dataset.tone = navigator.onLine ? "good" : "warn";
}

window.addEventListener("online", updateNetwork);
window.addEventListener("offline", updateNetwork);
updateNetwork();

function feedback(message, tone = "bad") {
  const box = $("authFeedbackMsg");
  if (!box) return;
  box.textContent = message;
  box.dataset.tone = tone;
  box.hidden = !message;
}

function setMode(next) {
  mode = next;
  const register = mode === "register";
  feedback("");
  $("tabLogin")?.setAttribute("aria-pressed", String(!register));
  $("tabRegister")?.setAttribute("aria-pressed", String(register));
  if ($("displayNameField")) $("displayNameField").hidden = !register;
  if ($("resetPasswordBtn")) $("resetPasswordBtn").hidden = register;
  if ($("authPassword")) {
    $("authPassword").autocomplete = register ? "new-password" : "current-password";
  }
  if ($("submitBtnText")) {
    $("submitBtnText").textContent = register ? "Create Squad Pass" : "Enter Arena";
  }
  if ($("authSubtitle")) {
    $("authSubtitle").textContent = register
      ? "Set up your private cloud profile & start tracking."
      : "Lock in. Train hard. Sync every rep & task.";
  }
}

function setBusy(busy) {
  for (const id of ["submitAuthBtn", "googleSignInBtn", "resetPasswordBtn"]) {
    const el = $(id);
    if (el) el.disabled = busy;
  }
  $("authForm")?.setAttribute("aria-busy", String(busy));
}

const ERRORS = {
  "auth/invalid-email": "Please enter a valid email address.",
  "auth/invalid-credential": "Invalid email or password.",
  "auth/wrong-password": "Invalid email or password.",
  "auth/user-not-found": "Invalid email or password.",
  "auth/email-already-in-use": "This email is already registered.",
  "auth/weak-password": "Password is too weak. Use at least 6 characters.",
  "auth/too-many-requests": "Too many attempts. Wait a moment and retry.",
  "auth/network-request-failed": "Network error. Check your connection.",
  "auth/popup-closed-by-user": "Google sign-in was cancelled.",
  "auth/cancelled-popup-request": "Google sign-in was cancelled.",
  "auth/popup-blocked":
    "Your browser blocked the Google window. Allow popups, or open this page in Chrome or Safari."
};

function describe(err) {
  if (err?.code === "auth/unauthorized-domain") {
    return `This domain (${window.location.hostname}) is not authorised. Add it in Firebase Console → Authentication → Settings → Authorized domains.`;
  }
  return ERRORS[err?.code] || "Authentication failed. Please try again.";
}

async function attempt(action) {
  feedback("");
  setBusy(true);
  try {
    return await action();
  } catch (err) {
    console.error(err);
    feedback(describe(err));
    return null;
  } finally {
    setBusy(false);
  }
}

function redirectAfterAuth(target) {
  const clean = target.replace(/^\.\//, "");
  const path = window.location.pathname;
  if (!path.endsWith(`/${clean}`) && !path.endsWith(clean)) {
    window.location.replace(target);
  }
}

$("tabLogin")?.addEventListener("click", () => setMode("login"));
$("tabRegister")?.addEventListener("click", () => setMode("register"));

$("togglePasswordBtn")?.addEventListener("click", () => {
  const input = $("authPassword");
  const btn = $("togglePasswordBtn");
  if (!input || !btn) return;
  const hidden = input.type === "password";
  input.type = hidden ? "text" : "password";
  btn.textContent = hidden ? "Hide" : "Show";
});

$("resetPasswordBtn")?.addEventListener("click", () => {
  const email = $("authEmail")?.value.trim() || "";
  if (!email) {
    feedback("Enter your email first to receive a reset link.");
    $("authEmail")?.focus();
    return;
  }
  attempt(async () => {
    await resetPassword(email);
    feedback("If that address has an account, a reset link is on its way.", "good");
  });
});

$("authForm")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const email = $("authEmail")?.value.trim() || "";
  const password = $("authPassword")?.value || "";
  if (!email || password.length < 6) {
    feedback("Enter a valid email and a password of at least 6 characters.");
    return;
  }
  const user = await attempt(() =>
    mode === "register"
      ? registerWithEmail(email, password, $("displayNameInput")?.value || "")
      : loginWithEmail(email, password)
  );
  if (user) redirectAfterAuth("./planner.html");
});

$("googleSignInBtn")?.addEventListener("click", async () => {
  const user = await attempt(loginWithGoogle);
  if (!user) return;
  let needsSetup = false;
  try {
    needsSetup = sessionStorage.getItem("pending_password_setup") === "1";
  } catch (_) {}
  redirectAfterAuth(needsSetup ? "./create-password.html" : "./planner.html");
});

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(console.warn);
  });
}
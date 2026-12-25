import { guardAuthRoute, loginWithEmail, registerWithEmail, loginWithGoogle, resetPassword } from "./auth.js";

const $ = (id) => document.getElementById(id);
let mode = "login";

guardAuthRoute({ requireAuth: false });

const quotes = ["Consistency Wins", "No Shortcuts Today", "Execute The Plan", "Earn Every Rep"];
$("dailyQuotePill").textContent = quotes[new Date().getDate() % quotes.length];

function updateNetwork() {
  $("networkBadge").textContent = navigator.onLine ? "Online" : "Offline";
  $("networkBadge").dataset.tone = navigator.onLine ? "good" : "warn";
}
window.addEventListener("online", updateNetwork);
window.addEventListener("offline", updateNetwork);
updateNetwork();

function feedback(message, tone = "bad") {
  const box = $("authFeedbackMsg");
  box.textContent = message;
  box.dataset.tone = tone;
  box.hidden = !message;
}

function setMode(next) {
  mode = next;
  const register = mode === "register";
  feedback("");
  $("tabLogin").setAttribute("aria-pressed", String(!register));
  $("tabRegister").setAttribute("aria-pressed", String(register));
  $("displayNameField").hidden = !register;
  $("resetPasswordBtn").hidden = register;
  $("authPassword").autocomplete = register ? "new-password" : "current-password";
  $("submitBtnText").textContent = register ? "Create Squad Pass" : "Enter Arena";
  $("authSubtitle").textContent = register
    ? "Set up your private cloud profile & start tracking."
    : "Lock in. Train hard. Sync every rep & task.";
}

function setBusy(busy) {
  for (const id of ["submitAuthBtn", "googleSignInBtn", "resetPasswordBtn"]) $(id).disabled = busy;
  $("authForm").setAttribute("aria-busy", String(busy));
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
  "auth/popup-blocked": "Your browser blocked the Google window. Allow popups, or open this page in Chrome or Safari."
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
    await action();
  } catch (err) {
    console.error(err);
    feedback(describe(err));
  } finally {
    setBusy(false);
  }
}

$("tabLogin").addEventListener("click", () => setMode("login"));
$("tabRegister").addEventListener("click", () => setMode("register"));

$("togglePasswordBtn").addEventListener("click", () => {
  const hidden = $("authPassword").type === "password";
  $("authPassword").type = hidden ? "text" : "password";
  $("togglePasswordBtn").textContent = hidden ? "Hide" : "Show";
});

$("resetPasswordBtn").addEventListener("click", () => {
  const email = $("authEmail").value.trim();
  if (!email) {
    feedback("Enter your email first to receive a reset link.");
    $("authEmail").focus();
    return;
  }
  attempt(async () => {
    await resetPassword(email);
    feedback("If that address has an account, a reset link is on its way.", "good");
  });
});

$("authForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const email = $("authEmail").value.trim();
  const password = $("authPassword").value;
  if (!email || password.length < 6) {
    feedback("Enter a valid email and a password of at least 6 characters.");
    return;
  }
  attempt(() =>
    mode === "register"
      ? registerWithEmail(email, password, $("displayNameInput").value)
      : loginWithEmail(email, password)
  );
});

$("googleSignInBtn").addEventListener("click", () => attempt(loginWithGoogle));

if ("serviceWorker" in navigator) navigator.serviceWorker.register("./sw.js").catch(console.warn);

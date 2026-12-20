const AUTH_CREDS_KEY = 'noaman_plan_credentials';
const AUTH_SESSION_KEY = 'noaman_plan_logged_in';

// Redirect to planner.html if already signed in
if (localStorage.getItem(AUTH_SESSION_KEY) === 'true') {
  window.location.replace('planner.html');
}

function getCredentials() {
  try {
    const saved = JSON.parse(localStorage.getItem(AUTH_CREDS_KEY));
    if (saved && saved.username && saved.password) return saved;
  } catch {}
  return { username: 'noaman', password: '1234' };
}

const loginForm = document.getElementById('loginForm');
const loginUsername = document.getElementById('loginUsername');
const loginPassword = document.getElementById('loginPassword');
const togglePasswordBtn = document.getElementById('togglePasswordBtn');
const loginErrorMsg = document.getElementById('loginErrorMsg');

togglePasswordBtn.addEventListener('click', () => {
  const isHidden = loginPassword.type === 'password';
  loginPassword.type = isHidden ? 'text' : 'password';
  togglePasswordBtn.textContent = isHidden ? 'Hide' : 'Show';
});

loginForm.addEventListener('submit', e => {
  e.preventDefault();
  loginErrorMsg.classList.add('hidden');
  const creds = getCredentials();
  const enteredUser = loginUsername.value.trim();
  const enteredPass = loginPassword.value;

  if (enteredUser.toLowerCase() === creds.username.toLowerCase() && enteredPass === creds.password) {
    localStorage.setItem(AUTH_SESSION_KEY, 'true');
    window.location.href = 'planner.html';
  } else {
    loginErrorMsg.textContent = 'Incorrect username or password.';
    loginErrorMsg.classList.remove('hidden');
  }
});
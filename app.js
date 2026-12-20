import { initializeApp, getApps, deleteApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getFirestore, doc, setDoc, onSnapshot } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const TASKS_KEY = 'noaman_plan_tasks_v1';
const CONFIG_KEY = 'noaman_plan_fb_config';
const ROOM_KEY = 'noaman_plan_room_code';
const AUTH_CREDS_KEY = 'noaman_plan_credentials';
const AUTH_SESSION_KEY = 'noaman_plan_logged_in';

// Protect planner.html: redirect to index.html if not signed in
if (localStorage.getItem(AUTH_SESSION_KEY) !== 'true') {
  window.location.replace('index.html');
}

function getCredentials() {
  try {
    const saved = JSON.parse(localStorage.getItem(AUTH_CREDS_KEY));
    if (saved && saved.username && saved.password) return saved;
  } catch {}
  return { username: 'noaman', password: '1234' };
}

document.getElementById('logoutBtn').addEventListener('click', () => {
  localStorage.removeItem(AUTH_SESSION_KEY);
  window.location.href = 'index.html';
});

// Planner State
let tasks = [];
let statusFilter = 'all';
let categoryFilter = 'All';
let db = null;
let unsubscribeSnapshot = null;

// DOM Elements
const currentDateText = document.getElementById('currentDateText');
const taskForm = document.getElementById('taskForm');
const taskTime = document.getElementById('taskTime');
const taskCategory = document.getElementById('taskCategory');
const taskTitle = document.getElementById('taskTitle');
const taskList = document.getElementById('taskList');
const emptyState = document.getElementById('emptyState');
const progressSummary = document.getElementById('progressSummary');
const progressPercent = document.getElementById('progressPercent');
const progressBar = document.getElementById('progressBar');
const copyPlanBtn = document.getElementById('copyPlanBtn');
const copyBtnText = document.getElementById('copyBtnText');
const clearCompletedBtn = document.getElementById('clearCompletedBtn');

// Sync & Settings Modal Elements
const syncModal = document.getElementById('syncModal');
const openSyncModalBtn = document.getElementById('openSyncModalBtn');
const closeSyncModalBtn = document.getElementById('closeSyncModalBtn');
const cancelSyncBtn = document.getElementById('cancelSyncBtn');
const connectSyncBtn = document.getElementById('connectSyncBtn');
const disconnectSyncBtn = document.getElementById('disconnectSyncBtn');
const roomCodeInput = document.getElementById('roomCodeInput');
const firebaseConfigInput = document.getElementById('firebaseConfigInput');
const syncErrorMsg = document.getElementById('syncErrorMsg');
const syncDot = document.getElementById('syncDot');
const syncStatusLabel = document.getElementById('syncStatusLabel');
const settingsUsernameInput = document.getElementById('settingsUsernameInput');
const settingsPasswordInput = document.getElementById('settingsPasswordInput');
const saveCredentialsBtn = document.getElementById('saveCredentialsBtn');

const categoryStyles = {
  Work: 'bg-blue-50 text-blue-700 border-blue-200',
  Personal: 'bg-purple-50 text-purple-700 border-purple-200',
  Health: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  Errands: 'bg-amber-50 text-amber-700 border-amber-200'
};

function initHeader() {
  const now = new Date();
  currentDateText.textContent = now.toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric'
  });

  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  taskTime.value = `${hh}:${mm}`;
}

function formatTime12h(time24) {
  if (!time24) return '';
  const [hStr, mStr] = time24.split(':');
  let h = parseInt(hStr, 10);
  const ampm = h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12;
  return `${h}:${mStr} ${ampm}`;
}

let toastTimeout;
function showToast(msg, icon = '✓') {
  const toast = document.getElementById('toast');
  document.getElementById('toastMessage').textContent = msg;
  document.getElementById('toastIcon').textContent = icon;
  toast.classList.remove('translate-y-16', 'opacity-0');
  clearTimeout(toastTimeout);
  toastTimeout = setTimeout(() => {
    toast.classList.add('translate-y-16', 'opacity-0');
  }, 2400);
}

async function saveTasks() {
  tasks.sort((a, b) => a.time.localeCompare(b.time));
  localStorage.setItem(TASKS_KEY, JSON.stringify(tasks));
  render();

  const roomCode = localStorage.getItem(ROOM_KEY);
  if (db && roomCode) {
    try {
      await setDoc(doc(db, 'planners', roomCode), {
        tasks,
        updatedAt: Date.now()
      });
    } catch (err) {
      console.error('Firestore write error:', err);
      showToast('Cloud sync failed — check rules', '!');
    }
  }
}

function loadLocalTasks() {
  try {
    const saved = localStorage.getItem(TASKS_KEY);
    tasks = saved ? JSON.parse(saved) : [];
  } catch {
    tasks = [];
  }
  render();
}

function render() {
  const total = tasks.length;
  const completed = tasks.filter(t => t.completed).length;
  const pct = total === 0 ? 0 : Math.round((completed / total) * 100);

  progressSummary.textContent = `${completed} of ${total} tasks completed`;
  progressPercent.textContent = `${pct}%`;
  progressBar.style.width = `${pct}%`;

  const filtered = tasks.filter(t => {
    const matchesStatus =
      statusFilter === 'all' ||
      (statusFilter === 'completed' && t.completed) ||
      (statusFilter === 'pending' && !t.completed);
    const matchesCat = categoryFilter === 'All' || t.category === categoryFilter;
    return matchesStatus && matchesCat;
  });

  taskList.innerHTML = '';

  if (filtered.length === 0) {
    emptyState.classList.remove('hidden');
    return;
  }

  emptyState.classList.add('hidden');

  filtered.forEach(task => {
    const badgeStyle = categoryStyles[task.category] || categoryStyles.Work;
    const card = document.createElement('div');
    card.className = `task-card flex items-center justify-between gap-3 p-3.5 sm:p-4 rounded-2xl bg-white border ${
      task.completed ? 'border-slate-100 bg-slate-50/70' : 'border-slate-200/80 shadow-xs'
    }`;

    card.innerHTML = `
      <div class="flex items-center gap-3.5 min-w-0 flex-1">
        <button
          data-action="toggle"
          data-id="${task.id}"
          aria-label="Toggle completion"
          class="w-6 h-6 rounded-lg border-2 flex items-center justify-center shrink-0 transition ${
            task.completed
              ? 'bg-emerald-500 border-emerald-500 text-white'
              : 'border-slate-300 hover:border-emerald-500 bg-white'
          }"
        >
          ${task.completed ? '<svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="3" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M5 13l4 4L19 7"/></svg>' : ''}
        </button>

        <div class="min-w-0 flex-1">
          <div class="flex flex-wrap items-center gap-2 mb-0.5">
            <span class="text-xs font-semibold text-slate-500">${formatTime12h(task.time)}</span>
            <span class="text-[11px] font-semibold px-2 py-0.5 rounded-md border ${badgeStyle}">
              ${task.category}
            </span>
          </div>
          <p class="text-sm font-medium truncate ${
            task.completed ? 'line-through text-slate-400' : 'text-slate-800'
          }">
            ${escapeHtml(task.title)}
          </p>
        </div>
      </div>

      <button
        data-action="delete"
        data-id="${task.id}"
        aria-label="Delete task"
        class="p-2 rounded-xl text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition shrink-0"
      >
        <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
          <path stroke-linecap="round" stroke-linejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/>
        </svg>
      </button>
    `;

    taskList.appendChild(card);
  });
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

taskForm.addEventListener('submit', e => {
  e.preventDefault();
  const title = taskTitle.value.trim();
  const time = taskTime.value;
  const category = taskCategory.value;
  if (!title || !time) return;

  tasks.push({
    id: Date.now().toString(),
    title,
    time,
    category,
    completed: false
  });

  taskTitle.value = '';
  saveTasks();
  showToast('Task added to NOAMAN PLAN');
});

taskList.addEventListener('click', e => {
  const btn = e.target.closest('button[data-action]');
  if (!btn) return;
  const id = btn.dataset.id;
  const action = btn.dataset.action;

  if (action === 'toggle') {
    tasks = tasks.map(t => (t.id === id ? { ...t, completed: !t.completed } : t));
    saveTasks();
  } else if (action === 'delete') {
    tasks = tasks.filter(t => t.id !== id);
    saveTasks();
    showToast('Task removed', '🗑');
  }
});

clearCompletedBtn.addEventListener('click', () => {
  const count = tasks.filter(t => t.completed).length;
  if (count === 0) {
    showToast('No completed tasks to clear', '•');
    return;
  }
  tasks = tasks.filter(t => !t.completed);
  saveTasks();
  showToast(`Cleared ${count} completed task${count > 1 ? 's' : ''}`);
});

copyPlanBtn.addEventListener('click', async () => {
  if (tasks.length === 0) {
    showToast('Add tasks first to copy your plan', '•');
    return;
  }

  const sorted = [...tasks].sort((a, b) => a.time.localeCompare(b.time));
  const completedCount = sorted.filter(t => t.completed).length;
  const dateHeader = currentDateText.textContent;

  const lines = [
    `📅 NOAMAN PLAN — ${dateHeader}`,
    `Progress: ${completedCount}/${sorted.length} completed`,
    `────────────────────────`,
    ...sorted.map(t => {
      const check = t.completed ? '✅' : '⬜';
      return `${check} ${formatTime12h(t.time)} [${t.category}] — ${t.title}`;
    })
  ];

  const formattedPlan = lines.join('\n');

  try {
    await navigator.clipboard.writeText(formattedPlan);
  } catch {
    const textarea = document.createElement('textarea');
    textarea.value = formattedPlan;
    document.body.appendChild(textarea);
    textarea.select();
    document.execCommand('copy');
    document.body.removeChild(textarea);
  }

  copyPlanBtn.classList.remove('bg-slate-900', 'hover:bg-slate-800');
  copyPlanBtn.classList.add('bg-emerald-600', 'hover:bg-emerald-700');
  copyBtnText.textContent = 'Copied!';
  showToast('NOAMAN PLAN copied to clipboard!');

  setTimeout(() => {
    copyPlanBtn.classList.remove('bg-emerald-600', 'hover:bg-emerald-700');
    copyPlanBtn.classList.add('bg-slate-900', 'hover:bg-slate-800');
    copyBtnText.textContent = 'Copy Plan';
  }, 2000);
});

document.querySelectorAll('.status-filter').forEach(btn => {
  btn.addEventListener('click', () => {
    statusFilter = btn.dataset.status;
    document.querySelectorAll('.status-filter').forEach(b => {
      b.classList.remove('bg-white', 'text-slate-900', 'shadow-sm');
      b.classList.add('text-slate-600');
    });
    btn.classList.add('bg-white', 'text-slate-900', 'shadow-sm');
    btn.classList.remove('text-slate-600');
    render();
  });
});

document.querySelectorAll('.cat-filter').forEach(btn => {
  btn.addEventListener('click', () => {
    categoryFilter = btn.dataset.cat;
    document.querySelectorAll('.cat-filter').forEach(b => {
      b.classList.remove('bg-slate-800', 'text-white', 'font-semibold');
      b.classList.add('bg-white', 'border', 'border-slate-200', 'text-slate-600', 'font-medium');
    });
    btn.classList.add('bg-slate-800', 'text-white', 'font-semibold');
    btn.classList.remove('bg-white', 'border', 'border-slate-200', 'text-slate-600', 'font-medium');
    render();
  });
});

function parseFirebaseConfig(raw) {
  const trimmed = raw.trim();
  const match = trimmed.match(/\{[\s\S]*\}/);
  if (!match) throw new Error('Paste the { ... } firebaseConfig object.');
  const objStr = match[0];
  try {
    return JSON.parse(objStr);
  } catch {
    const jsonified = objStr
      .replace(/([{,]\s*)([a-zA-Z0-9_]+)\s*:/g, '$1"$2":')
      .replace(/'/g, '"')
      .replace(/,\s*}/g, '}');
    return JSON.parse(jsonified);
  }
}

async function connectFirebase(configObj, roomCode) {
  if (unsubscribeSnapshot) {
    unsubscribeSnapshot();
    unsubscribeSnapshot = null;
  }
  for (const existingApp of getApps()) {
    await deleteApp(existingApp);
  }

  const app = initializeApp(configObj);
  db = getFirestore(app);

  const docRef = doc(db, 'planners', roomCode);
  unsubscribeSnapshot = onSnapshot(
    docRef,
    snapshot => {
      syncDot.classList.remove('bg-amber-400', 'bg-rose-500');
      syncDot.classList.add('bg-emerald-500');
      syncStatusLabel.textContent = `Live Sync (${roomCode})`;
      disconnectSyncBtn.classList.remove('hidden');

      if (snapshot.exists()) {
        const data = snapshot.data();
        if (Array.isArray(data.tasks)) {
          tasks = data.tasks;
          localStorage.setItem(TASKS_KEY, JSON.stringify(tasks));
          render();
        }
      } else if (tasks.length > 0) {
        setDoc(docRef, { tasks, updatedAt: Date.now() });
      }
    },
    err => {
      console.error('Firestore listener error:', err);
      syncDot.classList.remove('bg-emerald-500', 'bg-amber-400');
      syncDot.classList.add('bg-rose-500');
      syncStatusLabel.textContent = 'Sync Error';
    }
  );
}

openSyncModalBtn.addEventListener('click', () => {
  syncErrorMsg.classList.add('hidden');
  const creds = getCredentials();
  settingsUsernameInput.value = creds.username;
  settingsPasswordInput.value = creds.password;
  roomCodeInput.value = localStorage.getItem(ROOM_KEY) || 'noaman-plan';
  firebaseConfigInput.value = localStorage.getItem(CONFIG_KEY) || '';
  syncModal.classList.remove('hidden');
});

saveCredentialsBtn.addEventListener('click', () => {
  const newUser = settingsUsernameInput.value.trim();
  const newPass = settingsPasswordInput.value;
  if (!newUser || !newPass) {
    showToast('Username and password cannot be empty', '!');
    return;
  }
  localStorage.setItem(AUTH_CREDS_KEY, JSON.stringify({ username: newUser, password: newPass }));
  showToast('Login credentials updated!');
});

function closeSyncModal() {
  syncModal.classList.add('hidden');
}

closeSyncModalBtn.addEventListener('click', closeSyncModal);
cancelSyncBtn.addEventListener('click', closeSyncModal);

connectSyncBtn.addEventListener('click', async () => {
  syncErrorMsg.classList.add('hidden');
  const roomCode = roomCodeInput.value.trim().toLowerCase().replace(/[^a-z0-9-_]/g, '');
  const rawConfig = firebaseConfigInput.value;

  if (!roomCode) {
    syncErrorMsg.textContent = 'Please enter a Sync Room Code (e.g., noaman-plan).';
    syncErrorMsg.classList.remove('hidden');
    return;
  }

  try {
    const configObj = parseFirebaseConfig(rawConfig);
    if (!configObj.apiKey || !configObj.projectId) {
      throw new Error('Config must include apiKey and projectId.');
    }

    localStorage.setItem(ROOM_KEY, roomCode);
    localStorage.setItem(CONFIG_KEY, JSON.stringify(configObj, null, 2));

    await connectFirebase(configObj, roomCode);
    closeSyncModal();
    showToast(`Connected to room "${roomCode}"`);
  } catch (err) {
    syncErrorMsg.textContent = err.message || 'Invalid Firebase config format.';
    syncErrorMsg.classList.remove('hidden');
  }
});

disconnectSyncBtn.addEventListener('click', async () => {
  if (unsubscribeSnapshot) unsubscribeSnapshot();
  unsubscribeSnapshot = null;
  db = null;
  localStorage.removeItem(CONFIG_KEY);
  localStorage.removeItem(ROOM_KEY);
  syncDot.classList.remove('bg-emerald-500', 'bg-rose-500');
  syncDot.classList.add('bg-amber-400');
  syncStatusLabel.textContent = 'Local Mode';
  disconnectSyncBtn.classList.add('hidden');
  closeSyncModal();
  showToast('Disconnected from cloud sync', '•');
});

// PWA Install Prompt Handling
let deferredPrompt;
const installBanner = document.getElementById('installBanner');
const installBtn = document.getElementById('installBtn');
const dismissInstallBtn = document.getElementById('dismissInstallBtn');

window.addEventListener('beforeinstallprompt', e => {
  e.preventDefault();
  deferredPrompt = e;
  installBanner.classList.remove('hidden');
});

installBtn.addEventListener('click', async () => {
  if (!deferredPrompt) return;
  deferredPrompt.prompt();
  await deferredPrompt.userChoice;
  deferredPrompt = null;
  installBanner.classList.add('hidden');
});

dismissInstallBtn.addEventListener('click', () => {
  installBanner.classList.add('hidden');
});

// Boot Planner
initHeader();
loadLocalTasks();

const savedConfig = localStorage.getItem(CONFIG_KEY);
const savedRoom = localStorage.getItem(ROOM_KEY);
if (savedConfig && savedRoom) {
  try {
    connectFirebase(JSON.parse(savedConfig), savedRoom);
  } catch (e) {
    console.error('Saved config load failed:', e);
  }
}
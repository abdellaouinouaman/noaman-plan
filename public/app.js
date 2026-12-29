// Firestore data layer. Writes resolve only when the server confirms them, so the
// UI never waits on these promises; it updates from the live snapshots instead.
import {
  collection,
  doc,
  setDoc,
  updateDoc,
  deleteDoc,
  writeBatch,
  onSnapshot,
  serverTimestamp,
  waitForPendingWrites,
  terminate,
  clearIndexedDbPersistence
} from "https://www.gstatic.com/firebasejs/11.1.0/firebase-firestore.js";
import { auth, db } from "./firebase-config.js";
import { guardAuthRoute, logoutUser } from "./auth.js";
import {
  cleanTask,
  cleanHabit,
  cleanNote,
  getDueNotifications,
  planRepeat,
  toIsoDate,
  toggleCheckIn
} from "./core.js";

let listeners = [];
let activeUid = "";

const NOTIFIED_STORAGE_KEY = "noaman_plan_notified_v1";
const MAX_NOTIFIED_KEYS = 200;

function stopListening() {
  listeners.forEach((stop) => stop());
  listeners = [];
}

function userId() {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error("Not authenticated");
  return uid;
}

const col = (name) => collection(db, "users", userId(), name);
const ref = (name, id) => doc(db, "users", userId(), name, id);

const millis = (item) => item.updatedAt?.toMillis?.() ?? item.createdAt?.toMillis?.() ?? Date.now();

function loadNotifiedKeys() {
  try {
    return new Set(JSON.parse(localStorage.getItem(NOTIFIED_STORAGE_KEY) || "[]"));
  } catch {
    return new Set();
  }
}

export function initPlannerApp({ onUserReady, onTasks, onHabits, onNotes, onSync, onError }) {
  guardAuthRoute({
    requireAuth: true,
    onAuthenticated: (user) => {
      if (user.uid === activeUid) return;
      // Another account signed in from a second tab: start clean.
      if (activeUid) {
        stopListening();
        return window.location.reload();
      }
      activeUid = user.uid;
      onUserReady?.(user);

      const state = {};
      const listen = (name, callback) =>
        onSnapshot(
          collection(db, "users", user.uid, name),
          { includeMetadataChanges: true },
          (snapshot) => {
            state[name] = snapshot.metadata;
            const items = snapshot.docs
              .map((d) => ({ id: d.id, ...d.data({ serverTimestamps: "estimate" }) }))
              .sort((a, b) => millis(b) - millis(a));
            callback?.(items);
            const metas = Object.values(state);
            onSync?.({
              pending: metas.some((m) => m.hasPendingWrites),
              fromCache: metas.some((m) => m.fromCache)
            });
          },
          (err) => onError?.(err)
        );

      listeners = [
        listen("tasks", onTasks),
        listen("habits", onHabits),
        listen("notes", onNotes)
      ];
    }
  });
}

export function addTask(input) {
  const task = cleanTask(input);
  if (!task) return Promise.resolve();
  return setDoc(doc(col("tasks")), { ...task, createdAt: serverTimestamp() });
}

export function editTask(id, input) {
  const task = cleanTask(input);
  if (!task) return Promise.resolve();
  delete task.completed; // only the checkbox changes this; another device may have ticked it
  return updateDoc(ref("tasks", id), { ...task, updatedAt: serverTimestamp() });
}

/** Completing a repeating task also creates the next occurrence, exactly once. */
export function toggleTask(task, completed, allTasks) {
  const batch = writeBatch(db);
  const plan = completed && planRepeat(task, allTasks, toIsoDate(new Date()));

  const updateData = {
    completed: Boolean(completed),
    updatedAt: serverTimestamp(),
    ...(plan ? { nextId: plan.id } : {})
  };
  batch.update(ref("tasks", task.id), updateData);

  if (plan?.create) {
    const next = cleanTask({ ...task, dueDate: plan.dueDate, completed: false, nextId: null });
    batch.set(ref("tasks", plan.id), { ...next, seriesId: plan.seriesId, createdAt: serverTimestamp() });
  }
  return batch.commit();
}

export const removeTask = (id) => deleteDoc(ref("tasks", id));
export const removeHabit = (id) => deleteDoc(ref("habits", id));
export const removeNote = (id) => deleteDoc(ref("notes", id));

/** Undo for delete: writes the document back under its original id. */
export function restoreItem(collectionName, item) {
  if (!collectionName || !item?.id) return Promise.resolve();
  const { id, ...data } = item;
  return setDoc(ref(collectionName, id), data);
}

export function addHabit(name) {
  const habit = cleanHabit({ name });
  if (!habit) return Promise.resolve();
  return setDoc(doc(col("habits")), { ...habit, history: [], lastDone: "", best: 0, createdAt: serverTimestamp() });
}

export function renameHabit(id, name) {
  const habit = cleanHabit({ name });
  if (!habit) return Promise.resolve();
  return updateDoc(ref("habits", id), { name: habit.name, updatedAt: serverTimestamp() });
}

export function checkInHabit(habit) {
  return updateDoc(ref("habits", habit.id), {
    ...toggleCheckIn(habit, toIsoDate(new Date())),
    updatedAt: serverTimestamp()
  });
}

export function addNote(input) {
  const note = cleanNote(input);
  if (!note) return Promise.resolve();
  return setDoc(doc(col("notes")), { ...note, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
}

export function editNote(id, input) {
  const note = cleanNote(input);
  if (!note) return Promise.resolve();
  return updateDoc(ref("notes", id), { ...note, updatedAt: serverTimestamp() });
}

export function togglePinNote(note) {
  return updateDoc(ref("notes", note.id), {
    pinned: !Boolean(note.pinned),
    updatedAt: serverTimestamp()
  });
}

/** Watches open dated/timed tasks and triggers browser/in-app alerts once per slot. */
export function startReminderWatcher(getTasks, onAlert) {
  const notified = loadNotifiedKeys();

  const check = () => {
    const due = getDueNotifications(getTasks(), new Date(), notified);
    due.forEach(({ task, key }) => {
      notified.add(key);
      if ("Notification" in window && Notification.permission === "granted") {
        new Notification("NOAMAN PLAN — Mission Due", {
          body: `${task.title} (${task.dueTime})`,
          icon: "icons/icon-192.png"
        });
      }
      onAlert?.(task);
    });
    if (due.length) {
      const trimmed = [...notified].slice(-MAX_NOTIFIED_KEYS);
      notified.clear();
      trimmed.forEach((k) => notified.add(k));
      try {
        localStorage.setItem(NOTIFIED_STORAGE_KEY, JSON.stringify(trimmed));
      } catch (_) {}
    }
  };

  check();
  const timer = setInterval(check, 30_000);
  return () => clearInterval(timer);
}

/** Adds backup items that are not already there. Existing data is never overwritten. */
export function importBackup(backup, existing) {
  const writes = [];
  const collections = [
    ["tasks", cleanTask],
    ["habits", cleanHabit],
    ["notes", cleanNote]
  ];
  for (const [name, clean] of collections) {
    const have = new Set((existing?.[name] || []).map((item) => item.id));
    for (const raw of Array.isArray(backup?.[name]) ? backup[name] : []) {
      const data = clean(raw);
      const id = typeof raw?.id === "string" && /^[\w-]{1,200}$/.test(raw.id) ? raw.id : doc(col(name)).id;
      if (!data || have.has(id)) continue;
      have.add(id);
      writes.push([ref(name, id), { ...data, createdAt: serverTimestamp() }]);
    }
  }
  const commits = [];
  for (let i = 0; i < writes.length; i += 400) {
    const batch = writeBatch(db);
    writes.slice(i, i + 400).forEach(([target, data]) => batch.set(target, data));
    commits.push(batch.commit());
  }
  return { count: writes.length, done: Promise.all(commits) };
}

/** Signs out and removes this account's offline copy from the device. */
export async function logout(confirmLoss) {
  const synced = await Promise.race([
    waitForPendingWrites(db).then(() => true),
    new Promise((resolve) => setTimeout(() => resolve(false), 3000))
  ]);
  if (!synced && !confirmLoss()) return false;
  stopListening();
  activeUid = "";
  await logoutUser(async () => {
    try {
      await terminate(db);
      await clearIndexedDbPersistence(db);
    } catch (err) {
      // Happens when another tab still has the planner open.
      console.warn("Offline copy not cleared:", err);
    }
    try {
      Object.keys(localStorage)
        .filter((key) => key.startsWith("n_net_plan_cache"))
        .forEach((key) => localStorage.removeItem(key));
    } catch (_) {}
  });
  return true;
}
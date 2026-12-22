import {
  collection,
  addDoc,
  doc,
  updateDoc,
  deleteDoc,
  onSnapshot,
  query,
  orderBy,
  serverTimestamp,
  increment
} from "https://www.gstatic.com/firebasejs/11.1.0/firebase-firestore.js";
import { auth, db } from "./firebase-config.js";
import { guardAuthRoute, logoutUser } from "./auth.js";

let unsubscribeTasks = null;
let unsubscribeHabits = null;

function cleanupListeners() {
  if (unsubscribeTasks) {
    unsubscribeTasks();
    unsubscribeTasks = null;
  }
  if (unsubscribeHabits) {
    unsubscribeHabits();
    unsubscribeHabits = null;
  }
}

export function initPlannerApp({ onUserReady, onTasksUpdate, onHabitsUpdate } = {}) {
  const logoutBtn = document.getElementById("logoutBtn");
  if (logoutBtn) {
    logoutBtn.addEventListener("click", async () => {
      cleanupListeners();
      await logoutUser();
    });
  }

  guardAuthRoute({
    requireAuth: true,
    onAuthenticated: (user) => {
      cleanupListeners();

      if (typeof onUserReady === "function") {
        onUserReady(user);
      }

      const tasksRef = collection(db, "users", user.uid, "tasks");
      const tasksQuery = query(tasksRef, orderBy("createdAt", "desc"));
      unsubscribeTasks = onSnapshot(tasksQuery, (snapshot) => {
        const tasks = snapshot.docs.map((d) => ({
          id: d.id,
          ...d.data()
        }));
        if (typeof onTasksUpdate === "function") {
          onTasksUpdate(tasks);
        }
      });

      const habitsRef = collection(db, "users", user.uid, "habits");
      const habitsQuery = query(habitsRef, orderBy("createdAt", "desc"));
      unsubscribeHabits = onSnapshot(habitsQuery, (snapshot) => {
        const habits = snapshot.docs.map((d) => ({
          id: d.id,
          ...d.data()
        }));
        if (typeof onHabitsUpdate === "function") {
          onHabitsUpdate(habits);
        }
      });
    }
  });
}

export async function addTask(title, dueDate = "", dueTime = "") {
  const user = auth.currentUser;
  if (!user) throw new Error("Not authenticated");

  const tasksRef = collection(db, "users", user.uid, "tasks");
  await addDoc(tasksRef, {
    title: title.trim(),
    dueDate: dueDate || "",
    dueTime: dueTime || "",
    completed: false,
    createdAt: serverTimestamp()
  });
}

export async function toggleTask(taskId, completed) {
  const user = auth.currentUser;
  if (!user) throw new Error("Not authenticated");

  const taskRef = doc(db, "users", user.uid, "tasks", taskId);
  await updateDoc(taskRef, {
    completed: Boolean(completed),
    updatedAt: serverTimestamp()
  });
}

export async function removeTask(taskId) {
  const user = auth.currentUser;
  if (!user) throw new Error("Not authenticated");

  const taskRef = doc(db, "users", user.uid, "tasks", taskId);
  await deleteDoc(taskRef);
}

export async function addHabit(name) {
  const user = auth.currentUser;
  if (!user) throw new Error("Not authenticated");

  const habitsRef = collection(db, "users", user.uid, "habits");
  await addDoc(habitsRef, {
    name: name.trim(),
    streak: 0,
    createdAt: serverTimestamp()
  });
}

export async function updateHabit(habitId, nextName) {
  const user = auth.currentUser;
  if (!user) throw new Error("Not authenticated");

  const habitRef = doc(db, "users", user.uid, "habits", habitId);
  await updateDoc(habitRef, {
    name: nextName.trim(),
    updatedAt: serverTimestamp()
  });
}

export async function incrementHabitStreak(habitId) {
  const user = auth.currentUser;
  if (!user) throw new Error("Not authenticated");

  const habitRef = doc(db, "users", user.uid, "habits", habitId);
  await updateDoc(habitRef, {
    streak: increment(1),
    updatedAt: serverTimestamp()
  });
}

export async function removeHabit(habitId) {
  const user = auth.currentUser;
  if (!user) throw new Error("Not authenticated");

  const habitRef = doc(db, "users", user.uid, "habits", habitId);
  await deleteDoc(habitRef);
}
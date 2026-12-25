// Pure logic: no DOM, no Firebase. Covered by tests/core.test.mjs.

export const PRIORITIES = ["normal", "high"];
export const REPEATS = ["none", "daily", "weekly", "monthly"];
export const MAX_TITLE = 500;
export const MAX_NAME = 120;
export const MAX_NOTE_TITLE = 200;
export const MAX_NOTE_BODY = 20000;
const HISTORY_LIMIT = 400;

const pad = (n) => String(n).padStart(2, "0");

export function toIsoDate(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function isIsoDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  return toIsoDate(fromIso(value)) === value;
}

export function isTime(value) {
  return typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

// Noon avoids skipping or repeating a day around clock changes.
export function fromIso(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d, 12);
}

export function addDays(iso, days) {
  const date = fromIso(iso);
  date.setDate(date.getDate() + days);
  return toIsoDate(date);
}

/** Next due date of a repeating task: after its current date, and never in the past. */
export function nextDueDate(dueDate, repeat, today, anchorDay) {
  if (!REPEATS.includes(repeat) || repeat === "none") return "";
  const start = isIsoDate(dueDate) ? dueDate : today;
  if (repeat === "monthly") {
    const base = fromIso(start);
    const day = anchorDay || base.getDate();
    for (let i = 1; ; i++) {
      const lastDay = new Date(base.getFullYear(), base.getMonth() + i + 1, 0).getDate();
      const next = toIsoDate(new Date(base.getFullYear(), base.getMonth() + i, Math.min(day, lastDay), 12));
      if (next >= today) return next;
    }
  }
  const step = repeat === "daily" ? 1 : 7;
  let next = addDays(start, step);
  while (next < today) next = addDays(next, step);
  return next;
}

/* ---------- Habits ----------
   Stored: streak, lastDone ("YYYY-MM-DD"), best, history[], prev (for exact undo).
   Habits from the old app only have `streak`. That number is kept until the first
   check-in under the new rules, so nobody loses progress on upgrade. */

export function habitStatus(habit, today) {
  const streak = Math.max(0, Number(habit.streak) || 0);
  const last = habit.lastDone || "";
  const legacy = !last && !habit.history?.length;
  const alive = legacy || last >= addDays(today, -1);
  const current = alive ? streak : 0;
  return {
    current,
    best: Math.max(Number(habit.best) || 0, streak),
    doneToday: last === today,
    atRisk: current > 0 && last !== today
  };
}

/** Fields to write when today's check-in button is pressed (check or undo). */
export function toggleCheckIn(habit, today) {
  const history = Array.isArray(habit.history) ? habit.history : [];
  if (habit.lastDone === today) {
    let prev = habit.prev;
    if (!prev) {
      // No saved state (for example after a restore): rebuild it from the history.
      const left = Math.max(0, (Number(habit.streak) || 1) - 1);
      const earlier = history.filter((d) => d < today).sort().pop();
      prev = { streak: left, lastDone: earlier || (left ? addDays(today, -1) : ""), best: Number(habit.best) || 0 };
    }
    return {
      streak: prev.streak,
      lastDone: prev.lastDone,
      best: prev.best,
      history: history.filter((d) => d !== today),
      prev: null
    };
  }
  const status = habitStatus(habit, today);
  const streak = status.current + 1;
  return {
    streak,
    lastDone: today,
    best: Math.max(status.best, streak),
    history: [...history.filter((d) => d !== today), today].sort().slice(-HISTORY_LIMIT),
    prev: {
      streak: Number(habit.streak) || 0,
      lastDone: habit.lastDone || "",
      best: Number(habit.best) || 0
    }
  };
}

export function lastSevenDays(habit, today) {
  const done = new Set(habit.history || []);
  return Array.from({ length: 7 }, (_, i) => {
    const date = addDays(today, i - 6);
    return { date, done: done.has(date) };
  });
}

/* ---------- Tasks ---------- */

export function isOverdue(task, today) {
  return !task.completed && Boolean(task.dueDate) && task.dueDate < today;
}

export function compareTasks(a, b) {
  return (
    Number(Boolean(a.completed)) - Number(Boolean(b.completed)) ||
    (a.dueDate || "9999").localeCompare(b.dueDate || "9999") ||
    Number(b.priority === "high") - Number(a.priority === "high") ||
    (a.dueTime || "99").localeCompare(b.dueTime || "99")
  );
}

/** view: today | upcoming | all | done. A picked calendar date overrides the view. */
export function filterTasks(tasks, { view = "all", date = "", search = "", today }) {
  const needle = search.trim().toLocaleLowerCase();
  return tasks
    .filter((t) => {
      if (needle && !String(t.title || "").toLocaleLowerCase().includes(needle)) return false;
      if (date) return t.dueDate === date;
      if (view === "today") return t.dueDate === today || isOverdue(t, today);
      if (view === "upcoming") return !t.completed && t.dueDate > today;
      if (view === "done") return Boolean(t.completed);
      return true;
    })
    .sort(compareTasks);
}

export function completion(tasks) {
  const total = tasks.length;
  const done = tasks.filter((t) => t.completed).length;
  return { total, done, pct: total ? Math.round((done / total) * 100) : 0 };
}

export function buildRecap({ tasks, habits, athlete, scope, now }) {
  const today = toIsoDate(now);
  const { done, total } = completion(tasks);
  const missions = tasks.map(
    (t) => `${t.completed ? "✅" : "⬜"} ${t.title || "Untitled"} (${[t.dueDate, t.dueTime].filter(Boolean).join(" ") || "No date"})`
  );
  const streaks = habits.map((h) => `• ${h.name || "Habit"}: ${habitStatus(h, today).current}d`);
  return [
    `NOAMAN PLAN Recap (${done}/${total} completed)`,
    `Athlete: ${athlete}`,
    `Date & Time: ${today} ${pad(now.getHours())}:${pad(now.getMinutes())}`,
    `Scope: ${scope}`,
    "",
    "Missions:",
    ...(missions.length ? missions : ["None"]),
    "",
    "Habits:",
    ...(streaks.length ? streaks : ["None"])
  ].join("\n");
}

/* ---------- Calendar export ---------- */

const icsText = (s) => String(s).replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");

// RFC 5545: lines are limited to 75 bytes; continuation lines start with a space.
function fold(line) {
  const encoder = new TextEncoder();
  let out = "";
  let size = 0;
  for (const ch of line) {
    const bytes = encoder.encode(ch).length;
    if (size + bytes > 75) {
      out += "\r\n ";
      size = 1;
    }
    out += ch;
    size += bytes;
  }
  return out;
}

/** Open, dated tasks as calendar events. Timed tasks get a 10-minute reminder. */
export function buildIcs(tasks, now) {
  const stamp = now.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const events = tasks
    .filter((t) => !t.completed && isIsoDate(t.dueDate))
    .flatMap((t) => {
      const day = t.dueDate.replace(/-/g, "");
      const timed = isTime(t.dueTime);
      return [
        "BEGIN:VEVENT",
        `UID:${t.id}@noaman-plan`,
        `DTSTAMP:${stamp}`,
        timed ? `DTSTART:${day}T${t.dueTime.replace(":", "")}00` : `DTSTART;VALUE=DATE:${day}`,
        ...(timed ? ["DURATION:PT30M"] : []),
        `SUMMARY:${icsText(t.title || "Mission")}`,
        ...(timed ? ["BEGIN:VALARM", "ACTION:DISPLAY", "DESCRIPTION:Mission reminder", "TRIGGER:-PT10M", "END:VALARM"] : []),
        "END:VEVENT"
      ];
    });
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//NOAMAN PLAN//EN", ...events, "END:VCALENDAR", ""]
    .map(fold)
    .join("\r\n");
}

/* ---------- Input cleaning (forms and backup import) ---------- */

export function cleanTask(raw) {
  const title = String(raw?.title ?? "").trim().slice(0, MAX_TITLE);
  if (!title) return null;
  const dueDate = isIsoDate(raw.dueDate) ? raw.dueDate : "";
  const task = {
    title,
    dueDate,
    dueTime: isTime(raw.dueTime) ? raw.dueTime : "",
    completed: raw.completed === true,
    priority: PRIORITIES.includes(raw.priority) ? raw.priority : "normal",
    repeat: REPEATS.includes(raw.repeat) ? raw.repeat : "none"
  };
  if (task.repeat === "monthly") {
    const anchor = Number(raw.anchorDay);
    task.anchorDay = Number.isInteger(anchor) && anchor >= 1 && anchor <= 31
      ? anchor
      : dueDate ? fromIso(dueDate).getDate() : null;
  }
  for (const key of ["seriesId", "nextId"]) {
    if (typeof raw[key] === "string" && /^[\w-]{1,200}$/.test(raw[key])) task[key] = raw[key];
  }
  return task;
}

/** Which follow-up a completed repeating task needs: its id, date, and whether to create it. */
export function planRepeat(task, allTasks, today) {
  if (!task.repeat || task.repeat === "none") return null;
  const byId = new Map(allTasks.map((t) => [t.id, t]));
  if (task.nextId && byId.has(task.nextId)) return null;
  const seriesId = task.seriesId || task.id;
  let dueDate = nextDueDate(task.dueDate, task.repeat, today, task.anchorDay);
  for (;;) {
    const id = `${seriesId}_${dueDate}`;
    const taken = byId.get(id);
    if (!taken) return { id, seriesId, dueDate, create: true };
    if (id !== task.id && !taken.completed) return { id, seriesId, dueDate, create: false };
    dueDate = nextDueDate(dueDate, task.repeat, addDays(dueDate, 1), task.anchorDay);
  }
}

export function cleanHabit(raw) {
  const name = String(raw?.name ?? "").trim().slice(0, MAX_NAME);
  if (!name) return null;
  const count = (v) => Math.max(0, Math.floor(Number(v) || 0));
  const habit = { name, streak: count(raw.streak) };
  if (Array.isArray(raw.history)) {
    habit.history = raw.history.filter(isIsoDate).sort().slice(-HISTORY_LIMIT);
    habit.lastDone = isIsoDate(raw.lastDone) ? raw.lastDone : "";
    habit.best = count(raw.best);
  }
  return habit;
}

/* ---------- Notes & reminders ---------- */

export function cleanNote(raw) {
  const title = String(raw?.title ?? "").trim().slice(0, MAX_NOTE_TITLE);
  const body = String(raw?.body ?? "").slice(0, MAX_NOTE_BODY);
  if (!title && !body.trim()) return null;
  return {
    title: title || "Untitled Note",
    body,
    pinned: raw?.pinned === true,
    category: String(raw?.category ?? "General").trim().slice(0, 40) || "General"
  };
}

export function getDueNotifications(tasks, now, notifiedKeys = new Set()) {
  const today = toIsoDate(now);
  const currentTime = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
  return (tasks || [])
    .filter((t) => !t.completed && t.dueDate === today && t.dueTime === currentTime)
    .map((t) => ({ task: t, key: `${t.id}_${t.dueDate}_${t.dueTime}` }))
    .filter(({ key }) => !notifiedKeys.has(key));
}
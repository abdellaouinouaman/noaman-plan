import * as data from "./app.js";
import {
  toIsoDate,
  fromIso,
  addDays,
  isOverdue,
  filterTasks,
  completion,
  habitStatus,
  lastSevenDays,
  buildRecap,
  buildIcs
} from "./core.js";

const $ = (id) => document.getElementById(id);

const TIMETABLE_HOURS = Array.from({ length: 18 }, (_, i) => `${String(i + 6).padStart(2, "0")}:00`);

const state = {
  tasks: [],
  habits: [],
  notes: [],
  athlete: "Athlete",
  view: "today",
  date: "",
  search: "",
  noteSearch: "",
  editing: "",
  editingNoteId: "",
  today: toIsoDate(new Date()),
  loaded: { tasks: false, habits: false, notes: false },
  pending: false,
  fromCache: true,
  failed: false
};
let month = fromIso(state.today);
month.setDate(1);
let stopReminderWatcher = null;

/* ---------- Helpers ---------- */

function el(tag, props = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
    else if (key in node && key !== "list") node[key] = value;
    else node.setAttribute(key, value);
  }
  node.append(...children.filter(Boolean));
  return node;
}

let toastTimer;
function toast(message, action) {
  const box = $("toast");
  if (!box) return;
  box.replaceChildren(el("span", { textContent: message }));
  if (action) {
    box.append(el("button", {
      type: "button",
      className: "toast-action",
      textContent: action.label,
      onclick: () => {
        box.classList.remove("show");
        action.run();
      }
    }));
  }
  box.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => box.classList.remove("show"), action ? 6000 : 2500);
}

function fail(err) {
  console.error(err);
  toast(err?.code === "permission-denied"
    ? "Permission denied. Check that firestore.rules is deployed."
    : "That change could not be saved.");
}

// Fire and forget: the live snapshot already shows the change.
function save(write) {
  try {
    write().catch(fail);
  } catch (err) {
    fail(err);
  }
}

function dayLabel(iso) {
  if (iso === state.today) return "Today";
  if (iso === addDays(state.today, 1)) return "Tomorrow";
  if (iso === addDays(state.today, -1)) return "Yesterday";
  const sameYear = iso.slice(0, 4) === state.today.slice(0, 4);
  return fromIso(iso).toLocaleDateString("en-US", {
    weekday: "short", month: "short", day: "numeric", ...(sameYear ? {} : { year: "numeric" })
  });
}

// Rebuilding a list drops keyboard focus; put it back on the same control.
function keepFocus(container, render) {
  if (!container) return;
  const key = container.contains(document.activeElement) ? document.activeElement.dataset.key : "";
  render();
  if (key) container.querySelector(`[data-key="${CSS.escape(key)}"]`)?.focus();
}

/* ---------- Rendering ---------- */

const visibleTasks = () => filterTasks(state.tasks, state);

function renderStats() {
  const todays = completion(filterTasks(state.tasks, { view: "today", today: state.today }));
  if ($("completionPct")) $("completionPct").textContent = `${todays.pct}%`;
  if ($("completionBar")) $("completionBar").style.width = `${todays.pct}%`;
  if ($("taskCountLabel")) {
    $("taskCountLabel").textContent = todays.total ? `${todays.done} / ${todays.total} missions` : "Nothing due";
  }

  const overdue = state.tasks.filter((t) => isOverdue(t, state.today)).length;
  if ($("overdueCount")) {
    $("overdueCount").textContent = overdue;
    $("overdueCount").classList.toggle("alert", overdue > 0);
  }

  const checked = state.habits.filter((h) => habitStatus(h, state.today).doneToday).length;
  if ($("habitCountLabel")) $("habitCountLabel").textContent = `${checked}/${state.habits.length}`;
}

function renderSync() {
  const labelEl = $("syncStatusLabel");
  if (!labelEl) return;
  const [label, tone] = state.failed ? ["ERROR", "bad"]
    : !navigator.onLine ? ["OFFLINE", "warn"]
    : state.pending ? ["SAVING", "warn"]
    : state.fromCache ? ["CONNECTING", "warn"]
    : ["SYNCED", "good"];
  labelEl.textContent = label;
  labelEl.dataset.tone = tone;
  renderNotifyButton();
}

function renderNotifyButton() {
  const btn = $("enableNotifyBtn");
  if (!btn) return;
  if (!("Notification" in window)) {
    btn.textContent = "Alerts: In-App";
    btn.disabled = true;
    return;
  }
  btn.disabled = false;
  if (Notification.permission === "granted") btn.textContent = "Alerts: ON";
  else if (Notification.permission === "denied") btn.textContent = "Alerts: Blocked";
  else btn.textContent = "Enable Alerts";
}

function taskRow(task) {
  if (state.editing === task.id) return editRow(task);
  const late = isOverdue(task, state.today);
  const meta = [
    task.dueDate && el("span", { className: `chip${late ? " late" : ""}`, textContent: `${late ? "Overdue · " : ""}${dayLabel(task.dueDate)}` }),
    task.dueTime && el("span", { className: "chip", textContent: task.dueTime }),
    task.repeat && task.repeat !== "none" && el("span", { className: "chip", textContent: `↻ ${task.repeat}` }),
    task.priority === "high" && el("span", { className: "chip hot", textContent: "High" })
  ];
  return el("li", { className: `item task${task.completed ? " done" : ""}${task.priority === "high" ? " high" : ""}` }, [
    el("input", {
      type: "checkbox",
      checked: Boolean(task.completed),
      "data-key": `check-${task.id}`,
      "aria-label": `Complete ${task.title}`,
      onchange: (e) => save(() => data.toggleTask(task, e.target.checked, state.tasks))
    }),
    el("div", { className: "item-main" }, [
      el("div", { className: "item-title", textContent: task.title || "" }),
      el("div", { className: "chips" }, meta)
    ]),
    el("div", { className: "item-actions" }, [
      el("button", {
        type: "button",
        className: "mini",
        textContent: "Edit",
        "data-key": `edit-${task.id}`,
        onclick: () => {
          state.editing = task.id;
          draft = null;
          renderTasks();
          $("tasksList")?.querySelector(".edit input")?.focus();
        }
      }),
      el("button", {
        type: "button",
        className: "mini danger",
        textContent: "Delete",
        "data-key": `del-${task.id}`,
        onclick: () => {
          const copy = { ...task };
          save(() => data.removeTask(task.id));
          toast("Mission deleted", { label: "Undo", run: () => save(() => data.restoreItem("tasks", copy)) });
        }
      })
    ])
  ]);
}

function select(name, value, options) {
  const node = el("select", { name, "aria-label": name }, options.map(([v, label]) => el("option", { value: v, textContent: label })));
  node.value = value;
  return node;
}

const REPEAT_OPTIONS = [["none", "Once"], ["daily", "Daily"], ["weekly", "Weekly"], ["monthly", "Monthly"]];
const PRIORITY_OPTIONS = [["normal", "Normal"], ["high", "High"]];

// The open form is kept between renders so typed text survives syncs and filtering.
let draft = null;

function editRow(task) {
  if (draft?.id === task.id) return draft.row;
  const close = () => {
    state.editing = "";
    draft = null;
    renderTasks();
  };
  const form = el("form", {
    className: "edit",
    onsubmit: (e) => {
      e.preventDefault();
      const input = Object.fromEntries(new FormData(form));
      if (!String(input.title || "").trim()) return;
      const latest = state.tasks.find((t) => t.id === task.id) || task;
      const sameDay = input.dueDate === latest.dueDate;
      save(() => data.editTask(task.id, {
        ...input,
        anchorDay: sameDay ? latest.anchorDay : null,
        seriesId: latest.seriesId,
        nextId: latest.nextId
      }));
      close();
    },
    onkeydown: (e) => {
      if (e.key === "Escape") close();
    }
  }, [
    el("input", { name: "title", value: task.title || "", required: true, maxLength: 500, "aria-label": "Title", className: "wide" }),
    el("input", { name: "dueDate", type: "date", value: task.dueDate || "", "aria-label": "Date" }),
    el("input", { name: "dueTime", type: "time", value: task.dueTime || "", "aria-label": "Time" }),
    select("repeat", task.repeat || "none", REPEAT_OPTIONS),
    select("priority", task.priority || "normal", PRIORITY_OPTIONS),
    el("button", { type: "submit", className: "sport-btn", textContent: "Save" }),
    el("button", { type: "button", className: "ghost", textContent: "Cancel", onclick: close })
  ]);
  draft = { id: task.id, row: el("li", { className: "item" }, [form]) };
  return draft.row;
}

const EMPTY = {
  today: "Nothing due today. Add a mission or enjoy the rest day.",
  upcoming: "Nothing scheduled ahead.",
  all: "No missions yet. Add your first one above.",
  done: "Nothing completed yet."
};

function renderTasks() {
  const list = $("tasksList");
  if (!list) return;
  // A sync must not wipe what is being typed into the edit form.
  if (state.editing && list.querySelector(".edit")?.contains(document.activeElement)
    && state.tasks.some((t) => t.id === state.editing)) return;

  if ($("selectedDateLabel")) $("selectedDateLabel").textContent = state.date ? `Showing ${dayLabel(state.date)}` : "";
  if ($("clearDateFilterBtn")) $("clearDateFilterBtn").hidden = !state.date;
  for (const tab of $("viewTabs")?.children || []) {
    tab.setAttribute("aria-pressed", String(!state.date && tab.dataset.view === state.view));
  }
  const tasks = visibleTasks();
  keepFocus(list, () => {
    if (!state.loaded.tasks) list.replaceChildren(el("li", { className: "empty", textContent: "Loading missions…" }));
    else if (!tasks.length) {
      const text = state.search ? "No missions match your search." : state.date ? "Nothing on this day." : EMPTY[state.view];
      list.replaceChildren(el("li", { className: "empty", textContent: text }));
    } else list.replaceChildren(...tasks.map(taskRow));
  });
}

function renderTimetable() {
  const grid = $("timetableGrid");
  if (!grid) return;
  const targetDate = state.date || state.today;
  if ($("timetableDateLabel")) $("timetableDateLabel").textContent = dayLabel(targetDate);

  const byHour = new Map();
  for (const task of state.tasks) {
    if (!task.dueTime || task.dueDate !== targetDate) continue;
    const hourKey = `${task.dueTime.slice(0, 2)}:00`;
    const bucket = byHour.get(hourKey) || [];
    bucket.push(task);
    byHour.set(hourKey, bucket);
  }

  const rows = TIMETABLE_HOURS.map((slot) => {
    const items = byHour.get(slot) || [];
    return el("div", { className: "slot-row" }, [
      el("span", { className: "slot-time", textContent: slot }),
      el("div", { className: "slot-missions" }, items.length
        ? items.map((t) => el("span", { className: `chip${t.completed ? " done" : ""}`, textContent: `${t.dueTime} · ${t.title}` }))
        : [el("button", {
            type: "button",
            className: "mini ghost",
            textContent: "+ Block",
            onclick: () => {
              if ($("taskDateInput")) $("taskDateInput").value = targetDate;
              if ($("taskTimeInput")) $("taskTimeInput").value = slot;
              $("taskTitleInput")?.focus();
            }
          })])
    ]);
  });
  grid.replaceChildren(...rows);
}

function renderCalendar() {
  const grid = $("calendarGrid");
  if (!grid) return;
  const year = month.getFullYear();
  const m = month.getMonth();
  if ($("calendarMonthLabel")) {
    $("calendarMonthLabel").textContent = month.toLocaleDateString("en-US", { month: "long", year: "numeric" });
  }
  const open = new Set(state.tasks.filter((t) => !t.completed && t.dueDate).map((t) => t.dueDate));

  const cells = Array.from({ length: (new Date(year, m, 1).getDay() + 6) % 7 }, () => el("span"));
  const days = new Date(year, m + 1, 0).getDate();
  for (let day = 1; day <= days; day++) {
    const iso = toIsoDate(new Date(year, m, day, 12));
    const classes = ["day"];
    if (iso === state.today) classes.push("today");
    if (open.has(iso)) classes.push(iso < state.today ? "has late" : "has");
    cells.push(el("button", {
      type: "button",
      className: classes.join(" "),
      textContent: day,
      "data-key": iso,
      "aria-pressed": String(state.date === iso),
      "aria-label": `${fromIso(iso).toDateString()}${open.has(iso) ? ", has open missions" : ""}`,
      onclick: () => {
        state.date = state.date === iso ? "" : iso;
        state.editing = "";
        if ($("taskDateInput")) $("taskDateInput").value = state.date;
        renderCalendar();
        renderTasks();
        renderTimetable();
      }
    }));
  }
  keepFocus(grid, () => grid.replaceChildren(...cells));
}

function habitRow(habit) {
  const status = habitStatus(habit, state.today);
  return el("li", { className: `item habit${status.doneToday ? " done" : ""}` }, [
    el("button", {
      type: "button",
      className: "check",
      textContent: status.doneToday ? "✓" : "",
      "data-key": `check-${habit.id}`,
      "aria-pressed": String(status.doneToday),
      "aria-label": `Check in ${habit.name} for today`,
      onclick: () => save(() => data.checkInHabit(habit))
    }),
    el("div", { className: "item-main" }, [
      el("div", { className: "item-title", textContent: habit.name || "" }),
      el("div", { className: "streak", textContent: `${status.current}d streak · best ${status.best}d${status.atRisk ? " · check in today" : ""}` }),
      el("div", { className: "week", "aria-hidden": "true" }, lastSevenDays(habit, state.today).map((d) =>
        el("i", { className: d.done ? "on" : "", title: d.date })))
    ]),
    el("div", { className: "item-actions" }, [
      el("button", {
        type: "button",
        className: "mini",
        textContent: "Edit",
        "data-key": `edit-${habit.id}`,
        onclick: () => {
          const name = window.prompt("Edit habit name:", habit.name || "");
          if (name?.trim() && name.trim() !== habit.name) save(() => data.renameHabit(habit.id, name));
        }
      }),
      el("button", {
        type: "button",
        className: "mini danger",
        textContent: "Delete",
        "data-key": `del-${habit.id}`,
        onclick: () => {
          const copy = { ...habit };
          save(() => data.removeHabit(habit.id));
          toast("Habit deleted", { label: "Undo", run: () => save(() => data.restoreItem("habits", copy)) });
        }
      })
    ])
  ]);
}

function renderHabits() {
  const list = $("habitsList");
  if (!list) return;
  keepFocus(list, () => {
    if (!state.loaded.habits) list.replaceChildren(el("li", { className: "empty", textContent: "Loading habits…" }));
    else if (!state.habits.length) list.replaceChildren(el("li", { className: "empty", textContent: "No habits tracked yet." }));
    else list.replaceChildren(...state.habits.map(habitRow));
  });
}

function noteRow(note) {
  return el("li", { className: `item note${note.pinned ? " pinned" : ""}` }, [
    el("div", { className: "item-main" }, [
      el("div", { className: "item-title", textContent: `${note.pinned ? "📌 " : ""}${note.title || "Untitled Note"}` }),
      el("div", { className: "chips" }, [
        el("span", { className: "chip", textContent: note.category || "General" })
      ]),
      note.body ? el("p", { className: "note-body", textContent: note.body }) : null
    ]),
    el("div", { className: "item-actions" }, [
      el("button", {
        type: "button",
        className: "mini",
        textContent: note.pinned ? "Unpin" : "Pin",
        "data-key": `pin-note-${note.id}`,
        onclick: () => save(() => data.togglePinNote(note))
      }),
      el("button", {
        type: "button",
        className: "mini",
        textContent: "Edit",
        "data-key": `edit-note-${note.id}`,
        onclick: () => {
          state.editingNoteId = note.id;
          if ($("noteTitleInput")) $("noteTitleInput").value = note.title || "";
          if ($("noteCategoryInput")) $("noteCategoryInput").value = note.category || "General";
          if ($("noteBodyInput")) $("noteBodyInput").value = note.body || "";
          if ($("notePinnedInput")) $("notePinnedInput").checked = Boolean(note.pinned);
          if ($("noteSubmitBtn")) $("noteSubmitBtn").textContent = "Update Note";
          $("noteTitleInput")?.focus();
        }
      }),
      el("button", {
        type: "button",
        className: "mini danger",
        textContent: "Delete",
        "data-key": `del-note-${note.id}`,
        onclick: () => {
          const copy = { ...note };
          save(() => data.removeNote(note.id));
          toast("Note deleted", { label: "Undo", run: () => save(() => data.restoreItem("notes", copy)) });
        }
      })
    ])
  ]);
}

function renderNotes() {
  const list = $("notesList");
  if (!list) return;
  const needle = state.noteSearch.trim().toLocaleLowerCase();
  const filtered = state.notes
    .filter((n) => !needle
      || String(n.title || "").toLocaleLowerCase().includes(needle)
      || String(n.body || "").toLocaleLowerCase().includes(needle)
      || String(n.category || "").toLocaleLowerCase().includes(needle))
    .sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)));

  keepFocus(list, () => {
    if (!state.loaded.notes) list.replaceChildren(el("li", { className: "empty", textContent: "Loading notes…" }));
    else if (!filtered.length) list.replaceChildren(el("li", { className: "empty", textContent: "No notes yet." }));
    else list.replaceChildren(...filtered.map(noteRow));
  });
}

function renderAll() {
  renderStats();
  renderTasks();
  renderTimetable();
  renderCalendar();
  renderHabits();
  renderNotes();
  renderSync();
}

/* ---------- Sharing and backup ---------- */

function recap() {
  return buildRecap({
    tasks: visibleTasks(),
    habits: state.habits,
    athlete: state.athlete,
    scope: state.date || { today: "Today", upcoming: "Upcoming", all: "All missions", done: "Completed" }[state.view],
    now: new Date()
  });
}

function download(filename, type, content) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = el("a", { href: url, download: filename });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

$("copyPlanBtn")?.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(recap());
    toast("Plan copied");
  } catch (_) {
    toast("Could not copy. Allow clipboard access and retry.");
  }
});

$("whatsappShareBtn")?.addEventListener("click", () => {
  window.open(`https://wa.me/?text=${encodeURIComponent(recap())}`, "_blank", "noopener,noreferrer");
});

function fillReport() {
  if ($("printReport")) $("printReport").textContent = recap();
}
window.addEventListener("beforeprint", fillReport);
$("downloadPdfBtn")?.addEventListener("click", () => {
  fillReport();
  window.print();
});

$("icsBtn")?.addEventListener("click", () => {
  const ics = buildIcs(state.tasks, new Date());
  if (!ics.includes("BEGIN:VEVENT")) return toast("No open, dated missions to export.");
  download(`noaman-plan-${state.today}.ics`, "text/calendar", ics);
});

const ready = () => state.loaded.tasks && state.loaded.habits && !state.fromCache && navigator.onLine;

$("backupBtn")?.addEventListener("click", () => {
  if (!ready()) return toast("Connect and wait for SYNCED, then try again.");
  const body = {
    app: "noaman-plan",
    version: 2,
    exportedAt: new Date().toISOString(),
    tasks: state.tasks,
    habits: state.habits,
    notes: state.notes
  };
  download(`noaman-plan-backup-${state.today}.json`, "application/json", JSON.stringify(body, null, 2));
});

$("restoreBtn")?.addEventListener("click", () => $("restoreInput")?.click());
$("restoreInput")?.addEventListener("change", async (e) => {
  const file = e.target.files?.[0];
  e.target.value = "";
  if (!file) return;
  if (!ready()) return toast("Connect and wait for SYNCED, then try again.");
  try {
    const backup = JSON.parse(await file.text());
    if (backup?.app !== "noaman-plan") throw new Error("Not a backup file");
    const { count, done } = data.importBackup(backup, state);
    done.catch(fail);
    toast(count ? `Restored ${count} item${count === 1 ? "" : "s"}` : "Everything in that backup is already here.");
  } catch (err) {
    console.error(err);
    toast("That file is not a NOAMAN PLAN backup.");
  }
});

$("logoutBtn")?.addEventListener("click", async () => {
  const btn = $("logoutBtn");
  if (btn) btn.disabled = true;
  try {
    stopReminderWatcher?.();
    stopReminderWatcher = null;
    const left = await data.logout(() => window.confirm("Some changes have not synced and will be lost. Log out anyway?"));
    if (!left && btn) btn.disabled = false;
  } catch (err) {
    fail(err);
    if (btn) btn.disabled = false;
  }
});

/* ---------- Forms and navigation ---------- */

$("enableNotifyBtn")?.addEventListener("click", async () => {
  if (!("Notification" in window)) return;
  const permission = await Notification.requestPermission();
  renderNotifyButton();
  toast(permission === "granted" ? "Browser alerts enabled" : "Browser alerts not enabled");
});

$("taskForm")?.addEventListener("submit", (e) => {
  e.preventDefault();
  const title = $("taskTitleInput")?.value.trim() || "";
  if (!title) return;
  const repeat = $("taskRepeatInput")?.value || "none";
  const dueTime = $("taskTimeInput")?.value || "";
  let dueDate = $("taskDateInput")?.value || "";
  if (!dueDate && (state.view === "today" || repeat !== "none" || dueTime)) dueDate = state.today;
  const task = {
    title,
    dueDate,
    dueTime,
    repeat,
    priority: $("taskPriorityInput")?.value || "normal"
  };
  save(() => data.addTask(task));
  if (!filterTasks([task], state).length) toast(dueDate ? `Added for ${dayLabel(dueDate)}` : "Added with no date. See All.");
  if ($("taskTitleInput")) $("taskTitleInput").value = "";
  if ($("taskTimeInput")) $("taskTimeInput").value = "";
  if ($("taskRepeatInput")) $("taskRepeatInput").value = "none";
  if ($("taskPriorityInput")) $("taskPriorityInput").value = "normal";
  if ($("taskDateInput")) $("taskDateInput").value = state.date;
});

$("habitForm")?.addEventListener("submit", (e) => {
  e.preventDefault();
  const name = $("habitNameInput")?.value.trim() || "";
  if (!name) return;
  save(() => data.addHabit(name));
  if ($("habitNameInput")) $("habitNameInput").value = "";
});

$("noteForm")?.addEventListener("submit", (e) => {
  e.preventDefault();
  const payload = {
    title: $("noteTitleInput")?.value || "",
    category: $("noteCategoryInput")?.value || "General",
    body: $("noteBodyInput")?.value || "",
    pinned: Boolean($("notePinnedInput")?.checked)
  };
  if (!payload.title.trim() && !payload.body.trim()) return;
  if (state.editingNoteId) {
    const id = state.editingNoteId;
    save(() => data.editNote(id, payload));
    state.editingNoteId = "";
    if ($("noteSubmitBtn")) $("noteSubmitBtn").textContent = "Save Note";
  } else {
    save(() => data.addNote(payload));
  }
  $("noteForm").reset();
});

$("noteSearchInput")?.addEventListener("input", (e) => {
  state.noteSearch = e.target.value;
  renderNotes();
});

$("viewTabs")?.addEventListener("click", (e) => {
  const tab = e.target.closest("[data-view]");
  const view = tab?.dataset.view;
  if (!view) return;
  state.view = view;
  state.date = "";
  state.editing = "";
  if ($("taskDateInput")) $("taskDateInput").value = "";
  renderCalendar();
  renderTasks();
  renderTimetable();
});

$("searchInput")?.addEventListener("input", (e) => {
  state.search = e.target.value;
  renderTasks();
});

$("clearDateFilterBtn")?.addEventListener("click", () => {
  state.date = "";
  if ($("taskDateInput")) $("taskDateInput").value = "";
  renderCalendar();
  renderTasks();
  renderTimetable();
});

function shiftMonth(step) {
  month = new Date(month.getFullYear(), month.getMonth() + step, 1, 12);
  renderCalendar();
}
$("prevMonthBtn")?.addEventListener("click", () => shiftMonth(-1));
$("nextMonthBtn")?.addEventListener("click", () => shiftMonth(1));

// N = new mission, / = search.
document.addEventListener("keydown", (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey || e.target.closest("input, select, textarea")) return;
  const target = e.key === "n" ? $("taskTitleInput") : e.key === "/" ? $("searchInput") : null;
  if (!target) return;
  e.preventDefault();
  target.focus();
});

window.addEventListener("online", renderSync);
window.addEventListener("offline", renderSync);

function checkDay() {
  const today = toIsoDate(new Date());
  if (today === state.today) return;
  state.today = today;
  renderAll();
}
setInterval(checkDay, 30000);
document.addEventListener("visibilitychange", checkDay);

renderAll();

data.initPlannerApp({
  onUserReady: (user) => {
    state.athlete = user.displayName || user.email?.split("@")[0] || "Athlete";
    if ($("userBadge")) $("userBadge").textContent = state.athlete;
    stopReminderWatcher?.();
    stopReminderWatcher = data.startReminderWatcher(
      () => state.tasks,
      (task) => toast(`Reminder: ${task.title} (${task.dueTime})`)
    );
  },
  onTasks: (tasks) => {
    state.tasks = tasks;
    state.loaded.tasks = true;
    renderStats();
    renderTasks();
    renderTimetable();
    renderCalendar();
  },
  onHabits: (habits) => {
    state.habits = habits;
    state.loaded.habits = true;
    renderStats();
    renderHabits();
  },
  onNotes: (notes) => {
    state.notes = notes;
    state.loaded.notes = true;
    renderNotes();
  },
  onSync: ({ pending, fromCache }) => {
    Object.assign(state, { pending, fromCache });
    renderSync();
  },
  onError: (err) => {
    state.failed = true;
    renderSync();
    fail(err);
  }
});

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(console.warn);
  });
}
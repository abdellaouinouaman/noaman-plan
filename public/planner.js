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

const state = {
  tasks: [],
  habits: [],
  athlete: "Athlete",
  view: "today",
  date: "",
  search: "",
  editing: "",
  today: toIsoDate(new Date()),
  loaded: { tasks: false, habits: false },
  pending: false,
  fromCache: true,
  failed: false
};
let month = fromIso(state.today);
month.setDate(1);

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
  box.replaceChildren(el("span", { textContent: message }));
  if (action) {
    box.append(el("button", { type: "button", className: "toast-action", textContent: action.label, onclick: () => {
      box.classList.remove("show");
      action.run();
    } }));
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
  const key = container.contains(document.activeElement) ? document.activeElement.dataset.key : "";
  render();
  if (key) container.querySelector(`[data-key="${CSS.escape(key)}"]`)?.focus();
}

/* ---------- Rendering ---------- */

const visibleTasks = () => filterTasks(state.tasks, state);

function renderStats() {
  const todays = completion(filterTasks(state.tasks, { view: "today", today: state.today }));
  $("completionPct").textContent = `${todays.pct}%`;
  $("completionBar").style.width = `${todays.pct}%`;
  $("taskCountLabel").textContent = todays.total ? `${todays.done} / ${todays.total} missions` : "Nothing due";

  const overdue = state.tasks.filter((t) => isOverdue(t, state.today)).length;
  $("overdueCount").textContent = overdue;
  $("overdueCount").classList.toggle("alert", overdue > 0);

  const checked = state.habits.filter((h) => habitStatus(h, state.today).doneToday).length;
  $("habitCountLabel").textContent = `${checked}/${state.habits.length}`;
}

function renderSync() {
  const [label, tone] = state.failed ? ["ERROR", "bad"]
    : !navigator.onLine ? ["OFFLINE", "warn"]
    : state.pending ? ["SAVING", "warn"]
    : state.fromCache ? ["CONNECTING", "warn"]
    : ["SYNCED", "good"];
  $("syncStatusLabel").textContent = label;
  $("syncStatusLabel").dataset.tone = tone;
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
      el("button", { type: "button", className: "mini", textContent: "Edit", "data-key": `edit-${task.id}`, onclick: () => {
        state.editing = task.id;
        draft = null;
        renderTasks();
        $("tasksList").querySelector(".edit input")?.focus();
      } }),
      el("button", { type: "button", className: "mini danger", textContent: "Delete", "data-key": `del-${task.id}`, onclick: () => {
        const copy = { ...task };
        save(() => data.removeTask(task.id));
        toast("Mission deleted", { label: "Undo", run: () => save(() => data.restoreItem("tasks", copy)) });
      } })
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
  const form = el("form", { className: "edit", onsubmit: (e) => {
    e.preventDefault();
    const input = Object.fromEntries(new FormData(form));
    if (!input.title.trim()) return;
    const latest = state.tasks.find((t) => t.id === task.id) || task;
    const sameDay = input.dueDate === latest.dueDate;
    save(() => data.editTask(task.id, { ...input, anchorDay: sameDay ? latest.anchorDay : null, seriesId: latest.seriesId, nextId: latest.nextId }));
    close();
  }, onkeydown: (e) => e.key === "Escape" && close() }, [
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
  // A sync must not wipe what is being typed into the edit form.
  if (state.editing && list.querySelector(".edit")?.contains(document.activeElement)
    && state.tasks.some((t) => t.id === state.editing)) return;

  $("selectedDateLabel").textContent = state.date ? `Showing ${dayLabel(state.date)}` : "";
  $("clearDateFilterBtn").hidden = !state.date;
  for (const tab of $("viewTabs").children) {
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

function renderCalendar() {
  const year = month.getFullYear();
  const m = month.getMonth();
  $("calendarMonthLabel").textContent = month.toLocaleDateString("en-US", { month: "long", year: "numeric" });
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
        $("taskDateInput").value = state.date;
        renderCalendar();
        renderTasks();
      }
    }));
  }
  keepFocus($("calendarGrid"), () => $("calendarGrid").replaceChildren(...cells));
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
      el("button", { type: "button", className: "mini", textContent: "Edit", "data-key": `edit-${habit.id}`, onclick: () => {
        const name = window.prompt("Edit habit name:", habit.name || "");
        if (name?.trim() && name.trim() !== habit.name) save(() => data.renameHabit(habit.id, name));
      } }),
      el("button", { type: "button", className: "mini danger", textContent: "Delete", "data-key": `del-${habit.id}`, onclick: () => {
        const copy = { ...habit };
        save(() => data.removeHabit(habit.id));
        toast("Habit deleted", { label: "Undo", run: () => save(() => data.restoreItem("habits", copy)) });
      } })
    ])
  ]);
}

function renderHabits() {
  const list = $("habitsList");
  keepFocus(list, () => {
    if (!state.loaded.habits) list.replaceChildren(el("li", { className: "empty", textContent: "Loading habits…" }));
    else if (!state.habits.length) list.replaceChildren(el("li", { className: "empty", textContent: "No habits tracked yet." }));
    else list.replaceChildren(...state.habits.map(habitRow));
  });
}

function renderAll() {
  renderStats();
  renderTasks();
  renderCalendar();
  renderHabits();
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
  el("a", { href: url, download: filename }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

$("copyPlanBtn").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(recap());
    toast("Plan copied");
  } catch (_) {
    toast("Could not copy. Allow clipboard access and retry.");
  }
});

$("whatsappShareBtn").addEventListener("click", () => {
  window.open(`https://wa.me/?text=${encodeURIComponent(recap())}`, "_blank", "noopener,noreferrer");
});

// Prints this page with the print stylesheet, so no popup window is needed.
function fillReport() {
  $("printReport").textContent = recap();
}
window.addEventListener("beforeprint", fillReport);
$("downloadPdfBtn").addEventListener("click", () => {
  fillReport();
  window.print();
});

$("icsBtn").addEventListener("click", () => {
  const ics = buildIcs(state.tasks, new Date());
  if (!ics.includes("BEGIN:VEVENT")) return toast("No open, dated missions to export.");
  download(`noaman-plan-${state.today}.ics`, "text/calendar", ics);
});

// Backup and restore need the server's copy; a partial offline copy could overwrite newer data.
const ready = () => state.loaded.tasks && state.loaded.habits && !state.fromCache && navigator.onLine;

$("backupBtn").addEventListener("click", () => {
  if (!ready()) return toast("Connect and wait for SYNCED, then try again.");
  const body = { app: "noaman-plan", version: 1, exportedAt: new Date().toISOString(), tasks: state.tasks, habits: state.habits };
  download(`noaman-plan-backup-${state.today}.json`, "application/json", JSON.stringify(body, null, 2));
});

$("restoreBtn").addEventListener("click", () => $("restoreInput").click());
$("restoreInput").addEventListener("change", async (e) => {
  const file = e.target.files[0];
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

$("logoutBtn").addEventListener("click", async () => {
  $("logoutBtn").disabled = true;
  try {
    const left = await data.logout(() => window.confirm("Some changes have not synced and will be lost. Log out anyway?"));
    if (!left) $("logoutBtn").disabled = false;
  } catch (err) {
    fail(err);
    $("logoutBtn").disabled = false;
  }
});

/* ---------- Forms and navigation ---------- */

$("taskForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const title = $("taskTitleInput").value.trim();
  if (!title) return;
  const repeat = $("taskRepeatInput").value;
  let dueDate = $("taskDateInput").value;
  if (!dueDate && (state.view === "today" || repeat !== "none" || $("taskTimeInput").value)) dueDate = state.today;
  const task = { title, dueDate, dueTime: $("taskTimeInput").value, repeat, priority: $("taskPriorityInput").value };
  save(() => data.addTask(task));
  // Say where the mission went if the current list will not show it.
  if (!filterTasks([task], state).length) toast(dueDate ? `Added for ${dayLabel(dueDate)}` : "Added with no date. See All.");
  $("taskTitleInput").value = "";
  $("taskTimeInput").value = "";
  $("taskRepeatInput").value = "none";
  $("taskPriorityInput").value = "normal";
  $("taskDateInput").value = state.date;
});

$("habitForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const name = $("habitNameInput").value.trim();
  if (!name) return;
  save(() => data.addHabit(name));
  $("habitNameInput").value = "";
});

$("viewTabs").addEventListener("click", (e) => {
  const view = e.target.dataset.view;
  if (!view) return;
  state.view = view;
  state.date = "";
  state.editing = "";
  $("taskDateInput").value = "";
  renderCalendar();
  renderTasks();
});

$("searchInput").addEventListener("input", (e) => {
  state.search = e.target.value;
  renderTasks();
});

$("clearDateFilterBtn").addEventListener("click", () => {
  state.date = "";
  $("taskDateInput").value = "";
  renderCalendar();
  renderTasks();
});

function shiftMonth(step) {
  month = new Date(month.getFullYear(), month.getMonth() + step, 1, 12);
  renderCalendar();
}
$("prevMonthBtn").addEventListener("click", () => shiftMonth(-1));
$("nextMonthBtn").addEventListener("click", () => shiftMonth(1));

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

// Keep "today" correct when the app stays open past midnight or wakes from sleep.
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
    $("userBadge").textContent = state.athlete;
  },
  onTasks: (tasks) => {
    state.tasks = tasks;
    state.loaded.tasks = true;
    renderStats();
    renderTasks();
    renderCalendar();
  },
  onHabits: (habits) => {
    state.habits = habits;
    state.loaded.habits = true;
    renderStats();
    renderHabits();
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

if ("serviceWorker" in navigator) navigator.serviceWorker.register("./sw.js").catch(console.warn);

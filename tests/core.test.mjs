// Run: node --test tests/core.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import * as c from "../public/core.js";

const today = "2026-12-25";
const apply = (habit, day) => ({ ...habit, ...c.toggleCheckIn(habit, day) });

test("dates", () => {
  assert.equal(c.addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(c.addDays("2028-02-28", 1), "2028-02-29");
  assert.equal(c.isIsoDate("2026-02-30"), false);
  assert.equal(c.isTime("24:00"), false);
});

test("repeats", () => {
  assert.equal(c.nextDueDate(today, "daily", today), "2026-12-26");
  assert.equal(c.nextDueDate("2026-12-01", "daily", today), today);
  assert.equal(c.nextDueDate("2026-12-18", "weekly", today), today);
  assert.equal(c.nextDueDate("2027-01-31", "monthly", "2027-01-31", 31), "2027-02-28");
  assert.equal(c.nextDueDate("2027-02-28", "monthly", "2027-02-28", 31), "2027-03-31");
  assert.equal(c.nextDueDate(today, "none", today), "");
});

test("one check-in per day, and pressing again undoes it exactly", () => {
  const start = { streak: 3, lastDone: "2026-12-24", best: 9, history: ["2026-12-24"] };
  const once = apply(start, today);
  assert.equal(once.streak, 4);
  const undone = apply(once, today);
  assert.deepEqual([undone.streak, undone.lastDone, undone.best, undone.history], [3, "2026-12-24", 9, ["2026-12-24"]]);
});

test("a missed day resets the streak but keeps the best", () => {
  const habit = { streak: 5, lastDone: "2026-12-22", best: 5, history: ["2026-12-22"] };
  assert.equal(c.habitStatus(habit, today).current, 0);
  const next = apply(habit, today);
  assert.deepEqual([next.streak, next.best], [1, 5]);
});

test("streaks from the old app survive the upgrade", () => {
  const legacy = { streak: 12 };
  assert.equal(c.habitStatus(legacy, today).current, 12);
  assert.equal(apply(legacy, today).streak, 13);
  const undone = apply(apply(legacy, today), today);
  assert.equal(c.habitStatus(undone, today).current, 12);
});

test("undo still works without saved previous state", () => {
  const restored = { streak: 10, lastDone: today, best: 10, history: ["2026-12-24", today] };
  const undone = apply(restored, today);
  assert.equal(c.habitStatus(undone, today).current, 9);
  assert.equal(undone.best, 10);
});

test("a repeating series never collides with itself or duplicates", () => {
  const moved = { id: "s_2027-01-08", seriesId: "s", repeat: "weekly", dueDate: "2027-01-01" };
  assert.equal(c.planRepeat(moved, [moved], today).id, "s_2027-01-15");
  const done = { id: "a", repeat: "daily", dueDate: today, nextId: "a_2026-12-26" };
  assert.equal(c.planRepeat(done, [done, { id: "a_2026-12-26" }], "2026-12-30"), null);
});

test("views", () => {
  const tasks = [
    { title: "late", dueDate: "2026-12-20" },
    { title: "now", dueDate: today },
    { title: "later", dueDate: "2026-12-30" },
    { title: "old done", dueDate: "2026-12-20", completed: true },
    { title: "someday" }
  ];
  const names = (o) => c.filterTasks(tasks, { today, ...o }).map((t) => t.title);
  assert.deepEqual(names({ view: "today" }), ["late", "now"]);
  assert.deepEqual(names({ view: "upcoming" }), ["later"]);
  assert.deepEqual(names({ view: "done" }), ["old done"]);
  assert.equal(names({ view: "all" }).length, 5);
  assert.deepEqual(names({ search: "SOME" }), ["someday"]);
});

test("calendar file escapes text and keeps lines within 75 bytes", () => {
  const ics = c.buildIcs([{ id: "a", title: "Run; lift, rest " + "é".repeat(80), dueDate: today, dueTime: "07:30" }], new Date());
  assert.match(ics, /DTSTART:20261225T073000/);
  assert.match(ics, /Run\\; lift\\, rest/);
  for (const line of ics.split("\r\n")) assert.ok(Buffer.byteLength(line) <= 75);
});

test("imported data is cleaned", () => {
  assert.equal(c.cleanTask({ title: "  " }), null);
  const t = c.cleanTask({ title: "x", dueDate: "nope", repeat: "hourly", extra: 1, completed: "yes" });
  assert.deepEqual(t, { title: "x", dueDate: "", dueTime: "", completed: false, priority: "normal", repeat: "none" });
  assert.equal(c.cleanHabit({ name: "h", streak: -4 }).streak, 0);
});

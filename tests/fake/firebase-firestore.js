const load = () => JSON.parse(localStorage.getItem("fake_db") || "{}");
const listeners = new Set();
let n = 0;
const store = (d) => { localStorage.setItem("fake_db", JSON.stringify(d)); listeners.forEach((l) => l()); };
export const initializeFirestore = () => ({});
export const persistentLocalCache = () => ({});
export const persistentMultipleTabManager = () => ({});
export const collection = (db, ...p) => ({ path: p.join("/") });
export const doc = (a, ...p) => {
  const path = a?.path ? `${a.path}/${p[0] || "auto" + Date.now() + n++}` : p.join("/");
  return { path, id: path.split("/").pop() };
};
export const serverTimestamp = () => ({ _ts: Date.now() + n++ });
const apply = (ops) => {
  const d = load();
  for (const [kind, ref, data] of ops) {
    if (kind === "del") delete d[ref.path];
    else if (kind === "update") { if (!d[ref.path]) throw new Error("missing " + ref.path); Object.assign(d[ref.path], data); }
    else d[ref.path] = { ...data };
  }
  store(d);
};
// Like real Firestore offline: the local change applies now, the promise waits for the server.
const write = (ops) => { apply(ops); return navigator.onLine ? Promise.resolve() : new Promise(() => {}); };
export const setDoc = (r, data) => write([["set", r, data]]);
export const updateDoc = (r, data) => write([["update", r, data]]);
export const deleteDoc = (r) => write([["del", r]]);
export const writeBatch = () => {
  const ops = [];
  return { set: (r, d) => ops.push(["set", r, d]), update: (r, d) => ops.push(["update", r, d]), commit: () => write(ops) };
};
export const onSnapshot = (q, opts, next) => {
  const emit = () => {
    const docs = Object.entries(load())
      .filter(([k]) => k.startsWith(q.path + "/") && k.split("/").length === q.path.split("/").length + 1)
      .map(([k, v]) => ({
        id: k.split("/").pop(),
        data: () => ({ ...v, createdAt: v.createdAt && { ...v.createdAt, toMillis: () => v.createdAt._ts } })
      }));
    next({ docs, metadata: { hasPendingWrites: !navigator.onLine, fromCache: !navigator.onLine } });
  };
  listeners.add(emit); setTimeout(emit, 30);
  addEventListener("online", emit); // real Firestore reports fresh metadata on reconnect
  return () => listeners.delete(emit);
};
export const waitForPendingWrites = async () => {};
export const terminate = async () => {};
export const clearIndexedDbPersistence = async () => { localStorage.setItem("fake_cleared", "1"); };

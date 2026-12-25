const read = () => JSON.parse(localStorage.getItem("fake_user") || "null");
const auth = { currentUser: read() };
const subs = [];
const set = (u) => {
  auth.currentUser = u;
  u ? localStorage.setItem("fake_user", JSON.stringify(u)) : localStorage.removeItem("fake_user");
  subs.forEach((f) => f(u));
};
export const getAuth = () => auth;
export class GoogleAuthProvider {}
export const onAuthStateChanged = (a, f) => { subs.push(f); setTimeout(() => f(auth.currentUser)); return () => {}; };
export const signInWithEmailAndPassword = async (a, email, pw) => {
  if (pw !== "secret1") throw Object.assign(new Error("bad"), { code: "auth/invalid-credential" });
  set({ uid: "u1", email }); return { user: auth.currentUser };
};
export const createUserWithEmailAndPassword = async (a, email) => { set({ uid: "u1", email }); return { user: auth.currentUser }; };
export const updateProfile = async (u, p) => {
  await new Promise((r) => setTimeout(r, 400));
  Object.assign(u, p); localStorage.setItem("fake_user", JSON.stringify(u));
};
export const signInWithPopup = async () => { set({ uid: "u1", email: "g@example.com" }); return { user: auth.currentUser }; };
export const sendPasswordResetEmail = async () => {};
export const signOut = async () => set(null);

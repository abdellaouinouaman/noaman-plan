# NOAMAN PLAN

Missions and habit streaks, synced with Firebase. Plain HTML, CSS and JavaScript: no build step.

## Before you replace anything
Back up your current project folder. `audit_baseline.txt` describes an `app.js` of 17,548 bytes;
this version was built from a 4,083-byte `app.js` with a different SHA256.

## Run locally
    npx serve public          (or any static server; opening the file directly will not work)

## Deploy
    firebase login
    firebase use noamane-plan
    firebase deploy

This publishes the site **and `firestore.rules`**, replacing the rules now in the Firebase console.
Read your current rules first; if they cover other collections, merge them in.

Hosting elsewhere: upload the contents of `public/`, then paste `firestore.rules` into
Firebase Console → Firestore → Rules, and add your domain under Authentication → Authorized domains.

## Check after deploying (needs your real Firebase project)
1. Sign up with a new email: the athlete name appears on the planner.
2. Google sign-in works.
3. Old missions and habit streaks are all there.
4. Turn the network off, add a mission, turn it on: it syncs once.
5. Log out and back in.

## Good to know
- Streaks count one check-in per calendar day and reset after a missed day.
  Streaks from the old version are kept until their first new check-in.
- "Add to phone calendar" exports open, dated missions. Timed ones get a reminder 10 minutes before.
  Importing it again after edits may not update or remove events already in your calendar.
- Restore only adds what is missing; it never overwrites.
- Logging out removes the offline copy from the device (close other planner tabs first).

## Files
`public/` the app (`core.js` logic, `app.js` data, `planner.js` and `login.js` screens) ·
`firestore.rules` access control · `tests/` checks:

    node --test tests/core.test.mjs
    python3 tests/e2e.py        (needs Playwright and Chrome; uses a fake Firebase)

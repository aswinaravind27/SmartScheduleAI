# SmartSchedule AI

A dark-themed, glassmorphic productivity app that turns a plain task list into
a conflict-free daily timeline using a transparent, rule-based scheduling
algorithm — plus one-click automatic rescheduling when things run late.

This is a static site (HTML/CSS/vanilla JS + Bootstrap 5 + Font Awesome) that
uses Firebase for Authentication and Firestore for data, so it deploys
anywhere that serves static files — Vercel included.

## Files

```
index.html          All pages/views (landing, auth, dashboard, add task,
                     AI schedule, calendar, notifications, productivity,
                     settings) — one SPA shell, sections toggled by app.js.
style.css            Dark theme, glassmorphism, gradients, layout, responsive rules.
app.js               Routing, auth, Firestore CRUD, scheduling engine, rendering.
firebase-config.js   Firebase initialization — put your project keys here.
vercel.json          Static deployment config for Vercel.
```

## 1. Create a Firebase project

1. Go to the [Firebase Console](https://console.firebase.google.com/) and create a project.
2. Under **Build → Authentication**, enable the **Email/Password** sign-in method.
3. Under **Build → Firestore Database**, create a database (start in test mode
   for development, then tighten rules — see below — before going live).
4. In **Project settings → General → Your apps**, add a **Web app** and copy
   the `firebaseConfig` object.

## 2. Add your config

Open `firebase-config.js` and replace the placeholder values:

```js
const firebaseConfig = {
  apiKey: "YOUR_API_KEY",
  authDomain: "YOUR_PROJECT_ID.firebaseapp.com",
  projectId: "YOUR_PROJECT_ID",
  storageBucket: "YOUR_PROJECT_ID.appspot.com",
  messagingSenderId: "YOUR_SENDER_ID",
  appId: "YOUR_APP_ID",
};
```

## 3. Recommended Firestore security rules

Each task document stores a `userId` field; lock reads/writes to the owner:

```
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /tasks/{taskId} {
      allow read, update, delete: if request.auth != null && request.auth.uid == resource.data.userId;
      allow create: if request.auth != null && request.auth.uid == request.resource.data.userId;
    }
  }
}
```

## 4. Run locally

This is a static site with ES modules, so it needs to be served over HTTP
(opening `index.html` directly via `file://` will block the module imports).
Any static server works, e.g.:

```bash
npx serve .
# or
python3 -m http.server 5500
```

Then visit the printed local URL.

## 5. Deploy to Vercel

```bash
npm i -g vercel
vercel
```

Vercel will detect this as a static project (see `vercel.json`) — no build
step is required. You can also just drag-and-drop the project folder into the
Vercel dashboard, or connect the Git repo for automatic deployments.

## How the scheduling engine works

`app.js` implements a small, transparent rule-based scheduler (no black-box
AI) in two functions:

- **`buildDaySchedule(tasks)`** — sorts incomplete tasks by priority
  (High → Medium → Low), then by nearest deadline, and lays them out
  back-to-back starting from "now" (or 9:00 AM if it's earlier), with a
  5-minute buffer between tasks so nothing ever overlaps. Tasks whose
  deadline would be missed are flagged with a ⚠️ "at risk" marker.
- **`simulateDelay()`** — picks the next task in the schedule, adds a random
  15–30 minute delay to it, and shifts every task after it forward by the
  same amount, recomputing start/end times. This is what powers the
  "Simulate Delay" button and the "Schedule updated automatically" message.

## Notes on the prototype

- Notifications ("starts in 15 minutes", "due tomorrow", "schedule updated")
  are generated client-side from your task list and a 60-second polling
  interval — no push notification service is wired up.
- The productivity score is a simple heuristic:
  `(completed / total) * 100`, minus a 5-point penalty per overdue task,
  clamped to 0–100.
- Dark mode is the default theme; the Settings toggle previews a light
  variant driven entirely by CSS custom properties.

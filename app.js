// ==========================================================================
// app.js — SmartSchedule AI
// --------------------------------------------------------------------------
// Organized in clearly commented sections:
//   1. State & constants
//   2. Utilities (dates, toasts, DOM helpers)
//   3. Routing (landing / auth / app pages, sidebar views)
//   4. Authentication (Firebase Auth)
//   5. Tasks (Firestore CRUD + live sync)
//   6. Rule-based scheduling engine
//   7. Rendering: Dashboard, Calendar, Notifications, Productivity, Settings
//   8. Event wiring / bootstrap
// ==========================================================================

import {
  auth,
  db,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut,
  onAuthStateChanged,
  updateProfile,
  collection,
  addDoc,
  updateDoc,
  deleteDoc,
  doc,
  query,
  where,
  onSnapshot,
  serverTimestamp,
} from "./firebase-config.js";

/* ========================================================================
   1. STATE & CONSTANTS
   ======================================================================== */
const PRIORITY_RANK = { High: 0, Medium: 1, Low: 2 };
const PRIORITY_CLASS = { High: "high", Medium: "medium", Low: "low" };
const WORK_DAY_START_HOUR = 9; // scheduling day "starts" at 9am if it's earlier than that

const state = {
  user: null,          // current Firebase user
  tasks: [],           // live task list from Firestore (per user)
  unsubscribeTasks: null,
  schedule: [],        // last generated schedule: [{task, start, end, delayed}]
  notifications: [],   // in-memory notification feed
  seenNotifKeys: new Set(),
  currentView: "dashboard",
};

/* ========================================================================
   2. UTILITIES
   ======================================================================== */
const $ = (sel, scope = document) => scope.querySelector(sel);
const $$ = (sel, scope = document) => Array.from(scope.querySelectorAll(sel));

function toast(message, type = "success") {
  const stack = $("#toast-stack");
  const el = document.createElement("div");
  el.className = `toast-item${type === "error" ? " error" : ""}`;
  el.innerHTML = `<i class="fa-solid ${type === "error" ? "fa-circle-exclamation" : "fa-circle-check"}"></i><span>${message}</span>`;
  stack.appendChild(el);
  setTimeout(() => {
    el.style.transition = "opacity .3s ease";
    el.style.opacity = "0";
    setTimeout(() => el.remove(), 300);
  }, 3800);
}

function formatTime(date) {
  return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function formatDeadline(iso) {
  if (!iso) return "No deadline";
  const d = new Date(iso);
  return d.toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

function minutesBetween(a, b) {
  return Math.round((b.getTime() - a.getTime()) / 60000);
}

function isSameDay(a, b) {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

function startOfDay(d = new Date()) {
  const copy = new Date(d);
  copy.setHours(0, 0, 0, 0);
  return copy;
}

/* ========================================================================
   3. ROUTING
   ======================================================================== */

// Top-level pages: landing / auth / app
function showPage(pageId) {
  $$(".page").forEach((p) => p.classList.remove("active"));
  const target = $(`#page-${pageId}`);
  if (target) target.classList.add("active");
  window.scrollTo({ top: 0, behavior: "instant" in window ? "instant" : "auto" });
}

// Sidebar views inside the app shell (dashboard, addtask, schedule, ...)
function showView(viewName) {
  state.currentView = viewName;
  $$(".view").forEach((v) => v.classList.remove("active"));
  const target = $(`#view-${viewName}`);
  if (target) target.classList.add("active");

  $$(".sidebar-nav__item").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.view === viewName);
  });

  // Close mobile sidebar after navigating
  closeMobileSidebar();

  // Re-render the view we just entered so data is always fresh
  if (viewName === "dashboard") renderDashboard();
  if (viewName === "calendar") renderCalendar();
  if (viewName === "notifications") renderNotifications();
  if (viewName === "productivity") renderProductivity();
  if (viewName === "settings") renderSettings();
  if (viewName === "schedule") renderScheduleView();
}

function openMobileSidebar() {
  $("#sidebar").classList.add("open");
  $("#sidebar-overlay").classList.add("open");
}
function closeMobileSidebar() {
  $("#sidebar")?.classList.remove("open");
  $("#sidebar-overlay")?.classList.remove("open");
}

/* ========================================================================
   4. AUTHENTICATION
   ======================================================================== */

function showAuthError(message) {
  const box = $("#auth-error");
  box.textContent = message;
  box.classList.remove("d-none");
}
function clearAuthError() {
  $("#auth-error").classList.add("d-none");
}

function setAuthTab(mode) {
  $$(".auth-tab").forEach((t) => t.classList.toggle("active", t.dataset.authTab === mode));
  $("#form-login").classList.toggle("active", mode === "login");
  $("#form-signup").classList.toggle("active", mode === "signup");
  clearAuthError();
}

async function handleSignup(e) {
  e.preventDefault();
  clearAuthError();
  const name = $("#signup-name").value.trim();
  const email = $("#signup-email").value.trim();
  const password = $("#signup-password").value;
  const submitBtn = e.target.querySelector("button[type=submit]");

  try {
    submitBtn.disabled = true;
    const cred = await createUserWithEmailAndPassword(auth, email, password);
    if (name) await updateProfile(cred.user, { displayName: name });
    toast("Account created. Welcome to SmartSchedule AI!");
  } catch (err) {
    showAuthError(friendlyAuthError(err));
  } finally {
    submitBtn.disabled = false;
  }
}

async function handleLogin(e) {
  e.preventDefault();
  clearAuthError();
  const email = $("#login-email").value.trim();
  const password = $("#login-password").value;
  const submitBtn = e.target.querySelector("button[type=submit]");

  try {
    submitBtn.disabled = true;
    await signInWithEmailAndPassword(auth, email, password);
  } catch (err) {
    showAuthError(friendlyAuthError(err));
  } finally {
    submitBtn.disabled = false;
  }
}

function friendlyAuthError(err) {
  const code = err?.code || "";
  const map = {
    "auth/invalid-email": "That email address doesn't look right.",
    "auth/user-not-found": "No account found with that email.",
    "auth/wrong-password": "Incorrect password. Please try again.",
    "auth/invalid-credential": "Incorrect email or password.",
    "auth/email-already-in-use": "That email is already registered — try logging in instead.",
    "auth/weak-password": "Password should be at least 6 characters.",
  };
  return map[code] || "Something went wrong. Please try again.";
}

async function handleLogout() {
  await signOut(auth);
  toast("Logged out.");
}

// React to auth state changes: route the user to the right page
onAuthStateChanged(auth, (user) => {
  state.user = user;
  if (user) {
    showPage("app");
    subscribeToTasks();
    renderSettings();
    $("#dashboard-welcome").textContent = `Welcome back, ${firstName(user)}`;
    showView(state.currentView || "dashboard");
  } else {
    if (state.unsubscribeTasks) state.unsubscribeTasks();
    state.tasks = [];
    showPage("landing");
  }
});

function firstName(user) {
  if (user.displayName) return user.displayName.split(" ")[0];
  return user.email?.split("@")[0] || "there";
}

/* ========================================================================
   5. TASKS — Firestore CRUD + live sync
   ======================================================================== */

function subscribeToTasks() {
  if (!state.user) return;
  const q = query(collection(db, "tasks"), where("userId", "==", state.user.uid));
  state.unsubscribeTasks = onSnapshot(
    q,
    (snapshot) => {
      state.tasks = snapshot.docs.map((d) => ({ id: d.id, ...d.data() }));
      // Re-render whatever the user is currently looking at
      showView(state.currentView);
      checkReminders();
    },
    (err) => {
      console.error(err);
      toast("Couldn't sync tasks. Check your Firebase configuration.", "error");
    }
  );
}

async function handleAddTask(e) {
  e.preventDefault();
  if (!state.user) return;

  const task = {
    userId: state.user.uid,
    title: $("#task-title").value.trim(),
    description: $("#task-description").value.trim(),
    category: $("#task-category").value,
    priority: $("#task-priority").value,
    deadline: $("#task-deadline").value ? new Date($("#task-deadline").value).toISOString() : null,
    duration: parseInt($("#task-duration").value, 10) || 30,
    completed: false,
    delayed: false,
    createdAt: serverTimestamp(),
  };

  if (!task.title) {
    toast("Please give the task a title.", "error");
    return;
  }

  try {
    await addDoc(collection(db, "tasks"), task);
    $("#form-task").reset();
    $("#task-duration").value = 30;
    const msg = $("#task-save-msg");
    msg.textContent = "Task saved!";
    msg.classList.add("show");
    setTimeout(() => msg.classList.remove("show"), 2200);
    toast(`"${task.title}" was added to your tasks.`);
  } catch (err) {
    console.error(err);
    toast("Couldn't save task. Check your Firebase configuration.", "error");
  }
}

async function toggleTaskComplete(taskId, completed) {
  try {
    await updateDoc(doc(db, "tasks", taskId), { completed });
  } catch (err) {
    console.error(err);
    toast("Couldn't update task.", "error");
  }
}

async function deleteTask(taskId) {
  try {
    await deleteDoc(doc(db, "tasks", taskId));
    toast("Task deleted.");
  } catch (err) {
    console.error(err);
    toast("Couldn't delete task.", "error");
  }
}

/* ========================================================================
   6. RULE-BASED SCHEDULING ENGINE
   --------------------------------------------------------------------------
   generateSchedule():
     1. Take all incomplete tasks.
     2. Sort by priority (High > Medium > Low), then by nearest deadline.
     3. Walk through them, assigning each a start time right after the
        previous task ends (a 5-minute buffer is added between tasks),
        starting no earlier than "now" (or 9:00 AM if it's currently
        earlier than that). This guarantees zero overlaps.
     4. Flag a task "atRisk" if its assigned end time would land after
        its deadline.

   simulateDelay():
     - Picks the first not-yet-completed task in the current schedule,
       marks it delayed, adds 15-30 extra minutes to it, then recomputes
       start times for every task that comes after it — exactly like a
       small, transparent constraint solver.
   ======================================================================== */

function buildDaySchedule(tasks) {
  const pending = tasks.filter((t) => !t.completed);

  const sorted = [...pending].sort((a, b) => {
    const pDiff = PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
    if (pDiff !== 0) return pDiff;
    const aDeadline = a.deadline ? new Date(a.deadline).getTime() : Infinity;
    const bDeadline = b.deadline ? new Date(b.deadline).getTime() : Infinity;
    return aDeadline - bDeadline;
  });

  const now = new Date();
  const dayStart = new Date();
  dayStart.setHours(WORK_DAY_START_HOUR, 0, 0, 0);
  let cursor = now > dayStart ? new Date(now) : dayStart;

  const BUFFER_MIN = 5;
  const schedule = sorted.map((task) => {
    const start = new Date(cursor);
    const end = new Date(start.getTime() + task.duration * 60000);
    cursor = new Date(end.getTime() + BUFFER_MIN * 60000);
    const atRisk = task.deadline ? end > new Date(task.deadline) : false;
    return { task, start, end, delayed: !!task.delayed, atRisk };
  });

  return schedule;
}

function generateSchedule() {
  state.schedule = buildDaySchedule(state.tasks);
  renderScheduleView();
  toast("Schedule generated from your current tasks.");
}

function simulateDelay() {
  if (!state.schedule.length) {
    toast("Generate a schedule first.", "error");
    return;
  }
  const idx = state.schedule.findIndex((item) => !item.task.completed && !item.delayed);
  if (idx === -1) {
    toast("Nothing left to delay — everything is already completed or delayed.", "error");
    return;
  }

  const extraMinutes = 15 + Math.floor(Math.random() * 16); // 15-30 min
  const delayedItem = state.schedule[idx];
  delayedItem.delayed = true;
  delayedItem.end = new Date(delayedItem.end.getTime() + extraMinutes * 60000);

  // Recompute every subsequent block so nothing overlaps
  let cursor = new Date(delayedItem.end.getTime() + 5 * 60000);
  for (let i = idx + 1; i < state.schedule.length; i++) {
    const item = state.schedule[i];
    const duration = minutesBetween(item.start, item.end);
    item.start = new Date(cursor);
    item.end = new Date(cursor.getTime() + duration * 60000);
    item.atRisk = item.task.deadline ? item.end > new Date(item.task.deadline) : false;
    cursor = new Date(item.end.getTime() + 5 * 60000);
  }

  renderScheduleView();
  const banner = $("#schedule-update-banner");
  banner.classList.remove("d-none");
  setTimeout(() => banner.classList.add("d-none"), 4000);
  toast("Schedule updated automatically.");
  pushNotification("schedule-updated", "fa-arrows-rotate", "Schedule updated automatically.", `${delayedItem.task.title} was delayed by ${extraMinutes} minutes.`);
}

/* ========================================================================
   7. RENDERING
   ======================================================================== */

// --- shared task item renderer -------------------------------------------
function taskItemHTML({ task, start, end, delayed, atRisk }, opts = {}) {
  const priorityClass = PRIORITY_CLASS[task.priority] || "medium";
  const timeLabel = start ? `${formatTime(start)}` : "";
  const classes = ["task-item"];
  if (task.completed) classes.push("is-completed");
  if (delayed) classes.push("is-delayed");

  return `
    <div class="${classes.join(" ")}" style="--accent: var(--priority-${priorityClass})" data-task-id="${task.id || ""}">
      ${timeLabel ? `<span class="task-item__time">${timeLabel}</span>` : ""}
      <div class="task-item__body">
        <strong>${escapeHTML(task.title)}${delayed ? " (delayed)" : ""}${atRisk ? " ⚠️" : ""}</strong>
        <small>${task.category} · ${task.duration} min ${task.deadline ? "· due " + formatDeadline(task.deadline) : ""}</small>
      </div>
      <div class="task-item__meta">
        <span class="tag tag--${priorityClass}">${task.priority}</span>
        ${opts.showActions !== false ? `
          <button class="icon-btn done-btn" title="Toggle complete" data-toggle-id="${task.id}"><i class="fa-solid ${task.completed ? "fa-rotate-left" : "fa-check"}"></i></button>
          <button class="icon-btn delete-btn" title="Delete task" data-delete-id="${task.id}"><i class="fa-solid fa-trash"></i></button>
        ` : ""}
      </div>
    </div>`;
}

function escapeHTML(str = "") {
  const div = document.createElement("div");
  div.textContent = str;
  return div.innerHTML;
}

function wireTaskListActions(container) {
  $$(".done-btn", container).forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = btn.dataset.toggleId;
      const t = state.tasks.find((x) => x.id === id);
      if (t) toggleTaskComplete(id, !t.completed);
    });
  });
  $$(".delete-btn", container).forEach((btn) => {
    btn.addEventListener("click", () => {
      if (confirm("Delete this task?")) deleteTask(btn.dataset.deleteId);
    });
  });
}

// --- Dashboard -------------------------------------------------------------
function renderDashboard() {
  if (!$("#view-dashboard")) return;
  const today = new Date();
  const pending = state.tasks.filter((t) => !t.completed);
  const todaysTasks = pending.filter((t) => t.deadline && isSameDay(new Date(t.deadline), today));
  const upcoming = pending
    .filter((t) => t.deadline && new Date(t.deadline) > today && !isSameDay(new Date(t.deadline), today))
    .sort((a, b) => new Date(a.deadline) - new Date(b.deadline));
  const completed = state.tasks.filter((t) => t.completed);

  $("#stat-today").textContent = todaysTasks.length;
  $("#stat-upcoming").textContent = upcoming.length;
  $("#stat-completed").textContent = completed.length;
  $("#stat-score").innerHTML = `${computeProductivityScore()}<small>/100</small>`;

  const todayList = $("#dashboard-today-list");
  todayList.innerHTML = todaysTasks.length
    ? todaysTasks
        .sort((a, b) => new Date(a.deadline) - new Date(b.deadline))
        .map((t) => taskItemHTML({ task: t, start: new Date(t.deadline) }))
        .join("")
    : `<p class="empty-state">No tasks scheduled for today yet. <button class="link-btn" data-view="addtask">Add one</button></p>`;
  wireTaskListActions(todayList);
  $$(".link-btn[data-view]", todayList).forEach((b) => b.addEventListener("click", () => showView(b.dataset.view)));

  const upcomingList = $("#dashboard-upcoming-list");
  upcomingList.innerHTML = upcoming.length
    ? upcoming.slice(0, 6).map((t) => taskItemHTML({ task: t, start: new Date(t.deadline) })).join("")
    : `<p class="empty-state">Nothing on the horizon yet.</p>`;
  wireTaskListActions(upcomingList);
}

// --- Schedule view ---------------------------------------------------------
function renderScheduleView() {
  const container = $("#schedule-timeline");
  if (!container) return;
  if (!state.schedule.length) {
    container.innerHTML = `<p class="empty-state">Click "Generate Schedule" to build today's timeline from your tasks.</p>`;
    return;
  }
  container.innerHTML = state.schedule.map((item) => taskItemHTML(item)).join("");
  wireTaskListActions(container);
}

// --- Calendar ---------------------------------------------------------------
function renderCalendar() {
  renderCalendarDaily();
  renderCalendarWeekly();
}

function renderCalendarDaily() {
  const list = $("#calendar-daily-list");
  if (!list) return;
  const today = new Date();
  const todays = state.tasks
    .filter((t) => t.deadline && isSameDay(new Date(t.deadline), today))
    .sort((a, b) => new Date(a.deadline) - new Date(b.deadline));

  list.innerHTML = todays.length
    ? todays.map((t) => taskItemHTML({ task: t, start: new Date(t.deadline) })).join("")
    : `<p class="empty-state">No tasks for today.</p>`;
  wireTaskListActions(list);
}

function renderCalendarWeekly() {
  const grid = $("#calendar-weekly-grid");
  if (!grid) return;
  const start = startOfDay(new Date());
  start.setDate(start.getDate() - start.getDay()); // back to Sunday

  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(start);
    d.setDate(d.getDate() + i);
    return d;
  });

  grid.innerHTML = days
    .map((day) => {
      const dayTasks = state.tasks
        .filter((t) => t.deadline && isSameDay(new Date(t.deadline), day))
        .sort((a, b) => new Date(a.deadline) - new Date(b.deadline));
      const chips = dayTasks
        .map((t) => {
          const cls = PRIORITY_CLASS[t.priority] || "medium";
          return `<div class="calendar-chip" style="--accent: var(--priority-${cls})">${formatTime(new Date(t.deadline))} · ${escapeHTML(t.title)}</div>`;
        })
        .join("");
      return `
        <div class="calendar-day">
          <span class="calendar-day__label">${day.toLocaleDateString([], { weekday: "short", day: "numeric" })}</span>
          ${chips || '<small class="text-muted-2">No tasks</small>'}
        </div>`;
    })
    .join("");
}

// --- Notifications ----------------------------------------------------------
function pushNotification(key, icon, title, detail) {
  if (state.seenNotifKeys.has(key)) return;
  state.seenNotifKeys.add(key);
  state.notifications.unshift({ icon, title, detail, time: new Date() });
  updateNotifBadge();
  if ($("#view-notifications")?.classList.contains("active")) renderNotifications();
}

function checkReminders() {
  const now = new Date();
  state.tasks
    .filter((t) => !t.completed && t.deadline)
    .forEach((t) => {
      const deadline = new Date(t.deadline);
      const minsAway = minutesBetween(now, deadline);

      if (minsAway > 0 && minsAway <= 15) {
        pushNotification(`start-${t.id}`, "fa-clock", `${t.title} starts in ${minsAway} minute${minsAway === 1 ? "" : "s"}`, `${t.category} · ${t.priority} priority`);
      }
      if (minsAway > 15 && minsAway <= 24 * 60 + 15 && minsAway > 23 * 60) {
        pushNotification(`due-tomorrow-${t.id}`, "fa-calendar-day", `${t.title} is due tomorrow`, formatDeadline(t.deadline));
      }
    });
}

function updateNotifBadge() {
  const badge = $("#notif-badge");
  if (!badge) return;
  const count = state.notifications.length;
  badge.textContent = count;
  badge.classList.toggle("d-none", count === 0);
}

function renderNotifications() {
  const list = $("#notifications-list");
  if (!list) return;
  checkReminders();
  list.innerHTML = state.notifications.length
    ? state.notifications
        .map(
          (n) => `
      <div class="notif-item">
        <i class="fa-solid ${n.icon}"></i>
        <div>
          <strong>${escapeHTML(n.title)}</strong>
          <small>${escapeHTML(n.detail || "")} · ${formatTime(n.time)}</small>
        </div>
      </div>`
        )
        .join("")
    : `<p class="empty-state">You're all caught up. No notifications right now.</p>`;
}

// --- Productivity -------------------------------------------------------------
function computeProductivityScore() {
  const completed = state.tasks.filter((t) => t.completed).length;
  const pending = state.tasks.filter((t) => !t.completed).length;
  const overdue = state.tasks.filter((t) => !t.completed && t.deadline && new Date(t.deadline) < new Date()).length;
  const total = completed + pending;
  if (total === 0) return 0;
  const base = (completed / total) * 100;
  const penalty = overdue * 5;
  return Math.max(0, Math.min(100, Math.round(base - penalty)));
}

function renderProductivity() {
  const completed = state.tasks.filter((t) => t.completed).length;
  const pending = state.tasks.filter((t) => !t.completed).length;
  const total = completed + pending;
  const rate = total ? Math.round((completed / total) * 100) : 0;
  const score = computeProductivityScore();

  $("#prod-completed").textContent = completed;
  $("#prod-pending").textContent = pending;
  $("#prod-rate").innerHTML = `${rate}<small>%</small>`;
  $("#prod-score").innerHTML = `${score}<small>/100</small>`;

  // Donut
  const circumference = 2 * Math.PI * 50;
  const circle = $("#donut-circle");
  circle.style.strokeDasharray = `${circumference}`;
  circle.style.strokeDashoffset = `${circumference - (rate / 100) * circumference}`;
  $("#donut-percent").textContent = `${rate}%`;

  // Category bar chart
  const categories = ["Study", "Work", "Personal", "Meeting"];
  const counts = categories.map((c) => state.tasks.filter((t) => t.category === c).length);
  const max = Math.max(1, ...counts);
  $("#category-bars").innerHTML = categories
    .map(
      (c, i) => `
      <div class="bar-row">
        <span>${c}</span>
        <div class="bar-track"><div class="bar-fill" style="width:${(counts[i] / max) * 100}%"></div></div>
        <span>${counts[i]}</span>
      </div>`
    )
    .join("");
}

// --- Settings ----------------------------------------------------------------
function renderSettings() {
  if (!state.user) return;
  const name = state.user.displayName || state.user.email?.split("@")[0] || "User";
  $("#profile-name").textContent = name;
  $("#profile-email").textContent = state.user.email || "";
  $("#profile-avatar").textContent = name.charAt(0).toUpperCase();
}

/* ========================================================================
   8. EVENT WIRING / BOOTSTRAP
   ======================================================================== */

function initLandingAndNav() {
  $("#year").textContent = new Date().getFullYear();

  // "Get Started" / "Log in" buttons anywhere -> auth page
  $$('[data-action="go-auth"]').forEach((btn) => {
    btn.addEventListener("click", () => {
      showPage("auth");
      setAuthTab(btn.dataset.mode || "login");
    });
  });

  $$('[data-nav="landing"]').forEach((el) => {
    el.addEventListener("click", (e) => {
      e.preventDefault();
      showPage("landing");
    });
  });

  // Smooth-scroll anchor links on the landing page
  $$('.landing-nav__links a[href^="#"]').forEach((a) => {
    a.addEventListener("click", (e) => {
      e.preventDefault();
      $(a.getAttribute("href"))?.scrollIntoView({ behavior: "smooth" });
    });
  });
}

function initAuthForms() {
  $$(".auth-tab, .auth-switch button").forEach((btn) => {
    if (btn.dataset.authTab) btn.addEventListener("click", () => setAuthTab(btn.dataset.authTab));
  });
  $("#form-login").addEventListener("submit", handleLogin);
  $("#form-signup").addEventListener("submit", handleSignup);
}

function initSidebarNav() {
  $$(".sidebar-nav__item").forEach((btn) => {
    btn.addEventListener("click", () => showView(btn.dataset.view));
  });
  $$('[data-view="addtask"]').forEach((btn) => {
    if (!btn.classList.contains("sidebar-nav__item")) btn.addEventListener("click", () => showView("addtask"));
  });
  $$('[data-view="schedule"]').forEach((btn) => {
    if (!btn.classList.contains("sidebar-nav__item")) btn.addEventListener("click", () => showView("schedule"));
  });

  $("#btn-logout").addEventListener("click", handleLogout);
  $("#btn-logout-settings").addEventListener("click", handleLogout);

  $("#btn-menu").addEventListener("click", openMobileSidebar);
  $("#sidebar-overlay").addEventListener("click", closeMobileSidebar);
  $("#btn-notif-mobile").addEventListener("click", () => showView("notifications"));
}

function initTaskForm() {
  $("#form-task").addEventListener("submit", handleAddTask);
}

function initScheduleControls() {
  $("#btn-generate-schedule").addEventListener("click", generateSchedule);
  $("#btn-simulate-delay").addEventListener("click", simulateDelay);
}

function initCalendarToggle() {
  $$(".toggle-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      $$(".toggle-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      const view = btn.dataset.calView;
      $("#calendar-daily").classList.toggle("active", view === "daily");
      $("#calendar-weekly").classList.toggle("active", view === "weekly");
    });
  });
}

function initNotifications() {
  $("#btn-clear-notifs").addEventListener("click", () => {
    state.notifications = [];
    state.seenNotifKeys.clear();
    updateNotifBadge();
    renderNotifications();
  });
}

function initSettings() {
  // Checkbox checked = dark mode ON (the default). Unchecked = preview light mode.
  $("#toggle-darkmode").addEventListener("change", (e) => {
    document.body.classList.toggle("light-mode", !e.target.checked);
  });
}

function bootstrap() {
  initLandingAndNav();
  initAuthForms();
  initSidebarNav();
  initTaskForm();
  initScheduleControls();
  initCalendarToggle();
  initNotifications();
  initSettings();

  // Poll for time-sensitive reminders every minute
  setInterval(checkReminders, 60000);
}

document.addEventListener("DOMContentLoaded", bootstrap);

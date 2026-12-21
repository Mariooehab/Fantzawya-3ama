import { controlAuth, controlDb } from "./firebase.js";
import {
  onAuthStateChanged,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut
} from "https://www.gstatic.com/firebasejs/12.6.0/firebase-auth.js";
import {
  doc,
  getDoc,
  onSnapshot,
  setDoc,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/12.6.0/firebase-firestore.js";

const CONTROL_LOGIN_USERS = {
  f3admins: "f3admins@fantzawya-control.com"
};
const OWNER_EMAIL = "f3admins@fantzawya-control.com";
let currentAdminRole = null;
const settingsRef = doc(controlDb, "appUpdates", "latest");
const $ = id => document.getElementById(id);
const loginView = $("loginView");
const controlView = $("controlView");
const logoutBtn = $("logoutBtn");
const loginStatus = $("loginStatus");
const saveStatus = $("saveStatus");
const saveBtn = $("saveBtn");
let stopListening = null;
let isSaving = false;

// Independent Control-project authentication only.

async function isAuthorized(user) {
  currentAdminRole = null;
  if (!user) return false;
  const email = (user.email || "").trim().toLowerCase();
  if (email !== "f3admins@fantzawya-control.com") return false;
  currentAdminRole = "owner";
  return true;
}

function status(node, message, kind = "") {
  node.textContent = message;
  node.className = "status " + kind;
}

async function setAuthenticatedView(user) {
  let allowed = false;
  try { allowed = await isAuthorized(user); } catch (error) { console.error(error); }
  loginView.classList.toggle("hidden", allowed);
  controlView.classList.toggle("hidden", !allowed);
  logoutBtn.classList.toggle("hidden", !allowed);
  if (!allowed && user) {
    status(loginStatus, "This account is not authorized for the control center.", "error");
    signOut(controlAuth).catch(console.error);
  }
  if (allowed) {
    startSettingsListener();
  } else {
    stopListening?.();
    stopListening = null;
  }
}

function setField(id, value) {
  const node = $(id);
  if (!node) return;
  if (node.type === "checkbox") node.checked = value === true;
  else node.value = value ?? "";
}

function toLocalDateTime(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 16);
}

let lastLoadedSettings = {};

function loadSettings(data = {}) {
  lastLoadedSettings = {
    webActive: data.webActive === true,
    webVersion: String(data.webVersion || "").trim(),
    webTitle: String(data.webTitle || "").trim(),
    webMessage: String(data.webMessage || "").trim(),
    webAnnouncementId: String(data.webAnnouncementId || "").trim()
  };
  setField("stop", data.stop);
  setField("stopTitle", data.stopTitle ?? "Fantzawya 3ama");
  setField("stopMessage", data.stopMessage ?? "الموقع متوقف مؤقتًا لإجراء تحديثات وتحسينات على النظام.");
  setField("stopEstimatedTime", data.stopEstimatedTime ?? "قريبًا");
  setField("scheduledStopAt", toLocalDateTime(data.scheduledStopAt));
  setField("scheduleNoticeEnabled", data.scheduleNoticeEnabled);
  setField("scheduleNoticeLeadMinutes", data.scheduleNoticeLeadMinutes ?? 30);
  setField("scheduleNoticeTitle", data.scheduleNoticeTitle ?? "Upcoming system update");
  setField("scheduleNoticeMessage", data.scheduleNoticeMessage ?? "Please save your study time before the update.");
  setField("studySessionsDisabled", data.studySessionsDisabled);
  setField("studySessionsDisabledMessage", data.studySessionsDisabledMessage ??
    "خدمة Study Sessions تحت التحديث مؤقتًا لحين عودة قاعدة البيانات للعمل.");
  setField("webActive", data.webActive);
  setField("webVersion", data.webVersion ?? "1.3");
  setField("webTitle", data.webTitle ?? "New Website Update");
  setField("webMessage", data.webMessage ?? "A new update is available.");
}

function startSettingsListener() {
  stopListening?.();
  stopListening = onSnapshot(settingsRef, snapshot => {
    if (!isSaving) loadSettings(snapshot.exists() ? snapshot.data() : {});
    status(saveStatus, "Connected · live settings loaded", "ok");
  }, error => {
    console.error(error);
    status(saveStatus, "Cannot read settings: " + error.message, "error");
  });
}

$("loginForm").addEventListener("submit", async event => {
  event.preventDefault();
  const button = event.submitter;
  if (button) button.disabled = true;
  status(loginStatus, "Signing in…");
  try {
    const username = $("email").value.trim().replace(/^@/, "").toLowerCase();
    const email = CONTROL_LOGIN_USERS[username];
    if (!email) throw new Error("Unknown username. Check your Control Center username.");
    const controlPassword = $("password").value;
    await signInWithEmailAndPassword(controlAuth, email, controlPassword);
    status(loginStatus, "Signed in.", "ok");
  } catch (error) {
    status(loginStatus, error.message || "Sign in failed.", "error");
  } finally {
    if (button) button.disabled = false;
  }
});

$("registerControlBtn")?.addEventListener("click", async () => {
  const username = $("email").value.trim().replace(/^@/, "").toLowerCase();
  const email = CONTROL_LOGIN_USERS[username];
  const password = $("password").value;
  if (!email) return status(loginStatus, "Only the authorized Control username can be registered.", "error");
  if (password.length < 6) return status(loginStatus, "Password must contain at least 6 characters.", "error");
  const button = $("registerControlBtn");
  button.disabled = true;
  status(loginStatus, "Creating your separate Control account…");
  try {
    await createUserWithEmailAndPassword(controlAuth, email, password);
    status(loginStatus, "Control account created and signed in.", "ok");
  } catch (error) {
    const message = error.code === "auth/email-already-in-use"
      ? "The Control account already exists. Use Sign in."
      : (error.message || "Could not create Control account.");
    status(loginStatus, message, "error");
  } finally {
    button.disabled = false;
  }
});

logoutBtn.addEventListener("click", async () => {
  await signOut(controlAuth);
});

$("settingsForm").addEventListener("submit", async event => {
  event.preventDefault();
  if (!currentAdminRole) {
    status(saveStatus, "Authorized account required.", "error");
    return;
  }
  const scheduledValue = $("scheduledStopAt").value;
  const scheduledStopAt = scheduledValue ? new Date(scheduledValue).toISOString() : "";
  const lead = Number($("scheduleNoticeLeadMinutes").value);
  if (!Number.isFinite(lead) || lead < 0 || lead > 10080) {
    status(saveStatus, "Notice lead time must be between 0 and 10080 minutes.", "error");
    return;
  }
  const webSettings = {
    webActive: $("webActive").checked,
    webVersion: $("webVersion").value.trim(),
    webTitle: $("webTitle").value.trim(),
    webMessage: $("webMessage").value.trim()
  };
  const webAnnouncementChanged =
    webSettings.webActive !== lastLoadedSettings.webActive ||
    webSettings.webVersion !== lastLoadedSettings.webVersion ||
    webSettings.webTitle !== lastLoadedSettings.webTitle ||
    webSettings.webMessage !== lastLoadedSettings.webMessage ||
    !lastLoadedSettings.webAnnouncementId;

  const payload = {
    stop: $("stop").checked,
    stopTitle: $("stopTitle").value.trim() || "Fantzawya 3ama",
    stopMessage: $("stopMessage").value.trim() || "الموقع متوقف مؤقتًا لإجراء تحديثات وتحسينات على النظام.",
    stopEstimatedTime: $("stopEstimatedTime").value.trim(),
    scheduledStopAt,
    scheduleNoticeEnabled: $("scheduleNoticeEnabled").checked,
    scheduleNoticeLeadMinutes: lead,
    scheduleNoticeTitle: $("scheduleNoticeTitle").value.trim() || "Upcoming system update",
    scheduleNoticeMessage: $("scheduleNoticeMessage").value.trim(),
    ...webSettings,
    studySessionsDisabled: $("studySessionsDisabled").checked,
    studySessionsDisabledMessage: $("studySessionsDisabledMessage").value.trim() ||
      "خدمة Study Sessions تحت التحديث مؤقتًا لحين عودة قاعدة البيانات للعمل.",
    webAnnouncementId: webAnnouncementChanged
      ? "web-" + Date.now().toString(36)
      : lastLoadedSettings.webAnnouncementId,
    updatedAt: serverTimestamp(),
    updatedBy: controlAuth.currentUser.email
  };
  saveBtn.disabled = true;
  isSaving = true;
  status(saveStatus, "Saving to Fantzawya Control…");
  try {
    await setDoc(settingsRef, payload, { merge: true });
    loadSettings(payload);
    status(saveStatus, "Saved successfully · website listener will receive the changes.", "ok");
  } catch (error) {
    console.error(error);
    status(saveStatus, "Save failed: " + error.message, "error");
  } finally {
    isSaving = false;
    saveBtn.disabled = false;
  }
});

onAuthStateChanged(controlAuth, setAuthenticatedView);
/* ====== 3D Bottom Nav + Tabs for Fantzawya Control Center ====== */
(function () {
  const nav = document.getElementById('controlNav');
  if (!nav) return;
  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.className = 'control-nav-toggle';
  toggle.setAttribute('aria-expanded', 'false');
  toggle.setAttribute('aria-controls', 'controlNav');
  toggle.innerHTML = '<span>CONTROL MENU</span><b aria-hidden="true">⌃</b>';
  nav.parentNode.insertBefore(toggle, nav);
  toggle.addEventListener('click', () => {
    const opened = nav.classList.toggle('is-open');
    toggle.classList.toggle('is-open', opened);
    toggle.setAttribute('aria-expanded', String(opened));
  });
  const links = [...nav.querySelectorAll('a[href^="#"]')];
  const panes = links.map(a => document.getElementById(a.getAttribute('href').slice(1)));

  const $ = id => document.getElementById(id);

  links.forEach(a => {
    const label = a.textContent.trim();
    a.innerHTML = '<span class="ico">' + (a.dataset.icon || '•') + '</span><span class="lbl">' + label + '</span>';
  });

  const pill = document.createElement('span');
  pill.className = 'nav-pill';
  nav.prepend(pill);

  let current = -1;

  function movePill() {
    const a = links[current];
    if (!a || !a.offsetWidth) return;
    pill.style.left = a.offsetLeft + 'px';
    pill.style.width = a.offsetWidth + 'px';
    const target = a.offsetLeft - (nav.clientWidth - a.offsetWidth) / 2;
    nav.scrollTo({ left: Math.max(0, target), behavior: 'smooth' });
  }

  function activate(i) {
    if (i < 0 || i >= links.length) i = 0;
    current = i;

    panes.forEach((p, j) => {
      if (!p) return;
      p.classList.toggle('tab-hidden', j !== i);
      if (j === i) {
        p.classList.remove('tab-in');
        void p.offsetWidth;
        p.classList.add('tab-in');
      }
    });
    links.forEach((a, j) => {
      a.classList.toggle('active', j === i);
      a.setAttribute('aria-current', j === i ? 'page' : 'false');
    });
    movePill();
  }

  links.forEach((a, i) => {
    a.addEventListener('click', e => {
      e.preventDefault();
      activate(i);
      nav.classList.remove('is-open'); toggle.classList.remove('is-open'); toggle.setAttribute('aria-expanded','false');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      history.replaceState(null, '', a.getAttribute('href'));
    });
    // ميلان 3D مع حركة الماوس
    a.addEventListener('pointermove', e => {
      if (e.pointerType === 'touch') return;
      const r = a.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width - 0.5;
      const y = (e.clientY - r.top) / r.height - 0.5;
      a.style.setProperty('--ry', (x * 22).toFixed(1) + 'deg');
      a.style.setProperty('--rx', (-y * 22).toFixed(1) + 'deg');
    });
    a.addEventListener('pointerleave', () => {
      a.style.setProperty('--rx', '0deg');
      a.style.setProperty('--ry', '0deg');
    });
  });

  // الناف مخفي لحد تسجيل الدخول، فالبيل بتتظبط أول ما يظهر
  new ResizeObserver(movePill).observe(nav);
  window.addEventListener('resize', movePill);

  const fromHash = links.findIndex(a => a.getAttribute('href') === location.hash);
  activate(fromHash >= 0 ? fromHash : 0);
})();

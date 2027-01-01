import { auth, db, controlDb } from "./firebase.js";
import { initBacklog } from "./backlog.js";

const backlogController = initBacklog(auth, db);
import {
    calculateStudyStatistics,
    formatStudyDate,
    formatStudyDuration,
    getStudyDayKey,
    normalizeStudyRecords
} from "./study-stats.js";
import {
    formatAlAdhanDate,
    isValidPrayerTime,
    isValidReligion,
    localClockToMillis,
    normalizePrayerSettings,
    parsePrayerClock,
    buildPrayerTimeline,
    shiftPrayerDate,
    zonedClockToMillis
} from "./prayer-utils.js";

import {
    createUserWithEmailAndPassword,
    signInWithEmailAndPassword,
    onAuthStateChanged,
    signOut,
    EmailAuthProvider,
    reauthenticateWithCredential,
    updateEmail,
    updatePassword,
    deleteUser,
    sendPasswordResetEmail,
    verifyPasswordResetCode,
    confirmPasswordReset,
    getIdToken,
    getIdTokenResult
} from "https://www.gstatic.com/firebasejs/12.6.0/firebase-auth.js";

import {
    doc,
    setDoc,
    getDoc,
    serverTimestamp,
    collection,
    query,
    where,
    getDocs,
    updateDoc,
    deleteDoc,
    addDoc,
    orderBy,
    limit,
    onSnapshot,
    runTransaction,
    writeBatch,
    limitToLast,
    arrayUnion,
    Timestamp
} from "https://www.gstatic.com/firebasejs/12.6.0/firebase-firestore.js";
import { createSupportChat } from "./support-chat.js?v=20261216";
import { buildDailyTotals, buildWeeklyTotals, bestStudyHour, compareWeeks, hourLabel, formatHm, recordsToCsv, dayKeyInZone } from "./premium-utils.js?v=20261220";
import { getOrCreateDeviceId, describeDevice, buildClaimDoc, sessionVerdict } from "./single-session-utils.js?v=20261219";
import { describeSession, pickNextWarning, warningCategoryTitle } from "./warnings-utils.js?v=20261218";


/* While an element is in browser fullscreen (study timer / study clock) the browser only draws that element,
   so anything appended to <body> disappears. Notices registered here are moved inside the fullscreen element
   while it is active, and back to <body> when fullscreen ends. */
const aboveFullscreenNotices = new Set();
function placeAboveFullscreen(element) {
    const host = document.fullscreenElement || document.webkitFullscreenElement || document.body;
    if (element.parentNode !== host) host.appendChild(element);
}
function keepAboveFullscreen(element) {
    aboveFullscreenNotices.add(element);
    placeAboveFullscreen(element);
}
["fullscreenchange", "webkitfullscreenchange"].forEach(eventName =>
    document.addEventListener(eventName, () => aboveFullscreenNotices.forEach(placeAboveFullscreen)));

let ownerNoticeUnsubscribe = null;
function initOwnerNotices(uid) {
    ownerNoticeUnsubscribe?.(); ownerNoticeUnsubscribe = null;
    if (!uid) return;
    const notice = document.createElement("aside");
    notice.id = "ownerPersonalNotice"; notice.hidden = true; notice.setAttribute("role", "status");
    notice.innerHTML = `<div class="web-update-announcement-card"><div class="web-update-announcement-icon">✉️</div><div class="web-update-announcement-copy"><span class="web-update-announcement-label">A MESSAGE FROM FANTZAWYA</span><strong id="ownerPersonalNoticeTitle">Announcement</strong><p id="ownerPersonalNoticeMessage"></p></div><button id="ownerPersonalNoticeClose" type="button" aria-label="Dismiss message">×</button></div>`;
    const css=document.createElement("style");
    css.textContent=`#ownerPersonalNotice{position:fixed;top:16px;left:50%;transform:translateX(-50%);z-index:2147482500;width:min(calc(100% - 24px),560px);font-family:Outfit,system-ui,sans-serif;color:#f4f7f2;pointer-events:none;animation:ownerNoticeIn .32s cubic-bezier(.2,.8,.2,1)}#ownerPersonalNotice[hidden]{display:none!important}#ownerPersonalNotice .web-update-announcement-card{position:relative;display:flex;align-items:flex-start;gap:14px;width:100%;padding:18px 62px 18px 18px;border:1px solid rgba(145,165,255,.42);border-radius:19px;background:linear-gradient(145deg,rgba(24,34,55,.98),rgba(12,19,32,.99));box-shadow:0 20px 55px rgba(0,0,0,.48),0 0 0 1px rgba(145,165,255,.08) inset;text-align:left;pointer-events:auto;backdrop-filter:blur(18px)}#ownerPersonalNotice .web-update-announcement-icon{display:grid;place-items:center;flex:none;width:44px;height:44px;border:1px solid rgba(105,226,209,.32);border-radius:14px;background:linear-gradient(145deg,rgba(105,226,209,.18),rgba(145,165,255,.13));color:#8ce9dc;font-size:22px}#ownerPersonalNotice .web-update-announcement-copy{min-width:0;flex:1}#ownerPersonalNotice .web-update-announcement-label{display:block;margin:1px 0 5px;color:#91a5ff;font-size:9px;font-weight:900;letter-spacing:1.5px}#ownerPersonalNotice .web-update-announcement-copy strong{display:block;color:#f4f7ff;font-size:16px;font-weight:900;line-height:1.35;overflow-wrap:anywhere}#ownerPersonalNotice .web-update-announcement-copy p{margin:7px 0 0;color:#c7d2e5;font-size:13px;line-height:1.7;white-space:pre-wrap;overflow-wrap:anywhere}#ownerPersonalNotice #ownerPersonalNoticeClose{position:absolute;top:10px;right:10px;display:grid;place-items:center;width:34px;height:34px;margin:0;padding:0;border:1px solid rgba(255,255,255,.14);border-radius:11px;background:rgba(255,255,255,.07);color:#dce5f4;font-family:Arial,sans-serif;font-size:25px;font-weight:400;line-height:1;cursor:pointer;appearance:none;transition:background .18s,border-color .18s,color .18s,transform .18s;box-shadow:none}#ownerPersonalNotice #ownerPersonalNoticeClose:hover{border-color:rgba(255,127,145,.65);background:rgba(255,127,145,.16);color:#ff9eaa;transform:rotate(90deg)}#ownerPersonalNotice #ownerPersonalNoticeClose:focus-visible{outline:2px solid #91a5ff;outline-offset:3px}#ownerPersonalNotice p{white-space:pre-wrap;overflow-wrap:anywhere}@keyframes ownerNoticeIn{from{opacity:0;transform:translate(-50%,-12px) scale(.98)}to{opacity:1;transform:translate(-50%,0) scale(1)}}@media(max-width:520px){#ownerPersonalNotice{top:10px}#ownerPersonalNotice .web-update-announcement-card{gap:10px;padding:15px 54px 15px 13px;border-radius:16px}#ownerPersonalNotice .web-update-announcement-icon{width:38px;height:38px;font-size:19px}#ownerPersonalNotice .web-update-announcement-copy strong{font-size:14px}#ownerPersonalNotice .web-update-announcement-copy p{font-size:12px}#ownerPersonalNotice #ownerPersonalNoticeClose{top:8px;right:8px;width:32px;height:32px}}`;
    document.head.append(css); document.body.append(notice);
    let activeId="";
    notice.querySelector("#ownerPersonalNoticeClose").addEventListener("click",async()=>{
        const id=activeId; notice.hidden=true;
        if(id)try{await updateDoc(doc(db,"privateMessages",id),{read:true,readAt:serverTimestamp()});}catch(e){console.error("Could not dismiss owner notice",e);}
    });
    ownerNoticeUnsubscribe=onSnapshot(query(collection(db,"privateMessages"),where("recipientUid","==",uid)),snapshot=>{
        if(auth.currentUser?.uid!==uid)return;
        const item=snapshot.docs.map(d=>({id:d.id,...d.data()})).filter(m=>m.read!==true).sort((a,b)=>(b.createdAt?.toMillis?.()||0)-(a.createdAt?.toMillis?.()||0))[0];
        if(!item){notice.hidden=true;activeId="";return;}
        activeId=item.id;
        notice.querySelector("#ownerPersonalNoticeTitle").textContent=item.title||"A message for you";
        notice.querySelector("#ownerPersonalNoticeMessage").textContent=(item.body||"")+"\n\nWREITEN BY: "+(item.writtenBy||item.senderName||"Fantzawya Team");
        notice.hidden=false;
    },error=>console.error("Owner notice listener failed",error));
}

/* MEMBER WARNINGS: a private warning sent from the owner console shows up only in the recipient's account.
   "Contact Support" marks it as seen and opens the Help & Support page. */
let userWarningUnsubscribe = null;
let userWarningUid = null;
const dismissedWarningIds = new Set();
function initUserWarnings(uid) {
    // The auth callback can fire more than once for the same member: keep the live listener and the open message.
    if (uid && uid === userWarningUid && userWarningUnsubscribe) return;
    userWarningUnsubscribe?.(); userWarningUnsubscribe = null;
    userWarningUid = uid || null;
    document.getElementById("userWarningModal")?.setAttribute("hidden", "");
    if (!uid) return;
    let modal = document.getElementById("userWarningModal");
    if (!modal) {
        modal = document.createElement("div");
        modal.id = "userWarningModal"; modal.hidden = true;
        modal.setAttribute("role", "alertdialog"); modal.setAttribute("aria-modal", "true");
        modal.setAttribute("aria-labelledby", "userWarningTitle"); modal.setAttribute("aria-describedby", "userWarningReason");
        modal.innerHTML = `<div class="user-warning-card"><div class="user-warning-icon" aria-hidden="true">⚠️</div><div class="user-warning-copy"><span class="user-warning-label">OFFICIAL WARNING</span><strong id="userWarningTitle">Warning</strong><p id="userWarningReason" dir="auto"></p><small id="userWarningSession"></small></div><div class="user-warning-actions"><button id="userWarningSupport" type="button">Contact Support</button><button id="userWarningAck" type="button">I understand</button></div></div>`;
        const css = document.createElement("style");
        css.textContent = `#userWarningModal{position:fixed;inset:0;z-index:2147482600;display:flex;align-items:center;justify-content:center;padding:18px;background:rgba(4,6,10,.78);backdrop-filter:blur(6px);font-family:Outfit,system-ui,sans-serif;color:#f4f7f2}#userWarningModal[hidden]{display:none!important}#userWarningModal .user-warning-card{width:min(100%,460px);max-height:calc(100vh - 36px);overflow:auto;padding:24px;border:1px solid rgba(251,191,36,.5);border-radius:22px;background:linear-gradient(145deg,rgba(38,29,14,.98),rgba(16,14,12,.99));box-shadow:0 24px 80px rgba(0,0,0,.6),0 0 0 1px rgba(251,191,36,.08) inset;animation:userWarningIn .28s cubic-bezier(.2,.8,.2,1)}#userWarningModal .user-warning-icon{display:grid;place-items:center;width:52px;height:52px;margin-bottom:14px;border-radius:16px;border:1px solid rgba(251,191,36,.4);background:rgba(251,191,36,.12);font-size:26px}#userWarningModal .user-warning-label{display:block;margin-bottom:6px;color:#fbbf24;font-size:10px;font-weight:900;letter-spacing:1.6px}#userWarningModal .user-warning-copy strong{display:block;font-size:19px;font-weight:900;line-height:1.35;color:#fff7e6;overflow-wrap:anywhere}#userWarningModal .user-warning-copy p{margin:10px 0 0;color:#e8dfcc;font-size:14px;line-height:1.75;white-space:pre-wrap;overflow-wrap:anywhere}#userWarningModal .user-warning-copy small{display:block;margin-top:12px;color:#b9ad92;font-size:12px;overflow-wrap:anywhere}#userWarningModal .user-warning-copy small:empty{display:none}#userWarningModal .user-warning-actions{display:flex;gap:10px;flex-wrap:wrap;margin-top:20px}#userWarningModal .user-warning-actions button{flex:1 1 150px;margin:0;padding:12px 16px;border-radius:12px;font:inherit;font-size:14px;font-weight:800;cursor:pointer;transition:filter .18s,transform .18s}#userWarningModal .user-warning-actions button:hover{filter:brightness(1.12);transform:translateY(-1px)}#userWarningModal .user-warning-actions button:focus-visible{outline:2px solid #fbbf24;outline-offset:3px}#userWarningSupport{border:0;background:linear-gradient(110deg,#f59e0b,#ef4444);color:#fff}#userWarningAck{border:1px solid rgba(255,255,255,.18);background:rgba(255,255,255,.07);color:#f4f7f2}@keyframes userWarningIn{from{opacity:0;transform:translateY(10px) scale(.98)}to{opacity:1;transform:none}}`;
        document.head.append(css); document.body.append(modal);
        keepAboveFullscreen(modal);
    }
    let activeId = "";
    const acknowledge = async openSupport => {
        const id = activeId;
        if (id) dismissedWarningIds.add(id);
        modal.hidden = true; activeId = "";
        if (openSupport) showPage("help");
        if (id) {
            try { await updateDoc(doc(db, "userWarnings", id), { read: true, readAt: serverTimestamp() }); }
            catch (error) { console.error("Could not mark the warning as seen", error); }
        }
    };
    modal.querySelector("#userWarningSupport").onclick = () => acknowledge(true);
    modal.querySelector("#userWarningAck").onclick = () => acknowledge(false);
    userWarningUnsubscribe = onSnapshot(query(collection(db, "userWarnings"), where("recipientUid", "==", uid)), snapshot => {
        if (auth.currentUser?.uid !== uid) return;
        const items = snapshot.docs.map(d => ({ id: d.id, ...d.data() })).filter(item => !dismissedWarningIds.has(item.id));
        const item = pickNextWarning(items);
        if (!item) {
            // An empty snapshot served from the local cache is not proof that the warning is gone.
            if (snapshot.metadata.fromCache) return;
            modal.hidden = true; activeId = ""; return;
        }
        if (activeId === item.id && !modal.hidden) return;
        activeId = item.id;
        modal.querySelector("#userWarningTitle").textContent = "Warning: " + warningCategoryTitle(item.category);
        modal.querySelector("#userWarningReason").textContent = item.reason || "";
        modal.querySelector("#userWarningSession").textContent = describeSession(item.sessionSummary);
        modal.hidden = false;
        modal.querySelector("#userWarningSupport").focus({ preventScroll: true });
    }, error => console.error("Warning listener failed", error));
}

/* ELEMENTS */
const authContainer = document.getElementById("authContainer");
const dashboard = document.getElementById("dashboard");
const mobileNav = document.getElementById("mobileNav");
const loginForm = document.getElementById("loginForm");
const registerForm = document.getElementById("registerForm");
const tabs = document.querySelectorAll(".tab");
const message = document.getElementById("message");
const logoutBtn = document.getElementById("logoutBtn");
const mobileLogoutBtn = document.getElementById("mobileLogoutBtn");
const saveExamBtn = document.getElementById("saveExamBtn");
const examDateInput = document.getElementById("examDate");



// GLOBAL MAINTENANCE MODE
// Local development bypass: maintenance never blocks localhost, but remains active on the published website.
const isLocalDevelopment = ["localhost", "127.0.0.1", "::1"].includes(window.location.hostname);
const maintenanceOverlay = document.createElement("section");
maintenanceOverlay.id = "maintenanceModeOverlay";
maintenanceOverlay.hidden = true;
maintenanceOverlay.setAttribute("role", "alertdialog");
maintenanceOverlay.setAttribute("aria-modal", "true");
maintenanceOverlay.setAttribute("aria-labelledby", "maintenanceModeTitle");
maintenanceOverlay.innerHTML = `
  <div class="maintenance-mode-card">
    <div class="maintenance-mode-icon" aria-hidden="true">🛠️</div>
    <p class="maintenance-mode-eyebrow">SYSTEM UPDATE</p>
    <h1 id="maintenanceModeTitle">Fantzawya 3ama</h1>
    <p id="maintenanceModeMessage">الموقع متوقف مؤقتًا لإجراء تحديثات وتحسينات على النظام.</p>
    <p id="maintenanceModeEta" class="maintenance-mode-eta" hidden></p>
    <div class="maintenance-mode-status"><span></span> UNDER MAINTENANCE</div>
    <button id="maintenanceModeRetry" type="button">CHECK AGAIN</button>
    <p class="maintenance-mode-footer">Please try again later.</p>
  </div>`;
const maintenanceNotice = document.createElement("aside");
maintenanceNotice.id = "maintenanceScheduledNotice";
maintenanceNotice.hidden = true;
maintenanceNotice.setAttribute("role", "status");
maintenanceNotice.innerHTML = `
  <div class="maintenance-scheduled-content">
    <div class="maintenance-scheduled-icon">🔔</div>
    <div class="maintenance-scheduled-copy">
      <strong id="maintenanceNoticeTitle">Upcoming update</strong>
      <p id="maintenanceNoticeMessage"></p>
      <small id="maintenanceNoticeTime"></small>
    </div>
    <button id="maintenanceNoticeClose" type="button" aria-label="Dismiss notification">×</button>
  </div>`;
const maintenanceStyle = document.createElement("style");
maintenanceStyle.textContent = `
  #maintenanceModeOverlay{position:fixed;inset:0;z-index:2147483647;display:flex;align-items:center;justify-content:center;padding:22px;background:radial-gradient(ellipse at 50% 0%,rgba(190,255,0,.12),transparent 48%),#090b0d;color:#f4f7f2;font-family:Outfit,system-ui,sans-serif}
  #maintenanceModeOverlay[hidden],#maintenanceScheduledNotice[hidden]{display:none!important}
  .maintenance-mode-card{width:min(100%,520px);padding:clamp(28px,6vw,52px);text-align:center;border:1px solid rgba(190,255,0,.28);border-radius:26px;background:linear-gradient(145deg,#171c1b,#101313);box-shadow:0 24px 90px rgba(0,0,0,.55),0 0 50px rgba(190,255,0,.07)}
  .maintenance-mode-icon{display:grid;place-items:center;width:76px;height:76px;margin:0 auto 24px;border-radius:22px;background:rgba(190,255,0,.12);color:#caff45;font-size:38px}
  .maintenance-mode-eyebrow{margin:0 0 12px;color:#caff45;font-size:10px;font-weight:900;letter-spacing:2.2px}
  #maintenanceModeTitle{margin:0 0 16px;font-size:clamp(27px,6vw,40px);font-weight:900;letter-spacing:-1px}
  #maintenanceModeMessage{margin:0 auto;max-width:390px;color:#b9c2bd;font-size:15px;line-height:1.9;white-space:pre-wrap}
  .maintenance-mode-eta{margin:14px 0 0;color:#caff45;font-size:12px;font-weight:800}
  .maintenance-mode-status{display:inline-flex;align-items:center;gap:9px;margin:27px 0 22px;padding:9px 13px;border:1px solid rgba(255,190,80,.25);border-radius:99px;color:#ffe08a;font-size:10px;font-weight:900;letter-spacing:1.2px}
  .maintenance-mode-status span{width:7px;height:7px;border-radius:50%;background:#ffd34e;box-shadow:0 0 12px #ffd34e}
  #maintenanceModeRetry{display:block;width:100%;padding:14px 18px;border:0;border-radius:13px;background:#caff45;color:#10140a;font-weight:900;letter-spacing:1px}
  .maintenance-mode-footer{margin:19px 0 0;color:#77817b;font-size:11px}
  #maintenanceScheduledNotice{position:fixed;top:18px;left:50%;transform:translateX(-50%);z-index:2147483000;width:min( calc(100% - 28px),560px);font-family:Outfit,system-ui,sans-serif;color:#f4f7f2}
  .maintenance-scheduled-content{display:flex;align-items:flex-start;gap:13px;padding:16px 17px;border:1px solid rgba(202,255,69,.32);border-radius:17px;background:rgba(17,22,19,.97);box-shadow:0 14px 45px rgba(0,0,0,.38);backdrop-filter:blur(14px)}
  .maintenance-scheduled-icon{font-size:22px}
  .maintenance-scheduled-copy{flex:1;min-width:0}
  .maintenance-scheduled-copy strong{display:block;color:#caff45;font-size:13px;font-weight:900}
  .maintenance-scheduled-copy p{margin:5px 0;color:#e0e7e1;font-size:13px;line-height:1.6}
  .maintenance-scheduled-copy small{color:#a5b19f;font-size:11px}
  #maintenanceNoticeClose{border:0;background:transparent;color:#aab4aa;font-size:24px;line-height:1;cursor:pointer}
  @media(max-width:480px){.maintenance-mode-card{padding:30px 22px;border-radius:20px}#maintenanceScheduledNotice{top:10px}}
`;
document.head.appendChild(maintenanceStyle);
document.body.appendChild(maintenanceOverlay);
document.body.appendChild(maintenanceNotice);
// Both must stay visible while the study timer / study clock is in browser fullscreen.
keepAboveFullscreen(maintenanceOverlay);
keepAboveFullscreen(maintenanceNotice);

let maintenanceModeActive = false;
let studySessionsDisabled = false;
let studySessionsDisabledMessage = "جلسات المذاكرة تحت الصيانة حاليًا. تقدر تستخدم Study Timer لحد ما الخدمة ترجع.";
let maintenanceModeUnsubscribe = null;
let maintenanceScheduleTimer = null;
let latestMaintenanceUpdate = {};
let maintenanceNoticeDismissedFor = "";

function renderMaintenanceMode(update = {}) {
    latestMaintenanceUpdate = update || {};
    const wasStudySessionsDisabled = studySessionsDisabled;
    studySessionsDisabled = update.studySessionsDisabled === true;
    studySessionsDisabledMessage = String(update.studySessionsDisabledMessage || "جلسات المذاكرة تحت الصيانة حاليًا. تقدر تستخدم Study Timer لحد ما الخدمة ترجع.").trim();
    if (studySessionsDisabled && !wasStudySessionsDisabled && document.querySelector('.app-page.active')?.dataset.page === "challenges") {
        showPage("overview");
        showAppPopup(studySessionsDisabledMessage, { error: true });
    }
    const now = Date.now();
    const scheduledStop = update.scheduledStopAt ? new Date(update.scheduledStopAt).getTime() : NaN;
    const leadMinutes = Math.max(0, Number(update.scheduleNoticeLeadMinutes ?? 30) || 0);
    const noticeStartsAt = scheduledStop - leadMinutes * 60 * 1000;
    const hasSchedule = Number.isFinite(scheduledStop);
    // Scheduled notices are informational only. Only the dedicated manual
    // maintenance switch (stop) is allowed to block website access.
    const manuallyStopped = update.stop === true;
    const shouldStop = manuallyStopped;

    const title = document.getElementById("maintenanceModeTitle");
    const messageText = document.getElementById("maintenanceModeMessage");
    if (title) title.textContent = String(update.stopTitle || "Fantzawya 3ama").trim();
    if (messageText) messageText.textContent = String(update.stopMessage || "الموقع متوقف مؤقتًا لإجراء تحديثات وتحسينات على النظام.").trim();
    const eta = document.getElementById("maintenanceModeEta");
    const etaText = String(update.stopEstimatedTime || "").trim();
    if (eta) {
        eta.textContent = etaText ? "EXPECTED RETURN: " + etaText : "";
        eta.hidden = !etaText;
    }
    // Keep maintenance bypassed on localhost, while still allowing the scheduled notice to be previewed.
    maintenanceOverlay.hidden = isLocalDevelopment || !shouldStop;
    maintenanceModeActive = shouldStop && !isLocalDevelopment;

    const noticeEnabled = update.scheduleNoticeEnabled === true;
    const noticeIsDue = noticeEnabled && hasSchedule && now < scheduledStop && !shouldStop;
    const notice = document.getElementById("maintenanceScheduledNotice");
    const scheduleKey = String(update.scheduledStopAt || "");
    if (maintenanceNoticeDismissedFor !== scheduleKey && noticeIsDue) {
        const noticeTitle = document.getElementById("maintenanceNoticeTitle");
        const noticeMessage = document.getElementById("maintenanceNoticeMessage");
        const noticeTime = document.getElementById("maintenanceNoticeTime");
        if (noticeTitle) noticeTitle.textContent = String(update.scheduleNoticeTitle || "Upcoming system update");
        if (noticeMessage) noticeMessage.textContent = String(update.scheduleNoticeMessage || "Please save your study time and get ready for the upcoming update.");
        if (noticeTime) noticeTime.textContent = "Scheduled: " + new Date(scheduledStop).toLocaleString();
        notice.hidden = false;
    } else {
        notice.hidden = true;
    }

    if (maintenanceScheduleTimer) window.clearTimeout(maintenanceScheduleTimer);
    const nextTransition = noticeEnabled && hasSchedule
        ? (now < noticeStartsAt ? noticeStartsAt : (now < scheduledStop ? scheduledStop : null))
        : null;
    if (nextTransition && !isLocalDevelopment) {
        maintenanceScheduleTimer = window.setTimeout(() => renderMaintenanceMode(latestMaintenanceUpdate), Math.min(nextTransition - now + 50, 2147483000));
    }
}

document.getElementById("maintenanceNoticeClose")?.addEventListener("click", () => {
    maintenanceNoticeDismissedFor = String(latestMaintenanceUpdate.scheduledStopAt || "");
    maintenanceNotice.hidden = true;
});

function startMaintenanceModeListener() {
    maintenanceModeUnsubscribe?.();
    maintenanceModeUnsubscribe = onSnapshot(
        doc(controlDb, "appUpdates", "latest"),
        snapshot => renderMaintenanceMode(snapshot.exists() ? snapshot.data() : {}),
        error => {
            // The control project is an optional control plane. If it is
            // unavailable (for example, rules are not published yet), never
            // take the public study website offline.
            console.error("Maintenance settings unavailable; keeping the website accessible:", error);
            maintenanceOverlay.hidden = true;
            maintenanceModeActive = false;
        }
    );
}

document.getElementById("maintenanceModeRetry")?.addEventListener("click", () => {
    const button = document.getElementById("maintenanceModeRetry");
    if (button) button.textContent = "CHECKING...";
    startMaintenanceModeListener();
    if (button) window.setTimeout(() => { button.textContent = "CHECK AGAIN"; }, 1200);
});

// Website update announcement from the separate control database (web only).
const webUpdateNotice = document.createElement("aside");
webUpdateNotice.id = "webUpdateAnnouncement";
webUpdateNotice.hidden = true;
webUpdateNotice.setAttribute("role", "presentation");
webUpdateNotice.innerHTML = `
  <div class="web-update-announcement-backdrop">
    <section class="web-update-announcement-card" role="dialog" aria-modal="true" aria-labelledby="webUpdateAnnouncementHeading">
      <button id="webUpdateAnnouncementClose" type="button" aria-label="Close update announcement">×</button>
      <div class="web-update-announcement-icon">✦</div>
      <span class="web-update-announcement-label">FANTZAWYA 3AMA · WHAT'S NEW</span>
      <h2 id="webUpdateAnnouncementHeading">NEW UPDATE</h2>
      <strong id="webUpdateAnnouncementTitle">New Website Update</strong>
      <p id="webUpdateAnnouncementMessage"></p>
      <small id="webUpdateAnnouncementVersion"></small>
      <button class="web-update-announcement-done" id="webUpdateAnnouncementDone" type="button">GOT IT</button>
    </section>
  </div>`;
const webUpdateStyle = document.createElement("style");
webUpdateStyle.textContent = `
  #webUpdateAnnouncement{position:fixed;inset:0;z-index:2147482000;font-family:Outfit,system-ui,sans-serif;color:#f4f7f2}
  #webUpdateAnnouncement[hidden]{display:none!important}
  .web-update-announcement-backdrop{position:absolute;inset:0;display:grid;place-items:center;padding:22px;background:rgba(3,8,13,.78);backdrop-filter:blur(9px);-webkit-backdrop-filter:blur(9px);animation:webUpdateFade .25s ease}
  .web-update-announcement-card{position:relative;display:flex;flex-direction:column;align-items:center;gap:12px;width:min(100%,620px);max-height:min(86vh,760px);overflow-y:auto;padding:42px 38px 32px;border:1px solid rgba(103,232,249,.42);border-radius:28px;background:radial-gradient(ellipse at 50% 0%,rgba(41,104,117,.25),transparent 52%),linear-gradient(145deg,#172631,#101720 72%);box-shadow:0 30px 100px rgba(0,0,0,.62);text-align:center;animation:webUpdatePop .32s cubic-bezier(.2,.8,.2,1)}
  .web-update-announcement-icon{display:grid;place-items:center;width:68px;height:68px;border:1px solid rgba(103,232,249,.45);border-radius:22px;background:rgba(103,232,249,.12);color:#67e8f9;font-size:36px;box-shadow:0 0 38px rgba(103,232,249,.12)}
  .web-update-announcement-label{color:#67e8f9;font-size:11px;font-weight:900;letter-spacing:2.6px}
  #webUpdateAnnouncementHeading{margin:0;color:#f4f7f2;font-size:clamp(27px,5vw,42px);font-weight:1000;letter-spacing:1.5px;line-height:1.1}
  .web-update-announcement-card strong{display:block;color:#eaf5f4;font-size:clamp(18px,3vw,23px);font-weight:900;line-height:1.35}
  .web-update-announcement-card p{width:100%;max-width:490px;margin:0;color:#c3ced6;font-size:clamp(14px,2vw,16px);line-height:1.85;white-space:pre-wrap;overflow-wrap:anywhere}
  .web-update-announcement-card small{color:#91dce8;font-size:11px;font-weight:900;letter-spacing:1.5px}
  #webUpdateAnnouncementClose{position:absolute;top:14px;right:14px;width:38px;height:38px;border:1px solid rgba(255,255,255,.14);border-radius:12px;background:rgba(255,255,255,.06);color:#dce8e8;font-size:26px;line-height:1;cursor:pointer}
  #webUpdateAnnouncementClose:hover{background:rgba(255,255,255,.13)}
  .web-update-announcement-done{min-width:150px;margin-top:8px;padding:13px 26px;border:1px solid rgba(103,232,249,.5);border-radius:13px;background:linear-gradient(135deg,#67e8f9,#36b8c9);color:#07151b;font-size:12px;font-weight:1000;letter-spacing:1.5px;cursor:pointer;box-shadow:0 8px 25px rgba(54,184,201,.2)}
  .web-update-announcement-done:hover{filter:brightness(1.08);transform:translateY(-1px)}
  @keyframes webUpdateFade{from{opacity:0}to{opacity:1}}
  @keyframes webUpdatePop{from{opacity:0;transform:translateY(18px) scale(.96)}to{opacity:1;transform:translateY(0) scale(1)}}
  @media(max-width:520px){.web-update-announcement-backdrop{padding:14px}.web-update-announcement-card{gap:10px;padding:38px 20px 24px;border-radius:22px;max-height:88vh}.web-update-announcement-icon{width:56px;height:56px;border-radius:18px;font-size:30px}.web-update-announcement-label{font-size:9px;letter-spacing:1.8px}}
`;
document.head.appendChild(webUpdateStyle);
document.body.appendChild(webUpdateNotice);
keepAboveFullscreen(webUpdateNotice);
let webUpdateUnsubscribe = null;
let dismissedWebUpdateKey = "";
let latestWebUpdateKey = "";
try { dismissedWebUpdateKey = localStorage.getItem("fantzawyaDismissedWebUpdate") || ""; } catch {}
function getWebUpdateKey(data = {}) {
    const announcementId = String(data.webAnnouncementId || "").trim();
    if (announcementId) return "announcement:" + announcementId;
    const version = String(data.webVersion || "").trim();
    if (version) return "version:" + version;
    // A fallback key ensures the close button still works if no version was entered.
    return "content:" + String(data.webTitle || "New Website Update").trim()
        + "|" + String(data.webMessage || "A new update is available.").trim();
}
function renderWebUpdateAnnouncement(data = {}) {
    const enabled = data.webActive === true && !window.Capacitor?.isNativePlatform?.();
    latestWebUpdateKey = getWebUpdateKey(data);
    const alreadyDismissed = latestWebUpdateKey === dismissedWebUpdateKey;
    webUpdateNotice.hidden = !enabled || alreadyDismissed;
    const title = document.getElementById("webUpdateAnnouncementTitle");
    const messageText = document.getElementById("webUpdateAnnouncementMessage");
    const versionText = document.getElementById("webUpdateAnnouncementVersion");
    const version = String(data.webVersion || "").trim();
    if (title) title.textContent = String(data.webTitle || "New Website Update");
    if (messageText) messageText.textContent = String(data.webMessage || "A new update is available.");
    if (versionText) versionText.textContent = version ? "VERSION " + version : "";
}
function dismissWebUpdateAnnouncement() {
    dismissedWebUpdateKey = latestWebUpdateKey;
    try { localStorage.setItem("fantzawyaDismissedWebUpdate", dismissedWebUpdateKey); } catch {}
    webUpdateNotice.hidden = true;
}
document.getElementById("webUpdateAnnouncementClose")?.addEventListener("click", dismissWebUpdateAnnouncement);
document.getElementById("webUpdateAnnouncementDone")?.addEventListener("click", dismissWebUpdateAnnouncement);
webUpdateNotice.addEventListener("click", event => {
    if (event.target.classList.contains("web-update-announcement-backdrop")) dismissWebUpdateAnnouncement();
});
document.addEventListener("keydown", event => {
    if (event.key === "Escape" && !webUpdateNotice.hidden) dismissWebUpdateAnnouncement();
});
function startWebUpdateListener() {
    webUpdateUnsubscribe?.();
    webUpdateUnsubscribe = onSnapshot(doc(controlDb, "appUpdates", "latest"), snapshot => {
        const data = snapshot.exists() ? snapshot.data() : {};
        renderWebUpdateAnnouncement(data);
    }, error => console.error("Website update announcement could not be loaded:", error));
}

// Maintenance and scheduled notices are controlled by the separate Fantzawya Control project.
if (window.Capacitor?.isNativePlatform?.()) {
    maintenanceOverlay.hidden = true;
    maintenanceNotice.hidden = true;
} else {
    startMaintenanceModeListener();
    startWebUpdateListener();
}


/* PAGE NAVIGATION */
let supportChatController = null; // created near the admin panel code once every dependency exists
function showPage(pageName) {
    const validPages = ["overview", "study", "prayers", "exams", "challenges", "leaderboard", "friends", "blocks", "league", "todo", "backlog", "profile", "help", "admin"];
    const canOpenPrayerPage = pageName !== "prayers" || currentProfile?.religion === "muslim";
    const canOpenAdminPage = pageName !== "admin" || ["owner", "owner_wife", "admin", "custom_admin"].includes(fantzawyaAdminRole);
    if (pageName === "challenges" && studySessionsDisabled) {
        pageName = "overview";
        showAppPopup(studySessionsDisabledMessage, { error: true });
    }
    const selected = validPages.includes(pageName) && canOpenPrayerPage && canOpenAdminPage ? pageName : "overview";
    document.querySelectorAll(".app-page").forEach(page => page.classList.toggle("active", page.dataset.page === selected));
    document.querySelectorAll("[data-page]").forEach(link => link.classList.toggle("active", link.dataset.page === selected));
    const titles = { overview: "Dashboard", study: "Study Timer", prayers: "Prayers", exams: "Exam Countdown", challenges: "Study Session", leaderboard: "All-time Leaderboard", friends: "Friends", blocks: "Blocked Members", league: "Study League", todo: "To-do & Notes", backlog: "المتراكم", profile: "My Profile", help: "Help & Support", admin: "Admin Control Center" };
    const heading = document.querySelector(".topbar h2");
    if (heading) heading.textContent = titles[selected];
    if (history.replaceState) history.replaceState(null, "", `#${selected}`);
    window.scrollTo({ top: 0, behavior: "smooth" });
    if (selected === "prayers") updatePrayerPage();
    if (selected === "backlog") backlogController.load();
    if (selected === "blocks") loadBlockedMembers();
    if (selected === "leaderboard") loadWeeklyLeaderboard(auth.currentUser?.uid);
    // The support chat only listens to Firestore while its page is on screen.
    if (selected === "help") supportChatController?.open();
    else supportChatController?.close();
}
document.querySelectorAll(".nav-link[data-page], .mobile-nav-link[data-page]").forEach(link => {
    link.addEventListener("click", event => {
        event.preventDefault();
        showPage(link.dataset.page);
        if (link.dataset.page === "admin") fantzawyaOpenAdminPanel();
    });
});

window.addEventListener("hashchange", () => {
    const pageFromHash = location.hash.replace("#", "");
    const hashToPage = { study: "study", studyTimer: "study", profileSettings: "profile" };
    const targetPage = hashToPage[pageFromHash] || pageFromHash || "overview";
    showPage(targetPage);
    if (targetPage === "admin") fantzawyaOpenAdminPanel();
});

const countdownModeBtn = document.getElementById("countdownModeBtn");
const stopwatchModeBtn = document.getElementById("stopwatchModeBtn");
const untilModeBtn = document.getElementById("untilModeBtn");
const untilDateTimeInput = document.getElementById("untilDateTime");
const timerSetup = document.getElementById("timerSetup");
const timerHoursInput = document.getElementById("timerHours");
const timerMinutesInput = document.getElementById("timerMinutes");
const timerSecondsInput = document.getElementById("timerSeconds");
const timerBreakIntervalHoursInput = document.getElementById("timerBreakIntervalHours");
const timerBreakIntervalMinutesInput = document.getElementById("timerBreakIntervalMinutes");
const timerBreakMinutesInput = document.getElementById("timerBreakMinutes");
const timerDisplay = document.getElementById("timerDisplay");
const timerState = document.getElementById("timerState");
const timerModeCaption = document.getElementById("timerModeCaption");
const timerProgress = document.getElementById("timerProgress");
const timerStartBtn = document.getElementById("timerStartBtn");
const timerPauseBtn = document.getElementById("timerPauseBtn");
const timerResumeBtn = document.getElementById("timerResumeBtn");
const timerFinishBtn = document.getElementById("timerFinishBtn");
const timerResetBtn = document.getElementById("timerResetBtn");
const timerStartBreakBtn = document.getElementById("timerStartBreakBtn");
const timerStartStudyBtn = document.getElementById("timerStartStudyBtn");
const timerAddTimeControl = document.getElementById("timerAddTimeControl");
const timerAddTimeSelect = document.getElementById("timerAddTimeSelect");
const timerAddTimeCustomInput = document.getElementById("timerAddTimeCustom");
const timerAddTimeBtn = document.getElementById("timerAddTimeBtn");
const timerMessage = document.getElementById("timerMessage");

let currentProfile = null;
function updatePrayerNavigationVisibility() {
    const visible = currentProfile?.religion === "muslim";
    document.querySelectorAll(".prayer-nav-link").forEach(link => {
        link.hidden = !visible;
    });
    if (!visible && location.hash === "#prayers") showPage("overview");
}
// The owner identity is resolved from the authenticated account, then published
// in publicProfiles so every member (including newly registered members) can see it.
const OWNER_EMAIL = "untiban59@gmail.com";
const OWNER_WIFE_EMAIL = "jroro1681@gmail.com";
const isOwnerAccount = user => (user?.email || "").trim().toLowerCase() === OWNER_EMAIL;
const hasOwnerPrivileges = user => isOwnerAccount(user) || (user?.uid === auth.currentUser?.uid && fantzawyaAdminRole === "owner_wife");
function getLocalStudyTimeZone() {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
}

function appendOwnerTag(target, text = "👑 OWNER & MAKER", extraClass = "") {
    if (!target || target.querySelector?.(".owner-tag")) return;
    const tag = document.createElement("span");
    tag.className = `owner-tag ${extraClass}`.trim();
    tag.textContent = text;
    tag.setAttribute("aria-label", "Website owner and maker");
    target.append(tag);
}

function appendCustomAdminTag(target, profile = {}) {
    if (!target || target.querySelector?.(".owner-tag") || !profile.adminRoleName) return;
    const tag = document.createElement("span");
    tag.className = "owner-tag custom-admin-tag";
    tag.textContent = (profile.adminRoleIcon || "🛡️") + " " + String(profile.adminRoleName).toUpperCase();
    tag.style.setProperty("--custom-role-color", /^#[0-9a-f]{6}$/i.test(profile.adminRoleColor || "") ? profile.adminRoleColor : "#8b5cf6");
    target.append(tag);
}

const requiredReligionDialog = document.getElementById("requiredReligionDialog");
const requiredReligionSelect = document.getElementById("requiredReligionSelect");
const requiredReligionSave = document.getElementById("requiredReligionSave");
const requiredReligionError = document.getElementById("requiredReligionError");
requiredReligionDialog?.addEventListener("cancel", event => event.preventDefault());

function chooseRequiredReligion(user, persistReligion) {
    if (!requiredReligionDialog || !requiredReligionSelect || !requiredReligionSave) {
        return Promise.reject(new Error("The required religion selection dialog is unavailable."));
    }

    requiredReligionSelect.value = "";
    requiredReligionError.textContent = "";
    requiredReligionSave.disabled = false;
    requiredReligionSave.textContent = "SAVE & CONTINUE";
    requiredReligionDialog.showModal();

    return new Promise(resolve => {
        requiredReligionSave.onclick = async () => {
            const religion = requiredReligionSelect.value;
            if (!isValidReligion(religion)) {
                requiredReligionError.textContent = "Choose Muslim or Christian to continue.";
                return;
            }
            requiredReligionSave.disabled = true;
            requiredReligionSave.textContent = "SAVING...";
            requiredReligionError.textContent = "";
            try {
                if (auth.currentUser?.uid !== user.uid) throw new Error("Your sign-in changed. Please sign in again.");
                await persistReligion(religion);
                requiredReligionDialog.close();
                resolve(religion);
            } catch (error) {
                console.error("Could not save required religion:", error);
                requiredReligionError.textContent = error.code === "permission-denied"
                    ? "Firestore denied this update. Publish the current Firestore Rules and retry."
                    : `Could not save your choice (${error.code || "error"}). Check your connection and retry.`;
                requiredReligionSave.disabled = false;
                requiredReligionSave.textContent = "SAVE & CONTINUE";
            }
        };
    });
}

let authFlowInProgress = false;
let activeAuthUid = null;
let dashboardLoadedUid = null;
let countdownInterval = null;
let timerInterval = null;
let timerMode = "countdown";
let activeSession = null;
let finishingSession = false;
let startingSession = false;

let appPopupResolver = null;
let appPopupLastMessage = "";

function showAppPopup(text, { error = false, confirm = false, title = "Fantzawya", okLabel = null, cancelLabel = "Cancel" } = {}) {
    const modal = document.getElementById("appMessageModal");
    if (!modal) return Promise.resolve(true);
    if (appPopupResolver) { appPopupResolver(false); appPopupResolver = null; }
    document.getElementById("appMessageTitle").textContent = title;
    document.getElementById("appMessageText").textContent = String(text ?? "");
    document.getElementById("appMessageIcon").textContent = error ? "!" : (confirm ? "?" : "✦");
    modal.querySelector(".app-message-card").classList.toggle("is-error", error);
    document.getElementById("appMessageCancel").hidden = !confirm;
    document.getElementById("appMessageCancel").textContent = cancelLabel;
    document.getElementById("appMessageOk").textContent = okLabel || (confirm ? "Confirm" : "OK");
    modal.hidden = false;
    modal.setAttribute("aria-hidden", "false");
    return new Promise(resolve => { appPopupResolver = resolve; });
}

function closeAppPopup(result) {
    const modal = document.getElementById("appMessageModal");
    if (modal) { modal.hidden = true; modal.setAttribute("aria-hidden", "true"); }
    const resolve = appPopupResolver; appPopupResolver = null;
    if (resolve) resolve(Boolean(result));
}

// Remote update announcement: each signed-in user sees each version once per browser.
async function checkForAppUpdateAnnouncement(user) {
    if (!user || auth.currentUser?.uid !== user.uid) return;

    try {
        const updateSnapshot = await getDoc(doc(controlDb, "appUpdates", "latest"));
        if (!updateSnapshot.exists() || auth.currentUser?.uid !== user.uid) return;

        const update = updateSnapshot.data();
        // Keep browser announcements separate from Android app update notices.
        const isMobileApp = Boolean(window.Capacitor?.isNativePlatform?.());
        // Website announcements are handled by the centered control-panel modal above.
        // Keep this legacy popup for the Android app only to prevent duplicate web messages.
        if (!isMobileApp) return;
        const platform = "mobile";
        const active = update[platform + "Active"] === true;
        const version = String(update[platform + "Version"] || "").trim();
        if (!active || !version) return;

        const seenKey = `fantzawya_seen_update_${platform}_${user.uid}_${version}`;
        if (localStorage.getItem(seenKey) === "1") return;

        const title = String(update[platform + "Title"] || (isMobileApp ? "Mobile app update" : "New website features")).trim();
        const message = String(update[platform + "Message"] || (isMobileApp
            ? "A new mobile app update is available."
            : "New features have been added to the Fantzawya 3ama website.")).trim();

        localStorage.setItem(seenKey, "1");
        await showAppPopup(`${message}\n\nVersion ${version}`, {
            title,
            okLabel: "GOT IT"
        });
    } catch (error) {
        console.warn("Could not load the remote update announcement:", error);
    }
}

document.getElementById("appMessageOk")?.addEventListener("click", () => closeAppPopup(true));
document.getElementById("appMessageCancel")?.addEventListener("click", () => closeAppPopup(false));
document.querySelector(".app-message-backdrop")?.addEventListener("click", () => closeAppPopup(false));


// Ordinary action notices are logged instead of interrupting the user with popups.
// The owner invitation uses appChoice(), and logout keeps its dedicated appConfirm().
function appAlert(text) {
    const messageText = String(text ?? "");
    const isError = /could not|failed|error|denied/i.test(messageText);
    (isError ? console.error : console.info)("Fantzawya notice:", messageText);
    return Promise.resolve(true);
}
function appConfirm(text) { return showAppPopup(text, { confirm: true, title: "Please Confirm" }); }
function appChoice(text, options = {}) { return showAppPopup(text, { confirm: true, title: "Fantzawya", ...options }); }

function showMessage(text, error = false) {
    message.textContent = text;
    message.style.color = error ? "#ff6b81" : "#a78bfa";
    if (text) (error ? console.error : console.info)("Fantzawya:", text);
}

function logFirestoreFailure(operation, error) {
    console.error(`Firestore operation failed: ${operation}`, {
        code: error?.code || "unknown",
        message: error?.message || String(error),
        error
    });
}

async function runFirestoreOperation(operation, task) {
    try {
        return await task();
    } catch (error) {
        logFirestoreFailure(operation, error);
        throw error;
    }
}

function reportDashboardFeatureFailure(name, error) {
    logFirestoreFailure(`dashboard feature: ${name}`, error);
    const status = document.getElementById("dashboardLoadStatus");
    if (!status) return;
    const failures = new Set((status.dataset.failures || "").split("|").filter(Boolean));
    failures.add(`${name} (${error.code || "error"})`);
    status.dataset.failures = [...failures].join("|");
    status.textContent = `Some dashboard features could not be loaded: ${[...failures].join(", ")}. Your account is still signed in; reload to retry.`;
    status.hidden = false;
}

async function runDashboardFeature(name, task) {
    try {
        return await task();
    } catch (error) {
        reportDashboardFeatureFailure(name, error);
        return null;
    }
}

function setTimerMessage(text, error = false) {
    timerMessage.textContent = text;
    timerMessage.classList.toggle("error", error);
    if (text) (error ? console.error : console.info)("Study timer:", text);
}


/* AUTH TABS */
tabs.forEach(tab => {
    tab.addEventListener("click", () => {
        const selected = tab.dataset.tab;
        tabs.forEach(item => item.classList.remove("active"));
        tab.classList.add("active");
        loginForm.hidden = selected !== "login";
        registerForm.hidden = selected !== "register";
        showMessage("");
    });
});


/* RESET PASSWORD PAGE: the emailed link opens this form inside the website. */
const resetPasswordForm = document.getElementById("resetPasswordForm");
const resetPageParams = new URLSearchParams(window.location.search);
const resetOobCode = resetPageParams.get("mode") === "resetPassword" ? resetPageParams.get("oobCode") : null;
let resetModeActive = Boolean(resetOobCode);
function leaveResetMode(messageText = "", isError = false) {
    resetModeActive = false;
    try { window.history.replaceState({}, "", window.location.pathname + window.location.hash); } catch { /* ignore */ }
    resetPasswordForm.hidden = true;
    resetPasswordForm.reset();
    document.querySelector(".tabs")?.removeAttribute("hidden");
    tabs.forEach(item => item.classList.toggle("active", item.dataset.tab === "login"));
    loginForm.hidden = false;
    registerForm.hidden = true;
    showMessage(messageText, isError);
}
if (resetModeActive && resetPasswordForm) {
    document.querySelector(".tabs")?.setAttribute("hidden", "");
    loginForm.hidden = true;
    registerForm.hidden = true;
    resetPasswordForm.hidden = false;
    const intro = document.getElementById("resetPasswordIntro");
    const saveButton = document.getElementById("resetSaveBtn");
    saveButton.disabled = true;
    verifyPasswordResetCode(auth, resetOobCode).then(email => {
        intro.textContent = "Choose a new password for " + email + ".";
        saveButton.disabled = false;
        document.getElementById("resetNewPassword").focus();
    }).catch(error => {
        console.error("Reset link check failed:", error?.code || error);
        leaveResetMode("This reset link is invalid or has expired. Press Forgot password to get a new one.", true);
    });
    document.getElementById("resetBackBtn").addEventListener("click", () => leaveResetMode());
    resetPasswordForm.addEventListener("submit", async event => {
        event.preventDefault();
        const newPassword = document.getElementById("resetNewPassword").value;
        const confirmPassword = document.getElementById("resetConfirmPassword").value;
        if (newPassword.length < 8 || newPassword.length > 128 || !/[A-Za-z\u0600-\u06FF]/.test(newPassword) || !/[0-9]/.test(newPassword)) {
            showMessage("Password must be 8-128 characters and include at least one letter and one number.", true);
            return;
        }
        if (newPassword !== confirmPassword) {
            showMessage("The two passwords do not match.", true);
            return;
        }
        saveButton.disabled = true;
        try {
            await confirmPasswordReset(auth, resetOobCode, newPassword);
            leaveResetMode("Password changed successfully. Log in with your new password.");
        } catch (error) {
            console.error("Password reset failed:", error?.code || error);
            if (error?.code === "auth/weak-password") showMessage("That password is too weak. Choose a stronger one.", true);
            else if (error?.code === "auth/expired-action-code" || error?.code === "auth/invalid-action-code") leaveResetMode("This reset link is invalid or has expired. Press Forgot password to get a new one.", true);
            else showMessage("Could not change the password. Check your connection and try again.", true);
            saveButton.disabled = false;
        }
    });
}

/* AUTH PROFILE RECOVERY
   Firebase Authentication can create the account before a Firestore write fails.
   This repairs that half-created account instead of leaving registration stuck. */
async function ensureAccountDocuments(user, fallbackUsername = "", religion = null) {
    const userRef = doc(db, "users", user.uid);
    let userSnapshot;
    try {
        userSnapshot = await getDoc(userRef);
    } catch (error) {
        logFirestoreFailure("read users/{uid} during account restoration", error);
        throw error;
    }
    let profile = userSnapshot.exists() ? userSnapshot.data() : null;

    if (!profile) {
        const publicRef = doc(db, "publicProfiles", user.uid);
        let publicSnapshot = null;
        try {
            publicSnapshot = await getDoc(publicRef);
        } catch (error) {
            logFirestoreFailure("read publicProfiles/{uid} during account restoration", error);
        }
        const recoveredName = (fallbackUsername || publicSnapshot?.data()?.username || user.displayName || user.email?.split("@")[0] || "New User")
            .trim().replace(/\s+/g, " ").slice(0, 20);
        if (recoveredName.length < 3) throw new Error("Choose a username with at least 3 characters to finish setting up this account.");
        profile = {
            username: recoveredName,
            email: user.email || "",
            createdAt: serverTimestamp(),
            xp: 0,
            streak: 0,
            status: "online",
            avatarUrl: "",
            coverUrl: "",
            studyTimeZone: getLocalStudyTimeZone(),
            ...(isValidReligion(religion) ? { religion } : {})
        };
        try {
            await setDoc(userRef, profile);
        } catch (error) {
            logFirestoreFailure("create users/{uid} during account restoration", error);
            throw error;
        }
        profile = { ...profile, username: recoveredName };
    }

    const username = profile.username || fallbackUsername || user.email?.split("@")[0] || "New User";
    try {
        await setDoc(doc(db, "publicProfiles", user.uid), {
            uid: user.uid,
            username,
            usernameLower: username.toLowerCase(),
            avatarUrl: profile.avatarUrl || "",
            coverUrl: profile.coverUrl || "",
            studyTimeZone: profile.studyTimeZone || getLocalStudyTimeZone(),
            ...(isOwnerAccount(user) ? { isOwner: true } : {}),
            ...(publicSnapshot?.exists() ? {} : { integrityScore: 100 }),
            updatedAt: serverTimestamp()
        }, { merge: true });
    } catch (error) {
        logFirestoreFailure("create or synchronize publicProfiles/{uid} during account restoration", error);
    }
    return profile;
}

/* REGISTER */
registerForm.addEventListener("submit", async event => {
    event.preventDefault();

    const username = document.getElementById("registerUsername").value.trim().replace(/\s+/g, " ");
    const email = document.getElementById("registerEmail").value.trim().toLowerCase();
    const password = document.getElementById("registerPassword").value;
    const religion = document.getElementById("registerReligion").value;
    const button = registerForm.querySelector(".submit-btn");

    if (Array.from(username).length < 3 || Array.from(username).length > 20) {
        showMessage("Username must be between 3 and 20 characters.", true);
        return;
    }
    if (!isValidReligion(religion)) {
        showMessage("Choose Muslim or Christian before creating your account.", true);
        return;
    }
    if (password.length < 8 || password.length > 128 || !/[A-Za-z\u0600-\u06FF]/.test(password) || !/[0-9]/.test(password)) {
        showMessage("Password must be 8-128 characters and include at least one letter and one number.", true);
        return;
    }

    authFlowInProgress = true;
    button.disabled = true;
    button.textContent = "CREATING ACCOUNT...";
    pendingSessionClaim = true;

    try {
        let result;
        try {
            result = await createUserWithEmailAndPassword(auth, email, password);
        } catch (createError) {
            // A previous attempt may have created the Auth user but failed before
            // saving Firestore documents. Sign in with the same credentials and repair it.
            if (createError.code !== "auth/email-already-in-use") throw createError;
            try {
                result = await signInWithEmailAndPassword(auth, email, password);
                const userSnapshot = await getDoc(doc(db, "users", result.user.uid));
                if (!userSnapshot.exists()) {
                    await loadDashboard(result.user, username);
                    registerForm.reset();
                    return;
                }
                const existingProfile = await ensureAccountDocuments(result.user, username);
                if (existingProfile.username && existingProfile.username !== username) {
                    appAlert("This email already has an account. We signed you in and restored its missing profile data.");
                } else {
                    appAlert("Your previous registration was incomplete. Your account has now been repaired.");
                }
                await loadDashboard(result.user);
                registerForm.reset();
                return;
            } catch (recoveryError) {
                if (recoveryError.code === "auth/invalid-credential" || recoveryError.code === "auth/wrong-password" || recoveryError.code === "auth/user-not-found") {
                    throw new Error("Firebase Authentication already has this email. The password doesn't match that account. Try LOGIN or use Forgot Password.");
                }
                throw recoveryError;
            }
        }

        await ensureAccountDocuments(result.user, username, religion);
        registerForm.reset();
        await appAlert("Account created successfully!");
        const dashboardLoaded = await loadDashboard(result.user);
        if (dashboardLoaded) {
            await runDashboardFeature("welcome owner prompt", () => offerOwnerFriendPrompt(result.user));
        }
    } catch (error) {
        console.error("Registration error:", error);
        const errors = {
            "auth/email-already-in-use": "Firebase Authentication already has this email. Try LOGIN or use Forgot Password.",
            "auth/invalid-email": "Invalid email address.",
            "auth/weak-password": "Password must be 8-128 characters and include at least one letter and one number.",
            "auth/network-request-failed": "Check your internet connection.",
            "auth/operation-not-allowed": "Email/Password sign-in is disabled. Enable it in Firebase Console → Authentication → Sign-in method.",
            "auth/too-many-requests": "Too many attempts. Wait a little and try again.",
            "permission-denied": "Firestore permission denied. Publish the latest Firestore Rules.",
            "unauthenticated": "Please sign in again and retry."
        };
        appAlert(errors[error.code] || error.message || `${error.code || "Error"}: Registration failed.`);
    } finally {
        authFlowInProgress = false;
        button.disabled = false;
        button.textContent = "CREATE ACCOUNT";
    }
});


/* LOGIN */
// Friendly client-side cooldown after repeated failures. The real brute-force
// protection is Firebase Authentication's own throttling (auth/too-many-requests).
const LOGIN_MAX_FAILURES = 5;
const LOGIN_LOCK_MS = 60 * 1000;
let loginFailureCount = 0;
let loginLockedUntil = 0;
loginForm.addEventListener("submit", async event => {
    event.preventDefault();
    if (Date.now() < loginLockedUntil) {
        showMessage("Too many failed attempts. Try again in " + Math.ceil((loginLockedUntil - Date.now()) / 1000) + " seconds.", true);
        return;
    }

    const email = document.getElementById("loginEmail").value.trim();
    const password = document.getElementById("loginPassword").value;
    const button = loginForm.querySelector(".submit-btn");

    authFlowInProgress = true;
    button.disabled = true;
    button.textContent = "LOGGING IN...";
    pendingSessionClaim = true;

    try {
        const result = await signInWithEmailAndPassword(auth, email, password);
        loginFailureCount = 0;
        await loadDashboard(result.user);
    } catch (error) {
        if (["auth/invalid-credential", "auth/user-not-found", "auth/wrong-password"].includes(error.code)) {
            loginFailureCount += 1;
            if (loginFailureCount >= LOGIN_MAX_FAILURES) {
                loginFailureCount = 0;
                loginLockedUntil = Date.now() + LOGIN_LOCK_MS;
            }
        }
        if (String(error.code || "").startsWith("auth/")) {
            console.error("Firebase Authentication sign-in failed:", { code: error.code, message: error.message, error });
            showMessage(
                error.code === "auth/invalid-credential" || error.code === "auth/user-not-found" || error.code === "auth/wrong-password"
                    ? "Incorrect email or password. Firebase Authentication rejected these credentials."
                    : error.code === "auth/operation-not-allowed"
                        ? "Enable Email/Password in Firebase Console → Authentication → Sign-in method."
                        : error.code === "auth/too-many-requests"
                            ? "Too many attempts. Wait a little and try again."
                            : "Could not sign in. Check your connection and try again.",
                true
            );
        } else {
            console.error("Signed-in user dashboard initialization failed:", { code: error.code || "unknown", message: error.message || String(error), error });
            showMessage(
                auth.currentUser
                    ? `You're signed in, but dashboard initialization failed (${error.code || "error"}). You have not been logged out.`
                    : error.message || "Could not initialize the dashboard.",
                true
            );
        }
    } finally {
        pendingSessionClaim = false;
        authFlowInProgress = false;
        button.disabled = false;
        button.textContent = "LOGIN";
    }
});


/* FORGOT PASSWORD: Firebase emails a one-time reset link (the link and its expiry are managed by Firebase). */
const forgotPasswordBtn = document.getElementById("forgotPasswordBtn");
let forgotPasswordLockedUntil = 0;
forgotPasswordBtn?.addEventListener("click", async () => {
    const emailInput = document.getElementById("loginEmail");
    const email = emailInput.value.trim().toLowerCase();
    if (!email || !emailInput.checkValidity()) {
        showMessage("Type your email in the Email field first, then press Forgot password.", true);
        emailInput.focus();
        return;
    }
    if (Date.now() < forgotPasswordLockedUntil) {
        showMessage("Please wait a moment before requesting another reset email.", true);
        return;
    }
    forgotPasswordLockedUntil = Date.now() + 60 * 1000;
    forgotPasswordBtn.disabled = true;
    try {
        await sendPasswordResetEmail(auth, email);
        showMessage("If this email has an account, a password reset link was sent. Check your inbox and spam folder.");
    } catch (error) {
        console.error("Password reset request failed:", error?.code || error);
        if (error?.code === "auth/invalid-email") showMessage("Invalid email address.", true);
        else if (error?.code === "auth/too-many-requests") showMessage("Too many attempts. Wait a little and try again.", true);
        else if (error?.code === "auth/network-request-failed") showMessage("Check your internet connection.", true);
        else showMessage("If this email has an account, a password reset link was sent. Check your inbox and spam folder.");
    } finally {
        setTimeout(() => { forgotPasswordBtn.disabled = false; }, 60 * 1000);
    }
});

/* MEMBER FEEDBACK: sent to the admin team (readable by admins only). */
const feedbackForm = document.getElementById("feedbackForm");
let feedbackLockedUntil = 0;
feedbackForm?.addEventListener("submit", async event => {
    event.preventDefault();
    const user = auth.currentUser;
    const status = document.getElementById("feedbackStatus");
    const button = document.getElementById("feedbackSendBtn");
    const messageInput = document.getElementById("feedbackMessage");
    const message = messageInput.value.trim();
    const category = document.getElementById("feedbackCategory").value;
    const rating = Number(document.getElementById("feedbackRating").value) || null;
    const show = (text, error = false) => setInlineStatus("feedbackStatus", text, error);
    if (!user) return show("Please log in first.", true);
    if (message.length < 5 || message.length > 1000) return show("Write between 5 and 1000 characters.", true);
    if (!["idea", "bug", "praise", "other"].includes(category)) return show("Choose a valid type.", true);
    if (Date.now() < feedbackLockedUntil) return show("Please wait a minute before sending another message.", true);
    button.disabled = true;
    try {
        await addDoc(collection(db, "feedback"), {
            uid: user.uid,
            category,
            ...(rating ? { rating } : {}),
            message,
            status: "new",
            createdAt: serverTimestamp()
        });
        feedbackLockedUntil = Date.now() + 60 * 1000;
        feedbackForm.reset();
        show("Thank you! Your feedback was sent to the team.");
    } catch (error) {
        console.error("Could not send feedback:", error?.code || error);
        show(error?.code === "permission-denied"
            ? "Could not send feedback right now. Please try again later."
            : "Could not send feedback. Check your connection and try again.", true);
    } finally {
        button.disabled = false;
    }
});

/* RATING PROMPT: asks members "Do you like the website?" with empty stars; a tap sends the rating to the team. */
const RATING_PROMPT_DELAY_MS = 45 * 1000;
const RATING_PROMPT_RETRY_DAYS = 7;
let ratingPromptTimer = null;
let ratingPromptUid = null;
function ratingPromptKey(uid) { return "fantzawyaRatingPrompt:" + uid; }
function readRatingPromptState(uid) {
    try { return JSON.parse(localStorage.getItem(ratingPromptKey(uid)) || "null"); } catch { return null; }
}
function writeRatingPromptState(uid, state) {
    try { localStorage.setItem(ratingPromptKey(uid), JSON.stringify({ state, at: Date.now() })); } catch { /* storage blocked */ }
}
function scheduleRatingPrompt(user) {
    if (ratingPromptUid === user.uid) return;
    ratingPromptUid = user.uid;
    clearTimeout(ratingPromptTimer);
    const saved = readRatingPromptState(user.uid);
    if (saved?.state === "done") return;
    if (saved?.state === "later" && Date.now() - (saved.at || 0) < RATING_PROMPT_RETRY_DAYS * 86400000) return;
    const attempt = () => {
        if (auth.currentUser?.uid !== user.uid) return;
        const busy = document.fullscreenElement || document.webkitFullscreenElement
            || [...document.querySelectorAll(".app-message-modal, .whatsapp-channel-modal, .user-warning-modal")].some(el => !el.hidden);
        if (busy || dashboard.hidden) { ratingPromptTimer = setTimeout(attempt, 60 * 1000); return; }
        showRatingPrompt(user);
    };
    ratingPromptTimer = setTimeout(attempt, RATING_PROMPT_DELAY_MS);
}
function showRatingPrompt(user) {
    if (document.getElementById("ratingPromptModal")) return;
    const overlay = document.createElement("div");
    overlay.id = "ratingPromptModal";
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.setAttribute("aria-labelledby", "ratingPromptTitle");
    overlay.style.cssText = "position:fixed;inset:0;z-index:2147483000;display:grid;place-items:center;padding:16px;background:rgba(0,0,0,.6)";
    const card = document.createElement("div");
    card.style.cssText = "width:min(92vw,380px);padding:28px 24px;border-radius:20px;text-align:center;background:#12151d;color:#fff;border:1px solid rgba(34,211,238,.35);box-shadow:0 20px 60px rgba(0,0,0,.5)";
    const title = document.createElement("h3");
    title.id = "ratingPromptTitle";
    title.textContent = "Do you like the website?";
    title.style.cssText = "margin:0 0 6px;font-size:1.3rem";
    const text = document.createElement("p");
    text.textContent = "Rate your experience. It takes one tap and goes straight to the team.";
    text.style.cssText = "margin:0 0 18px;opacity:.75;font-size:.95rem";
    const row = document.createElement("div");
    row.style.cssText = "display:flex;justify-content:center;gap:6px;margin-bottom:16px";
    const status = document.createElement("p");
    status.style.cssText = "min-height:1.2em;margin:0 0 10px;font-size:.9rem;color:#22d3ee";
    const later = document.createElement("button");
    later.type = "button";
    later.textContent = "Maybe later";
    later.style.cssText = "background:none;border:0;color:inherit;opacity:.65;text-decoration:underline;cursor:pointer;font:inherit;font-size:.9rem";
    const stars = [];
    const paint = count => stars.forEach((star, index) => { star.textContent = index < count ? "★" : "☆"; star.style.color = index < count ? "#facc15" : "#9ca3af"; });
    let sending = false;
    const close = () => { overlay.remove(); document.removeEventListener("keydown", onKey); };
    const onKey = event => { if (event.key === "Escape" && !sending) { writeRatingPromptState(user.uid, "later"); close(); } };
    for (let value = 1; value <= 5; value += 1) {
        const star = document.createElement("button");
        star.type = "button";
        star.textContent = "☆";
        star.setAttribute("aria-label", value + (value === 1 ? " star" : " stars"));
        star.style.cssText = "background:none;border:0;cursor:pointer;font-size:2.4rem;line-height:1;padding:2px;color:#9ca3af";
        star.addEventListener("mouseenter", () => { if (!sending) paint(value); });
        star.addEventListener("focus", () => { if (!sending) paint(value); });
        star.addEventListener("click", async () => {
            if (sending) return;
            sending = true;
            paint(value);
            stars.forEach(item => { item.disabled = true; });
            later.disabled = true;
            try {
                await addDoc(collection(db, "feedback"), {
                    uid: user.uid, category: "rating", rating: value, message: "", status: "new", createdAt: serverTimestamp()
                });
                writeRatingPromptState(user.uid, "done");
                status.textContent = "Thank you for rating us!";
                setTimeout(close, 1600);
            } catch (error) {
                console.error("Could not send rating:", error?.code || error);
                sending = false;
                stars.forEach(item => { item.disabled = false; });
                later.disabled = false;
                status.style.color = "#ff6b81";
                status.textContent = "Could not send your rating. Try again later.";
            }
        });
        stars.push(star);
        row.append(star);
    }
    row.addEventListener("mouseleave", () => { if (!sending) paint(0); });
    later.addEventListener("click", () => { if (sending) return; writeRatingPromptState(user.uid, "later"); close(); });
    card.append(title, text, row, status, later);
    overlay.append(card);
    document.addEventListener("keydown", onKey);
    document.body.append(overlay);
    stars[0].focus({ preventScroll: true });
    paint(0);
}

/* DELETE ACCOUNT: removes the member's data from Firestore, then the sign-in account itself. */
let accountDeletionInProgress = false;
async function deleteQueryDocs(queryRef) {
    const snapshot = await getDocs(queryRef);
    for (let i = 0; i < snapshot.docs.length; i += 400) {
        const batch = writeBatch(db);
        snapshot.docs.slice(i, i + 400).forEach(item => batch.delete(item.ref));
        await batch.commit();
    }
    return snapshot.size;
}
function clearLocalAccountData(uid) {
    try {
        Object.keys(localStorage).filter(key => key.includes(uid)).forEach(key => localStorage.removeItem(key));
        sessionStorage.clear();
    } catch { /* storage blocked */ }
}
async function deleteMyAccount() {
    const status = message => setInlineStatus("deleteAccountStatus", message, true);
    const user = auth.currentUser;
    const password = document.getElementById("deleteAccountPassword").value;
    if (!user || accountDeletionInProgress) return;
    if (fantzawyaAdminRole !== "none") return status("Admin and owner accounts cannot be deleted here. Ask the owner to remove your role first.");
    if (!password) return status("Enter your current password.");
    if (document.getElementById("deleteAccountConfirm").value.trim() !== "DELETE") return status("Type DELETE exactly to confirm.");
    const confirmed = await showAppPopup("Your account and all your data will be erased permanently. This cannot be undone.", {
        confirm: true, error: true, title: "DELETE ACCOUNT?", okLabel: "Delete forever", cancelLabel: "Cancel"
    });
    if (!confirmed) return;
    const button = document.getElementById("deleteAccountBtn");
    accountDeletionInProgress = true;
    button.disabled = true;
    try {
        await reauthenticateCurrentUser(password);
    } catch (error) {
        accountDeletionInProgress = false;
        button.disabled = false;
        return status(["auth/wrong-password", "auth/invalid-credential"].includes(error?.code) ? "Wrong password." : "Could not confirm your password. Try again.");
    }
    const uid = user.uid;
    let step = "start";
    try {
        setInlineStatus("deleteAccountStatus", "Deleting your data…", false);
        stopSingleSession();
        clearTimeout(ratingPromptTimer);
        stopPremiumSound();
        const idToken = await user.getIdToken();
        // Premium records live in the payments Worker; best effort, the rest must not depend on it.
        try {
            await fetch(PREMIUM_API_BASE + "/api/me/erase", { method: "POST", headers: { Authorization: "Bearer " + idToken } });
        } catch (error) { console.warn("Could not erase Premium records:", error?.message || error); }
        for (const name of ["prayerReminders", "friendSettings", "challenges", "todos", "backlog"]) {
            step = name;
            await deleteQueryDocs(collection(db, "users", uid, name));
        }
        step = "studySessions";
        await deleteQueryDocs(query(collection(db, "studySessions"), where("uid", "==", uid)));
        step = "friendRequests (sent)";
        await deleteQueryDocs(query(collection(db, "friendRequests"), where("senderUid", "==", uid)));
        step = "friendRequests (received)";
        await deleteQueryDocs(query(collection(db, "friendRequests"), where("recipientUid", "==", uid)));
        step = "blocks";
        await deleteQueryDocs(query(collection(db, "blocks"), where("blockerUid", "==", uid)));
        step = "privateMessages";
        await deleteQueryDocs(query(collection(db, "privateMessages"), where("recipientUid", "==", uid)));
        step = "feedback";
        await deleteQueryDocs(query(collection(db, "feedback"), where("uid", "==", uid)));
        step = "supportChats";
        await deleteQueryDocs(collection(db, "supportChats", uid, "messages"));
        await deleteDoc(doc(db, "supportChats", uid)).catch(() => {});
        await deleteDoc(doc(db, "activeSessions", uid)).catch(() => {});
        step = "publicProfiles";
        await deleteDoc(doc(db, "publicProfiles", uid));
        await deleteDoc(doc(db, "users", uid, "studySettings", "hiddenRooms"))
            .catch(error => console.warn("Could not delete removed-session list:", error?.code || error));
        step = "users";
        await deleteDoc(doc(db, "users", uid));
        step = "loginAccount";
        await deleteUser(auth.currentUser);
        clearLocalAccountData(uid);
        dashboard.hidden = true;
        mobileNav.hidden = true;
        authContainer.hidden = true;
        await showAppPopup("Your account and data were deleted.", { title: "ACCOUNT DELETED", okLabel: "OK" });
        window.location.reload();
    } catch (error) {
        console.error("Account deletion failed:", error?.code || error);
        accountDeletionInProgress = false;
        button.disabled = false;
        status("Deletion stopped at \"" + step + "\" (" + (error?.code || "error") + "). Some of your data may already be deleted. " + (error?.code === "permission-denied" ? "Make sure the latest Firestore rules are published, then press the button again." : "Check your connection and press the button again."));
    }
}
document.getElementById("deleteAccountBtn")?.addEventListener("click", deleteMyAccount);

// Premium accounts may stay logged in on several devices; free accounts keep only the newest one.
async function waitForPremiumVerdict(uid) {
    for (let i = 0; i < 120 && premiumStatusKnownUid !== uid; i += 1) await new Promise(resolve => setTimeout(resolve, 50));
    return premiumState.uid === uid && premiumState.active;
}

/* PROFILE TABS: the long profile page is split into sections shown one at a time. */
function initProfileTabs() {
    const bar = document.getElementById("profileTabs");
    if (!bar || document.getElementById("profileTabsStyles")) return;
    const style = document.createElement("style");
    style.id = "profileTabsStyles";
    style.textContent = `
        #page-profile [data-profile-tab][hidden]{display:none!important}
        .profile-tabs{display:flex;gap:8px;overflow-x:auto;padding:4px 2px 10px;margin:0 0 14px;scrollbar-width:thin}
        .profile-tab{flex:0 0 auto;padding:9px 16px;border-radius:999px;border:1px solid rgba(255,255,255,.18);background:rgba(255,255,255,.05);color:inherit;font:inherit;font-weight:700;font-size:.88rem;cursor:pointer;white-space:nowrap}
        .profile-tab:hover{background:rgba(255,255,255,.1)}
        .profile-tab.active{background:#22d3ee;border-color:#22d3ee;color:#06121a}
    `;
    document.head.append(style);
    const card = document.querySelector("#page-profile .profile-glass-card");
    if (card) {
        // These blocks sit inside the hero/overview markup; lift them out so each tab can show them alone.
        const lift = [
            [".profile-session-history", "history"],
            [".profile-study-reset", "history"],
            ["#premiumHub", "premium"],
            [".profile-history-visibility-control", "edit"],
            [".leaderboard-visibility-control", "edit"]
        ];
        const edit = card.querySelector(".profile-edit");
        lift.forEach(([selector, tab]) => {
            card.querySelectorAll(selector).forEach(node => {
                node.setAttribute("data-profile-tab", tab);
                if (node.parentElement !== card) card.insertBefore(node, tab === "edit" ? edit : null);
            });
        });
        [...card.children].forEach(child => {
            if (!child.hasAttribute("data-profile-tab")) child.setAttribute("data-profile-tab", "overview");
        });
    }
    const tabs = [...bar.querySelectorAll("[data-profile-tab-btn]")];
    const panes = [...document.querySelectorAll("#page-profile [data-profile-tab]")];
    const select = name => {
        tabs.forEach(tab => {
            const active = tab.dataset.profileTabBtn === name;
            tab.classList.toggle("active", active);
            tab.setAttribute("aria-selected", String(active));
        });
        panes.forEach(pane => { pane.hidden = pane.dataset.profileTab !== name; });
    };
    tabs.forEach(tab => tab.addEventListener("click", () => select(tab.dataset.profileTabBtn)));
    select("overview");
}
initProfileTabs();

/* SINGLE ACTIVE SESSION: only the device that logged in last stays signed in. */
let pendingSessionClaim = false;
let singleSessionUnsubscribe = null;
let singleSessionUid = null;
let singleSessionKicking = false;
function stopSingleSession() {
    singleSessionUnsubscribe?.();
    singleSessionUnsubscribe = null;
    singleSessionUid = null;
}
async function initSingleSession(user) {
    if (!user) { stopSingleSession(); return; }
    if (singleSessionUid === user.uid && singleSessionUnsubscribe) return;
    stopSingleSession();
    singleSessionUid = user.uid;
    const ref = doc(db, "activeSessions", user.uid);
    const deviceId = getOrCreateDeviceId();
    const deviceLabel = describeDevice(navigator.userAgent, Boolean(window.Capacitor?.isNativePlatform?.()));
    const claim = () => setDoc(ref, buildClaimDoc(deviceId, deviceLabel, serverTimestamp()));
    const explicitLogin = pendingSessionClaim;
    pendingSessionClaim = false;
    if (explicitLogin) {
        try {
            const previous = (await getDoc(ref)).data();
            await claim();
            if (previous?.deviceId && previous.deviceId !== deviceId && !(await waitForPremiumVerdict(user.uid))) {
                showAppPopup("We signed you out on your other device (" + (previous.deviceLabel || "another place") + ") because you logged in here. Only one device can use an account at a time.", { title: "OTHER DEVICE SIGNED OUT" });
            }
        } catch (error) { console.error("Could not claim the active session:", error); }
    }
    if (auth.currentUser?.uid !== user.uid || singleSessionUid !== user.uid) return;
    singleSessionUnsubscribe = onSnapshot(ref, async snapshot => {
        if (snapshot.metadata.hasPendingWrites || auth.currentUser?.uid !== user.uid) return;
        const verdict = sessionVerdict(snapshot.exists() ? snapshot.data() : null, deviceId);
        if (verdict === "claim") { claim().catch(error => console.error("Could not claim the active session:", error)); return; }
        if (verdict !== "kick" || singleSessionKicking) return;
        if (await waitForPremiumVerdict(user.uid)) return; // Premium: several devices allowed
        if (auth.currentUser?.uid !== user.uid || singleSessionKicking) return;
        singleSessionKicking = true;
        const other = snapshot.data()?.deviceLabel;
        stopSingleSession();
        // Make sure no other popup can cover the message.
        const channelPrompt = document.getElementById("whatsappChannelModal");
        if (channelPrompt) { channelPrompt.hidden = true; channelPrompt.setAttribute("aria-hidden", "true"); }
        dashboard.hidden = true;
        mobileNav.hidden = true;
        authContainer.hidden = true;
        try { await signOut(auth); } catch (error) { console.error("Could not sign out replaced session:", error); }
        await showAppPopup(
            "Your account was logged in from another place" + (other ? " (" + other + ")" : "") + ", so we signed you out here.\n\nIf this wasn't you, change your password.",
            { error: true, title: "LOGGED IN ELSEWHERE", okLabel: "OK" }
        );
        singleSessionKicking = false;
        authContainer.hidden = false;
    }, error => console.error("Active session listener failed:", error));
}

/* DASHBOARD */
let accountBanUnsubscribe = null;
let accountBanHandledUid = null;
function watchAccountBan(user) {
    accountBanUnsubscribe?.();
    accountBanUnsubscribe = onSnapshot(doc(db, "userBans", user.uid), async snapshot => {
        if (auth.currentUser?.uid !== user.uid || !snapshot.exists()) return;
        const ban = snapshot.data() || {};
        const expiresAt = ban.expiresAt?.toMillis?.() || 0;
        const activeBan = ban.active === true && (ban.permanent === true || expiresAt > Date.now());
        if (!activeBan || accountBanHandledUid === user.uid) return;
        accountBanHandledUid = user.uid;
        dashboard.hidden = true;
        mobileNav.hidden = true;
        authContainer.hidden = true;
        const untilText = ban.permanent === true ? "This ban is permanent." : "Ban ends: " + new Date(expiresAt).toLocaleString();
        const reasonText = String(ban.reason || "No reason was provided.");
        try { await signOut(auth); } catch (error) { console.error("Could not sign out banned member:", error); }
        await showAppPopup(
            "Your account has been banned from Fantzawya 3ama.\n\nReason: " + reasonText + "\n\n" + untilText,
            { error: true, title: "ACCOUNT BANNED", okLabel: "CLOSE" }
        );
        accountBanHandledUid = null;
        authContainer.hidden = false;
    }, error => console.error("Account ban listener failed:", error));
}

async function loadDashboard(user, fallbackUsername = "") {
    if (!user || auth.currentUser?.uid !== user.uid) return false;

    // Check the account restriction before loading any private dashboard data.
    try {
        const banSnapshot = await getDoc(doc(db, "userBans", user.uid));
        if (auth.currentUser?.uid !== user.uid) return false;
        if (banSnapshot.exists()) {
            const ban = banSnapshot.data() || {};
            const expiresAt = ban.expiresAt?.toMillis?.() || 0;
            const activeBan = ban.active === true && (ban.permanent === true || expiresAt > Date.now());
            if (activeBan) {
                const untilText = ban.permanent === true ? "This ban is permanent." : "Ban ends: " + new Date(expiresAt).toLocaleString();
                const reasonText = String(ban.reason || "No reason was provided.");
                dashboard.hidden = true;
                mobileNav.hidden = true;
                authContainer.hidden = true;
                await signOut(auth);
                await showAppPopup(
                    "Your account has been banned from Fantzawya 3ama.\n\nReason: " + reasonText + "\n\n" + untilText,
                    { error: true, title: "ACCOUNT BANNED", okLabel: "CLOSE" }
                );
                authContainer.hidden = false;
                return false;
            }
        }
    } catch (banError) {
        if (auth.currentUser?.uid !== user.uid) return false;
        console.error("Could not verify account ban status:", banError);
        showMessage("We could not verify your account status. Please refresh and try again.", true);
        return false;
    }
    if (activeAuthUid && activeAuthUid !== user.uid) {
        stopAuthenticatedSubscriptions();
        dashboard.hidden = true;
        mobileNav.hidden = true;
        authContainer.hidden = false;
    }
    activeAuthUid = user.uid;
    dashboardLoadedUid = null;

    const featureStatus = document.getElementById("dashboardLoadStatus");
    if (featureStatus) {
        featureStatus.hidden = true;
        featureStatus.textContent = "";
        featureStatus.dataset.failures = "";
    }

    let profile;
    let profileOperation = "read users/{uid} profile";
    try {
        let profileSnapshot = await runFirestoreOperation("read users/{uid} profile", () => getDoc(doc(db, "users", user.uid)));
        if (!profileSnapshot.exists()) {
            profileOperation = "restore missing users/{uid} profile";
            await chooseRequiredReligion(user, religion => ensureAccountDocuments(user, fallbackUsername, religion));
            profileOperation = "read restored users/{uid} profile";
            profileSnapshot = await runFirestoreOperation(profileOperation, () => getDoc(doc(db, "users", user.uid)));
        }
        if (!profileSnapshot.exists()) throw new Error("Could not restore this account profile. Check Firestore Rules.");

        profile = profileSnapshot.data();
        if (!isValidReligion(profile.religion)) {
            profileOperation = "save required users/{uid}.religion";
            profile.religion = await chooseRequiredReligion(user, religion =>
                updateDoc(doc(db, "users", user.uid), { religion })
            );
        }
    } catch (error) {
        if (auth.currentUser?.uid !== user.uid) return false;
        logFirestoreFailure(profileOperation, error);
        authContainer.hidden = false;
        dashboard.hidden = true;
        mobileNav.hidden = true;
        showMessage(`You're signed in, but your profile could not be loaded (${error.code || "error"}). You have not been logged out. Check your connection or Firestore access, then retry.`, true);
        return false;
    }

    if (auth.currentUser?.uid !== user.uid || activeAuthUid !== user.uid) return false;
    const studyTimeZone = getLocalStudyTimeZone();
    if (profile.studyTimeZone !== studyTimeZone) {
        try {
            await updateDoc(doc(db, "users", user.uid), { studyTimeZone });
        } catch (error) {
            reportDashboardFeatureFailure("profile timezone sync", error);
        }
        profile.studyTimeZone = studyTimeZone;
    }
    if (auth.currentUser?.uid !== user.uid || activeAuthUid !== user.uid) return false;
    currentProfile = profile;
    updatePrayerNavigationVisibility();

    await runDashboardFeature("public profile synchronization", async () => {
        const publicProfileRef = doc(db, "publicProfiles", user.uid);
        const publicProfileSnapshot = await runFirestoreOperation("read publicProfiles/{uid} during dashboard load", () => getDoc(publicProfileRef));
        const username = profile.username || "User";
        const requiredFields = {
            uid: user.uid,
            username,
            usernameLower: username.toLowerCase(),
            avatarUrl: profile.avatarUrl || "",
            coverUrl: profile.coverUrl || "",
            studyTimeZone
        };
        const publicProfileUpdates = {};
        if (!publicProfileSnapshot.exists()) {
            Object.assign(publicProfileUpdates, requiredFields);
            if (isOwnerAccount(user)) publicProfileUpdates.isOwner = true;
        } else {
            const publicProfile = publicProfileSnapshot.data();
            Object.entries(requiredFields).forEach(([key, value]) => {
                if (!(key in publicProfile)) publicProfileUpdates[key] = value;
            });
            if (publicProfile.studyTimeZone !== studyTimeZone) publicProfileUpdates.studyTimeZone = studyTimeZone;
            if (isOwnerAccount(user) && publicProfile.isOwner !== true) publicProfileUpdates.isOwner = true;
        }
        if (Object.keys(publicProfileUpdates).length) {
            publicProfileUpdates.updatedAt = serverTimestamp();
            if (publicProfileSnapshot.exists()) {
                await runFirestoreOperation("update publicProfiles/{uid} during dashboard load", () => updateDoc(publicProfileRef, publicProfileUpdates));
            } else {
                await runFirestoreOperation("create publicProfiles/{uid} during dashboard load", () => setDoc(publicProfileRef, publicProfileUpdates));
            }
        }
    });
    if (auth.currentUser?.uid !== user.uid || activeAuthUid !== user.uid) return false;

    // Restore admin-managed study-time balances from publicProfiles.
    // A failure here must never prevent an otherwise valid login.
    await runDashboardFeature("study-time balance synchronization", async () => {
        const timeBalanceSnapshot = await runFirestoreOperation(
            "read publicProfiles/{uid} study-time balances",
            () => getDoc(doc(db, "publicProfiles", user.uid))
        );
        if (timeBalanceSnapshot.exists()) {
            const timeBalanceData = timeBalanceSnapshot.data() || {};
            currentProfile = {
                ...currentProfile,
                studyTimeCreditSeconds: Math.max(0, Math.floor(Number(timeBalanceData.studyTimeCreditSeconds) || 0)),
                studyTimePenaltySeconds: Math.max(0, Math.floor(Number(timeBalanceData.studyTimePenaltySeconds) || 0)),
                integrityScore: getAccountIntegrityScore(timeBalanceData)
            };
            renderAccountIntegrity(document.getElementById("profileIntegrityCard"), timeBalanceData);
        }
    });
    if (auth.currentUser?.uid !== user.uid || activeAuthUid !== user.uid) return false;

    const username = profile.username || "User";
    const email = profile.email || user.email || "";
    const xp = Number(profile.xp) || 0;
    const initial = username.charAt(0).toUpperCase();

    document.getElementById("welcomeUsername").textContent = username;
    document.getElementById("sidebarUsername").textContent = username;
    document.getElementById("topbarUsername").textContent = username;
    document.getElementById("profileUsername").textContent = username;
    document.getElementById("profileEmail").textContent = email;
    document.getElementById("profileReligionValue").textContent = profile.religion === "muslim" ? "Muslim" : "Christian";
    document.getElementById("editReligion").value = profile.religion;
    fantzawyaApplyProfileRole(user);
    ["sidebarAvatar", "topbarAvatar", "profileAvatar"].forEach(id => {
        const avatar = document.getElementById(id);
        if (avatar) avatar.classList.toggle("owner-avatar", isOwnerAccount(user));
    });
    document.getElementById("xpValue").textContent = xp.toLocaleString();
    document.getElementById("streakValue").textContent = "0";
    document.getElementById("profileXP").textContent = `${xp.toLocaleString()} XP`;
    document.getElementById("sidebarAvatar").textContent = initial;
    document.getElementById("topbarAvatar").textContent = initial;
    document.getElementById("profileAvatar").textContent = initial;
    document.getElementById("editUsername").value = username;
    setAvatarPickerValue(profile.avatarUrl || "");
    setCoverPickerValue(profile.coverUrl || "");
    applyCover(profile.coverUrl || "");
    document.getElementById("newEmail").value = user.email || email;
    applyAvatar(profile.avatarUrl || "", initial);

    authContainer.hidden = true;
    dashboard.hidden = false;
    mobileNav.hidden = false;
    dashboardLoadedUid = user.uid;
    watchAccountBan(user);
    initSingleSession(user);
    scheduleRatingPrompt(user);
    applyCachedPremium(user);
    refreshPremiumStatus(user);
    showPage(location.hash.replace("#", "") || "overview");
    const runForCurrentUser = (name, task) => runDashboardFeature(name, async () => {
        if (auth.currentUser?.uid === user.uid) return task();
    });
    await runForCurrentUser("prayer reminder initialization", async () => initializePrayerReminderSystem(user.uid, profile));
    await runForCurrentUser("exam countdown initialization", async () => loadExamDate(user.uid));
    await runForCurrentUser("study statistics", async () => loadStudyStats(user.uid));
    await runForCurrentUser("community features", async () => loadCommunityFeatures(user.uid));
    await runForCurrentUser("friends", async () => loadFriends(user.uid));
    await runForCurrentUser("study session restoration", async () => restoreStudySession(user.uid));
    await runForCurrentUser("update announcement", async () => checkForAppUpdateAnnouncement(user));
    showWhatsAppChannelInvitation();
    return true;
}


/* LOGOUT */
async function logout() {
    const confirmed = await appConfirm("Are you sure you want to log out?");
    if (!confirmed) return;
    try {
        // Keep an active timer intact so the same user can resume it after logging in again.
        await signOut(auth);
        dashboard.hidden = true;
        mobileNav.hidden = true;
        authContainer.hidden = false;
        loginForm.reset();
        registerForm.reset();
        showMessage("You have been logged out.");
        stopTimerTicker();
    } catch (error) {
        console.error("Logout error:", error);
        appAlert("Could not log out. Please try again.");
    }
}

logoutBtn.addEventListener("click", logout);
mobileLogoutBtn.addEventListener("click", logout);


const mobileNavToggle = document.getElementById("mobileNavToggle");
const mobileNavMenu = document.getElementById("mobileNavMenu");
const mobileNavCurrent = document.getElementById("mobileNavCurrent");

if (mobileNavToggle && mobileNavMenu) {
    mobileNavToggle.addEventListener("click", () => {
        const opened = mobileNavMenu.classList.toggle("is-open");
        mobileNavToggle.setAttribute("aria-expanded", String(opened));
        mobileNavToggle.classList.toggle("is-open", opened);
    });

    mobileNavMenu.querySelectorAll("a[data-page]").forEach(link => {
        link.addEventListener("click", () => {
            const label = link.querySelector("small")?.textContent || "Menu";
            if (mobileNavCurrent) mobileNavCurrent.textContent = label;
            mobileNavMenu.classList.remove("is-open");
            mobileNavToggle.classList.remove("is-open");
            mobileNavToggle.setAttribute("aria-expanded", "false");
        });
    });
}

/* NEW MEMBER OWNER INTRO */
async function offerOwnerFriendPrompt(user) {
    if (!user || isOwnerAccount(user)) return;
    const ownRef = doc(db, "users", user.uid);
    const ownSnapshot = await getDoc(ownRef);
    if (!ownSnapshot.exists() || ownSnapshot.data().ownerSuggestionSeen === true) return;

    // Mark it before opening the modal so refreshes or multiple auth events never duplicate it.
    await updateDoc(ownRef, { ownerSuggestionSeen: true, ownerSuggestionSeenAt: serverTimestamp() });

    const ownerQuery = await getDocs(query(collection(db, "publicProfiles"), where("isOwner", "==", true)));
    const ownerDoc = ownerQuery.docs.find(item => item.id !== user.uid);
    if (!ownerDoc) return;

    const owner = { uid: ownerDoc.id, ...ownerDoc.data() };
    const addOwner = await appChoice(
        `Welcome to Fantzawya, ${currentProfile?.username || "new member"}! Would you like to add the website owner to your friends?`,
        { title: "Meet the Owner 👑", okLabel: "ADD OWNER", cancelLabel: "MAYBE LATER" }
    );
    if (!addOwner) return;

    const actionButton = { disabled: false, textContent: "ADD FRIEND" };
    await sendFriendRequest(owner, actionButton);
    if (actionButton.textContent === "REQUEST SENT") {
        appAlert("Friend request sent to the Fantzawya owner! 👑");
    } else if (actionButton.textContent === "REQUEST EXISTS") {
        appAlert("You already have a friend request or friendship with the owner.");
    }
}

/* PROFILE + FRIENDS */
function setProfileImage(element, url, {
    alt = "",
    loading = "lazy",
    priority = "low"
} = {}) {
    if (!element) return;
    element.querySelectorAll(":scope > .profile-image-layer").forEach(image => image.remove());
    const safeUrl = typeof url === "string" ? url.trim() : "";
    if (!safeUrl) return;

    const image = document.createElement("img");
    image.className = "profile-image-layer";
    image.src = safeUrl;
    image.alt = alt;
    image.loading = loading;
    image.decoding = "async";
    image.fetchPriority = priority;
    image.addEventListener("error", () => {
        image.remove();
        element.classList.remove("has-photo");
    }, { once: true });
    element.append(image);
    element.classList.add("has-photo");
}

function applyAvatar(url, fallbackInitial) {
    ["sidebarAvatar", "topbarAvatar", "profileAvatar"].forEach(id => {
        const element = document.getElementById(id);
        if (!element) return;
        element.textContent = url ? "" : (fallbackInitial || "U");
        element.style.backgroundImage = "none";
        element.style.backgroundColor = "#5540a0";
        element.classList.remove("has-photo");
        setProfileImage(element, url, {
            alt: id === "profileAvatar" ? "Profile photo" : "",
            loading: "eager",
            priority: id === "profileAvatar" ? "high" : "low"
        });
    });
}

function applyCover(url) {
    const cover = document.getElementById("profileCover");
    if (!cover) return;
    cover.style.backgroundImage = "";
    cover.classList.toggle("has-cover", Boolean(url));
    setProfileImage(cover, url, { alt: "Profile cover photo", loading: "eager", priority: "high" });
}

function setInlineStatus(id, text, error = false) {
    const element = document.getElementById(id);
    if (!element) return;
    element.textContent = text;
    element.classList.toggle("error", error);
}

function normalizeUsername(value) {
    return value.trim().replace(/\s+/g, " ");
}

function validUsername(value) {
    return Array.from(value).length >= 3 && Array.from(value).length <= 20;
}

/* PHOTO PICKERS (profile photo + cover): choose from the phone/computer, crop, shrink and keep as a small data URL. */
const PHOTO_MAX_SOURCE_BYTES = 25 * 1024 * 1024;
// maxChars must stay below the avatarUrl / coverUrl size limits in firestore.rules
const PHOTO_PICKERS = {
    avatar: {
        width: 128, height: 128, maxChars: 12000,
        valueId: "editAvatarUrl", previewId: "editAvatarPreview", fileId: "editAvatarFile",
        chooseId: "chooseAvatarBtn", removeId: "removeAvatarBtn", chooseLabel: "CHOOSE PHOTO", noun: "Photo"
    },
    cover: {
        width: 480, height: 150, maxChars: 30000,
        valueId: "editCoverUrl", previewId: "editCoverPreview", fileId: "editCoverFile",
        chooseId: "chooseCoverBtn", removeId: "removeCoverBtn", chooseLabel: "CHOOSE COVER", noun: "Cover"
    }
};

function isUploadedPhoto(value) {
    return /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(value);
}

function setPhotoPickerValue(kind, url) {
    const config = PHOTO_PICKERS[kind];
    const input = document.getElementById(config.valueId);
    if (input) input.value = url || "";
    const preview = document.getElementById(config.previewId);
    if (!preview) return;
    if (kind === "avatar") {
        const initial = (document.getElementById("editUsername")?.value || currentProfile?.username || "U").trim().charAt(0).toUpperCase() || "U";
        preview.textContent = url ? "" : initial;
    }
    preview.classList.remove("has-photo");
    setProfileImage(preview, url, { alt: "", loading: "eager", priority: "low" });
}

function setAvatarPickerValue(url) { setPhotoPickerValue("avatar", url); }
function setCoverPickerValue(url) { setPhotoPickerValue("cover", url); }

function loadImageFromFile(file) {
    return new Promise((resolve, reject) => {
        const objectUrl = URL.createObjectURL(file);
        const image = new Image();
        image.onload = () => { URL.revokeObjectURL(objectUrl); resolve(image); };
        image.onerror = () => {
            URL.revokeObjectURL(objectUrl);
            reject(new Error("Could not read this image. Try a JPG or PNG photo."));
        };
        image.src = objectUrl;
    });
}

/* Center-crops the image to the picker's aspect ratio, scales it down and returns a JPEG data URL under maxChars. */
async function resizePhotoFile(file, { width, height, maxChars }) {
    const image = await loadImageFromFile(file);
    const sourceWidth = image.naturalWidth;
    const sourceHeight = image.naturalHeight;
    if (!sourceWidth || !sourceHeight) throw new Error("Could not read this image. Try a JPG or PNG photo.");
    const targetRatio = width / height;
    let cropWidth = sourceWidth;
    let cropHeight = sourceWidth / targetRatio;
    if (cropHeight > sourceHeight) {
        cropHeight = sourceHeight;
        cropWidth = sourceHeight * targetRatio;
    }
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    context.fillStyle = "#ffffff"; // JPEG has no transparency
    context.fillRect(0, 0, width, height);
    context.drawImage(
        image,
        (sourceWidth - cropWidth) / 2, (sourceHeight - cropHeight) / 2, cropWidth, cropHeight,
        0, 0, width, height
    );
    for (let quality = 0.85; quality >= 0.3; quality -= 0.05) {
        const dataUrl = canvas.toDataURL("image/jpeg", quality);
        if (dataUrl.length <= maxChars) return dataUrl;
    }
    throw new Error("This photo could not be shrunk enough. Try a different photo.");
}

Object.entries(PHOTO_PICKERS).forEach(([kind, config]) => {
    const chooseButton = document.getElementById(config.chooseId);
    const removeButton = document.getElementById(config.removeId);
    const fileInput = document.getElementById(config.fileId);
    if (chooseButton && fileInput) {
        chooseButton.addEventListener("click", () => fileInput.click());
        fileInput.addEventListener("change", async () => {
            const file = fileInput.files?.[0];
            fileInput.value = "";
            if (!file) return;
            if (file.type && !file.type.startsWith("image/")) {
                setInlineStatus("profileStatus", "Please choose an image file.", true);
                return;
            }
            if (file.size > PHOTO_MAX_SOURCE_BYTES) {
                setInlineStatus("profileStatus", "That photo is too large. Choose one under 25 MB.", true);
                return;
            }
            chooseButton.disabled = true;
            chooseButton.textContent = "PROCESSING...";
            try {
                setPhotoPickerValue(kind, await resizePhotoFile(file, config));
                setInlineStatus("profileStatus", `${config.noun} ready. Press SAVE PROFILE to apply it.`);
            } catch (error) {
                console.error(`Profile ${kind} photo error:`, error);
                setInlineStatus("profileStatus", error.message || "Could not use this photo.", true);
            } finally {
                chooseButton.disabled = false;
                chooseButton.textContent = config.chooseLabel;
            }
        });
    }
    if (removeButton) removeButton.addEventListener("click", () => {
        setPhotoPickerValue(kind, "");
        setInlineStatus("profileStatus", `${config.noun} removed. Press SAVE PROFILE to apply it.`);
    });
});

const saveProfileBtn = document.getElementById("saveProfileBtn");
if (saveProfileBtn) saveProfileBtn.addEventListener("click", async () => {
    const user = auth.currentUser;
    if (!user) return;

    const username = normalizeUsername(document.getElementById("editUsername").value);
    const avatarUrl = document.getElementById("editAvatarUrl").value.trim();
    const coverUrl = document.getElementById("editCoverUrl").value.trim();
    const avatarIsUpload = isUploadedPhoto(avatarUrl);
    const coverIsUpload = isUploadedPhoto(coverUrl);
    if (avatarUrl && !avatarIsUpload && !/^https?:\/\//i.test(avatarUrl)) {
        setInlineStatus("profileStatus", "The profile photo is not valid. Choose it again.", true);
        return;
    }
    if (avatarIsUpload && avatarUrl.length > PHOTO_PICKERS.avatar.maxChars) {
        setInlineStatus("profileStatus", "The profile photo is too large. Choose a different one.", true);
        return;
    }
    if (coverUrl && !coverIsUpload && !/^https?:\/\//i.test(coverUrl)) {
        setInlineStatus("profileStatus", "The cover photo is not valid. Choose it again.", true);
        return;
    }
    if (coverIsUpload && coverUrl.length > PHOTO_PICKERS.cover.maxChars) {
        setInlineStatus("profileStatus", "The cover photo is too large. Choose a different one.", true);
        return;
    }

    if (!validUsername(username)) {
        setInlineStatus("profileStatus", "Username must be between 3 and 20 characters.", true);
        return;
    }

    saveProfileBtn.disabled = true;
    saveProfileBtn.textContent = "SAVING...";

    try {
        const usernameLower = username.toLowerCase();
        const duplicate = await getDocs(query(
            collection(db, "publicProfiles"),
            where("usernameLower", "==", usernameLower)
        ));

        if (duplicate.docs.some(item => item.id !== user.uid)) {
            throw new Error("This username is already taken.");
        }

        await updateDoc(doc(db, "users", user.uid), { username, avatarUrl, coverUrl });
        await setDoc(doc(db, "publicProfiles", user.uid), {
            uid: user.uid,
            username,
            usernameLower,
            avatarUrl,
            coverUrl,
            studyTimeZone: currentProfile?.studyTimeZone || getLocalStudyTimeZone(),
            ...(isOwnerAccount(user) ? { isOwner: true } : {}),
            updatedAt: serverTimestamp()
        }, { merge: true });

        currentProfile = { ...currentProfile, username, avatarUrl, coverUrl, studyTimeZone: currentProfile?.studyTimeZone || getLocalStudyTimeZone() };
        document.getElementById("welcomeUsername").textContent = username;
        document.getElementById("sidebarUsername").textContent = username;
        document.getElementById("topbarUsername").textContent = username;
        document.getElementById("profileUsername").textContent = username;
        setAvatarPickerValue(avatarUrl);
        setCoverPickerValue(coverUrl);
        applyAvatar(avatarUrl, username.charAt(0).toUpperCase());
        applyCover(coverUrl);
        setInlineStatus("profileStatus", "Profile updated successfully. Friends will see the latest profile details.");
        await loadFriends(user.uid);
    } catch (error) {
        console.error("Profile update error:", error);
        setInlineStatus("profileStatus", error.message || "Could not update profile. Check Firestore Rules.", true);
    } finally {
        saveProfileBtn.disabled = false;
        saveProfileBtn.textContent = "SAVE PROFILE";
    }
});

const saveReligionBtn = document.getElementById("saveReligionBtn");
if (saveReligionBtn) saveReligionBtn.addEventListener("click", async () => {
    const user = auth.currentUser;
    const religion = document.getElementById("editReligion").value;
    if (!user || !isValidReligion(religion)) {
        setInlineStatus("religionStatus", "Choose Muslim or Christian.", true);
        return;
    }

    saveReligionBtn.disabled = true;
    saveReligionBtn.textContent = "SAVING...";
    try {
        await updateDoc(doc(db, "users", user.uid), { religion });
        currentProfile = { ...currentProfile, religion };
        document.getElementById("profileReligionValue").textContent = religion === "muslim" ? "Muslim" : "Christian";
        setInlineStatus("religionStatus", "Religion updated successfully.");
        synchronizePrayerProfile(currentProfile, user.uid);
    } catch (error) {
        console.error("Religion update failed:", error);
        setInlineStatus("religionStatus", error.code === "permission-denied"
            ? "Firestore denied this update. Publish the current Firestore Rules."
            : `Could not update religion (${error.code || "error"}).`, true);
    } finally {
        saveReligionBtn.disabled = false;
        saveReligionBtn.textContent = "UPDATE RELIGION";
    }
});

/* PRAYER REMINDER STATE */
const MUSLIM_PRAYERS = [
    { key: "Fajr", name: "الفجر", display: "Fajr" },
    { key: "Dhuhr", name: "الظهر", display: "Dhuhr" },
    { key: "Asr", name: "العصر", display: "Asr" },
    { key: "Maghrib", name: "المغرب", display: "Maghrib" },
    { key: "Isha", name: "العشاء", display: "Isha" }
];
const PRAYER_CALCULATION_METHODS = [
    { id: 5, label: "Egyptian General Authority" },
    { id: 3, label: "Muslim World League" },
    { id: 2, label: "Islamic Society of North America" },
    { id: 4, label: "Umm Al-Qura, Makkah" },
    { id: 1, label: "University of Islamic Sciences, Karachi" },
    { id: 12, label: "France (UOIF)" },
    { id: 13, label: "Diyanet, Turkey" }
];
let activePrayerUserId = null;
let activePrayerReligion = null;
let prayerSettings = normalizePrayerSettings(null);
let prayerCalculationMethod = 5;
let prayerTimes = null;
let prayerTimesStale = false;
let prayerYesterdayTimes = null;
let prayerTomorrowTimes = null;
let prayerBoundaryRequestKey = "";
let prayerBoundaryRequest = null;
let prayerBoundaryLoadedKey = "";
let prayerBoundaryRetryUntil = 0;
let prayerBoundaryError = "";
let christianPrayerReminders = [];
let prayerPending = null;
let prayerPauseActive = false;
let prayerTicker = null;
let prayerUserDocumentUnsubscribe = null;
let christianReminderUnsubscribe = null;
let prayerModalHeartbeat = null;
let prayerModalLockToken = null;
let prayerFetchToken = 0;
let prayerFetchInProgress = false;
let prayerLastRequestedDate = null;
let prayerSessionRestoreReady = true;
let prayerNextLabelUpdatedMinute = null;

function createPrayerToken() {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    return [...bytes].map(value => value.toString(16).padStart(2, "0")).join("");
}

const prayerTabId = createPrayerToken();

function prayerPendingKey(uid) { return `fantzawya_prayer_pending_${uid}`; }
function prayerConfirmedKey(uid) { return `fantzawya_prayer_confirmed_${uid}`; }
function prayerModalLockKey(uid) { return `fantzawya_prayer_modal_lock_${uid}`; }
function prayerCacheKey(uid) { return `fantzawya_prayer_cache_${uid}`; }
function prayerRetryKey(uid) { return `fantzawya_prayer_retry_${uid}`; }
function prayerMethodKey(uid) { return `fantzawya_prayer_method_${uid}`; }
function prayerDateCacheKey(uid, dayKey, settings) {
    return `${prayerCacheKey(uid)}_${encodeURIComponent(getPrayerLocationKey(settings.city, settings.country, settings.method))}_${dayKey}`;
}

function resetPrayerBoundaryState() {
    prayerBoundaryRequestKey = "";
    prayerBoundaryRequest = null;
    prayerBoundaryLoadedKey = "";
    prayerBoundaryRetryUntil = 0;
    prayerBoundaryError = "";
    prayerYesterdayTimes = null;
    prayerTomorrowTimes = null;
}

function readLocalJson(key, fallback = null) {
    try {
        const raw = localStorage.getItem(key);
        return raw ? JSON.parse(raw) : fallback;
    } catch (error) {
        console.warn("Could not read local prayer reminder state:", error);
        return fallback;
    }
}

function readPrayerPending(uid = activePrayerUserId) {
    if (!uid) return null;
    const pending = readLocalJson(prayerPendingKey(uid));
    if (!pending || pending.uid !== uid || typeof pending.id !== "string" ||
        typeof pending.reminderId !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(pending.dateKey) ||
        !["muslim", "christian"].includes(pending.kind) ||
        !Number.isFinite(Number(pending.dueAtMs)) || Number(pending.dueAtMs) <= 0) return null;
    return pending;
}

function prayerReminderIsPending() {
    if (!activePrayerUserId) return false;
    const pending = readPrayerPending(activePrayerUserId);
    if (pending) {
        prayerPending = pending;
        prayerPauseActive = true;
        return true;
    }
    return prayerPauseActive && prayerPending?.uid === activePrayerUserId;
}

function setPrayerStatus(text, error = false) {
    const status = document.getElementById("prayerSettingsStatus");
    if (!status) return;
    status.textContent = text;
    status.classList.toggle("error", error);
}

function readConfirmedPrayerIds(uid, dayKey) {
    const stored = readLocalJson(prayerConfirmedKey(uid), {});
    const state = stored && typeof stored === "object" && !Array.isArray(stored) ? stored : {};
    return new Set(Array.isArray(state?.[dayKey]) ? state[dayKey] : []);
}

function prayerReminderWasConfirmed(uid, dayKey, reminderId) {
    return readConfirmedPrayerIds(uid, dayKey).has(reminderId);
}

function markPrayerReminderConfirmed(pending) {
    const uid = pending.uid;
    const stored = readLocalJson(prayerConfirmedKey(uid), {});
    const state = stored && typeof stored === "object" && !Array.isArray(stored) ? stored : {};
    const ids = new Set(Array.isArray(state[pending.dateKey]) ? state[pending.dateKey] : []);
    ids.add(pending.reminderId);
    state[pending.dateKey] = [...ids];
    const oldDates = Object.keys(state).sort();
    oldDates.slice(0, Math.max(0, oldDates.length - 10)).forEach(day => delete state[day]);
    localStorage.setItem(prayerConfirmedKey(uid), JSON.stringify(state));
}

function releasePrayerModalLock(expectedToken = null) {
    const token = expectedToken || prayerModalLockToken;
    if (!token) return;
    if (prayerModalLockToken === token) {
        if (prayerModalHeartbeat) clearInterval(prayerModalHeartbeat);
        prayerModalHeartbeat = null;
        prayerModalLockToken = null;
    }
    if (!activePrayerUserId) return;
    const key = prayerModalLockKey(activePrayerUserId);
    const lock = readLocalJson(key);
    if (lock?.token === token) {
        try {
            localStorage.removeItem(key);
        } catch (error) {
            console.warn("Could not release the prayer modal tab lock:", error);
        }
    }
}

function closePrayerModalWithoutConfirming() {
    const dialog = document.getElementById("prayerReminderDialog");
    if (dialog?.open) dialog.close();
    releasePrayerModalLock();
}

function renderPrayerReminderModal(pending) {
    const dialog = document.getElementById("prayerReminderDialog");
    if (!dialog || !pending) return;
    const title = document.getElementById("prayerReminderTitle");
    const message = document.getElementById("prayerReminderMessage");
    const icon = dialog.querySelector(".prayer-reminder-icon");
    if (pending.kind === "muslim") {
        title.textContent = `حان الآن وقت أذان ${pending.prayerName} 🕌`;
        message.textContent = "حان وقت الصلاة، خُد استراحة وصلّي، وربنا يتقبل منك ❤️";
        if (icon) icon.textContent = "🕌";
    } else {
        title.textContent = "إخواتنا المسيحيين، حان وقت الصلاة ✝️";
        message.textContent = "خُد وقتك في الصلاة والراحة، ربنا يبارك يومك ❤️";
        if (icon) icon.textContent = "✝️";
    }
    if (!dialog.open) dialog.showModal();
}

function tryShowPendingPrayerModal() {
    if (!prayerSessionRestoreReady || !prayerPending || !activePrayerUserId || prayerPending.uid !== activePrayerUserId) return;
    const dialog = document.getElementById("prayerReminderDialog");
    if (!dialog || dialog.open || prayerModalLockToken || document.hidden) return;

    const key = prayerModalLockKey(activePrayerUserId);
    const currentLock = readLocalJson(key);
    if (currentLock?.expiresAt > Date.now() && currentLock.tabId !== prayerTabId) {
        setPrayerStatus("A prayer reminder is waiting for confirmation in another open tab.");
        return;
    }

    const token = createPrayerToken();
    prayerModalLockToken = token;
    const refreshLock = () => {
        localStorage.setItem(key, JSON.stringify({
            uid: activePrayerUserId,
            reminderId: prayerPending?.reminderId,
            pendingId: prayerPending?.id,
            tabId: prayerTabId,
            token,
            expiresAt: Date.now() + 12000
        }));
    };
    let canCoordinateTabs = true;
    try {
        refreshLock();
    } catch (error) {
        canCoordinateTabs = false;
        console.warn("Could not coordinate the prayer modal between tabs:", error);
        setPrayerStatus("This browser cannot synchronize reminder tabs; confirm the reminder in this tab.", true);
    }
    setTimeout(() => {
        const lock = canCoordinateTabs ? readLocalJson(key) : null;
        if (canCoordinateTabs &&
            (lock?.token !== token || prayerPending?.id !== lock.pendingId || prayerPending?.uid !== lock.uid)) {
            releasePrayerModalLock(token);
            return;
        }
        const currentPending = canCoordinateTabs ? readPrayerPending(activePrayerUserId) : prayerPending;
        if (document.hidden || !currentPending || prayerPending?.uid !== activePrayerUserId ||
            prayerPending?.id !== currentPending.id) {
            releasePrayerModalLock(token);
            return;
        }
        renderPrayerReminderModal(prayerPending);
        if (!canCoordinateTabs) return;
        prayerModalHeartbeat = setInterval(() => {
            if (document.hidden || !prayerPending || prayerPending.uid !== activePrayerUserId) {
                closePrayerModalWithoutConfirming();
                return;
            }
            refreshLock();
        }, 4000);
    }, 40);
}

function forcePauseTimerForPrayer(dueAtMs = Date.now()) {
    if (!activeSession || activeSession.status !== "running") return false;
    const phaseStart = Number(activeSession.phaseStartedAtMs) || Number(dueAtMs) || Date.now();
    const pauseAt = Math.min(Date.now(), Math.max(phaseStart, Number(dueAtMs) || Date.now()));
    advanceManualTimer(activeSession, pauseAt);
    if (activeSession.status === "running") {
        activeSession.phaseElapsedBeforePauseMs = getPhaseElapsedMilliseconds(activeSession, pauseAt);
        activeSession.phaseStartedAtMs = null;
        activeSession.pauseStartedAtMs = pauseAt;
        activeSession.status = "paused";
    }
    stopTimerTicker();
    saveLocalSession();
    renderTimerControls();
    updateTimerDisplay();
    setTimerMessage("Study timer paused for your prayer reminder. It will not resume automatically.");
    return true;
}

function createPendingPrayerReminder(reminder) {
    if (!activePrayerUserId || prayerReminderIsPending()) return;
    const pending = {
        ...reminder,
        uid: activePrayerUserId,
        sessionId: activeSession?.id || null,
        createdAt: Date.now()
    };
    prayerPending = pending;
    prayerPauseActive = true;
    try {
        localStorage.setItem(prayerPendingKey(activePrayerUserId), JSON.stringify(pending));
    } catch (error) {
        console.error("Could not persist the pending prayer reminder:", error);
        setPrayerStatus("The reminder is active, but this browser could not persist it locally. Keep this tab open until you confirm.", true);
    }
    forcePauseTimerForPrayer(pending.dueAtMs);
    renderTimerControls();
    tryShowPendingPrayerModal();
}

function confirmPrayerReminder() {
    const pending = prayerPending;
    if (!pending || pending.uid !== activePrayerUserId) return;
    try {
        markPrayerReminderConfirmed(pending);
        const stored = readPrayerPending(activePrayerUserId);
        if (stored?.id === pending.id) localStorage.removeItem(prayerPendingKey(activePrayerUserId));
        prayerPending = null;
        prayerPauseActive = false;
        closePrayerModalWithoutConfirming();
        setPrayerStatus("Reminder confirmed. Your study timer remains paused; resume it when you are ready.");
        renderTimerControls();
    } catch (error) {
        console.error("Could not confirm prayer reminder:", error);
        setPrayerStatus("Could not save your confirmation. The reminder will remain pending; retry.", true);
    }
}

document.getElementById("prayerReminderDialog")?.addEventListener("cancel", event => event.preventDefault());
document.getElementById("prayerReminderConfirm")?.addEventListener("click", confirmPrayerReminder);

function handlePrayerStorageEvent(event) {
    const uid = activePrayerUserId;
    if (!uid) return;
    if (event.key === prayerPendingKey(uid)) {
        const nextPending = event.newValue ? readLocalJson(prayerPendingKey(uid)) : null;
        if (nextPending?.id) {
            prayerPending = nextPending;
            prayerPauseActive = true;
            forcePauseTimerForPrayer(nextPending.dueAtMs);
            renderTimerControls();
            tryShowPendingPrayerModal();
        } else {
            prayerPending = null;
            prayerPauseActive = false;
            closePrayerModalWithoutConfirming();
            renderTimerControls();
        }
        return;
    }

    if (event.key === getTimerStorageKey(uid) && prayerReminderIsPending() && event.newValue) {
        try {
            const incoming = JSON.parse(event.newValue);
            if (!incoming?.id || (activeSession?.id && incoming.id !== activeSession.id)) return;
            activeSession = incoming;
            if (activeSession.status === "running") forcePauseTimerForPrayer(prayerPending.dueAtMs);
            else {
                stopTimerTicker();
                renderTimerControls();
                updateTimerDisplay();
            }
        } catch (error) {
            console.error("Could not synchronize the prayer pause across tabs:", error);
        }
    }
}

window.addEventListener("storage", handlePrayerStorageEvent);
window.addEventListener("beforeunload", releasePrayerModalLock);
document.addEventListener("visibilitychange", () => {
    if (document.hidden && prayerModalLockToken) closePrayerModalWithoutConfirming();
    else if (!document.hidden && prayerReminderIsPending()) tryShowPendingPrayerModal();
});

function getPrayerTimeZone(value) {
    if (typeof value !== "string" || !value) return getLocalStudyTimeZone();
    try {
        new Intl.DateTimeFormat("en-US", { timeZone: value });
        return value;
    } catch {
        return getLocalStudyTimeZone();
    }
}

function normalizePrayerMethod(value) {
    const method = Number(value);
    return Number.isInteger(method) && method >= 0 && method <= 23 ? method : 5;
}

function getPrayerLocationKey(city, country, method = prayerCalculationMethod) {
    return `${String(city).trim().toLowerCase()}|${String(country).trim().toLowerCase()}|${normalizePrayerMethod(method)}`;
}

function getPrayerApiSettings() {
    return {
        ...normalizePrayerSettings(prayerSettings),
        method: prayerCalculationMethod
    };
}

function readPrayerCalculationMethod(uid, profileSettings) {
    const storedMethod = readLocalJson(prayerMethodKey(uid));
    if (storedMethod !== null) return normalizePrayerMethod(storedMethod);
    return normalizePrayerMethod(profileSettings?.calculationMethod ?? profileSettings?.method ?? 5);
}

function syncPrayerMethodControl() {
    const select = document.getElementById("prayerCalculationMethod");
    if (!select) return;
    const value = String(prayerCalculationMethod);
    if (!select.querySelector(`option[value="${value}"]`)) {
        const option = document.createElement("option");
        option.value = value;
        option.textContent = PRAYER_CALCULATION_METHODS.find(method => method.id === prayerCalculationMethod)?.label ||
            `AlAdhan method ${value}`;
        select.append(option);
    }
    select.value = value;
}

async function fetchAlAdhanPrayerTimes(dayKey, settings) {
    const url = new URL(`https://api.aladhan.com/v1/timingsByCity/${formatAlAdhanDate(dayKey)}`);
    url.searchParams.set("city", settings.city);
    url.searchParams.set("country", settings.country);
    url.searchParams.set("method", String(settings.method));
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Prayer-time service returned HTTP ${response.status}.`);
    const payload = await response.json();
    if (payload.code !== 200 || !payload.data?.timings) {
        throw new Error(payload.status || "Prayer-time service returned an invalid response.");
    }
    const timings = {};
    for (const prayer of MUSLIM_PRAYERS) {
        timings[prayer.key] = parsePrayerClock(payload.data.timings[prayer.key]);
        if (!timings[prayer.key]) throw new Error(`Prayer-time service did not return ${prayer.display}.`);
    }
    timings.Sunrise = parsePrayerClock(payload.data.timings.Sunrise);
    if (!timings.Sunrise) throw new Error("Prayer-time service did not return Sunrise.");
    return {
        timings,
        timeZone: getPrayerTimeZone(payload.data.meta?.timezone)
    };
}

function renderNextPrayerLabel() {
    const nextLabel = document.getElementById("nextPrayerLabel");
    if (!nextLabel) return;

    if (!prayerTimes) {
        nextLabel.textContent = "Today's prayer times are not available yet.";
        return;
    }

    const today = getStudyDayKey(Date.now(), prayerTimes.timeZone);
    if (prayerTimes.dateKey !== today || prayerTimesStale) {
        nextLabel.textContent = "Showing the last successful prayer times; reminders are paused until today's times load.";
    } else {
        const upcoming = MUSLIM_PRAYERS.map(prayer => ({
            ...prayer,
            clock: prayerTimes.timings[prayer.key],
            dueAtMs: zonedClockToMillis(today, prayerTimes.timings[prayer.key], prayerTimes.timeZone)
        })).find(prayer => prayer.dueAtMs > Date.now());
        nextLabel.textContent = upcoming
            ? `Next prayer: ${upcoming.display} at ${upcoming.clock}`
            : "No upcoming prayer today.";
    }
}

function renderPrayerTimes() {
    const list = document.getElementById("prayerTimesList");
    if (!list) return;
    list.replaceChildren();
    renderNextPrayerLabel();

    if (!prayerTimes) {
        list.textContent = "Connect to the internet to load prayer times.";
        return;
    }

    MUSLIM_PRAYERS.forEach(prayer => {
        const row = document.createElement("div");
        row.className = "prayer-time-row";
        const name = document.createElement("strong");
        name.textContent = prayer.display;
        const time = document.createElement("span");
        time.textContent = prayerTimes.timings[prayer.key] || "—";
        row.append(name, time);
        list.append(row);
    });
}

function cachePrayerSchedule(uid, schedule) {
    try {
        localStorage.setItem(
            prayerDateCacheKey(uid, schedule.dateKey, schedule),
            JSON.stringify(schedule)
        );
    } catch (error) {
        console.warn("Could not cache this day's prayer schedule:", error);
    }
}

async function loadPrayerTimes(force = false) {
    const uid = activePrayerUserId;
    if (!uid || activePrayerReligion !== "muslim" || prayerFetchInProgress) return;
    const settings = getPrayerApiSettings();
    const locationKey = getPrayerLocationKey(settings.city, settings.country, settings.method);
    const cache = readLocalJson(prayerCacheKey(uid));
    const sameLocation = cache && getPrayerLocationKey(cache.city, cache.country, cache.method) === locationKey &&
        MUSLIM_PRAYERS.every(prayer => isValidPrayerTime(cache.timings?.[prayer.key])) &&
        isValidPrayerTime(cache.timings?.Sunrise) &&
        typeof cache.timeZone === "string" && /^\d{4}-\d{2}-\d{2}$/.test(cache.dateKey);
    const dateTimeZone = sameLocation ? getPrayerTimeZone(cache.timeZone) : getLocalStudyTimeZone();
    const requestDate = getStudyDayKey(Date.now(), dateTimeZone);

    if (!force && sameLocation && cache.dateKey === requestDate) {
        prayerTimes = cache;
        prayerTimesStale = false;
        prayerLastRequestedDate = requestDate;
        renderPrayerTimes();
        updatePrayerPage();
        return;
    }

    const retry = readLocalJson(prayerRetryKey(uid));
    if (!force && retry?.locationKey === locationKey && retry?.dateKey === requestDate &&
        retry.expiresAt > Date.now()) {
        prayerTimes = sameLocation ? cache : null;
        prayerTimesStale = Boolean(sameLocation && cache.dateKey !== requestDate);
        renderPrayerTimes();
        return;
    }

    const token = ++prayerFetchToken;
    prayerFetchInProgress = true;
    prayerLastRequestedDate = requestDate;
    if (sameLocation) {
        prayerTimes = cache;
        prayerTimesStale = cache.dateKey !== requestDate;
    }
    const status = document.getElementById("prayerTimesStatus");
    if (status) {
        status.textContent = "Loading today's prayer times…";
        status.classList.remove("error");
    }
    renderPrayerTimes();

    try {
        let response = await fetchAlAdhanPrayerTimes(requestDate, settings);
        let cityDate = getStudyDayKey(Date.now(), response.timeZone);
        if (cityDate !== requestDate) {
            response = await fetchAlAdhanPrayerTimes(cityDate, settings);
            cityDate = getStudyDayKey(Date.now(), response.timeZone);
        }
        if (token !== prayerFetchToken || activePrayerUserId !== uid) return;

        prayerTimes = {
            city: settings.city,
            country: settings.country,
            method: settings.method,
            dateKey: cityDate,
            timeZone: response.timeZone,
            timings: response.timings,
            fetchedAt: Date.now()
        };
        prayerTimesStale = prayerTimes.dateKey !== getStudyDayKey(Date.now(), prayerTimes.timeZone);
        try {
            localStorage.setItem(prayerCacheKey(uid), JSON.stringify(prayerTimes));
            localStorage.removeItem(prayerRetryKey(uid));
        } catch (storageError) {
            console.warn("Could not cache prayer times locally:", storageError);
        }
        cachePrayerSchedule(uid, prayerTimes);
        prayerLastRequestedDate = prayerTimes.dateKey;
        if (status) status.textContent = prayerTimesStale
            ? "Prayer times were updated; the city's local date has changed. Refreshing shortly."
            : "Prayer times updated for today.";
        renderPrayerTimes();
        updatePrayerPage();
        checkPrayerReminders();
    } catch (error) {
        if (token !== prayerFetchToken || activePrayerUserId !== uid) return;
        console.error("Could not load AlAdhan prayer times:", error);
        const retryDate = sameLocation ? getStudyDayKey(Date.now(), getPrayerTimeZone(cache.timeZone)) : requestDate;
        try {
            localStorage.setItem(prayerRetryKey(uid), JSON.stringify({
                locationKey,
                dateKey: retryDate,
                expiresAt: Date.now() + 20 * 60 * 1000
            }));
        } catch (storageError) {
            console.warn("Could not persist the prayer-time retry delay:", storageError);
        }
        prayerTimes = sameLocation ? cache : null;
        prayerTimesStale = Boolean(sameLocation && cache.dateKey !== retryDate);
        if (status) {
            status.textContent = sameLocation
                ? "Prayer-time service is unavailable. Showing the last successful times."
                : "Could not load prayer times. Check the city and your internet connection, then retry.";
            status.classList.add("error");
        }
        renderPrayerTimes();
        updatePrayerPage();
    } finally {
        if (token === prayerFetchToken) prayerFetchInProgress = false;
    }
}

function renderChristianPrayerReminders() {
    const list = document.getElementById("christianPrayerReminderList");
    if (!list) return;
    list.replaceChildren();
    if (!christianPrayerReminders.length) {
        list.textContent = "No prayer reminders yet. Add one above.";
        return;
    }

    christianPrayerReminders.forEach(reminder => {
        const row = document.createElement("div");
        row.className = "prayer-reminder-row";
        const details = document.createElement("div");
        const title = document.createElement("strong");
        title.textContent = reminder.title;
        const time = document.createElement("small");
        time.textContent = reminder.time;
        details.append(title, time);

        const actions = document.createElement("div");
        actions.className = "prayer-reminder-row-actions";
        const enabledLabel = document.createElement("label");
        enabledLabel.className = "prayer-enabled-toggle";
        const enabled = document.createElement("input");
        enabled.type = "checkbox";
        enabled.checked = reminder.enabled;
        enabled.setAttribute("aria-label", `Enable ${reminder.title}`);
        enabled.addEventListener("change", () => setChristianReminderEnabled(reminder, enabled.checked, enabled));
        enabledLabel.append(enabled, document.createTextNode("Enabled"));

        const edit = document.createElement("button");
        edit.type = "button";
        edit.className = "mini-action";
        edit.textContent = "EDIT";
        edit.addEventListener("click", () => beginEditChristianReminder(reminder));

        const remove = document.createElement("button");
        remove.type = "button";
        remove.className = "mini-action danger-action";
        remove.textContent = "DELETE";
        remove.addEventListener("click", () => deleteChristianReminder(reminder));
        actions.append(enabledLabel, edit, remove);
        row.append(details, actions);
        list.append(row);
    });
}

function beginEditChristianReminder(reminder) {
    document.getElementById("editingChristianReminderTime").value = reminder.time;
    document.getElementById("christianPrayerTitle").value = reminder.title;
    document.getElementById("christianPrayerTime").value = reminder.time;
    document.getElementById("saveChristianPrayerReminder").textContent = "SAVE CHANGES";
    document.getElementById("cancelChristianPrayerEdit").hidden = false;
    document.getElementById("christianPrayerTitle").focus();
}

function resetChristianReminderForm() {
    document.getElementById("christianPrayerReminderForm").reset();
    document.getElementById("editingChristianReminderTime").value = "";
    document.getElementById("saveChristianPrayerReminder").textContent = "ADD REMINDER";
    document.getElementById("cancelChristianPrayerEdit").hidden = true;
}

async function saveChristianPrayerReminder(event) {
    event.preventDefault();
    const uid = auth.currentUser?.uid;
    if (!uid || activePrayerReligion !== "christian") return;
    const title = document.getElementById("christianPrayerTitle").value.trim();
    const time = document.getElementById("christianPrayerTime").value;
    const oldTime = document.getElementById("editingChristianReminderTime").value;
    if (!title || title.length > 80 || !isValidPrayerTime(time)) {
        setPrayerStatus("Enter a reminder title and a valid time.", true);
        return;
    }
    const existing = christianPrayerReminders.find(item => item.time === time);
    if (existing && time !== oldTime) {
        setPrayerStatus("A reminder already exists at that time. Choose a different time.", true);
        return;
    }

    const button = document.getElementById("saveChristianPrayerReminder");
    button.disabled = true;
    const reminderRef = doc(db, "users", uid, "prayerReminders", time);
    const oldRef = oldTime ? doc(db, "users", uid, "prayerReminders", oldTime) : null;
    try {
        await runTransaction(db, async transaction => {
            const targetSnapshot = await transaction.get(reminderRef);
            const oldSnapshot = oldRef && oldTime !== time ? await transaction.get(oldRef) : null;
            if (oldRef && oldTime !== time && !oldSnapshot.exists()) {
                throw new Error("This reminder changed in another tab. Refresh the list and retry.");
            }
            if (targetSnapshot.exists() && oldTime !== time) {
                throw new Error("A reminder already exists at that time.");
            }
            const existingReminder = oldTime
                ? christianPrayerReminders.find(item => item.time === oldTime)
                : null;
            if (oldRef && oldTime !== time) transaction.delete(oldRef);
            transaction.set(reminderRef, {
                title,
                time,
                enabled: existingReminder?.enabled !== false,
                updatedAt: serverTimestamp()
            });
        });
        resetChristianReminderForm();
        setPrayerStatus("Prayer reminder saved.");
    } catch (error) {
        console.error("Could not save Christian prayer reminder:", error);
        setPrayerStatus(error.code === "permission-denied"
            ? "Firestore denied this reminder. Publish the current Firestore Rules."
            : `Could not save reminder (${error.code || "error"}): ${error.message || "Try again."}`, true);
    } finally {
        button.disabled = false;
    }
}

async function setChristianReminderEnabled(reminder, enabled, input) {
    const uid = auth.currentUser?.uid;
    if (!uid || activePrayerReligion !== "christian") return;
    input.disabled = true;
    try {
        await updateDoc(doc(db, "users", uid, "prayerReminders", reminder.time), {
            enabled,
            updatedAt: serverTimestamp()
        });
        setPrayerStatus(enabled ? "Reminder enabled." : "Reminder disabled.");
    } catch (error) {
        console.error("Could not update Christian prayer reminder:", error);
        input.checked = reminder.enabled !== false;
        setPrayerStatus(`Could not update reminder (${error.code || "error"}).`, true);
    } finally {
        input.disabled = false;
    }
}

async function deleteChristianReminder(reminder) {
    const uid = auth.currentUser?.uid;
    if (!uid || activePrayerReligion !== "christian") return;
    try {
        await deleteDoc(doc(db, "users", uid, "prayerReminders", reminder.time));
        setPrayerStatus("Prayer reminder deleted.");
    } catch (error) {
        console.error("Could not delete Christian prayer reminder:", error);
        setPrayerStatus(`Could not delete reminder (${error.code || "error"}).`, true);
    }
}

function subscribeToChristianPrayerReminders(uid) {
    if (christianReminderUnsubscribe) christianReminderUnsubscribe();
    christianReminderUnsubscribe = null;
    christianPrayerReminders = [];
    if (activePrayerReligion !== "christian") {
        renderChristianPrayerReminders();
        return;
    }

    christianReminderUnsubscribe = onSnapshot(collection(db, "users", uid, "prayerReminders"), snapshot => {
        if (activePrayerUserId !== uid || activePrayerReligion !== "christian") return;
        christianPrayerReminders = snapshot.docs.map(item => {
            const data = item.data();
            return {
                id: item.id,
                ...data,
                enabled: data.enabled !== false
            };
        }).filter(item => isValidPrayerTime(item.time) && typeof item.title === "string")
            .sort((a, b) => a.time.localeCompare(b.time));
        renderChristianPrayerReminders();
        checkPrayerReminders();
    }, error => {
        console.error("Could not synchronize Christian prayer reminders:", error);
        setPrayerStatus(`Could not load prayer reminders (${error.code || "error"}).`, true);
    });
}

function renderPrayerSettings() {
    const muslimSettings = document.getElementById("muslimPrayerSettings");
    const christianSettings = document.getElementById("christianPrayerSettings");
    const description = document.getElementById("prayerReligionDescription");
    const isMuslim = activePrayerReligion === "muslim";
    const isChristian = activePrayerReligion === "christian";
    if (muslimSettings) muslimSettings.hidden = !isMuslim;
    if (christianSettings) christianSettings.hidden = !isChristian;
    if (description) {
        description.textContent = isMuslim
            ? "Daily prayer times are calculated for your selected city and kept private to your account."
            : isChristian
                ? "Create private prayer reminders using your device's local time."
                : "Choose a religion in your profile to configure prayer reminders.";
    }
    const citySelect = document.getElementById("prayerCityInput");
    if (citySelect) {
        const savedCity = prayerSettings.city;
        if (![...citySelect.options].some(option => option.value === savedCity)) {
            const legacyOption = document.createElement("option");
            legacyOption.value = savedCity;
            legacyOption.textContent = `${savedCity} (saved location)`;
            citySelect.append(legacyOption);
        }
        citySelect.value = savedCity;
    }
    document.getElementById("prayerCountryInput").value = "Egypt";
    document.getElementById("muslimPrayerEnabled").checked = prayerSettings.enabled;
    renderPrayerTimes();
    renderChristianPrayerReminders();
}

function synchronizePrayerProfile(data, uid) {
    if (activePrayerUserId !== uid) return;
    const oldReligion = activePrayerReligion;
    const oldSettings = prayerSettings;
    if (isValidReligion(data.religion)) activePrayerReligion = data.religion;
    prayerSettings = normalizePrayerSettings(data.prayerSettings);
    const religionChanged = oldReligion !== activePrayerReligion;
    const settingsChanged = oldSettings.city !== prayerSettings.city ||
        oldSettings.country !== prayerSettings.country ||
        oldSettings.enabled !== prayerSettings.enabled;
    if (currentProfile) currentProfile = {
        ...currentProfile,
        religion: activePrayerReligion,
        prayerSettings
    };
    updatePrayerNavigationVisibility();
    if (!religionChanged && !settingsChanged) return;
    renderPrayerSettings();
    if (religionChanged) {
        prayerFetchToken += 1;
        prayerFetchInProgress = false;
        prayerLastRequestedDate = null;
        prayerTimes = null;
        prayerTimesStale = false;
        resetPrayerBoundaryState();
        subscribeToChristianPrayerReminders(uid);
        if (activePrayerReligion === "muslim") {
            loadPrayerTimes();
        }
    } else if (activePrayerReligion === "muslim" &&
        (oldSettings.city !== prayerSettings.city || oldSettings.country !== prayerSettings.country)) {
        prayerLastRequestedDate = null;
        prayerTimes = null;
        prayerTimesStale = false;
        resetPrayerBoundaryState();
        prayerFetchToken += 1;
        prayerFetchInProgress = false;
        loadPrayerTimes(true);
    } else if (activePrayerReligion === "muslim" && !prayerTimes) {
        loadPrayerTimes();
    }
}

function initializePrayerReminderSystem(uid, profile) {
    if (auth.currentUser?.uid !== uid) return;
    if (prayerTicker) clearInterval(prayerTicker);
    if (prayerUserDocumentUnsubscribe) prayerUserDocumentUnsubscribe();
    prayerUserDocumentUnsubscribe = null;
    if (christianReminderUnsubscribe) christianReminderUnsubscribe();
    christianReminderUnsubscribe = null;
    prayerFetchToken += 1;
    prayerFetchInProgress = false;
    prayerLastRequestedDate = null;

    activePrayerUserId = uid;
    activePrayerReligion = profile.religion;
    prayerSettings = normalizePrayerSettings(profile.prayerSettings);
    prayerCalculationMethod = readPrayerCalculationMethod(uid, profile.prayerSettings);
    prayerTimes = null;
    prayerTimesStale = false;
    resetPrayerBoundaryState();
    prayerPending = readPrayerPending(uid);
    prayerPauseActive = Boolean(prayerPending);
    prayerSessionRestoreReady = false;
    renderPrayerSettings();

    prayerUserDocumentUnsubscribe = onSnapshot(doc(db, "users", uid), snapshot => {
        if (!snapshot.exists()) return;
        synchronizePrayerProfile(snapshot.data(), uid);
    }, error => {
        console.error("Could not synchronize prayer settings:", error);
        setPrayerStatus(`Could not sync prayer settings (${error.code || "error"}).`, true);
    });
    subscribeToChristianPrayerReminders(uid);
    if (activePrayerReligion === "muslim") loadPrayerTimes();
    prayerTicker = setInterval(() => {
        checkPrayerReminders();
        updatePrayerPage();
    }, 1000);
    if (prayerPending) {
        forcePauseTimerForPrayer(prayerPending.dueAtMs);
        tryShowPendingPrayerModal();
    }
    checkPrayerReminders();
}

function stopPrayerReminderSystem() {
    if (prayerTicker) clearInterval(prayerTicker);
    prayerTicker = null;
    if (prayerUserDocumentUnsubscribe) prayerUserDocumentUnsubscribe();
    if (christianReminderUnsubscribe) christianReminderUnsubscribe();
    prayerUserDocumentUnsubscribe = null;
    christianReminderUnsubscribe = null;
    prayerFetchToken += 1;
    prayerFetchInProgress = false;
    closePrayerModalWithoutConfirming();
    activePrayerUserId = null;
    activePrayerReligion = null;
    prayerPending = null;
    prayerPauseActive = false;
    prayerSessionRestoreReady = true;
    prayerTimes = null;
    prayerTimesStale = false;
    resetPrayerBoundaryState();
    christianPrayerReminders = [];
}

function markPrayerSessionRestoreReady(uid) {
    if (activePrayerUserId !== uid) return;
    prayerSessionRestoreReady = true;
    if (prayerReminderIsPending()) {
        forcePauseTimerForPrayer(prayerPending.dueAtMs);
        tryShowPendingPrayerModal();
    }
}

async function saveMuslimPrayerSettings() {
    const uid = auth.currentUser?.uid;
    if (!uid || activePrayerReligion !== "muslim") return;
    const city = document.getElementById("prayerCityInput").value.trim();
    const country = "Egypt";
    if (!city || city.length > 80) {
        setPrayerStatus("Choose a valid Egyptian governorate.", true);
        return;
    }
    const nextSettings = {
        city,
        country,
        enabled: document.getElementById("muslimPrayerEnabled").checked
    };
    const button = document.getElementById("saveMuslimPrayerSettings");
    button.disabled = true;
    try {
        await updateDoc(doc(db, "users", uid), { prayerSettings: nextSettings });
        currentProfile = { ...currentProfile, prayerSettings: nextSettings };
        const locationChanged = getPrayerLocationKey(city, country) !==
            getPrayerLocationKey(prayerSettings.city, prayerSettings.country);
        prayerSettings = nextSettings;
        setPrayerStatus("Prayer settings saved.");
        renderPrayerSettings();
        if (locationChanged) {
            prayerLastRequestedDate = null;
            prayerTimes = null;
            prayerTimesStale = false;
            prayerFetchToken += 1;
            prayerFetchInProgress = false;
            resetPrayerBoundaryState();
            await loadPrayerTimes(true);
        }
    } catch (error) {
        console.error("Could not save Muslim prayer settings:", error);
        setPrayerStatus(error.code === "permission-denied"
            ? "Firestore denied this update. Publish the current Firestore Rules."
            : `Could not save prayer settings (${error.code || "error"}).`, true);
    } finally {
        button.disabled = false;
    }
}

function getPrayerDueAt(dateKey, clock, timeZone) {
    return timeZone
        ? zonedClockToMillis(dateKey, clock, timeZone)
        : localClockToMillis(dateKey, clock);
}

function checkPrayerReminders() {
    if (!activePrayerUserId || !isValidReligion(activePrayerReligion)) return;
    if (prayerReminderIsPending()) {
        forcePauseTimerForPrayer(prayerPending.dueAtMs);
        if (prayerSessionRestoreReady) tryShowPendingPrayerModal();
        return;
    }

    const now = Date.now();
    if (activePrayerReligion === "muslim") {
        const minute = Math.floor(now / 60000);
        if (minute !== prayerNextLabelUpdatedMinute) {
            prayerNextLabelUpdatedMinute = minute;
            renderNextPrayerLabel();
        }
        const timeZone = prayerTimes?.timeZone || getLocalStudyTimeZone();
        const today = getStudyDayKey(now, timeZone);
        if (prayerLastRequestedDate !== today && !prayerFetchInProgress) {
            loadPrayerTimes();
        }
        if (!prayerSettings.enabled || !prayerTimes || prayerTimesStale || prayerTimes.dateKey !== today) return;
        for (const prayer of MUSLIM_PRAYERS) {
            const dueAtMs = getPrayerDueAt(today, prayerTimes.timings[prayer.key], prayerTimes.timeZone);
            const reminderId = `muslim-${prayer.key.toLowerCase()}`;
            if (now >= dueAtMs && now - dueAtMs <= 120000 &&
                !prayerReminderWasConfirmed(activePrayerUserId, today, reminderId)) {
                createPendingPrayerReminder({
                    id: `${today}|${reminderId}`,
                    dateKey: today,
                    reminderId,
                    kind: "muslim",
                    prayerName: prayer.name,
                    dueAtMs
                });
                return;
            }
        }
        return;
    }

    const today = getStudyDayKey(now, getLocalStudyTimeZone());
    for (const reminder of christianPrayerReminders) {
        if (reminder.enabled === false || !isValidPrayerTime(reminder.time)) continue;
        const dueAtMs = localClockToMillis(today, reminder.time);
        const reminderId = `christian-${reminder.time}`;
        if (now >= dueAtMs && now - dueAtMs <= 120000 &&
            !prayerReminderWasConfirmed(activePrayerUserId, today, reminderId)) {
            createPendingPrayerReminder({
                id: `${today}|${reminderId}`,
                dateKey: today,
                reminderId,
                kind: "christian",
                prayerName: reminder.title,
                dueAtMs
            });
            return;
        }
    }
}

function formatPrayerClockForDisplay(timestamp, timeZone, includeSeconds = false) {
    return new Intl.DateTimeFormat(undefined, {
        timeZone,
        hour: "numeric",
        minute: "2-digit",
        ...(includeSeconds ? { second: "2-digit" } : {})
    }).format(new Date(timestamp));
}

function formatPrayerElapsed(milliseconds) {
    const totalSeconds = Math.max(0, Math.floor(milliseconds / 1000));
    const days = Math.floor(totalSeconds / 86400);
    const hours = Math.floor((totalSeconds % 86400) / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    const clock = [hours, minutes, seconds].map(value => String(value).padStart(2, "0")).join(":");
    return days ? `${days}d ${clock}` : clock;
}

function isCompletePrayerSchedule(schedule, settings, dayKey) {
    return schedule?.dateKey === dayKey &&
        getPrayerLocationKey(schedule.city, schedule.country, schedule.method) ===
            getPrayerLocationKey(settings.city, settings.country, settings.method) &&
        typeof schedule.timeZone === "string" &&
        MUSLIM_PRAYERS.every(prayer => isValidPrayerTime(schedule.timings?.[prayer.key])) &&
        isValidPrayerTime(schedule.timings?.Sunrise);
}

async function loadPrayerScheduleForDate(dayKey, settings) {
    const uid = activePrayerUserId;
    if (!uid) throw new Error("Sign in to load prayer times.");
    const cacheKey = prayerDateCacheKey(uid, dayKey, settings);
    const cached = readLocalJson(cacheKey);
    if (isCompletePrayerSchedule(cached, settings, dayKey)) return cached;

    const response = await fetchAlAdhanPrayerTimes(dayKey, settings);
    const schedule = {
        city: settings.city,
        country: settings.country,
        method: settings.method,
        dateKey: dayKey,
        timeZone: response.timeZone,
        timings: response.timings,
        fetchedAt: Date.now()
    };
    try {
        localStorage.setItem(cacheKey, JSON.stringify(schedule));
    } catch (error) {
        console.warn("Could not cache adjacent-day prayer times:", error);
    }
    return schedule;
}

function ensurePrayerBoundaryTimes(today, now) {
    if (!prayerTimes || prayerTimes.dateKey !== today || prayerTimesStale) return;
    const uid = activePrayerUserId;
    if (!uid) return;
    const settings = getPrayerApiSettings();
    const fajrAt = zonedClockToMillis(today, prayerTimes.timings.Fajr, prayerTimes.timeZone);
    const ishaAt = zonedClockToMillis(today, prayerTimes.timings.Isha, prayerTimes.timeZone);
    const previousDate = now < fajrAt ? shiftPrayerDate(today, -1) : null;
    const nextDate = now >= ishaAt ? shiftPrayerDate(today, 1) : null;
    const requestKey = [
        activePrayerUserId,
        getPrayerLocationKey(settings.city, settings.country, settings.method),
        previousDate || "",
        nextDate || ""
    ].join("|");
    if (requestKey === prayerBoundaryRequestKey &&
        (prayerBoundaryRequest || prayerBoundaryLoadedKey === requestKey ||
            prayerBoundaryRetryUntil > Date.now())) return;

    prayerBoundaryRequestKey = requestKey;
    prayerBoundaryLoadedKey = "";
    prayerBoundaryRetryUntil = 0;
    prayerBoundaryError = "";
    prayerYesterdayTimes = null;
    prayerTomorrowTimes = null;
    if (!previousDate && !nextDate) {
        prayerBoundaryLoadedKey = requestKey;
        return;
    }

    prayerBoundaryRequest = (async () => {
        try {
            const [yesterday, tomorrow] = await Promise.all([
                previousDate ? loadPrayerScheduleForDate(previousDate, settings) : null,
                nextDate ? loadPrayerScheduleForDate(nextDate, settings) : null
            ]);
            if (requestKey !== prayerBoundaryRequestKey || activePrayerUserId !== uid) return;
            prayerYesterdayTimes = yesterday;
            prayerTomorrowTimes = tomorrow;
            prayerBoundaryLoadedKey = requestKey;
            updatePrayerPage();
        } catch (error) {
            if (requestKey !== prayerBoundaryRequestKey) return;
            console.error("Could not load adjacent-day prayer times:", error);
            prayerBoundaryRetryUntil = Date.now() + 5 * 60 * 1000;
            prayerBoundaryError = "Some previous/next-day times are unavailable. Check your connection and try again.";
            updatePrayerPage();
        } finally {
            if (requestKey === prayerBoundaryRequestKey) prayerBoundaryRequest = null;
        }
    })();
}

function renderPrayerSchedule(schedule, timeZone) {
    const list = document.getElementById("prayerScheduleList");
    list.replaceChildren();
    schedule.forEach(entry => {
        const row = document.createElement("li");
        row.className = `prayer-schedule-item ${entry.passed ? "is-passed" : "is-upcoming"}${entry.next ? " is-next" : ""}${entry.informational ? " is-informational" : ""}`;
        const details = document.createElement("div");
        details.className = "prayer-schedule-details";
        const name = document.createElement("strong");
        name.textContent = entry.informational ? "Sunrise" : MUSLIM_PRAYERS.find(prayer => prayer.key === entry.key)?.display || entry.key;
        const label = document.createElement("small");
        label.textContent = entry.informational ? "Informational" : entry.next ? "Next prayer" : entry.passed ? "Passed" : "Upcoming";
        details.append(name, label);
        const time = document.createElement("time");
        time.dateTime = `${entry.dateKey}T${entry.time}`;
        time.textContent = formatPrayerClockForDisplay(entry.dueAtMs, timeZone);
        row.append(details, time);
        list.append(row);
    });
}

function updatePrayerPage() {
    const page = document.getElementById("page-prayers");
    if (!page || !page.classList.contains("active") || activePrayerReligion !== "muslim") return;
    const cityLabel = document.getElementById("prayerPageCity");
    const timezoneLabel = document.getElementById("prayerPageTimezone");
    const dateLabel = document.getElementById("prayerPageDate");
    const status = document.getElementById("prayerPageStatus");
    const scheduleList = document.getElementById("prayerScheduleList");
    const now = Date.now();
    const timeZone = prayerTimes?.timeZone || getLocalStudyTimeZone();
    const today = getStudyDayKey(now, timeZone);

    cityLabel.textContent = `${prayerSettings.city}, ${prayerSettings.country}`;
    timezoneLabel.textContent = `Times shown in ${timeZone}`;
    dateLabel.textContent = new Intl.DateTimeFormat(undefined, {
        timeZone,
        dateStyle: "full"
    }).format(new Date(now));
    document.getElementById("prayerCurrentTime").textContent =
        formatPrayerClockForDisplay(now, timeZone, true);
    syncPrayerMethodControl();

    if (!prayerTimes) {
        status.textContent = document.getElementById("prayerTimesStatus")?.textContent ||
            "Loading today's prayer schedule…";
        status.classList.toggle("error", Boolean(document.getElementById("prayerTimesStatus")?.classList.contains("error")));
        document.getElementById("prayerNextName").textContent = "Unavailable";
        document.getElementById("prayerNextTime").textContent = "--:--";
        document.getElementById("prayerNextCountdown").textContent = "--:--:--";
        document.getElementById("prayerPreviousName").textContent = "Unavailable";
        document.getElementById("prayerPreviousTime").textContent = "--:--";
        document.getElementById("prayerSincePrevious").textContent = "--:--:--";
        scheduleList.replaceChildren();
        const placeholder = document.createElement("li");
        placeholder.className = "prayer-schedule-placeholder";
        placeholder.textContent = "No prayer times are available yet.";
        scheduleList.append(placeholder);
        return;
    }

    if (prayerTimes.dateKey !== today || prayerTimesStale) {
        status.textContent = document.getElementById("prayerTimesStatus")?.textContent ||
            "Today's prayer times are being refreshed. The displayed cached schedule may be outdated.";
        status.classList.add("error");
        document.getElementById("prayerNextName").textContent = "Updating…";
        document.getElementById("prayerNextTime").textContent = "--:--";
        document.getElementById("prayerNextCountdown").textContent = "--:--:--";
        document.getElementById("prayerPreviousName").textContent = "Updating…";
        document.getElementById("prayerPreviousTime").textContent = "--:--";
        document.getElementById("prayerSincePrevious").textContent = "--:--:--";
        renderPrayerSchedule(
            buildPrayerTimeline({
                nowMs: now,
                dateKey: prayerTimes.dateKey,
                timeZone: prayerTimes.timeZone,
                todayTimings: prayerTimes.timings
            }).schedule,
            prayerTimes.timeZone
        );
        return;
    }

    ensurePrayerBoundaryTimes(today, now);
    const timeline = buildPrayerTimeline({
        nowMs: now,
        dateKey: today,
        timeZone,
        todayTimings: prayerTimes.timings,
        previousDayTimings: prayerYesterdayTimes?.dateKey === shiftPrayerDate(today, -1)
            ? prayerYesterdayTimes.timings
            : null,
        nextDayTimings: prayerTomorrowTimes?.dateKey === shiftPrayerDate(today, 1)
            ? prayerTomorrowTimes.timings
            : null
    });
    const apiStatus = document.getElementById("prayerTimesStatus");
    status.textContent = prayerBoundaryError || apiStatus?.textContent || "Prayer schedule is up to date.";
    status.classList.toggle("error", Boolean(prayerBoundaryError || apiStatus?.classList.contains("error")));
    if (timeline.nextPrayer) {
        const nextName = MUSLIM_PRAYERS.find(prayer => prayer.key === timeline.nextPrayer.key)?.display || timeline.nextPrayer.key;
        document.getElementById("prayerNextName").textContent =
            `${nextName}${timeline.nextPrayer.dateKey !== today ? " • Tomorrow" : ""}`;
        document.getElementById("prayerNextTime").textContent =
            formatPrayerClockForDisplay(timeline.nextPrayer.dueAtMs, timeZone);
        document.getElementById("prayerNextCountdown").textContent =
            formatPrayerElapsed(timeline.nextPrayer.dueAtMs - now);
    } else {
        document.getElementById("prayerNextName").textContent =
            prayerBoundaryRequest ? "Loading tomorrow's Fajr…" : "Next prayer unavailable";
        document.getElementById("prayerNextTime").textContent = "--:--";
        document.getElementById("prayerNextCountdown").textContent = "--:--:--";
    }
    if (timeline.previousPrayer) {
        const previousName = MUSLIM_PRAYERS.find(prayer => prayer.key === timeline.previousPrayer.key)?.display || timeline.previousPrayer.key;
        document.getElementById("prayerPreviousName").textContent =
            `${previousName}${timeline.previousPrayer.dateKey !== today ? " • Yesterday" : ""}`;
        document.getElementById("prayerPreviousTime").textContent =
            formatPrayerClockForDisplay(timeline.previousPrayer.dueAtMs, timeZone);
        document.getElementById("prayerSincePrevious").textContent =
            formatPrayerElapsed(now - timeline.previousPrayer.dueAtMs);
    } else {
        document.getElementById("prayerPreviousName").textContent =
            prayerBoundaryRequest ? "Loading yesterday's Isha…" : "Previous prayer unavailable";
        document.getElementById("prayerPreviousTime").textContent = "--:--";
        document.getElementById("prayerSincePrevious").textContent = "--:--:--";
    }
    renderPrayerSchedule(timeline.schedule, timeZone);
}

async function selectPrayerCalculationMethod() {
    const uid = activePrayerUserId;
    if (!uid || activePrayerReligion !== "muslim") return;
    const nextMethod = normalizePrayerMethod(document.getElementById("prayerCalculationMethod").value);
    if (nextMethod === prayerCalculationMethod) return;
    prayerCalculationMethod = nextMethod;
    try {
        localStorage.setItem(prayerMethodKey(uid), JSON.stringify(nextMethod));
    } catch (error) {
        console.warn("Could not persist the selected prayer calculation method:", error);
        setPrayerStatus("Method changed for this session, but this browser could not save the preference.", true);
    }
    prayerFetchToken += 1;
    prayerFetchInProgress = false;
    prayerLastRequestedDate = null;
    prayerTimes = null;
    prayerTimesStale = false;
    resetPrayerBoundaryState();
    const pageStatus = document.getElementById("prayerPageStatus");
    pageStatus.textContent = "Loading times for the selected calculation method…";
    pageStatus.classList.remove("error");
    renderPrayerTimes();
    updatePrayerPage();
    await loadPrayerTimes(true);
}

document.getElementById("saveMuslimPrayerSettings")?.addEventListener("click", saveMuslimPrayerSettings);
document.getElementById("christianPrayerReminderForm")?.addEventListener("submit", saveChristianPrayerReminder);
document.getElementById("cancelChristianPrayerEdit")?.addEventListener("click", resetChristianReminderForm);
document.getElementById("prayerCalculationMethod")?.addEventListener("change", selectPrayerCalculationMethod);

/* EXTERNAL PROFILE PHOTO URL: no Firebase Storage required */

async function reauthenticateCurrentUser(password) {
    const user = auth.currentUser;
    if (!user || !user.email) throw new Error("Please sign in again.");
    const credential = EmailAuthProvider.credential(user.email, password);
    await reauthenticateWithCredential(user, credential);
    return user;
}

/* CHANGE EMAIL */
const changeEmailBtn = document.getElementById("changeEmailBtn");
if (changeEmailBtn) changeEmailBtn.addEventListener("click", async () => {
    const user = auth.currentUser;
    const newEmail = document.getElementById("newEmail").value.trim().toLowerCase();
    const password = document.getElementById("emailCurrentPassword").value;

    if (!user) return;
    if (!newEmail || !password) {
        setInlineStatus("emailStatus", "Enter the new email and your current password.", true);
        return;
    }
    if (newEmail === user.email) {
        setInlineStatus("emailStatus", "This is already your current email.", true);
        return;
    }

    changeEmailBtn.disabled = true;
    changeEmailBtn.textContent = "UPDATING...";

    try {
        await reauthenticateCurrentUser(password);
        await updateEmail(user, newEmail);
        await getIdToken(user, true);
        await updateDoc(doc(db, "users", user.uid), { email: newEmail });
        currentProfile = { ...currentProfile, email: newEmail };
        document.getElementById("profileEmail").textContent = newEmail;
        document.getElementById("emailCurrentPassword").value = "";
        setInlineStatus("emailStatus", "Email updated successfully. Check your new inbox if Firebase requests verification.");
    } catch (error) {
        console.error("Email update error:", error);
        const message = error.code === "auth/requires-recent-login"
            ? "Please log in again, then retry changing your email."
            : error.code === "auth/email-already-in-use"
                ? "This email is already used by another account."
                : error.code === "auth/invalid-credential"
                    ? "Your current password is incorrect."
                    : (error.message || "Could not update email.");
        setInlineStatus("emailStatus", message, true);
    } finally {
        changeEmailBtn.disabled = false;
        changeEmailBtn.textContent = "UPDATE EMAIL";
    }
});

/* CHANGE PASSWORD */
const changePasswordBtn = document.getElementById("changePasswordBtn");
if (changePasswordBtn) changePasswordBtn.addEventListener("click", async () => {
    const currentPassword = document.getElementById("currentPassword").value;
    const newPassword = document.getElementById("newPassword").value;
    const confirmPassword = document.getElementById("confirmNewPassword").value;

    if (!currentPassword || !newPassword || !confirmPassword) {
        setInlineStatus("passwordStatus", "Complete all password fields.", true);
        return;
    }
    if (newPassword.length < 8 || newPassword.length > 128 || !/[A-Za-z\u0600-\u06FF]/.test(newPassword) || !/[0-9]/.test(newPassword)) {
        setInlineStatus("passwordStatus", "New password must be 8-128 characters with at least one letter and one number.", true);
        return;
    }
    if (newPassword !== confirmPassword) {
        setInlineStatus("passwordStatus", "New passwords do not match.", true);
        return;
    }
    if (currentPassword === newPassword) {
        setInlineStatus("passwordStatus", "Choose a password different from your current one.", true);
        return;
    }

    changePasswordBtn.disabled = true;
    changePasswordBtn.textContent = "UPDATING...";

    try {
        const user = await reauthenticateCurrentUser(currentPassword);
        await updatePassword(user, newPassword);
        document.getElementById("currentPassword").value = "";
        document.getElementById("newPassword").value = "";
        document.getElementById("confirmNewPassword").value = "";
        setInlineStatus("passwordStatus", "Password changed successfully.");
    } catch (error) {
        console.error("Password update error:", error);
        const message = error.code === "auth/requires-recent-login"
            ? "Please log in again, then retry changing your password."
            : error.code === "auth/weak-password"
                ? "Choose a stronger password with at least 6 characters."
                : error.code === "auth/invalid-credential"
                    ? "Your current password is incorrect."
                    : (error.message || "Could not change password.");
        setInlineStatus("passwordStatus", message, true);
    } finally {
        changePasswordBtn.disabled = false;
        changePasswordBtn.textContent = "CHANGE PASSWORD";
    }
});

const findFriendBtn = document.getElementById("findFriendBtn");
if (findFriendBtn) findFriendBtn.addEventListener("click", searchFriend);
document.getElementById("friendUsernameInput")?.addEventListener("keydown", event => {
    if (event.key === "Enter") searchFriend();
});

async function searchFriend() {
    const user = auth.currentUser;
    const username = normalizeUsername(document.getElementById("friendUsernameInput").value);
    const result = document.getElementById("friendSearchResult");
    result.replaceChildren();
    if (!username) { result.textContent = "Enter a username first."; return; }
    if (username.toLowerCase() === (currentProfile?.username || "").toLowerCase()) { result.textContent = "That's your own username."; return; }
    findFriendBtn.disabled = true;
    findFriendBtn.textContent = "SEARCHING...";
    try {
        const matches = await getDocs(query(collection(db, "publicProfiles"), where("usernameLower", "==", username.toLowerCase())));
        const found = matches.docs.find(item => item.id !== user.uid);
        if (!found) { result.textContent = "No member found with that username."; return; }
        const person = { ...found.data(), uid: found.id };
        if (await isBlockedBetween(user.uid, person.uid)) {
            result.textContent = "This member is unavailable because one of you blocked the other.";
            return;
        }
        const card = document.createElement("div"); card.className = "friend-person-row";
        const avatar = document.createElement("div"); avatar.className = "friend-avatar";
        avatar.textContent = (person.username || "U").charAt(0).toUpperCase();
        setProfileImage(avatar, person.avatarUrl, { alt: "", loading: "lazy", priority: "low" });
        const name = document.createElement("strong"); name.textContent = person.username;
        if (person.isOwner === true) appendOwnerTag(name, "👑 OWNER");
        else if (person.isOwnerWife === true) appendOwnerTag(name, "💗 OWNER'S WIFE", "owner-wife-tag");
        else if (person.isAdmin === true && person.adminRoleName) appendCustomAdminTag(name, person);
        else if (person.isAdmin === true) appendOwnerTag(name, "🛡️ ADMIN", "admin-tag");
        const add = document.createElement("button"); add.type = "button"; add.className = "community-action-btn"; add.textContent = "ADD FRIEND";
        add.addEventListener("click", () => sendFriendRequest(person, add));
        card.append(avatar, name, add); result.append(card);
        syncFriendButtonsWithPending(person, [add]);
    } catch (error) {
        console.error("Friend search error:", error);
        result.textContent = error.code === "permission-denied" ? "Firestore denied the search. Publish the updated Rules." : error.message;
    } finally {
        findFriendBtn.disabled = false; findFriendBtn.textContent = "SEARCH";
    }
}

/* Turns an "ADD FRIEND" button into a "CANCEL REQUEST" button for a pending request the current user sent. */
function setFriendButtonCancelState(button, requestId) {
    if (!button?.dataset) return;
    if (!button.dataset.originalLabel) button.dataset.originalLabel = button.textContent;
    button.dataset.pendingRequestId = requestId;
    button.textContent = "CANCEL REQUEST";
    button.disabled = false;
}

/* Puts a friend action button back to its normal "add" state (used when the shared profile modal is reused for another person). */
function resetFriendActionButton(button, fallbackLabel) {
    if (!button) return;
    if (button.dataset) {
        delete button.dataset.pendingRequestId;
        delete button.dataset.originalLabel;
    }
    button.textContent = fallbackLabel;
    button.disabled = false;
}

async function cancelFriendRequest(requestId, button) {
    if (button) button.disabled = true;
    try {
        await runFirestoreOperation("cancel friendRequests/{requestId}", () =>
            updateDoc(doc(db, "friendRequests", requestId), { status: "cancelled", respondedAt: serverTimestamp() }));
        // Only the "add friend" buttons switch back; list buttons disappear when the list reloads.
        if (button?.dataset?.pendingRequestId) {
            resetFriendActionButton(button, button.dataset.originalLabel || "ADD FRIEND");
        }
        if (auth.currentUser) await loadFriends(auth.currentUser.uid);
        return true;
    } catch (error) {
        console.error("Cancel friend request failed:", { code: error.code || "unknown", message: error.message || String(error), error });
        if (button) button.disabled = false;
        appAlert(error.code === "permission-denied" ? "Firestore denied cancelling this request. Publish the updated Rules." : error.message);
        return false;
    }
}

let friendButtonSyncToken = 0;

/* If the current user already has a pending request to this person, show "CANCEL REQUEST" right away. */
async function syncFriendButtonsWithPending(person, buttons) {
    const user = auth.currentUser;
    if (!user || !person?.uid) return;
    const token = ++friendButtonSyncToken;
    try {
        const snapshot = await getDocs(query(collection(db, "friendRequests"),
            where("senderUid", "==", user.uid),
            where("recipientUid", "==", person.uid),
            where("status", "==", "pending")));
        const pending = snapshot.docs[0];
        // Ignore the answer if another profile was opened (or the user signed out) while this was loading.
        if (!pending || token !== friendButtonSyncToken || auth.currentUser?.uid !== user.uid) return;
        buttons.forEach(button => { if (button && !button.hidden) setFriendButtonCancelState(button, pending.id); });
    } catch (error) {
        console.warn("Could not check for a pending friend request:", error);
    }
}

async function sendFriendRequest(person, button) {
    const user = auth.currentUser;
    // The same button turns into "CANCEL REQUEST" after a request is sent; clicking it again cancels the pending request.
    if (button?.dataset?.pendingRequestId) {
        return cancelFriendRequest(button.dataset.pendingRequestId, button);
    }
    button.disabled = true;
    try {
        const existingA = await runFirestoreOperation("query friendRequests sent by the current user", () =>
            getDocs(query(collection(db, "friendRequests"), where("senderUid", "==", user.uid), where("recipientUid", "==", person.uid))));
        const existingB = await runFirestoreOperation("query friendRequests received from this user", () =>
            getDocs(query(collection(db, "friendRequests"), where("senderUid", "==", person.uid), where("recipientUid", "==", user.uid))));
        const existingStatuses = [...existingA.docs, ...existingB.docs].map(item => item.data().status);
        if (existingStatuses.includes("accepted")) {
            button.textContent = "ALREADY FRIENDS";
            return false;
        }
        const mySentPending = existingA.docs.find(item => item.data().status === "pending");
        if (mySentPending) {
            if (button.dataset) {
                setFriendButtonCancelState(button, mySentPending.id);
            } else {
                button.textContent = "REQUEST EXISTS";
            }
            return false;
        }
        if (existingStatuses.includes("pending")) {
            button.textContent = "REQUEST EXISTS";
            return false;
        }
        const createdRequest = await runFirestoreOperation("create friendRequests/{requestId}", () => addDoc(collection(db, "friendRequests"), {
            senderUid: user.uid,
            senderUsername: currentProfile.username,
            senderAvatarUrl: currentProfile.avatarUrl || "",
            recipientUid: person.uid,
            recipientUsername: person.username,
            recipientAvatarUrl: person.avatarUrl || "",
            status: "pending",
            createdAt: serverTimestamp()
        }));
        button.textContent = "REQUEST SENT";
        // Real buttons become "CANCEL REQUEST" so the sender can take the pending request back.
        if (button.dataset) setFriendButtonCancelState(button, createdRequest.id);
        await loadFriends(user.uid);
        return true;
    } catch (error) {
        console.error("Friend request operation failed:", { code: error.code || "unknown", message: error.message || String(error), error });
        button.disabled = false;
        appAlert(error.code === "permission-denied" ? "Firestore denied this request. Publish the updated Rules." : error.message);
    }
}

let friendNavNotificationUnsubscribe = null;
let friendNavNotificationUid = null;

function updateNavNotificationBadge(kind, count) {
    const safeCount = Math.max(0, Number(count) || 0);
    const ids = kind === "friends"
        ? ["friendsNavBadge", "mobileFriendsNavBadge"]
        : ["leagueNavBadge", "mobileLeagueNavBadge"];
    ids.forEach(id => {
        const badge = document.getElementById(id);
        if (!badge) return;
        badge.textContent = safeCount > 99 ? "99+" : String(safeCount);
        badge.hidden = safeCount === 0;
        badge.setAttribute("aria-label", safeCount === 1 ? "1 new notification" : `${safeCount} new notifications`);
    });
}

function initFriendNavNotifications(uid) {
    if (friendNavNotificationUid === uid && friendNavNotificationUnsubscribe) return;
    friendNavNotificationUnsubscribe?.();
    friendNavNotificationUid = uid;
    updateNavNotificationBadge("friends", 0);
    if (!uid) {
        friendNavNotificationUnsubscribe = null;
        return;
    }
    const incomingRequests = query(
        collection(db, "friendRequests"),
        where("recipientUid", "==", uid),
        where("status", "==", "pending")
    );
    friendNavNotificationUnsubscribe = onSnapshot(incomingRequests, snapshot => {
        if (auth.currentUser?.uid !== uid) return;
        updateNavNotificationBadge("friends", snapshot.size);
    }, error => {
        console.error("Friends navigation notification listener failed:", error);
    });
}

async function loadFriends(uid) {
    initFriendNavNotifications(uid);
    const requestsList = document.getElementById("friendRequestsList");
    const friendsList = document.getElementById("friendsList");
    if (!requestsList || !friendsList || auth.currentUser?.uid !== uid) return;
    requestsList.textContent = "Loading requests...";
    friendsList.textContent = "Loading friends...";
    try {
        const requestQueries = [
            ["incoming pending", query(collection(db, "friendRequests"), where("recipientUid", "==", uid), where("status", "==", "pending"))],
            ["outgoing pending", query(collection(db, "friendRequests"), where("senderUid", "==", uid), where("status", "==", "pending"))]
        ];
        const [incoming, outgoing, acceptedA, acceptedB] = await Promise.all([
            ...requestQueries.map(([name, requestQuery]) =>
                runFirestoreOperation(`query friendRequests (${name}, current user is filtered as recipientUid or senderUid)`,
                    () => getDocs(requestQuery))),
            getAcceptedFriendRequests("recipientUid", uid),
            getAcceptedFriendRequests("senderUid", uid)
        ]);
        if (auth.currentUser?.uid !== uid) return;
        requestsList.replaceChildren();
        const requestDocs = [...incoming.docs.map(d => ({ doc: d, incoming: true })), ...outgoing.docs.map(d => ({ doc: d, incoming: false }))];
        if (!requestDocs.length) requestsList.textContent = "No pending friend requests.";
        requestDocs.forEach(({ doc: requestDoc, incoming: isIncoming }) => {
            const data = requestDoc.data();
            const row = document.createElement("div"); row.className = "friend-list-row";
            const title = document.createElement("strong"); title.textContent = isIncoming ? data.senderUsername : data.recipientUsername;
            const actions = document.createElement("div"); actions.className = "friend-row-actions";
            if (isIncoming) {
                const accept = document.createElement("button"); accept.className = "mini-action accept"; accept.textContent = "ACCEPT";
                accept.addEventListener("click", () => respondToFriendRequest(requestDoc.id, "accepted"));
                const reject = document.createElement("button"); reject.className = "mini-action"; reject.textContent = "DECLINE";
                reject.addEventListener("click", () => respondToFriendRequest(requestDoc.id, "rejected"));
                actions.append(accept, reject);
            } else {
                const pending = document.createElement("small"); pending.textContent = "PENDING";
                const cancel = document.createElement("button"); cancel.type = "button"; cancel.className = "mini-action"; cancel.textContent = "CANCEL";
                cancel.title = "Cancel this friend request";
                cancel.addEventListener("click", () => cancelFriendRequest(requestDoc.id, cancel));
                actions.append(pending, cancel);
            }
            row.append(title, actions); requestsList.append(row);
        });
        friendsList.replaceChildren();
        const allFriendUids = [...new Set([
            ...acceptedA.docs.map(d => d.data().senderUid === uid ? d.data().recipientUid : d.data().senderUid),
            ...acceptedB.docs.map(d => d.data().senderUid === uid ? d.data().recipientUid : d.data().senderUid)
        ])];
        const blockedUids = await getBlockedMemberUids(uid);
        const friendUids = allFriendUids.filter(friendUid => !blockedUids.has(friendUid));
        if (!friendUids.length) friendsList.textContent = "No friends yet. Search for a username to add someone!";
        const publicProfiles = await Promise.all(friendUids.map(friendUid =>
            runFirestoreOperation("read publicProfiles/{friendUid} for Friends",
                () => getFriendProfile(friendUid))));
        const favoriteSnapshots = await Promise.all(friendUids.map(friendUid =>
            runFirestoreOperation("read users/{uid}/friendSettings/{friendUid}",
                () => getDoc(doc(db, "users", uid, "friendSettings", friendUid)))));
        publicProfiles.forEach((profileSnap, index) => {
            if (!profileSnap.exists()) return;
            const person = { ...profileSnap.data(), uid: friendUids[index] };
            const isFavorite = favoriteSnapshots[index].exists() && favoriteSnapshots[index].data().favorite === true;
            const row = document.createElement("div"); row.className = "friend-list-row friend-profile-row";
            const identity = document.createElement("button"); identity.type = "button"; identity.className = "friend-profile-open";
            const avatar = document.createElement("div"); avatar.className = "friend-avatar";
            avatar.textContent = (person.username || "U").charAt(0).toUpperCase();
            setProfileImage(avatar, person.avatarUrl, { alt: "", loading: "lazy", priority: "low" });
            const details = document.createElement("span"); details.className = "friend-identity-text";
            const label = document.createElement("strong"); label.textContent = person.username || "Friend";
            if (person.isOwner === true) appendOwnerTag(label, "👑 OWNER");
            else if (person.isOwnerWife === true) appendOwnerTag(label, "💗 OWNER'S WIFE", "owner-wife-tag");
            else if (person.isAdmin === true && person.adminRoleName) appendCustomAdminTag(label, person);
            else if (person.isAdmin === true) appendOwnerTag(label, "🛡️ ADMIN", "admin-tag");
            if (person.isOwner === true) avatar.classList.add("owner-avatar");
            if (person.isOwnerWife === true) avatar.classList.add("owner-wife-avatar");
            if (person.isAdmin === true && person.adminRoleName) {
                avatar.classList.add("custom-admin-avatar");
                avatar.style.setProperty("--custom-role-color", person.adminRoleColor || "#8b5cf6");
            }
            const handle = document.createElement("small"); handle.textContent = `@${person.username || "member"}`;
            details.append(label, handle); identity.append(avatar, details);
            identity.addEventListener("click", () => openFriendProfile(person, isFavorite));
            const star = document.createElement("button"); star.type = "button"; star.className = `mini-action favorite-toggle${isFavorite ? " is-favorite" : ""}`; star.textContent = isFavorite ? "★" : "☆"; star.title = isFavorite ? "Remove from favorites" : "Add to favorites";
            star.addEventListener("click", () => toggleFriendFavorite(person.uid, !isFavorite));
            row.append(identity, star); friendsList.append(row);
        });
    } catch (error) {
        console.error("Could not load Friends:", { code: error.code || "unknown", message: error.message || String(error), error });
        if (auth.currentUser?.uid !== uid) return;
        requestsList.textContent = `Could not load requests (${error.code || "error"}).`;
        friendsList.textContent = `Could not load friends (${error.code || "error"}).`;
    }
}

async function respondToFriendRequest(requestId, status) {
    try {
        await updateDoc(doc(db, "friendRequests", requestId), { status, respondedAt: serverTimestamp() });
        await loadFriends(auth.currentUser.uid);
    } catch (error) {
        console.error("Friend response error:", error);
        appAlert(error.code === "permission-denied" ? "Firestore denied this action. Publish the updated Rules." : error.message);
    }
}


/* FRIEND PROFILE POPUP + FAVORITES + REMOVE + LEAGUE INVITE */
let friendStudyStatsUnsubscribers = [];
let friendStudyStatsRefreshTimer = null;
let friendStudyStatsToken = 0;

function stopFriendStudyStats() {
    friendStudyStatsUnsubscribers.forEach(unsubscribe => unsubscribe());
    friendStudyStatsUnsubscribers = [];
    if (friendStudyStatsRefreshTimer) clearTimeout(friendStudyStatsRefreshTimer);
    friendStudyStatsRefreshTimer = null;
    friendStudyStatsToken += 1;
}

function closeFriendProfileModal() {
    const modal = document.getElementById("friendProfileModal");
    if (modal) modal.hidden = true;
    stopFriendStudyStats();
}

let personProfileHistoryVisible = true;

function renderFriendStudyStats(stats, timeZone) {
    const statsBox = document.getElementById("friendProfileStats");
    const todayElement = document.getElementById("friendProfileToday");
    const weekElement = document.getElementById("friendProfileWeek");
    const history = document.getElementById("friendProfileStudyHistory");
    if (!statsBox || !history) return;

    statsBox.replaceChildren();
    const cards = [
        [formatStudyDuration(stats.totalSeconds), "TOTAL STUDY TIME"],
        [String(stats.completedSessions), "COMPLETED SESSIONS"],
        [String(stats.currentStreak), "CURRENT STREAK"],
        [`${stats.longestStreak} days`, "LONGEST STREAK"],
        [String(stats.studyDays), "STUDY DAYS"]
    ];
    cards.forEach(([value, label]) => {
        const card = document.createElement("div");
        card.className = "friend-stat-card";
        const amount = document.createElement("strong");
        amount.textContent = value;
        const caption = document.createElement("span");
        caption.textContent = label;
        card.append(amount, caption);
        statsBox.append(card);
    });

    if (todayElement) todayElement.textContent = formatStudyDuration(stats.todaySeconds);
    if (weekElement) weekElement.textContent = formatStudyDuration(stats.weeklySeconds);
    const historyPanel = document.getElementById("friendProfileHistoryPanel");
    if (historyPanel) historyPanel.hidden = personProfileHistoryVisible === false;
    if (personProfileHistoryVisible !== false) renderStudySessionHistory(history, stats.records, timeZone);
}

function refreshFriendStudyStats(person, token, sessionsSnapshot, roomSessionsSnapshot) {
    if (token !== friendStudyStatsToken) return;
    const records = normalizeStudyRecords(sessionsSnapshot.docs, roomSessionsSnapshot.docs, person.uid);
    const stats = calculateStudyStatistics(records, person.studyTimeZone || "UTC");
    const penaltySeconds = Math.max(0, Math.floor(Number(person.studyTimePenaltySeconds) || 0));
    const creditSeconds = Math.max(0, Math.floor(Number(person.studyTimeCreditSeconds) || 0));
    stats.totalSeconds = Math.max(0, stats.totalSeconds - penaltySeconds + creditSeconds);
    renderFriendStudyStats(stats, person.studyTimeZone || "UTC");
}

function watchFriendStudyStats(person) {
    stopFriendStudyStats();
    const token = friendStudyStatsToken;
    let sessionsSnapshot = null;
    let roomSessionsSnapshot = null;
    const showError = error => {
        if (token !== friendStudyStatsToken) return;
        console.error("Could not load friend study stats:", error);
        const history = document.getElementById("friendProfileStudyHistory");
        if (history) history.textContent = "Study statistics are unavailable right now.";
    };
    const refresh = () => {
        if (!sessionsSnapshot || !roomSessionsSnapshot) return;
        if (friendStudyStatsRefreshTimer) clearTimeout(friendStudyStatsRefreshTimer);
        friendStudyStatsRefreshTimer = setTimeout(() => {
            try {
                refreshFriendStudyStats(person, token, sessionsSnapshot, roomSessionsSnapshot);
            } catch (error) {
                showError(error);
            }
        }, 100);
    };
    friendStudyStatsUnsubscribers = [
        onSnapshot(query(collection(db, "studySessions"), where("uid", "==", person.uid)),
            snapshot => { sessionsSnapshot = snapshot; refresh(); }, showError),
        onSnapshot(query(collection(db, "studyRoomCompletions"), where("uid", "==", person.uid)),
            snapshot => { roomSessionsSnapshot = snapshot; refresh(); }, showError)
    ];
}

function ensureFriendProfileModal() {
    let modal = document.getElementById("friendProfileModal");
    if (modal) return modal;
    modal = document.createElement("div"); modal.id = "friendProfileModal"; modal.className = "friend-profile-modal"; modal.hidden = true;
    modal.innerHTML = `<div class="friend-profile-backdrop" data-close-friend-profile></div><section class="friend-profile-card" role="dialog" aria-modal="true" aria-labelledby="friendProfileName"><button class="friend-profile-close" type="button" data-close-friend-profile aria-label="Close">×</button><div id="friendProfileCover" class="friend-profile-cover"></div><div id="friendProfileAvatar" class="friend-profile-avatar"></div><h3 id="friendProfileName">Friend</h3><p id="friendProfileUsername"></p><div id="friendProfileIntegrity" class="account-integrity-mount"></div><details class="friend-profile-more"><summary aria-label="Profile actions">⋯</summary><div class="friend-profile-more-menu"><button id="friendProfileMenuAdd" type="button">Add friend</button><button id="friendProfileMenuFavorite" type="button">☆ Star friend</button><button id="friendProfileMenuBlock" type="button">Block</button></div></details><p id="friendProfileBanStatus" class="friend-profile-ban-status" hidden></p><div id="friendProfileStats" class="friend-profile-stats"></div><p class="friend-profile-daily">Today: <strong id="friendProfileToday">0s</strong> · Last 7 days: <strong id="friendProfileWeek">0s</strong></p><section class="friend-profile-history" id="friendProfileHistoryPanel"><h4>Study Sessions</h4><div id="friendProfileStudyHistory" class="study-session-history">Loading study history...</div></section><div class="friend-profile-actions"><button id="friendProfileAdd" class="community-action-btn" type="button" hidden>ADD FRIEND</button><button id="friendProfileFavorite" class="community-action-btn" type="button">☆ FAVORITE</button><button id="friendProfileRemove" class="mini-action danger-action" type="button">REMOVE FRIEND</button></div><div class="friend-profile-invite"><label for="friendInviteLeague">Invite to a league</label><select id="friendInviteLeague"><option value="">Loading your leagues...</option></select><button id="friendInviteCopy" class="community-action-btn" type="button">SEND LEAGUE INVITE</button><p id="friendInviteStatus" class="community-note"></p></div></section>`;
    document.body.append(modal);
    modal.addEventListener("click", event => { if (event.target.closest("[data-close-friend-profile]")) closeFriendProfileModal(); });
    return modal;
}

async function openFriendProfile(person, favorite) {
    const currentUid = auth.currentUser?.uid;
    if (person?.uid && currentUid && await isBlockedBetween(currentUid, person.uid)) {
        appAlert("This profile is unavailable because one of you blocked the other.");
        return;
    }
    stopFriendStudyStats();
    const modal = ensureFriendProfileModal();
    modal.hidden = false;
    const cover = document.getElementById("friendProfileCover");
    cover.style.backgroundImage = "";
    cover.classList.toggle("has-cover", !!person.coverUrl);
    setProfileImage(cover, person.coverUrl, { alt: "Member cover photo", loading: "eager", priority: "high" });
    const avatar = document.getElementById("friendProfileAvatar");
    avatar.textContent = (person.username || "U").charAt(0).toUpperCase();
    avatar.style.backgroundImage = "none";
    setProfileImage(avatar, person.avatarUrl, { alt: "Member profile photo", loading: "eager", priority: "high" });
    const friendName = document.getElementById("friendProfileName");
    friendName.textContent = person.username || "Friend";
    friendName.querySelectorAll(".owner-tag").forEach(tag => tag.remove());
    if (person.isOwner === true) appendOwnerTag(friendName, "👑 WEBSITE OWNER & MAKER", "owner-tag-large");
    else if (person.isOwnerWife === true) appendOwnerTag(friendName, "💗 OWNER'S WIFE", "owner-wife-tag owner-tag-large");
    else if (person.isAdmin === true && person.adminRoleName) appendCustomAdminTag(friendName, person);
    else if (person.isAdmin === true) appendOwnerTag(friendName, "🛡️ ADMIN", "owner-tag-large admin-tag");
    avatar.classList.toggle("owner-avatar", person.isOwner === true);
    avatar.classList.toggle("owner-wife-avatar", person.isOwnerWife === true);
    avatar.classList.toggle("custom-admin-avatar", person.isAdmin === true && !!person.adminRoleName);
    if (person.adminRoleName) avatar.style.setProperty("--custom-role-color", person.adminRoleColor || "#8b5cf6");
    else avatar.style.removeProperty("--custom-role-color");
    document.getElementById("friendProfileUsername").textContent = `@${person.username || "member"}`;
    const isPrivateProfile = person.isPrivate === true && person.uid !== auth.currentUser?.uid;
    friendName.hidden = isPrivateProfile;
    document.getElementById("friendProfileUsername").hidden = isPrivateProfile;
    const friendIntegrityCard = document.getElementById("friendProfileIntegrity");
    if (friendIntegrityCard) {
        friendIntegrityCard.hidden = isPrivateProfile;
        renderAccountIntegrity(friendIntegrityCard, person);
    }
    personProfileHistoryVisible = !isPrivateProfile && person.showCompletedHistory !== false;
    const friendHistoryPanel = document.getElementById("friendProfileHistoryPanel");
    if (friendHistoryPanel) friendHistoryPanel.hidden = isPrivateProfile || !personProfileHistoryVisible;
    const statsBox = document.getElementById("friendProfileStats");
    const dailyStats = document.querySelector(".friend-profile-daily");
    const invitePanel = document.querySelector(".friend-profile-invite");
    if (statsBox) statsBox.hidden = isPrivateProfile;
    if (dailyStats) dailyStats.hidden = isPrivateProfile;
    if (invitePanel) invitePanel.hidden = isPrivateProfile;
    const banStatus = document.getElementById("friendProfileBanStatus");
    const banExpiry = person.banExpiresAt?.toMillis?.() || 0;
    const currentlyBanned = person.isBanned === true && (!banExpiry || banExpiry > Date.now());
    banStatus.hidden = isPrivateProfile || !currentlyBanned;
    if (currentlyBanned) {
        const isPermanentBan = person.banPermanent === true || !banExpiry;
        const banLines = [
            "⛔ ACCOUNT BANNED",
            "Duration: " + (isPermanentBan ? "PERMANENT" : "TEMPORARY"),
            ...(isPermanentBan ? [] : ["Ban ends: " + new Date(banExpiry).toLocaleString()]),
            ...(person.banReason ? ["Reason: " + String(person.banReason)] : [])
        ];
        banStatus.textContent = banLines.join("\\n");
    } else {
        banStatus.textContent = "";
    }
    const addFriendButton = document.getElementById("friendProfileAdd");
    const favoriteButton = document.getElementById("friendProfileFavorite");
    const removeFriendButton = document.getElementById("friendProfileRemove");
    const isLeaderboardVisitor = favorite === null && person.uid !== auth.currentUser?.uid;
    addFriendButton.hidden = !isLeaderboardVisitor;
    favoriteButton.hidden = favorite === null || person.uid === auth.currentUser?.uid;
    removeFriendButton.hidden = favorite === null || person.uid === auth.currentUser?.uid;
    // The profile modal is reused for every person, so clear any "CANCEL REQUEST" state left from the previous one.
    resetFriendActionButton(addFriendButton, "ADD FRIEND");
    addFriendButton.onclick = () => sendFriendRequest(person, addFriendButton);
    const menuAdd = document.getElementById("friendProfileMenuAdd");
    const menuFavorite = document.getElementById("friendProfileMenuFavorite");
    const menuBlock = document.getElementById("friendProfileMenuBlock");
    const menu = document.querySelector(".friend-profile-more");
    if (menu) menu.hidden = person.uid === auth.currentUser?.uid;
    if (menuAdd) {
        menuAdd.hidden = !isLeaderboardVisitor;
        resetFriendActionButton(menuAdd, "Add friend");
        menuAdd.onclick = () => sendFriendRequest(person, menuAdd);
    }
    if (isLeaderboardVisitor) syncFriendButtonsWithPending(person, [addFriendButton, menuAdd]);
    if (menuFavorite) {
        menuFavorite.hidden = person.uid === auth.currentUser?.uid;
        menuFavorite.textContent = favorite ? "★ Unstar friend" : "☆ Star friend";
        menuFavorite.onclick = async () => { await toggleFriendFavorite(person.uid, !favorite); closeFriendProfileModal(); };
    }
    if (menuBlock) {
        menuBlock.hidden = person.uid === auth.currentUser?.uid;
        menuBlock.onclick = () => blockMember(person);
    }
    statsBox.textContent = "Loading study statistics...";
    document.getElementById("friendProfileToday").textContent = "—";
    document.getElementById("friendProfileWeek").textContent = "—";
    document.getElementById("friendProfileStudyHistory").textContent = "Loading study history...";
    if (isPrivateProfile) {
        statsBox.textContent = "";
        document.getElementById("friendProfileStudyHistory").textContent = "";
    } else {
        watchFriendStudyStats(person);
    }
    const fav = document.getElementById("friendProfileFavorite"); fav.textContent = favorite ? "★ FAVORITED" : "☆ ADD TO FAVORITES";
    fav.onclick = async () => { await toggleFriendFavorite(person.uid, !favorite); closeFriendProfileModal(); };
    document.getElementById("friendProfileRemove").onclick = async () => { if (await appConfirm(`Remove ${person.username || "this friend"} from your friends?`)) { await removeFriend(person.uid); closeFriendProfileModal(); } };
    const select = document.getElementById("friendInviteLeague"); select.replaceChildren();
    const placeholder = document.createElement("option"); placeholder.value = ""; placeholder.textContent = "Choose a league"; select.append(placeholder);
    try {
        const snap = await getDocs(query(collection(db, "leagues"), where("memberUids", "array-contains", auth.currentUser.uid)));
        snap.forEach(item => { const option = document.createElement("option"); option.value = item.id; option.textContent = item.data().name || "Study League"; select.append(option); });
        if (snap.empty) placeholder.textContent = "Create a league first";
    } catch (error) { placeholder.textContent = "Could not load leagues"; }
    document.getElementById("friendInviteStatus").textContent = "Choose a league and send a direct invitation.";
    document.getElementById("friendInviteCopy").onclick = async () => {
        const option = select.selectedOptions[0];
        const status = document.getElementById("friendInviteStatus");
        if (!option || !option.value) { status.textContent = "Choose a league first."; return; }
        try {
            await sendLeagueInvite(option.value, person.uid);
            status.textContent = `Invitation sent to ${person.username || "your friend"}.`;
        } catch (error) {
            console.error("Could not send league invitation:", error);
            status.textContent = `Could not send invitation (${error.code || error.message}).`;
        }
    };
}

async function getBlockedMemberUids(uid = auth.currentUser?.uid) {
    if (!uid) return new Set();
    const blocked = new Set();
    // Each query is isolated: a rules/index issue in one direction must not
    // prevent the public leaderboard from rendering for the signed-in member.
    const results = await Promise.allSettled([
        getDocs(query(collection(db, "blocks"), where("blockerUid", "==", uid))),
        getDocs(query(collection(db, "blocks"), where("blockedUid", "==", uid)))
    ]);
    results.forEach((result, index) => {
        if (result.status !== "fulfilled") {
            console.warn("Could not load " + (index === 0 ? "outgoing" : "incoming") + " leaderboard block list:", result.reason);
            return;
        }
        result.value.forEach(item => {
            const data = item.data() || {};
            const otherUid = index === 0 ? data.blockedUid : data.blockerUid;
            if (typeof otherUid === "string" && otherUid && otherUid !== uid) blocked.add(otherUid);
        });
    });
    return blocked;
}

async function isBlockedBetween(uid, otherUid) {
    if (!uid || !otherUid || uid === otherUid) return false;
    const [outgoing, incoming] = await Promise.all([
        getDocs(query(collection(db, "blocks"), where("blockerUid", "==", uid), where("blockedUid", "==", otherUid))),
        getDocs(query(collection(db, "blocks"), where("blockerUid", "==", otherUid), where("blockedUid", "==", uid)))
    ]);
    return !outgoing.empty || !incoming.empty;
}

async function blockMember(person) {
    const uid = auth.currentUser?.uid;
    if (!uid || !person?.uid || uid === person.uid) return;
    if (!await appConfirm("Block " + (person.username || "this member") + "? They will disappear from your community views.")) return;
    try {
        await setDoc(doc(db, "blocks", uid + "_" + person.uid), {
            blockerUid: uid,
            blockedUid: person.uid,
            createdAt: serverTimestamp()
        });
        closeFriendProfileModal();
        await Promise.all([loadFriends(uid), loadBlockedMembers(uid), loadWeeklyLeaderboard(uid, { cachedOnly: true })]);
        appAlert("Member blocked.");
    } catch (error) {
        console.error("Could not block member:", error);
        appAlert("Could not block member (" + (error.code || error.message) + "). Publish the latest Firestore Rules.");
    }
}

async function unblockMember(blockedUid) {
    const uid = auth.currentUser?.uid;
    if (!uid || !blockedUid) return;
    try {
        await deleteDoc(doc(db, "blocks", uid + "_" + blockedUid));
        await Promise.all([loadBlockedMembers(uid), loadFriends(uid), loadWeeklyLeaderboard(uid, { cachedOnly: true })]);
    } catch (error) {
        console.error("Could not unblock member:", error);
        appAlert("Could not unblock member (" + (error.code || error.message) + ").");
    }
}

async function loadBlockedMembers(uid = auth.currentUser?.uid) {
    const list = document.getElementById("blockedUsersList");
    if (!list || !uid) return;
    list.textContent = "Loading blocked members...";
    try {
        const snapshot = await getDocs(query(collection(db, "blocks"), where("blockerUid", "==", uid)));
        list.replaceChildren();
        if (snapshot.empty) {
            list.textContent = "You have not blocked anyone.";
            return;
        }
        for (const item of snapshot.docs) {
            const data = item.data();
            const profile = await getDoc(doc(db, "publicProfiles", data.blockedUid));
            const person = profile.exists() ? profile.data() : {};
            const row = document.createElement("div");
            row.className = "friend-list-row";
            const name = document.createElement("strong");
            name.textContent = person.username || "Fantzawya member";
            const button = document.createElement("button");
            button.type = "button";
            button.className = "mini-action";
            button.textContent = "UNBLOCK";
            button.addEventListener("click", () => unblockMember(data.blockedUid));
            row.append(name, button);
            list.append(row);
        }
    } catch (error) {
        console.error("Could not load blocked members:", error);
        list.textContent = "Could not load blocked members (" + (error.code || "error") + ").";
    }
}

async function toggleFriendFavorite(friendUid, favorite) {
    try {
        await setDoc(doc(db, "users", auth.currentUser.uid, "friendSettings", friendUid), { favorite, updatedAt: serverTimestamp() }, { merge: true });
        await loadFriends(auth.currentUser.uid);
    } catch (error) { console.error("Favorite update failed:", error); appAlert(`Could not update favorite (${error.code || error.message}). Publish the latest Firestore Rules.`); }
}

async function removeFriend(friendUid) {
    try {
        const uid = auth.currentUser.uid;
        const [sent, received] = await Promise.all([
            getDocs(query(collection(db, "friendRequests"), where("senderUid", "==", uid), where("recipientUid", "==", friendUid), where("status", "==", "accepted"))),
            getDocs(query(collection(db, "friendRequests"), where("senderUid", "==", friendUid), where("recipientUid", "==", uid), where("status", "==", "accepted")))
        ]);
        const refs = [...sent.docs, ...received.docs];
        if (!refs.length) throw new Error("Friend connection not found. Refresh the page and try again.");
        await Promise.all(refs.map(item => updateDoc(item.ref, { status: "removed", respondedAt: serverTimestamp() })));
        await deleteDoc(doc(db, "users", uid, "friendSettings", friendUid));
        await loadFriends(uid);
    } catch (error) { console.error("Remove friend failed:", error); appAlert(`Could not remove friend (${error.code || error.message}). Publish the latest Firestore Rules.`); }
}

/* EXAM COUNTDOWN */
function getExamStorageKey(uid) {
    return `fantzawya_exam_${uid}`;
}

function loadExamDate(uid) {
    const savedDate = localStorage.getItem(getExamStorageKey(uid));
    examDateInput.value = savedDate || "";

    if (countdownInterval) clearInterval(countdownInterval);

    if (savedDate) {
        updateCountdown(savedDate);
        countdownInterval = setInterval(() => updateCountdown(savedDate), 1000);
    } else {
        resetCountdown();
    }
}

function updateCountdown(dateValue) {
    const examTime = new Date(dateValue).getTime();
    const difference = examTime - Date.now();

    if (!Number.isFinite(examTime) || difference <= 0) {
        resetCountdown(difference <= 0 ? "Your exam date has arrived!" : "Please select a valid exam date.");
        return;
    }

    const days = Math.floor(difference / 86400000);
    const hours = Math.floor((difference / 3600000) % 24);
    const minutes = Math.floor((difference / 60000) % 60);
    const seconds = Math.floor((difference / 1000) % 60);

    document.getElementById("daysLeft").textContent = String(days).padStart(2, "0");
    document.getElementById("hoursLeft").textContent = String(hours).padStart(2, "0");
    document.getElementById("minutesLeft").textContent = String(minutes).padStart(2, "0");
    document.getElementById("secondsLeft").textContent = String(seconds).padStart(2, "0");
    document.getElementById("examStatus").textContent = "Time remaining until your next exam.";
}

function resetCountdown(status = "No exam date selected yet.") {
    ["daysLeft", "hoursLeft", "minutesLeft", "secondsLeft"].forEach(id => {
        document.getElementById(id).textContent = "00";
    });
    document.getElementById("examStatus").textContent = status;
}

saveExamBtn.addEventListener("click", () => {
    const user = auth.currentUser;
    if (!user) return;

    const selectedDate = examDateInput.value;
    if (!selectedDate) {
        document.getElementById("examStatus").textContent = "Please select an exam date first.";
        return;
    }
    if (new Date(selectedDate).getTime() <= Date.now()) {
        document.getElementById("examStatus").textContent = "Please choose a future date.";
        return;
    }

    localStorage.setItem(getExamStorageKey(user.uid), selectedDate);
    loadExamDate(user.uid);
    document.getElementById("examStatus").textContent = "Exam date saved successfully!";
});


/* STUDY TIMER HELPERS */
function getTimerStorageKey(uid) {
    return `fantzawya_active_study_${uid}`;
}

function formatDuration(totalSeconds) {
    const safeSeconds = Math.max(0, Math.floor(totalSeconds));
    const hours = Math.floor(safeSeconds / 3600);
    const minutes = Math.floor((safeSeconds % 3600) / 60);
    const seconds = safeSeconds % 60;
    return [hours, minutes, seconds].map(value => String(value).padStart(2, "0")).join(":");
}

function formatStudyTotal(totalSeconds) {
    const safeSeconds = Math.max(0, Math.floor(Number(totalSeconds) || 0));
    const hours = Math.floor(safeSeconds / 3600);
    const minutes = Math.floor((safeSeconds % 3600) / 60);
    const seconds = safeSeconds % 60;
    if (hours > 0) return `${hours}h ${minutes}m ${seconds}s`;
    if (minutes > 0) return `${minutes}m ${seconds}s`;
    return `${seconds}s`;
}

function getPhaseElapsedMilliseconds(session, now = Date.now()) {
    const savedElapsed = Math.max(0, Number(session.phaseElapsedBeforePauseMs) || 0);
    if (session.status !== "running" || !session.phaseStartedAtMs) return savedElapsed;
    return savedElapsed + Math.max(0, now - session.phaseStartedAtMs);
}

function getStudyElapsedMilliseconds(session, now = Date.now()) {
    const completedStudyMs = Math.max(0, Number(session.completedStudyMs) || 0);
    return completedStudyMs + (session.phase === "study" ? getPhaseElapsedMilliseconds(session, now) : 0);
}

function getStudySinceBreakMilliseconds(session, now = Date.now()) {
    const savedStudyMs = Math.max(0, Number(session.studySinceBreakMs) || 0);
    return savedStudyMs + (session.phase === "study" ? getPhaseElapsedMilliseconds(session, now) : 0);
}

function getCurrentBreakDurationMilliseconds(session) {
    return Math.max(0, Number(session.breakDurationSeconds) + (Number(session.breakExtraSeconds) || 0)) * 1000;
}

function advanceManualTimer(session, now = Date.now()) {
    if (!session || session.status !== "running") return false;
    if (session.mode === "until" && Number(session.untilEndAtMs) > 0 && now >= Number(session.untilEndAtMs)) {
        session.phase = "study";
        session.completedStudyMs = getStudyElapsedMilliseconds(session, now);
        session.phaseElapsedBeforePauseMs = 0;
        session.phaseStartedAtMs = null;
        session.status = "completed";
        return true;
    }

    const phaseElapsedMs = getPhaseElapsedMilliseconds(session, now);
    if (session.phase === "break") {
        const breakDurationMs = getCurrentBreakDurationMilliseconds(session);
        if (phaseElapsedMs >= breakDurationMs) {
            session.phaseElapsedBeforePauseMs = breakDurationMs;
            session.phaseStartedAtMs = null;
            session.status = "break-finished";
            return true;
        }
        return false;
    }

    const completedStudyMs = Math.max(0, Number(session.completedStudyMs) || 0);
    const studyDurationMs = Math.max(1000, Number(session.studyDurationSeconds) * 1000);
    if (["countdown", "until"].includes(session.mode) && completedStudyMs + phaseElapsedMs >= studyDurationMs) {
        session.completedStudyMs = studyDurationMs;
        session.phaseElapsedBeforePauseMs = 0;
        session.phaseStartedAtMs = null;
        session.status = "completed";
        return true;
    }

    if (!session.breakDue &&
        getStudySinceBreakMilliseconds(session, now) >= Math.max(60000, Number(session.breakIntervalSeconds) * 1000)) {
        session.breakDue = true;
        return true;
    }
    return false;
}

function beginManualBreak(session, now = Date.now()) {
    if (!session || session.phase !== "study" || session.status !== "running") return false;

    advanceManualTimer(session, now);
    if (session.status !== "running" || session.phase !== "study" || !session.breakDue) return false;

    const studyElapsedMs = getPhaseElapsedMilliseconds(session, now);
    session.completedStudyMs = (Number(session.completedStudyMs) || 0) + studyElapsedMs;
    session.studySinceBreakMs = (Number(session.studySinceBreakMs) || 0) + studyElapsedMs;
    session.phase = "break";
    session.phaseElapsedBeforePauseMs = 0;
    session.phaseStartedAtMs = now;
    session.breakDue = false;
    session.breakExtraSeconds = 0;
    return true;
}

function beginManualStudy(session, now = Date.now()) {
    if (!session || session.phase !== "break" || session.status !== "break-finished") return false;

    session.phase = "study";
    session.phaseElapsedBeforePauseMs = 0;
    session.phaseStartedAtMs = now;
    session.studySinceBreakMs = 0;
    session.breakDue = false;
    session.breakExtraSeconds = 0;
    session.status = "running";
    return true;
}

function addMinutesToSession(session, minutes) {
    if (!session || !["running", "paused"].includes(session.status)) {
        throw new Error("Time can only be added to a running or paused session.");
    }
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > 1440) {
        throw new Error("Time to add must be between 1 and 1440 whole minutes.");
    }

    const addedSeconds = minutes * 60;
    if (session.phase === "study" && ["countdown", "until"].includes(session.mode)) {
        const newDurationSeconds = Number(session.studyDurationSeconds) + addedSeconds;
        if (newDurationSeconds > 86400) throw new Error("Countdown study time cannot exceed 24 hours.");
        session.studyDurationSeconds = newDurationSeconds;
        session.plannedSeconds = newDurationSeconds;
        return "study";
    }
    if (session.phase === "break") {
        session.breakExtraSeconds = (Number(session.breakExtraSeconds) || 0) + addedSeconds;
        return "break";
    }
    throw new Error("Extra time is available during Countdown study and breaks.");
}

function getPausedMilliseconds(session, now = Date.now()) {
    const pausedTotalMs = Math.max(0, Number(session.pausedTotalMs) || 0);
    const pauseStartedAtMs = Number(session.pauseStartedAtMs);
    return pausedTotalMs + (session.status === "paused" && pauseStartedAtMs > 0
        ? Math.max(0, now - pauseStartedAtMs)
        : 0);
}

function saveLocalSession() {
    const user = auth.currentUser;
    if (!user || !activeSession) return;
    if (activeSession.status === "running" && prayerReminderIsPending()) {
        forcePauseTimerForPrayer(prayerPending.dueAtMs);
        return;
    }
    localStorage.setItem(getTimerStorageKey(user.uid), JSON.stringify(activeSession));
}

function setTimerMode(mode) {
    if (prayerReminderIsPending()) { setTimerMessage("Confirm the prayer reminder before changing timer modes.", true); return; }
    if (activeSession) { setTimerMessage("Finish or reset the current session before switching modes.", true); return; }
    timerMode = mode;
    const isCountdown = mode === "countdown";
    const isUntil = mode === "until";
    countdownModeBtn.classList.toggle("active", isCountdown);
    stopwatchModeBtn.classList.toggle("active", mode === "stopwatch");
    untilModeBtn?.classList.toggle("active", isUntil);
    timerSetup.hidden = false;
    document.getElementById("timerDurationSettings").hidden = isUntil || mode === "stopwatch";
    document.getElementById("timerUntilSettings").hidden = !isUntil;
    timerModeCaption.textContent = `${isCountdown ? "COUNTDOWN" : isUntil ? "UNTIL" : "STOPWATCH"} • STUDY`;
    studyTimerSection.classList.remove("is-break");
    let modeError = null;
    try {
        timerDisplay.textContent = isCountdown ? formatDuration(getSelectedCountdownSeconds()) : isUntil ? formatDuration(getSelectedUntilSeconds()) : "00:00:00";
    } catch (error) { timerDisplay.textContent = "00:00:00"; modeError = error; }
    timerState.textContent = "READY TO FOCUS";
    setTimerMessage(modeError?.message || (isCountdown ? "Set your duration and start studying." : isUntil ? "Choose the exact date and time you want to study until." : "Start the stopwatch whenever you're ready."), Boolean(modeError));
    timerProgress.style.setProperty("--progress", "0%");
}

function getSelectedUntilSeconds() {
    const value = untilDateTimeInput?.value;
    const target = value ? new Date(value).getTime() : NaN;
    const seconds = Math.ceil((target - Date.now()) / 1000);
    if (!Number.isFinite(target) || !Number.isFinite(seconds) || seconds < 1 || seconds > 366 * 86400) {
        throw new Error("Choose a future date and time (within one year).");
    }
    return seconds;
}

function getSelectedCountdownSeconds() {
    const hours = Number(timerHoursInput.value);
    const minutes = Number(timerMinutesInput.value);
    const seconds = Number(timerSecondsInput.value);

    if (!Number.isInteger(hours) || !Number.isInteger(minutes) || !Number.isInteger(seconds) ||
        !timerHoursInput.value.trim() || !timerMinutesInput.value.trim() || !timerSecondsInput.value.trim() ||
        hours < 0 || hours > 24 || minutes < 0 || minutes > 59 || seconds < 0 || seconds > 59) {
        throw new Error("Enter a valid study duration: hours 0-24, minutes and seconds 0-59.");
    }

    const total = hours * 3600 + minutes * 60 + seconds;
    if (total < 1 || total > 86400) {
        throw new Error("Study duration must be between 1 second and 24 hours.");
    }
    return total;
}

function getSelectedBreakSeconds() {
    const minutes = Number(timerBreakMinutesInput.value);
    if (!Number.isInteger(minutes) || !timerBreakMinutesInput.value.trim() || minutes < 1 || minutes > 1440) {
        throw new Error("Break duration must be between 1 and 1440 minutes.");
    }
    return minutes * 60;
}

function getSelectedBreakIntervalSeconds() {
    const hours = Number(timerBreakIntervalHoursInput.value);
    const minutes = Number(timerBreakIntervalMinutesInput.value);
    if (!Number.isInteger(hours) || !Number.isInteger(minutes) ||
        !timerBreakIntervalHoursInput.value.trim() || !timerBreakIntervalMinutesInput.value.trim() ||
        hours < 0 || hours > 24 || minutes < 0 || minutes > 59) {
        throw new Error("Enter a valid break interval: hours 0-24 and minutes 0-59.");
    }
    const total = hours * 3600 + minutes * 60;
    if (total < 60 || total > 86400) {
        throw new Error("Break interval must be between 1 minute and 24 hours.");
    }
    return total;
}

function getTimerSettings() {
    return {
        studyDurationSeconds: timerMode === "until" ? getSelectedUntilSeconds() : getSelectedCountdownSeconds(),
        breakIntervalSeconds: getSelectedBreakIntervalSeconds(),
        breakDurationSeconds: getSelectedBreakSeconds()
    };
}

function setStudyDurationInputs(totalSeconds) {
    const seconds = Math.max(1, Math.min(86400, Math.floor(Number(totalSeconds) || 0)));
    timerHoursInput.value = String(Math.floor(seconds / 3600));
    timerMinutesInput.value = String(Math.floor((seconds % 3600) / 60));
    timerSecondsInput.value = String(seconds % 60);
}

function setBreakIntervalInputs(totalSeconds) {
    const seconds = Math.max(60, Math.min(86400, Math.floor(Number(totalSeconds) || 0)));
    timerBreakIntervalHoursInput.value = String(Math.floor(seconds / 3600));
    timerBreakIntervalMinutesInput.value = String(Math.floor((seconds % 3600) / 60));
}

function saveTimerSettings(uid = auth.currentUser?.uid, settings = getTimerSettings()) {
    if (!uid) return;
    localStorage.setItem(`fantzawya_timer_settings_${uid}`, JSON.stringify(settings));
}

function loadTimerSettings(uid) {
    const raw = localStorage.getItem(`fantzawya_timer_settings_${uid}`);
    if (!raw) return;

    try {
        const settings = JSON.parse(raw);
        const studyDurationSeconds = Number(settings.studyDurationSeconds);
        const breakIntervalSeconds = settings.breakIntervalSeconds == null ? 3600 : Number(settings.breakIntervalSeconds);
        const breakDurationSeconds = Number(settings.breakDurationSeconds);
        if (!Number.isInteger(studyDurationSeconds) || studyDurationSeconds < 1 || studyDurationSeconds > 86400 ||
            !Number.isInteger(breakIntervalSeconds) || breakIntervalSeconds < 60 || breakIntervalSeconds > 86400 ||
            breakIntervalSeconds % 60 !== 0 ||
            !Number.isInteger(breakDurationSeconds) || breakDurationSeconds < 60 || breakDurationSeconds > 86400 || breakDurationSeconds % 60 !== 0) {
            throw new Error("Saved timer settings are outside the allowed range.");
        }
        setStudyDurationInputs(studyDurationSeconds);
        setBreakIntervalInputs(breakIntervalSeconds);
        timerBreakMinutesInput.value = String(breakDurationSeconds / 60);
    } catch (error) {
        console.warn("Could not restore saved timer settings:", error);
    }
}

function applyTimerSettings() {
    let settings;
    try {
        settings = getTimerSettings();
    } catch (error) {
        setTimerMessage(error.message, true);
        return false;
    }

    if (activeSession) {
        const now = Date.now();
        const previousStatus = activeSession.status;
        const breakWasDue = Boolean(activeSession.breakDue);
        if (activeSession.status === "running") advanceManualTimer(activeSession, now);
        const studyElapsedMs = getStudyElapsedMilliseconds(activeSession, now);
        activeSession.studyDurationSeconds = settings.studyDurationSeconds;
        activeSession.breakIntervalSeconds = settings.breakIntervalSeconds;
        activeSession.breakDurationSeconds = settings.breakDurationSeconds;
        if (["countdown", "until"].includes(activeSession.mode)) activeSession.plannedSeconds = settings.studyDurationSeconds;
        if (activeSession.status === "running" && activeSession.phase === "study" &&
            !activeSession.breakDue && getStudySinceBreakMilliseconds(activeSession, now) >= settings.breakIntervalSeconds * 1000) {
            activeSession.breakDue = true;
        }
        if (["countdown", "until"].includes(activeSession.mode) && studyElapsedMs >= settings.studyDurationSeconds * 1000 &&
            !["completed", "saving"].includes(activeSession.status)) {
            activeSession.completedStudyMs = Math.max(Number(activeSession.completedStudyMs) || 0, studyElapsedMs);
            activeSession.phase = "study";
            activeSession.phaseElapsedBeforePauseMs = 0;
            activeSession.phaseStartedAtMs = null;
            activeSession.breakDue = false;
            if (activeSession.status === "paused") {
                const pauseStartedAtMs = Number(activeSession.pauseStartedAtMs);
                if (pauseStartedAtMs > 0) {
                    activeSession.pausedTotalMs = (Number(activeSession.pausedTotalMs) || 0) +
                        Math.max(0, now - pauseStartedAtMs);
                }
                activeSession.pauseStartedAtMs = null;
            }
            activeSession.status = "completed";
        }
        if (activeSession.phase === "break" && activeSession.status === "running" &&
            getPhaseElapsedMilliseconds(activeSession, now) >= getCurrentBreakDurationMilliseconds(activeSession)) {
            activeSession.phaseElapsedBeforePauseMs = getCurrentBreakDurationMilliseconds(activeSession);
            activeSession.phaseStartedAtMs = null;
            activeSession.status = "break-finished";
        }
        saveLocalSession();
        updateTimerDisplay();
        renderTimerControls();
        if (!breakWasDue && activeSession?.breakDue && activeSession.phase === "study" && activeSession.status !== "saving") {
            setTimerMessage("It's time for a break. Your study timer is still running; start the break when ready.");
        } else if (activeSession?.status === "completed") {
            setTimerMessage("Study duration complete. Finish the session to save your study time.");
        } else if (activeSession?.status === "break-finished") {
            setTimerMessage("Break finished. Start studying when you're ready.");
        } else if (previousStatus === activeSession?.status && !activeSession?.breakDue) {
            setTimerMessage("Timer settings saved.");
        }
    } else {
        timerModeCaption.textContent = `${timerMode === "until" ? "UNTIL" : timerMode === "countdown" ? "COUNTDOWN" : "STOPWATCH"} • STUDY`;
        if (["countdown", "until"].includes(timerMode)) timerDisplay.textContent = formatDuration(settings.studyDurationSeconds);
    }

    saveTimerSettings();
    if (!activeSession) setTimerMessage("Timer settings saved.");
    return true;
}

function updateTimerDisplay() {
    if (!activeSession) return;
    if (activeSession.status === "running" && prayerReminderIsPending()) {
        forcePauseTimerForPrayer(prayerPending.dueAtMs);
        return;
    }
    if (activeSession.status !== "running") stopTimerTicker();

    const wasBreakDue = Boolean(activeSession.breakDue);
    const changed = advanceManualTimer(activeSession);
    if (changed) {
        saveLocalSession();
        if (activeSession.status === "completed") {
            setTimerMessage("Study duration complete. Finish the session to save your study time.");
            stopTimerTicker();
        } else if (activeSession.status === "break-finished") {
            setTimerMessage("Break finished. Start studying when you're ready.");
            stopTimerTicker();
        } else if (!wasBreakDue && activeSession.breakDue) {
            setTimerMessage("It's time for a break. Your study timer is still running; start the break when ready.");
        }
    }
    studyTimerSection.classList.toggle("is-break", activeSession.phase === "break");

    const phaseDurationMs = activeSession.phase === "break"
        ? getCurrentBreakDurationMilliseconds(activeSession)
        : Math.max(60000, Number(activeSession.breakIntervalSeconds) * 1000);
    const phaseElapsedMs = getPhaseElapsedMilliseconds(activeSession);
    const remainingStudySeconds = Math.max(0,
        Number(activeSession.studyDurationSeconds) - getStudyElapsedMilliseconds(activeSession) / 1000);
    const remainingBreakSeconds = Math.max(0, phaseDurationMs / 1000 - phaseElapsedMs / 1000);

    if (activeSession.phase === "break") {
        timerDisplay.textContent = formatDuration(remainingBreakSeconds);
    } else if (activeSession.mode === "until") {
        timerDisplay.textContent = formatDuration(Math.max(0, (Number(activeSession.untilEndAtMs) - Date.now()) / 1000));
    } else if (activeSession.mode === "countdown") {
        timerDisplay.textContent = formatDuration(remainingStudySeconds);
    } else {
        timerDisplay.textContent = formatDuration(getStudyElapsedMilliseconds(activeSession) / 1000);
    }

    const progressMs = activeSession.phase === "break"
        ? phaseElapsedMs
        : ["countdown", "until"].includes(activeSession.mode)
            ? getStudyElapsedMilliseconds(activeSession)
            : getStudySinceBreakMilliseconds(activeSession);
    const progressDurationMs = activeSession.phase === "break"
        ? phaseDurationMs
        : ["countdown", "until"].includes(activeSession.mode)
            ? Number(activeSession.studyDurationSeconds) * 1000
            : Number(activeSession.breakIntervalSeconds) * 1000;
    timerProgress.style.setProperty("--progress", `${Math.min(100, progressMs / progressDurationMs * 100)}%`);
    timerModeCaption.textContent = activeSession.phase === "break"
        ? "BREAK • STUDY TIME EXCLUDED"
        : `${activeSession.mode === "until" ? "UNTIL" : activeSession.mode === "countdown" ? "COUNTDOWN" : "STOPWATCH"} • STUDY`;
    if (activeSession.status === "paused") {
        timerState.textContent = `SESSION PAUSED • ${activeSession.phase.toUpperCase()}`;
    } else if (activeSession.status === "break-finished") {
        timerState.textContent = "BREAK COMPLETE";
    } else if (activeSession.status === "completed") {
        timerState.textContent = "STUDY DURATION COMPLETE";
    } else if (activeSession.phase === "break") {
        timerState.textContent = "BREAK TIME";
    } else {
        timerState.textContent = activeSession.breakDue ? "BREAK DUE • START WHEN READY" : "FOCUS IN PROGRESS";
    }
    if (changed) renderTimerControls();
}

function renderTimerControls() {
    const hasSession = Boolean(activeSession);
    const prayerPendingActive = prayerReminderIsPending();
    const isPaused = activeSession?.status === "paused";
    const isSaving = activeSession?.status === "saving";
    const isRunning = activeSession?.status === "running";
    const canAdjustTime = hasSession &&
        ["running", "paused"].includes(activeSession.status) &&
        (activeSession.phase === "break" || (activeSession.phase === "study" && ["countdown", "until"].includes(activeSession.mode)));

    timerStartBtn.hidden = hasSession;
    timerPauseBtn.hidden = !isRunning;
    timerResumeBtn.hidden = !hasSession || !isPaused;
    timerFinishBtn.hidden = !hasSession;
    timerResetBtn.hidden = !hasSession;
    timerStartBreakBtn.hidden = !hasSession || activeSession.phase !== "study" ||
        !activeSession.breakDue || activeSession.status !== "running";
    timerStartStudyBtn.hidden = !hasSession || activeSession.phase !== "break" ||
        activeSession.status !== "break-finished";
    timerAddTimeControl.hidden = !canAdjustTime;
    timerAddTimeCustomInput.hidden = timerAddTimeSelect.value !== "custom";
    timerStartBtn.disabled = startingSession || prayerPendingActive;
    timerPauseBtn.disabled = prayerPendingActive;
    timerResumeBtn.disabled = prayerPendingActive;
    timerFinishBtn.disabled = isSaving || prayerPendingActive;
    timerResetBtn.disabled = isSaving || prayerPendingActive;
    timerStartBreakBtn.disabled = isSaving || prayerPendingActive;
    timerStartStudyBtn.disabled = isSaving || prayerPendingActive;
    timerAddTimeBtn.disabled = isSaving || prayerPendingActive;

    countdownModeBtn.disabled = hasSession || prayerPendingActive;
    stopwatchModeBtn.disabled = hasSession || prayerPendingActive;
    if (untilModeBtn) untilModeBtn.disabled = hasSession || prayerPendingActive;
    if (untilDateTimeInput) untilDateTimeInput.disabled = isSaving || prayerPendingActive;
    timerHoursInput.disabled = isSaving || prayerPendingActive;
    timerMinutesInput.disabled = isSaving || prayerPendingActive;
    timerSecondsInput.disabled = isSaving || prayerPendingActive;
    timerBreakIntervalHoursInput.disabled = isSaving || prayerPendingActive;
    timerBreakIntervalMinutesInput.disabled = isSaving || prayerPendingActive;
    timerBreakMinutesInput.disabled = isSaving || prayerPendingActive;
}


/* ACCOUNT INTEGRITY: admin-recorded trust score (0-100). */
function getAccountIntegrityScore(profile = {}) {
    const raw = Number(profile?.integrityScore);
    return Number.isFinite(raw) ? Math.max(0, Math.min(100, Math.round(raw))) : 100;
}
function getAccountIntegrityStatus(score) {
    if (score === 100) return "TRUSTED";
    if (score >= 70) return "REVIEW NEEDED";
    return "SUSPICIOUS";
}
function ensureAccountIntegrityStyles() {
    if (document.getElementById("accountIntegrityStyles")) return;
    const style = document.createElement("style");
    style.id = "accountIntegrityStyles";
    style.textContent = `
      .account-integrity-card{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:10px 16px;align-items:center;margin:16px 0;padding:16px 18px;border:1px solid rgba(128,180,255,.24);border-radius:17px;background:linear-gradient(135deg,rgba(34,53,75,.78),rgba(18,27,40,.92));color:#edf4ff}
      .account-integrity-heading{display:grid;gap:4px;min-width:0}
      .account-integrity-eyebrow{font-size:10px;font-weight:900;letter-spacing:1.6px;color:#9ebbe0}
      .account-integrity-status{font-size:13px;font-weight:900;letter-spacing:1px;color:#8fe0b2}
      .account-integrity-score{font-size:27px;font-weight:1000;white-space:nowrap;font-variant-numeric:tabular-nums}
      .account-integrity-score span{font-size:13px;color:#91a1b5;font-weight:800}
      .account-integrity-track{grid-column:1/-1;height:7px;overflow:hidden;border-radius:99px;background:rgba(255,255,255,.1)}
      .account-integrity-fill{height:100%;border-radius:inherit;background:linear-gradient(90deg,#e6b85b,#8fe0b2);transition:width .25s ease}
      .account-integrity-note{grid-column:1/-1;margin:0;color:#9cabbc;font-size:10px;line-height:1.6}
      .account-integrity-card.is-review .account-integrity-status{color:#f2c36e}
      .account-integrity-card.is-review .account-integrity-fill{background:#e8b95f}
      .account-integrity-card.is-suspicious .account-integrity-status{color:#ff9292}
      .account-integrity-card.is-suspicious .account-integrity-fill{background:#ed7777}
      .account-integrity-mount[hidden]{display:none!important}
      .fantz-admin-integrity{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-top:9px}
      .fantz-admin-integrity-score{font-size:11px;font-weight:900;color:#b9d8ff}
      .fantz-admin-integrity-controls{display:flex;flex-wrap:wrap;gap:7px;margin-top:8px}
      .fantz-admin-integrity-controls input{min-width:90px;max-width:150px;padding:8px 9px;border:1px solid rgba(255,255,255,.15);border-radius:9px;background:#111b28;color:#f4f7fb}
      .fantz-admin-integrity-controls input[type=text]{flex:1;min-width:150px;max-width:280px}
      .fantz-admin-integrity-controls button{padding:8px 11px;border:0;border-radius:9px;background:#b9d8ff;color:#102033;font-size:10px;font-weight:900;cursor:pointer}
      @media(max-width:520px){.account-integrity-card{padding:13px}.account-integrity-score{font-size:23px}}
    `;
    document.head.appendChild(style);
}
function renderAccountIntegrity(container, profile = {}) {
    if (!container) return;
    ensureAccountIntegrityStyles();
    const score = getAccountIntegrityScore(profile);
    const status = getAccountIntegrityStatus(score);
    const card = document.createElement("section");
    card.className = "account-integrity-card" + (score < 70 ? " is-suspicious" : score < 100 ? " is-review" : "");
    const heading = document.createElement("div");
    heading.className = "account-integrity-heading";
    const eyebrow = document.createElement("span");
    eyebrow.className = "account-integrity-eyebrow";
    eyebrow.textContent = "ACCOUNT INTEGRITY";
    const statusText = document.createElement("strong");
    statusText.className = "account-integrity-status";
    statusText.textContent = status;
    heading.append(eyebrow, statusText);
    const value = document.createElement("div");
    value.className = "account-integrity-score";
    value.append(document.createTextNode(String(score)));
    const total = document.createElement("span");
    total.textContent = "/100";
    value.append(total);
    const track = document.createElement("div");
    track.className = "account-integrity-track";
    const fill = document.createElement("div");
    fill.className = "account-integrity-fill";
    fill.style.width = score + "%";
    track.append(fill);
    const note = document.createElement("p");
    note.className = "account-integrity-note";
    note.textContent = "Based on recorded integrity violations. Switching tabs or apps while studying does not lower this score.";
    card.append(heading, value, track, note);
    container.replaceChildren(card);
}

function startTimerTicker() {
    stopTimerTicker();
    if (activeSession?.status === "running" && prayerReminderIsPending()) {
        forcePauseTimerForPrayer(prayerPending.dueAtMs);
        return;
    }
    updateTimerDisplay();
    if (activeSession?.status === "running") timerInterval = setInterval(updateTimerDisplay, 250);
}

function stopTimerTicker() {
    if (timerInterval) {
        clearInterval(timerInterval);
        timerInterval = null;
    }
}

async function startStudySession() {
    const user = auth.currentUser;
    if (prayerReminderIsPending()) {
        setTimerMessage("Confirm the prayer reminder before starting a study session.", true);
        return;
    }
    if (!user) {
        setTimerMessage("Please log in before starting a study session.", true);
        return;
    }
    if (activeSession || startingSession) return;

    let settings;
    try {
        settings = getTimerSettings();
    } catch (error) {
        setTimerMessage(error.message, true);
        return;
    }

    let untilEndAtMs = null;
    if (timerMode === "until") {
        untilEndAtMs = new Date(untilDateTimeInput?.value || "").getTime();
        const remainingMs = untilEndAtMs - Date.now();

        // Keep enough time for the Firestore request to reach the server
        // before the selected end timestamp.
        if (!Number.isFinite(untilEndAtMs) || remainingMs < 30_000 || remainingMs > 366 * 86400 * 1000) {
            setTimerMessage("Choose an end time at least 30 seconds in the future and within one year.", true);
            return;
        }

        // Calculate the duration from the exact timestamp being saved to Firestore.
        settings.studyDurationSeconds = Math.ceil(remainingMs / 1000);
    }
    const plannedSeconds = ["countdown", "until"].includes(timerMode) ? settings.studyDurationSeconds : 0;
    startingSession = true;
    timerStartBtn.disabled = true;
    timerStartBtn.textContent = "STARTING...";

    try {
        const sessionRef = doc(collection(db, "studySessions"));
        const newSession = {
            uid: user.uid,
            username: currentProfile?.username || "Member",
            mode: timerMode,
            plannedSeconds,
            startedAt: serverTimestamp(),
            status: "active",
            pausedSeconds: 0,
            durationSeconds: 0,
            targetEndAt: timerMode === "until" ? Timestamp.fromMillis(untilEndAtMs) : null
        };

        await setDoc(sessionRef, newSession);
        const now = Date.now();

        activeSession = {
            id: sessionRef.id,
            mode: timerMode,
            plannedSeconds,
            untilEndAtMs,
            studyDurationSeconds: settings.studyDurationSeconds,
            breakIntervalSeconds: settings.breakIntervalSeconds,
            breakDurationSeconds: settings.breakDurationSeconds,
            phase: "study",
            phaseElapsedBeforePauseMs: 0,
            phaseStartedAtMs: now,
            completedStudyMs: 0,
            studySinceBreakMs: 0,
            breakDue: false,
            breakExtraSeconds: 0,
            pausedTotalMs: 0,
            pauseStartedAtMs: null,
            status: "running"
        };

        saveTimerSettings(user.uid, settings);
        saveLocalSession();
        renderTimerControls();
        timerSetup.hidden = false;
        setTimerMessage("Your study session has started. Stay focused!");
        startTimerTicker();
    } catch (error) {
        console.error("Could not start study session:", error);
        setTimerMessage(
            error.code === "permission-denied"
                ? "Firestore denied this session. Check the updated Firestore Rules."
                : `Could not start session: ${error.message}`,
            true
        );
    } finally {
        startingSession = false;
        timerStartBtn.disabled = false;
        timerStartBtn.textContent = "▶ START STUDYING";
    }
}

function startManualBreak() {
    if (prayerReminderIsPending()) return;
    const now = Date.now();
    if (!beginManualBreak(activeSession, now)) {
        updateTimerDisplay();
        return;
    }

    saveLocalSession();
    renderTimerControls();
    studyTimerSection.classList.add("is-break");
    setTimerMessage("Break started. Study countdown is paused and break time is excluded from study totals.");
    startTimerTicker();
}

function startManualStudy() {
    if (prayerReminderIsPending()) return;
    if (!beginManualStudy(activeSession)) return;

    saveLocalSession();
    renderTimerControls();
    studyTimerSection.classList.remove("is-break");
    setTimerMessage("Study resumed. The next break interval starts from now.");
    startTimerTicker();
}

function addSelectedTime() {
    if (prayerReminderIsPending()) return;
    if (!activeSession || !["running", "paused"].includes(activeSession.status)) return;

    const selectedValue = timerAddTimeSelect.value;
    const minutes = selectedValue === "custom"
        ? Number(timerAddTimeCustomInput.value)
        : Number(selectedValue);
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > 1440) {
        setTimerMessage("Choose a valid time amount between 1 and 1440 minutes.", true);
        return;
    }

    let target;
    try {
        target = addMinutesToSession(activeSession, minutes);
    } catch (error) {
        setTimerMessage(error.message, true);
        return;
    }

    if (target === "study") {
        setStudyDurationInputs(activeSession.studyDurationSeconds);
        saveTimerSettings(auth.currentUser?.uid, {
            studyDurationSeconds: activeSession.studyDurationSeconds,
            breakIntervalSeconds: activeSession.breakIntervalSeconds,
            breakDurationSeconds: activeSession.breakDurationSeconds
        });
        setTimerMessage(`${minutes} minute${minutes === 1 ? "" : "s"} added to the study countdown.`);
    } else {
        setTimerMessage(`${minutes} minute${minutes === 1 ? "" : "s"} added to this break.`);
    }

    saveLocalSession();
    updateTimerDisplay();
    renderTimerControls();
}

function pauseStudySession() {
    if (prayerReminderIsPending()) return;
    if (!activeSession || activeSession.status !== "running") return;

    const now = Date.now();
    const wasBreakDue = Boolean(activeSession.breakDue);
    advanceManualTimer(activeSession, now);
    if (activeSession.status !== "running") {
        updateTimerDisplay();
        return;
    }
    activeSession.phaseElapsedBeforePauseMs = getPhaseElapsedMilliseconds(activeSession, now);
    activeSession.phaseStartedAtMs = null;
    activeSession.pauseStartedAtMs = now;
    activeSession.status = "paused";

    stopTimerTicker();
    saveLocalSession();
    renderTimerControls();
    updateTimerDisplay();
    setTimerMessage(!wasBreakDue && activeSession.breakDue
        ? "It's time for a break. Resume, then start the break when ready."
        : "Session paused. Resume when you're ready.");
}

function resumeStudySession() {
    if (prayerReminderIsPending()) {
        setTimerMessage("Confirm the prayer reminder before resuming the timer.", true);
        return;
    }
    if (!activeSession || activeSession.status !== "paused") return;

    const now = Date.now();
    const pauseStartedAtMs = Number(activeSession.pauseStartedAtMs);
    if (pauseStartedAtMs > 0) {
        activeSession.pausedTotalMs = (Number(activeSession.pausedTotalMs) || 0) +
            Math.max(0, now - pauseStartedAtMs);
    }
    activeSession.pauseStartedAtMs = null;
    activeSession.phaseStartedAtMs = now;
    activeSession.status = "running";

    saveLocalSession();
    renderTimerControls();
    setTimerMessage(activeSession.phase === "break"
        ? "Break resumed. Study time remains paused."
        : "You're back. Keep going!");
    startTimerTicker();
}

// Saves a finished session. The Firestore rule compares duration + paused time with the SERVER's elapsed time,
// so a device clock that jumped forward (or a slightly long local count) can make a valid save fail with
// "permission-denied". We diagnose that case and retry with a slightly smaller duration instead of losing the session.
async function commitFinishedSession(session, elapsedSeconds, pausedSeconds, uid) {
    const ref = doc(db, "studySessions", session.id);
    const payload = seconds => ({
        endedAt: serverTimestamp(),
        status: "completed",
        durationSeconds: seconds,
        plannedSeconds: ["countdown", "until"].includes(session.mode) ? session.plannedSeconds : 0,
        pausedSeconds
    });
    try {
        await updateDoc(ref, payload(elapsedSeconds));
        return elapsedSeconds;
    } catch (error) {
        if (error?.code !== "permission-denied") throw error;
        let snap = null;
        try { snap = await getDoc(ref); } catch (readError) { throw error; }
        if (!snap.exists() || snap.data()?.uid !== uid) {
            localStorage.removeItem(getTimerStorageKey(uid));
            activeSession = null;
            const lost = new Error("This session record no longer exists on the server, so it could not be saved. Press RESET and start a new session.");
            lost.code = "session-missing";
            throw lost;
        }
        if (snap.data()?.status && snap.data().status !== "active") {
            localStorage.removeItem(getTimerStorageKey(uid));
            activeSession = null;
            const done = new Error("This session was already saved earlier. Press RESET to continue.");
            done.code = "session-closed";
            throw done;
        }
        // Record is open and ours: the only remaining client-side cause is the time check. Retry with a safety margin.
        const margins = [Math.max(5, Math.ceil(elapsedSeconds * 0.01)), Math.max(30, Math.ceil(elapsedSeconds * 0.03)), Math.max(120, Math.ceil(elapsedSeconds * 0.1))];
        for (const margin of margins) {
            const seconds = elapsedSeconds - margin;
            if (seconds < 1) break;
            try {
                await updateDoc(ref, payload(seconds));
                return seconds;
            } catch (retryError) {
                if (retryError?.code !== "permission-denied") throw retryError;
            }
        }
        throw error;
    }
}

async function finishStudySession() {
    if (prayerReminderIsPending()) {
        setTimerMessage("Confirm the prayer reminder before finishing this session.", true);
        return;
    }
    if (!activeSession || finishingSession) return;

    const session = activeSession;
    const user = auth.currentUser;
    if (!user || session.status === "saving") return;

    const now = Date.now();
    if (session.status === "running") advanceManualTimer(session, now);
    finishingSession = true;
    session.statusBeforeSaving = session.status;
    const elapsedSeconds = Math.max(0, Math.floor(getStudyElapsedMilliseconds(session, now) / 1000));
    const pausedSeconds = Math.max(0, Math.floor(getPausedMilliseconds(session) / 1000));

    if (elapsedSeconds < 1) {
        finishingSession = false;
        setTimerMessage("Study for at least one second before finishing.", true);
        return;
    }

    if (session.status === "running") {
        session.phaseElapsedBeforePauseMs = getPhaseElapsedMilliseconds(session, now);
        session.phaseStartedAtMs = null;
    }
    session.status = "saving";
    stopTimerTicker();
    renderTimerControls();
    setTimerMessage("Saving your study session...");

    try {
        const savedSeconds = await commitFinishedSession(session, elapsedSeconds, pausedSeconds, user.uid);

        localStorage.removeItem(getTimerStorageKey(user.uid));
        activeSession = null;
        finishingSession = false;
        renderTimerControls();
        timerState.textContent = "SESSION COMPLETED";
        studyTimerSection.classList.remove("is-break");
        timerDisplay.textContent = formatDuration(savedSeconds);
        timerProgress.style.setProperty("--progress", "100%");
        timerModeCaption.textContent = "COMPLETED STUDY TIME";
        setTimerMessage(`Session finished. Saved ${formatStudyTotal(savedSeconds)} of study time; breaks were excluded.`);

        await loadStudyStats(user.uid);
        await loadCommunityFeatures(user.uid);
        timerMode = "countdown";
        countdownModeBtn.classList.add("active");
        stopwatchModeBtn.classList.remove("active");
        untilModeBtn?.classList.remove("active");
        document.getElementById("timerDurationSettings").hidden = false;
        document.getElementById("timerUntilSettings").hidden = true;
        timerSetup.hidden = false;
    } catch (error) {
        console.error("Could not finish study session:", error);
        if (error?.code === "session-missing" || error?.code === "session-closed") {
            activeSession = null;
            finishingSession = false;
            renderTimerControls();
            timerSetup.hidden = false;
            setTimerMessage(error.message, true);
            return;
        }
        session.status = session.statusBeforeSaving || "running";
        if (session.status === "running") session.phaseStartedAtMs = Date.now();
        activeSession = session;
        finishingSession = false;
        saveLocalSession();
        renderTimerControls();
        if (session.status === "running") startTimerTicker();
        setTimerMessage(`Could not save session: ${error.message}`, true);
    }
}

async function resetStudySession() {
    if (prayerReminderIsPending()) {
        setTimerMessage("Confirm the prayer reminder before resetting this session.", true);
        return;
    }
    if (!activeSession) return;

    const confirmed = await appConfirm("Reset this session? Its current study time will not be saved.");
    if (!confirmed) return;

    const user = auth.currentUser;
    const sessionId = activeSession.id;

    // Firestore rules intentionally prevent deleting a session. Marking it completed
    // would count it, so an abandoned active document is left uncounted.
    stopTimerTicker();
    if (user) localStorage.removeItem(getTimerStorageKey(user.uid));
    activeSession = null;
    finishingSession = false;
    renderTimerControls();
    setTimerMode("countdown");
    setTimerMessage("Local timer reset. The unfinished Firebase record is not counted.");
    console.info("Unfinished session left in Firestore:", sessionId);
}

async function restoreStudySession(uid) {
    if (auth.currentUser?.uid !== uid) return;
    loadTimerSettings(uid);
    const raw = localStorage.getItem(getTimerStorageKey(uid));
    if (!raw) {
        activeSession = null;
        renderTimerControls();
        setTimerMode("countdown");
        markPrayerSessionRestoreReady(uid);
        return;
    }

    try {
        const saved = JSON.parse(raw);
        if (!saved.id || !["countdown", "stopwatch", "until"].includes(saved.mode)) {
            throw new Error("Invalid saved session.");
        }

        const sessionSnapshot = await getDoc(doc(db, "studySessions", saved.id));
        if (!sessionSnapshot.exists() || sessionSnapshot.data().status !== "active") {
            localStorage.removeItem(getTimerStorageKey(uid));
            activeSession = null;
            renderTimerControls();
            setTimerMode("countdown");
            markPrayerSessionRestoreReady(uid);
            return;
        }

        const actualNow = Date.now();
        const pendingPrayer = readPrayerPending(uid);
        const now = pendingPrayer
            ? Math.min(actualNow, Number(pendingPrayer.dueAtMs) || actualNow)
            : actualNow;
        const hasManualTimerState = ["study", "break"].includes(saved.phase) &&
            Number.isInteger(Number(saved.studyDurationSeconds)) &&
            Number(saved.studyDurationSeconds) >= 1 && Number(saved.studyDurationSeconds) <= (saved.mode === "until" ? 366 * 86400 : 86400) &&
            Number.isInteger(Number(saved.breakIntervalSeconds)) &&
            Number(saved.breakIntervalSeconds) >= 60 && Number(saved.breakIntervalSeconds) <= 86400 &&
            Number(saved.breakIntervalSeconds) % 60 === 0 &&
            Number.isInteger(Number(saved.breakDurationSeconds)) &&
            Number(saved.breakDurationSeconds) >= 60 && Number(saved.breakDurationSeconds) <= 86400 &&
            Number(saved.breakDurationSeconds) % 60 === 0 &&
            Number.isFinite(Number(saved.phaseElapsedBeforePauseMs)) &&
            Number(saved.phaseElapsedBeforePauseMs) >= 0 &&
            Number.isFinite(Number(saved.completedStudyMs)) &&
            Number.isFinite(Number(saved.studySinceBreakMs)) &&
            Number(saved.studySinceBreakMs) >= 0 &&
            Number.isFinite(Number(saved.breakExtraSeconds)) &&
            Number(saved.breakExtraSeconds) >= 0 &&
            ["running", "paused", "break-finished", "completed", "saving"].includes(saved.status);
        if (!hasManualTimerState) {
            const hasPreviousPomodoroState = ["study", "break"].includes(saved.phase) &&
                Number.isFinite(Number(saved.phaseElapsedBeforePauseMs)) &&
                Number.isFinite(Number(saved.completedStudyMs));
            const legacyElapsedMs = Math.max(0, Number(saved.elapsedBeforePauseMs) || 0) +
                (saved.status === "paused" ? 0 : Math.max(0, now - (Number(saved.segmentStartedAtMs) || now)));
            let settings;
            try {
                settings = getTimerSettings();
            } catch (error) {
                console.warn("Invalid saved break settings; using defaults:", error);
                settings = { studyDurationSeconds: 3600, breakIntervalSeconds: 3600, breakDurationSeconds: 300 };
                setStudyDurationInputs(settings.studyDurationSeconds);
                setBreakIntervalInputs(settings.breakIntervalSeconds);
                timerBreakMinutesInput.value = "5";
            }
            if (hasPreviousPomodoroState) {
                const oldPhaseElapsedMs = Math.max(0, Number(saved.phaseElapsedBeforePauseMs) || 0) +
                    (saved.status === "paused" ? 0 : Math.max(0, now - (Number(saved.phaseStartedAtMs) || now)));
                const completedStudyMs = Math.max(0, Number(saved.completedStudyMs) || 0);
                const oldFocusBlockSeconds = Math.max(1, Number(saved.studyDurationSeconds) || settings.studyDurationSeconds);
                saved.phaseElapsedBeforePauseMs = oldPhaseElapsedMs;
                saved.completedStudyMs = completedStudyMs;
                saved.studyDurationSeconds = ["countdown", "until"].includes(saved.mode)
                    ? Math.min(86400, Math.max(settings.studyDurationSeconds,
                        Math.ceil(completedStudyMs / 1000) + oldFocusBlockSeconds))
                    : settings.studyDurationSeconds;
                saved.studySinceBreakMs = 0;
                saved.breakDue = saved.phase === "study" &&
                    oldPhaseElapsedMs >= settings.breakIntervalSeconds * 1000;
                saved.phaseStartedAtMs = saved.status === "paused" ? null : Number(saved.phaseStartedAtMs) || now;
            } else {
                saved.phase = "study";
                saved.completedStudyMs = saved.mode === "stopwatch" ? legacyElapsedMs : 0;
                saved.phaseElapsedBeforePauseMs = ["countdown", "until"].includes(saved.mode) ? legacyElapsedMs : 0;
                saved.studyDurationSeconds = ["countdown", "until"].includes(saved.mode)
                    ? Math.max(1, Math.min(86400, Number(saved.plannedSeconds) || settings.studyDurationSeconds))
                    : settings.studyDurationSeconds;
                saved.studySinceBreakMs = saved.mode === "stopwatch" ? legacyElapsedMs : 0;
                saved.phaseStartedAtMs = saved.status === "paused"
                    ? null
                    : ["countdown", "until"].includes(saved.mode) ? now - legacyElapsedMs : now;
                saved.breakDue = saved.studySinceBreakMs >= settings.breakIntervalSeconds * 1000;
            }
            saved.breakIntervalSeconds = settings.breakIntervalSeconds;
            saved.breakDurationSeconds = settings.breakDurationSeconds;
            saved.breakExtraSeconds = 0;
            saved.pausedTotalMs = Math.max(0, Number(saved.pausedTotalMs) || 0);
            saved.pauseStartedAtMs = saved.status === "paused" ? saved.pauseStartedAtMs || now : null;
            saved.status = saved.status === "paused" ? "paused" : "running";
            if (["countdown", "until"].includes(saved.mode)) saved.plannedSeconds = saved.studyDurationSeconds;
            setStudyDurationInputs(saved.studyDurationSeconds);
            setBreakIntervalInputs(saved.breakIntervalSeconds);
            timerBreakMinutesInput.value = String(saved.breakDurationSeconds / 60);
        } else {
            saved.studyDurationSeconds = Number(saved.studyDurationSeconds);
            saved.breakIntervalSeconds = Number(saved.breakIntervalSeconds);
            saved.breakDurationSeconds = Number(saved.breakDurationSeconds);
            saved.phaseElapsedBeforePauseMs = Math.max(0, Number(saved.phaseElapsedBeforePauseMs));
            saved.completedStudyMs = Math.max(0, Number(saved.completedStudyMs));
            saved.studySinceBreakMs = Math.max(0, Number(saved.studySinceBreakMs));
            saved.breakExtraSeconds = Math.max(0, Number(saved.breakExtraSeconds));
            saved.pausedTotalMs = Math.max(0, Number(saved.pausedTotalMs) || 0);
            if (saved.status === "saving") saved.status = "running";
            if (saved.status === "running" && !(Number(saved.phaseStartedAtMs) > 0)) saved.phaseStartedAtMs = now;
            if (saved.status !== "running") saved.phaseStartedAtMs = null;
            setStudyDurationInputs(saved.studyDurationSeconds);
            setBreakIntervalInputs(saved.breakIntervalSeconds);
            timerBreakMinutesInput.value = String(saved.breakDurationSeconds / 60);
        }

        activeSession = saved;
        if (prayerReminderIsPending() && activeSession.status === "running") {
            forcePauseTimerForPrayer(prayerPending.dueAtMs);
        }
        timerMode = saved.mode;
        saveTimerSettings(uid, {
            studyDurationSeconds: Math.min(86400, saved.studyDurationSeconds),
            breakIntervalSeconds: saved.breakIntervalSeconds,
            breakDurationSeconds: saved.breakDurationSeconds
        });
        countdownModeBtn.classList.toggle("active", timerMode === "countdown");
        stopwatchModeBtn.classList.toggle("active", timerMode === "stopwatch");
        untilModeBtn?.classList.toggle("active", timerMode === "until");
        document.getElementById("timerDurationSettings").hidden = timerMode !== "countdown";
        document.getElementById("timerUntilSettings").hidden = timerMode !== "until";
        timerSetup.hidden = false;

        if (activeSession.status === "running") {
            startTimerTicker();
            if (activeSession.status === "running" && activeSession.breakDue) {
                setTimerMessage("It's time for a break. Your study timer is still running; start the break when ready.");
            } else if (activeSession.status === "running") {
                setTimerMessage("Your previous study session has been restored.");
            }
        } else {
            renderTimerControls();
            updateTimerDisplay();
            if (activeSession.status === "paused") {
                setTimerMessage("Your paused study session has been restored.");
            } else if (activeSession.status === "break-finished") {
                setTimerMessage("Break finished. Start studying when you're ready.");
            } else if (activeSession.status === "completed") {
                setTimerMessage("Study duration complete. Finish the session to save your study time.");
            }
        }
        renderTimerControls();
        markPrayerSessionRestoreReady(uid);
    } catch (error) {
        console.error("Could not restore study session:", error);
        localStorage.removeItem(getTimerStorageKey(uid));
        activeSession = null;
        renderTimerControls();
        setTimerMode("countdown");
        markPrayerSessionRestoreReady(uid);
    }
}


/* RESET COMPLETED STUDY SESSIONS */
const resetStudyStatsBtn = document.getElementById("resetStudyStatsBtn");
if (resetStudyStatsBtn) {
    resetStudyStatsBtn.addEventListener("click", async () => {
        const user = auth.currentUser;
        if (!user || resetStudyStatsBtn.disabled) return;
        const confirmed = await appConfirm("Are you sure you want to reset all your study statistics? This will permanently delete your completed Countdown, Stopwatch, and Study Session records and cannot be undone.");
        if (!confirmed) return;

        resetStudyStatsBtn.disabled = true;
        const originalText = resetStudyStatsBtn.textContent;
        resetStudyStatsBtn.textContent = "RESETTING...";
        try {
            const [sessionsSnapshot, roomSessionsSnapshot] = await Promise.all([
                getDocs(query(
                    collection(db, "studySessions"),
                    where("uid", "==", user.uid)
                )),
                getDocs(query(
                    collection(db, "studyRoomCompletions"),
                    where("uid", "==", user.uid)
                ))
            ]);
            const completedSessions = sessionsSnapshot.docs.filter(item => item.data().status === "completed");
            await Promise.all([
                ...completedSessions.map(sessionDoc => deleteDoc(sessionDoc.ref)),
                ...roomSessionsSnapshot.docs.map(sessionDoc => deleteDoc(sessionDoc.ref))
            ]);
            await loadStudyStats(user.uid);
            await loadCommunityFeatures(user.uid);
            appAlert(`Study statistics reset successfully. ${completedSessions.length} timer sessions and ${roomSessionsSnapshot.size} Study Sessions cleared.`);
        } catch (error) {
            console.error("Could not reset study statistics:", error);
            appAlert(`Could not reset study statistics: ${error.message || error}`);
        } finally {
            resetStudyStatsBtn.disabled = false;
            resetStudyStatsBtn.textContent = originalText;
        }
    });
}

/* All displayed totals derive from the same completed Firestore records. */
let studyStatsDayInterval = null;
let studyStatsDayUid = null;
let studyStatsCurrentDay = null;

function ensureStudyStatsDayRefresh(uid, timeZone) {
    if (studyStatsDayUid === uid && studyStatsDayInterval) return;
    if (studyStatsDayInterval) clearInterval(studyStatsDayInterval);
    studyStatsDayUid = uid;
    studyStatsCurrentDay = getStudyDayKey(Date.now(), timeZone);
    studyStatsDayInterval = setInterval(() => {
        if (auth.currentUser?.uid !== uid) return;
        const day = getStudyDayKey(Date.now(), timeZone);
        if (day === studyStatsCurrentDay) return;
        studyStatsCurrentDay = day;
        loadStudyStats(uid);
    }, 60000);
}

/* One live listener per (collection, member), shared by everything that needs that member's study data.
   Firestore bills the whole result once when it attaches, then only the documents that change,
   so statistics refreshes and challenges stop re-reading every session the member ever studied. */
const liveStudyQueries = new Map();

function liveStudyQuery(name, uid) {
    return liveQuery(`${name}/${uid}`, () => query(collection(db, name), where("uid", "==", uid)));
}

function liveQuery(key, makeQuery) {
    let entry = liveStudyQueries.get(key);
    if (entry) return entry;
    entry = { snapshot: null, callbacks: new Set() };
    liveStudyQueries.set(key, entry);
    entry.ready = new Promise((resolve, reject) => {
        entry.unsubscribe = onSnapshot(makeQuery(), snapshot => {
            entry.snapshot = snapshot;
            resolve();
            entry.callbacks.forEach(callback => callback());
        }, error => {
            console.error(`Live listener ${key} failed:`, error);
            liveStudyQueries.delete(key); // the next request attaches a fresh listener
            reject(error);
        });
    });
    entry.ready.catch(() => {});
    return entry;
}

async function getLiveDocs(key, makeQuery) {
    const entry = liveQuery(key, makeQuery);
    await entry.ready;
    return entry.snapshot;
}

/* Accepted friendships, shared by the Friends page and Study Rooms. field: "senderUid" | "recipientUid" */
function getAcceptedFriendRequests(field, uid) {
    return getLiveDocs(`friends/${field}/${uid}`,
        () => query(collection(db, "friendRequests"), where(field, "==", uid), where("status", "==", "accepted")));
}

const friendProfileCache = new Map(); // uid -> { at, promise }
const FRIEND_PROFILE_CACHE_MS = 5 * 60 * 1000;

function getFriendProfile(uid) {
    const cached = friendProfileCache.get(uid);
    if (cached && Date.now() - cached.at < FRIEND_PROFILE_CACHE_MS) return cached.promise;
    const promise = getDoc(doc(db, "publicProfiles", uid));
    friendProfileCache.set(uid, { at: Date.now(), promise });
    promise.catch(() => friendProfileCache.delete(uid));
    return promise;
}

async function getLiveStudyDocs(name, uid) {
    const entry = liveStudyQuery(name, uid);
    await entry.ready;
    return entry.snapshot;
}

function subscribeLiveStudyDocs(name, uid, callback) {
    const entry = liveStudyQuery(name, uid);
    entry.callbacks.add(callback);
    if (entry.snapshot) callback();
    return () => entry.callbacks.delete(callback);
}

function stopLiveStudyQueries() {
    liveStudyQueries.forEach(entry => entry.unsubscribe?.());
    liveStudyQueries.clear();
    friendProfileCache.clear();
}

async function fetchStudyRecords(uid) {
    const [sessionsSnapshot, roomSessionsSnapshot] = await Promise.all([
        runFirestoreOperation("query studySessions for the signed-in user's study statistics", () =>
            getLiveStudyDocs("studySessions", uid)),
        runFirestoreOperation("query studyRoomCompletions for the signed-in user's study statistics", () =>
            getLiveStudyDocs("studyRoomCompletions", uid))
    ]);
    return normalizeStudyRecords(sessionsSnapshot.docs, roomSessionsSnapshot.docs, uid);
}

function renderStudySessionHistory(container, records, timeZone, penalties = []) {
    if (!container) return;
    container.replaceChildren();

    const historyItems = [
        ...records.map(record => ({
            type: "session",
            timestamp: Number(record.endedAtMillis) || 0,
            record
        })),
        ...penalties.map(penalty => {
            const data = penalty.data || penalty;
            const createdAt = data.createdAt;
            const timestamp = typeof createdAt?.toMillis === "function"
                ? createdAt.toMillis()
                : (createdAt instanceof Date ? createdAt.getTime() : Date.parse(createdAt || ""));
            return {
                type: "penalty",
                timestamp: Number.isFinite(timestamp) ? timestamp : 0,
                data
            };
        })
    ].sort((a, b) => b.timestamp - a.timestamp);

    if (!historyItems.length) {
        container.textContent = "No completed study sessions yet.";
        return;
    }

    historyItems.forEach(item => {
        const adjustmentType = item.data?.adjustmentType === "credit" ? "credit" : "deduction";
        const row = document.createElement("div");
        row.className = "study-history-row" + (item.type === "penalty" ? (adjustmentType === "credit" ? " is-credit" : " is-penalty") : "");

        const date = document.createElement("span");
        const duration = document.createElement("strong");

        if (item.type === "penalty") {
            const reason = String(item.data.reason || "Admin study-time adjustment").trim();
            const isCredit = adjustmentType === "credit";
            date.textContent = formatStudyDate(item.timestamp, timeZone) + (isCredit ? " · TIME ADDED — " : " · PENALTY — ") + reason;
            duration.textContent = (isCredit ? "+" : "−") + formatStudyDuration(Math.max(0, Math.floor(Number(item.data.durationSeconds) || 0)));
            duration.setAttribute("aria-label", isCredit ? "Study time added" : "Study time deducted");
            row.title = (isCredit ? "Study time added: " : "Study time deduction: ") + reason;
        } else {
            date.textContent = formatStudyDate(item.record.endedAtMillis, timeZone);
            duration.textContent = formatStudyDuration(item.record.durationSeconds);
        }

        row.append(date, duration);
        container.append(row);
    });
}

async function loadStudyStats(uid) {
    if (auth.currentUser?.uid !== uid) return null;
    try {
        const [records, adjustmentsSnapshot] = await Promise.all([
            fetchStudyRecords(uid),
            runFirestoreOperation("load recent study-time adjustments", () =>
                getLiveStudyDocs("studyPenalties", uid))
        ]);
        if (auth.currentUser?.uid !== uid) return null;
        const timeZone = currentProfile?.studyTimeZone || getLocalStudyTimeZone();
        ensureStudyStatsDayRefresh(uid, timeZone);
        const stats = calculateStudyStatistics(records, timeZone);
        const penaltySeconds = Math.max(0, Math.floor(Number(currentProfile?.studyTimePenaltySeconds) || 0));
        const creditSeconds = Math.max(0, Math.floor(Number(currentProfile?.studyTimeCreditSeconds) || 0));
        stats.rawTotalSeconds = stats.totalSeconds;
        stats.penaltySeconds = penaltySeconds;
        stats.creditSeconds = creditSeconds;
        stats.totalSeconds = Math.max(0, stats.totalSeconds - penaltySeconds + creditSeconds);
        const statsError = document.getElementById("studyStatsError");
        if (statsError) {
            statsError.hidden = true;
            statsError.textContent = "";
        }
        const totalStudyTimeEl = document.getElementById("totalStudyTime");
        const completedSessionsEl = document.getElementById("completedSessions");

        if (totalStudyTimeEl) totalStudyTimeEl.textContent = formatStudyDuration(stats.totalSeconds);
        if (completedSessionsEl) completedSessionsEl.textContent = `${stats.completedSessions} completed sessions`;
        const values = {
            streakValue: stats.currentStreak,
            longestStreakValue: stats.longestStreak,
            studyDaysValue: stats.studyDays,
            profileStudyTime: formatStudyDuration(stats.totalSeconds),
            profileSessionCount: stats.completedSessions,
            profileCountdownTime: formatStudyDuration(stats.countdownSeconds),
            profileStopwatchTime: formatStudyDuration(stats.stopwatchSeconds),
            profileStudySessionTime: formatStudyDuration(stats.studyRoomSeconds),
            profileCurrentStreak: stats.currentStreak,
            profileLongestStreak: stats.longestStreak,
            profileStudyDays: stats.studyDays,
            profileTodayStudyTime: formatStudyDuration(stats.todaySeconds),
            profileWeekStudyTime: formatStudyDuration(stats.weeklySeconds)
        };
        Object.entries(values).forEach(([id, value]) => {
            const element = document.getElementById(id);
            if (element) element.textContent = String(value);
        });
        renderStudySessionHistory(
            document.getElementById("profileStudyHistory"),
            stats.records,
            timeZone,
            adjustmentsSnapshot.docs.slice(0, 25).map(item => ({ id: item.id, data: item.data() }))
        );
        return stats;
    } catch (error) {
        if (auth.currentUser?.uid !== uid) return null;
        console.error("Could not load study statistics:", {
            code: error.code || "unknown",
            message: error.message || String(error),
            error
        });
        const errorCode = error.code || "unknown-error";
        const statsError = document.getElementById("studyStatsError");
        if (statsError) {
            statsError.textContent = `Study statistics could not be loaded (${errorCode}). Check your connection or Firestore access and retry.`;
            statsError.hidden = false;
        }
        const history = document.getElementById("profileStudyHistory");
        if (history) history.textContent = `Study history is unavailable (${errorCode}).`;
        setTimerMessage(`Could not load study statistics (${errorCode}).`, true);
        return null;
    }
}


/* REAL-TIME SHARED STUDY ROOMS */
let studyRoomUnsubscribe = null;
let studyInviteUnsubscribe = null;
let activeStudyRoomUnsubscribe = null;
let activeStudyRoomRemovalUnsubscribe = null;
let studyRoomChatUnsubscribe = null;
let studySessionFilter = "all";
let studyRoomChatSending = false;
let studyRoomStatsUnsubscribe = null;
let studySessionStatsUnsubscribe = null;
let studyPenaltyStatsUnsubscribe = null;
let studyStatsRefreshTimer = null;
// Several listeners (sessions, room completions, penalties, own profile) all want fresh statistics right after
// login, and each refresh re-reads every session the member ever studied. Funnel them into ONE delayed refresh.
function queueStudyStatsRefresh(uid, delay = 800) {
    if (auth.currentUser?.uid !== uid) return;
    if (studyStatsRefreshTimer) clearTimeout(studyStatsRefreshTimer);
    studyStatsRefreshTimer = setTimeout(() => {
        studyStatsRefreshTimer = null;
        if (auth.currentUser?.uid === uid) loadStudyStats(uid);
    }, delay);
}
let activeStudyRoomId = null;
let activeStudyRoomData = null;
let studyRoomTicker = null;
let activeStudyRoomProfiles = new Map();
let studyRoomProfileLoads = new Set();
let studyRoomActionPending = false;
let endingStudyRoom = false;
let activeStudyRoomNotice = "";
let studyFriendsCache = [];

function studyFormatClock(totalSeconds) {
    const seconds = Math.max(0, Math.floor(totalSeconds || 0));
    const h = String(Math.floor(seconds / 3600)).padStart(2, "0");
    const m = String(Math.floor((seconds % 3600) / 60)).padStart(2, "0");
    const sec = String(seconds % 60).padStart(2, "0");
    return `${h}:${m}:${sec}`;
}
function studyRoomTimestampMillis(value) {
    if (!value) return 0;
    if (typeof value.toMillis === "function") return value.toMillis();
    if (typeof value.toDate === "function") return value.toDate().getTime();
    const parsed = new Date(value).getTime();
    return Number.isFinite(parsed) ? parsed : 0;
}
function studyRoomRemaining(room) {
    // Firestore serverTimestamp can briefly be unresolved in a local snapshot.
    // Never interpret a missing start timestamp as an already-finished session.
    const started = studyRoomTimestampMillis(room?.startedAt);
    if (!started) return null;
    const now = Date.now();
    if (room.mode === "stopwatch") return Math.max(0, Math.floor((now - started) / 1000));
    const configuredEnd = studyRoomTimestampMillis(room.targetEndAt);
    const end = configuredEnd || (room.mode === "countdown" ? started + (Number(room.durationSeconds) || 0) * 1000 : 0);
    if (!end) return null;
    return Math.max(0, Math.ceil((end - now) / 1000));
}
function studyRoomElapsedSeconds(room, endAt) {
    const started = studyRoomTimestampMillis(room?.startedAt);
    let ended = studyRoomTimestampMillis(endAt);
    if (!started || !ended) return 0;
    if (room.mode === "countdown") ended = Math.min(ended, started + (Number(room.durationSeconds) || 0) * 1000);
    if (room.mode === "until" && room.targetEndAt && typeof room.targetEndAt === "object") {
        const targetEnd = studyRoomTimestampMillis(room.targetEndAt);
        if (targetEnd) ended = Math.min(ended, targetEnd);
    }
    return Math.max(0, Math.floor((ended - started) / 1000));
}
function studyRoomErrorMessage(error, action) {
    const messages = {
        "permission-denied": `You are not allowed to ${action} this Study Session.`,
        "not-found": "This Study Session no longer exists.",
        "failed-precondition": "This Study Session has changed. Refresh it and try again.",
        unavailable: "Could not reach Firebase. Your session is unchanged; check your connection and retry.",
        "invalid-argument": "The Study Session data was invalid. Refresh and try again.",
        aborted: "Another participant changed the session at the same time. Refresh and retry.",
        internal: "Firebase could not complete the request. The session remains stopped where applicable; retry once connected."
    };
    return messages[error?.code] || `Could not ${action} the Study Session. Please retry.`;
}
function studyRoomActionError(error, action) {
    return error?.code ? studyRoomErrorMessage(error, action) : error?.message || studyRoomErrorMessage(error, action);
}
async function loadStudyFriends(uid) {
    const select = document.getElementById("studyRoomFriends");
    if (!select) return;
    try {
        const [a, b] = await Promise.all([
            runFirestoreOperation("query accepted friendRequests sent by the current user for Study Rooms", () =>
                getAcceptedFriendRequests("senderUid", uid)),
            runFirestoreOperation("query accepted friendRequests received by the current user for Study Rooms", () =>
                getAcceptedFriendRequests("recipientUid", uid))
        ]);
        const ids = [...new Set([...a.docs, ...b.docs].map(d => d.data().senderUid === uid ? d.data().recipientUid : d.data().senderUid))];
        const profiles = await Promise.all(ids.map(getFriendProfile));
        studyFriendsCache = profiles.filter(x => x.exists()).map(x => ({ uid: x.id, ...x.data() }));
        const addSelect = document.getElementById("studyRoomAddFriends");
        [select, addSelect].filter(Boolean).forEach(target => target.replaceChildren());
        if (!studyFriendsCache.length) {
            [select, addSelect].filter(Boolean).forEach(target => {
                const option=document.createElement("option"); option.disabled=true;
                option.textContent="Add friends first to invite them"; target.append(option);
            });
            return;
        }
        studyFriendsCache.forEach(friend => {
            [select, addSelect].filter(Boolean).forEach(target => {
                const option=document.createElement("option");
                option.value=friend.uid;
                option.textContent=`${friend.username || "Friend"} (@${friend.username || "member"})`;
                target.append(option);
            });
        });
    } catch (error) { console.error("Study friends load failed", error); select.innerHTML="<option disabled>Could not load friends</option>"; }
}

function initStudySessionFilters() {
    const filters = document.getElementById("studySessionFilters");
    if (!filters || filters.dataset.bound === "true") return;
    filters.dataset.bound = "true";
    filters.addEventListener("click", event => {
        const button = event.target.closest("[data-study-filter]");
        if (!button) return;
        studySessionFilter = button.dataset.studyFilter || "all";
        filters.querySelectorAll("[data-study-filter]").forEach(item => item.classList.toggle("active", item === button));
        applyStudySessionFilter();
    });
}
function applyStudySessionFilter() {
    const roomRows = [...document.querySelectorAll("#myStudyRoomsList .study-room-row")];
    const inviteRows = [...document.querySelectorAll("#studyInvitesList .study-invite-row")];
    roomRows.forEach(row => {
        row.hidden = studySessionFilter === "invited" ||
            (studySessionFilter === "active" && row.dataset.studyStatus !== "active") ||
            (studySessionFilter === "ended" && !["completed","cancelled"].includes(row.dataset.studyStatus));
    });
    inviteRows.forEach(row => { row.hidden = studySessionFilter !== "all" && studySessionFilter !== "invited"; });
    const counts = {
        all: roomRows.length + inviteRows.length,
        active: roomRows.filter(row => row.dataset.studyStatus === "active").length,
        ended: roomRows.filter(row => ["completed","cancelled"].includes(row.dataset.studyStatus)).length,
        invited: inviteRows.length
    };
    Object.entries({all:"studyFilterAllCount",active:"studyFilterActiveCount",ended:"studyFilterEndedCount",invited:"studyFilterInvitedCount"}).forEach(([key,id]) => {
        const element = document.getElementById(id);
        if (element) element.textContent = String(counts[key]);
    });
}

/* Finished sessions the member removed from their own list. The room stays for everyone else and
   the saved study time (studyRoomCompletions) is untouched. Kept in Firestore so it follows the
   account, with a localStorage copy in case the write is refused or offline. */
let hiddenStudyRoomIds = new Set();
const hiddenStudyRoomsKey = uid => `fantzawya.hiddenStudyRooms.${uid}`;

async function loadHiddenStudyRooms(uid) {
    let local = [];
    try { local = JSON.parse(localStorage.getItem(hiddenStudyRoomsKey(uid))) || []; } catch {}
    hiddenStudyRoomIds = new Set(local);
    try {
        const snapshot = await getDoc(doc(db, "users", uid, "studySettings", "hiddenRooms"));
        (snapshot.data()?.roomIds || []).forEach(id => hiddenStudyRoomIds.add(id));
    } catch (error) {
        console.warn("Could not load removed Study Sessions:", error?.code || error);
    }
}

async function hideStudyRoom(uid, roomId) {
    hiddenStudyRoomIds.add(roomId);
    try { localStorage.setItem(hiddenStudyRoomsKey(uid), JSON.stringify([...hiddenStudyRoomIds])); } catch {}
    try {
        await setDoc(doc(db, "users", uid, "studySettings", "hiddenRooms"), { roomIds: arrayUnion(roomId) }, { merge: true });
    } catch (error) {
        console.warn("Removed on this device only:", error?.code || error);
    }
}

function showEmptyStudyRoomList(list) {
    if (!list.querySelector(".study-room-row")) list.textContent = "No study rooms yet. Create one or accept an invitation.";
}

async function initStudyRooms(uid) {
    initStudySessionFilters();
    if (auth.currentUser?.uid !== uid) return;
    await loadStudyFriends(uid);
    if (auth.currentUser?.uid !== uid) return;
    if (studyRoomUnsubscribe) studyRoomUnsubscribe();
    if (studyInviteUnsubscribe) studyInviteUnsubscribe();
    if (studyRoomStatsUnsubscribe) studyRoomStatsUnsubscribe();
    if (studySessionStatsUnsubscribe) studySessionStatsUnsubscribe();
    if (studyPenaltyStatsUnsubscribe) studyPenaltyStatsUnsubscribe();
    const refreshStudyStats = () => queueStudyStatsRefresh(uid);
    studyRoomStatsUnsubscribe = subscribeLiveStudyDocs("studyRoomCompletions", uid, refreshStudyStats);
    studySessionStatsUnsubscribe = subscribeLiveStudyDocs("studySessions", uid, refreshStudyStats);
    studyPenaltyStatsUnsubscribe = subscribeLiveStudyDocs("studyPenalties", uid, refreshStudyStats);
    await loadHiddenStudyRooms(uid);
    if (auth.currentUser?.uid !== uid) return;
    studyRoomUnsubscribe = onSnapshot(query(collection(db, "studyRooms"), where("memberUids", "array-contains", uid)), snap => {
        if (auth.currentUser?.uid !== uid) return;
        const list = document.getElementById("myStudyRoomsList");
        if (!list) return;
        list.replaceChildren();
        if (snap.empty) {
            list.textContent = "No study rooms yet. Create one or accept an invitation.";
            return;
        }
        snap.docs.sort((a, b) => (b.data().createdAt?.seconds || 0) - (a.data().createdAt?.seconds || 0)).forEach(item => {
            const data = item.data();
            if (data.status === "completed" && (data.memberUids || []).includes(uid)) {
                saveStudyRoomCompletion(item.id).catch(error => {
                    console.error("Could not save Study Session completion:", error);
                });
            }
            // Checked after the save above, so a removed session still gets its time recorded if it can be.
            if (hiddenStudyRoomIds.has(item.id) && ["completed", "cancelled"].includes(data.status)) return;
            const row = document.createElement("div");
            row.className = "study-room-row";
            row.dataset.studyStatus = data.status || "waiting"; row.dataset.roomId = item.id;
            row.tabIndex = 0;
            const info = document.createElement("span");
            info.className = "study-room-row-info";
            const name = document.createElement("strong");
            name.textContent = data.name || "Study room";
            const meta = document.createElement("small");
            const endMillis = studyRoomTimestampMillis(data.endedAt || data.targetEndAt);
            const endsLabel = endMillis ? new Date(endMillis).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }) : data.mode === "stopwatch" ? "No fixed end" : "Not started";
            meta.textContent = `${(data.memberUids || []).length} participant(s) • ${data.status === "active" ? "Session live" : data.status === "ending" ? "Session ending" : data.status === "completed" ? "Finished" : data.status === "cancelled" ? "Cancelled" : "Waiting to start"} • ENDS: ${endsLabel}`;
            info.append(name, meta);
            const status = document.createElement("span");
            status.className = `study-room-pill ${data.status || "waiting"}`;
            status.textContent = data.status === "active" ? "LIVE" : data.status === "ending" ? "ENDING" : data.status === "completed" ? "DONE" : data.status === "cancelled" ? "CANCELLED" : "WAITING";
            row.append(info, status);
            row.addEventListener("click", event => {
                if (!event.target.closest(".study-room-list-actions")) openStudyRoom(item.id);
            });
            row.addEventListener("keydown", event => {
                if ((event.key === "Enter" || event.key === " ") && !event.target.closest(".study-room-list-actions")) {
                    event.preventDefault();
                    openStudyRoom(item.id);
                }
            });

            const actions = document.createElement("div");
            actions.className = "study-room-list-actions";
            if (data.status === "completed" && data.ownerUid === uid) {
                const deleteButton = document.createElement("button");
                deleteButton.type = "button";
                deleteButton.className = "mini-action danger-action";
                deleteButton.textContent = "DELETE";
                deleteButton.addEventListener("click", async event => {
                    event.stopPropagation();
                    if (!await appConfirm("Delete this completed study room? Study statistics already saved will be kept.")) return;
                    try {
                        await deleteDoc(doc(db, "studyRooms", item.id));
                        if (activeStudyRoomId === item.id) closeActiveStudyRoom();
                    } catch (error) {
                        showAppPopup(`Could not delete room: ${error.message || error.code}`, { error: true });
                    }
                });
                actions.append(deleteButton);
            } else if (["completed", "cancelled"].includes(data.status)) {
                // Not the owner: remove it from this member's list only.
                const removeButton = document.createElement("button");
                removeButton.type = "button";
                removeButton.className = "mini-action danger-action";
                removeButton.textContent = "DELETE";
                removeButton.addEventListener("click", async event => {
                    event.stopPropagation();
                    if (!await appConfirm("Delete this session from your list? Your study time will be kept.")) return;
                    removeButton.disabled = true;
                    try {
                        // Make sure the time is saved before the session disappears from the list.
                        // Hiding deletes no data, so a refused save must not block it.
                        if (data.status === "completed") await saveStudyRoomCompletion(item.id)
                            .catch(error => console.warn("Study time could not be saved:", error?.code || error));
                        await hideStudyRoom(uid, item.id);
                        if (activeStudyRoomId === item.id) closeActiveStudyRoom();
                        row.remove();
                        showEmptyStudyRoomList(list);
                        applyStudySessionFilter();
                    } catch (error) {
                        removeButton.disabled = false;
                        showAppPopup(`Could not delete session: ${error.message || error.code}`, { error: true });
                    }
                });
                actions.append(removeButton);
            } else if (["waiting", "active"].includes(data.status)) {
                const leaveButton = document.createElement("button");
                leaveButton.type = "button";
                leaveButton.className = "mini-action";
                leaveButton.textContent = "LEAVE";
                leaveButton.addEventListener("click", event => {
                    event.stopPropagation();
                    leaveStudyRoom(item.id, leaveButton);
                });
                actions.append(leaveButton);
            }
            row.append(actions);
            list.append(row);
        });
        showEmptyStudyRoomList(list);
        applyStudySessionFilter();
        const firstRoomId = list.querySelector(".study-room-row")?.dataset.roomId;
        if (!activeStudyRoomId && firstRoomId) openStudyRoom(firstRoomId);
    }, error => {
        if (auth.currentUser?.uid !== uid) return;
        console.error("Study room list sync failed:", error);
        document.getElementById("myStudyRoomsList").textContent = `Could not load rooms (${error.code || "error"}).`;
    });
    studyInviteUnsubscribe = onSnapshot(query(collection(db, "studyRoomInvites"), where("recipientUid", "==", uid), where("status", "==", "pending")), snap => {
        if (auth.currentUser?.uid !== uid) return;
        const list = document.getElementById("studyInvitesList");
        const count = document.getElementById("studyInviteCount");
        if (!list) return;
        count.textContent = String(snap.size);
        list.replaceChildren();
        if (snap.empty) {
            list.textContent = "No new study invitations.";
            return;
        }
        snap.forEach(item => {
            const data = item.data();
            const row = document.createElement("div");
            row.className = "study-invite-row";
            row.dataset.studyStatus = "invited";
            const details = document.createElement("div");
            const title = document.createElement("strong");
            title.textContent = `${data.senderUsername || "A friend"} invited you`;
            const subtitle = document.createElement("small");
            subtitle.textContent = `${data.roomName || "Study room"} • ${data.mode || "stopwatch"}`;
            details.append(title, subtitle);
            const actions = document.createElement("div");
            actions.className = "study-invite-actions";
            const accept = document.createElement("button");
            accept.className = "mini-action accept";
            accept.textContent = "JOIN";
            accept.addEventListener("click", () => respondStudyInvite(item.id, data.roomId, true));
            const decline = document.createElement("button");
            decline.className = "mini-action";
            decline.textContent = "DECLINE";
            decline.addEventListener("click", () => respondStudyInvite(item.id, data.roomId, false));
            actions.append(accept, decline);
            row.append(details, actions);
            list.append(row);
        });
        applyStudySessionFilter();
    }, error => {
        if (auth.currentUser?.uid !== uid) return;
        console.error("Study invitation listener failed:", error);
        document.getElementById("studyInvitesList").textContent = `Could not load invitations (${error.code || "error"}).`;
    });
}
const studyModeSelect=document.getElementById("studyRoomMode");
if(studyModeSelect) studyModeSelect.addEventListener("change",()=>{document.getElementById("studyCountdownFields").hidden=studyModeSelect.value!=="countdown";document.getElementById("studyUntilFields").hidden=studyModeSelect.value!=="until";});
const createStudyRoomBtn=document.getElementById("createStudyRoomBtn");
if(createStudyRoomBtn) createStudyRoomBtn.addEventListener("click",createStudyRoom);

const studyRoomSendInvitesBtn = document.getElementById("studyRoomSendInvitesBtn");
if (studyRoomSendInvitesBtn) {
    studyRoomSendInvitesBtn.addEventListener("click", sendMoreStudyRoomInvites);
}

async function sendMoreStudyRoomInvites() {
    const room = activeStudyRoomData;
    const uid = auth.currentUser?.uid;
    const select = document.getElementById("studyRoomAddFriends");
    const status = document.getElementById("studyRoomInviteStatus");
    const button = studyRoomSendInvitesBtn;

    if (!uid || !room || room.ownerUid !== uid) {
        status.textContent = "Only the session host can send invitations.";
        return;
    }
    if (!["waiting", "active"].includes(room.status)) {
        status.textContent = "This session is no longer accepting invitations.";
        return;
    }

    const selectedUids = [...select.selectedOptions]
        .map(option => option.value)
        .filter(friendUid => friendUid && friendUid !== uid && !(room.memberUids || []).includes(friendUid));

    if (!selectedUids.length) {
        status.textContent = "Choose at least one friend who is not already in the session.";
        return;
    }

    button.disabled = true;
    status.textContent = "Sending invitations...";
    let sent = 0;
    let skipped = 0;

    try {
        for (const friendUid of selectedUids) {
            const inviteRef = doc(db, "studyRoomInvites", `${activeStudyRoomId}_${friendUid}`);

            // Create a new invite or refresh an existing pending/declined invite.
            // Do not read a missing invite first: Firestore rules cannot authorize
            // a read based on senderUid/recipientUid when the document does not exist.
            await setDoc(inviteRef, {
                roomId: activeStudyRoomId,
                roomName: room.name || "Study Session",
                mode: room.mode || "stopwatch",
                senderUid: uid,
                senderUsername: currentProfile?.username || "Member",
                recipientUid: friendUid,
                status: "pending",
                createdAt: serverTimestamp()
            }, { merge: true });
            sent++;
        }

        select.selectedIndex = -1;
        status.textContent = `${sent} invitation(s) sent${skipped ? ` • ${skipped} already invited or previously responded` : ""}.`;
    } catch (error) {
        console.error("Additional Study Session invitations failed:", error);
        status.textContent = `Could not send invitations: ${error.message || error.code || "Unknown error"}`;
    } finally {
        button.disabled = false;
    }
}
async function createStudyRoom(){
    if (studySessionsDisabled) { showAppPopup(studySessionsDisabledMessage, { error: true }); return; }
    const user=auth.currentUser, status=document.getElementById("studyRoomCreateStatus"), btn=createStudyRoomBtn;
    const name=document.getElementById("studyRoomName").value.trim() || "Group Study Session";
    const mode=document.getElementById("studyRoomMode").value;
    const selected=[...document.getElementById("studyRoomFriends").selectedOptions].map(o=>o.value).filter(Boolean);
    let durationSeconds=0,targetEndAt=null;
    if(mode==="countdown"){durationSeconds=Math.min(86400,Math.max(60,Number(document.getElementById("studyRoomMinutes").value||0)*60));if(!durationSeconds){status.textContent="Enter a valid duration.";return;}}
    if(mode==="until"){const value=document.getElementById("studyRoomEndAt").value, endAt=new Date(value);if(!value||endAt<=new Date()){status.textContent="Choose an end time in the future.";return;}if(endAt.getTime()>Date.now()+7*24*60*60*1000){status.textContent="Choose an end time within the next 7 days.";return;}targetEndAt=Timestamp.fromDate(endAt);}
    btn.disabled=true; status.textContent="Creating your room...";
    try{
        const roomRef=doc(collection(db,"studyRooms"));
        const room={name,ownerUid:user.uid,createdByUid:user.uid,ownerUsername:currentProfile?.username||"Member",memberUids:[user.uid],mode,durationSeconds,targetEndAt,status:"waiting",createdAt:serverTimestamp(),startedAt:null,endedAt:null};
        await setDoc(roomRef,room);
        const inviteWrites=selected.map(friendUid=>{const friend=studyFriendsCache.find(f=>f.uid===friendUid);return setDoc(doc(db,"studyRoomInvites",`${roomRef.id}_${friendUid}`),{roomId:roomRef.id,roomName:name,mode,senderUid:user.uid,senderUsername:currentProfile?.username||"Member",recipientUid:friendUid,status:"pending",createdAt:serverTimestamp()});});
        await Promise.all(inviteWrites);
        document.getElementById("studyRoomName").value="";status.textContent=`Room created${selected.length?` and ${selected.length} invitation(s) sent`:""}.`;await openStudyRoom(roomRef.id);
    }catch(error){console.error(error);status.textContent=`Could not create room: ${error.message||error.code}`;}
    finally{btn.disabled=false;}
}

async function respondStudyInvite(inviteId, roomId, accept, button = null) {
    if (accept && studySessionsDisabled) { showAppPopup(studySessionsDisabledMessage, { error: true }); return; }
    const originalText = button?.textContent;

    if (accept && button) {
        button.disabled = true;
        button.textContent = "JOINING...";
    }

    try {
        const uid = auth.currentUser?.uid;
        if (!uid) throw new Error("Please sign in first.");

        const inviteRef = doc(db, "studyRoomInvites", inviteId);
        const roomRef = doc(db, "studyRooms", roomId);

        if (accept) {
            // Firestore may temporarily return RESOURCE_EXHAUSTED during a short
            // quota/rate-limit spike. Retry only transient failures with backoff.
            let joinAttempt = 0;
            while (true) {
              try {
                await runTransaction(db, async (transaction) => {
                // Read both documents before writing.
                const [inviteSnapshot, roomSnapshot] = await Promise.all([
                    transaction.get(inviteRef),
                    transaction.get(roomRef)
                ]);

                if (!inviteSnapshot.exists()) {
                    throw new Error("This invitation no longer exists.");
                }

                if (!roomSnapshot.exists()) {
                    throw new Error("This Study Session no longer exists.");
                }

                const invite = inviteSnapshot.data();
                const room = roomSnapshot.data();
                const members = Array.isArray(room.memberUids)
                    ? room.memberUids
                    : [];
                const kickedUids = Array.isArray(room.kickedUids)
                    ? room.kickedUids
                    : [];

                if (
                    invite.roomId !== roomId ||
                    invite.recipientUid !== uid ||
                    invite.senderUid !== room.ownerUid ||
                    invite.status !== "pending" ||
                    inviteId !== `${roomId}_${uid}`
                ) {
                    throw new Error("This invitation is no longer available.");
                }

                if (!["waiting", "active"].includes(room.status)) {
                    throw new Error("This Study Session is no longer accepting participants.");
                }

                if (kickedUids.includes(uid)) {
                    throw new Error(
                        "The host removed you from this session."
                    );
                }

                if (members.includes(uid)) {
                    throw new Error("You are already in this session.");
                }

                if (
                    !members.length ||
                    !members.includes(room.ownerUid) ||
                    members.length >= 100 ||
                    members.some(memberUid => typeof memberUid !== "string")
                ) {
                    throw new Error(
                        "This Study Session cannot accept more participants."
                    );
                }

                // Add participant and accept invitation atomically.
                transaction.update(roomRef, {
                    memberUids: [...members, uid]
                });

                transaction.update(inviteRef, {
                    status: "accepted",
                    respondedAt: serverTimestamp()
                });
                });
                break;
              } catch (transactionError) {
                const retryable = ["resource-exhausted", "unavailable", "deadline-exceeded"]
                    .includes(transactionError?.code);
                if (!retryable || joinAttempt >= 2) throw transactionError;
                const delayMs = 1500 * (2 ** joinAttempt);
                joinAttempt++;
                console.warn(
                    `Study Session join temporarily failed (${transactionError.code}); retrying in ${delayMs}ms.`
                );
                await new Promise(resolve => setTimeout(resolve, delayMs));
              }
            }

            await openStudyRoom(roomId);

        } else {
            await updateDoc(inviteRef, {
                status: "declined",
                respondedAt: serverTimestamp()
            });
        }

    } catch (error) {
        console.error("Study Session invitation action failed:", error);

        const errorCode = error?.code ? ` [${error.code}]` : "";
        showAppPopup(
            `Could not ${accept ? "join" : "decline"} invitation:${errorCode} ${
                error?.message || "An unexpected error occurred."
            }`,
            { error: true }
        );

    } finally {
        if (button?.isConnected) {
            button.disabled = false;
            button.textContent = originalText;
        }
    }
}

async function openStudyRoom(roomId){
    if (studySessionsDisabled) { showAppPopup(studySessionsDisabledMessage, { error: true }); return; }
    const uid = auth.currentUser?.uid;
    if (!uid) return;
    if (activeStudyRoomUnsubscribe) activeStudyRoomUnsubscribe();
    if (activeStudyRoomRemovalUnsubscribe) activeStudyRoomRemovalUnsubscribe();
    stopStudyRoomTicker();
    activeStudyRoomId = roomId;
    activeStudyRoomData = null;
    activeStudyRoomProfiles = new Map();
    studyRoomProfileLoads = new Set();
    activeStudyRoomNotice = "";
    if (studyRoomChatUnsubscribe) studyRoomChatUnsubscribe();
    studyRoomChatUnsubscribe = null;
    const panel = document.getElementById("studyRoomLivePanel");
    panel.hidden = false;
    document.getElementById("studyLiveRoomTitle").textContent = "Loading room...";
    activeStudyRoomUnsubscribe = onSnapshot(doc(db, "studyRooms", roomId), snapshot => {
        if (activeStudyRoomId !== roomId || auth.currentUser?.uid !== uid) return;
        if (!snapshot.exists()) {
            closeActiveStudyRoom();
            return;
        }
        const previous = activeStudyRoomData;
        activeStudyRoomData = { id: snapshot.id, ...snapshot.data() };
        if (previous && (Number(activeStudyRoomData.participantEventRevision) || 0) >
            (Number(previous.participantEventRevision) || 0)) {
            activeStudyRoomNotice = activeStudyRoomData.lastParticipantEvent?.action === "kicked"
                ? "A participant was removed by the host."
                : "A participant left the Study Session.";
        }
        renderStudyRoom();
        if (activeStudyRoomData.status === "completed" && uid &&
            (activeStudyRoomData.memberUids || []).includes(uid)) {
            saveStudyRoomCompletion(roomId).catch(error => {
                console.error("Could not save Study Session completion:", error);
            });
        }
        if (previous && previous.status !== "completed" && activeStudyRoomData.status === "completed") {
            stopStudyRoomTicker();
            closeActiveStudyRoom();
            showPage("challenges");
            showAppPopup("The host ended the Study Session. Its final time and participant statistics have been saved.");
        }
    }, error => {
        console.error("Study Session sync failed:", error);
        if (activeStudyRoomId === roomId) {
            const notice = document.getElementById("studyLiveNotice");
            notice.textContent = "Could not sync this room. Check your connection and Firestore Rules.";
            notice.classList.add("error");
        }
    });

    if (uid) {
        studyRoomChatUnsubscribe = onSnapshot(query(
            collection(db, "studyRooms", roomId, "messages"),
            orderBy("createdAt", "asc")
        ), snapshot => {
            if (activeStudyRoomId !== roomId || auth.currentUser?.uid !== uid) return;
            renderStudyRoomChat(snapshot.docs);
        }, error => {
            console.error("Study Session chat sync failed:", error);
            const messages = document.getElementById("studyChatMessages");
            if (messages) messages.textContent = "Chat could not be loaded. Check your connection and Firestore Rules.";
        });
        activeStudyRoomRemovalUnsubscribe = onSnapshot(query(
            collection(db, "studyRoomRemovals"),
            where("roomId", "==", roomId),
            where("uid", "==", uid)
        ), snapshot => {
            const removal = snapshot.docs.find(item => item.data().type === "kicked");
            if (!removal || activeStudyRoomId !== roomId) return;
            const roomName = removal.data().roomName || "this Study Session";
            closeActiveStudyRoom();
            showPage("challenges");
            showAppPopup(`The host removed you from “${roomName}”. You no longer have access to this active session.`);
        }, error => console.error("Study Session removal notice sync failed:", error));
    }
}

function stopStudyRoomTicker() {
    if (studyRoomTicker) clearInterval(studyRoomTicker);
    studyRoomTicker = null;
}

function syncStudyRoomTicker() {
    if (endingStudyRoom) {
        stopStudyRoomTicker();
        return;
    }
    if (activeStudyRoomData?.status === "active") {
        if (!studyRoomTicker) studyRoomTicker = setInterval(tickStudyRoom, 1000);
        tickStudyRoom();
    } else {
        stopStudyRoomTicker();
        tickStudyRoom();
    }
}

function loadStudyRoomParticipantProfiles(room) {
    (room.memberUids || []).forEach(uid => {
        if (activeStudyRoomProfiles.has(uid) || studyRoomProfileLoads.has(uid)) return;
        studyRoomProfileLoads.add(uid);
        getDoc(doc(db, "publicProfiles", uid)).then(snapshot => {
            activeStudyRoomProfiles.set(uid, snapshot.exists() ? snapshot.data() : {});
            if (activeStudyRoomId === room.id && activeStudyRoomData) renderStudyRoom();
        }).catch(error => {
            console.error("Could not load Study Session participant profile:", error);
            activeStudyRoomProfiles.set(uid, {});
            if (activeStudyRoomId === room.id && activeStudyRoomData) renderStudyRoom();
        }).finally(() => studyRoomProfileLoads.delete(uid));
    });
}

function renderStudyRoom(){
    const room = activeStudyRoomData;
    if (!room) return;
    const uid = auth.currentUser?.uid;
    const isHost = room.ownerUid === uid;
    const members = room.memberUids || [];
    document.getElementById("studyLiveRoomTitle").textContent = room.name || "Study Session";
    document.getElementById("studyLiveRoomMembers").textContent = `${members.length} participant(s) • Hosted by ${room.ownerUsername || "Member"}`;
    document.getElementById("studyLiveStatus").textContent = room.status === "active"
        ? "LIVE" : room.status === "ending" ? "ENDING" : room.status === "completed" ? "COMPLETED" : room.status === "cancelled" ? "CANCELLED" : "WAITING";
    document.getElementById("studyLiveModeLabel").textContent = room.mode === "stopwatch"
        ? "STOPWATCH" : room.mode === "until" ? "UNTIL END TIME" : "COUNTDOWN";
    const invitePanel = document.getElementById("studyRoomInviteMore");
    if (invitePanel) invitePanel.hidden = !isHost || !["waiting", "active"].includes(room.status);
    const addFriendsSelect = document.getElementById("studyRoomAddFriends");
    if (addFriendsSelect) {
        const already = new Set(members);
        [...addFriendsSelect.options].forEach(option => { option.disabled = already.has(option.value); });
    }
    document.getElementById("studyHostControls").hidden = !isHost;
    document.getElementById("studyHostStartBtn").hidden = !isHost || room.status !== "waiting";
    document.getElementById("studyHostStopBtn").hidden = !isHost || !["active", "ending"].includes(room.status);
    document.getElementById("studyHostStartBtn").disabled = studyRoomActionPending;
    document.getElementById("studyHostStopBtn").disabled = studyRoomActionPending;
    if (!studyRoomActionPending) {
        document.getElementById("studyHostStartBtn").innerHTML = '<i class="fas fa-play"></i> START SESSION';
        if (!endingStudyRoom) document.getElementById("studyHostStopBtn").innerHTML = room.status === "ending"
            ? '<i class="fas fa-rotate"></i> RETRY SAVE' : '<i class="fas fa-stop"></i> END SESSION';
    }
    const leaveButton = document.getElementById("studyLeaveRoomBtn");
    leaveButton.hidden = ["ending", "completed", "cancelled"].includes(room.status);
    leaveButton.disabled = studyRoomActionPending;
    const deleteButton = document.getElementById("studyDeleteRoomBtn");
    deleteButton.hidden = !(isHost && room.status === "completed");
    const notice = document.getElementById("studyLiveNotice");
    notice.classList.remove("error");
    notice.textContent = activeStudyRoomNotice || (room.status === "ending"
        ? isHost ? "The timer is stopped. Retry saving the final time if needed." : "The host stopped the timer and is saving its final time."
        : isHost ? "You are the host. Only you can start or end this shared timer." : "The host controls the timer. Your clock stays synchronized with the room.");

    loadStudyRoomParticipantProfiles(room);
    const participants = document.getElementById("studyLiveParticipants");
    participants.replaceChildren();
    members.forEach(memberUid => {
        const row = document.createElement("div");
        row.className = "study-participant-row";
        const chip = document.createElement("span");
        chip.className = "study-participant-chip";
        const profile = activeStudyRoomProfiles.get(memberUid) || {};
        const name = memberUid === room.ownerUid
            ? room.ownerUsername || profile.username || "Host"
            : memberUid === uid ? currentProfile?.username || "You" : profile.username || `Member ${memberUid.slice(0, 6)}`;
        chip.textContent = `${name}${memberUid === room.ownerUid ? " · HOST" : memberUid === uid ? " · YOU" : ""}`;
        row.append(chip);
        if (isHost && memberUid !== uid && ["waiting", "active"].includes(room.status)) {
            const kickButton = document.createElement("button");
            kickButton.type = "button";
            kickButton.className = "mini-action danger-action";
            kickButton.textContent = studyRoomActionPending ? "REMOVING..." : "REMOVE";
            kickButton.disabled = studyRoomActionPending;
            kickButton.setAttribute("aria-label", `Remove ${name} from the Study Session`);
            kickButton.addEventListener("click", () => kickStudyRoomParticipant(memberUid, name, kickButton));
            row.append(kickButton);
        }
        participants.append(row);
    });
    syncStudyRoomTicker();
}

function renderStudyRoomChat(docs) {
    const container = document.getElementById("studyChatMessages");
    if (!container) return;
    container.replaceChildren();
    if (!docs.length) {
        const empty = document.createElement("p");
        empty.className = "study-chat-empty";
        empty.textContent = "Say hello and start planning your study session.";
        container.append(empty);
        return;
    }
    docs.forEach(snapshot => {
        const data = snapshot.data();
        const bubble = document.createElement("article");
        bubble.className = "study-chat-message" + (data.senderUid === auth.currentUser?.uid ? " mine" : "");
        const sender = document.createElement("strong");
        sender.textContent = data.senderUid === auth.currentUser?.uid ? "You" : (data.senderUsername || "Member");
        const body = document.createElement("p");
        body.textContent = data.text || "";
        const time = document.createElement("time");
        const millis = studyRoomTimestampMillis(data.createdAt);
        time.textContent = millis ? new Date(millis).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "Sending…";
        bubble.append(sender, body, time);
        container.append(bubble);
    });
    container.scrollTop = container.scrollHeight;
}
const studyChatForm = document.getElementById("studyChatForm");
if (studyChatForm) studyChatForm.addEventListener("submit", async event => {
    event.preventDefault();
    const room = activeStudyRoomData;
    const user = auth.currentUser;
    const input = document.getElementById("studyChatInput");
    const button = document.getElementById("studyChatSendBtn");
    const textValue = input?.value.trim();
    if (!room || !user || !textValue || !(room.memberUids || []).includes(user.uid) || studyRoomChatSending) return;
    studyRoomChatSending = true;
    button.disabled = true;
    try {
        await addDoc(collection(db, "studyRooms", room.id, "messages"), {
            senderUid: user.uid,
            senderUsername: currentProfile?.username || user.displayName || "Member",
            text: textValue.slice(0, 1000),
            createdAt: serverTimestamp()
        });
        input.value = "";
        input.focus();
    } catch (error) {
        console.error("Could not send Study Session chat message:", error);
        showAppPopup("Could not send your message. Check your connection and try again.", { error: true });
    } finally {
        studyRoomChatSending = false;
        button.disabled = false;
    }
});
const addRoomFriendsBtn = document.getElementById("studyRoomAddFriendsBtn");
if (addRoomFriendsBtn) addRoomFriendsBtn.addEventListener("click", async () => {
    const room = activeStudyRoomData;
    const user = auth.currentUser;
    const select = document.getElementById("studyRoomAddFriends");
    const status = document.getElementById("studyRoomAddFriendsStatus");
    if (!room || !user || room.ownerUid !== user.uid || !["waiting", "active"].includes(room.status)) return;
    const selected = [...(select?.selectedOptions || [])].map(option => option.value).filter(Boolean)
        .filter(friendUid => !(room.memberUids || []).includes(friendUid));
    if (!selected.length) { status.textContent = "Choose at least one friend who is not already in this session."; return; }
    addRoomFriendsBtn.disabled = true;
    status.textContent = "Sending invitations...";
    try {
        const existing = await Promise.all(selected.map(friendUid => getDoc(doc(db, "studyRoomInvites", `${room.id}_${friendUid}`))));
        const writes = selected.filter((friendUid, index) => !existing[index].exists()).map(friendUid => {
            return setDoc(doc(db, "studyRoomInvites", `${room.id}_${friendUid}`), {
                roomId: room.id, roomName: room.name || "Study Session", mode: room.mode || "stopwatch",
                senderUid: user.uid, senderUsername: currentProfile?.username || "Member",
                recipientUid: friendUid, status: "pending", createdAt: serverTimestamp()
            });
        });
        await Promise.all(writes);
        status.textContent = writes.length ? `${writes.length} invitation(s) sent to this session.` : "These friends already have an invitation for this session.";
        select.selectedIndex = -1;
    } catch (error) {
        console.error("Could not invite more Study Session participants:", error);
        status.textContent = `Could not send invitations (${error.code || "error"}).`;
    } finally {
        addRoomFriendsBtn.disabled = false;
    }
});

function tickStudyRoom(){
    const room = activeStudyRoomData;
    if (!room) { stopStudyRoomTicker(); return; }
    const clock = document.getElementById("studyLiveClock");
    const subtext = document.getElementById("studyLiveSubtext");
    if (room.status === "waiting") {
        stopStudyRoomTicker();
        clock.textContent = room.mode === "countdown" ? studyFormatClock(room.durationSeconds) : "00:00:00";
        subtext.textContent = "Waiting for the host to start";
        return;
    }
    if (room.status === "ending") {
        stopStudyRoomTicker();
        clock.textContent = studyFormatClock(studyRoomElapsedSeconds(room, room.endRequestedAt || Date.now()));
        subtext.textContent = "Session stopped. Saving final study time…";
        return;
    }
    if (room.status === "completed" || room.status === "cancelled") {
        stopStudyRoomTicker();
        clock.textContent = studyFormatClock(room.finalSeconds || 0);
        subtext.textContent = room.status === "completed" ? "This study session has ended" : "The host left before starting";
        return;
    }
    const value = studyRoomRemaining(room);
    if (value === null) {
        clock.textContent = "--:--:--";
        subtext.textContent = "Synchronizing session start…";
        return;
    }
    clock.textContent = studyFormatClock(value);
    subtext.textContent = room.mode === "stopwatch" ? "Elapsed study time" :
        `Time remaining${room.targetEndAt ? ` • ends ${new Date(studyRoomTimestampMillis(room.targetEndAt)).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` : ""}`;
    if (room.mode !== "stopwatch" && value <= 0 && room.ownerUid === auth.currentUser?.uid) endStudyRoom(true);
}
const startStudyHostBtn=document.getElementById("studyHostStartBtn");
if(startStudyHostBtn)startStudyHostBtn.addEventListener("click",async()=>{
    const roomId = activeStudyRoomId;
    if (!activeStudyRoomData || activeStudyRoomData.ownerUid !== auth.currentUser?.uid ||
        activeStudyRoomData.status !== "waiting" || studyRoomActionPending) return;
    studyRoomActionPending = true;
    renderStudyRoom();
    startStudyHostBtn.textContent = "STARTING...";
    try {
        await runTransaction(db, async transaction => {
            const roomRef = doc(db, "studyRooms", roomId);
            const snapshot = await transaction.get(roomRef);
            if (!snapshot.exists()) throw new Error("This Study Session no longer exists.");
            const room = snapshot.data();
            if (room.ownerUid !== auth.currentUser?.uid || room.status !== "waiting") {
                throw new Error("Only the host can start a waiting Study Session.");
            }
            transaction.update(roomRef, { status: "active", startedAt: serverTimestamp() });
        });
    } catch (error) {
        console.error("Could not start Study Session:", error);
        showAppPopup(studyRoomActionError(error, "start"), { error: true });
    } finally {
        studyRoomActionPending = false;
        if (activeStudyRoomId === roomId && activeStudyRoomData) renderStudyRoom();
    }
});
const stopStudyHostBtn=document.getElementById("studyHostStopBtn");
if(stopStudyHostBtn)stopStudyHostBtn.addEventListener("click",()=>endStudyRoom(false));
async function endStudyRoom(auto){
    const room = activeStudyRoomData;
    if (!room || room.ownerUid !== auth.currentUser?.uid ||
        !["active", "ending"].includes(room.status) || endingStudyRoom || studyRoomActionPending) return;
    endingStudyRoom = true;
    stopStudyRoomTicker();
    const stopButton = document.getElementById("studyHostStopBtn");
    if (stopButton) {
        stopButton.disabled = true;
        stopButton.textContent = room.status === "ending" ? "RETRYING..." : "ENDING...";
    }
    if (room.status === "active" && !auto &&
        !await appConfirm("End this Study Session for everyone? Final study time and participant statistics will be saved.")) {
        endingStudyRoom = false;
        if (activeStudyRoomData) renderStudyRoom();
        return;
    }

    const roomId = room.id;
    studyRoomActionPending = true;
    if (room.status === "active") {
        activeStudyRoomData = { ...room, status: "ending", endRequestedAt: new Date(), autoEnded: auto };
        renderStudyRoom();
    }
    document.getElementById("studyLiveSubtext").textContent = "Saving final session time…";
    try {
        await runTransaction(db, async transaction => {
            const roomRef = doc(db, "studyRooms", roomId);
            const snapshot = await transaction.get(roomRef);
            if (!snapshot.exists()) throw new Error("This Study Session no longer exists.");
            const latest = snapshot.data();
            if (latest.status === "ending" || latest.status === "completed") return;
            if (latest.ownerUid !== auth.currentUser?.uid || latest.status !== "active") {
                throw new Error("Only the host can end an active Study Session.");
            }
            transaction.update(roomRef, {
                status: "ending",
                endRequestedAt: serverTimestamp(),
                autoEnded: auto
            });
        });
        const finalized = await runTransaction(db, async transaction => {
            const roomRef = doc(db, "studyRooms", roomId);
            const snapshot = await transaction.get(roomRef);
            if (!snapshot.exists()) throw new Error("This Study Session no longer exists.");
            const latest = snapshot.data();
            if (latest.status === "completed") return latest;
            if (latest.ownerUid !== auth.currentUser?.uid || latest.status !== "ending" || !latest.endRequestedAt) {
                throw new Error("The Study Session is not ready to be finalized.");
            }
            const finalSeconds = studyRoomElapsedSeconds(latest, latest.endRequestedAt);
            transaction.update(roomRef, {
                status: "completed",
                endedAt: latest.endRequestedAt,
                finalSeconds,
                autoEnded: latest.autoEnded === true
            });
            return { ...latest, status: "completed", endedAt: latest.endRequestedAt, finalSeconds, autoEnded: latest.autoEnded === true };
        });
        if (activeStudyRoomId === roomId && activeStudyRoomData?.status !== "completed") {
            activeStudyRoomData = { ...activeStudyRoomData, ...finalized };
            if ((activeStudyRoomData.memberUids || []).includes(auth.currentUser?.uid)) {
                saveStudyRoomCompletion(roomId).catch(error => {
                    console.error("Could not save Study Session completion:", error);
                });
            }
            renderStudyRoom();
            closeActiveStudyRoom();
            showPage("challenges");
            showAppPopup("Study Session ended. Final study time and participant statistics have been saved.");
        }
    } catch (error) {
        console.error("Could not end Study Session:", error);
        if (activeStudyRoomId === roomId && activeStudyRoomData) {
            renderStudyRoom();
            showAppPopup(
                activeStudyRoomData.status === "ending"
                    ? `The timer is stopped, but saving the final session time did not finish: ${studyRoomActionError(error, "end")} Use RETRY SAVE when the connection is available.`
                    : studyRoomActionError(error, "end"),
                { error: true }
            );
        }
    } finally {
        studyRoomActionPending = false;
        endingStudyRoom = false;
        if (activeStudyRoomId === roomId && activeStudyRoomData) renderStudyRoom();
    }
}


function closeActiveStudyRoom(){
    if (studyRoomChatUnsubscribe) studyRoomChatUnsubscribe();
    studyRoomChatUnsubscribe = null;
    if (activeStudyRoomUnsubscribe) activeStudyRoomUnsubscribe();
    if (activeStudyRoomRemovalUnsubscribe) activeStudyRoomRemovalUnsubscribe();
    activeStudyRoomUnsubscribe = null;
    activeStudyRoomRemovalUnsubscribe = null;
    activeStudyRoomId = null;
    activeStudyRoomData = null;
    activeStudyRoomProfiles = new Map();
    studyRoomProfileLoads = new Set();
    stopStudyRoomTicker();
    const panel = document.getElementById("studyRoomLivePanel");
    if (panel) panel.hidden = true;
}

function studyRoomParticipantStartMillis(room, uid, inviteData = null) {
    const roomStartedAt = studyRoomTimestampMillis(room?.startedAt);
    if (!roomStartedAt) return 0;

    const originalCreatorUid = room?.createdByUid || room?.ownerUid;
    if (uid === originalCreatorUid) return roomStartedAt;

    const joinedAt = studyRoomTimestampMillis(inviteData?.respondedAt);
    return joinedAt > roomStartedAt ? joinedAt : roomStartedAt;
}

function studyRoomParticipantDurationSeconds(room, uid, inviteData, endMillis) {
    const roomStartedAt = studyRoomTimestampMillis(room?.startedAt);
    const participantStartedAt = studyRoomParticipantStartMillis(room, uid, inviteData);
    if (!roomStartedAt || !participantStartedAt || !Number.isFinite(endMillis)) return 0;

    let effectiveEndMillis = endMillis;
    if (room.mode === "countdown") {
        effectiveEndMillis = Math.min(
            effectiveEndMillis,
            roomStartedAt + Math.max(0, Number(room.durationSeconds) || 0) * 1000
        );
    } else if (room.mode === "until") {
        const targetEnd = studyRoomTimestampMillis(room.targetEndAt);
        if (targetEnd > 0) effectiveEndMillis = Math.min(effectiveEndMillis, targetEnd);
    }

    return Math.max(0, Math.floor((effectiveEndMillis - participantStartedAt) / 1000));
}

async function saveStudyRoomCompletion(roomId) {
    const uid = auth.currentUser?.uid;
    if (!uid) return;
    const roomRef = doc(db, "studyRooms", roomId);
    const completionRef = doc(db, "studyRoomCompletions", `${roomId}_${uid}`);
    // Already saved (known from the live listener): skip the transaction and its reads.
    const saved = await getLiveStudyDocs("studyRoomCompletions", uid);
    if (saved.docs.some(item => item.id === completionRef.id)) return;
    await runTransaction(db, async transaction => {
        const [roomSnapshot, completionSnapshot] = await Promise.all([
            transaction.get(roomRef),
            transaction.get(completionRef)
        ]);
        if (!roomSnapshot.exists() || completionSnapshot.exists()) return;
        const room = roomSnapshot.data();
        if (room.status !== "completed" || !(room.memberUids || []).includes(uid)) return;

        let inviteData = null;
        if (uid !== (room.createdByUid || room.ownerUid)) {
            const inviteSnapshot = await transaction.get(
                doc(db, "studyRoomInvites", `${roomId}_${uid}`)
            );
            if (inviteSnapshot.exists()) inviteData = inviteSnapshot.data();
        }

        const endedAtMillis = studyRoomTimestampMillis(room.endedAt);
        const participantStartedAtMillis = studyRoomParticipantStartMillis(room, uid, inviteData);
        const durationSeconds = studyRoomParticipantDurationSeconds(
            room, uid, inviteData, endedAtMillis
        );
        if (!participantStartedAtMillis || durationSeconds <= 0) return;

        transaction.set(completionRef, {
            roomId,
            uid,
            durationSeconds,
            mode: room.mode,
            startedAt: Timestamp.fromMillis(participantStartedAtMillis),
            endedAt: room.endedAt,
            completedAt: room.endedAt
        });
    });
}


async function leaveStudyRoomTransaction(roomId) {
    const uid = auth.currentUser?.uid;

    if (!uid) {
        throw new Error("Please sign in first.");
    }

    const roomRef = doc(db, "studyRooms", roomId);
    const completionRef = doc(
        db,
        "studyRoomCompletions",
        `${roomId}_${uid}`
    );

    return await runTransaction(db, async (transaction) => {
        // Read room first.
        const roomSnapshot = await transaction.get(roomRef);

        if (!roomSnapshot.exists()) {
            throw new Error("This Study Session no longer exists.");
        }

        const room = roomSnapshot.data();
        const members = Array.isArray(room.memberUids)
            ? room.memberUids
            : [];

        if (!members.includes(uid)) {
            throw new Error("You are not a participant in this session.");
        }

        if (!["waiting", "active"].includes(room.status)) {
            throw new Error("This Study Session is no longer active.");
        }

        if (
            room.status === "active" &&
            (!room.startedAt || typeof room.startedAt.toMillis !== "function")
        ) {
            throw new Error("The session start time is not available.");
        }

        const remainingMembers = members.filter(
            memberUid => memberUid !== uid
        );

        const isHost = room.ownerUid === uid;
        const nextHostUid = isHost ? remainingMembers[0] : null;

        // Read required documents before writing.
        let profileSnapshot = null;
        let completionSnapshot = null;

        if (nextHostUid) {
            profileSnapshot = await transaction.get(
                doc(db, "publicProfiles", nextHostUid)
            );
        }

        let inviteData = null;
        if (room.status === "active") {
            completionSnapshot = await transaction.get(completionRef);
            if (uid !== (room.createdByUid || room.ownerUid)) {
                const inviteSnapshot = await transaction.get(
                    doc(db, "studyRoomInvites", `${roomId}_${uid}`)
                );
                if (inviteSnapshot.exists()) inviteData = inviteSnapshot.data();
            }
        }

        const revision =
            (Number(room.participantEventRevision) || 0) + 1;

        const updates = {
            memberUids: remainingMembers,
            participantEventRevision: revision,
            lastParticipantEvent: {
                uid,
                actorUid: uid,
                action: "left",
                revision,
                createdAt: serverTimestamp()
            }
        };

        // Transfer host ownership if the current host leaves.
        if (isHost && nextHostUid) {
            updates.ownerUid = nextHostUid;
            updates.ownerUsername = profileSnapshot?.exists()
                ? profileSnapshot.data().username || "Member"
                : "Member";
        }

        // Host leaves and nobody remains.
        else if (isHost && remainingMembers.length === 0) {
            if (room.status === "waiting") {
                updates.status = "cancelled";
                updates.endedAt = serverTimestamp();
            } else {
                const startedMillis = room.startedAt.toMillis();
                const nowMillis = Date.now();

                let effectiveEndMillis = nowMillis;

                if (room.mode === "countdown") {
                    const targetMillis =
                        startedMillis +
                        (Number(room.durationSeconds) || 0) * 1000;

                    effectiveEndMillis = Math.min(
                        effectiveEndMillis,
                        targetMillis
                    );

                } else if (
                    room.mode === "until" &&
                    room.targetEndAt &&
                    typeof room.targetEndAt.toMillis === "function"
                ) {
                    effectiveEndMillis = Math.min(
                        effectiveEndMillis,
                        room.targetEndAt.toMillis()
                    );
                }

                const finalSeconds = Math.max(
                    0,
                    Math.floor(
                        (effectiveEndMillis - startedMillis) / 1000
                    )
                );

                updates.status = "completed";
                updates.endedAt = serverTimestamp();
                updates.finalSeconds = finalSeconds;
                updates.autoEnded = false;
            }
        }

        // Save this participant's study time when leaving an active room.
        if (
            room.status === "active" &&
            !completionSnapshot?.exists()
        ) {
            const endedAtMillis = Date.now();
            const participantStartedAtMillis = studyRoomParticipantStartMillis(
                room, uid, inviteData
            );
            const durationSeconds = studyRoomParticipantDurationSeconds(
                room, uid, inviteData, endedAtMillis
            );

            if (durationSeconds > 0) {
                transaction.set(completionRef, {
                    roomId,
                    uid,
                    durationSeconds,
                    mode: room.mode,
                    startedAt: Timestamp.fromMillis(participantStartedAtMillis),
                    endedAt: serverTimestamp(),
                    completedAt: serverTimestamp()
                });
            }
        }

        transaction.update(roomRef, updates);

        return {
            status: updates.status || room.status,
            ownerUid: updates.ownerUid || room.ownerUid,
            hostTransferred: Boolean(isHost && nextHostUid)
        };
    });
}


async function kickStudyRoomParticipantTransaction(roomId, targetUid) {
    const actorUid = auth.currentUser?.uid;
    const roomRef = doc(db, "studyRooms", roomId);
    const removalRef = doc(db, "studyRoomRemovals", `${roomId}_${targetUid}`);
    const completionRef = doc(db, "studyRoomCompletions", `${roomId}_${targetUid}`);
    return runTransaction(db, async transaction => {
        const snapshot = await transaction.get(roomRef);
        if (!snapshot.exists()) throw new Error("This Study Session no longer exists.");
        const room = snapshot.data();
        const members = room.memberUids || [];
        const kickedUids = room.kickedUids || [];
        if (!actorUid || room.ownerUid !== actorUid || !["waiting", "active"].includes(room.status)) {
            throw new Error("Only the host can remove a participant from a live Study Session.");
        }
        if (!targetUid || targetUid === actorUid || !members.includes(targetUid) || kickedUids.includes(targetUid)) {
            throw new Error("Choose a current participant to remove.");
        }
        let completionSnapshot = null;
        let inviteData = null;
        if (room.status === "active") {
            completionSnapshot = await transaction.get(completionRef);
            if (targetUid !== (room.createdByUid || room.ownerUid)) {
                const inviteSnapshot = await transaction.get(
                    doc(db, "studyRoomInvites", `${roomId}_${targetUid}`)
                );
                if (inviteSnapshot.exists()) inviteData = inviteSnapshot.data();
            }
        }
        const revision = (Number(room.participantEventRevision) || 0) + 1;
        const event = { uid: targetUid, actorUid, action: "kicked", revision, createdAt: serverTimestamp() };
        transaction.update(roomRef, {
            memberUids: members.filter(memberUid => memberUid !== targetUid),
            kickedUids: [...kickedUids, targetUid],
            participantEventRevision: revision,
            lastParticipantEvent: event
        });
        transaction.set(removalRef, {
            roomId,
            uid: targetUid,
            roomName: room.name || "Study Session",
            type: "kicked",
            createdAt: serverTimestamp()
        });
        if (room.status === "active" && !completionSnapshot.exists()) {
            const endedAt = serverTimestamp();
            const participantStartedAtMillis = studyRoomParticipantStartMillis(
                room, targetUid, inviteData
            );
            const durationSeconds = studyRoomParticipantDurationSeconds(
                room, targetUid, inviteData, Date.now()
            );
            if (participantStartedAtMillis && durationSeconds > 0) {
                transaction.set(completionRef, {
                    roomId,
                    uid: targetUid,
                    durationSeconds,
                    mode: room.mode,
                    startedAt: Timestamp.fromMillis(participantStartedAtMillis),
                    endedAt,
                    completedAt: endedAt
                });
            }
        }
    });
}

async function leaveStudyRoom(roomId = activeStudyRoomId, button = document.getElementById("studyLeaveRoomBtn")) {
    if (!roomId || !auth.currentUser || studyRoomActionPending) return;
    if (!await appConfirm("Leave this Study Session? If you are the host, host controls will transfer to another participant.")) return;
    studyRoomActionPending = true;
    const originalText = button?.textContent || "LEAVE SESSION";
    if (button) { button.disabled = true; button.textContent = "LEAVING..."; }
    try {
        const response = await leaveStudyRoomTransaction(roomId);
        if (activeStudyRoomId === roomId) closeActiveStudyRoom();
        showPage("challenges");
        showAppPopup(response.status === "completed"
            ? "You left the session. No participants remained, so the session was ended and your study time was saved."
            : response.hostTransferred
                ? "You left the Study Session. Host controls were transferred safely."
                : "You left the Study Session.");
    } catch (error) {
        console.error("Could not leave Study Session:", error);
        showAppPopup(studyRoomActionError(error, "leave"), { error: true });
    } finally {
        studyRoomActionPending = false;
        if (button) { button.disabled = false; button.textContent = originalText; }
        if (activeStudyRoomData) renderStudyRoom();
    }
}

async function kickStudyRoomParticipant(targetUid, participantName, button) {
    const room = activeStudyRoomData;
    if (!room || room.ownerUid !== auth.currentUser?.uid || studyRoomActionPending ||
        !["waiting", "active"].includes(room.status)) return;
    if (!await appConfirm(`Remove ${participantName} from this Study Session? They will not be able to rejoin this session.`)) return;
    const roomId = room.id;
    studyRoomActionPending = true;
    if (button) { button.disabled = true; button.textContent = "REMOVING..."; }
    renderStudyRoom();
    try {
        await kickStudyRoomParticipantTransaction(roomId, targetUid);
        activeStudyRoomNotice = `${participantName} was removed by the host.`;
        if (activeStudyRoomData && activeStudyRoomId === roomId) renderStudyRoom();
    } catch (error) {
        console.error("Could not remove Study Session participant:", error);
        showAppPopup(studyRoomActionError(error, "remove"), { error: true });
    } finally {
        studyRoomActionPending = false;
        if (activeStudyRoomData && activeStudyRoomId === roomId) renderStudyRoom();
    }
}

const leaveStudyRoomBtn=document.getElementById("studyLeaveRoomBtn");
if(leaveStudyRoomBtn) leaveStudyRoomBtn.addEventListener("click",()=>leaveStudyRoom());
const deleteStudyRoomBtn=document.getElementById("studyDeleteRoomBtn");
if(deleteStudyRoomBtn) deleteStudyRoomBtn.addEventListener("click",async()=>{
    const r=activeStudyRoomData, uid=auth.currentUser?.uid;
    if(!r||r.ownerUid!==uid||r.status!=="completed")return;
    if(!await appConfirm("Permanently delete this completed Study Session? Saved study statistics will be kept."))return;
    try{await deleteDoc(doc(db,"studyRooms",r.id));closeActiveStudyRoom();}
    catch(e){showAppPopup(`Could not delete room: ${e.message||e.code}`, { error: true });}
});


const studyFullscreenBtn = document.getElementById("studyFullscreenBtn");
const studyClockPanel = document.getElementById("studyClockPanel");
const studyFullscreenExitBtn = document.getElementById("studyFullscreenExitBtn");
const timerFullscreenBtn = document.getElementById("timerExpandBtn");
const timerFullscreenExitBtn = document.getElementById("timerFullscreenExitBtn");
const studyTimerSection = document.getElementById("studyTimer");
let screenWakeLock = null;
let fullscreenTouchY = null;

if (studyTimerSection) {
    studyTimerSection.addEventListener("touchstart", event => {
        fullscreenTouchY = document.fullscreenElement === studyTimerSection && event.touches.length === 1
            ? event.touches[0].clientY
            : null;
    }, { passive: true });

    studyTimerSection.addEventListener("touchmove", event => {
        if (document.fullscreenElement !== studyTimerSection || fullscreenTouchY === null || event.touches.length !== 1) return;

        const currentY = event.touches[0].clientY;
        const scrollDelta = fullscreenTouchY - currentY;
        fullscreenTouchY = currentY;
        if (!scrollDelta || !event.cancelable) return;

        const maxScroll = studyTimerSection.scrollHeight - studyTimerSection.clientHeight;
        const nextScrollTop = Math.max(0, Math.min(maxScroll, studyTimerSection.scrollTop + scrollDelta));
        if (nextScrollTop !== studyTimerSection.scrollTop) {
            studyTimerSection.scrollTop = nextScrollTop;
            event.preventDefault();
        }
    }, { passive: false });

    studyTimerSection.addEventListener("touchend", () => {
        fullscreenTouchY = null;
    }, { passive: true });

    studyTimerSection.addEventListener("touchcancel", () => {
        fullscreenTouchY = null;
    }, { passive: true });
}

function isClockFullscreen() {
    return document.fullscreenElement === studyTimerSection ||
        document.fullscreenElement === studyClockPanel;
}

function showFullscreenNotice(text, error = false) {
    if (document.fullscreenElement === studyTimerSection) {
        setTimerMessage(text, error);
        return;
    }

    const notice = document.getElementById("studyLiveNotice");
    if (notice) {
        notice.textContent = text;
        notice.classList.toggle("error", error);
    }
}

async function lockClockOrientation() {
    if (!window.matchMedia("(pointer: coarse)").matches) return;
    if (typeof screen.orientation?.lock !== "function") {
        showFullscreenNotice("Rotate your phone to landscape for the best view.");
        return;
    }

    try {
        await screen.orientation.lock("landscape");
    } catch (error) {
        console.warn("Could not lock the phone to landscape:", error);
        showFullscreenNotice("Rotate your phone to landscape for the best view.");
    }
}

async function keepScreenAwake() {
    if (!window.matchMedia("(pointer: coarse)").matches) return;
    if (!navigator.wakeLock) {
        showFullscreenNotice("This browser cannot keep the screen awake. Check its screen timeout settings.");
        return;
    }
    if (screenWakeLock && !screenWakeLock.released) return;

    try {
        const wakeLock = await navigator.wakeLock.request("screen");
        screenWakeLock = wakeLock;
        wakeLock.addEventListener("release", () => {
            if (screenWakeLock === wakeLock) screenWakeLock = null;
        });
    } catch (error) {
        console.warn("Could not keep the phone screen awake:", error);
        showFullscreenNotice("Your browser could not keep the screen awake. Check its screen timeout settings.", true);
    }
}

function releaseScreenWakeLock() {
    if (!screenWakeLock) return;
    const wakeLock = screenWakeLock;
    screenWakeLock = null;
    wakeLock.release().catch(error => {
        console.warn("Could not release the screen wake lock:", error);
    });
}

async function setFullscreen(element, shouldEnter, errorMessage) {
    try {
        if (shouldEnter && document.fullscreenElement && document.fullscreenElement !== element) {
            await document.exitFullscreen();
        }
        if (shouldEnter && document.fullscreenElement !== element) {
            await element.requestFullscreen();
            if (element === studyTimerSection || element === studyClockPanel) {
                await lockClockOrientation();
            }
        } else if (!shouldEnter && document.fullscreenElement === element) {
            await document.exitFullscreen();
        }
    } catch (error) {
        console.error(errorMessage, error);
        if (element === studyTimerSection) {
            setTimerMessage(errorMessage, true);
        } else {
            const notice = document.getElementById("studyLiveNotice");
            if (notice) notice.textContent = errorMessage;
        }
    }
}

if (studyFullscreenBtn && studyClockPanel) {
    studyFullscreenBtn.addEventListener("click", () => {
        setFullscreen(
            studyClockPanel,
            document.fullscreenElement !== studyClockPanel,
            "Could not change the study room full screen."
        );
    });
    studyFullscreenExitBtn?.addEventListener("click", () => {
        setFullscreen(studyClockPanel, false, "Could not exit the study room full screen.");
    });
}

if (timerFullscreenBtn && studyTimerSection) {
    timerFullscreenBtn.addEventListener("click", () => {
        setFullscreen(
            studyTimerSection,
            document.fullscreenElement !== studyTimerSection,
            "Could not change the timer full screen."
        );
    });
    timerFullscreenExitBtn?.addEventListener("click", () => {
        setFullscreen(studyTimerSection, false, "Could not exit the timer full screen.");
    });
}

document.addEventListener("fullscreenchange", () => {
    const timerIsFullscreen = document.fullscreenElement === studyTimerSection;
    const studyIsFullscreen = document.fullscreenElement === studyClockPanel;

    if (isClockFullscreen()) {
        keepScreenAwake();
    } else {
        releaseScreenWakeLock();
        if (window.matchMedia("(pointer: coarse)").matches) {
            try {
                screen.orientation?.unlock?.();
            } catch (error) {
                console.warn("Could not unlock the phone orientation:", error);
            }
        }
    }

    if (timerFullscreenBtn) {
        timerFullscreenBtn.innerHTML = timerIsFullscreen
            ? '<i class="fas fa-compress"></i> <span>EXIT FULL SCREEN</span>'
            : '<i class="fas fa-expand"></i> <span>FULL SCREEN TIMER</span>';
        timerFullscreenBtn.setAttribute("aria-expanded", String(timerIsFullscreen));
        timerFullscreenBtn.setAttribute("aria-label", timerIsFullscreen ? "Exit full screen" : "Enter full screen");
    }
    if (studyFullscreenBtn) {
        studyFullscreenBtn.innerHTML = studyIsFullscreen
            ? '<i class="fas fa-compress"></i> EXIT FULL SCREEN'
            : '<i class="fas fa-expand"></i> FULL SCREEN TIMER';
    }
});

document.addEventListener("visibilitychange", () => {
    if (!document.hidden && activeSession?.status === "running") updateTimerDisplay();
    if (!document.hidden && isClockFullscreen()) {
        keepScreenAwake();
    }
});

/* COMMUNITY CHALLENGES + WEEKLY LEADERBOARD */
const CHALLENGE_DEFINITIONS = [
    { id: "daily_2h", title: "Daily Focus", description: "Complete 2 hours of study today.", targetSeconds: 7200, period: "daily", unit: "study time", icon: "☀️" },
    { id: "weekly_5h", title: "Weekly Warrior", description: "Study for 5 hours in the last 7 days.", targetSeconds: 18000, period: "weekly", unit: "study time", icon: "⚡" },
    { id: "weekly_5sessions", title: "Consistency King", description: "Complete 5 study sessions in 7 days.", targetSessions: 5, period: "weekly", unit: "sessions", icon: "🔥" }
];

function getSessionStartMillis(data) {
    return Number(data.startedAtMillis) || data.startedAt?.toMillis?.() ||
        (data.startedAt instanceof Date ? data.startedAt.getTime() : 0);
}

function formatChallengeTime(seconds) {
    return formatStudyTotal(seconds);
}

async function loadCommunityFeatures(uid) {
    await runDashboardFeature("leaderboard settings", async () => {
        await loadOwnLeaderboardSettings(uid);
        // Opened straight on #leaderboard: the page is already on screen, so fill it now.
        if (isLeaderboardPageOpen()) await loadWeeklyLeaderboard(uid);
    });
    await runDashboardFeature("leaderboard updates", async () => initStudyLeaderboardUpdates(uid));
    await Promise.all([
        runDashboardFeature("study rooms", () => initStudyRooms(uid)),
        runDashboardFeature("leagues", async () => { await loadMyLeagues(); initLeagueInvites(uid); }),
        runDashboardFeature("to-do list", () => loadTodoList())
    ]);
}

async function loadChallenges(uid) {
    const grid = document.getElementById("challengeGrid");
    try {
        const [joinedSnapshot, sessionsSnapshot] = await Promise.all([
            getDocs(collection(db, "users", uid, "challenges")),
            getLiveStudyDocs("studySessions", uid)
        ]);
        const joinedAtById = new Map(joinedSnapshot.docs.map(item => [item.id, item.data().joinedAt?.toMillis?.() || 0]));
        const joined = new Set(joinedAtById.keys());
        const sessions = sessionsSnapshot.docs.map(item => item.data()).filter(item => item.status === "completed");
        const now = new Date();
        const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
        const weekStart = Date.now() - 7 * 24 * 60 * 60 * 1000;

        grid.replaceChildren();
        CHALLENGE_DEFINITIONS.forEach(challenge => {
            const isJoined = joined.has(challenge.id);
            const periodThreshold = challenge.period === "daily" ? todayStart : weekStart;
            const threshold = Math.max(periodThreshold, joinedAtById.get(challenge.id) || 0);
            const relevant = sessions.filter(session => getSessionStartMillis(session) >= threshold);
            const seconds = relevant.reduce((sum, session) => sum + (Number(session.durationSeconds) || 0), 0);
            const count = relevant.length;
            const progress = challenge.targetSeconds
                ? Math.min(100, Math.round(seconds / challenge.targetSeconds * 100))
                : Math.min(100, Math.round(count / challenge.targetSessions * 100));
            const current = challenge.targetSeconds ? Math.min(seconds, challenge.targetSeconds) : Math.min(count, challenge.targetSessions);
            const target = challenge.targetSeconds ? challenge.targetSeconds : challenge.targetSessions;
            const card = document.createElement("article");
            card.className = "challenge-card";
            const icon = document.createElement("div");
            icon.className = "challenge-card-icon";
            icon.textContent = challenge.icon;
            const title = document.createElement("h4");
            title.textContent = challenge.title;
            const desc = document.createElement("p");
            desc.textContent = challenge.description;
            const meta = document.createElement("div");
            meta.className = "challenge-progress-meta";
            const currentText = challenge.targetSeconds ? formatChallengeTime(current) : `${current} / ${target}`;
            const targetText = challenge.targetSeconds ? formatChallengeTime(target) : `${target} sessions`;
            meta.innerHTML = `<span>${isJoined ? currentText : "Not joined"}</span><span>${targetText}</span>`;
            const track = document.createElement("div");
            track.className = "challenge-track";
            const fill = document.createElement("div");
            fill.className = "challenge-fill";
            fill.style.width = `${isJoined ? progress : 0}%`;
            track.append(fill);
            const button = document.createElement("button");
            button.type = "button";
            button.className = isJoined ? "challenge-join-btn joined" : "challenge-join-btn";
            button.textContent = isJoined ? (progress >= 100 ? "COMPLETED ✓" : "JOINED") : "JOIN CHALLENGE";
            button.disabled = isJoined;
            button.addEventListener("click", () => joinChallenge(uid, challenge));
            card.append(icon, title, desc, meta, track, button);
            grid.append(card);
        });
    } catch (error) {
        console.error("Could not load challenges:", error);
        grid.textContent = "Could not load challenges. Check Firestore Rules.";
    }
}

async function joinChallenge(uid, challenge) {
    const button = [...document.querySelectorAll(".challenge-join-btn")]
        .find(item => item.textContent === "JOIN CHALLENGE" && item.closest(".challenge-card")?.querySelector("h4")?.textContent === challenge.title);
    if (button) { button.disabled = true; button.textContent = "JOINING..."; }
    try {
        await setDoc(doc(db, "users", uid, "challenges", challenge.id), {
            challengeId: challenge.id,
            title: challenge.title,
            joinedAt: serverTimestamp()
        });
        await loadChallenges(uid);
    } catch (error) {
        console.error("Could not join challenge:", error);
        if (button) { button.disabled = false; button.textContent = "JOIN CHALLENGE"; }
        appAlert(error.code === "permission-denied" ? "Firestore denied joining this challenge. Publish the updated rules." : error.message);
    }
}

/* LEADERBOARD
   Ranking everybody means reading every study session in the app, so it is NOT done at login any more:
   it runs when the Leaderboard page is opened, and the result is reused for LEADERBOARD_CACHE_MS. */
const LEADERBOARD_CACHE_MS = 30 * 60 * 1000;
const LEADERBOARD_STORAGE_KEY = "fantzawya.leaderboard.v2";
const LEADERBOARD_CONTROL_REF = () => doc(db, "leaderboardControl", "current");
let leaderboardResetAtMillis = 0;
let leaderboardResetLoaded = false;

function isWebsiteOwner() {
    return (auth.currentUser?.email || "").toLowerCase() === "untiban59@gmail.com";
}

async function loadLeaderboardResetState() {
    try {
        const snapshot = await getDoc(LEADERBOARD_CONTROL_REF());
        leaderboardResetAtMillis = snapshot.exists()
            ? (snapshot.data().resetAt?.toMillis?.() || 0)
            : 0;
    } catch (error) {
        console.error("Could not read leaderboard season control; using the current default season:", error);
        leaderboardResetAtMillis = 0;
    }
    leaderboardResetLoaded = true;
    const resetButton = document.getElementById("leaderboardResetBtn");
    if (resetButton) resetButton.hidden = !isWebsiteOwner();
    const period = document.getElementById("leaderboardPeriodLabel");
    if (period) period.textContent = leaderboardResetAtMillis
        ? "CURRENT SEASON · " + new Date(leaderboardResetAtMillis).toLocaleDateString()
        : "CURRENT SEASON · ALL-TIME";
}

function formatLeaderboardDate(value) {
    const millis = value?.toMillis?.() || (typeof value === "number" ? value : 0);
    return millis ? new Date(millis).toLocaleString() : "Launch";
}

async function resetLeaderboardSeason() {
    if (!isWebsiteOwner() || !auth.currentUser) return;
    const button = document.getElementById("leaderboardResetBtn");
    if (!button || button.disabled) return;
    const confirmed = window.confirm("Reset the leaderboard rankings? All study time stays saved. The current standings will be archived as fixed records before a new season starts.");
    if (!confirmed) return;
    button.disabled = true;
    button.textContent = "ARCHIVING...";
    try {
        if (!leaderboardCache?.entries) await loadWeeklyLeaderboard(auth.currentUser.uid);
        const entries = leaderboardCache?.entries || [];
        const endedAt = Date.now();
        const archiveEntries = entries.map((member, index) => ({
            uid: member.uid,
            username: member.username || "Community Member",
            rank: index + 1,
            totalSeconds: Math.max(0, Number(member.stats?.totalSeconds) || 0),
            completedSessions: Math.max(0, Number(member.stats?.completedSessions) || 0),
            studyDays: Math.max(0, Number(member.stats?.studyDays) || 0)
        }));
        await addDoc(collection(db, "leaderboardArchives"), {
            startedAt: leaderboardResetAtMillis ? Timestamp.fromMillis(leaderboardResetAtMillis) : null,
            endedAt: Timestamp.fromMillis(endedAt),
            createdAt: serverTimestamp(),
            createdBy: auth.currentUser.uid,
            entries: archiveEntries
        });
        await setDoc(LEADERBOARD_CONTROL_REF(), {
            resetAt: Timestamp.fromMillis(endedAt),
            updatedAt: serverTimestamp(),
            resetBy: auth.currentUser.uid
        });
        invalidateLeaderboardCache();
        leaderboardResetAtMillis = endedAt;
        leaderboardResetLoaded = true;
        const period = document.getElementById("leaderboardPeriodLabel");
        if (period) period.textContent = "CURRENT SEASON · " + new Date(endedAt).toLocaleDateString();
        await loadWeeklyLeaderboard(auth.currentUser.uid);
        appAlert("Leaderboard reset successfully. All saved study time is preserved and the previous standings are now archived.");
    } catch (error) {
        console.error("Could not reset leaderboard:", error);
        appAlert(error.code === "permission-denied"
            ? "Firestore denied the reset. Publish the updated Firestore Rules first."
            : error.message || "Could not reset leaderboard.");
    } finally {
        button.disabled = false;
        button.textContent = "↻ RESET LEADERBOARD";
    }
}

async function showAllLeaderboardSeasons() {
    const modal = document.getElementById("leaderboardRecordsModal");
    const title = document.getElementById("leaderboardRecordsTitle");
    const body = document.getElementById("leaderboardRecordsBody");
    if (!modal || !title || !body) return;
    title.textContent = "ALL LEADERBOARD SEASONS";
    body.textContent = "Loading seasons...";
    modal.hidden = false;
    try {
        const snapshot = await getDocs(collection(db, "leaderboardArchives"));
        const seasons = snapshot.docs
            .map(item => ({ id: item.id, ...item.data() }))
            .sort((a, b) => (a.endedAt?.toMillis?.() || 0) - (b.endedAt?.toMillis?.() || 0));
        body.replaceChildren();

        const currentSeason = document.createElement("article");
        currentSeason.className = "leaderboard-record-card leaderboard-season-current";
        const currentHeading = document.createElement("div");
        currentHeading.className = "leaderboard-record-heading";
        const currentName = document.createElement("strong");
        currentName.textContent = "SEASON " + (seasons.length + 1) + " · CURRENT SEASON";
        const currentStatus = document.createElement("span");
        currentStatus.textContent = "LIVE";
        currentHeading.append(currentName, currentStatus);
        const currentDates = document.createElement("p");
        currentDates.textContent = formatLeaderboardDate(leaderboardResetAtMillis || null) + " — In progress";
        currentSeason.append(currentHeading, currentDates);
        body.append(currentSeason);

        if (!seasons.length) {
            const empty = document.createElement("p");
            empty.className = "community-note";
            empty.textContent = "No completed seasons yet. The current season will appear here after it is archived.";
            body.append(empty);
            return;
        }

        seasons.slice().reverse().forEach((season, reverseIndex) => {
            const seasonNumber = seasons.length - reverseIndex;
            const card = document.createElement("article");
            card.className = "leaderboard-record-card leaderboard-season-card";
            const heading = document.createElement("div");
            heading.className = "leaderboard-record-heading";
            const name = document.createElement("strong");
            name.textContent = "SEASON " + seasonNumber;
            const champion = document.createElement("span");
            champion.textContent = season.entries?.[0]?.username
                ? "🏆 " + season.entries[0].username
                : "COMPLETED";
            heading.append(name, champion);
            const dates = document.createElement("p");
            dates.textContent = formatLeaderboardDate(season.startedAt) + " — " + formatLeaderboardDate(season.endedAt);
            const stats = document.createElement("small");
            stats.textContent = (Array.isArray(season.entries) ? season.entries.length : 0) + " ranked members";
            const view = document.createElement("button");
            view.type = "button";
            view.className = "leaderboard-season-view-btn";
            view.textContent = "VIEW SEASON";
            view.addEventListener("click", () => {
                title.textContent = "SEASON " + seasonNumber + " · FINAL TABLE";
                body.replaceChildren();
                const back = document.createElement("button");
                back.type = "button";
                back.className = "leaderboard-season-view-btn";
                back.textContent = "← ALL SEASONS";
                back.addEventListener("click", showAllLeaderboardSeasons);
                body.append(back);
                const summary = document.createElement("p");
                summary.className = "community-note";
                summary.textContent = formatLeaderboardDate(season.startedAt) + " — " + formatLeaderboardDate(season.endedAt);
                body.append(summary);
                (Array.isArray(season.entries) ? season.entries : []).slice().sort((a, b) => a.rank - b.rank).forEach(entry => {
                    const row = document.createElement("div");
                    row.className = "leaderboard-row" + (entry.rank === 1 ? " is-season-winner" : "");
                    const member = document.createElement("div");
                    member.className = "leaderboard-member";
                    const rank = document.createElement("div");
                    rank.className = "leaderboard-rank" + (entry.rank <= 3 ? " rank-" + entry.rank : "");
                    rank.textContent = entry.rank === 1 ? "🏆" : "#" + entry.rank;
                    const identity = document.createElement("strong");
                    identity.textContent = entry.username || "Community Member";
                    member.append(rank, identity);
                    const details = document.createElement("div");
                    details.className = "leaderboard-season-entry-stats";
                    const time = document.createElement("strong");
                    time.textContent = formatStudyDuration(Number(entry.totalSeconds) || 0);
                    const meta = document.createElement("small");
                    meta.textContent = (Number(entry.completedSessions) || 0) + " sessions · " + (Number(entry.studyDays) || 0) + " study days";
                    details.append(time, meta);
                    row.append(member, details);
                    body.append(row);
                });
            });
            card.append(heading, dates, stats, view);
            body.append(card);
        });
    } catch (error) {
        console.error("Could not load leaderboard seasons:", error);
        body.textContent = "Could not load seasons (" + (error.code || "error") + ").";
    }
}

async function showMemberLeaderboardRecords(uid, username) {
    const modal = document.getElementById("leaderboardRecordsModal");
    const title = document.getElementById("leaderboardRecordsTitle");
    const body = document.getElementById("leaderboardRecordsBody");
    if (!modal || !body || !uid) return;
    title.textContent = username + " · ALL RECORDS";
    body.textContent = "Loading records...";
    modal.hidden = false;
    try {
        const snapshot = await getDocs(collection(db, "leaderboardArchives"));
        const records = snapshot.docs
            .map(item => ({ id: item.id, ...item.data() }))
            .sort((a, b) => (b.endedAt?.toMillis?.() || 0) - (a.endedAt?.toMillis?.() || 0))
            .map(archive => {
                const entry = (Array.isArray(archive.entries) ? archive.entries : []).find(item => item.uid === uid);
                return entry ? { ...entry, startedAt: archive.startedAt, endedAt: archive.endedAt } : null;
            })
            .filter(Boolean);
        body.replaceChildren();
        if (!records.length) {
            body.textContent = "No archived leaderboard records yet.";
            return;
        }
        records.forEach(record => {
            const card = document.createElement("article");
            card.className = "leaderboard-record-card";
            const heading = document.createElement("div");
            heading.className = "leaderboard-record-heading";
            const rank = document.createElement("strong");
            rank.textContent = "#" + record.rank + " · " + record.username;
            const time = document.createElement("span");
            time.textContent = formatStudyDuration(record.totalSeconds) + " total";
            heading.append(rank, time);
            const dates = document.createElement("p");
            dates.textContent = formatLeaderboardDate(record.startedAt) + " — " + formatLeaderboardDate(record.endedAt);
            const stats = document.createElement("small");
            stats.textContent = record.completedSessions + " completed sessions · " + record.studyDays + " study days";
            card.append(heading, dates, stats);
            body.append(card);
        });
    } catch (error) {
        console.error("Could not load leaderboard records:", error);
        body.textContent = "Could not load records (" + (error.code || "error") + ").";
    }
}

document.getElementById("leaderboardResetBtn")?.addEventListener("click", resetLeaderboardSeason);
document.getElementById("leaderboardViewSeasonsBtn")?.addEventListener("click", showAllLeaderboardSeasons);
document.getElementById("leaderboardRecordsClose")?.addEventListener("click", () => {
    const modal = document.getElementById("leaderboardRecordsModal");
    if (modal) modal.hidden = true;
});
document.getElementById("leaderboardRecordsModal")?.addEventListener("click", event => {
    if (event.target.id === "leaderboardRecordsModal") event.currentTarget.hidden = true;
});
const LEADERBOARD_CACHE_SIZE = 60; // 10 are shown; the rest is spare for members the viewer has blocked
let leaderboardCache = null;       // { builtAt, entries }
let leaderboardLoadPromise = null;

function invalidateLeaderboardCache() {
    leaderboardCache = null;
    try { localStorage.removeItem(LEADERBOARD_STORAGE_KEY); } catch {}
}

/* Kept in localStorage so reloading the page does not rebuild (and re-read) the whole leaderboard. */
function readStoredLeaderboard() {
    try {
        return JSON.parse(localStorage.getItem(LEADERBOARD_STORAGE_KEY), (key, value) => {
            // Firestore Timestamps lose their methods in JSON; give them back.
            if (value && typeof value.seconds === "number" && typeof value.nanoseconds === "number") {
                const millis = value.seconds * 1000 + Math.floor(value.nanoseconds / 1e6);
                return { ...value, toMillis: () => millis, toDate: () => new Date(millis) };
            }
            return value;
        });
    } catch {
        return null;
    }
}

function isLeaderboardPageOpen() {
    return document.querySelector(".app-page.active")?.dataset.page === "leaderboard";
}

function applyOwnLeaderboardSettings(profile = {}) {
    leaderboardVisibilityEnabled = profile.showMeOnLeaderboard !== false;
    updateLeaderboardVisibilityButton(leaderboardVisibilityEnabled);
    completedHistoryVisibilityEnabled = profile.showCompletedHistory !== false;
    updateCompletedHistoryVisibilityButton(completedHistoryVisibilityEnabled);
    accountPrivateEnabled = profile.isPrivate === true;
    updateAccountPrivacyButton(accountPrivateEnabled);
}

/* One read (own public profile): keeps the privacy / visibility buttons correct without ranking anybody. */
async function loadOwnLeaderboardSettings(currentUid) {
    if (!currentUid || auth.currentUser?.uid !== currentUid) return;
    const snapshot = await runFirestoreOperation("read own public profile for privacy settings", () =>
        getDoc(doc(db, "publicProfiles", currentUid)));
    if (auth.currentUser?.uid !== currentUid) return;
    applyOwnLeaderboardSettings(snapshot.exists() ? snapshot.data() : {});
}

/* The expensive part: reads ALL studySessions, studyRoomCompletions and publicProfiles. */
async function buildLeaderboardEntries() {
    // Load each public data source independently. A permission error in one
    // optional collection must not blank the entire leaderboard.
    // In a reset season only the sessions that ENDED after the reset are read, so the cost no longer grows
    // with the whole history of the website (endedAt is always a timestamp on completed sessions).
    const seasonStart = leaderboardResetAtMillis ? Timestamp.fromMillis(leaderboardResetAtMillis) : null;
    const seasonFilter = seasonStart ? [where("endedAt", ">=", seasonStart)] : [];
    const sourceResults = await Promise.allSettled([
        runFirestoreOperation("read studySessions for the global leaderboard", () => getDocs(query(collection(db, "studySessions"), ...seasonFilter))),
        runFirestoreOperation("read studyRoomCompletions for the global leaderboard", () => getDocs(query(collection(db, "studyRoomCompletions"), ...seasonFilter))),
        runFirestoreOperation("read publicProfiles for the global leaderboard", () => getDocs(collection(db, "publicProfiles"))),
        runFirestoreOperation("read public leaderboard time adjustments", () => getDocs(collection(db, "leaderboardAdjustments")))
    ]);
    const sourceNames = ["studySessions", "studyRoomCompletions", "publicProfiles", "leaderboardAdjustments"];
    const snapshots = sourceResults.map((result, index) => {
        if (result.status === "fulfilled") return result.value;
        console.error("Leaderboard source unavailable: " + sourceNames[index], result.reason);
        return { docs: [], forEach: () => {} };
    });
    const [sessionsSnapshot, roomSessionsSnapshot, profilesSnapshot, adjustmentsSnapshot] = snapshots;
    if (!sessionsSnapshot.docs.length && !roomSessionsSnapshot.docs.length) {
        const failed = sourceResults.slice(0, 2).find(result => result.status === "rejected");
        if (failed) throw failed.reason;
    }
    // A session belongs to the season in which it was FINISHED. (Filtering by start time dropped study-room
    // sessions without a start time and sessions that were running when the season was reset.)
    const records = normalizeStudyRecords(sessionsSnapshot.docs, roomSessionsSnapshot.docs)
        .filter(record => !leaderboardResetAtMillis || (Number(record.endedAtMillis) || 0) >= leaderboardResetAtMillis);
    const sessionNames = new Map();
    sessionsSnapshot.forEach(item => {
        const data = item.data();
        if (data.uid && data.username) sessionNames.set(data.uid, data.username);
    });
    const profiles = new Map(profilesSnapshot.docs.map(item => [item.id, item.data()]));
    // Manual credits/deductions belong only to the leaderboard season in which they were created.
    // Never use the profile's lifetime adjustment balances here: that would carry old-season
    // additions/deductions into every new leaderboard reset.
    const seasonAdjustmentsByUser = new Map();
    adjustmentsSnapshot.docs.forEach(item => {
        const adjustment = item.data() || {};
        const createdAtMillis = adjustment.createdAt?.toMillis?.() || 0;
        if (!adjustment.uid || (leaderboardResetAtMillis && createdAtMillis < leaderboardResetAtMillis)) return;
        const seconds = Math.max(0, Math.floor(Number(adjustment.durationSeconds) || 0));
        const signedSeconds = adjustment.adjustmentType === "credit" ? seconds : -seconds;
        seasonAdjustmentsByUser.set(adjustment.uid, (seasonAdjustmentsByUser.get(adjustment.uid) || 0) + signedSeconds);
    });
    const recordsByUser = new Map();
    records.forEach(record => {
        if (!recordsByUser.has(record.uid)) recordsByUser.set(record.uid, []);
        recordsByUser.get(record.uid).push(record);
    });
    // Everybody with a public profile takes part in every season (starting from 0), not only the members
    // who already studied or were adjusted in it. Hidden/private members are filtered out below.
    profiles.forEach((profile, uid) => {
        if (!recordsByUser.has(uid)) recordsByUser.set(uid, []);
    });
    seasonAdjustmentsByUser.forEach((_, uid) => {
        if (!recordsByUser.has(uid)) recordsByUser.set(uid, []);
    });
    return [...recordsByUser.entries()]
        .filter(([uid]) => profiles.get(uid)?.showMeOnLeaderboard !== false && profiles.get(uid)?.isPrivate !== true)
        .map(([uid, userRecords]) => {
            const profile = profiles.get(uid) || {};
            const stats = calculateStudyStatistics(userRecords, profile.studyTimeZone || "UTC");
            const seasonAdjustmentSeconds = seasonAdjustmentsByUser.get(uid) || 0;
            stats.totalSeconds = Math.max(0, stats.totalSeconds + seasonAdjustmentSeconds);
            const banExpiry = profile.banExpiresAt?.toMillis?.() || 0;
            const isBanned = profile.isBanned === true && (!banExpiry || banExpiry > Date.now());
            return {
                uid,
                username: profile.username || sessionNames.get(uid) || "Community Member",
                profile: { ...profile, uid, isBanned },
                isBanned,
                stats
            };
        })
        .sort((a, b) => b.stats.totalSeconds - a.stats.totalSeconds || a.username.localeCompare(b.username))
        .slice(0, LEADERBOARD_CACHE_SIZE);
}

/* Members who hid themselves (or made the account private) AFTER the cached leaderboard was built would
   otherwise stay visible for the whole cache lifetime. Two tiny equality queries (they return only the hidden
   members, normally a handful) are re-checked every couple of minutes and applied on top of the cache. */
const HIDDEN_MEMBERS_TTL_MS = 2 * 60 * 1000;
let hiddenMembersCache = { at: 0, uids: new Set() };

async function getHiddenLeaderboardUids(forceRefresh = false) {
    if (!forceRefresh && Date.now() - hiddenMembersCache.at < HIDDEN_MEMBERS_TTL_MS) return hiddenMembersCache.uids;
    const results = await Promise.allSettled([
        getDocs(query(collection(db, "publicProfiles"), where("showMeOnLeaderboard", "==", false))),
        getDocs(query(collection(db, "publicProfiles"), where("isPrivate", "==", true)))
    ]);
    const uids = new Set();
    let anySucceeded = false;
    results.forEach(result => {
        if (result.status !== "fulfilled") return;
        anySucceeded = true;
        result.value.docs.forEach(item => uids.add(item.id));
    });
    if (anySucceeded) hiddenMembersCache = { at: Date.now(), uids };
    return hiddenMembersCache.uids;
}

/* cachedOnly: just redraw from what is already loaded (used after block / unblock), never hit the network. */
async function loadWeeklyLeaderboard(currentUid, { cachedOnly = false, forceRefresh = false } = {}) {
    if (!currentUid || auth.currentUser?.uid !== currentUid) return;
    const list = document.getElementById("leaderboardList");
    if (!list) return;
    try {
        if (!leaderboardResetLoaded) await loadLeaderboardResetState();
        let entries = null;
        if (!leaderboardCache) leaderboardCache = readStoredLeaderboard();
        // A saved leaderboard cache must never survive into a different season.
        if (leaderboardCache && Number(leaderboardCache.seasonResetAtMillis || 0) !== leaderboardResetAtMillis) {
            leaderboardCache = null;
            try { localStorage.removeItem(LEADERBOARD_STORAGE_KEY); } catch {}
        }
        if (!forceRefresh && leaderboardCache && (cachedOnly || Date.now() - leaderboardCache.builtAt < LEADERBOARD_CACHE_MS)) {
            entries = leaderboardCache.entries;
        } else if (!cachedOnly) {
            if (!leaderboardLoadPromise) {
                const loading = document.createElement("p");
                loading.className = "community-loading";
                loading.textContent = "Loading leaderboard…";
                list.replaceChildren(loading);
                leaderboardLoadPromise = buildLeaderboardEntries()
                    .then(built => {
                        leaderboardCache = { builtAt: Date.now(), seasonResetAtMillis: leaderboardResetAtMillis, entries: built };
                        try { localStorage.setItem(LEADERBOARD_STORAGE_KEY, JSON.stringify(leaderboardCache)); } catch {}
                        return built;
                    })
                    .finally(() => { leaderboardLoadPromise = null; });
            }
            entries = await leaderboardLoadPromise;
        }
        if (!entries || auth.currentUser?.uid !== currentUid) return;
        const blockedUids = await getBlockedMemberUids(currentUid);
        const hiddenUids = await getHiddenLeaderboardUids(forceRefresh).catch(() => new Set());
        if (auth.currentUser?.uid !== currentUid) return;
        const ranked = entries
            .filter(member => !blockedUids.has(member.uid) && !hiddenUids.has(member.uid))
            .filter(member => member.uid !== currentUid || (leaderboardVisibilityEnabled && !accountPrivateEnabled))
            .slice(0, 10)
            .map(member => member.uid === currentUid && member.username === "Community Member" && currentProfile?.username
                ? { ...member, username: currentProfile.username }
                : member);
        renderLeaderboardRows(list, ranked, currentUid);
    } catch (error) {
        console.error("Could not load leaderboard:", error);
        list.textContent = `Could not load leaderboard (${error.code || "error"}).`;
    }
}

function renderLeaderboardRows(list, ranked, currentUid) {
    list.replaceChildren();
    if (!ranked.length) {
        const empty = document.createElement("p");
        empty.className = "community-loading";
        empty.textContent = "No members are currently visible on the leaderboard.";
        list.append(empty);
        return;
    }
    ranked.forEach((member, index) => {
        const row = document.createElement("div");
        row.className = `leaderboard-row${member.uid === currentUid ? " is-current-user" : ""}`;
        row.dataset.uid = member.uid;
        const left = document.createElement("div");
        left.className = "leaderboard-member";
        const rank = document.createElement("span");
        rank.className = `leaderboard-rank rank-${index + 1}`;
        rank.textContent = String(index + 1).padStart(2, "0");
        const name = document.createElement("strong");
        name.textContent = member.username + (member.uid === currentUid ? " (YOU)" : "");
        if (member.profile.isOwner === true) appendOwnerTag(name, "👑 OWNER");
        else if (member.profile.isOwnerWife === true) appendOwnerTag(name, "💗 OWNER'S WIFE", "owner-wife-tag");
        else if (member.profile.isAdmin === true && member.profile.adminRoleName) appendCustomAdminTag(name, member.profile);
        else if (member.profile.isAdmin === true) appendOwnerTag(name, "🛡️ ADMIN", "admin-tag");
        left.append(rank, name);
        if (member.isBanned) {
            const bannedTag = document.createElement("span");
            bannedTag.className = "leaderboard-banned-tag";
            bannedTag.textContent = "BANNED";
            left.append(bannedTag);
        }
        row.classList.toggle("is-banned", member.isBanned);
        row.tabIndex = 0;
        row.setAttribute("role", "button");
        row.setAttribute("aria-label", "View " + member.username + "'s profile");
        row.addEventListener("click", () => openFriendProfile(member.profile, null));
        row.addEventListener("keydown", event => {
            if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                openFriendProfile(member.profile, null);
            }
        });
        const actions = document.createElement("div");
        actions.className = "leaderboard-row-actions";
        const time = document.createElement("strong");
        time.className = "leaderboard-time";
        time.textContent = `${formatStudyDuration(member.stats.totalSeconds)} total`;
        time.title = `${member.stats.completedSessions} completed sessions · ${member.stats.studyDays} study days`;
        const recordsButton = document.createElement("button");
        recordsButton.type = "button";
        recordsButton.className = "leaderboard-records-btn";
        recordsButton.textContent = "VIEW ALL RECORD";
        recordsButton.setAttribute("aria-label", "View all archived leaderboard records for " + member.username);
        recordsButton.addEventListener("click", event => {
            event.stopPropagation();
            showMemberLeaderboardRecords(member.uid, member.username);
        });
        actions.append(time, recordsButton);
        row.append(left, actions);
        list.append(row);
    });
    decorateLeaderboardPremium(list, ranked.map(member => member.uid));
}

let leaderboardVisibilityEnabled = true;
let completedHistoryVisibilityEnabled = true;
let accountPrivateEnabled = false;

document.getElementById("page-blocks")?.addEventListener("click", event => {
    if (event.target.closest("#page-blocks")) loadBlockedMembers();
});

function updateAccountPrivacyButton(isPrivate) {
    const button = document.getElementById("accountPrivacyBtn");
    const status = document.getElementById("accountPrivacyStatus");
    if (button) {
        button.textContent = isPrivate ? "MAKE PUBLIC" : "MAKE PRIVATE";
        button.setAttribute("aria-pressed", String(isPrivate));
        button.disabled = false;
    }
    if (status) status.textContent = isPrivate
        ? "Only your profile photo and cover appear to other members."
        : "Your profile and study statistics are visible to other members.";
}

async function toggleAccountPrivacy() {
    const user = auth.currentUser;
    const button = document.getElementById("accountPrivacyBtn");
    if (!user || !button || button.disabled) return;
    const nextPrivate = !accountPrivateEnabled;
    button.disabled = true;
    button.textContent = "SAVING...";
    try {
        await runFirestoreOperation("update account privacy", () => updateDoc(doc(db, "publicProfiles", user.uid), {
            isPrivate: nextPrivate,
            updatedAt: serverTimestamp()
        }));
        accountPrivateEnabled = nextPrivate;
        updateAccountPrivacyButton(nextPrivate);
        invalidateLeaderboardCache();
        if (isLeaderboardPageOpen()) await loadWeeklyLeaderboard(user.uid);
        appAlert(nextPrivate ? "Your profile is now private." : "Your profile is public again.");
    } catch (error) {
        console.error("Could not update account privacy:", error);
        updateAccountPrivacyButton(accountPrivateEnabled);
        appAlert(error.code === "permission-denied"
            ? "Firestore denied changing account privacy. Publish the updated Firestore Rules."
            : error.message || "Could not update account privacy.");
    }
}
document.getElementById("accountPrivacyBtn")?.addEventListener("click", toggleAccountPrivacy);

function updateCompletedHistoryVisibilityButton(isVisible) {
    const button = document.getElementById("completedHistoryVisibilityBtn");
    const status = document.getElementById("completedHistoryVisibilityStatus");
    if (button) {
        button.textContent = isVisible ? "HIDE HISTORY" : "SHOW HISTORY";
        button.classList.toggle("is-hidden", !isVisible);
        button.setAttribute("aria-pressed", String(isVisible));
        button.disabled = false;
    }
    if (status) status.textContent = isVisible
        ? "Other members can see your completed study history."
        : "Your completed study history is hidden from other members. You can still see it here.";
}

async function toggleCompletedHistoryVisibility() {
    const user = auth.currentUser;
    const button = document.getElementById("completedHistoryVisibilityBtn");
    if (!user || !button || button.disabled) return;
    const nextVisibility = !completedHistoryVisibilityEnabled;
    button.disabled = true;
    button.textContent = "SAVING...";
    try {
        await runFirestoreOperation("update completed study history visibility", () => updateDoc(doc(db, "publicProfiles", user.uid), {
            showCompletedHistory: nextVisibility,
            updatedAt: serverTimestamp()
        }));
        completedHistoryVisibilityEnabled = nextVisibility;
        updateCompletedHistoryVisibilityButton(nextVisibility);
        appAlert(nextVisibility ? "Your completed study history is now visible on your profile." : "Your completed study history is now hidden from other members.");
    } catch (error) {
        console.error("Could not update completed history visibility:", error);
        updateCompletedHistoryVisibilityButton(completedHistoryVisibilityEnabled);
        appAlert(error.code === "permission-denied"
            ? "Firestore denied changing completed history visibility. Publish the updated Firestore Rules."
            : error.message || "Could not update completed history visibility.");
    }
}

document.getElementById("completedHistoryVisibilityBtn")
    ?.addEventListener("click", toggleCompletedHistoryVisibility);

function updateLeaderboardVisibilityButton(isVisible) {
    const button = document.getElementById("leaderboardVisibilityBtn");
    const status = document.getElementById("leaderboardVisibilityStatus");
    if (button) {
        button.textContent = isVisible ? "HIDE ME" : "SHOW ME";
        button.classList.toggle("is-hidden", !isVisible);
        button.setAttribute("aria-pressed", String(isVisible));
        button.disabled = false;
    }
    if (status) {
        status.textContent = isVisible
            ? "Your profile is visible to everyone."
            : "Your profile is hidden from the leaderboard.";
    }
}

async function toggleLeaderboardVisibility() {
    const user = auth.currentUser;
    const button = document.getElementById("leaderboardVisibilityBtn");
    if (!user || !button || button.disabled) return;

    const nextVisibility = !leaderboardVisibilityEnabled;
    button.disabled = true;
    button.textContent = "SAVING...";

    try {
        await runFirestoreOperation(
            "update own leaderboard visibility",
            () => updateDoc(doc(db, "publicProfiles", user.uid), {
                showMeOnLeaderboard: nextVisibility,
                updatedAt: serverTimestamp()
            })
        );
        leaderboardVisibilityEnabled = nextVisibility;
        updateLeaderboardVisibilityButton(nextVisibility);
        invalidateLeaderboardCache();
        hiddenMembersCache = { at: 0, uids: new Set() };
        await loadWeeklyLeaderboard(user.uid, { forceRefresh: true });
    } catch (error) {
        console.error("Could not update leaderboard visibility:", error);
        updateLeaderboardVisibilityButton(leaderboardVisibilityEnabled);
        appAlert(error.code === "permission-denied"
            ? "Firestore denied changing leaderboard visibility. Publish the updated Firestore Rules."
            : error.message || "Could not update leaderboard visibility.");
    }
}

document.getElementById("leaderboardVisibilityBtn")
    ?.addEventListener("click", toggleLeaderboardVisibility);

let studyLeaderboardUnsubscribers = [];
let studyLeaderboardUid = null;
let studyLeaderboardRefreshTimer = null;

function stopStudyLeaderboardUpdates() {
    studyLeaderboardUnsubscribers.forEach(unsubscribe => unsubscribe());
    studyLeaderboardUnsubscribers = [];
    studyLeaderboardUid = null;
    if (studyLeaderboardRefreshTimer) clearTimeout(studyLeaderboardRefreshTimer);
    studyLeaderboardRefreshTimer = null;
}

// The global leaderboard is loaded on sign-in and after the current user's
// own session finishes. Do not subscribe to entire activity collections here:
// every document change would fan out a full leaderboard reload to every client.
function initStudyLeaderboardUpdates(uid) {
    if (auth.currentUser?.uid !== uid) return;
    stopStudyLeaderboardUpdates();
    studyLeaderboardUid = uid;
    // Subscribe only to the season control document, not the large activity collections.
    const seasonUnsubscribe = onSnapshot(LEADERBOARD_CONTROL_REF(), snapshot => {
        if (auth.currentUser?.uid !== uid) return;
        const nextResetAt = snapshot.exists()
            ? (snapshot.data().resetAt?.toMillis?.() || 0)
            : 0;
        if (!leaderboardResetLoaded) {
            leaderboardResetAtMillis = nextResetAt;
            leaderboardResetLoaded = true;
            return;
        }
        if (nextResetAt === leaderboardResetAtMillis) return;
        leaderboardResetAtMillis = nextResetAt;
        invalidateLeaderboardCache();
        const period = document.getElementById("leaderboardPeriodLabel");
        if (period) period.textContent = nextResetAt
            ? "CURRENT SEASON · " + new Date(nextResetAt).toLocaleDateString()
            : "CURRENT SEASON · ALL-TIME";
        if (isLeaderboardPageOpen()) loadWeeklyLeaderboard(uid, { forceRefresh: true });
    }, error => console.warn("Leaderboard season sync failed:", error));
    studyLeaderboardUnsubscribers.push(seasonUnsubscribe);
}


/* STUDY LEAGUES + SHARED TASKS + PERSONAL TODO */
let activeLeagueId = null;
let activeLeagueData = null;

function makeInviteCode() {
    const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    const bytes = new Uint8Array(8);
    crypto.getRandomValues(bytes);
    return [...bytes].map(byte => alphabet[byte % alphabet.length]).join("");
}

let leagueInviteUnsubscribe = null;

async function sendLeagueInvite(leagueId, recipientUid) {
    const user = auth.currentUser;
    if (!user || !leagueId || !recipientUid || recipientUid === user.uid) throw new Error("Invalid invitation.");
    const leagueRef = doc(db, "leagues", leagueId);
    const leagueSnap = await getDoc(leagueRef);
    if (!leagueSnap.exists()) throw new Error("This league no longer exists.");
    const league = leagueSnap.data();
    if (!(league.memberUids || []).includes(user.uid)) throw new Error("You must be a league member to invite friends.");
    if ((league.memberUids || []).includes(recipientUid)) throw new Error("This friend is already in the league.");
    // Do not getDoc() the deterministic invite document to test whether it exists:
    // Firestore evaluates read rules for missing documents too, and the rule for
    // leagueInvites relies on resource.data.senderUid/recipientUid. Instead, query
    // only this sender's invitations (which is explicitly permitted by the rules).
    const existingInvites = await getDocs(query(
        collection(db, "leagueInvites"),
        where("senderUid", "==", user.uid),
        where("leagueId", "==", leagueId),
        where("recipientUid", "==", recipientUid)
    ));
    const existing = existingInvites.docs.find(item => item.id === `${leagueId}_${recipientUid}`);
    if (existing?.data()?.status === "pending") {
        throw new Error("This friend already has a pending invitation.");
    }

    const inviteId = `${leagueId}_${recipientUid}`;
    const inviteRef = doc(db, "leagueInvites", inviteId);
    const invitePayload = {
        leagueId,
        leagueName: league.name || "Study League",
        senderUid: user.uid,
        senderUsername: currentProfile?.username || "Member",
        recipientUid,
        status: "pending",
        createdAt: serverTimestamp()
    };

    // setDoc creates a new invitation or updates a previous declined/accepted one.
    // The Firestore rules allow the sender to reopen only a responded invitation.
    await setDoc(inviteRef, invitePayload);
}

async function respondLeagueInvite(inviteId, accept) {
    const uid = auth.currentUser?.uid;
    if (!uid) return;
    const inviteRef = doc(db, "leagueInvites", inviteId);
    try {
        await runTransaction(db, async tx => {
            const inviteSnap = await tx.get(inviteRef);
            if (!inviteSnap.exists()) throw new Error("This invitation no longer exists.");
            const invite = inviteSnap.data();
            if (invite.recipientUid !== uid || invite.status !== "pending") throw new Error("This invitation is no longer available.");
            if (!accept) {
                tx.update(inviteRef, { status: "declined", respondedAt: serverTimestamp() });
                return;
            }
            const leagueRef = doc(db, "leagues", invite.leagueId);
            const leagueSnap = await tx.get(leagueRef);
            if (!leagueSnap.exists()) throw new Error("This league no longer exists.");
            const league = leagueSnap.data();
            const members = Array.isArray(league.memberUids) ? league.memberUids : [];
            if (members.includes(uid)) throw new Error("You are already a member of this league.");
            if (members.length >= 100) throw new Error("This league is full.");
            const nextStarts = { ...(league.memberRankingStarts || {}) };
            if (league.rankingFromZero === true) nextStarts[uid] = serverTimestamp();
            tx.update(leagueRef, {
                memberUids: [...members, uid],
                ...(league.rankingFromZero === true ? { memberRankingStarts: nextStarts } : {})
            });
            tx.update(inviteRef, { status: "accepted", respondedAt: serverTimestamp() });
        });
        if (accept) {
            const inviteSnap = await getDoc(inviteRef);
            const leagueId = inviteSnap.data()?.leagueId;
            if (leagueId) {
                const leagueSnap = await getDoc(doc(db, "leagues", leagueId));
                if (leagueSnap.exists()) await openLeague(leagueId, leagueSnap.data());
            }
        }
    } catch (error) {
        console.error("League invitation response failed:", error);
        appAlert(`Could not ${accept ? "join" : "decline"} league invitation: ${error.message || error.code}`);
    }
}

function initLeagueInvites(uid) {
    if (leagueInviteUnsubscribe) leagueInviteUnsubscribe();
    const inbox = document.getElementById("leagueInvitesList");
    const badge = document.getElementById("leagueInviteCount");
    if (!inbox) return;
    leagueInviteUnsubscribe = onSnapshot(query(collection(db, "leagueInvites"), where("recipientUid", "==", uid), where("status", "==", "pending")), snap => {
        if (auth.currentUser?.uid !== uid) return;
        inbox.replaceChildren();
        if (badge) badge.textContent = String(snap.size);
        updateNavNotificationBadge("league", snap.size);
        if (snap.empty) { inbox.textContent = "Your league inbox is empty."; return; }
        snap.forEach(item => {
            const data = item.data();
            const row = document.createElement("div"); row.className = "study-invite-row league-invite-row";
            const details = document.createElement("div");
            const title = document.createElement("strong"); title.textContent = `${data.senderUsername || "A friend"} invited you to a league`;
            const subtitle = document.createElement("small"); subtitle.textContent = data.leagueName || "Study League";
            details.append(title, subtitle);
            const actions = document.createElement("div"); actions.className = "study-invite-actions";
            const join = document.createElement("button"); join.type = "button"; join.className = "mini-action accept"; join.textContent = "JOIN";
            join.addEventListener("click", async () => { join.disabled = true; await respondLeagueInvite(item.id, true); });
            const decline = document.createElement("button"); decline.type = "button"; decline.className = "mini-action"; decline.textContent = "DECLINE";
            decline.addEventListener("click", () => respondLeagueInvite(item.id, false));
            actions.append(join, decline); row.append(details, actions); inbox.append(row);
        });
    }, error => { console.error("League inbox listener failed:", error); inbox.textContent = `Could not load league invitations (${error.code || "error"}).`; });
}

async function loadMyLeagues() {
    const list = document.getElementById("myLeaguesList");
    if (!list || !auth.currentUser) return;
    list.textContent = "Loading leagues...";
    try {
        const snap = await runFirestoreOperation("query leagues where memberUids array-contains the signed-in UID",
            () => getDocs(query(collection(db, "leagues"), where("memberUids", "array-contains", auth.currentUser.uid))));
        list.replaceChildren();
        if (snap.empty) { list.textContent = "You are not in a league yet. Create one or join with a code."; return; }
        snap.forEach(item => {
            const league = item.data();
            const row = document.createElement("div"); row.className = "friend-list-row";
            const title = document.createElement("strong"); title.textContent = league.name || "Study League";
            const button = document.createElement("button"); button.className = "mini-action"; button.textContent = "OPEN";
            button.addEventListener("click", () => openLeague(item.id, league));
            row.append(title, button); list.append(row);
        });
        if (!activeLeagueId && !snap.empty) openLeague(snap.docs[0].id, snap.docs[0].data());
    } catch (error) {
        logFirestoreFailure("query leagues where memberUids array-contains the signed-in UID", error);
        list.textContent = `Could not load leagues (${error.code || error.message}).`;
    }
}

async function createLeague() {
    const user = auth.currentUser;
    const name = document.getElementById("leagueNameInput").value.trim();
    const status = document.getElementById("leagueCreateStatus");
    if (!user || name.length < 3) { status.textContent = "Enter a league name with at least 3 characters."; return; }
    const btn = document.getElementById("createLeagueBtn"); btn.disabled = true; btn.textContent = "CREATING...";
    try {
        const code = makeInviteCode();
        const ref = doc(collection(db, "leagues"));
        const rankingFromZero = document.getElementById("leagueRankingFromZeroInput")?.checked === true;
        const league = {
            name, ownerUid: user.uid, inviteCode: code, memberUids: [user.uid],
            rankingFromZero,
            memberRankingStarts: rankingFromZero ? { [user.uid]: serverTimestamp() } : {},
            createdAt: serverTimestamp()
        };
        await setDoc(ref, league);
        const createdLeagueSnap = await getDoc(ref);
        status.textContent = `League created! Invite code: ${code}`;
        document.getElementById("leagueNameInput").value = "";
        await loadMyLeagues();
        await openLeague(ref.id, createdLeagueSnap.exists() ? createdLeagueSnap.data() : { ...league, createdAt: new Date() });
    } catch (error) { console.error(error); status.textContent = `Could not create league (${error.code || "error"}): ${error.message || "Unknown error"}. Firebase project: fantzawya-3ama. Check Firestore Rules in this exact project.`; }
    finally { btn.disabled = false; btn.textContent = "CREATE LEAGUE"; }
}

async function joinLeague() {
    const user = auth.currentUser;
    const code = document.getElementById("leagueCodeInput").value.trim().toUpperCase();
    const status = document.getElementById("leagueJoinStatus");
    if (!user || !code) { status.textContent = "Enter an invite code."; return; }
    const btn = document.getElementById("joinLeagueBtn"); btn.disabled = true; btn.textContent = "JOINING...";
    try {
        const matches = await runFirestoreOperation("query leagues by inviteCode",
            () => getDocs(query(collection(db, "leagues"), where("inviteCode", "==", code))));
        if (matches.empty) throw new Error("Invite code not found. Check the code and try again.");
        const leagueDoc = matches.docs[0]; const league = leagueDoc.data();
        if ((league.memberUids || []).includes(user.uid)) throw new Error("You are already a member of this league.");
        const joinedAt = serverTimestamp();
        const memberRankingStarts = { ...(league.memberRankingStarts || {}) };
        if (league.rankingFromZero === true) memberRankingStarts[user.uid] = joinedAt;
        await runFirestoreOperation("add the signed-in UID to leagues/{leagueId}.memberUids",
            () => updateDoc(doc(db, "leagues", leagueDoc.id), {
                memberUids: [...(league.memberUids || []), user.uid],
                ...(league.rankingFromZero === true ? { memberRankingStarts } : {})
            }));
        status.textContent = `Joined ${league.name}!`;
        document.getElementById("leagueCodeInput").value = "";
        await loadMyLeagues();
        const joinedLeagueSnap = await getDoc(doc(db, "leagues", leagueDoc.id));
        await openLeague(leagueDoc.id, joinedLeagueSnap.exists() ? joinedLeagueSnap.data() : { ...league, memberUids: [...(league.memberUids || []), user.uid], ...(league.rankingFromZero === true ? { memberRankingStarts } : {}) });
    } catch (error) { console.error(error); status.textContent = `Could not join: ${error.code || error.message}`; }
    finally { btn.disabled = false; btn.textContent = "JOIN LEAGUE"; }
}

async function openLeague(leagueId, league) {
    activeLeagueId = leagueId; activeLeagueData = league;
    const sendInviteButton = document.getElementById("sendLeagueInviteBtn"); if (sendInviteButton) sendInviteButton.disabled = false;
    document.getElementById("activeLeagueTitle").textContent = league.name || "Study League";
    document.getElementById("activeLeagueCode").textContent = `Invite code: ${league.inviteCode || "—"} • ${league.rankingFromZero === true ? "Counts real study sessions only from each member's join date; admin-added time is excluded." : "Ranking includes all-time study history and profile time adjustments."} Share this code with friends.`;
    await renderLeagueManagement();
    await Promise.all([loadLeagueTasks(), loadLeagueRanking()]);
}


async function updateLeagueMembership(action, targetUid = null) {
    const user = auth.currentUser;
    if (!user || !activeLeagueId || !activeLeagueData) return;
    const ref = doc(db, "leagues", activeLeagueId);
    try {
        await runTransaction(db, async tx => {
            const snap = await tx.get(ref);
            if (!snap.exists()) throw new Error("This league no longer exists.");
            const league = snap.data();
            const members = Array.isArray(league.memberUids) ? league.memberUids : [];
            if (!members.includes(user.uid)) throw new Error("You are no longer a member of this league.");
            const isOwner = league.ownerUid === user.uid;
            let nextMembers = [...members];
            let nextOwner = league.ownerUid;
            if (action === "leave") {
                nextMembers = members.filter(uid => uid !== user.uid);
                if (isOwner) nextOwner = nextMembers[0] || null;
            } else if (action === "kick") {
                if (!isOwner || !targetUid || targetUid === user.uid || !members.includes(targetUid)) throw new Error("Only the owner can remove another member.");
                nextMembers = members.filter(uid => uid !== targetUid);
            } else if (action === "transfer") {
                if (!isOwner || !targetUid || targetUid === user.uid || !members.includes(targetUid)) throw new Error("Choose a current member to become the owner.");
                nextOwner = targetUid;
            }
            if (action === "leave" && nextMembers.length === 0) {
                if (!isOwner) throw new Error("The league owner must close an empty league.");
                tx.delete(ref);
            } else {
                tx.update(ref, { memberUids: nextMembers, ownerUid: nextOwner });
            }
        });
        if (action === "leave") {
            activeLeagueId = null; activeLeagueData = null;
            document.getElementById("activeLeagueTitle").textContent = "League details";
            document.getElementById("activeLeagueCode").textContent = "You left this league. Your personal study history and achievements are unchanged.";
            document.getElementById("leagueTasksList").textContent = "Select a league to view its tasks.";
            document.getElementById("leagueRankingList").textContent = "Select a league to view its ranking.";
        }
        await loadMyLeagues();
        if (activeLeagueId) {
            const latest = await getDoc(ref);
            if (latest.exists()) { activeLeagueData = latest.data(); await openLeague(activeLeagueId, activeLeagueData); }
        }
    } catch (error) { console.error("League membership action failed:", error); appAlert(`Could not update league: ${error.message || error.code}`); }
}

async function renderLeagueManagement() {
    const host = document.getElementById("leagueManagement");
    if (!host || !activeLeagueData || !auth.currentUser) return;

    host.replaceChildren();
    const uid = auth.currentUser.uid;
    const members = Array.isArray(activeLeagueData.memberUids) ? activeLeagueData.memberUids : [];
    const isOwner = activeLeagueData.ownerUid === uid;

    const heading = document.createElement("div");
    heading.className = "league-management-heading";
    const role = document.createElement("strong");
    role.textContent = isOwner ? "👑 YOU ARE THE LEAGUE OWNER" : "LEAGUE MEMBERS";
    const roleNote = document.createElement("small");
    roleNote.textContent = isOwner
        ? "Manage members below. You can transfer ownership or remove a member."
        : "Only the league owner can manage members.";
    heading.append(role, roleNote);
    host.append(heading);

    const leave = document.createElement("button");
    leave.type = "button";
    leave.className = "community-action-btn league-leave-btn";
    leave.textContent = "LEAVE LEAGUE";
    leave.addEventListener("click", async () => {
        const confirmed = await showAppPopup(
            "Leave this league? Your personal study history and achievements will remain saved.",
            { confirm: true, title: "Leave League", okLabel: "LEAVE LEAGUE", cancelLabel: "CANCEL" }
        );
        if (confirmed) await updateLeagueMembership("leave");
    });
    host.append(leave);

    const otherMembers = members.filter(memberUid => memberUid !== uid);
    const profiles = await Promise.all(otherMembers.map(memberUid =>
        getDoc(doc(db, "publicProfiles", memberUid)).catch(() => null)));
    const names = new Map(otherMembers.map((memberUid, index) => {
        const profile = profiles[index];
        return [memberUid, profile?.exists() ? (profile.data().username || `Member • ${memberUid.slice(0, 7)}`) : `Member • ${memberUid.slice(0, 7)}`];
    }));

    if (isOwner && otherMembers.length) {
        const admin = document.createElement("div");
        admin.className = "league-owner-tools";
        const label = document.createElement("label");
        label.textContent = "SELECT MEMBER TO MANAGE";
        const select = document.createElement("select");
        select.className = "league-member-select";
        otherMembers.forEach(memberUid => {
            const option = document.createElement("option");
            option.value = memberUid;
            option.textContent = names.get(memberUid);
            select.append(option);
        });
        const actions = document.createElement("div");
        actions.className = "league-owner-actions";
        const transfer = document.createElement("button");
        transfer.type = "button";
        transfer.className = "community-action-btn league-transfer-action";
        transfer.textContent = "TRANSFER OWNERSHIP";
        transfer.addEventListener("click", async () => {
            const targetUid = select.value;
            if (!targetUid) return;
            const confirmed = await showAppPopup(
                `Transfer league ownership to ${names.get(targetUid)}? You will remain a member.`,
                { confirm: true, title: "Transfer Ownership", okLabel: "TRANSFER", cancelLabel: "CANCEL" }
            );
            if (confirmed) await updateLeagueMembership("transfer", targetUid);
        });
        const kick = document.createElement("button");
        kick.type = "button";
        kick.className = "community-action-btn league-remove-action";
        kick.textContent = "REMOVE MEMBER";
        kick.addEventListener("click", async () => {
            const targetUid = select.value;
            if (!targetUid) return;
            const confirmed = await showAppPopup(
                `Remove ${names.get(targetUid)} from this league? Their personal study history and achievements will remain saved.`,
                { confirm: true, title: "Remove Member", okLabel: "REMOVE MEMBER", cancelLabel: "CANCEL" }
            );
            if (confirmed) await updateLeagueMembership("kick", targetUid);
        });
        actions.append(transfer, kick);
        admin.append(label, select, actions);
        host.append(admin);
    }

    const title = document.createElement("strong");
    title.className = "league-members-title";
    title.textContent = `MEMBERS (${members.length})`;
    host.append(title);
    if (!members.length) {
        const empty = document.createElement("p");
        empty.className = "community-note";
        empty.textContent = "No members are currently in this league.";
        host.append(empty);
        return;
    }
    members.forEach(memberUid => {
        const row = document.createElement("div");
        row.className = "friend-list-row league-member-row";
        const label = document.createElement("strong");
        label.className = "league-member-name";
        label.textContent = `${memberUid === uid ? (currentProfile?.username || "You") : (names.get(memberUid) || `Member • ${memberUid.slice(0, 7)}`)}${memberUid === uid ? " (YOU)" : ""}${memberUid === activeLeagueData.ownerUid ? " · 👑 OWNER" : ""}`;
        row.append(label);
        host.append(row);
    });
}

async function loadLeagueTasks() {
    const list = document.getElementById("leagueTasksList");
    if (!activeLeagueId || !list) return;
    list.textContent = "Loading tasks...";
    try {
        const snap = await runFirestoreOperation("read leagues/{leagueId}/tasks as a league member",
            () => getDocs(collection(db, "leagues", activeLeagueId, "tasks")));
        list.replaceChildren();
        if (snap.empty) { list.textContent = "No shared tasks yet. Add the first one above."; return; }
        snap.forEach(taskDoc => {
            const task = taskDoc.data(); const row = document.createElement("div"); row.className = "friend-list-row";
            const label = document.createElement("strong"); label.textContent = task.title || "Task";
            const count = document.createElement("small"); count.textContent = `${(task.completedBy || []).length}/${(activeLeagueData.memberUids || []).length} completed`;
            const button = document.createElement("button"); button.className = "mini-action";
            const done = (task.completedBy || []).includes(auth.currentUser.uid);
            button.textContent = done ? "DONE ✓" : "MARK DONE"; button.disabled = done;
            button.addEventListener("click", async () => {
                try { await updateDoc(doc(db, "leagues", activeLeagueId, "tasks", taskDoc.id), { completedBy: [...(task.completedBy || []), auth.currentUser.uid] }); await loadLeagueTasks(); }
                catch (error) { appAlert(`Could not update task: ${error.code || error.message}`); }
            });
            row.append(label, count, button); list.append(row);
        });
    } catch (error) {
        console.error("Could not load or render league tasks:", error);
        list.textContent = `Could not load league tasks (${error.code || error.message}).`;
    }
}

async function addLeagueTask() {
    const title = document.getElementById("leagueTaskInput").value.trim();
    if (!activeLeagueId || !title) return;
    try {
        await addDoc(collection(db, "leagues", activeLeagueId, "tasks"), { title, createdBy: auth.currentUser.uid, createdAt: serverTimestamp(), completedBy: [] });
        document.getElementById("leagueTaskInput").value = "";
        await loadLeagueTasks();
    } catch (error) { appAlert(`Could not add task: ${error.code || error.message}`); }
}

const LEAGUE_RANKING_CACHE_MS = 10 * 60 * 1000;

function renderLeagueRanking(list, ranked, ownerUids, adminUids, rankingFromZero) {
        list.replaceChildren();
        ranked.forEach((member, i) => { const row = document.createElement("div"); row.className = "friend-list-row"; const name = document.createElement("strong"); name.textContent = `${i+1}. ${member.username}${member.uid === auth.currentUser.uid ? " (YOU)" : ""}`; if (ownerUids.has(member.uid)) appendOwnerTag(name, "👑 OWNER"); else if (adminUids.has(member.uid)) appendOwnerTag(name, "🛡️ ADMIN", "admin-tag"); const time = document.createElement("small"); time.textContent = `${formatStudyDuration(member.stats.totalSeconds)} total · ${member.stats.completedSessions} sessions · ${member.stats.studyDays} study days`; time.title = rankingFromZero
            ? "Actual completed study sessions since this member joined. Admin-added time and profile-level adjustments are excluded; profile totals are unchanged."
            : "All-time completed study sessions, including profile-level admin time adjustments."; row.append(name,time); list.append(row); });
}

async function loadLeagueRanking() {
    const list = document.getElementById("leagueRankingList");
    if (!activeLeagueData || !list) return;
    list.textContent = activeLeagueData.rankingFromZero === true ? "Calculating study time since each member joined..." : "Calculating all-time study totals...";
    try {
        const members = new Map((activeLeagueData.memberUids || []).map(uid => [uid, { uid, username: "Member" }]));
        const blockedUids = await getBlockedMemberUids(auth.currentUser.uid);
        blockedUids.forEach(uid => members.delete(uid));
        const memberUids = [...members.keys()];
        const cacheKey = `fantzawya.league.v1.${auth.currentUser.uid}.${activeLeagueId}`;
        const signature = JSON.stringify([[...memberUids].sort(), activeLeagueData.rankingFromZero === true]);
        const rankingFromZero = activeLeagueData.rankingFromZero === true;
        try {
            const cached = JSON.parse(localStorage.getItem(cacheKey));
            if (cached && cached.signature === signature && Date.now() - cached.builtAt < LEAGUE_RANKING_CACHE_MS) {
                renderLeagueRanking(list, cached.ranked, new Set(cached.ownerUids), new Set(cached.adminUids), rankingFromZero);
                return;
            }
        } catch {}
        // Restrict both activity reads to this league's members. Reading the
        // entire studySessions collection here caused unnecessary reads that
        // grew with every user's activity across the app.
        const timerSessionQueries = [];
        const roomSessionQueries = [];
        for (let i = 0; i < memberUids.length; i += 30) {
            const uidChunk = memberUids.slice(i, i + 30);
            timerSessionQueries.push(getDocs(query(
                collection(db, "studySessions"),
                where("uid", "in", uidChunk)
            )));
            roomSessionQueries.push(getDocs(query(
                collection(db, "studyRoomCompletions"),
                where("uid", "in", uidChunk)
            )));
        }
        const [timerSessionSnaps, roomSessionSnaps] = await Promise.all([
            Promise.all(timerSessionQueries),
            Promise.all(roomSessionQueries)
        ]);
        const timerDocs = timerSessionSnaps.flatMap(snapshot => snapshot.docs);
        const roomDocs = roomSessionSnaps.flatMap(snapshot => snapshot.docs);
        const records = normalizeStudyRecords(timerDocs, roomDocs);
        const rankingStarts = activeLeagueData.memberRankingStarts || {};
        const recordsForLeague = activeLeagueData.rankingFromZero === true
            ? records.map(record => {
                const baseline = rankingStarts[record.uid];
                const baselineMs = baseline && typeof baseline.toMillis === "function" ? baseline.toMillis() : (baseline instanceof Date ? baseline.getTime() : (typeof baseline === "number" ? baseline : Date.parse(baseline || "")));
                if (!Number.isFinite(baselineMs) || baselineMs <= 0) return null;
                const endMs = Number(record.endedAtMillis) || 0;
                const originalDuration = Math.max(0, Number(record.durationSeconds) || 0);
                const startMs = Number(record.startedAtMillis) > 0 ? Number(record.startedAtMillis) : endMs - originalDuration * 1000;
                const countedStart = Math.max(startMs, baselineMs);
                const countedSeconds = Math.max(0, Math.floor((endMs - countedStart) / 1000));
                return countedSeconds > 0 ? { ...record, durationSeconds: Math.min(originalDuration, countedSeconds) } : null;
            }).filter(Boolean)
            : records;
        timerDocs.forEach(item => {
            const data = item.data();
            const member = members.get(data.uid);
            if (member && data.username) member.username = data.username;
        });
        const profiles = await Promise.all([...members.keys()].map(uid => getDoc(doc(db, "publicProfiles", uid))));
        const ownerUids = new Set();
        const adminUids = new Set();
        const profileDataByUid = new Map();
        profiles.forEach(p => {
            if (!p.exists() || !members.has(p.id)) return;
            profileDataByUid.set(p.id, p.data());
            members.get(p.id).username = p.data().username || members.get(p.id).username;
            if (p.data().isOwner === true) ownerUids.add(p.id);
            if (p.data().isAdmin === true) adminUids.add(p.id);
        });
        const recordsByUser = new Map();
        recordsForLeague.forEach(record => {
            if (!members.has(record.uid)) return;
            if (!recordsByUser.has(record.uid)) recordsByUser.set(record.uid, []);
            recordsByUser.get(record.uid).push(record);
        });
        members.forEach(member => {
            const memberProfile = profileDataByUid.get(member.uid) || {};
            member.stats = calculateStudyStatistics(recordsByUser.get(member.uid) || [], memberProfile.studyTimeZone || "UTC");
            // Zero-based league rankings use only real study-session records after this member joined.
            // Admin-added credits and profile-level time adjustments never inflate or reduce this league score.
            if (activeLeagueData.rankingFromZero !== true) {
                const penaltySeconds = Math.max(0, Math.floor(Number(memberProfile.studyTimePenaltySeconds) || 0));
                const creditSeconds = Math.max(0, Math.floor(Number(memberProfile.studyTimeCreditSeconds) || 0));
                member.stats.totalSeconds = Math.max(0, member.stats.totalSeconds - penaltySeconds + creditSeconds);
            }
        });
        const ranked = [...members.values()].sort((a,b) => b.stats.totalSeconds-a.stats.totalSeconds || a.username.localeCompare(b.username));
        try {
            localStorage.setItem(cacheKey, JSON.stringify({
                builtAt: Date.now(),
                signature,
                ranked: ranked.map(({ uid, username, stats }) => ({ uid, username, stats: {
                    totalSeconds: stats.totalSeconds, completedSessions: stats.completedSessions, studyDays: stats.studyDays
                } })),
                ownerUids: [...ownerUids],
                adminUids: [...adminUids]
            }));
        } catch {}
        renderLeagueRanking(list, ranked, ownerUids, adminUids, rankingFromZero);
    } catch (error) { console.error(error); list.textContent = `Could not calculate ranking (${error.code || error.message}).`; }
}

async function loadTodoList() {
    const list = document.getElementById("todoList");
    if (!list || !auth.currentUser) return;
    list.textContent = "Loading your tasks...";
    try {
        const snap = await getDocs(collection(db, "users", auth.currentUser.uid, "todos"));
        const items = snap.docs.map(d => ({ id: d.id, ...d.data() })).sort((a,b) => (a.completed === b.completed ? String(a.dueAt || "9999").localeCompare(String(b.dueAt || "9999")) : (a.completed ? 1 : -1)));
        list.replaceChildren();
        if (!items.length) { list.textContent = "Your list is empty. Add your first task above."; return; }
        items.forEach(item => {
            const row = document.createElement("div"); row.className = `todo-note-row${item.completed ? " is-completed" : ""}`;
            const check = document.createElement("button"); check.type = "button"; check.className = "todo-check"; check.textContent = item.completed ? "✓" : ""; check.setAttribute("aria-label", item.completed ? "Mark task as not completed" : "Mark task as completed");
            check.addEventListener("click", async () => { try { await updateDoc(doc(db,"users",auth.currentUser.uid,"todos",item.id),{completed:!item.completed,updatedAt:serverTimestamp()}); await loadTodoList(); } catch(e) { appAlert(e.message); } });
            const content = document.createElement("div"); content.className = "todo-content";
            const title = document.createElement("strong"); title.textContent = item.title || "Untitled task";
            const note = document.createElement("small"); note.textContent = item.note || "";
            const due = document.createElement("small");
            if (item.dueAt) { const time = new Date(item.dueAt); const remaining = time.getTime()-Date.now(); due.textContent = remaining < 0 && !item.completed ? `Overdue • ${time.toLocaleString()}` : `Due • ${time.toLocaleString()}`; due.classList.toggle("todo-overdue", remaining < 0 && !item.completed); }
            content.append(title); if (item.note) content.append(note); if (item.dueAt) content.append(due);
            const del = document.createElement("button"); del.type = "button"; del.className = "todo-delete"; del.textContent = "×"; del.title = "Delete task"; del.addEventListener("click", async () => { try { await deleteDoc(doc(db,"users",auth.currentUser.uid,"todos",item.id)); await loadTodoList(); } catch(e) { appAlert(e.message); } });
            row.append(check,content,del); list.append(row);
        });
    } catch (error) { console.error(error); list.textContent = `Could not load tasks (${error.code || error.message}).`; }
}

async function addTodo() {
    const title = document.getElementById("todoTitleInput").value.trim();
    const note = document.getElementById("todoNoteInput").value.trim();
    const dueAt = document.getElementById("todoDueInput").value;
    const status = document.getElementById("todoStatus");
    if (!title) { status.textContent = "Enter a task title first."; return; }
    try {
        await addDoc(collection(db,"users",auth.currentUser.uid,"todos"), { title, note, dueAt, completed:false, createdAt:serverTimestamp(), updatedAt:serverTimestamp() });
        document.getElementById("todoTitleInput").value = ""; document.getElementById("todoNoteInput").value = ""; document.getElementById("todoDueInput").value = "";
        status.textContent = "Task saved to your account."; await loadTodoList();
    } catch (error) { console.error(error); status.textContent = `Could not save task (${error.code || error.message}).`; }
}

async function openLeagueInvitePicker() {
    if (!activeLeagueId || !auth.currentUser) { appAlert("Open a league first."); return; }
    if (!studyFriendsCache.length) await loadStudyFriends(auth.currentUser.uid);
    const existing = document.getElementById("leagueInvitePickerModal");
    existing?.remove();
    const modal = document.createElement("div");
    modal.id = "leagueInvitePickerModal"; modal.className = "friend-profile-modal";
    modal.innerHTML = `<div class="friend-profile-backdrop" data-close-league-picker></div><section class="friend-profile-card league-invite-picker-card" role="dialog" aria-modal="true"><button class="friend-profile-close" type="button" data-close-league-picker aria-label="Close">×</button><h3>Send League Invitation</h3><p class="community-note">Choose friends to invite to <strong></strong>.</p><div class="league-invite-picker-list"></div><p class="community-note league-invite-picker-status"></p><button type="button" class="community-action-btn league-invite-picker-send">SEND INVITATIONS</button></section>`;
    modal.querySelector("strong").textContent = activeLeagueData?.name || "Study League";
    const list = modal.querySelector(".league-invite-picker-list");
    const members = new Set(activeLeagueData?.memberUids || []);
    const friends = studyFriendsCache.filter(friend => !members.has(friend.uid));
    if (!friends.length) list.textContent = "No friends available to invite. Add friends first or everyone is already in this league.";
    friends.forEach(friend => {
        const label = document.createElement("label"); label.className = "league-invite-picker-option";
        const checkbox = document.createElement("input"); checkbox.type = "checkbox"; checkbox.value = friend.uid;
        const name = document.createElement("span"); name.textContent = `${friend.username || "Friend"} (@${friend.username || "member"})`;
        label.append(checkbox, name); list.append(label);
    });
    modal.addEventListener("click", event => { if (event.target.closest("[data-close-league-picker]")) modal.remove(); });
    modal.querySelector(".league-invite-picker-send").addEventListener("click", async event => {
        const button = event.currentTarget; const status = modal.querySelector(".league-invite-picker-status");
        const selected = [...list.querySelectorAll("input:checked")].map(input => input.value);
        if (!selected.length) { status.textContent = "Choose at least one friend."; return; }
        button.disabled = true; status.textContent = "Sending invitations...";
        let sent = 0; const errors = [];
        for (const uid of selected) {
            try { await sendLeagueInvite(activeLeagueId, uid); sent++; }
            catch (error) { errors.push(error.message || error.code || "Failed"); }
        }
        status.textContent = `${sent} invitation(s) sent.${errors.length ? ` ${errors.join("; ")}` : ""}`;
        button.disabled = false;
        if (sent && !errors.length) setTimeout(() => modal.remove(), 900);
    });
    document.body.append(modal);
}

document.getElementById("sendLeagueInviteBtn")?.addEventListener("click", openLeagueInvitePicker);
document.getElementById("createLeagueBtn")?.addEventListener("click", createLeague);
document.getElementById("joinLeagueBtn")?.addEventListener("click", joinLeague);
document.getElementById("addLeagueTaskBtn")?.addEventListener("click", addLeagueTask);
document.getElementById("addTodoBtn")?.addEventListener("click", addTodo);


countdownModeBtn.addEventListener("click", () => setTimerMode("countdown"));
untilModeBtn?.addEventListener("click", () => setTimerMode("until"));
untilDateTimeInput?.addEventListener("change", () => { if (activeSession || timerMode !== "until") return; try { timerDisplay.textContent = formatDuration(getSelectedUntilSeconds()); setTimerMessage("Until time updated."); } catch (error) { setTimerMessage(error.message, true); } });
stopwatchModeBtn.addEventListener("click", () => setTimerMode("stopwatch"));
[timerHoursInput, timerMinutesInput, timerSecondsInput, timerBreakIntervalHoursInput,
    timerBreakIntervalMinutesInput, timerBreakMinutesInput].forEach(input => {
    input.addEventListener("input", () => {
        if (activeSession || timerMode !== "countdown") return;
        try {
            timerDisplay.textContent = formatDuration(getSelectedCountdownSeconds());
        } catch {
            timerDisplay.textContent = "00:00:00";
        }
    });
    input.addEventListener("change", applyTimerSettings);
});
timerStartBtn.addEventListener("click", startStudySession);
timerPauseBtn.addEventListener("click", pauseStudySession);
timerResumeBtn.addEventListener("click", resumeStudySession);
timerFinishBtn.addEventListener("click", () => finishStudySession());
timerResetBtn.addEventListener("click", resetStudySession);
timerStartBreakBtn.addEventListener("click", startManualBreak);
timerStartStudyBtn.addEventListener("click", startManualStudy);
timerAddTimeSelect.addEventListener("change", renderTimerControls);
timerAddTimeBtn.addEventListener("click", addSelectedTime);


/* RESTORE AUTH SESSION */
function stopAuthenticatedSubscriptions() {
    if (countdownInterval) clearInterval(countdownInterval);
    countdownInterval = null;
    stopTimerTicker();
    stopPrayerReminderSystem();

    [
        studyRoomUnsubscribe,
        studyInviteUnsubscribe,
        leagueInviteUnsubscribe,
        friendNavNotificationUnsubscribe,
        activeStudyRoomUnsubscribe,
        activeStudyRoomRemovalUnsubscribe,
        studyRoomChatUnsubscribe,
        studyRoomStatsUnsubscribe,
        studySessionStatsUnsubscribe,
        studyPenaltyStatsUnsubscribe,
        fantzawyaPublicProfileStatsUnsubscribe
    ].forEach(unsubscribe => unsubscribe?.());
    studyRoomUnsubscribe = null;
    studyInviteUnsubscribe = null;
    leagueInviteUnsubscribe = null;
    friendNavNotificationUnsubscribe = null;
    friendNavNotificationUid = null;
    updateNavNotificationBadge("friends", 0);
    updateNavNotificationBadge("league", 0);
    activeStudyRoomUnsubscribe = null;
    activeStudyRoomRemovalUnsubscribe = null;
    studyRoomChatUnsubscribe = null;
    studyRoomStatsUnsubscribe = null;
    studySessionStatsUnsubscribe = null;
    studyPenaltyStatsUnsubscribe = null;
    stopLiveStudyQueries();
    fantzawyaPublicProfileStatsUnsubscribe = null;
    fantzawyaPublicProfileStatsWatchedUid = null;
    stopStudyLeaderboardUpdates();
    stopFriendStudyStats();

    if (studyStatsDayInterval) clearInterval(studyStatsDayInterval);
    studyStatsDayInterval = null;
    studyStatsDayUid = null;
    studyStatsCurrentDay = null;
    if (studyStatsRefreshTimer) clearTimeout(studyStatsRefreshTimer);
    studyStatsRefreshTimer = null;
    if (studyRoomTicker) clearInterval(studyRoomTicker);
    studyRoomTicker = null;

    activeSession = null;
    finishingSession = false;
    startingSession = false;
    currentProfile = null;
    dashboardLoadedUid = null;
    activeStudyRoomId = null;
    activeStudyRoomData = null;
    activeStudyRoomProfiles.clear();
    studyRoomProfileLoads.clear();
    studyRoomActionPending = false;
    endingStudyRoom = false;
    const liveRoomPanel = document.getElementById("studyRoomLivePanel");
    if (liveRoomPanel) liveRoomPanel.hidden = true;
    closeFriendProfileModal();
}



/* =========================================================
   FANTZAWYA ADMIN PANEL — OWNER / ADMIN ACCESS
========================================================= */

let fantzawyaAdminRole = "none";
let fantzawyaAdminRoleData = null;
let fantzawyaAdminRoleDefinition = null;
let fantzawyaAdminWatchedUid = null;
let fantzawyaAdminRoleUnsubscribe = null;
let fantzawyaAdminPanel = null;
let fantzawyaAdminPanelLoading = false;
let fantzawyaStudyPenaltyUnsubscribe = null;
let fantzawyaStudyPenaltyWatchedUid = null;
let fantzawyaPublicProfileStatsUnsubscribe = null;
let fantzawyaPublicProfileStatsWatchedUid = null;

function fantzawyaCanAdmin(permission) {
    if (isOwnerAccount(auth.currentUser) || fantzawyaAdminRole === "owner_wife") return true;
    if (fantzawyaAdminRole === "admin") return ["manage_bans", "deduct_time", "view_activity_log"].includes(permission);
    return fantzawyaAdminRole === "custom_admin" && fantzawyaAdminRoleDefinition?.active === true
        && fantzawyaAdminRoleDefinition.permissions?.[permission] === true;
}

function fantzawyaApplyProfileRole(user = auth.currentUser) {
    const role = isOwnerAccount(user) ? "owner" : fantzawyaAdminRole;
    const isOwner = role === "owner";
    const isOwnerWife = role === "owner_wife";
    const isCustomAdmin = role === "custom_admin";
    const isAdmin = role === "admin" || isCustomAdmin;
    const customName = fantzawyaAdminRoleDefinition?.name || fantzawyaAdminRoleData?.customRoleName || "ADMIN";
    const label = isOwner ? "👑 WEBSITE OWNER & MAKER" : isOwnerWife ? "💗 OWNER'S WIFE" : isCustomAdmin ? ((fantzawyaAdminRoleDefinition?.icon || fantzawyaAdminRoleData?.customRoleIcon || "🛡️") + " " + customName.toUpperCase()) : isAdmin ? "🛡️ ADMIN" : "COMMUNITY MEMBER";

    ["sidebarUsername", "topbarUsername", "profileUsername"].forEach(id => {
        const element = document.getElementById(id);
        if (!element) return;
        element.querySelectorAll(".owner-tag").forEach(tag => tag.remove());
        if (isOwner) appendOwnerTag(element);
        else if (isOwnerWife) appendOwnerTag(element, "💗 OWNER'S WIFE", "owner-wife-tag");
        else if (isCustomAdmin) {
            const tag = document.createElement("span");
            tag.className = "owner-tag custom-admin-tag";
            tag.textContent = (fantzawyaAdminRoleDefinition?.icon || fantzawyaAdminRoleData?.customRoleIcon || "🛡️") + " " + customName.toUpperCase();
            tag.style.setProperty("--custom-role-color", fantzawyaAdminRoleDefinition?.color || fantzawyaAdminRoleData?.customRoleColor || "#8b5cf6");
            element.append(tag);
        } else if (isAdmin) appendOwnerTag(element, "🛡️ ADMIN", "admin-tag");
    });

    const profileBadge = document.querySelector(".profile-badge");
    if (profileBadge) {
        profileBadge.textContent = label;
        profileBadge.classList.toggle("owner-profile-badge", isOwner);
        profileBadge.classList.toggle("owner-wife-profile-badge", isOwnerWife);
        profileBadge.classList.toggle("admin-profile-badge", isAdmin);
        profileBadge.classList.toggle("custom-admin-profile-badge", isCustomAdmin);
        if (isCustomAdmin) {
            const roleColor = fantzawyaAdminRoleDefinition?.color || fantzawyaAdminRoleData?.customRoleColor || "#8b5cf6";
            profileBadge.style.setProperty("--custom-role-color", roleColor);
        } else {
            profileBadge.style.removeProperty("--custom-role-color");
            profileBadge.style.removeProperty("color");
            profileBadge.style.removeProperty("border-color");
        }
    }
    ["sidebarAvatar", "topbarAvatar", "profileAvatar"].forEach(id => {
        const avatar = document.getElementById(id);
        if (!avatar) return;
        avatar.classList.toggle("owner-avatar", isOwner);
        avatar.classList.toggle("owner-wife-avatar", isOwnerWife);
        avatar.classList.toggle("custom-admin-avatar", isCustomAdmin);
        if (isCustomAdmin) avatar.style.setProperty("--custom-role-color", fantzawyaAdminRoleDefinition?.color || fantzawyaAdminRoleData?.customRoleColor || "#8b5cf6");
        else avatar.style.removeProperty("--custom-role-color");
    });
}

function fantzawyaSetAdminRole(role, roleData = null, definition = null) {
    fantzawyaAdminRole = ["owner", "owner_wife", "admin", "custom_admin"].includes(role) ? role : "none";
    fantzawyaAdminRoleData = roleData;
    fantzawyaAdminRoleDefinition = definition;
    fantzawyaApplyProfileRole();
    const allowed = ["owner", "owner_wife", "admin", "custom_admin"].includes(fantzawyaAdminRole);
    [document.getElementById("adminPanelButton"), document.getElementById("mobileAdminPanelButton")]
        .filter(Boolean)
        .forEach(button => { button.hidden = !allowed; });
    if (!allowed && document.getElementById("page-admin")?.classList.contains("active")) {
        showPage("overview");
        fantzawyaAdminPanelLoading = false;
    }
}

async function fantzawyaRefreshAdminAccess(user) {
    if (!user) {
        fantzawyaAdminRoleUnsubscribe?.();
        fantzawyaAdminRoleUnsubscribe = null;
        fantzawyaAdminWatchedUid = null;
        fantzawyaSetAdminRole("none");
        return "none";
    }

    if (isOwnerAccount(user)) {
        fantzawyaAdminRoleUnsubscribe?.();
        fantzawyaAdminRoleUnsubscribe = null;
        fantzawyaAdminWatchedUid = user.uid;
        fantzawyaSetAdminRole("owner");
        return "owner";
    }

    if (fantzawyaAdminWatchedUid !== user.uid) {
        fantzawyaAdminRoleUnsubscribe?.();
        fantzawyaAdminRoleUnsubscribe = null;
        fantzawyaAdminWatchedUid = user.uid;
        fantzawyaSetAdminRole("none");
    }

    const roleRef = doc(db, "adminRoles", user.uid);
    try {
        const snapshot = await getDoc(roleRef);
        if (auth.currentUser?.uid !== user.uid) return "none";
        const roleData = snapshot.exists() ? snapshot.data() : null;
        let definition = null;
        if (roleData?.active === true && roleData.role === "custom_admin" && roleData.customRoleId) {
            const definitionSnap = await getDoc(doc(db, "adminRoleDefinitions", roleData.customRoleId));
            if (definitionSnap.exists()) definition = { id: definitionSnap.id, ...definitionSnap.data() };
        }
        const validRole = roleData?.active === true
            && (["admin", "owner_wife"].includes(roleData.role) || (roleData.role === "custom_admin" && definition?.active === true))
            && (roleData.role !== "owner_wife" || (roleData.email || "").toLowerCase() === OWNER_WIFE_EMAIL);
        fantzawyaSetAdminRole(validRole ? roleData.role : "none", validRole ? roleData : null, validRole ? definition : null);
    } catch (error) {
        console.error("Could not read Fantzawya admin role:", error);
        if (auth.currentUser?.uid === user.uid) fantzawyaSetAdminRole("none");
        return "none";
    }

    if (!fantzawyaAdminRoleUnsubscribe) {
        fantzawyaAdminRoleUnsubscribe = onSnapshot(roleRef, async snapshot => {
            if (auth.currentUser?.uid !== user.uid) return;
            const data = snapshot.exists() ? snapshot.data() : null;
            let definition = null;
            if (data?.active === true && data.role === "custom_admin" && data.customRoleId) {
                try {
                    const definitionSnap = await getDoc(doc(db, "adminRoleDefinitions", data.customRoleId));
                    if (definitionSnap.exists()) definition = { id: definitionSnap.id, ...definitionSnap.data() };
                } catch (error) { console.error("Could not load custom admin role:", error); }
            }
            const valid = data?.active === true
                && (["admin", "owner_wife"].includes(data.role) || (data.role === "custom_admin" && definition?.active === true))
                && (data.role !== "owner_wife" || (data.email || "").toLowerCase() === OWNER_WIFE_EMAIL);
            fantzawyaSetAdminRole(valid ? data.role : "none", valid ? data : null, valid ? definition : null);
        }, error => {
            console.error("Fantzawya admin role listener failed:", error);
            if (auth.currentUser?.uid === user.uid) fantzawyaSetAdminRole("none");
        });
    }
    return fantzawyaAdminRole;
}

function fantzawyaAdminElement(tag, className, value) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (value !== undefined && value !== null) element.textContent = String(value);
    return element;
}

function fantzawyaCreateAdminPanel() {
    if (fantzawyaAdminPanel) return fantzawyaAdminPanel;
    fantzawyaAdminPanel = document.getElementById("fantzawyaAdminContent");
    return fantzawyaAdminPanel;
}

async function fantzawyaLogAdminActivity({ action, targetUid = "", targetUsername = "", details = "" }) {
    const actor = auth.currentUser;
    if (!actor) return false;
    try {
        await addDoc(collection(db, "adminActivityLogs"), {
            action: String(action || "unknown").slice(0, 60),
            actorUid: actor.uid,
            actorRole: isOwnerAccount(actor) ? "owner" : fantzawyaAdminRole === "custom_admin" ? "admin" : fantzawyaAdminRole,
            actorUsername: String(currentProfile?.username || actor.displayName || actor.email || "Admin").slice(0, 80),
            targetUid: String(targetUid || "").slice(0, 128),
            targetUsername: String(targetUsername || "").slice(0, 80),
            details: String(details || "").slice(0, 600),
            createdAt: serverTimestamp()
        });
        return true;
    } catch (error) {
        console.warn("Admin action succeeded, but its activity log could not be saved:", error);
        return false;
    }
}

function fantzawyaAdminField(labelText, input) {
    const wrapper = fantzawyaAdminElement("label", "fantz-admin-field");
    wrapper.append(fantzawyaAdminElement("span", "", labelText), input);
    return wrapper;
}

async function fantzawyaOpenAdminPanel() {
    if (!["owner", "owner_wife", "admin", "custom_admin"].includes(fantzawyaAdminRole)) {
        appAlert("You do not have permission to access the Admin Panel.");
        return;
    }

    const content = fantzawyaCreateAdminPanel();
    if (!content) {
        appAlert("The Admin page is unavailable. Reload the website and try again.");
        return;
    }
    showPage("admin");
    if (fantzawyaAdminPanelLoading) return;

    fantzawyaAdminPanelLoading = true;
    content.replaceChildren(fantzawyaAdminElement("p", "fantz-admin-loading", "Loading admin tools..."));

    try {
        const [profilesSnapshot, penaltiesSnapshot, adminRolesSnapshot, bansSnapshot, roleDefinitionsSnapshot] = await Promise.all([
            getLiveDocs("admin/profiles", () => collection(db, "publicProfiles")),
            fantzawyaCanAdmin("deduct_time") || fantzawyaCanAdmin("add_time")
                ? getLiveDocs("admin/penalties", () => query(collection(db, "studyPenalties"), orderBy("createdAt", "desc"), limit(30)))
                : Promise.resolve({ docs: [], size: 0 }),
            getLiveDocs("admin/roles", () => query(collection(db, "adminRoles"), where("active", "==", true))),
            fantzawyaCanAdmin("manage_bans") ? getLiveDocs("admin/bans", () => collection(db, "userBans")) : Promise.resolve({ docs: [], size: 0 }),
            getLiveDocs("admin/roleDefinitions", () => collection(db, "adminRoleDefinitions"))
        ]);
        const profileByUid = new Map(profilesSnapshot.docs.map(item => [item.id, item.data()]));
        const adminRoleByUid = new Map(adminRolesSnapshot.docs.map(item => [item.id, item.data()]));
        const banByUid = new Map(bansSnapshot.docs.map(item => [item.id, item.data()]));
        const activeBans = [...banByUid.values()].filter(ban => ban.active === true
            && (ban.permanent === true || (ban.expiresAt?.toMillis?.() || 0) > Date.now()));
        const members = profilesSnapshot.docs.map(item => ({
            uid: item.id,
            profile: item.data() || {},
            role: adminRoleByUid.get(item.id) || null,
            ban: banByUid.get(item.id) || null
        })).sort((a, b) => String(a.profile.username || "").localeCompare(String(b.profile.username || "")));

        const summary = fantzawyaAdminElement("section", "fantz-admin-summary");
        let viewAllMembersButton = null;
        [
            ["TOTAL MEMBERS", profilesSnapshot.size],
            ["ACTIVE BANS", activeBans.length],
            ["ACTIVE ADMINS", adminRolesSnapshot.size],
            ["CUSTOM RANKS", roleDefinitionsSnapshot.size]
        ].forEach(([label, value]) => {
            const card = fantzawyaAdminElement("article", "fantz-admin-summary-card");
            card.append(fantzawyaAdminElement("small", "", label), fantzawyaAdminElement("strong", "", value));
            if (label === "TOTAL MEMBERS") {
                viewAllMembersButton = fantzawyaAdminElement("button", "fantz-admin-view-all", "View All");
                viewAllMembersButton.type = "button";
                viewAllMembersButton.setAttribute("aria-expanded", "false");
                card.append(viewAllMembersButton);
            }
            summary.append(card);
        });
        content.append(summary);

        // Dedicated admin team directory (separate from the full members list).
        const adminTeamSection = fantzawyaAdminElement("section", "fantz-admin-section is-wide");
        adminTeamSection.append(
            fantzawyaAdminElement("h3", "", "🛡️ Admin Team"),
            fantzawyaAdminElement("p", "fantz-admin-description", "People who currently have active administrative access to Fantzawya 3ama.")
        );
        const adminTeamList = fantzawyaAdminElement("div", "fantz-admin-list");
        const activeAdminMembers = adminRolesSnapshot.docs.map(roleDoc => {
            const role = roleDoc.data() || {};
            const profile = profileByUid.get(roleDoc.id) || {};
            const definition = roleDefinitionsSnapshot.docs.find(item => item.id === role.customRoleId)?.data() || {};
            const roleTitle = role.role === "custom_admin"
                ? (role.customRoleName || definition.name || "Custom Admin")
                : role.role === "owner_wife" ? "Owner's Wife" : "Administrator";
            return { uid: roleDoc.id, role, profile, roleTitle, definition };
        }).sort((a, b) => a.roleTitle.localeCompare(b.roleTitle) ||
            String(a.profile.username || a.role.email || "").localeCompare(String(b.profile.username || b.role.email || "")));

        if (!activeAdminMembers.length) {
            adminTeamList.append(fantzawyaAdminElement("p", "fantz-admin-empty", "No active admin accounts were found."));
        } else {
            activeAdminMembers.forEach(admin => {
                const row = fantzawyaAdminElement("article", "fantz-admin-row");
                const details = fantzawyaAdminElement("div", "fantz-admin-row-details");
                const displayName = admin.profile.username || admin.role.email || "Admin";
                const badge = fantzawyaAdminElement("span", "fantz-admin-badge" +
                    (admin.role.role === "custom_admin" ? " is-custom-admin" :
                        admin.role.role === "owner_wife" ? " is-owner-wife" : ""), admin.role.role === "custom_admin"
                            ? ((admin.definition.icon || admin.role.customRoleIcon || "★") + " " + admin.roleTitle)
                            : admin.roleTitle.toUpperCase());
                if (admin.role.role === "custom_admin") {
                    const color = admin.definition.color || admin.role.customRoleColor;
                    if (color && /^#[0-9a-f]{6}$/i.test(color)) {
                        badge.style.color = color;
                        badge.style.borderColor = color;
                    }
                }
                details.append(
                    fantzawyaAdminElement("strong", "", displayName),
                    fantzawyaAdminElement("small", "", admin.profile.email || admin.role.email || admin.uid)
                );
                row.append(details, badge);
                if (isOwnerAccount(auth.currentUser)
                    && admin.uid !== auth.currentUser?.uid
                    && admin.role.role !== "owner_wife") {
                    const revokeButton = fantzawyaAdminElement("button", "fantz-admin-action is-danger", "REVOKE ACCESS");
                    revokeButton.type = "button";
                    revokeButton.addEventListener("click", async () => {
                        if (!await appConfirm("Remove admin access from " + displayName + "?")) return;
                        revokeButton.disabled = true;
                        try {
                            await updateDoc(doc(db, "adminRoles", admin.uid), {
                                active: false,
                                revokedBy: auth.currentUser.uid,
                                updatedAt: serverTimestamp()
                            });
                            try {
                                await updateDoc(doc(db, "publicProfiles", admin.uid), {
                                    isAdmin: false,
                                    adminRoleName: "",
                                    adminRoleIcon: "",
                                    adminRoleColor: "#8b5cf6",
                                    updatedAt: serverTimestamp()
                                });
                            } catch (profileError) {
                                console.warn("Admin access revoked; profile badge sync could not be updated:", profileError);
                            }
                            await fantzawyaLogAdminActivity({
                                action: "admin_revoked",
                                targetUid: admin.uid,
                                targetUsername: displayName,
                                details: "Admin access revoked"
                            });
                            await fantzawyaOpenAdminPanelRefresh();
                        } catch (error) {
                            console.error("Could not revoke admin access:", error);
                            appAlert("Could not revoke admin access (" + (error.code || error.message || "error") + ").");
                            revokeButton.disabled = false;
                        }
                    });
                    row.append(revokeButton);
                }
                adminTeamList.append(row);
            });
        }
        adminTeamSection.append(adminTeamList);
        content.append(adminTeamSection);

        const membersSection = fantzawyaAdminElement("section", "fantz-admin-section is-wide");
        membersSection.append(
            fantzawyaAdminElement("h3", "", "👥 Members & Access Control"),
            fantzawyaAdminElement("p", "fantz-admin-description", "All registered members, current admin ranks, and account restrictions.")
        );
        const memberSearch = fantzawyaAdminElement("input", "fantz-admin-member-search");
        memberSearch.type = "search";
        memberSearch.placeholder = "Search members by username or UID...";
        memberSearch.setAttribute("aria-label", "Search members");
        const memberList = fantzawyaAdminElement("div", "fantz-admin-list");
        const renderMembers = filter => {
            memberList.replaceChildren();
            const normalized = String(filter || "").trim().toLowerCase();
            const visible = members.filter(member =>
                !normalized || String(member.profile.username || "").toLowerCase().includes(normalized)
                || member.uid.toLowerCase().includes(normalized)
            );
            if (!visible.length) memberList.append(fantzawyaAdminElement("p", "fantz-admin-empty", "No matching members."));
            visible.forEach(member => {
                const row = fantzawyaAdminElement("article", "fantz-admin-row fantz-admin-member-row");
                const details = fantzawyaAdminElement("div", "fantz-admin-row-details");
                const username = member.profile.username || "Unknown member";
                const memberEmail = String(member.profile.email || member.role?.email || "").trim().toLowerCase();
                const isOwnerMember = member.profile.isOwner === true
                    || memberEmail === OWNER_EMAIL
                    || (isOwnerAccount(auth.currentUser) && member.uid === auth.currentUser?.uid);
                const isOwnerWifeMember = member.role?.role === "owner_wife" || memberEmail === OWNER_WIFE_EMAIL;
                const roleDefinition = member.role?.role === "custom_admin"
                    ? (roleDefinitionsSnapshot.docs.find(item => item.id === member.role.customRoleId)?.data() || {})
                    : {};
                const expires = member.ban?.expiresAt?.toDate?.();
                const isBanned = member.ban?.active === true
                    && (member.ban.permanent === true || (expires && expires.getTime() > Date.now()));

                const nameLine = fantzawyaAdminElement("div", "fantz-admin-member-name-line");
                nameLine.append(fantzawyaAdminElement("strong", "", username));
                const tags = fantzawyaAdminElement("div", "fantz-admin-member-tags");
                const addMemberTag = (className, label, color = "") => {
                    const tag = fantzawyaAdminElement("span", className, label);
                    if (color && /^#[0-9a-f]{6}$/i.test(color)) {
                        tag.style.setProperty("--custom-role-color", color);
                    }
                    tags.append(tag);
                };

                if (isOwnerMember) {
                    addMemberTag("owner-tag owner-profile-badge", "👑 OWNER & MAKER");
                    row.classList.add("is-owner-member");
                } else if (isOwnerWifeMember) {
                    addMemberTag("owner-tag owner-wife-tag", "💗 OWNER'S WIFE");
                    row.classList.add("is-owner-wife-member");
                } else if (member.role?.active && member.role.role === "custom_admin") {
                    const customName = roleDefinition.name || member.role.customRoleName || "Custom Admin";
                    const customIcon = roleDefinition.icon || member.role.customRoleIcon || "🛡️";
                    const customColor = roleDefinition.color || member.role.customRoleColor || "";
                    addMemberTag("owner-tag custom-admin-tag", customIcon + " " + String(customName).toUpperCase(), customColor);
                    row.classList.add("is-admin-member");
                } else if (member.role?.active) {
                    addMemberTag("owner-tag admin-tag", "🛡️ " + (member.role.role || "ADMIN").replace(/_/g, " ").toUpperCase());
                    row.classList.add("is-admin-member");
                }

                if (isBanned) addMemberTag("owner-tag fantz-admin-member-banned", "⛔ BANNED");
                nameLine.append(tags);
                details.append(
                    nameLine,
                    fantzawyaAdminElement("small", "", member.uid)
                );
                const integrityScore = getAccountIntegrityScore(member.profile);
                const integrityLine = fantzawyaAdminElement("div", "fantz-admin-integrity");
                integrityLine.append(fantzawyaAdminElement("span", "fantz-admin-integrity-score",
                    "ACCOUNT INTEGRITY · " + getAccountIntegrityStatus(integrityScore) + " · " + integrityScore + "/100"));
                details.append(integrityLine);

                if (fantzawyaCanAdmin("manage_bans")) {
                    const integrityControls = fantzawyaAdminElement("div", "fantz-admin-integrity-controls");
                    const scoreInput = document.createElement("input");
                    scoreInput.type = "number";
                    scoreInput.min = "0";
                    scoreInput.max = "100";
                    scoreInput.step = "1";
                    scoreInput.value = String(integrityScore);
                    scoreInput.setAttribute("aria-label", "New account integrity score");
                    const reasonInput = document.createElement("input");
                    reasonInput.type = "text";
                    reasonInput.maxLength = 300;
                    reasonInput.placeholder = "Reason for score change...";
                    reasonInput.setAttribute("aria-label", "Reason for integrity score change");
                    const saveScoreButton = fantzawyaAdminElement("button", "", "UPDATE SCORE");
                    saveScoreButton.type = "button";
                    saveScoreButton.addEventListener("click", async () => {
                        const nextScore = Number(scoreInput.value);
                        const reason = reasonInput.value.trim();
                        if (!Number.isInteger(nextScore) || nextScore < 0 || nextScore > 100) {
                            appAlert("Enter an integrity score from 0 to 100.");
                            return;
                        }
                        if (!reason) {
                            appAlert("Add a reason for this integrity score change.");
                            reasonInput.focus();
                            return;
                        }
                        if (nextScore === integrityScore) {
                            appAlert("This member already has that score.");
                            return;
                        }
                        saveScoreButton.disabled = true;
                        try {
                            await updateDoc(doc(db, "publicProfiles", member.uid), {
                                integrityScore: nextScore,
                                updatedAt: serverTimestamp()
                            });
                            await fantzawyaLogAdminActivity({
                                action: "integrity_score_adjusted",
                                targetUid: member.uid,
                                targetUsername: username,
                                details: "Account integrity score changed from " + integrityScore + " to " + nextScore + ". Reason: " + reason
                            });
                            appAlert("Account integrity score updated.");
                            await fantzawyaOpenAdminPanelRefresh();
                        } catch (error) {
                            console.error("Could not update account integrity score:", error);
                            appAlert("Could not update integrity score (" + (error.code || error.message || "error") + ").");
                            saveScoreButton.disabled = false;
                        }
                    });
                    integrityControls.append(scoreInput, reasonInput, saveScoreButton);
                    details.append(integrityControls);
                }

                row.append(details);

                memberList.append(row);
            });
        };
        memberSearch.addEventListener("input", () => renderMembers(memberSearch.value));
        renderMembers("");
        membersSection.append(memberSearch, memberList);
        membersSection.hidden = true;
        content.append(membersSection);

        // Dedicated Ban Center: configurable durations, reasons, active-ban review and unban.
        if (fantzawyaCanAdmin("manage_bans")) {
            const banSection = fantzawyaAdminElement("section", "fantz-admin-section is-wide fantz-admin-ban-center");
            banSection.append(
                fantzawyaAdminElement("h3", "", "🚫 Ban Management"),
                fantzawyaAdminElement("p", "fantz-admin-description", "Issue a ban with a clear reason and a preset or custom duration. Review active restrictions and lift them whenever needed.")
            );

            const banForm = fantzawyaAdminElement("div", "fantz-admin-ban-form");
            const banMemberSelect = document.createElement("select");
            banMemberSelect.setAttribute("aria-label", "Member to ban");
            const banMemberPlaceholder = document.createElement("option");
            banMemberPlaceholder.value = "";
            banMemberPlaceholder.textContent = "Select a member...";
            banMemberSelect.append(banMemberPlaceholder);

            const isProtectedBanTarget = member => {
                const email = String(member.profile.email || member.role?.email || "").trim().toLowerCase();
                return member.profile.isOwner === true
                    || email === OWNER_EMAIL
                    || email === OWNER_WIFE_EMAIL
                    || member.role?.role === "owner_wife"
                    || member.uid === auth.currentUser?.uid;
            };
            members.filter(member => !isProtectedBanTarget(member)).forEach(member => {
                const option = document.createElement("option");
                option.value = member.uid;
                option.textContent = (member.profile.username || "Unknown member")
                    + (member.ban?.active === true ? " · CURRENTLY BANNED" : "");
                banMemberSelect.append(option);
            });

            const banDurationSelect = document.createElement("select");
            banDurationSelect.setAttribute("aria-label", "Ban duration");
            [
                ["permanent", "Permanent"],
                ["1h", "1 hour"],
                ["6h", "6 hours"],
                ["12h", "12 hours"],
                ["24h", "24 hours"],
                ["3d", "3 days"],
                ["7d", "7 days"],
                ["30d", "30 days"],
                ["custom", "Custom duration"]
            ].forEach(([value, label]) => {
                const option = document.createElement("option");
                option.value = value;
                option.textContent = label;
                banDurationSelect.append(option);
            });
            // Default to a temporary ban so a permanent ban is always an intentional choice.
            banDurationSelect.value = "24h";

            const customDurationWrap = fantzawyaAdminElement("div", "fantz-admin-custom-ban-duration");
            const customDurationInput = document.createElement("input");
            customDurationInput.type = "number";
            customDurationInput.min = "1";
            customDurationInput.step = "1";
            customDurationInput.value = "1";
            customDurationInput.setAttribute("aria-label", "Custom duration amount");
            const customDurationUnit = document.createElement("select");
            customDurationUnit.setAttribute("aria-label", "Custom duration unit");
            [["minutes", "Minutes"], ["hours", "Hours"], ["days", "Days"]].forEach(([value, label]) => {
                const option = document.createElement("option");
                option.value = value;
                option.textContent = label;
                customDurationUnit.append(option);
            });
            customDurationWrap.append(
                fantzawyaAdminField("Custom amount", customDurationInput),
                fantzawyaAdminField("Unit", customDurationUnit)
            );
            customDurationWrap.hidden = true;
            banDurationSelect.addEventListener("change", () => {
                customDurationWrap.hidden = banDurationSelect.value !== "custom";
            });

            const banReasonInput = document.createElement("textarea");
            banReasonInput.rows = 3;
            banReasonInput.maxLength = 500;
            banReasonInput.placeholder = "Write the reason for this ban...";
            banReasonInput.setAttribute("aria-label", "Ban reason");

            const banFormFields = fantzawyaAdminElement("div", "fantz-admin-ban-fields");
            banFormFields.append(
                fantzawyaAdminField("Member", banMemberSelect),
                fantzawyaAdminField("Duration", banDurationSelect),
                customDurationWrap,
                fantzawyaAdminField("Reason", banReasonInput)
            );

            const issueBanButton = fantzawyaAdminElement("button", "fantz-admin-action is-danger", "ISSUE BAN");
            issueBanButton.type = "button";
            const banStatusMessage = fantzawyaAdminElement("p", "fantz-admin-status");
            issueBanButton.addEventListener("click", async () => {
                if (!fantzawyaCanAdmin("manage_bans")) return;
                const targetUid = banMemberSelect.value;
                const member = members.find(item => item.uid === targetUid);
                if (!member || isProtectedBanTarget(member)) {
                    appAlert("Choose an eligible member. Protected accounts cannot be banned.");
                    return;
                }
                const reason = banReasonInput.value.trim();
                if (!reason) {
                    appAlert("Enter a reason for the ban.");
                    banReasonInput.focus();
                    return;
                }

                const choice = banDurationSelect.value;
                const presets = {
                    "1h": 60 * 60 * 1000,
                    "6h": 6 * 60 * 60 * 1000,
                    "12h": 12 * 60 * 60 * 1000,
                    "24h": 24 * 60 * 60 * 1000,
                    "3d": 3 * 24 * 60 * 60 * 1000,
                    "7d": 7 * 24 * 60 * 60 * 1000,
                    "30d": 30 * 24 * 60 * 60 * 1000
                };
                const permanent = choice === "permanent";
                let durationMs = presets[choice] || 0;
                if (choice === "custom") {
                    const amount = Number(customDurationInput.value);
                    const unitMs = customDurationUnit.value === "minutes" ? 60 * 1000
                        : customDurationUnit.value === "hours" ? 60 * 60 * 1000 : 24 * 60 * 60 * 1000;
                    durationMs = amount * unitMs;
                    if (!Number.isInteger(amount) || amount < 1 || !Number.isFinite(durationMs)) {
                        appAlert("Enter a valid custom duration.");
                        customDurationInput.focus();
                        return;
                    }
                }
                if (!permanent && (durationMs < 60 * 1000 || durationMs > 365 * 24 * 60 * 60 * 1000)) {
                    appAlert("Temporary bans must be between 1 minute and 365 days.");
                    return;
                }

                const expiresAt = permanent ? null : Timestamp.fromDate(new Date(Date.now() + durationMs));
                const banRef = doc(db, "userBans", targetUid);
                const profileRef = doc(db, "publicProfiles", targetUid);
                const existingBan = member.ban || {};
                const actor = auth.currentUser;
                const issuedByRole = isOwnerAccount(actor) ? "owner"
                    : fantzawyaAdminRole === "owner_wife" ? "owner_wife" : "admin";

                issueBanButton.disabled = true;
                banStatusMessage.textContent = "Applying ban...";
                try {
                    const batch = writeBatch(db);
                    batch.set(banRef, {
                        uid: targetUid,
                        active: true,
                        permanent,
                        expiresAt,
                        reason: reason.slice(0, 500),
                        issuedBy: actor.uid,
                        issuedByRole,
                        createdAt: existingBan.createdAt || Timestamp.now(),
                        updatedAt: serverTimestamp()
                    }, { merge: true });
                    batch.update(profileRef, {
                        isBanned: true,
                        banExpiresAt: expiresAt,
                        banPermanent: permanent,
                        banReason: reason.slice(0, 500),
                        updatedAt: serverTimestamp()
                    });
                    await batch.commit();

                    await fantzawyaLogAdminActivity({
                        action: "ban",
                        targetUid,
                        targetUsername: member.profile.username || targetUid,
                        details: (permanent ? "Permanent ban" : "Temporary ban until " + expiresAt.toDate().toLocaleString())
                            + " · Reason: " + reason
                    });
                    appAlert("Ban applied successfully.");
                    await fantzawyaOpenAdminPanelRefresh();
                } catch (error) {
                    console.error("Could not apply member ban:", error);
                    banStatusMessage.textContent = "Could not apply ban: " + (error.code || error.message || "error");
                    issueBanButton.disabled = false;
                    appAlert("Could not apply ban (" + (error.code || error.message || "error") + ").");
                }
            });

            banForm.append(banFormFields, issueBanButton, banStatusMessage);
            banSection.append(banForm);

            const activeBanList = fantzawyaAdminElement("div", "fantz-admin-list fantz-admin-active-bans");
            const activeBanEntries = members.filter(member => {
                if (isProtectedBanTarget(member) || !member.ban) return false;
                const ban = member.ban;
                const expiry = ban.expiresAt?.toMillis?.() || 0;
                return ban.active === true && (ban.permanent === true || expiry > Date.now());
            });

            if (!activeBanEntries.length) {
                activeBanList.append(fantzawyaAdminElement("p", "fantz-admin-empty", "There are no active bans."));
            } else {
                activeBanEntries.sort((a, b) => {
                    const aExpiry = a.ban.permanent ? Number.MAX_SAFE_INTEGER : (a.ban.expiresAt?.toMillis?.() || 0);
                    const bExpiry = b.ban.permanent ? Number.MAX_SAFE_INTEGER : (b.ban.expiresAt?.toMillis?.() || 0);
                    return aExpiry - bExpiry;
                });
                activeBanEntries.forEach(member => {
                    const ban = member.ban;
                    const expiryMs = ban.expiresAt?.toMillis?.() || 0;
                    const row = fantzawyaAdminElement("article", "fantz-admin-row fantz-admin-ban-row");
                    const details = fantzawyaAdminElement("div", "fantz-admin-row-details");
                    details.append(
                        fantzawyaAdminElement("strong", "", member.profile.username || "Member"),
                        fantzawyaAdminElement("small", "", ban.permanent
                            ? "PERMANENT BAN"
                            : "UNTIL " + new Date(expiryMs).toLocaleString()),
                        fantzawyaAdminElement("p", "fantz-admin-ban-reason", "Reason: " + (ban.reason || "No reason recorded."))
                    );
                    const unbanButton = fantzawyaAdminElement("button", "fantz-admin-action is-credit", "LIFT BAN");
                    unbanButton.type = "button";
                    unbanButton.addEventListener("click", async () => {
                        if (!fantzawyaCanAdmin("manage_bans")) return;
                        if (!await appConfirm("Lift the ban for " + (member.profile.username || "this member") + "?")) return;
                        unbanButton.disabled = true;
                        try {
                            const batch = writeBatch(db);
                            const unbanIssuerRole = isOwnerAccount(auth.currentUser) ? "owner"
                                : fantzawyaAdminRole === "owner_wife" ? "owner_wife" : "admin";
                            batch.update(doc(db, "userBans", member.uid), {
                                active: false,
                                permanent: false,
                                expiresAt: null,
                                issuedBy: auth.currentUser.uid,
                                issuedByRole: unbanIssuerRole,
                                updatedAt: serverTimestamp()
                            });
                            batch.update(doc(db, "publicProfiles", member.uid), {
                                isBanned: false,
                                banExpiresAt: null,
                                banPermanent: false,
                                banReason: "",
                                updatedAt: serverTimestamp()
                            });
                            await batch.commit();
                            await fantzawyaLogAdminActivity({
                                action: "unban",
                                targetUid: member.uid,
                                targetUsername: member.profile.username || member.uid,
                                details: "Ban lifted by admin"
                            });
                            appAlert("Ban lifted.");
                            await fantzawyaOpenAdminPanelRefresh();
                        } catch (error) {
                            console.error("Could not lift member ban:", error);
                            appAlert("Could not lift ban (" + (error.code || error.message || "error") + ").");
                            unbanButton.disabled = false;
                        }
                    });
                    row.append(details, unbanButton);
                    activeBanList.append(row);
                });
            }
            banSection.append(
                fantzawyaAdminElement("h4", "", "Active Bans"),
                activeBanList
            );
            content.append(banSection);
        }

        // Study-time tools: write an adjustment record and update the matching public balance atomically.
        const canAddStudyTime = fantzawyaCanAdmin("add_time");
        const canDeductStudyTime = fantzawyaCanAdmin("deduct_time");
        if (canAddStudyTime || canDeductStudyTime) {
            const timeSection = fantzawyaAdminElement("section", "fantz-admin-section is-wide");
            timeSection.append(
                fantzawyaAdminElement("h3", "", "⏱️ Study Time Controls"),
                fantzawyaAdminElement("p", "fantz-admin-description", "Add study time as a credit or deduct time from a member. Every adjustment is recorded and can be removed from Recent Study Deductions.")
            );

            const timeForm = fantzawyaAdminElement("div", "fantz-admin-time-form");
            const timeMemberSelect = document.createElement("select");
            timeMemberSelect.setAttribute("aria-label", "Select member");
            const memberPlaceholder = document.createElement("option");
            memberPlaceholder.value = "";
            memberPlaceholder.textContent = "Select a member...";
            timeMemberSelect.append(memberPlaceholder);
            members.forEach(member => {
                const option = document.createElement("option");
                option.value = member.uid;
                option.textContent = (member.profile.username || "Unknown member") + " · " + member.uid.slice(0, 8);
                timeMemberSelect.append(option);
            });

            const hoursInput = document.createElement("input");
            hoursInput.type = "number";
            hoursInput.min = "0";
            hoursInput.max = "8760";
            hoursInput.step = "1";
            hoursInput.value = "1";
            hoursInput.setAttribute("aria-label", "Hours");

            const minutesInput = document.createElement("input");
            minutesInput.type = "number";
            minutesInput.min = "0";
            minutesInput.max = "59";
            minutesInput.step = "1";
            minutesInput.value = "0";
            minutesInput.setAttribute("aria-label", "Minutes");

            const reasonInput = document.createElement("textarea");
            reasonInput.rows = 2;
            reasonInput.maxLength = 300;
            reasonInput.placeholder = "Reason for this adjustment...";
            reasonInput.setAttribute("aria-label", "Adjustment reason");

            const durationFields = fantzawyaAdminElement("div", "fantz-admin-duration-fields");
            durationFields.append(
                fantzawyaAdminField("Hours", hoursInput),
                fantzawyaAdminField("Minutes", minutesInput)
            );
            timeForm.append(
                fantzawyaAdminField("Member", timeMemberSelect),
                durationFields,
                fantzawyaAdminField("Reason", reasonInput)
            );

            const timeActions = fantzawyaAdminElement("div", "fantz-admin-button-row");
            const timeStatus = fantzawyaAdminElement("p", "fantz-admin-status");
            const submitTimeAdjustment = async adjustmentType => {
                const hasPermission = adjustmentType === "credit"
                    ? fantzawyaCanAdmin("add_time")
                    : fantzawyaCanAdmin("deduct_time");
                if (!hasPermission) {
                    appAlert("Your admin rank does not have permission to perform this time adjustment.");
                    return;
                }

                const targetUid = timeMemberSelect.value;
                const targetMember = members.find(member => member.uid === targetUid);
                const reason = reasonInput.value.trim();
                const hours = Number(hoursInput.value);
                const minutes = Number(minutesInput.value);
                const durationSeconds = Math.floor(hours * 3600 + minutes * 60);

                if (!targetMember) {
                    appAlert("Select a member first.");
                    return;
                }
                if (!Number.isInteger(hours) || hours < 0 || !Number.isInteger(minutes) || minutes < 0 || minutes > 59
                    || durationSeconds <= 0 || durationSeconds > 31536000) {
                    appAlert("Enter a valid duration greater than zero and no more than 365 days.");
                    return;
                }
                if (!reason || reason.length > 300) {
                    appAlert("Enter a reason (up to 300 characters).");
                    return;
                }

                const button = adjustmentType === "credit" ? addTimeButton : deductTimeButton;
                if (!button) return;
                button.disabled = true;
                timeStatus.textContent = "Saving adjustment...";
                const profileRef = doc(db, "publicProfiles", targetUid);
                const adjustmentRef = doc(collection(db, "studyPenalties"));
                const isCredit = adjustmentType === "credit";
                const balanceField = isCredit ? "studyTimeCreditSeconds" : "studyTimePenaltySeconds";
                const updatedAtField = isCredit ? "studyTimeCreditUpdatedAt" : "studyTimePenaltyUpdatedAt";
                const actor = auth.currentUser;
                const issuerRole = isOwnerAccount(actor) ? "owner"
                    : fantzawyaAdminRole === "owner_wife" ? "owner_wife" : "admin";

                try {
                    await runTransaction(db, async transaction => {
                        const profileSnapshot = await transaction.get(profileRef);
                        if (!profileSnapshot.exists()) throw new Error("Member profile not found.");
                        const currentBalance = Math.max(0, Math.floor(Number(profileSnapshot.data()[balanceField]) || 0));
                        transaction.update(profileRef, {
                            [balanceField]: currentBalance + durationSeconds,
                            [updatedAtField]: serverTimestamp()
                        });
                        transaction.set(adjustmentRef, {
                            uid: targetUid,
                            durationSeconds,
                            adjustmentType,
                            reason: reason.slice(0, 300),
                            issuedBy: actor.uid,
                            issuerRole,
                            createdAt: serverTimestamp()
                        });
                        // Publish only the numeric fields needed by the public leaderboard.
                        transaction.set(doc(db, "leaderboardAdjustments", adjustmentRef.id), {
                            uid: targetUid,
                            durationSeconds,
                            adjustmentType,
                            createdAt: serverTimestamp()
                        });
                    });

                    await getDoc(profileRef).catch(() => null); // sync the live listeners
                    await fantzawyaLogAdminActivity({
                        action: isCredit ? "time_credit_added" : "time_deduction_added",
                        targetUid,
                        targetUsername: targetMember.profile.username || targetUid,
                        details: (isCredit ? "Added " : "Deducted ") + formatStudyDuration(durationSeconds) + " · " + reason
                    });

                    if (auth.currentUser?.uid === targetUid && currentProfile) {
                        currentProfile[balanceField] = Math.max(0, Math.floor(Number(currentProfile[balanceField]) || 0)) + durationSeconds;
                        await loadStudyStats(targetUid);
                    }
                    appAlert(isCredit ? "Study time added successfully." : "Study time deducted successfully.");
                    await fantzawyaOpenAdminPanelRefresh();
                } catch (error) {
                    console.error("Could not save study-time adjustment:", error);
                    timeStatus.textContent = "Could not save adjustment: " + (error.code || error.message || "error");
                    button.disabled = false;
                    appAlert("Could not save time adjustment (" + (error.code || error.message || "error") + ").");
                }
            };

            let addTimeButton = null;
            let deductTimeButton = null;
            if (canAddStudyTime) {
                addTimeButton = fantzawyaAdminElement("button", "fantz-admin-action is-credit", "＋ ADD TIME");
                addTimeButton.type = "button";
                addTimeButton.addEventListener("click", () => submitTimeAdjustment("credit"));
                timeActions.append(addTimeButton);
            }
            if (canDeductStudyTime) {
                deductTimeButton = fantzawyaAdminElement("button", "fantz-admin-action is-danger", "− DEDUCT TIME");
                deductTimeButton.type = "button";
                deductTimeButton.addEventListener("click", () => submitTimeAdjustment("deduction"));
                timeActions.append(deductTimeButton);
            }
            timeSection.append(timeForm, timeActions, timeStatus);
            content.append(timeSection);
        }

        // Custom ranks and assignment tools are available only to the Website Owner.
        if (isOwnerAccount(auth.currentUser)) {
            const roleManagementSection = fantzawyaAdminElement("section", "fantz-admin-section is-wide");
            roleManagementSection.append(
                fantzawyaAdminElement("h3", "", "🛡️ Custom Admin Ranks"),
                fantzawyaAdminElement("p", "fantz-admin-description", "Create branded admin ranks, choose their colors and icons, and control exactly which tools each rank can use.")
            );

            const roleForm = fantzawyaAdminElement("div", "fantz-admin-role-form");
            const roleNameInput = document.createElement("input");
            roleNameInput.type = "text";
            roleNameInput.maxLength = 32;
            roleNameInput.placeholder = "e.g. Moderator";
            roleNameInput.required = true;

            const roleIconInput = document.createElement("input");
            roleIconInput.type = "text";
            roleIconInput.maxLength = 16;
            roleIconInput.value = "🛡️";
            roleIconInput.placeholder = "🛡️";

            const roleColorInput = document.createElement("input");
            roleColorInput.type = "color";
            roleColorInput.value = "#8b5cf6";

            const permissionDefinitions = [
                ["manage_bans", "Manage bans", "Ban and unban members."],
                ["deduct_time", "Deduct study time", "Apply and remove study-time deductions."],
                ["add_time", "Add study time", "Credit study time to members."],
                ["view_activity_log", "View activity log", "Read admin activity history."]
            ];
            const permissionInputs = {};
            const permissionGrid = fantzawyaAdminElement("div", "fantz-admin-permission-grid");
            permissionDefinitions.forEach(([key, labelText, description]) => {
                const checkbox = document.createElement("input");
                checkbox.type = "checkbox";
                checkbox.checked = false;
                permissionInputs[key] = checkbox;
                const permissionLabel = fantzawyaAdminField(labelText, checkbox);
                permissionLabel.title = description;
                permissionGrid.append(permissionLabel);
            });

            const roleFormGrid = fantzawyaAdminElement("div", "fantz-admin-role-fields");
            roleFormGrid.append(
                fantzawyaAdminField("Rank name", roleNameInput),
                fantzawyaAdminField("Badge icon", roleIconInput),
                fantzawyaAdminField("Badge color", roleColorInput)
            );
            const roleSaveButton = fantzawyaAdminElement("button", "fantz-admin-action is-credit", "CREATE RANK");
            roleSaveButton.type = "button";
            const roleCancelButton = fantzawyaAdminElement("button", "fantz-admin-action", "CLEAR");
            roleCancelButton.type = "button";
            const roleFormStatus = fantzawyaAdminElement("p", "fantz-admin-status");
            let editingRoleId = null;

            const resetRoleForm = () => {
                editingRoleId = null;
                roleNameInput.value = "";
                roleIconInput.value = "🛡️";
                roleColorInput.value = "#8b5cf6";
                Object.values(permissionInputs).forEach(input => { input.checked = false; });
                roleSaveButton.textContent = "CREATE RANK";
                roleFormStatus.textContent = "";
            };
            roleCancelButton.addEventListener("click", resetRoleForm);

            const roleList = fantzawyaAdminElement("div", "fantz-admin-list fantz-admin-role-list");
            const renderRoleDefinitions = () => {
                roleList.replaceChildren();
                if (!roleDefinitionsSnapshot.docs.length) {
                    roleList.append(fantzawyaAdminElement("p", "fantz-admin-empty", "No custom ranks have been created yet."));
                    return;
                }
                roleDefinitionsSnapshot.docs.forEach(roleDoc => {
                    const definition = roleDoc.data() || {};
                    const row = fantzawyaAdminElement("article", "fantz-admin-row fantz-admin-rank-row");
                    const details = fantzawyaAdminElement("div", "fantz-admin-row-details");
                    const title = fantzawyaAdminElement("strong", "", (definition.icon || "🛡️") + " " + (definition.name || "Unnamed rank"));
                    const state = fantzawyaAdminElement("small", "", (definition.active === false ? "INACTIVE" : "ACTIVE")
                        + " · " + permissionDefinitions.filter(([key]) => definition.permissions?.[key] === true).map(([, name]) => name).join(" · "));
                    details.append(title, state);
                    const badge = fantzawyaAdminElement("span", "fantz-admin-badge is-custom-admin", (definition.name || "CUSTOM RANK").toUpperCase());
                    if (/^#[0-9a-f]{6}$/i.test(definition.color || "")) {
                        badge.style.color = definition.color;
                        badge.style.borderColor = definition.color;
                    }
                    const actions = fantzawyaAdminElement("div", "fantz-admin-button-row");
                    const editButton = fantzawyaAdminElement("button", "fantz-admin-action", "EDIT");
                    editButton.type = "button";
                    editButton.addEventListener("click", () => {
                        editingRoleId = roleDoc.id;
                        roleNameInput.value = definition.name || "";
                        roleIconInput.value = definition.icon || "🛡️";
                        roleColorInput.value = /^#[0-9a-f]{6}$/i.test(definition.color || "") ? definition.color : "#8b5cf6";
                        permissionDefinitions.forEach(([key]) => { permissionInputs[key].checked = definition.permissions?.[key] === true; });
                        roleSaveButton.textContent = "SAVE CHANGES";
                        roleFormStatus.textContent = "Editing: " + (definition.name || roleDoc.id);
                        roleNameInput.focus();
                        roleForm.scrollIntoView({ behavior: "smooth", block: "center" });
                    });
                    const toggleButton = fantzawyaAdminElement("button", "fantz-admin-action " + (definition.active === false ? "is-credit" : "is-danger"),
                        definition.active === false ? "ACTIVATE" : "DEACTIVATE");
                    toggleButton.type = "button";
                    toggleButton.addEventListener("click", async () => {
                        toggleButton.disabled = true;
                        try {
                            await updateDoc(doc(db, "adminRoleDefinitions", roleDoc.id), {
                                active: definition.active === false,
                                updatedAt: serverTimestamp()
                            });
                            await fantzawyaLogAdminActivity({
                                action: "custom_role_saved",
                                details: (definition.name || "Custom rank") + (definition.active === false ? " activated" : " deactivated")
                            });
                            await fantzawyaOpenAdminPanelRefresh();
                        } catch (error) {
                            toggleButton.disabled = false;
                            appAlert("Could not update rank (" + (error.code || error.message || "error") + ").");
                        }
                    });
                    actions.append(editButton, toggleButton);
                    row.append(details, badge, actions);
                    roleList.append(row);
                });
            };

            roleSaveButton.addEventListener("click", async () => {
                const name = roleNameInput.value.trim();
                const icon = roleIconInput.value.trim() || "🛡️";
                const color = roleColorInput.value;
                if (name.length < 2 || name.length > 32) {
                    appAlert("Rank name must contain 2 to 32 characters.");
                    return;
                }
                const permissions = {};
                permissionDefinitions.forEach(([key]) => { permissions[key] = permissionInputs[key].checked === true; });
                roleSaveButton.disabled = true;
                try {
                    const roleId = editingRoleId || doc(collection(db, "adminRoleDefinitions")).id;
                    const existingRole = roleDefinitionsSnapshot.docs.find(item => item.id === roleId);
                    const payload = {
                        name,
                        icon: icon.slice(0, 16),
                        color,
                        active: true,
                        permissions,
                        updatedAt: serverTimestamp()
                    };
                    if (!existingRole) payload.createdAt = serverTimestamp();
                    await setDoc(doc(db, "adminRoleDefinitions", roleId), payload, { merge: true });
                    await fantzawyaLogAdminActivity({
                        action: "custom_role_saved",
                        details: (editingRoleId ? "Updated rank: " : "Created rank: ") + name
                    });
                    appAlert(editingRoleId ? "Custom rank updated." : "Custom rank created.");
                    await fantzawyaOpenAdminPanelRefresh();
                } catch (error) {
                    console.error("Could not save custom rank:", error);
                    roleFormStatus.textContent = "Could not save rank: " + (error.code || error.message || "error");
                    appAlert("Could not save custom rank (" + (error.code || error.message || "error") + ").");
                    roleSaveButton.disabled = false;
                }
            });

            const roleFormActions = fantzawyaAdminElement("div", "fantz-admin-button-row");
            roleFormActions.append(roleSaveButton, roleCancelButton);
            roleForm.append(roleFormGrid, fantzawyaAdminElement("h4", "", "Rank permissions"), permissionGrid,
                roleFormActions, roleFormStatus, roleList);
            roleManagementSection.append(roleForm);

            const assignmentSection = fantzawyaAdminElement("section", "fantz-admin-section is-wide");
            assignmentSection.append(
                fantzawyaAdminElement("h3", "", "👥 Assign Admin Rank"),
                fantzawyaAdminElement("p", "fantz-admin-description", "Assign a standard Admin rank or one of your active custom ranks to a member.")
            );
            const assignMemberSelect = document.createElement("select");
            assignMemberSelect.setAttribute("aria-label", "Member to promote");
            const assignPlaceholder = document.createElement("option");
            assignPlaceholder.value = "";
            assignPlaceholder.textContent = "Select a member...";
            assignMemberSelect.append(assignPlaceholder);
            members.filter(member => {
                const email = String(member.profile.email || member.role?.email || "").toLowerCase();
                return member.uid !== auth.currentUser?.uid
                    && !member.profile.isOwner
                    && email !== OWNER_EMAIL
                    && email !== OWNER_WIFE_EMAIL
                    && member.role?.role !== "owner_wife";
            }).forEach(member => {
                const option = document.createElement("option");
                option.value = member.uid;
                option.textContent = (member.profile.username || "Unknown member") + " · " + member.uid.slice(0, 8);
                assignMemberSelect.append(option);
            });
            const assignRoleSelect = document.createElement("select");
            assignRoleSelect.setAttribute("aria-label", "Admin rank to assign");
            const standardAdminOption = document.createElement("option");
            standardAdminOption.value = "admin";
            standardAdminOption.textContent = "🛡️ Standard Admin";
            assignRoleSelect.append(standardAdminOption);
            roleDefinitionsSnapshot.docs.filter(item => item.data()?.active !== false).forEach(roleDoc => {
                const definition = roleDoc.data() || {};
                const option = document.createElement("option");
                option.value = "custom:" + roleDoc.id;
                option.textContent = (definition.icon || "🛡️") + " " + (definition.name || "Custom Admin");
                assignRoleSelect.append(option);
            });
            const assignButton = fantzawyaAdminElement("button", "fantz-admin-action is-credit", "ASSIGN RANK");
            assignButton.type = "button";
            const assignmentStatus = fantzawyaAdminElement("p", "fantz-admin-status");
            assignButton.addEventListener("click", async () => {
                if (!isOwnerAccount(auth.currentUser)) return;
                const targetUid = assignMemberSelect.value;
                const member = members.find(item => item.uid === targetUid);
                if (!member) {
                    appAlert("Select a member first.");
                    return;
                }
                const targetEmail = String(member.profile.email || member.role?.email || "").toLowerCase();
                if (member.profile.isOwner || targetEmail === OWNER_EMAIL || targetEmail === OWNER_WIFE_EMAIL || member.role?.role === "owner_wife") {
                    appAlert("This protected account cannot be assigned a regular admin rank.");
                    return;
                }
                const selectedRole = assignRoleSelect.value;
                const customRoleId = selectedRole.startsWith("custom:") ? selectedRole.slice(7) : "";
                const definition = customRoleId
                    ? (roleDefinitionsSnapshot.docs.find(item => item.id === customRoleId)?.data() || null)
                    : null;
                if (customRoleId && (!definition || definition.active === false)) {
                    appAlert("This custom rank is not available.");
                    return;
                }
                assignButton.disabled = true;
                try {
                    const oldRole = adminRoleByUid.get(targetUid) || {};
                    const role = customRoleId ? "custom_admin" : "admin";
                    const payload = {
                        uid: targetUid,
                        role,
                        active: true,
                        createdAt: oldRole.createdAt || Timestamp.now(),
                        updatedAt: serverTimestamp(),
                        grantedBy: auth.currentUser.uid
                    };
                    if (customRoleId) {
                        payload.customRoleId = customRoleId;
                        payload.customRoleName = definition.name || "Custom Admin";
                        payload.customRoleIcon = definition.icon || "🛡️";
                        payload.customRoleColor = definition.color || "#8b5cf6";
                    }
                    await setDoc(doc(db, "adminRoles", targetUid), payload);
                    try {
                        await updateDoc(doc(db, "publicProfiles", targetUid), {
                            isAdmin: true,
                            adminRoleName: customRoleId ? (definition.name || "Custom Admin") : "ADMIN",
                            adminRoleIcon: customRoleId ? (definition.icon || "🛡️") : "🛡️",
                            adminRoleColor: customRoleId ? (definition.color || "#8b5cf6") : "#60a5fa",
                            updatedAt: serverTimestamp()
                        });
                    } catch (profileError) {
                        console.warn("Admin role saved; profile badge sync will be refreshed separately:", profileError);
                    }
                    await fantzawyaLogAdminActivity({
                        action: "admin_granted",
                        targetUid,
                        targetUsername: member.profile.username || targetUid,
                        details: "Assigned " + (customRoleId ? (definition.name || "Custom Admin") : "Standard Admin")
                    });
                    appAlert("Admin rank assigned successfully.");
                    await fantzawyaOpenAdminPanelRefresh();
                } catch (error) {
                    console.error("Could not assign admin rank:", error);
                    assignmentStatus.textContent = "Could not assign rank: " + (error.code || error.message || "error");
                    appAlert("Could not assign admin rank (" + (error.code || error.message || "error") + ").");
                    assignButton.disabled = false;
                }
            });
            assignmentSection.append(
                fantzawyaAdminField("Member", assignMemberSelect),
                fantzawyaAdminField("Rank", assignRoleSelect),
                assignButton,
                assignmentStatus
            );
            roleManagementSection.append(assignmentSection);
            renderRoleDefinitions();
            content.append(roleManagementSection);
        }

        if (viewAllMembersButton) {
            viewAllMembersButton.addEventListener("click", () => {
                const isOpening = membersSection.hidden;
                membersSection.hidden = !isOpening;
                viewAllMembersButton.textContent = isOpening ? "Hide" : "View All";
                viewAllMembersButton.setAttribute("aria-expanded", String(isOpening));
                if (isOpening) membersSection.scrollIntoView({ behavior: "smooth", block: "start" });
            });
        }
        let activitySnapshot = { docs: [], size: 0 };
        let activityLogUnavailable = false;
        try {
            if (fantzawyaCanAdmin("view_activity_log")) {
                activitySnapshot = await getDocs(query(
                    collection(db, "adminActivityLogs"),
                    orderBy("createdAt", "desc"),
                    limit(50)
                ));
            }
        } catch (activityError) {
            activityLogUnavailable = true;
            console.warn("Could not load admin activity log:", activityError);
        }

        const activitySection = fantzawyaAdminElement("section", "fantz-admin-section is-wide");
        activitySection.append(
            fantzawyaAdminElement("h3", "", "Activity Log"),
            fantzawyaAdminElement("p", "fantz-admin-description", "Every administrative action is recorded with the person who performed it, the affected member, and the time.")
        );
        const activityList = fantzawyaAdminElement("div", "fantz-admin-list");
        const activityLabels = {
            ban: "Member banned",
            unban: "Member unbanned",
            time_deduction_added: "Study time deducted",
            time_deduction_removed: "Study time deduction removed",
            time_credit_added: "Study time added",
            time_credit_removed: "Added study time removed",
            admin_granted: "Admin access granted",
            admin_revoked: "Admin access revoked",
            owner_wife_granted: "Owner's Wife appointed",
            owner_wife_revoked: "Owner's Wife role removed",
            custom_role_saved: "Custom admin rank updated"
        };
        const activityItems = activitySnapshot.docs.map(item => ({ id: item.id, ...item.data() }));
        if (isOwnerAccount(auth.currentUser)) {
            const deleteAllActivityButton = fantzawyaAdminElement("button", "fantz-admin-action is-danger", "DELETE ACTIVITY LOG");
            deleteAllActivityButton.type = "button";
            deleteAllActivityButton.addEventListener("click", async () => {
                if (!await appConfirm("Permanently delete every activity log entry? This cannot be undone.")) return;
                deleteAllActivityButton.disabled = true;
                deleteAllActivityButton.textContent = "DELETING...";
                try {
                    const allLogs = await getDocs(collection(db, "adminActivityLogs"));
                    for (let offset = 0; offset < allLogs.docs.length; offset += 450) {
                        const batch = writeBatch(db);
                        allLogs.docs.slice(offset, offset + 450).forEach(logDoc => batch.delete(logDoc.ref));
                        await batch.commit();
                    }
                    appAlert("All activity log entries have been deleted.");
                    await fantzawyaOpenAdminPanelRefresh();
                } catch (error) {
                    console.error("Could not delete activity logs:", error);
                    appAlert("Could not delete activity logs (" + (error.code || error.message || "error") + ").");
                    deleteAllActivityButton.disabled = false;
                    deleteAllActivityButton.textContent = "DELETE ACTIVITY LOG";
                }
            });
            activitySection.append(deleteAllActivityButton);
        }
        if (!activityItems.length) {
            activityList.append(fantzawyaAdminElement(
                "p",
                "fantz-admin-empty",
                activityLogUnavailable
                    ? "Publish the latest Firestore Rules from firestore-rules-spark.txt to enable the activity log. Other admin tools can still be used."
                    : "No admin actions have been recorded yet. New actions will appear here."
            ));
        }
        activityItems.forEach(item => {
            const row = fantzawyaAdminElement("article", "fantz-admin-activity-row");
            const heading = fantzawyaAdminElement("div", "fantz-admin-activity-heading");
            heading.append(
                fantzawyaAdminElement("strong", "", activityLabels[item.action] || item.action || "Admin action"),
                fantzawyaAdminElement("span", "fantz-admin-badge " + (item.actorRole === "owner" ? "is-owner" : ""), String(item.actorRole || "admin").toUpperCase())
            );
            const target = item.targetUsername ? "Target: " + item.targetUsername : "System action";
            const actor = "By " + (item.actorUsername || "Unknown admin");
            const when = item.createdAt?.toDate ? item.createdAt.toDate().toLocaleString() : "Time unavailable";
            row.append(
                heading,
                fantzawyaAdminElement("p", "fantz-admin-activity-meta", actor + " · " + target),
                fantzawyaAdminElement("p", "fantz-admin-activity-details", item.details || "No additional details."),
                fantzawyaAdminElement("small", "fantz-admin-activity-time", when)
            );
            if (isOwnerAccount(auth.currentUser)) {
                const deleteLogButton = fantzawyaAdminElement("button", "fantz-admin-action is-danger", "DELETE");
                deleteLogButton.type = "button";
                deleteLogButton.addEventListener("click", async () => {
                    if (!await appConfirm("Permanently delete this activity log entry?")) return;
                    deleteLogButton.disabled = true;
                    try {
                        await deleteDoc(doc(db, "adminActivityLogs", item.id));
                        row.remove();
                        appAlert("Activity log entry deleted.");
                    } catch (error) {
                        console.error("Could not delete activity log entry:", error);
                        deleteLogButton.disabled = false;
                        appAlert("Could not delete this log (" + (error.code || error.message || "error") + ").");
                    }
                });
                row.append(deleteLogButton);
            }
            activityList.append(row);
        });
        activitySection.append(activityList);
        content.append(activitySection);

        // Member feedback: loaded only when the team presses the button (keeps Firestore reads low).
        const feedbackSection = fantzawyaAdminElement("section", "fantz-admin-section is-wide");
        const feedbackHeading = fantzawyaAdminElement("h3", "", "💬 Member Feedback");
        const feedbackDescription = fantzawyaAdminElement("p", "fantz-admin-description", "Ideas, bug reports and comments sent by members. Showing the latest 30.");
        const feedbackLoadButton = fantzawyaAdminElement("button", "fantz-admin-action", "LOAD FEEDBACK");
        feedbackLoadButton.type = "button";
        const feedbackList = fantzawyaAdminElement("div", "fantz-admin-list");
        const feedbackLabels = { idea: "💡 Idea", bug: "🐞 Bug", praise: "❤️ Praise", other: "💬 Other", rating: "⭐ Rating" };
        const renderFeedback = snapshot => {
            feedbackList.replaceChildren();
            if (!snapshot.size) { feedbackList.append(fantzawyaAdminElement("p", "fantz-admin-empty", "No feedback yet.")); return; }
            snapshot.docs.forEach(item => {
                const data = item.data();
                const row = fantzawyaAdminElement("div", "fantz-admin-row");
                const details = fantzawyaAdminElement("div", "fantz-admin-row-details");
                const sender = profileByUid.get(data.uid)?.username || "Member";
                const when = typeof data.createdAt?.toDate === "function" ? data.createdAt.toDate().toLocaleString() : "";
                const stars = Number.isInteger(data.rating) ? " · " + "★".repeat(data.rating) : "";
                details.append(
                    fantzawyaAdminElement("strong", "", sender + " · " + (feedbackLabels[data.category] || "Feedback") + stars + (data.status === "reviewed" ? " · ✔ reviewed" : " · NEW")),
                    fantzawyaAdminElement("small", "", String(data.message || (data.category === "rating" ? "(star rating only)" : "")) + (when ? " · " + when : ""))
                );
                const actions = fantzawyaAdminElement("div", "fantz-admin-row-actions");
                const reviewButton = fantzawyaAdminElement("button", "fantz-admin-action", data.status === "reviewed" ? "MARK NEW" : "MARK REVIEWED");
                reviewButton.type = "button";
                reviewButton.addEventListener("click", async () => {
                    reviewButton.disabled = true;
                    try {
                        await updateDoc(doc(db, "feedback", item.id), {
                            status: data.status === "reviewed" ? "new" : "reviewed",
                            reviewedBy: auth.currentUser.uid,
                            reviewedAt: serverTimestamp()
                        });
                        feedbackLoadButton.click();
                    } catch (error) { console.error("Could not update feedback:", error); reviewButton.disabled = false; }
                });
                const deleteButton = fantzawyaAdminElement("button", "fantz-admin-action is-danger", "DELETE");
                deleteButton.type = "button";
                deleteButton.addEventListener("click", async () => {
                    if (!await showAppPopup("Delete this feedback?", { confirm: true, title: "DELETE FEEDBACK", okLabel: "Delete" })) return;
                    deleteButton.disabled = true;
                    try { await deleteDoc(doc(db, "feedback", item.id)); row.remove(); }
                    catch (error) { console.error("Could not delete feedback:", error); deleteButton.disabled = false; }
                });
                actions.append(reviewButton, deleteButton);
                row.append(details, actions);
                feedbackList.append(row);
            });
        };
        feedbackLoadButton.addEventListener("click", async () => {
            feedbackLoadButton.disabled = true;
            try {
                renderFeedback(await getDocs(query(collection(db, "feedback"), orderBy("createdAt", "desc"), limit(30))));
                feedbackLoadButton.textContent = "REFRESH";
            } catch (error) {
                console.error("Could not load feedback:", error);
                feedbackList.replaceChildren(fantzawyaAdminElement("p", "fantz-admin-empty", "Could not load feedback. Publish the latest Firestore rules."));
            } finally { feedbackLoadButton.disabled = false; }
        });
        feedbackSection.append(feedbackHeading, feedbackDescription, feedbackLoadButton, feedbackList);
        content.append(feedbackSection);

        const recentSection = fantzawyaAdminElement("section", "fantz-admin-section is-wide");
        recentSection.append(fantzawyaAdminElement("h3", "", "📋 Recent Study Deductions"));
        const recentList = fantzawyaAdminElement("div", "fantz-admin-list");
        const penalties = penaltiesSnapshot.docs.map(item => ({ id: item.id, ...item.data() }))
            .sort((a, b) => {
                const aTime = typeof a.createdAt?.toMillis === "function" ? a.createdAt.toMillis() : Date.parse(a.createdAt || 0) || 0;
                const bTime = typeof b.createdAt?.toMillis === "function" ? b.createdAt.toMillis() : Date.parse(b.createdAt || 0) || 0;
                return bTime - aTime;
            });

        if (!penalties.length) recentList.append(fantzawyaAdminElement("p", "fantz-admin-empty", "No deductions have been added yet."));
        penalties.forEach(penalty => {
            const profile = profileByUid.get(penalty.uid);
            const row = fantzawyaAdminElement("div", "fantz-admin-row");
            const details = fantzawyaAdminElement("div", "fantz-admin-row-details");
            const adjustmentType = penalty.adjustmentType === "credit" ? "credit" : "deduction";
            details.append(
                fantzawyaAdminElement("strong", "", (profile?.username || "Member") + " · " + (adjustmentType === "credit" ? "+" : "−") + formatStudyDuration(penalty.durationSeconds)),
                fantzawyaAdminElement("small", "", (penalty.reason || "No reason provided") + " · By " + (profileByUid.get(penalty.issuedBy)?.username || (penalty.issuerRole === "owner" ? "Website Owner" : "Admin")))
            );
            const removeButton = fantzawyaAdminElement("button", "fantz-admin-action is-danger", "REMOVE");
            removeButton.type = "button";
            removeButton.hidden = adjustmentType === "credit"
                ? !fantzawyaCanAdmin("add_time")
                : !fantzawyaCanAdmin("deduct_time");
            removeButton.addEventListener("click", async () => {
                const canRemoveAdjustment = adjustmentType === "credit"
                    ? fantzawyaCanAdmin("add_time")
                    : fantzawyaCanAdmin("deduct_time");
                if (!canRemoveAdjustment) return;
                if (!await appConfirm("Remove this " + (adjustmentType === "credit" ? "time addition" : "deduction") + "? The member's effective study time will be recalculated.")) return;
                removeButton.disabled = true;
                try {
                    const penaltyRef = doc(db, "studyPenalties", penalty.id);
                    await runTransaction(db, async transaction => {
                        const penaltySnapshot = await transaction.get(penaltyRef);
                        if (!penaltySnapshot.exists()) throw new Error("This deduction no longer exists.");
                        const penaltyData = penaltySnapshot.data();
                        const targetUid = String(penaltyData.uid || "");
                        if (!targetUid) throw new Error("The deduction has an invalid member ID.");
                        const profileRef = doc(db, "publicProfiles", targetUid);
                        const profileSnapshot = await transaction.get(profileRef);
                        if (!profileSnapshot.exists()) throw new Error("Member profile not found.");
                        const durationSeconds = Math.max(0, Math.floor(Number(penaltyData.durationSeconds) || 0));
                        const isCredit = penaltyData.adjustmentType === "credit";
                        if (isCredit && !fantzawyaCanAdmin("add_time")) throw new Error("Your rank does not have permission to remove added study time.");
                        const field = isCredit ? "studyTimeCreditSeconds" : "studyTimePenaltySeconds";
                        const current = Math.max(0, Math.floor(Number(profileSnapshot.data()[field]) || 0));
                        transaction.delete(penaltyRef);
                        transaction.delete(doc(db, "leaderboardAdjustments", penalty.id));
                        transaction.set(profileRef, {
                            [field]: Math.max(0, current - durationSeconds),
                            [isCredit ? "studyTimeCreditUpdatedAt" : "studyTimePenaltyUpdatedAt"]: serverTimestamp()
                        }, { merge: true });
                    });
                    await getDoc(doc(db, "publicProfiles", penalty.uid)).catch(() => null); // sync the live listeners
                    await fantzawyaLogAdminActivity({
                        action: adjustmentType === "credit" ? "time_credit_removed" : "time_deduction_removed",
                        targetUid: penalty.uid,
                        targetUsername: profileByUid.get(penalty.uid)?.username || penalty.uid,
                        details: "Removed " + formatStudyDuration(penalty.durationSeconds) + " · " + (penalty.reason || "No reason provided")
                    });
                    appAlert(adjustmentType === "credit" ? "Added study time removed." : "Study time deduction removed.");
                    if (currentProfile && auth.currentUser?.uid === penalty.uid) {
                        const field = adjustmentType === "credit" ? "studyTimeCreditSeconds" : "studyTimePenaltySeconds";
                        currentProfile[field] = Math.max(0, Math.floor(Number(currentProfile[field]) || 0) - Math.max(0, Math.floor(Number(penalty.durationSeconds) || 0)));
                        await loadStudyStats(penalty.uid);
                    }
                    row.remove();
                    await fantzawyaOpenAdminPanelRefresh();
                } catch (error) {
                    console.error("Could not remove study penalty:", error);
                    removeButton.disabled = false;
                    appAlert("Could not remove deduction (" + (error.code || error.message || "error") + ").");
                }
            });
            row.append(details, removeButton);
            recentList.append(row);
        });
        recentSection.append(recentList);
        content.append(recentSection);
    } catch (error) {
        console.error("Could not load Fantzawya Admin Panel:", error);
        content.textContent = "Could not load admin data (" + (error.code || error.message || "error") + "). Check the Firestore Rules section provided with this update.";
    } finally {
        fantzawyaAdminPanelLoading = false;
    }
}

async function fantzawyaOpenAdminPanelRefresh() {
    if (!fantzawyaAdminPanel || !document.getElementById("page-admin")?.classList.contains("active")) return;
    fantzawyaAdminPanelLoading = false;
    await fantzawyaOpenAdminPanel();
}

function fantzawyaWatchOwnPublicStudyProfile(uid) {
    if (fantzawyaPublicProfileStatsWatchedUid === uid) return;
    fantzawyaPublicProfileStatsUnsubscribe?.();
    fantzawyaPublicProfileStatsUnsubscribe = null;
    fantzawyaPublicProfileStatsWatchedUid = uid;
    if (!uid) return;

    fantzawyaPublicProfileStatsUnsubscribe = onSnapshot(
        doc(db, "publicProfiles", uid),
        snapshot => {
            if (auth.currentUser?.uid !== uid || !snapshot.exists()) return;
            const data = snapshot.data() || {};
            currentProfile = {
                ...(currentProfile || {}),
                studyTimeCreditSeconds: Math.max(0, Math.floor(Number(data.studyTimeCreditSeconds) || 0)),
                studyTimePenaltySeconds: Math.max(0, Math.floor(Number(data.studyTimePenaltySeconds) || 0)),
                integrityScore: getAccountIntegrityScore(data)
            };
            renderAccountIntegrity(document.getElementById("profileIntegrityCard"), data);
            queueStudyStatsRefresh(uid);
        },
        error => console.error("Public profile study-time listener failed:", error)
    );
}

function fantzawyaWatchOwnStudyPenalties(uid) {
    if (fantzawyaStudyPenaltyWatchedUid === uid) return;
    fantzawyaStudyPenaltyUnsubscribe?.();
    fantzawyaStudyPenaltyUnsubscribe = null;
    fantzawyaStudyPenaltyWatchedUid = uid;
    if (!uid) return;
    const penaltiesQuery = query(collection(db, "studyPenalties"), where("uid", "==", uid));
    fantzawyaStudyPenaltyUnsubscribe = onSnapshot(penaltiesQuery, () => {
        queueStudyStatsRefresh(uid);
    }, error => {
        console.error("Study penalty listener failed:", error);
    });
}

/* SUPPORT CHAT (Help page): who is writing, and the red badge in the menu */
function getSupportContext() {
    const user = auth.currentUser;
    const role = isOwnerAccount(user) ? "owner" : fantzawyaAdminRole;
    const isStaff = ["owner", "owner_wife", "admin", "custom_admin"].includes(role);
    const customName = fantzawyaAdminRoleDefinition?.name || fantzawyaAdminRoleData?.customRoleName || "ADMIN";
    const customIcon = fantzawyaAdminRoleDefinition?.icon || fantzawyaAdminRoleData?.customRoleIcon || "🛡️";
    const roleLabel = role === "owner" ? "👑 OWNER"
        : role === "owner_wife" ? "💗 OWNER'S WIFE"
        : role === "custom_admin" ? `${customIcon} ${String(customName).toUpperCase()}`
        : role === "admin" ? "🛡️ ADMIN"
        : "";
    const username = String(currentProfile?.username || (user?.email || "").split("@")[0] || "Member").trim().slice(0, 40) || "Member";
    return { uid: user?.uid || null, username, role, isStaff, roleLabel: roleLabel.slice(0, 40) };
}

function setHelpNavBadge(count) {
    ["helpNavBadge", "mobileHelpNavBadge"].forEach(id => {
        const badge = document.getElementById(id);
        if (!badge) return;
        badge.textContent = count > 9 ? "9+" : String(count);
        badge.hidden = !(count > 0);
    });
}

supportChatController = createSupportChat({
    db,
    auth,
    fs: { collection, doc, getDoc, getDocs, onSnapshot, query, orderBy, limit, limitToLast, where, writeBatch, serverTimestamp, updateDoc },
    getContext: getSupportContext,
    onBadge: setHelpNavBadge
});

onAuthStateChanged(auth, user => {
    fantzawyaRefreshAdminAccess(user).then(() => {
        if (user) supportChatController?.refreshBadge();
    }).catch(error => {
        console.error("Fantzawya admin access initialization failed:", error);
    });
    if (!user) {
        supportChatController?.close();
        setHelpNavBadge(0);
        initOwnerNotices(null);
        initUserWarnings(null);
        initSingleSession(null);
        clearPremiumState();
        clearTimeout(ratingPromptTimer);
        ratingPromptUid = null;
        document.getElementById("ratingPromptModal")?.remove();
        fantzawyaWatchOwnStudyPenalties(null);
        fantzawyaWatchOwnPublicStudyProfile(null);
        if (document.getElementById("page-admin")?.classList.contains("active")) showPage("overview");
    } else {
        initOwnerNotices(user.uid);
        initUserWarnings(user.uid);
        fantzawyaWatchOwnStudyPenalties(user.uid);
        fantzawyaWatchOwnPublicStudyProfile(user.uid);
    }
});


/* PREMIUM FEATURES: themes, badge/frame, study sounds, export and advanced statistics.
   The subscription itself is verified by the payments Worker; the features below are cosmetic or
   work on data the member already owns, so they are gated in the interface only. */
const premiumState = { active: false, uid: null };
let premiumStatusKnownUid = null; // set once the payments Worker has answered for this member
const PREMIUM_CACHE_MS = 7 * 86400000;
const PREMIUM_THEMES = {
    default: { label: "Default", swatch: "#22d3ee" },
    violet: { label: "Violet", swatch: "#a78bfa", bg: "#0d0a17", s1: "#17122a", s2: "#201a38", s3: "#2b2449", accent: "#a78bfa", accentDark: "#7c5ce0", rgb: "167,139,250" },
    sunset: { label: "Sunset", swatch: "#fb923c", bg: "#140c0a", s1: "#1f1411", s2: "#2a1b16", s3: "#38251d", accent: "#fb923c", accentDark: "#c2410c", rgb: "251,146,60" },
    forest: { label: "Forest", swatch: "#4ade80", bg: "#0a120d", s1: "#101c14", s2: "#16271b", s3: "#1f3626", accent: "#4ade80", accentDark: "#16a34a", rgb: "74,222,128" },
    rose: { label: "Rose", swatch: "#fb7185", bg: "#150a10", s1: "#21121a", s2: "#2d1824", s3: "#3d2232", accent: "#fb7185", accentDark: "#e11d48", rgb: "251,113,133" },
    gold: { label: "Gold", swatch: "#facc15", bg: "#12100a", s1: "#1d1a0f", s2: "#292414", s3: "#383119", accent: "#facc15", accentDark: "#ca8a04", rgb: "250,204,21" }
};
function premiumStorageGet(key) { try { return localStorage.getItem(key); } catch { return null; } }
function premiumStorageSet(key, value) { try { if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, value); } catch { /* storage blocked */ } }

function ensurePremiumStyles() {
    if (document.getElementById("premiumStyles")) return;
    const style = document.createElement("style");
    style.id = "premiumStyles";
    const themeCss = Object.entries(PREMIUM_THEMES).filter(([, t]) => t.bg).map(([name, t]) => `
        html[data-fz-theme="${name}"]{--bg:${t.bg};--dark:${t.bg};--surface:${t.s1};--card:${t.s1};--surface-2:${t.s2};--card-light:${t.s2};--surface-3:${t.s3};
            --lime:${t.accent};--lime-d:${t.accentDark};--gradient:linear-gradient(135deg,${t.accent},${t.accentDark});
            --glass-fill:linear-gradient(145deg,rgba(${t.rgb},.24),rgba(${t.rgb},.06));--glass-fill-hover:linear-gradient(145deg,rgba(${t.rgb},.34),rgba(${t.rgb},.1));--glass-border:rgba(${t.rgb},.38)}
        html[data-fz-theme="${name}"] body{background-color:${t.bg}}`).join("\n");
    style.textContent = themeCss + `
        body.premium-active #topbarAvatar, body.premium-active #profileAvatar{box-shadow:0 0 0 3px #facc15,0 0 16px rgba(250,204,21,.55)!important}
        body.premium-active #topbarUsername::after{content:" ⭐"}
        .premium-hub{margin:18px 0;padding:18px;border-radius:18px;border:1px solid rgba(250,204,21,.35);background:rgba(250,204,21,.05);text-align:left}
        .premium-hub-head{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap}
        .premium-hub-head h3{margin:2px 0 0}
        .premium-hub-eyebrow{font-size:.72rem;letter-spacing:.12em;color:#facc15;font-weight:800}
        .premium-hub-badge{padding:5px 12px;border-radius:999px;background:rgba(250,204,21,.16);color:#facc15;font-weight:800;font-size:.75rem}
        .premium-hub-text{margin:8px 0;opacity:.8;font-size:.9rem}
        .premium-hub-upgrade{display:flex;gap:10px;flex-wrap:wrap;margin:10px 0}
        .premium-hub-upgrade select{flex:1;min-width:160px;padding:10px 12px;border-radius:10px}
        .premium-hub-btn{padding:9px 16px;border-radius:10px;border:1px solid rgba(255,255,255,.25);background:transparent;color:inherit;font:inherit;font-weight:700;cursor:pointer}
        .premium-hub-btn.primary{background:#facc15;color:#1a1400;border-color:#facc15}
        .premium-hub-btn:disabled{opacity:.45;cursor:not-allowed}
        .premium-hub-grid[hidden]{display:none}
        .premium-hub-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:12px;margin-top:14px}
        .premium-feature{padding:14px;border-radius:14px;border:1px solid rgba(255,255,255,.12);background:rgba(255,255,255,.03)}
        .premium-feature.is-wide{grid-column:1/-1}
        .premium-feature h4{margin:0 0 4px}
        .premium-feature p{margin:0 0 10px;opacity:.75;font-size:.88rem}
        .premium-feature.is-locked{opacity:.6}
        .premium-feature.is-locked h4::after{content:" 🔒"}
        .premium-theme-row,.premium-sound-row,.premium-actions{display:flex;flex-wrap:wrap;gap:8px}
        .premium-theme-btn{display:flex;align-items:center;gap:6px;padding:6px 10px;border-radius:999px;border:2px solid transparent;background:rgba(255,255,255,.07);color:inherit;font:inherit;font-size:.82rem;cursor:pointer}
        .premium-theme-btn i{width:14px;height:14px;border-radius:50%;display:inline-block}
        .premium-theme-btn.active,.premium-sound-btn.active{border-color:#facc15}
        .premium-sound-btn{padding:6px 12px;border-radius:999px;border:2px solid transparent;background:rgba(255,255,255,.07);color:inherit;font:inherit;font-size:.82rem;cursor:pointer}
        .premium-volume{display:flex;align-items:center;gap:10px;margin-top:10px;font-size:.85rem}
        .premium-volume input{flex:1}
        .premium-stats-out{margin-top:12px}
        .premium-stat-cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin-bottom:14px}
        .premium-stat-card{padding:10px 12px;border-radius:12px;background:rgba(255,255,255,.06)}
        .premium-stat-card small{display:block;opacity:.7;font-size:.75rem}
        .premium-stat-card strong{font-size:1.15rem}
        .premium-chart{display:flex;align-items:flex-end;gap:6px;height:120px;margin:6px 0 4px}
        .premium-chart div{flex:1;display:flex;flex-direction:column;justify-content:flex-end;align-items:center;height:100%}
        .premium-chart span{display:block;width:100%;min-height:2px;border-radius:6px 6px 0 0;background:var(--lime,#22d3ee)}
        .premium-chart-labels{display:flex;gap:6px;font-size:.68rem;opacity:.7}
        .premium-chart-labels span{flex:1;text-align:center}
    `;
    document.head.append(style);
}

function applyPremiumTheme() {
    const saved = premiumStorageGet("fantzawyaTheme:" + (premiumState.uid || ""));
    const name = premiumState.active && PREMIUM_THEMES[saved]?.bg ? saved : "default";
    if (name === "default") document.documentElement.removeAttribute("data-fz-theme");
    else document.documentElement.setAttribute("data-fz-theme", name);
    document.querySelectorAll(".premium-theme-btn").forEach(button => button.classList.toggle("active", button.dataset.theme === name));
}

function applyPremiumUi() {
    ensurePremiumStyles();
    document.body.classList.toggle("premium-active", premiumState.active);
    document.querySelectorAll("[data-premium-feature]").forEach(card => {
        card.classList.toggle("is-locked", !premiumState.active);
        card.querySelectorAll("button, input").forEach(control => { control.disabled = !premiumState.active; });
    });
    const upgradeBox = document.getElementById("premiumUpgradeBox");
    if (upgradeBox) upgradeBox.hidden = premiumState.active;
    const badgeState = document.getElementById("premiumBadgeState");
    if (badgeState) badgeState.textContent = premiumState.active ? "Active ✓" : "Locked until you subscribe";
    const devicesState = document.getElementById("premiumDevicesState");
    if (devicesState) devicesState.textContent = premiumState.active ? "Active ✓ — you can stay logged in on several devices" : "Free accounts: one device at a time";
    if (!premiumState.active) stopPremiumSound();
    applyPremiumTheme();
}

function setPremiumActive(uid, active, { persist = true } = {}) {
    premiumState.uid = uid;
    premiumState.active = Boolean(active) && Boolean(uid);
    if (persist && uid) premiumStatusKnownUid = uid;
    if (persist && uid) premiumStorageSet("fantzawyaPremium:" + uid, JSON.stringify({ active: premiumState.active, at: Date.now() }));
    applyPremiumUi();
    if (!premiumState.active) premiumBadgeCache.clear();
}

// Instant cosmetic state at login; the Worker answer (refreshPremiumStatus) replaces it a moment later.
function applyCachedPremium(user) {
    let cached = null;
    try { cached = JSON.parse(premiumStorageGet("fantzawyaPremium:" + user.uid) || "null"); } catch { cached = null; }
    const fresh = cached && Date.now() - (cached.at || 0) < PREMIUM_CACHE_MS;
    setPremiumActive(user.uid, fresh && cached.active === true, { persist: false });
}
function clearPremiumState() {
    premiumStatusKnownUid = null;
    premiumState.uid = null;
    premiumState.active = false;
    applyPremiumUi();
}

/* badges for other members (trusted answer from the Worker) */
const premiumBadgeCache = new Map();
async function fetchPremiumUids(uids) {
    const now = Date.now();
    const missing = uids.filter(uid => !(premiumBadgeCache.get(uid)?.at > now - 10 * 60 * 1000));
    if (missing.length && auth.currentUser) {
        try {
            const token = await auth.currentUser.getIdToken();
            const response = await fetch(PREMIUM_API_BASE + "/api/premium/badges", {
                method: "POST",
                headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
                body: JSON.stringify({ uids: missing.slice(0, 50) })
            });
            if (response.ok) {
                const data = await response.json();
                const premiumSet = new Set(Array.isArray(data.premiumUids) ? data.premiumUids : []);
                missing.slice(0, 50).forEach(uid => premiumBadgeCache.set(uid, { premium: premiumSet.has(uid), at: now }));
            }
        } catch (error) { console.warn("Could not load Premium badges:", error?.message || error); }
    }
    return new Set(uids.filter(uid => premiumBadgeCache.get(uid)?.premium));
}
async function decorateLeaderboardPremium(list, uids) {
    if (!auth.currentUser || !uids.length) return;
    const premiumUids = await fetchPremiumUids(uids);
    list.querySelectorAll(".leaderboard-row[data-uid]").forEach(row => {
        if (!premiumUids.has(row.dataset.uid) || row.querySelector(".premium-star")) return;
        const star = document.createElement("span");
        star.className = "premium-star";
        star.textContent = " ⭐";
        star.title = "Premium member";
        row.querySelector(".leaderboard-member strong")?.append(star);
    });
}

/* themes */
function buildPremiumThemeButtons() {
    const row = document.getElementById("premiumThemeRow");
    if (!row || row.childElementCount) return;
    Object.entries(PREMIUM_THEMES).forEach(([name, theme]) => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "premium-theme-btn";
        button.dataset.theme = name;
        const dot = document.createElement("i");
        dot.style.background = theme.swatch;
        button.append(dot, document.createTextNode(theme.label));
        button.addEventListener("click", () => {
            if (!premiumState.active) return;
            premiumStorageSet("fantzawyaTheme:" + premiumState.uid, name);
            applyPremiumTheme();
        });
        row.append(button);
    });
}

/* study sounds (generated with the Web Audio API, no files needed) */
const PREMIUM_SOUNDS = { rain: "🌧️ Rain", ocean: "🌊 Ocean", wind: "🌬️ Wind", fan: "🌀 Fan", white: "⚪ White noise" };
let premiumAudio = null;
function makeNoiseBuffer(context, kind) {
    const length = context.sampleRate * 4;
    const buffer = context.createBuffer(1, length, context.sampleRate);
    const data = buffer.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, last = 0;
    for (let i = 0; i < length; i += 1) {
        const white = Math.random() * 2 - 1;
        if (kind === "white") data[i] = white * 0.5;
        else if (kind === "brown") { last = (last + 0.02 * white) / 1.02; data[i] = last * 3.5; }
        else {
            b0 = 0.99886 * b0 + white * 0.0555179; b1 = 0.99332 * b1 + white * 0.0750759; b2 = 0.969 * b2 + white * 0.153852;
            b3 = 0.8665 * b3 + white * 0.3104856; b4 = 0.55 * b4 + white * 0.5329522; b5 = -0.7616 * b5 - white * 0.016898;
            data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11; b6 = white * 0.115926;
        }
    }
    return buffer;
}
function startPremiumSound(name) {
    stopPremiumSound();
    const AudioCtor = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtor || !premiumState.active) return;
    const context = new AudioCtor();
    const source = context.createBufferSource();
    source.buffer = makeNoiseBuffer(context, name === "white" ? "white" : name === "ocean" || name === "fan" ? "brown" : "pink");
    source.loop = true;
    const master = context.createGain();
    master.gain.value = Number(document.getElementById("premiumVolume")?.value || 40) / 100;
    let node = source;
    const chain = (filter) => { node.connect(filter); node = filter; };
    const extras = [];
    if (name === "rain") {
        const hp = context.createBiquadFilter(); hp.type = "highpass"; hp.frequency.value = 500; chain(hp);
        const lp = context.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 7000; chain(lp);
    } else if (name === "fan") {
        const lp = context.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 700; chain(lp);
    } else if (name === "wind" || name === "ocean") {
        const lp = context.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = name === "wind" ? 1200 : 900; chain(lp);
        const swell = context.createGain(); swell.gain.value = 0.6; chain(swell);
        const lfo = context.createOscillator(); lfo.frequency.value = name === "wind" ? 0.15 : 0.1;
        const depth = context.createGain(); depth.gain.value = 0.4;
        lfo.connect(depth); depth.connect(swell.gain); lfo.start(); extras.push(lfo);
    }
    node.connect(master);
    master.connect(context.destination);
    source.start();
    premiumAudio = { name, context, source, master, extras };
    document.querySelectorAll(".premium-sound-btn").forEach(button => button.classList.toggle("active", button.dataset.sound === name));
}
function stopPremiumSound() {
    if (premiumAudio) {
        try { premiumAudio.source.stop(); premiumAudio.extras.forEach(item => item.stop()); premiumAudio.context.close(); } catch { /* already stopped */ }
        premiumAudio = null;
    }
    document.querySelectorAll(".premium-sound-btn").forEach(button => button.classList.remove("active"));
}
function buildPremiumSoundButtons() {
    const row = document.getElementById("premiumSoundRow");
    if (!row || row.childElementCount) return;
    Object.entries(PREMIUM_SOUNDS).forEach(([name, label]) => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "premium-sound-btn";
        button.dataset.sound = name;
        button.textContent = label;
        button.addEventListener("click", () => { if (premiumAudio?.name === name) stopPremiumSound(); else startPremiumSound(name); });
        row.append(button);
    });
    document.getElementById("premiumVolume")?.addEventListener("input", event => {
        if (premiumAudio) premiumAudio.master.gain.value = Number(event.target.value) / 100;
    });
}

/* statistics and export */
async function loadPremiumRecords() {
    const user = auth.currentUser;
    if (!user || !premiumState.active) throw new Error("Premium is not active.");
    const records = await fetchStudyRecords(user.uid);
    return { records, timeZone: currentProfile?.studyTimeZone || getLocalStudyTimeZone() };
}
function premiumChart(items, labelFor) {
    const max = Math.max(1, ...items.map(item => item.seconds));
    const chart = document.createElement("div");
    chart.className = "premium-chart";
    const labels = document.createElement("div");
    labels.className = "premium-chart-labels";
    items.forEach(item => {
        const column = document.createElement("div");
        const bar = document.createElement("span");
        bar.style.height = Math.round((item.seconds / max) * 100) + "%";
        column.title = labelFor(item) + ": " + formatHm(item.seconds);
        column.append(bar);
        chart.append(column);
        const label = document.createElement("span");
        label.textContent = labelFor(item);
        labels.append(label);
    });
    const wrap = document.createElement("div");
    wrap.append(chart, labels);
    return wrap;
}
function premiumStatCard(label, value) {
    const card = document.createElement("div");
    card.className = "premium-stat-card";
    card.append(Object.assign(document.createElement("small"), { textContent: label }), Object.assign(document.createElement("strong"), { textContent: value }));
    return card;
}
async function showPremiumStats() {
    const out = document.getElementById("premiumStatsOut");
    const button = document.getElementById("premiumStatsLoad");
    if (!out || !premiumState.active) return;
    button.disabled = true;
    out.textContent = "Loading…";
    try {
        const { records, timeZone } = await loadPremiumRecords();
        const weeks = compareWeeks(records, timeZone);
        const best = bestStudyHour(records, timeZone);
        const cards = document.createElement("div");
        cards.className = "premium-stat-cards";
        cards.append(
            premiumStatCard("This week", formatHm(weeks.thisWeek)),
            premiumStatCard("Last week", formatHm(weeks.lastWeek)),
            premiumStatCard("Change", weeks.deltaPct === null ? "—" : (weeks.deltaPct > 0 ? "+" : "") + weeks.deltaPct + "%"),
            premiumStatCard("Best study hour", best ? hourLabel(best.hour) : "—")
        );
        const daily = Object.assign(document.createElement("h5"), { textContent: "Last 7 days" });
        const weekly = Object.assign(document.createElement("h5"), { textContent: "Last 8 weeks" });
        daily.style.margin = weekly.style.margin = "10px 0 0";
        out.replaceChildren(cards, daily,
            premiumChart(buildDailyTotals(records, timeZone, 7), item => item.key.slice(5)),
            weekly,
            premiumChart(buildWeeklyTotals(records, timeZone, 8), item => item.key.slice(5)));
        if (!records.length) out.append(Object.assign(document.createElement("p"), { textContent: "No completed sessions yet. Your charts will appear after your first session.", className: "premium-hub-text" }));
        button.textContent = "Refresh statistics";
    } catch (error) {
        console.error("Premium statistics failed:", error?.code || error);
        out.textContent = "Could not load your statistics. Try again later.";
    } finally { button.disabled = !premiumState.active; }
}
function escapeHtmlText(value) {
    return String(value ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
async function exportPremiumLog(kind) {
    const status = document.getElementById("premiumExportStatus");
    if (!premiumState.active) return;
    status.textContent = "Preparing…";
    try {
        const { records, timeZone } = await loadPremiumRecords();
        if (!records.length) { status.textContent = "No completed sessions to export yet."; return; }
        if (kind === "csv") {
            const url = URL.createObjectURL(new Blob([recordsToCsv(records, timeZone)], { type: "text/csv;charset=utf-8" }));
            const link = document.createElement("a");
            link.href = url; link.download = "fantzawya-study-log.csv";
            document.body.append(link); link.click(); link.remove();
            setTimeout(() => URL.revokeObjectURL(url), 5000);
        } else {
            const rows = [...records].sort((a, b) => b.endedAtMillis - a.endedAtMillis).map(record =>
                `<tr><td>${escapeHtmlText(dayKeyInZone(record.endedAtMillis, timeZone))}</td><td>${escapeHtmlText(formatHm(record.durationSeconds))}</td><td>${record.mode === "stopwatch" ? "Stopwatch" : "Countdown"}</td></tr>`).join("");
            const total = records.reduce((sum, record) => sum + record.durationSeconds, 0);
            const page = `<!doctype html><html><head><meta charset="utf-8"><title>Fantzawya study log</title><style>body{font-family:Arial,sans-serif;padding:24px}table{border-collapse:collapse;width:100%}td,th{border:1px solid #bbb;padding:6px 10px;text-align:left}th{background:#eee}</style></head><body><h2>Fantzawya 3ama - Study log</h2><p>${records.length} sessions - total ${escapeHtmlText(formatHm(total))}</p><table><thead><tr><th>Date</th><th>Duration</th><th>Mode</th></tr></thead><tbody>${rows}</tbody></table><script>window.onload=function(){window.print()}<\/script></body></html>`;
            const url = URL.createObjectURL(new Blob([page], { type: "text/html" }));
            if (!window.open(url, "_blank")) status.textContent = "Allow pop-ups for this site to print the log.";
            setTimeout(() => URL.revokeObjectURL(url), 60000);
        }
        if (!status.textContent.startsWith("Allow")) status.textContent = "Done ✓";
    } catch (error) {
        console.error("Premium export failed:", error?.code || error);
        status.textContent = "Could not export your log. Try again later.";
    }
}
function initPremiumHub() {
    ensurePremiumStyles();
    buildPremiumThemeButtons();
    buildPremiumSoundButtons();
    const toggleButton = document.getElementById("premiumToggleFeatures");
    const grid = document.querySelector(".premium-hub-grid");
    const setFeaturesHidden = hidden => {
        if (grid) grid.hidden = hidden;
        if (toggleButton) { toggleButton.textContent = hidden ? "Show features" : "Hide features"; toggleButton.setAttribute("aria-expanded", String(!hidden)); }
        premiumStorageSet("fantzawyaPremiumFeaturesHidden", hidden ? "1" : null);
    };
    setFeaturesHidden(premiumStorageGet("fantzawyaPremiumFeaturesHidden") === "1");
    toggleButton?.addEventListener("click", () => setFeaturesHidden(!grid?.hidden));
    document.getElementById("premiumStatsLoad")?.addEventListener("click", showPremiumStats);
    document.getElementById("premiumExportCsv")?.addEventListener("click", () => exportPremiumLog("csv"));
    document.getElementById("premiumExportPdf")?.addEventListener("click", () => exportPremiumLog("pdf"));
    applyPremiumUi();
}
initPremiumHub();

/* FANTZAWYA PREMIUM — manual WhatsApp subscriptions */
const PREMIUM_API_BASE = "https://fantzawya-payments.01283618091mahmoud.workers.dev";
const PREMIUM_WHATSAPP = "201289243824";

async function refreshPremiumStatus(user = auth.currentUser) {
    const textNode = document.getElementById("premiumStatusText") || {};
    const badge = document.getElementById("premiumStatusBadge") || {};
    const messageNode = document.getElementById("premiumPaymentMessage");
    if (!user) return;
    try {
        const token = await user.getIdToken();
        const response = await fetch(PREMIUM_API_BASE + "/api/me/status", {
            headers: { Authorization: "Bearer " + token }
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || "Could not load subscription status.");
        const profileBadge = document.querySelector("#page-profile .profile-hero-content > .profile-badge");
        if (auth.currentUser?.uid === user.uid) setPremiumActive(user.uid, Boolean(data.premiumActive));
        if (data.premiumActive) {
            badge.textContent = "PREMIUM ACTIVE";
            if (profileBadge) profileBadge.textContent = "✦ PREMIUM MEMBER";
            textNode.textContent = "Your Premium subscription is active until " + new Date(data.subscription.expiresAt).toLocaleString() + ".";
        } else if (data.exemptFromAds) {
            badge.textContent = "AD-FREE";
            if (profileBadge) profileBadge.textContent = "COMMUNITY MEMBER";
            textNode.textContent = "Your account has a free ad exemption from the owner. This is not a paid Premium subscription.";
        } else {
            badge.textContent = "NOT ACTIVE";
            if (profileBadge) profileBadge.textContent = "COMMUNITY MEMBER";
            textNode.textContent = "Contact us on WhatsApp to request Premium and remove ads.";
        }
    } catch (error) {
        if (messageNode) messageNode.textContent = error.message;
    }
}

function startManualPremiumRequest() {
    const messageNode = document.getElementById("premiumPaymentMessage");
    const user = auth.currentUser;
    if (!user) {
        if (messageNode) messageNode.textContent = "Please sign in first.";
        return;
    }

    const planSelect = document.getElementById("premiumPlanSelect");
    const selectedPlan = planSelect?.selectedOptions?.[0];
    const planKey = planSelect?.value || "monthly";
    const plans = {
        monthly: { name: "1 Month", days: 30, price: 19 },
        quarterly: { name: "3 Months", days: 90, price: 49 },
        yearly: { name: "1 Year", days: 365, price: 149 }
    };
    const plan = plans[planKey] || plans.monthly;
    const username = String(currentProfile?.username || user.displayName ||
        (user.email ? user.email.split("@")[0] : "") || "Unknown").trim();

    const message = [
        "مرحباً، عايز أشترك في Fantzawya 3ama Premium.",
        "",
        "تفاصيل الاشتراك:",
        "الباقة: " + plan.name,
        "المدة: " + plan.days + " يوم",
        "السعر: " + plan.price + " جنيه مصري",
        "",
        "بيانات الحساب:",
        "Username: " + username,
        "Email: " + (user.email || "غير متاح"),
        "Firebase UID: " + user.uid,
        "",
        "من فضلك ابعتلي طريقة التحويل وتفاصيل الدفع."
    ].join("\n");

    const url = "https://wa.me/" + PREMIUM_WHATSAPP + "?text=" + encodeURIComponent(message);
    const whatsappWindow = window.open(url, "_blank");
    if (!whatsappWindow) window.location.href = url;
    if (messageNode) messageNode.textContent = "اتفتح واتساب برسالة فيها الباقة وبيانات حسابك. الاشتراك بيتفعل بعد مراجعة التحويل يدوياً.";
}

document.getElementById("premiumSubscribeBtn")?.addEventListener("click", startManualPremiumRequest);
document.getElementById("premiumRefreshBtn")?.addEventListener("click", () => refreshPremiumStatus());

/* END FANTZAWYA ADMIN PANEL */


onAuthStateChanged(auth, async user => {
    if (authFlowInProgress) return;
    // While the reset page is open nobody stays signed in behind it.
    if (resetModeActive) { if (user) signOut(auth).catch(() => {}); return; }
    const nextUid = user?.uid || null;
    if (activeAuthUid !== nextUid) {
        stopAuthenticatedSubscriptions();
        activeAuthUid = nextUid;
        if (user) {
            dashboard.hidden = true;
            mobileNav.hidden = true;
            authContainer.hidden = false;
        }
    }
    if (user) {
        if (dashboardLoadedUid === user.uid) return;
        await loadDashboard(user);
    } else {
        accountBanUnsubscribe?.();
        accountBanUnsubscribe = null;
        dashboard.hidden = true;
        mobileNav.hidden = true;
        authContainer.hidden = false;
    }
});







/* ONE-TIME OFFICIAL WHATSAPP CHANNEL INVITATION */
function showWhatsAppChannelInvitation() {
    const modal = document.getElementById("whatsappChannelModal");
    const joinLink = document.getElementById("whatsappChannelJoin");
    if (!modal || !joinLink) return;

    const storageKey = "fantzawya_whatsapp_channel_invited_v1";
    try {
        if (localStorage.getItem(storageKey) === "1") return;
    } catch (error) {
        console.warn("Could not read WhatsApp invitation preference:", error);
    }

    if (!joinLink.dataset.invitationHandlerReady) {
        joinLink.dataset.invitationHandlerReady = "1";
        joinLink.addEventListener("click", () => {
            try {
                localStorage.setItem(storageKey, "1");
            } catch (error) {
                console.warn("Could not save WhatsApp invitation preference:", error);
            }
            modal.hidden = true;
            modal.setAttribute("aria-hidden", "true");
            document.body.classList.remove("whatsapp-channel-open");
        });
    }

    modal.hidden = false;
    modal.setAttribute("aria-hidden", "false");
    document.body.classList.add("whatsapp-channel-open");
}

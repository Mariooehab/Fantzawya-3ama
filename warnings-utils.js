/* =====================================================================
   MEMBER WARNINGS (shared by owner/index.html and app.js)
   One document per warning in `userWarnings/{id}`:
     recipientUid / recipientUsername   -> the member who receives it (only they, and staff, can read it)
     category                           -> inappropriate_language | suspicious_study_time | other
     reason                             -> text written by the sender
     sessionId / sessionSummary         -> optional study session the warning is about
     senderUid / senderName / createdAt / read / readAt
   Pure helpers only (no Firebase imports) so they can be unit tested with node:test.
===================================================================== */

export const WARNING_REASON_MAX = 500;

export const WARNING_CATEGORIES = [
    { id: "inappropriate_language", label: "Inappropriate language · ألفاظ غير لائقة / سب" },
    { id: "suspicious_study_time", label: "Suspicious study time · وقت دراسة مشكوك فيه" },
    { id: "other", label: "Other · سبب آخر" }
];

const CATEGORY_TITLES = {
    inappropriate_language: "Inappropriate language",
    suspicious_study_time: "Suspicious study time",
    other: "Rule violation"
};

export function isWarningCategory(value) {
    return Object.prototype.hasOwnProperty.call(CATEGORY_TITLES, value);
}

export function warningCategoryTitle(category) {
    return CATEGORY_TITLES[category] || CATEGORY_TITLES.other;
}

export function formatWarningDuration(totalSeconds) {
    const seconds = Math.max(0, Math.floor(Number(totalSeconds) || 0));
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    if (h > 0) return `${h}h ${m}m`;
    if (m > 0) return `${m}m`;
    return `${seconds}s`;
}

function toMillis(value) {
    if (value && typeof value.toMillis === "function") return value.toMillis();
    if (value && typeof value.seconds === "number") return value.seconds * 1000;
    const n = Number(value);
    return Number.isFinite(n) ? n : 0;
}

/** Small snapshot of a study session stored inside the warning (so it survives later edits). */
export function summarizeSession(sessionId, data = {}) {
    if (!sessionId) return null;
    return {
        mode: String(data.mode || "").slice(0, 20),
        status: String(data.status || "").slice(0, 20),
        startedAtMs: toMillis(data.startedAt),
        durationSeconds: Math.max(0, Math.floor(Number(data.durationSeconds) || 0))
    };
}

/** One readable line, e.g. "Session on 17 Dec 2026, 21:03 · countdown · 3h 12m". */
export function describeSession(summary, locale = "en-GB") {
    if (!summary || typeof summary !== "object") return "";
    const parts = [];
    const startedAtMs = toMillis(summary.startedAtMs);
    if (startedAtMs > 0) {
        const date = new Date(startedAtMs);
        parts.push("Session on " + date.toLocaleDateString(locale, { day: "numeric", month: "short", year: "numeric" })
            + ", " + date.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" }));
    } else {
        parts.push("Study session");
    }
    if (summary.mode) parts.push(String(summary.mode));
    if (Number(summary.durationSeconds) > 0) parts.push(formatWarningDuration(summary.durationSeconds));
    return parts.join(" · ");
}

/**
 * Validates what the owner typed and builds the Firestore document.
 * `serverTimestamp` is injected so this stays free of Firebase imports.
 */
export function buildWarningDoc({ recipient, session, category, reason, sender, serverTimestamp }) {
    const recipientUid = String(recipient?.uid || "").trim();
    if (!recipientUid) return { ok: false, error: "Choose a member first." };
    if (sender?.uid && sender.uid === recipientUid) return { ok: false, error: "You cannot warn yourself." };
    if (!isWarningCategory(category)) return { ok: false, error: "Choose a warning type." };
    const cleanReason = String(reason || "").trim();
    if (!cleanReason) return { ok: false, error: "Write the reason for the warning." };
    if (cleanReason.length > WARNING_REASON_MAX) {
        return { ok: false, error: `The reason must be ${WARNING_REASON_MAX} characters or fewer.` };
    }
    const sessionId = session?.id ? String(session.id).trim() : "";
    return {
        ok: true,
        value: {
            recipientUid,
            recipientUsername: String(recipient.username || "Member").trim().slice(0, 40) || "Member",
            category,
            reason: cleanReason,
            sessionId: sessionId || null,
            sessionSummary: sessionId ? summarizeSession(sessionId, session.data || {}) : null,
            senderUid: String(sender?.uid || ""),
            senderName: String(sender?.name || "Fantzawya Team").trim().slice(0, 80) || "Fantzawya Team",
            createdAt: serverTimestamp(),
            read: false
        }
    };
}

/** The warning the member should see now: unread ones only, newest first. */
export function pickNextWarning(items) {
    return (Array.isArray(items) ? items : [])
        .filter(item => item && item.read !== true)
        .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt))[0] || null;
}

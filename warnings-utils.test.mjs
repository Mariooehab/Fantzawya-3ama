import assert from "node:assert/strict";
import test from "node:test";
import {
    WARNING_REASON_MAX,
    buildWarningDoc,
    describeSession,
    formatWarningDuration,
    isWarningCategory,
    pickNextWarning,
    summarizeSession,
    warningCategoryTitle
} from "./warnings-utils.js";

const stamp = () => "SERVER_TIME";
const sender = { uid: "owner1", name: "Owner" };
const recipient = { uid: "user1", username: "Ali" };

test("durations are short and readable", () => {
    assert.equal(formatWarningDuration(45), "45s");
    assert.equal(formatWarningDuration(600), "10m");
    assert.equal(formatWarningDuration(3 * 3600 + 12 * 60 + 5), "3h 12m");
    assert.equal(formatWarningDuration(-5), "0s");
    assert.equal(formatWarningDuration("abc"), "0s");
});

test("only known categories are accepted", () => {
    assert.equal(isWarningCategory("inappropriate_language"), true);
    assert.equal(isWarningCategory("suspicious_study_time"), true);
    assert.equal(isWarningCategory("other"), true);
    assert.equal(isWarningCategory("toString"), false);
    assert.equal(isWarningCategory(""), false);
    assert.equal(warningCategoryTitle("nope"), "Rule violation");
});

test("session summary keeps only the small fields", () => {
    assert.equal(summarizeSession("", { mode: "countdown" }), null);
    const summary = summarizeSession("s1", {
        mode: "countdown", status: "completed", durationSeconds: 7200.9,
        startedAt: { toMillis: () => 1766000000000 }, uid: "secret"
    });
    assert.deepEqual(summary, { mode: "countdown", status: "completed", startedAtMs: 1766000000000, durationSeconds: 7200 });
});

test("session line mentions date, mode and duration", () => {
    const line = describeSession({ startedAtMs: 1766000000000, mode: "countdown", durationSeconds: 3900 });
    assert.match(line, /^Session on /);
    assert.match(line, /countdown/);
    assert.match(line, /1h 5m$/);
    assert.equal(describeSession(null), "");
    assert.equal(describeSession({ mode: "", durationSeconds: 0 }), "Study session");
});

test("a valid warning builds the expected document", () => {
    const result = buildWarningDoc({
        recipient, sender, serverTimestamp: stamp,
        category: "suspicious_study_time", reason: "  Timer left running overnight  ",
        session: { id: "s1", data: { mode: "until", status: "completed", durationSeconds: 36000 } }
    });
    assert.equal(result.ok, true);
    assert.equal(result.value.reason, "Timer left running overnight");
    assert.equal(result.value.sessionId, "s1");
    assert.equal(result.value.sessionSummary.durationSeconds, 36000);
    assert.equal(result.value.read, false);
    assert.equal(result.value.createdAt, "SERVER_TIME");
    assert.equal(result.value.senderUid, "owner1");
    assert.deepEqual(Object.keys(result.value).sort(), [
        "category", "createdAt", "read", "reason", "recipientUid", "recipientUsername",
        "senderName", "senderUid", "sessionId", "sessionSummary"
    ]);
});

test("a warning without a session stores nulls", () => {
    const result = buildWarningDoc({ recipient, sender, serverTimestamp: stamp, category: "other", reason: "Please be respectful" });
    assert.equal(result.ok, true);
    assert.equal(result.value.sessionId, null);
    assert.equal(result.value.sessionSummary, null);
});

test("bad input is rejected with a message", () => {
    const base = { recipient, sender, serverTimestamp: stamp, category: "other", reason: "x" };
    assert.equal(buildWarningDoc({ ...base, recipient: {} }).ok, false);
    assert.equal(buildWarningDoc({ ...base, recipient: { uid: "owner1" } }).error, "You cannot warn yourself.");
    assert.equal(buildWarningDoc({ ...base, category: "bad" }).ok, false);
    assert.equal(buildWarningDoc({ ...base, reason: "   " }).ok, false);
    assert.equal(buildWarningDoc({ ...base, reason: "a".repeat(WARNING_REASON_MAX + 1) }).ok, false);
    assert.equal(buildWarningDoc({ ...base, reason: "a".repeat(WARNING_REASON_MAX) }).ok, true);
});

test("the member sees the newest unread warning first", () => {
    const items = [
        { id: "a", read: true, createdAt: { toMillis: () => 300 } },
        { id: "b", read: false, createdAt: { toMillis: () => 100 } },
        { id: "c", createdAt: { toMillis: () => 200 } }
    ];
    assert.equal(pickNextWarning(items).id, "c");
    assert.equal(pickNextWarning([{ id: "x", read: true }]), null);
    assert.equal(pickNextWarning(null), null);
});

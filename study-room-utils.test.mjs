import assert from "node:assert/strict";
import test from "node:test";
import {
    areStudyRoomMembersReady,
    buildStudyRoomCreationDocument,
    buildStudyRoomLeavePlan,
    getStudyRoomElapsedSeconds,
    getStudyRoomRemainingSeconds
} from "./study-room-utils.js";

const start = Date.parse("2026-11-28T10:00:00.000Z");
const room = overrides => ({
    mode: "countdown",
    durationSeconds: 120,
    startedAt: new Date(start),
    pausedSeconds: 0,
    isPaused: false,
    ...overrides
});

test("room pause freezes countdown and resume subtracts the shared paused duration", () => {
    const pausedRoom = room({
        isPaused: true,
        pausedAt: new Date(start + 45_000),
        pausedSeconds: 10
    });
    assert.equal(getStudyRoomElapsedSeconds(pausedRoom, start + 90_000), 35);
    assert.equal(getStudyRoomRemainingSeconds(pausedRoom, start + 90_000), 85);

    const resumedRoom = room({ pausedSeconds: 55 });
    assert.equal(getStudyRoomElapsedSeconds(resumedRoom, start + 90_000), 35);
    assert.equal(getStudyRoomRemainingSeconds(resumedRoom, start + 90_000), 85);
});

test("until and stopwatch modes exclude cumulative and current pause time", () => {
    const untilRoom = room({
        mode: "until",
        targetEndAt: new Date(start + 120_000),
        isPaused: true,
        pausedAt: new Date(start + 45_000),
        pausedSeconds: 10
    });
    assert.equal(getStudyRoomRemainingSeconds(untilRoom, start + 180_000), 85);

    const stopwatchRoom = room({
        mode: "stopwatch",
        isPaused: true,
        pausedAt: new Date(start + 45_000),
        pausedSeconds: 10
    });
    assert.equal(getStudyRoomElapsedSeconds(stopwatchRoom, start + 180_000), 35);
});

test("a new or not-ready member prevents the room from starting", () => {
    assert.equal(areStudyRoomMembersReady({ memberUids: ["owner"], readyUids: [] }), false);
    assert.equal(areStudyRoomMembersReady({
        memberUids: ["owner", "friend"],
        readyUids: ["owner"]
    }), false);
    assert.equal(areStudyRoomMembersReady({
        memberUids: ["owner", "friend"],
        readyUids: ["owner", "friend"]
    }), true);
    assert.equal(areStudyRoomMembersReady({
        memberUids: ["owner"],
        readyUids: ["owner", "stale"]
    }), false);
});

test("room creation documents match the complete Firestore schema for every timer mode", () => {
    const createdAt = { serverTimestamp: true };
    const targetEndAt = { toMillis: () => start + 3_600_000 };
    const expectedKeys = [
        "name", "ownerUid", "ownerUsername", "memberUids", "readyUids", "mode",
        "durationSeconds", "targetEndAt", "status", "createdAt", "startedAt",
        "endedAt", "isPaused", "pausedAt", "pausedSeconds"
    ];

    for (const [mode, durationSeconds, target] of [
        ["stopwatch", 0, null],
        ["countdown", 3600, null],
        ["until", 0, targetEndAt]
    ]) {
        const document = buildStudyRoomCreationDocument({
            name: "  Biology  ",
            ownerUid: "owner-uid",
            ownerUsername: "Mario",
            mode,
            durationSeconds,
            targetEndAt: target,
            createdAt
        });
        assert.deepEqual(Object.keys(document), expectedKeys);
        assert.equal(document.name, "Biology");
        assert.deepEqual(document.memberUids, ["owner-uid"]);
        assert.deepEqual(document.readyUids, []);
        assert.equal(document.durationSeconds, durationSeconds);
        assert.equal(document.targetEndAt, target);
        assert.equal(document.createdAt, createdAt);
        assert.equal(document.status, "waiting");
        assert.equal(document.startedAt, null);
        assert.equal(document.endedAt, null);
        assert.equal(document.isPaused, false);
        assert.equal(document.pausedAt, null);
        assert.equal(document.pausedSeconds, 0);
    }
});

test("room creation rejects invalid names, fractional seconds, and mode mismatches", () => {
    const base = {
        name: "Study",
        ownerUid: "owner-uid",
        ownerUsername: "Mario",
        mode: "countdown",
        durationSeconds: 60,
        targetEndAt: null,
        createdAt: { serverTimestamp: true }
    };

    assert.throws(() => buildStudyRoomCreationDocument({ ...base, name: " " }));
    assert.throws(() => buildStudyRoomCreationDocument({ ...base, durationSeconds: 60.5 }));
    assert.throws(() => buildStudyRoomCreationDocument({ ...base, mode: "stopwatch", durationSeconds: 60 }));
    assert.throws(() => buildStudyRoomCreationDocument({ ...base, mode: "until", durationSeconds: 0 }));
});

test("a host leaving with remaining members transfers ownership and records the event", () => {
    const timestamp = { serverTimestamp: true };
    const plan = buildStudyRoomLeavePlan({
        room: {
            ownerUid: "host",
            memberUids: ["host", "member"],
            participantEventRevision: 4,
            status: "waiting"
        },
        roomId: "room-id",
        uid: "host",
        now: start,
        serverTimestampValue: timestamp,
        nextOwnerUsername: "MemberName"
    });

    assert.deepEqual(plan.updates.memberUids, ["member"]);
    assert.equal(plan.updates.ownerUid, "member");
    assert.equal(plan.updates.ownerUsername, "MemberName");
    assert.equal(plan.updates.participantEventRevision, 5);
    assert.equal(plan.updates.lastParticipantEvent.createdAt, timestamp);
    assert.equal(plan.updates.lastParticipantEvent.action, "left");
    assert.equal(plan.hostTransferred, true);
    assert.equal(plan.completion, null);
});

test("an active participant's completion is included in the leave transaction plan", () => {
    const timestamp = { serverTimestamp: true };
    const plan = buildStudyRoomLeavePlan({
        room: {
            ownerUid: "host",
            memberUids: ["host", "member"],
            participantEventRevision: 1,
            status: "active",
            mode: "countdown",
            durationSeconds: 120,
            startedAt: new Date(start)
        },
        roomId: "room-id",
        uid: "member",
        now: start + 90_000,
        serverTimestampValue: timestamp
    });

    assert.deepEqual(plan.updates.memberUids, ["host"]);
    assert.equal(plan.completion.durationSeconds, 90);
    assert.equal(plan.completion.endedAt, timestamp);
    assert.equal(plan.completion.completedAt, timestamp);
    assert.equal(plan.completion.uid, "member");
    assert.equal(plan.status, "active");
});

test("the last host cancels a waiting room or completes an active room", () => {
    const timestamp = { serverTimestamp: true };
    const waiting = buildStudyRoomLeavePlan({
        room: {
            ownerUid: "host",
            memberUids: ["host"],
            status: "waiting"
        },
        roomId: "waiting-room",
        uid: "host",
        now: start,
        serverTimestampValue: timestamp
    });
    assert.equal(waiting.status, "cancelled");
    assert.equal(waiting.updates.endedAt, timestamp);
    assert.deepEqual(waiting.updates.memberUids, []);

    const active = buildStudyRoomLeavePlan({
        room: {
            ownerUid: "host",
            memberUids: ["host"],
            status: "active",
            mode: "stopwatch",
            startedAt: new Date(start)
        },
        roomId: "active-room",
        uid: "host",
        now: start + 95_000,
        serverTimestampValue: timestamp
    });
    assert.equal(active.status, "completed");
    assert.equal(active.updates.finalSeconds, 95);
    assert.equal(active.updates.autoEnded, false);
    assert.equal(active.completion.durationSeconds, 95);
    assert.equal(active.completion.endedAt, timestamp);
});

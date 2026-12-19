import test from "node:test";
import assert from "node:assert/strict";
import { getOrCreateDeviceId, describeDevice, sessionVerdict, buildClaimDoc, DEVICE_ID_KEY } from "./single-session-utils.js";

const fakeStore = () => { const m = {}; return { getItem: k => m[k] ?? null, setItem: (k, v) => { m[k] = v; }, m }; };

test("device id is created once and reused", () => {
    const s = fakeStore();
    const a = getOrCreateDeviceId(s);
    assert.match(a, /^[a-f0-9]{32}$/);
    assert.equal(getOrCreateDeviceId(s), a);
    assert.equal(s.m[DEVICE_ID_KEY], a);
});
test("falls back to memory id when storage throws", () => {
    const bad = { getItem() { throw new Error("x"); }, setItem() { throw new Error("x"); } };
    const a = getOrCreateDeviceId(bad);
    assert.equal(getOrCreateDeviceId(bad), a);
});
test("invalid stored id is replaced", () => {
    const s = fakeStore(); s.setItem(DEVICE_ID_KEY, "bad id!");
    assert.notEqual(getOrCreateDeviceId(s), "bad id!");
});
test("describeDevice", () => {
    assert.equal(describeDevice("", true), "Android app");
    assert.equal(describeDevice("Mozilla/5.0 (Windows NT 10.0) Chrome/120 Safari/537"), "Chrome on Windows");
    assert.equal(describeDevice("Mozilla/5.0 (Windows NT 10.0) Chrome/120 Edg/120"), "Edge on Windows");
    assert.equal(describeDevice("Mozilla/5.0 (iPhone; CPU iPhone OS 17) Safari/604"), "Safari on iOS");
});
test("sessionVerdict", () => {
    assert.equal(sessionVerdict(null, "a"), "claim");
    assert.equal(sessionVerdict({ deviceId: "a" }, "a"), "keep");
    assert.equal(sessionVerdict({ deviceId: "b" }, "a"), "kick");
});
test("buildClaimDoc trims label", () => {
    assert.equal(buildClaimDoc("a", "x".repeat(200), "TS").deviceLabel.length, 80);
});

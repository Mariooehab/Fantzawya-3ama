import test from "node:test";
import assert from "node:assert/strict";
import { dayKeyInZone, weekStartKey, buildDailyTotals, buildWeeklyTotals, bestStudyHour, compareWeeks, csvEscape, recordsToCsv, formatHm, hourLabel } from "./premium-utils.js";

const TZ = "Africa/Cairo"; // UTC+2 in December
const at = iso => Date.parse(iso);
const rec = (iso, seconds, mode = "countdown") => ({ endedAtMillis: at(iso), startedAtMillis: at(iso) - seconds * 1000, durationSeconds: seconds, mode });
const NOW = at("2026-12-20T10:00:00Z"); // Sunday

test("day key uses the given time zone", () => {
    assert.equal(dayKeyInZone(at("2026-12-19T23:30:00Z"), TZ), "2026-12-20");
    assert.equal(dayKeyInZone(at("2026-12-19T23:30:00Z"), "UTC"), "2026-12-19");
});
test("weeks start on Saturday", () => {
    assert.equal(weekStartKey("2026-12-19"), "2026-12-19"); // Saturday
    assert.equal(weekStartKey("2026-12-20"), "2026-12-19"); // Sunday
    assert.equal(weekStartKey("2026-12-25"), "2026-12-19"); // Friday
    assert.equal(weekStartKey("2026-12-26"), "2026-12-26"); // next Saturday
});
test("daily totals cover the requested days, oldest first", () => {
    const out = buildDailyTotals([rec("2026-12-20T08:00:00Z", 3600), rec("2026-12-20T09:00:00Z", 1800), rec("2026-12-18T08:00:00Z", 600)], TZ, 3, NOW);
    assert.deepEqual(out, [{ key: "2026-12-18", seconds: 600 }, { key: "2026-12-19", seconds: 0 }, { key: "2026-12-20", seconds: 5400 }]);
});
test("weekly totals and comparison", () => {
    const records = [rec("2026-12-20T08:00:00Z", 7200), rec("2026-12-15T08:00:00Z", 3600)];
    const weekly = buildWeeklyTotals(records, TZ, 2, NOW);
    assert.deepEqual(weekly.map(w => w.seconds), [3600, 7200]);
    assert.deepEqual(compareWeeks(records, TZ, NOW), { thisWeek: 7200, lastWeek: 3600, deltaPct: 100 });
    assert.equal(compareWeeks([rec("2026-12-20T08:00:00Z", 60)], TZ, NOW).deltaPct, null);
});
test("best hour", () => {
    assert.equal(bestStudyHour([], TZ), null);
    const best = bestStudyHour([rec("2026-12-20T08:00:00Z", 100), rec("2026-12-19T08:30:00Z", 500), rec("2026-12-19T20:00:00Z", 50)], TZ);
    assert.deepEqual(best, { hour: 10, seconds: 600 });
    assert.equal(hourLabel(10), "10:00 AM");
    assert.equal(hourLabel(0), "12:00 AM");
    assert.equal(hourLabel(15), "3:00 PM");
});
test("csv escaping blocks formulas and quotes", () => {
    assert.equal(csvEscape("=SUM(A1)"), "'=SUM(A1)");
    assert.equal(csvEscape('a,"b"'), '"a,""b"""');
    assert.equal(csvEscape("plain"), "plain");
});
test("csv export", () => {
    const csv = recordsToCsv([rec("2026-12-20T08:00:00Z", 1800, "stopwatch")], TZ);
    const lines = csv.replace("\uFEFF", "").split("\r\n");
    assert.equal(lines[0], "Date,Start time,End time,Duration (minutes),Mode");
    assert.equal(lines[1], "2026-12-20,09:30,10:00,30.0,Stopwatch");
    assert.equal(formatHm(5400), "1h 30m");
    assert.equal(formatHm(120), "2m");
});

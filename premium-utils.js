// Pure helpers for Premium statistics and exports (no DOM, no Firebase).
const DAY_MS = 86400000;

export function dayKeyInZone(millis, timeZone) {
    return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(millis));
}

export function hourInZone(millis, timeZone) {
    const hour = new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", hour12: false }).format(new Date(millis));
    return Number(hour) % 24;
}

function keyToUtcDay(key) {
    const [y, m, d] = key.split("-").map(Number);
    return Date.UTC(y, m - 1, d) / DAY_MS;
}

function utcDayToKey(day) {
    return new Date(day * DAY_MS).toISOString().slice(0, 10);
}

// Weeks start on Saturday (Egypt).
export function weekStartKey(key) {
    const day = keyToUtcDay(key);
    const weekday = new Date(day * DAY_MS).getUTCDay(); // 0 = Sunday
    return utcDayToKey(day - ((weekday + 1) % 7));
}

export function formatHm(seconds) {
    const total = Math.max(0, Math.floor(Number(seconds) || 0));
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    return h ? `${h}h ${m}m` : `${m}m`;
}

export function buildDailyTotals(records, timeZone, days = 7, nowMs = Date.now()) {
    const totals = new Map();
    records.forEach(record => {
        const key = dayKeyInZone(record.endedAtMillis, timeZone);
        totals.set(key, (totals.get(key) || 0) + record.durationSeconds);
    });
    const todayDay = keyToUtcDay(dayKeyInZone(nowMs, timeZone));
    const out = [];
    for (let i = days - 1; i >= 0; i -= 1) {
        const key = utcDayToKey(todayDay - i);
        out.push({ key, seconds: totals.get(key) || 0 });
    }
    return out;
}

export function buildWeeklyTotals(records, timeZone, weeks = 8, nowMs = Date.now()) {
    const totals = new Map();
    records.forEach(record => {
        const key = weekStartKey(dayKeyInZone(record.endedAtMillis, timeZone));
        totals.set(key, (totals.get(key) || 0) + record.durationSeconds);
    });
    const thisWeek = keyToUtcDay(weekStartKey(dayKeyInZone(nowMs, timeZone)));
    const out = [];
    for (let i = weeks - 1; i >= 0; i -= 1) {
        const key = utcDayToKey(thisWeek - i * 7);
        out.push({ key, seconds: totals.get(key) || 0 });
    }
    return out;
}

export function bestStudyHour(records, timeZone) {
    const byHour = new Array(24).fill(0);
    records.forEach(record => { byHour[hourInZone(record.endedAtMillis, timeZone)] += record.durationSeconds; });
    let best = -1;
    byHour.forEach((seconds, hour) => { if (seconds > 0 && (best < 0 || seconds > byHour[best])) best = hour; });
    return best < 0 ? null : { hour: best, seconds: byHour[best] };
}

export function hourLabel(hour) {
    const h = ((hour % 24) + 24) % 24;
    const suffix = h < 12 ? "AM" : "PM";
    return `${h % 12 === 0 ? 12 : h % 12}:00 ${suffix}`;
}

export function compareWeeks(records, timeZone, nowMs = Date.now()) {
    const [lastWeek, thisWeek] = buildWeeklyTotals(records, timeZone, 2, nowMs).map(item => item.seconds);
    const deltaPct = lastWeek > 0 ? Math.round(((thisWeek - lastWeek) / lastWeek) * 100) : null;
    return { thisWeek, lastWeek, deltaPct };
}

// Cells starting with = + - @ are prefixed so spreadsheets never run them as formulas.
export function csvEscape(value) {
    let text = String(value ?? "");
    if (/^[=+\-@\t\r]/.test(text)) text = "'" + text;
    return /[",\n\r]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
}

export function recordsToCsv(records, timeZone) {
    const rows = [["Date", "Start time", "End time", "Duration (minutes)", "Mode"]];
    [...records].sort((a, b) => a.endedAtMillis - b.endedAtMillis).forEach(record => {
        const time = ms => new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(ms));
        rows.push([
            dayKeyInZone(record.endedAtMillis, timeZone),
            record.startedAtMillis ? time(record.startedAtMillis) : "",
            time(record.endedAtMillis),
            (record.durationSeconds / 60).toFixed(1),
            record.mode === "stopwatch" ? "Stopwatch" : "Countdown"
        ]);
    });
    return "\uFEFF" + rows.map(row => row.map(csvEscape).join(",")).join("\r\n");
}

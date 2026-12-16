import assert from "node:assert/strict";
import test from "node:test";
import {
    buildSupportPreview,
    countUnreadForStaff,
    filterInbox,
    formatSupportTime,
    isSafeSupportImage,
    supportSenderRole
} from "./support-chat.js";

test("preview collapses whitespace, shortens long text and marks photos", () => {
    assert.equal(buildSupportPreview("  hello\n\n  world  ", false), "hello world");
    assert.equal(buildSupportPreview("", true), "📷 Photo");
    assert.equal(buildSupportPreview("see this", true), "📷 see this");
    const long = buildSupportPreview("ا".repeat(300), false);
    assert.equal(Array.from(long).length, 100);
    assert.ok(long.endsWith("…"));
    assert.equal(buildSupportPreview("", false), "");
});

test("only small JPEG data URLs are rendered as photos", () => {
    assert.equal(isSafeSupportImage("data:image/jpeg;base64,/9j/4AAQSkZJRg=="), true);
    assert.equal(isSafeSupportImage("data:image/svg+xml;base64,PHN2Zz4="), false);
    assert.equal(isSafeSupportImage("https://example.com/a.jpg"), false);
    assert.equal(isSafeSupportImage("javascript:alert(1)"), false);
    assert.equal(isSafeSupportImage("data:image/jpeg;base64,AAAA\"onerror=\"x"), false);
    assert.equal(isSafeSupportImage(""), false);
    assert.equal(isSafeSupportImage(null), false);
    assert.equal(isSafeSupportImage("data:image/jpeg;base64," + "A".repeat(350001)), false);
});

test("sender role: members write as user, only the owner account is labelled owner", () => {
    assert.equal(supportSenderRole({ uid: "u1", role: "none" }, "u1"), "user");
    assert.equal(supportSenderRole({ uid: "o1", role: "owner" }, "u1"), "owner");
    assert.equal(supportSenderRole({ uid: "a1", role: "admin" }, "u1"), "admin");
    assert.equal(supportSenderRole({ uid: "a2", role: "custom_admin" }, "u1"), "admin");
    assert.equal(supportSenderRole({ uid: "o1", role: "owner" }, "o1"), "user");
});

test("inbox filters and unread count", () => {
    const items = [
        { id: "1", status: "open", unreadForStaff: true },
        { id: "2", status: "resolved", unreadForStaff: false },
        { id: "3", status: "open", unreadForStaff: false }
    ];
    assert.deepEqual(filterInbox(items, "open").map(i => i.id), ["1", "3"]);
    assert.deepEqual(filterInbox(items, "resolved").map(i => i.id), ["2"]);
    assert.equal(filterInbox(items, "all").length, 3);
    assert.equal(countUnreadForStaff(items), 1);
});

test("time shows only the clock for today and the date for older messages", () => {
    const now = new Date(2026, 11, 16, 15, 0);
    assert.ok(!formatSupportTime(new Date(2026, 11, 16, 9, 5), now).includes("·"));
    assert.ok(formatSupportTime(new Date(2026, 11, 10, 9, 5), now).includes("·"));
    assert.ok(formatSupportTime(new Date(2025, 5, 10, 9, 5), now).includes("2025"));
    assert.equal(formatSupportTime(null, now), "");
    assert.equal(formatSupportTime(new Date("nope"), now), "");
});

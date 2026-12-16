/* =====================================================================
   SUPPORT CHAT (Help page)
   One conversation per member (document id = member uid):
     supportChats/{uid}                 -> status, last message preview, unread flags
     supportChats/{uid}/messages/{id}   -> text and/or one small JPEG photo
   Members talk to the support team; the owner and every admin share one inbox
   and answer with their own name and role shown on each reply.
   Photos are resized in the browser and stored as JPEG data URLs, so no
   Firebase Storage is needed.
   All Firebase access is injected (db, auth, fs) so this file stays testable.
===================================================================== */

export const SUPPORT_TEXT_MAX = 2000;
export const SUPPORT_IMAGE_MAX_SIDE = 1280;
export const SUPPORT_IMAGE_MAX_CHARS = 300000; // firestore.rules allows up to 350000
export const SUPPORT_SOURCE_MAX_BYTES = 25 * 1024 * 1024;
const SEND_COOLDOWN_MS = 1200;
const PREVIEW_MAX_CHARS = 100;
const MESSAGE_LIMIT = 100;
const INBOX_LIMIT = 60;

/* ---------- pure helpers (unit tested) ---------- */

export function isSafeSupportImage(value) {
    return typeof value === "string"
        && value.length > 0
        && value.length <= 350000
        && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(value);
}

export function buildSupportPreview(text, hasImage) {
    const clean = String(text || "").replace(/\s+/g, " ").trim();
    if (!clean) return hasImage ? "📷 Photo" : "";
    const chars = Array.from(clean);
    const shortText = chars.length > PREVIEW_MAX_CHARS ? chars.slice(0, PREVIEW_MAX_CHARS - 1).join("") + "…" : clean;
    return hasImage ? "📷 " + shortText : shortText;
}

export function formatSupportTime(date, now = new Date()) {
    if (!(date instanceof Date) || Number.isNaN(date.getTime())) return "";
    const time = date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    if (date.toDateString() === now.toDateString()) return time;
    const sameYear = date.getFullYear() === now.getFullYear();
    const day = date.toLocaleDateString([], sameYear ? { day: "numeric", month: "short" } : { day: "numeric", month: "short", year: "numeric" });
    return `${day} · ${time}`;
}

export function supportSenderRole(context, chatId) {
    if (context.uid === chatId) return "user";
    return context.role === "owner" ? "owner" : "admin";
}

export function countUnreadForStaff(items) {
    return items.filter(item => item.unreadForStaff === true).length;
}

export function filterInbox(items, filter) {
    if (filter === "all") return items;
    if (filter === "resolved") return items.filter(item => item.status === "resolved");
    return items.filter(item => item.status !== "resolved");
}

/* ---------- photo handling ---------- */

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

/* Scales the picture down (no cropping) and returns a JPEG data URL that fits the size limit. */
export async function resizeImageToFit(file, { maxSide = SUPPORT_IMAGE_MAX_SIDE, maxChars = SUPPORT_IMAGE_MAX_CHARS } = {}) {
    const image = await loadImageFromFile(file);
    const sourceWidth = image.naturalWidth;
    const sourceHeight = image.naturalHeight;
    if (!sourceWidth || !sourceHeight) throw new Error("Could not read this image. Try a JPG or PNG photo.");

    let scale = Math.min(1, maxSide / Math.max(sourceWidth, sourceHeight));
    for (let attempt = 0; attempt < 5; attempt += 1) {
        const width = Math.max(1, Math.round(sourceWidth * scale));
        const height = Math.max(1, Math.round(sourceHeight * scale));
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext("2d");
        context.fillStyle = "#ffffff"; // JPEG has no transparency
        context.fillRect(0, 0, width, height);
        context.drawImage(image, 0, 0, width, height);
        for (let quality = 0.82; quality >= 0.4; quality -= 0.07) {
            const dataUrl = canvas.toDataURL("image/jpeg", quality);
            if (dataUrl.length <= maxChars) return dataUrl;
        }
        scale *= 0.78;
    }
    throw new Error("This photo could not be shrunk enough. Try a smaller one.");
}

/* ---------- controller ---------- */

export function createSupportChat({ db, auth, fs, getContext, root = document, onBadge = () => {} }) {
    const $ = id => root.querySelector("#" + id);
    const el = {
        page: $("page-help"),
        description: $("helpDescription"),
        tabs: $("helpTabs"),
        tabInbox: $("helpTabInbox"),
        tabMine: $("helpTabMine"),
        tabBadge: $("helpTabBadge"),
        layout: $("helpLayout"),
        inbox: $("helpInbox"),
        filters: $("helpInboxFilters"),
        inboxList: $("helpInboxList"),
        thread: $("helpThread"),
        threadEmpty: $("helpThreadEmpty"),
        threadBody: $("helpThreadBody"),
        head: $("helpThreadHead"),
        back: $("helpBackBtn"),
        headAvatar: $("helpHeadAvatar"),
        headTitle: $("helpHeadTitle"),
        headSub: $("helpHeadSub"),
        headStatus: $("helpHeadStatus"),
        resolve: $("helpResolveBtn"),
        messages: $("helpMessages"),
        attachPreview: $("helpAttachPreview"),
        attachImage: $("helpAttachImage"),
        attachRemove: $("helpAttachRemove"),
        composer: $("helpComposer"),
        file: $("helpFile"),
        attachBtn: $("helpAttachBtn"),
        input: $("helpInput"),
        sendBtn: $("helpSendBtn"),
        status: $("helpStatus")
    };
    if (!el.page || !el.composer || !el.messages) {
        return { open() {}, close() {}, refreshBadge: async () => {} };
    }

    const { collection, doc, getDoc, getDocs, onSnapshot, query, orderBy, limit, limitToLast, where, writeBatch, serverTimestamp, updateDoc } = fs;
    const readOptions = { serverTimestamps: "estimate" };

    let ctx = null;
    let tab = "inbox";
    let filter = "open";
    let chatId = null;
    let chatData = null;
    let chatLoaded = false;
    let inboxItems = [];
    let inboxLoaded = false;
    let pendingImage = "";
    let lastSendAt = 0;
    let sending = false;
    let markingRead = false;
    let isOpen = false;
    let renderedIds = [];
    let unsubInbox = null;
    let unsubChat = null;
    let unsubMessages = null;
    let lightbox = null;

    /* ----- small DOM helpers ----- */
    function make(tag, className, text) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text !== undefined) node.textContent = text;
        return node;
    }

    function initialOf(name) {
        return (Array.from(String(name || "").trim())[0] || "?").toUpperCase();
    }

    function toDate(value) {
        return value?.toDate?.() || (value instanceof Date ? value : null);
    }

    function setStatus(message, isError = false) {
        el.status.textContent = message || "";
        el.status.classList.toggle("error", !!isError);
    }

    function friendlyError(error) {
        if (error?.code === "permission-denied") {
            return "Firestore denied this. The latest Firestore rules must be published first.";
        }
        return error?.message || "Something went wrong. Try again.";
    }

    function roleClass(role) {
        return role === "owner" ? "is-owner" : role === "user" ? "is-member" : "is-admin";
    }

    function roleText(message) {
        if (message.senderRole === "user") return "MEMBER";
        if (message.roleLabel) return message.roleLabel;
        return message.senderRole === "owner" ? "👑 OWNER" : "🛡️ ADMIN";
    }

    /* ----- lightbox for photos ----- */
    function showLightbox(src) {
        if (!isSafeSupportImage(src)) return;
        if (!lightbox) {
            lightbox = make("div", "help-lightbox");
            lightbox.hidden = true;
            lightbox.setAttribute("role", "dialog");
            lightbox.setAttribute("aria-label", "Photo");
            const image = make("img");
            image.alt = "Attached photo";
            const close = make("button", "help-lightbox-close", "×");
            close.type = "button";
            close.setAttribute("aria-label", "Close photo");
            lightbox.append(image, close);
            lightbox.addEventListener("click", () => { lightbox.hidden = true; });
            document.addEventListener("keydown", event => {
                if (event.key === "Escape" && lightbox && !lightbox.hidden) lightbox.hidden = true;
            });
            (root.body || document.body).append(lightbox);
        }
        lightbox.querySelector("img").src = src;
        lightbox.hidden = false;
    }

    /* ----- listeners ----- */
    function stopThread() {
        unsubChat?.(); unsubChat = null;
        unsubMessages?.(); unsubMessages = null;
        chatId = null; chatData = null; chatLoaded = false;
        renderedIds = [];
        el.messages.replaceChildren();
    }

    function stopAll() {
        unsubInbox?.(); unsubInbox = null;
        stopThread();
    }

    /* ----- inbox (owner / admins) ----- */
    function startInbox() {
        if (unsubInbox) return;
        const inboxQuery = query(collection(db, "supportChats"), orderBy("lastMessageAt", "desc"), limit(INBOX_LIMIT));
        unsubInbox = onSnapshot(inboxQuery, snapshot => {
            inboxItems = snapshot.docs.map(item => ({ id: item.id, ...item.data(readOptions) }));
            inboxLoaded = true;
            renderInbox();
        }, error => {
            console.error("Support inbox listener failed:", error);
            el.inboxList.replaceChildren(make("p", "help-empty", friendlyError(error)));
        });
    }

    function renderInbox() {
        const unread = countUnreadForStaff(inboxItems);
        if (el.tabBadge) {
            el.tabBadge.textContent = String(unread);
            el.tabBadge.hidden = unread === 0;
        }
        const visible = filterInbox(inboxItems, filter);
        el.filters?.querySelectorAll("[data-filter]").forEach(button => {
            button.classList.toggle("active", button.dataset.filter === filter);
            button.setAttribute("aria-pressed", String(button.dataset.filter === filter));
        });
        if (!visible.length) {
            const message = !inboxItems.length
                ? "No messages yet. When a member asks for help, it shows up here."
                : filter === "resolved" ? "No resolved conversations." : "Nothing open right now. 🎉";
            el.inboxList.replaceChildren(make("p", "help-empty", message));
            return;
        }
        const rows = visible.map(item => {
            const row = make("button", "help-inbox-item");
            row.type = "button";
            row.dataset.chatId = item.id;
            row.classList.toggle("active", item.id === chatId);
            row.classList.toggle("unread", item.unreadForStaff === true);
            row.append(make("span", "help-avatar", initialOf(item.username)));
            const copy = make("span", "help-inbox-copy");
            const top = make("span", "help-inbox-top");
            top.append(make("strong", "", item.username || "Member"), make("time", "", formatSupportTime(toDate(item.lastMessageAt))));
            const sender = item.lastSenderRole === "user" ? "" : `${item.lastSenderName || "Staff"}: `;
            const preview = make("span", "help-inbox-preview", sender + (item.lastMessagePreview || ""));
            copy.append(top, preview);
            row.append(copy);
            if (item.status === "resolved") row.append(make("span", "help-chip resolved", "RESOLVED"));
            else if (item.unreadForStaff === true) row.append(make("span", "help-unread-dot"));
            row.addEventListener("click", () => openThread(item.id));
            return row;
        });
        el.inboxList.replaceChildren(...rows);
    }

    /* ----- thread ----- */
    function showThreadPane(show) {
        el.threadEmpty.hidden = show;
        el.threadBody.hidden = !show;
    }

    function openThread(id) {
        stopThread();
        chatId = id;
        showThreadPane(true);
        el.layout.dataset.view = "thread";
        setStatus("");
        resetComposer();
        renderHead();
        if (tab === "inbox") renderInbox();

        const chatRef = doc(db, "supportChats", id);
        unsubChat = onSnapshot(chatRef, snapshot => {
            if (chatId !== id) return;
            chatLoaded = true;
            chatData = snapshot.exists() ? { id: snapshot.id, ...snapshot.data(readOptions) } : null;
            renderHead();
            markRead();
        }, error => {
            console.error("Support chat listener failed:", error);
            setStatus(friendlyError(error), true);
        });

        const messagesQuery = query(collection(chatRef, "messages"), orderBy("createdAt", "asc"), limitToLast(MESSAGE_LIMIT));
        unsubMessages = onSnapshot(messagesQuery, snapshot => {
            if (chatId !== id) return;
            renderMessages(snapshot.docs.map(item => ({ id: item.id, ...item.data(readOptions) })));
            markRead();
        }, error => {
            console.error("Support messages listener failed:", error);
            setStatus(friendlyError(error), true);
        });
    }

    function closeThreadToList() {
        stopThread();
        showThreadPane(false);
        el.layout.dataset.view = "list";
        if (tab === "inbox") renderInbox();
    }

    function renderHead() {
        const own = chatId === ctx.uid;
        const staffViewing = ctx.isStaff && !own;
        el.back.hidden = !(ctx.isStaff && tab === "inbox");
        el.resolve.hidden = !staffViewing;
        el.headStatus.hidden = !chatData;
        if (own) {
            el.headAvatar.textContent = "🛟";
            el.headTitle.textContent = "Fantzawya Support";
            el.headSub.textContent = ctx.isStaff
                ? "Your own conversation with the support team."
                : "Describe your problem. The owner or an admin will answer here, and you'll see who replied.";
        } else {
            const name = chatData?.username || inboxItems.find(item => item.id === chatId)?.username || "Member";
            el.headAvatar.textContent = initialOf(name);
            el.headTitle.textContent = name;
            el.headSub.textContent = "Member · reporting a problem";
        }
        const resolved = chatData?.status === "resolved";
        el.headStatus.textContent = resolved ? "RESOLVED" : "OPEN";
        el.headStatus.classList.toggle("resolved", resolved);
        el.resolve.textContent = resolved ? "REOPEN" : "MARK RESOLVED";
    }

    function renderMessages(messages) {
        const ids = messages.map(message => message.id);
        const canAppend = renderedIds.length <= ids.length && renderedIds.every((id, index) => id === ids[index]);
        const nearBottom = el.messages.scrollHeight - el.messages.scrollTop - el.messages.clientHeight < 120;
        const firstRender = renderedIds.length === 0;
        let fresh = messages;
        if (canAppend) {
            fresh = messages.slice(renderedIds.length);
        } else {
            el.messages.replaceChildren();
        }
        el.messages.querySelector(".help-empty")?.remove();
        if (!messages.length) {
            const own = chatId === ctx.uid;
            el.messages.replaceChildren(make("p", "help-empty", own && !ctx.isStaff
                ? "No messages yet. Tell us what's wrong and attach a screenshot if it helps."
                : "No messages yet."));
            renderedIds = [];
            return;
        }
        const wasFromMe = fresh.some(message => message.senderUid === auth.currentUser?.uid);
        fresh.forEach(message => el.messages.append(buildMessage(message)));
        renderedIds = ids;
        if (firstRender || nearBottom || wasFromMe) el.messages.scrollTop = el.messages.scrollHeight;
    }

    function buildMessage(message) {
        const mine = message.senderUid === auth.currentUser?.uid;
        const fromStaff = message.senderRole !== "user";
        const item = make("article", "help-msg");
        item.classList.toggle("is-mine", mine);
        item.classList.toggle("from-staff", fromStaff);
        item.dataset.messageId = message.id;

        const meta = make("header", "help-msg-meta");
        meta.append(make("strong", "help-msg-name", message.senderName || "Member"));
        meta.append(make("span", "help-role-tag " + roleClass(message.senderRole), roleText(message)));
        const time = make("time", "help-msg-time", formatSupportTime(toDate(message.createdAt)));
        meta.append(time);
        item.append(meta);

        const bubble = make("div", "help-bubble");
        if (message.text) bubble.append(make("p", "help-text", message.text));
        if (isSafeSupportImage(message.imageUrl)) {
            const button = make("button", "help-photo");
            button.type = "button";
            button.setAttribute("aria-label", "Open photo");
            const image = make("img");
            image.alt = "Attached photo";
            image.loading = "lazy";
            image.src = message.imageUrl;
            button.append(image);
            button.addEventListener("click", () => showLightbox(message.imageUrl));
            bubble.append(button);
        }
        item.append(bubble);
        return item;
    }

    /* Clears the "new reply" flag once the person has actually opened the conversation. */
    async function markRead() {
        if (!isOpen || markingRead || !chatData || !chatId) return;
        const own = chatId === ctx.uid;
        const field = own ? "unreadForUser" : "unreadForStaff";
        if (chatData[field] !== true) return;
        markingRead = true;
        try {
            await updateDoc(doc(db, "supportChats", chatId), { [field]: false });
        } catch (error) {
            console.warn("Could not mark the conversation as read:", error);
        } finally {
            markingRead = false;
        }
    }

    async function toggleResolved() {
        if (!chatData || !ctx.isStaff || chatId === ctx.uid) return;
        const next = chatData.status === "resolved" ? "open" : "resolved";
        el.resolve.disabled = true;
        try {
            await updateDoc(doc(db, "supportChats", chatId), { status: next });
            setStatus(next === "resolved" ? "Marked as resolved." : "Conversation reopened.");
        } catch (error) {
            console.error("Support status change failed:", error);
            setStatus(friendlyError(error), true);
        } finally {
            el.resolve.disabled = false;
        }
    }

    /* ----- composer ----- */
    function resetComposer() {
        el.input.value = "";
        el.input.style.height = "";
        setPendingImage("");
    }

    function setPendingImage(dataUrl) {
        pendingImage = dataUrl || "";
        el.attachPreview.hidden = !pendingImage;
        if (pendingImage) el.attachImage.src = pendingImage;
        else el.attachImage.removeAttribute("src");
    }

    async function pickPhoto() {
        const file = el.file.files?.[0];
        el.file.value = "";
        if (!file) return;
        if (file.type && !file.type.startsWith("image/")) {
            setStatus("Please choose an image file.", true);
            return;
        }
        if (file.size > SUPPORT_SOURCE_MAX_BYTES) {
            setStatus("That photo is too large. Choose one under 25 MB.", true);
            return;
        }
        el.attachBtn.disabled = true;
        setStatus("Preparing photo…");
        try {
            setPendingImage(await resizeImageToFit(file));
            setStatus("");
        } catch (error) {
            console.error("Support photo error:", error);
            setStatus(error.message || "Could not use this photo.", true);
        } finally {
            el.attachBtn.disabled = false;
        }
    }

    async function send() {
        if (sending || !chatId) return;
        const text = el.input.value.trim();
        const image = pendingImage;
        if (!text && !image) return;
        if (text.length > SUPPORT_TEXT_MAX) {
            setStatus(`Messages can be up to ${SUPPORT_TEXT_MAX} characters.`, true);
            return;
        }
        if (Date.now() - lastSendAt < SEND_COOLDOWN_MS) {
            setStatus("Slow down a little, then send again.", true);
            return;
        }
        sending = true;
        el.sendBtn.disabled = true;
        setStatus("");
        try {
            ctx = getContext();
            if (!ctx.uid) throw new Error("Please sign in again.");
            const own = chatId === ctx.uid;
            const senderRole = supportSenderRole(ctx, chatId);
            const chatRef = doc(db, "supportChats", chatId);
            const exists = chatLoaded ? !!chatData : (await getDoc(chatRef)).exists();
            const preview = buildSupportPreview(text, !!image);
            const batch = writeBatch(db);
            batch.set(doc(collection(chatRef, "messages")), {
                senderUid: ctx.uid,
                senderName: ctx.username,
                senderRole,
                roleLabel: own ? "" : ctx.roleLabel,
                text,
                imageUrl: image,
                createdAt: serverTimestamp()
            });
            if (own) {
                const memberFields = {
                    username: ctx.username,
                    status: "open",
                    lastMessageAt: serverTimestamp(),
                    lastMessagePreview: preview,
                    lastSenderName: ctx.username,
                    lastSenderRole: "user",
                    unreadForStaff: true,
                    unreadForUser: false
                };
                if (exists) batch.update(chatRef, memberFields);
                else batch.set(chatRef, { uid: ctx.uid, createdAt: serverTimestamp(), ...memberFields });
            } else {
                if (!exists) throw new Error("This conversation no longer exists.");
                batch.update(chatRef, {
                    lastMessageAt: serverTimestamp(),
                    lastMessagePreview: preview,
                    lastSenderName: ctx.username,
                    lastSenderRole: senderRole,
                    unreadForStaff: false,
                    unreadForUser: true
                });
            }
            await batch.commit();
            lastSendAt = Date.now();
            resetComposer();
        } catch (error) {
            console.error("Support message failed:", error);
            setStatus(friendlyError(error), true);
        } finally {
            sending = false;
            el.sendBtn.disabled = false;
            el.input.focus();
        }
    }

    function autosize() {
        el.input.style.height = "auto";
        el.input.style.height = Math.min(el.input.scrollHeight, 140) + "px";
    }

    el.composer.addEventListener("submit", event => { event.preventDefault(); send(); });
    el.attachBtn.addEventListener("click", () => el.file.click());
    el.file.addEventListener("change", pickPhoto);
    el.attachRemove.addEventListener("click", () => setPendingImage(""));
    el.input.addEventListener("input", autosize);
    el.input.addEventListener("keydown", event => {
        const touchDevice = typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;
        if (event.key === "Enter" && !event.shiftKey && !event.isComposing && !touchDevice) {
            event.preventDefault();
            send();
        }
    });
    el.resolve.addEventListener("click", toggleResolved);
    el.back.addEventListener("click", closeThreadToList);
    el.tabInbox?.addEventListener("click", () => selectTab("inbox"));
    el.tabMine?.addEventListener("click", () => selectTab("mine"));
    el.filters?.addEventListener("click", event => {
        const button = event.target.closest("[data-filter]");
        if (!button) return;
        filter = button.dataset.filter;
        renderInbox();
    });

    /* ----- tabs / open / close ----- */
    function selectTab(name) {
        tab = name === "mine" ? "mine" : "inbox";
        el.tabInbox?.classList.toggle("active", tab === "inbox");
        el.tabInbox?.setAttribute("aria-selected", String(tab === "inbox"));
        el.tabMine?.classList.toggle("active", tab === "mine");
        el.tabMine?.setAttribute("aria-selected", String(tab === "mine"));
        el.inbox.hidden = tab !== "inbox";
        el.layout.classList.toggle("has-inbox", tab === "inbox");
        stopThread();
        if (tab === "inbox") {
            startInbox();
            renderInbox();
            showThreadPane(false);
            el.layout.dataset.view = "list";
        } else {
            openThread(ctx.uid);
        }
    }

    function open() {
        if (isOpen) return;
        ctx = getContext();
        if (!ctx?.uid) return;
        isOpen = true;
        onBadge(0);
        el.tabs.hidden = !ctx.isStaff;
        el.description.textContent = ctx.isStaff
            ? "Every member message lands in this inbox. Reply as yourself: members see your name and your role next to each answer."
            : "Stuck on something or found a bug? Message the support team. You can attach a screenshot, and you'll see exactly who answers.";
        if (ctx.isStaff) {
            selectTab("inbox"); // staff always land on the inbox
        } else {
            tab = "mine";
            el.inbox.hidden = true;
            el.layout.classList.remove("has-inbox");
            if (chatId !== ctx.uid) openThread(ctx.uid);
        }
    }

    function close() {
        if (!isOpen) return;
        isOpen = false;
        const unread = ctx?.isStaff && inboxLoaded ? countUnreadForStaff(inboxItems.filter(item => item.id !== ctx.uid)) : 0;
        stopAll();
        inboxLoaded = false;
        inboxItems = [];
        onBadge(unread);
    }

    /* One cheap lookup at sign-in (and after leaving the page) for the red badge in the menu. */
    async function refreshBadge() {
        const context = getContext();
        if (!context?.uid) { onBadge(0); return; }
        try {
            let count = 0;
            if (context.isStaff) {
                const unread = await getDocs(query(collection(db, "supportChats"), where("unreadForStaff", "==", true), limit(20)));
                count += unread.docs.filter(item => item.id !== context.uid).length;
            }
            const own = await getDoc(doc(db, "supportChats", context.uid));
            if (own.exists() && own.data().unreadForUser === true) count += 1;
            if (!isOpen) onBadge(count);
        } catch (error) {
            console.warn("Could not check support messages:", error);
        }
    }

    return { open, close, refreshBadge };
}

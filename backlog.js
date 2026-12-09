import {
    doc, getDoc, setDoc, updateDoc, deleteDoc, serverTimestamp
} from "https://www.gstatic.com/firebasejs/12.6.0/firebase-firestore.js";

export function initBacklog(auth, db) {
    let plan = null;
    let loadedUid = null;
    let saving = false;
    const $ = id => document.getElementById(id);
    const makeId = () => globalThis.crypto?.randomUUID?.() || ("b" + Date.now().toString(36) + Math.random().toString(36).slice(2, 9));

    function definitions(track, language) {
        const labels = language === "languages"
            ? { arabic:"Arabic", english:"English", geography:"Geography", history:"History", statistics:"Statistics", biology:"Biology", chemistry:"Chemistry", physics:"Physics", mathematics:"Mathematics" }
            : { arabic:"عربي", english:"إنجليزي", geography:"جغرافيا", history:"تاريخ", statistics:"إحصاء", biology:"أحياء", chemistry:"كيمياء", physics:"فيزياء", mathematics:"رياضيات" };
        const keys = track === "literary" ? ["arabic","english","geography","history","statistics"]
            : track === "science_biology" ? ["arabic","english","biology","chemistry","physics"]
            : ["arabic","english","mathematics","chemistry","physics"];
        return keys.map(key => ({ id:key, name:labels[key], required:true, lessons:[] }));
    }

    function extraOptions(language) {
        return language === "languages"
            ? [["german","German"],["french","French"],["italian","Italian"],["religion","Religion"],["national","National Education"]]
            : [["german","ألماني"],["french","فرنساوي"],["italian","إيطالي"],["religion","دين"],["national","تربية وطنية"]];
    }

    function status(message, error) {
        const el = $("backlogStatus");
        if (el) { el.textContent = message; el.classList.toggle("error", !!error); }
    }

    async function load() {
        const user = auth.currentUser;
        if (!user || !$("backlogSetup")) return;
        if (loadedUid === user.uid && plan) { render(); return; }
        $("backlogSetup").hidden = true;
        $("backlogDashboard").hidden = true;
        $("backlogSubjectsGrid").textContent = "بنحمّل المواد بتاعتك...";
        try {
            const snap = await getDoc(doc(db,"users",user.uid,"backlog","current"));
            if (auth.currentUser?.uid !== user.uid) return;
            loadedUid = user.uid;
            if (!snap.exists()) {
                plan = null;
                $("backlogSetup").hidden = false;
                $("backlogScienceFields").hidden = $("backlogTrackSelect").value !== "scientific";
                $("backlogSubjectsGrid").replaceChildren();
                return;
            }
            plan = snap.data();
            if (!Array.isArray(plan.subjects)) plan.subjects = [];
            render();
        } catch (error) {
            console.error("Could not load backlog:",error);
            $("backlogSubjectsGrid").textContent = "مش قادرين نحمّل المتراكم (" + (error.code || error.message) + ").";
            $("backlogDashboard").hidden = false;
        }
    }

    function render() {
        if (!plan) { $("backlogSetup").hidden = false; $("backlogDashboard").hidden = true; return; }
        $("backlogSetup").hidden = true;
        $("backlogDashboard").hidden = false;
        const all = plan.subjects.flatMap(subject => subject.lessons || []);
        const done = all.filter(lesson => lesson.done).length;
        const total = all.length;
        const percent = total ? Math.round(done / total * 100) : 0;
        $("backlogPercent").textContent = percent + "%";
        $("backlogProgressFill").style.width = percent + "%";
        $("backlogCompletedCount").textContent = done + " حصة خلصت";
        $("backlogRemainingCount").textContent = (total - done) + " حصة متبقية";
        $("backlogSubjectCount").textContent = plan.subjects.length + " مواد";

        const select = $("backlogExtraSubjectSelect");
        const oldValue = select.value;
        select.replaceChildren(new Option("اختار مادة جاهزة...",""));
        extraOptions(plan.language).forEach(item => select.add(new Option(item[1],item[0])));
        select.value = oldValue;

        const grid = $("backlogSubjectsGrid");
        grid.replaceChildren();
        if (!plan.subjects.length) { grid.textContent = "مفيش مواد لسه. أضف أول مادة من تحت."; return; }

        plan.subjects.forEach(subject => {
            const card = document.createElement("article"); card.className = "backlog-subject-card";
            const header = document.createElement("div"); header.className = "backlog-subject-header";
            const titleWrap = document.createElement("div");
            const title = document.createElement("h4"); title.textContent = subject.name;
            const kind = document.createElement("small"); kind.textContent = subject.required ? "مادة أساسية" : "مادة إضافية";
            titleWrap.append(title,kind); header.append(titleWrap);
            if (!subject.required) {
                const removeSubject = document.createElement("button");
                removeSubject.type = "button"; removeSubject.className = "backlog-remove-subject"; removeSubject.textContent = "حذف المادة";
                removeSubject.addEventListener("click",() => removeSubjectById(subject.id)); header.append(removeSubject);
            }
            const lessons = subject.lessons || [];
            const completed = lessons.filter(item => item.done).length;
            const meter = document.createElement("div"); meter.className = "backlog-subject-meter";
            const fill = document.createElement("span"); fill.style.width = (lessons.length ? Math.round(completed / lessons.length * 100) : 0) + "%"; meter.append(fill);
            const count = document.createElement("small"); count.className = "backlog-subject-count"; count.textContent = completed + " / " + lessons.length + " حصة";
            const form = document.createElement("form"); form.className = "backlog-add-lesson";
            const input = document.createElement("input"); input.type = "text"; input.maxLength = 90; input.placeholder = "اسم الحصة أو الدرس...";
            input.setAttribute("aria-label","إضافة حصة في " + subject.name);
            const add = document.createElement("button"); add.type = "submit"; add.textContent = "＋"; add.title = "إضافة حصة";
            form.append(input,add); form.addEventListener("submit",event => { event.preventDefault(); addLesson(subject.id,input.value); });
            const list = document.createElement("div"); list.className = "backlog-lesson-list";
            if (!lessons.length) {
                const empty = document.createElement("p"); empty.className = "backlog-empty-lessons"; empty.textContent = "لسه مفيش حصص متضافة للمادة دي."; list.append(empty);
            } else lessons.forEach(lesson => {
                const row = document.createElement("div"); row.className = "backlog-lesson-row" + (lesson.done ? " is-done" : "");
                const check = document.createElement("button"); check.type = "button"; check.className = "backlog-lesson-check"; check.textContent = lesson.done ? "✓" : "";
                check.setAttribute("aria-label",lesson.done ? "إلغاء علامة الإنجاز" : "تحديد الحصة كمكتملة");
                check.addEventListener("click",() => toggleLesson(subject.id,lesson.id));
                const text = document.createElement("span"); text.textContent = lesson.title;
                const remove = document.createElement("button"); remove.type = "button"; remove.className = "backlog-remove-lesson"; remove.textContent = "×"; remove.title = "حذف الحصة";
                remove.addEventListener("click",() => removeLesson(subject.id,lesson.id));
                row.append(check,text,remove); list.append(row);
            });
            card.append(header,meter,count,form,list); grid.append(card);
        });
    }

    async function save(message) {
        const user = auth.currentUser;
        if (!user || !plan || saving) return;
        saving = true;
        try {
            await updateDoc(doc(db,"users",user.uid,"backlog","current"),{subjects:plan.subjects,updatedAt:serverTimestamp()});
            status(message || "اتحفظت التغييرات."); render();
        } catch (error) {
            console.error("Could not save backlog:",error);
            status("محصلش حفظ للتعديل (" + (error.code || error.message) + ").",true);
        } finally { saving = false; }
    }

    async function addLesson(subjectId, rawTitle) {
        const title = String(rawTitle || "").trim();
        if (!title) return status("اكتب اسم الحصة الأول.",true);
        const subject = plan?.subjects.find(item => item.id === subjectId);
        if (!subject) return;
        subject.lessons ||= [];
        subject.lessons.push({id:makeId(),title,done:false,createdAt:Date.now()});
        await save("اتضافت الحصة للمتراكم.");
    }

    async function toggleLesson(subjectId, lessonId) {
        const subject = plan?.subjects.find(item => item.id === subjectId);
        const lesson = subject?.lessons?.find(item => item.id === lessonId);
        if (!lesson) return;
        lesson.done = !lesson.done;
        await save(lesson.done ? "عاش! اتحسبت الحصة كمكتملة." : "رجّعنا الحصة للمتراكم.");
    }

    async function removeLesson(subjectId, lessonId) {
        const subject = plan?.subjects.find(item => item.id === subjectId);
        if (!subject) return;
        subject.lessons = (subject.lessons || []).filter(item => item.id !== lessonId);
        await save("اتحذفت الحصة.");
    }

    async function removeSubjectById(subjectId) {
        const subject = plan?.subjects.find(item => item.id === subjectId);
        if (!subject || subject.required) return;
        if (!confirm('متأكد إنك عايز تحذف مادة "' + subject.name + '" وكل الحصص اللي جواها؟')) return;
        plan.subjects = plan.subjects.filter(item => item.id !== subjectId);
        await save("اتحذفت المادة الإضافية.");
    }

    async function createPlan() {
        const message = $("backlogSetupStatus");
        const choice = $("backlogTrackSelect").value;
        const track = choice === "literary" ? "literary" : $("backlogScienceSelect").value;
        const language = $("backlogLanguageSelect").value;
        if (!["literary","science_biology","science_math"].includes(track)) { message.textContent = "اختار الشعبة والتخصص بشكل صحيح."; return; }
        const user = auth.currentUser; if (!user) return;
        const subjects = definitions(track,language);
        message.textContent = "بنجهز المواد...";
        const button = $("backlogSaveSetupBtn"); button.disabled = true;
        try {
            const stamp = serverTimestamp();
            await setDoc(doc(db,"users",user.uid,"backlog","current"),{track,language,subjects,createdAt:stamp,updatedAt:stamp});
            plan = {track,language,subjects}; loadedUid = user.uid; render();
        } catch (error) {
            console.error("Could not create backlog plan:",error);
            message.textContent = "مش قادرين نحفظ الاختيارات (" + (error.code || error.message) + ").";
        } finally { button.disabled = false; }
    }

    async function addSubject() {
        if (!plan) return;
        const select = $("backlogExtraSubjectSelect");
        const custom = $("backlogCustomSubjectInput");
        const chosen = extraOptions(plan.language).find(item => item[0] === select.value);
        const name = custom.value.trim() || (chosen ? chosen[1] : "");
        if (!name) return status("اختار مادة أو اكتب اسمها.",true);
        if (plan.subjects.some(item => item.name.toLocaleLowerCase() === name.toLocaleLowerCase())) return status("المادة دي موجودة بالفعل.",true);
        plan.subjects.push({id:makeId(),name,required:false,lessons:[]});
        custom.value = ""; select.value = "";
        await save("اتضافت المادة الجديدة.");
    }

    $("backlogTrackSelect")?.addEventListener("change",event => { $("backlogScienceFields").hidden = event.target.value !== "scientific"; });
    $("backlogSaveSetupBtn")?.addEventListener("click",createPlan);
    $("backlogAddSubjectBtn")?.addEventListener("click",addSubject);
    $("backlogEditSetupBtn")?.addEventListener("click",async () => {
        if (!plan || !confirm("تغيير الشعبة أو نظام التعليم هيمسح المواد والحصص الحالية ويجهز مواد جديدة. متأكد؟")) return;
        try {
            await deleteDoc(doc(db,"users",auth.currentUser.uid,"backlog","current"));
            plan = null; loadedUid = null;
            $("backlogScienceFields").hidden = $("backlogTrackSelect").value !== "scientific";
            $("backlogSetup").hidden = false; $("backlogDashboard").hidden = true;
        } catch (error) { status("مش قادرين نرجع للإعدادات (" + (error.code || error.message) + ").",true); }
    });
    return { load };
}

// App shell for the circuit simulator: palette, toolbar, selection panel,
// projects, files, truth table, clock.
import { LIB, CATEGORIES, G, bounds } from "./components.js";
import { Simulator } from "./sim.js";
import { Editor } from "./editor.js";
import { EXAMPLES } from "./examples.js";
import { toast, openSheet, closeSheets, initShell, ask } from "./shell.js";
import { normalizeCircuit } from "./format.js";

// iOS Safari: stop the page itself from zooming on pinch; the canvas handles it
for (const ev of ["gesturestart", "gesturechange", "gestureend"]) {
  document.addEventListener(ev, (e) => e.preventDefault(), { passive: false });
}

const $ = (s) => document.querySelector(s);
const uid = () => Math.random().toString(36).slice(2, 9);
const STORE = "manara-lab-projects-v1";
const CURRENT = "manara-lab-current-v1";

// ---------- projects storage ----------
function loadAll() {
    let all;
    try { all = JSON.parse(localStorage.getItem(STORE)); } catch { all = null; }
    if (!all || typeof all !== "object" || Array.isArray(all)) return {};
    // drop damaged entries instead of failing on them later
    for (const [id, p] of Object.entries(all)) if (!p || typeof p !== "object" || !p.data || typeof p.data !== "object") delete all[id];
    return all;
}
let warnedFull = false;
function saveAll(all) {
    try {
        localStorage.setItem(STORE, JSON.stringify(all));
        return true;
    } catch {
        // storage full or blocked (private mode): keep working, tell the user once
        if (!warnedFull) { warnedFull = true; toast("تعذّر الحفظ على الجهاز (الذاكرة ممتلئة). احفظ عملك كملف من القائمة.", { timeout: 8000 }); }
        return false;
    }
}
function emptyCircuit() {
    return { version: 1, components: [], wires: [], clockHz: 1 };
}

// ---------- app ----------
const app = {
    projectId: null,
    projectName: "",
    circuit: emptyCircuit(),
    sim: null,
    undoStack: [],
    redoStack: [],
    running: true,
    clockTimer: null,

    snapshot() {
        this.undoStack.push(JSON.stringify(this.circuit));
        if (this.undoStack.length > 150) this.undoStack.shift();
        this.redoStack = [];
        updateUndoButtons();
    },
    changed({ structural = true, save = true } = {}) {
        if (structural) this.sim.rebuild();
        else this.sim.settle();
        editor.render();
        if (save) {
            // an action that changed nothing should not leave an empty undo step
            const top = this.undoStack[this.undoStack.length - 1];
            if (top !== undefined && top === JSON.stringify(this.circuit)) { this.undoStack.pop(); updateUndoButtons(); }
            scheduleSave();
        }
        updateEmptyHint();
        updateSelectionPanel();
        $("#osc-warning").hidden = !this.sim.oscillating;
    },
    addWire(a, b) {
        const exists = this.circuit.wires.some((w) => (w.a === a && w.b === b) || (w.a === b && w.b === a));
        if (exists) return;
        // keep outputs first for readability
        this.snapshot();
        this.circuit.wires.push({ id: uid(), a, b });
        this.changed();
        haptic();
    },
};

let saveTimer = null;
function scheduleSave() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, 400);
}
function saveNow() {
    const all = loadAll();
    // an empty, never-saved project is not worth a place in "my projects"
    if (!app.projectId && !app.circuit.components.length) return;
    if (!app.projectId) app.projectId = uid();
    all[app.projectId] = { name: app.projectName || "دائرة جديدة", updated: Date.now(), data: app.circuit };
    saveAll(all);
    try { localStorage.setItem(CURRENT, app.projectId); } catch {}
}

function setCircuit(circuit, { id = null, name = "دائرة جديدة", fit = true } = {}) {
    app.circuit = normalize(circuit);
    app.projectId = id;
    app.projectName = typeof name === "string" && name.trim() ? name.trim().slice(0, 80) : "دائرة جديدة";
    app.sim = new Simulator(app.circuit);
    app.undoStack = [];
    app.redoStack = [];
    updateUndoButtons();
    editor.selection = null;
    editor.render();
    if (fit) requestAnimationFrame(() => editor.fit());
    $("#project-name").textContent = app.projectName;
    $("#clock-hz").value = String(app.circuit.clockHz || 1);
    updateEmptyHint();
    updateSelectionPanel();
    restartClock();
}
function normalize(c) {
    return normalizeCircuit(c);
}

// ---------- editor ----------
const editor = new Editor($("#canvas"), app);
window.__lab = { app, editor };
app.sim = new Simulator(app.circuit);
editor.addEventListener("selection", updateSelectionPanel);

// ---------- palette ----------
function iconSvg(type) {
    const d = LIB[type];
    const c = { id: "icon", type, x: 0, y: 0, rot: 0, props: { ...d.props }, label: "" };
    const { w, h } = d.size(c);
    const pad = 4;
    return `<svg viewBox="${-pad} ${-pad} ${w * G + 2 * pad} ${h * G + 2 * pad}" class="icon-svg" aria-hidden="true">${d.draw(c, {}, {})}</svg>`;
}
function buildPalette() {
    const tabs = $("#palette-tabs");
    const items = $("#palette-items");
    tabs.innerHTML = CATEGORIES.map((cat, i) => `<button class="chip${i === 0 ? " active" : ""}" data-cat="${cat.id}">${cat.name}</button>`).join("");
    const show = (catId) => {
        const cat = CATEGORIES.find((c) => c.id === catId);
        items.innerHTML = cat.types
            .map((t) => `<button class="pal-item" data-type="${t}" title="${LIB[t].name}">${iconSvg(t)}<span>${LIB[t].name}</span></button>`)
            .join("");
        tabs.querySelectorAll(".chip").forEach((b) => b.classList.toggle("active", b.dataset.cat === catId));
    };
    tabs.addEventListener("click", (e) => {
        const b = e.target.closest(".chip");
        if (b) show(b.dataset.cat);
    });
    items.addEventListener("click", (e) => {
        const b = e.target.closest(".pal-item");
        if (b) addComponent(b.dataset.type);
    });
    show(CATEGORIES[0].id);
}

function nextLabel(kind) {
    const used = new Set(app.circuit.components.map((c) => c.label));
    if (kind === "input") {
        for (const ch of "ABCDEFGHIJKLMNOPQRSTUVW") if (!used.has(ch)) return ch;
    } else {
        for (let i = 0; i < 100; i++) if (!used.has("Y" + i)) return "Y" + i;
    }
    return "";
}

function addComponent(type) {
    const d = LIB[type];
    app.snapshot();
    const c = { id: uid(), type, x: 0, y: 0, rot: 0, props: { ...d.props }, label: d.autoLabel ? nextLabel(d.autoLabel) : "" };
    const { w, h } = d.size(c);
    const center = editor.centerGrid();
    c.x = center.x - Math.round(w / 2);
    c.y = center.y - Math.round(h / 2);
    // find a free spot near the centre (spiral outwards)
    const ox = c.x, oy = c.y;
    outer: for (let r = 0; r < 16; r++)
        for (let dx = -r; dx <= r; dx++)
            for (let dy = -r; dy <= r; dy++) {
                if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
                c.x = ox + dx * 4;
                c.y = oy + dy * 4;
                if (!overlaps(c)) break outer;
            }
    app.circuit.components.push(c);
    app.changed();
    editor.select({ kind: "comp", id: c.id });
    if (window.matchMedia("(max-width: 820px)").matches) $("#palette").classList.remove("open");
    haptic();
}
function overlaps(c) {
    const b = bounds(c);
    return app.circuit.components.some((o) => {
        if (o === c) return false;
        const ob = bounds(o);
        return b.x < ob.x + ob.w + 1 && ob.x < b.x + b.w + 1 && b.y < ob.y + ob.h + 1 && ob.y < b.y + b.h + 1;
    }) || editor.wireCrosses(b);
}

// ---------- selection panel ----------
function selected() {
    const s = editor.selection;
    if (!s) return null;
    if (s.kind === "comp") return { kind: "comp", obj: app.circuit.components.find((c) => c.id === s.id) };
    return { kind: "wire", obj: app.circuit.wires.find((w) => w.id === s.id) };
}
// the add button floats just above the selection panel on phones
new ResizeObserver(() => {
    const p = $("#sel-panel");
    document.documentElement.style.setProperty("--sel-h", (p.hidden ? 0 : p.offsetHeight) + "px");
}).observe($("#sel-panel"));
function updateSelectionPanel() {
    const panel = $("#sel-panel");
    const s = selected();
    if (!s || !s.obj) {
        panel.hidden = true;
        return;
    }
    panel.hidden = false;
    const props = $("#sel-props");
    const swap = $("#sel-swap");
    if (s.kind === "wire") {
        $("#sel-title").textContent = "سلك";
        $("#sel-rotate").hidden = true;
        $("#sel-dup").hidden = true;
        $("#sel-unwire").hidden = true;
        swap.hidden = true;
        swap.dataset.for = "";
        props.innerHTML = "";
        props.dataset.for = "";
        return;
    }
    const c = s.obj, d = LIB[c.type];
    $("#sel-title").textContent = d.name;
    $("#sel-unwire").hidden = !app.circuit.wires.some((w) => w.a.startsWith(c.id + ":") || w.b.startsWith(c.id + ":"));
    const group = SWAP_GROUPS.find((g) => g.includes(c.type));
    if (!group) { swap.hidden = true; swap.dataset.for = ""; }
    else if (swap.dataset.for !== c.id + c.type) {
        swap.hidden = false;
        swap.dataset.for = c.id + c.type;
        swap.innerHTML = `<span class="swap-label">تبديل إلى</span><div class="swap-list">` +
            group.filter((t) => t !== c.type).map((t) => `<button class="swap-chip" data-swap="${t}" title="${LIB[t].name}">${iconSvg(t)}<span>${shortName(t)}</span></button>`).join("") +
            `</div>`;
    }
    $("#sel-rotate").hidden = d.category === "other";
    $("#sel-dup").hidden = false;
    let html = "";
    if (c.type !== "TEXT") {
        html += `<label class="field"><span>الاسم</span><input type="text" maxlength="12" data-label value="${escapeAttr(c.label || "")}" placeholder="بدون"></label>`;
    }
    for (const spec of d.propSpec || []) {
        if (spec.type === "text") {
            html += `<label class="field wide"><span>${spec.label}</span><input type="text" data-prop="${spec.key}" value="${escapeAttr(c.props[spec.key] || "")}"></label>`;
        } else {
            html += `<label class="field"><span>${spec.label}</span><select data-prop="${spec.key}">${spec.options
                .map((o) => `<option value="${o}"${String(c.props[spec.key]) === String(o) ? " selected" : ""}>${spec.names ? spec.names[o] : o}</option>`)
                .join("")}</select></label>`;
        }
    }
    if (props.dataset.for !== c.id || props.dataset.type !== c.type || !props.contains(document.activeElement)) {
        props.innerHTML = html;
        props.dataset.for = c.id;
        props.dataset.type = c.type;
    }
}
const isTextField = (el) => el.dataset.label !== undefined || (el.dataset.prop && el.tagName === "INPUT");
// typing changes the part live, so the undo step is taken when the field gets focus
$("#sel-props").addEventListener("focusin", (e) => {
    if (isTextField(e.target)) app.snapshot();
});
$("#sel-props").addEventListener("focusout", (e) => {
    if (!isTextField(e.target)) return;
    const top = app.undoStack[app.undoStack.length - 1];
    if (top === JSON.stringify(app.circuit)) { app.undoStack.pop(); updateUndoButtons(); }
    scheduleSave();
});
$("#sel-props").addEventListener("change", (e) => {
    const s = selected();
    if (!s || s.kind !== "comp") return;
    const c = s.obj;
    const el = e.target;
    if (!isTextField(el)) app.snapshot();
    if (el.dataset.label !== undefined) c.label = el.value.trim();
    if (el.dataset.prop) {
        const spec = (LIB[c.type].propSpec || []).find((p) => p.key === el.dataset.prop);
        c.props[el.dataset.prop] = spec && spec.type === "text" ? el.value : isNaN(+el.value) ? el.value : +el.value;
        // a part whose pins changed may leave dangling wires
        const pinIds = new Set(LIB[c.type].pins(c).map((p) => c.id + ":" + p.id));
        app.circuit.wires = app.circuit.wires.filter((w) => (!w.a.startsWith(c.id + ":") || pinIds.has(w.a)) && (!w.b.startsWith(c.id + ":") || pinIds.has(w.b)));
    }
    $("#sel-props").dataset.for = "";
    app.changed();
});
$("#sel-props").addEventListener("input", (e) => {
    if (isTextField(e.target)) {
        const s = selected();
        if (!s || s.kind !== "comp") return;
        if (e.target.dataset.label !== undefined) s.obj.label = e.target.value.slice(0, 24);
        else s.obj.props[e.target.dataset.prop] = e.target.value.slice(0, 200);
        app.changed({ structural: true, save: false });
    }
});

// parts that can stand in for each other in place
const SWAP_GROUPS = [
    ["AND", "OR", "NAND", "NOR", "XOR", "XNOR", "NOT", "BUF"],
    ["SWITCH", "BUTTON", "CLOCK", "CONST"],
    ["LED", "HEX", "SEG7"],
    ["MUX", "DEMUX", "DECODER"],
    ["HALFADD", "FULLADD"],
    ["DFF", "TFF", "JKFF", "SRFF"],
];
const SHORT = { SWITCH: "مفتاح", BUTTON: "زر", CLOCK: "ساعة", CONST: "ثابت", LED: "مصباح", HEX: "سداسية", SEG7: "7 مقاطع", MUX: "MUX", DEMUX: "DEMUX", DECODER: "مفكك", HALFADD: "نصف جامع", FULLADD: "جامع كامل", DFF: "D", TFF: "T", JKFF: "JK", SRFF: "SR" };
const shortName = (t) => SHORT[t] || t;

// replace a part with another type in the same place, keeping its id (so
// wires on pins the new part also has stay connected), label and rotation
function swapPart(c, type) {
    const d = LIB[type];
    if (!d || c.type === type) return;
    app.snapshot();
    const props = { ...d.props };
    for (const spec of d.propSpec || []) {
        const old = c.props[spec.key];
        if (old !== undefined && (!spec.options || spec.options.map(String).includes(String(old)))) props[spec.key] = old;
    }
    c.type = type;
    c.props = props;
    const pinIds = new Set(d.pins(c).map((p) => c.id + ":" + p.id));
    const before = app.circuit.wires.length;
    app.circuit.wires = app.circuit.wires.filter((w) => (!w.a.startsWith(c.id + ":") || pinIds.has(w.a)) && (!w.b.startsWith(c.id + ":") || pinIds.has(w.b)));
    app.changed();
    const lost = before - app.circuit.wires.length;
    if (lost) toast(`انفصل ${lost === 1 ? "سلك واحد" : lost + " أسلاك"}، لأن ${d.name} ما بيها مكان له`);
}
$("#sel-swap").addEventListener("click", (e) => {
    const b = e.target.closest("[data-swap]");
    const s = selected();
    if (b && s && s.kind === "comp") swapPart(s.obj, b.dataset.swap);
});
$("#sel-unwire").onclick = () => {
    const s = selected();
    if (!s || s.kind !== "comp") return;
    app.snapshot();
    const id = s.obj.id + ":";
    app.circuit.wires = app.circuit.wires.filter((w) => !w.a.startsWith(id) && !w.b.startsWith(id));
    app.changed();
};

function deleteSelection() {
    const s = selected();
    if (!s || !s.obj) return;
    app.snapshot();
    if (s.kind === "wire") app.circuit.wires = app.circuit.wires.filter((w) => w !== s.obj);
    else {
        app.circuit.components = app.circuit.components.filter((c) => c !== s.obj);
        app.circuit.wires = app.circuit.wires.filter((w) => !w.a.startsWith(s.obj.id + ":") && !w.b.startsWith(s.obj.id + ":"));
    }
    editor.selection = null;
    app.changed();
    haptic();
}
function rotateSelection() {
    const s = selected();
    if (!s || s.kind !== "comp") return;
    app.snapshot();
    s.obj.rot = ((s.obj.rot || 0) + 90) % 360;
    app.changed();
}
function duplicateSelection() {
    const s = selected();
    if (!s || s.kind !== "comp") return;
    app.snapshot();
    const c = JSON.parse(JSON.stringify(s.obj));
    c.id = uid();
    c.x += 2;
    c.y += 2;
    if (LIB[c.type].autoLabel) c.label = nextLabel(LIB[c.type].autoLabel);
    while (overlaps(c)) c.y += 2;
    app.circuit.components.push(c);
    app.changed();
    editor.select({ kind: "comp", id: c.id });
}
$("#sel-delete").onclick = deleteSelection;
$("#sel-rotate").onclick = rotateSelection;
$("#sel-dup").onclick = duplicateSelection;
$("#sel-close").onclick = () => editor.select(null);

// ---------- undo / redo ----------
function updateUndoButtons() {
    $("#btn-undo").disabled = !app.undoStack.length;
    $("#btn-redo").disabled = !app.redoStack.length;
}
function undo() {
    const cur = JSON.stringify(app.circuit);
    while (app.undoStack.length && app.undoStack[app.undoStack.length - 1] === cur) app.undoStack.pop();
    if (!app.undoStack.length) return updateUndoButtons();
    app.redoStack.push(JSON.stringify(app.circuit));
    restore(app.undoStack.pop());
}
function redo() {
    const cur = JSON.stringify(app.circuit);
    while (app.redoStack.length && app.redoStack[app.redoStack.length - 1] === cur) app.redoStack.pop();
    if (!app.redoStack.length) return updateUndoButtons();
    app.undoStack.push(JSON.stringify(app.circuit));
    restore(app.redoStack.pop());
}
function restore(json) {
    app.circuit = JSON.parse(json);
    // same simulator: flip-flops and gate latches keep what they remember
    app.sim.circuit = app.circuit;
    app.sim.rebuild();
    // the clock speed is part of the snapshot: keep the selector and timer in step
    $("#clock-hz").value = String(app.circuit.clockHz || 1);
    restartClock();
    if (editor.selection) {
        const s = editor.selection;
        const exists = s.kind === "comp" ? app.circuit.components.some((c) => c.id === s.id) : app.circuit.wires.some((w) => w.id === s.id);
        if (!exists) editor.selection = null;
    }
    updateUndoButtons();
    app.changed({ structural: false });
}
$("#btn-undo").onclick = undo;
$("#btn-redo").onclick = redo;

// ---------- clock ----------
function restartClock() {
    clearInterval(app.clockTimer);
    const hz = +app.circuit.clockHz || 1;
    $("#btn-play").classList.toggle("on", app.running);
    $("#btn-play").setAttribute("aria-pressed", String(app.running));
    $("#btn-play").title = app.running ? "إيقاف الساعة" : "تشغيل الساعة";
    $("#play-icon").hidden = app.running;
    $("#pause-icon").hidden = !app.running;
    if (!app.running) return;
    app.clockTimer = setInterval(() => {
        if (app.sim.tickClocks()) editor.render();
    }, 500 / hz);
}
$("#btn-play").onclick = () => { app.running = !app.running; restartClock(); };
$("#btn-step").onclick = () => {
    app.running = false;
    restartClock();
    app.sim.tickClocks();
    editor.render();
};
$("#clock-hz").onchange = (e) => {
    app.circuit.clockHz = +e.target.value;
    scheduleSave();
    restartClock();
};
$("#btn-reset").onclick = () => {
    app.sim.resetState();
    editor.render();
    toast("تمت إعادة ضبط الذاكرة والساعة");
};

// ---------- zoom buttons ----------
$("#zoom-in").onclick = () => editor.zoomBy(1.25);
$("#zoom-out").onclick = () => editor.zoomBy(0.8);
$("#zoom-fit").onclick = () => editor.fit();

// ---------- palette toggle (phones) ----------
$("#btn-add").onclick = () => { editor.select(null); $("#palette").classList.toggle("open"); };

// ---------- truth table ----------
$("#btn-truth").onclick = () => {
    const t = app.sim.truthTable(8);
    const box = $("#truth-body");
    if (t.error === "noio") {
        box.innerHTML = `<p>أضف <b>مفتاحاً</b> واحداً على الأقل كمدخل، و<b>مصباحاً</b> كمخرج، ثم صِلهما بالدائرة.</p>`;
    } else if (t.error === "toomany") {
        box.innerHTML = `<p>عدد المداخل كبير (${t.inputs.length}). جدول الحقيقة يدعم حتى 8 مداخل.</p>`;
    } else {
        const name = (c, i, p) => escapeHtml(c.label || p + i);
        t.inNames = uniqueNames(t.inputs, "In");
        t.outNames = uniqueNames(t.outputs, "Out");
        const head = `<tr>${t.inNames.map((n) => `<th class="in">${escapeHtml(n)}</th>`).join("")}<th class="gap"></th>${t.outNames.map((n) => `<th class="out">${escapeHtml(n)}</th>`).join("")}</tr>`;
        const body = t.rows
            .map((r) => `<tr>${r.ins.map((v) => `<td>${v}</td>`).join("")}<td class="gap"></td>${r.outs.map((v) => `<td class="${v === 1 ? "one" : v === 0 ? "zero" : "unk"}">${v}</td>`).join("")}</tr>`)
            .join("");
        box.innerHTML =
            (t.sequential ? `<p class="muted">الدائرة فيها ذاكرة (قلّابات أو تغذية راجعة)، لذا يعتمد الناتج على الحالة السابقة، ولا تُكتب لها معادلة.</p>` : "") +
            (t.rows.some((r) => r.osc) ? `<p class="muted">تنبيه: الدائرة تتذبذب في بعض الحالات، لذا لا يمكن الاعتماد على هذه القيم.</p>` : "") +
            `<div class="table-wrap"><table class="truth">${head}${body}</table></div>` +
            exprBlock(t);
    }
    openSheet("truth-sheet");
};
// column names: the part's name, made unique so an equation never mixes two parts
function uniqueNames(parts, prefix) {
    const count = {};
    parts.forEach((c) => (count[c.label] = (count[c.label] || 0) + 1));
    const names = parts.map((c) => (c.label && count[c.label] === 1 ? c.label : null));
    const taken = new Set(names.filter(Boolean));
    parts.forEach((c, i) => {
        if (names[i]) return;
        const base = c.label || prefix;
        let k = i + 1;
        while (taken.has(base + k)) k++;
        names[i] = base + k;
        taken.add(names[i]);
    });
    return names;
}
function exprBlock(t) {
    // canonical sum of products for each output (only when fully defined)
    // no equation for memory circuits or oscillating ones: it would be misleading
    if (t.sequential || t.rows.some((r) => r.osc)) return "";
    const names = t.inNames;
    const lines = t.outputs.map((o, j) => {
        const rows = t.rows.filter((r) => r.outs[j] === 1);
        if (t.rows.some((r) => r.outs[j] !== 0 && r.outs[j] !== 1)) return null;
        let expr;
        if (!rows.length) expr = "0";
        else if (rows.length === t.rows.length) expr = "1";
        else {
            expr = simplify(rows.map((r) => r.ins), names);
            if (!simplify.exact) expr += ` <small class="muted">(صحيحة، وقد توجد صيغة أقصر)</small>`;
        }
        return `<div class="expr"><b dir="ltr">${escapeHtml(t.outNames[j])} = ${expr}</b></div>`;
    });
    const ok = lines.filter(Boolean);
    return ok.length ? `<h3>المعادلة المنطقية</h3>${ok.join("")}` : "";
}
// Quine–McCluskey (small inputs) -> minimal-ish sum of products
function simplify(minterms, names) {
    const n = names.length;
    let terms = minterms.map((bits) => bits.join(""));
    const primes = new Set();
    while (terms.length) {
        const next = new Set();
        const used = new Set();
        for (let i = 0; i < terms.length; i++)
            for (let j = i + 1; j < terms.length; j++) {
                const a = terms[i], b = terms[j];
                let diff = -1, count = 0;
                for (let k = 0; k < n; k++) if (a[k] !== b[k]) { count++; diff = k; }
                if (count === 1) {
                    next.add(a.slice(0, diff) + "-" + a.slice(diff + 1));
                    used.add(a); used.add(b);
                }
            }
        terms.forEach((t) => !used.has(t) && primes.add(t));
        terms = [...next];
    }
    // exact cover: fewest terms, then fewest literals (branch and bound)
    const covers = (p, m) => [...p].every((ch, k) => ch === "-" || ch === m[k]);
    const lits = (p) => [...p].filter((ch) => ch !== "-").length;
    const plist = [...primes];
    const all = minterms.map((b) => b.join(""));
    const costOf = (ps) => [ps.length, ps.reduce((a, p) => a + lits(p), 0)];
    const better = (a, b) => a[0] < b[0] || (a[0] === b[0] && a[1] < b[1]);
    // start from a greedy answer, then search for a smaller one within a budget
    let best = [], left0 = all.slice();
    while (left0.length) {
        const p = plist.reduce((x, y) => {
            const cx = left0.filter((m) => covers(x, m)).length, cy = left0.filter((m) => covers(y, m)).length;
            return cy > cx || (cy === cx && lits(y) < lits(x)) ? y : x;
        });
        best.push(p);
        left0 = left0.filter((m) => !covers(p, m));
    }
    let bestCost = costOf(best);
    const deadline = Date.now() + 250; // keep the page responsive
    simplify.exact = true;
    (function search(left, picked, cost) {
        if (!simplify.exact || Date.now() > deadline) { simplify.exact = false; return; }
        if (!left.length) { if (better(cost, bestCost)) { best = picked.slice(); bestCost = cost; } return; }
        if (cost[0] + 1 > bestCost[0]) return; // needs at least one more term
        // branch on the minterm with the fewest primes covering it
        let cands = null;
        for (const x of left) {
            const c = plist.filter((p) => covers(p, x));
            if (!cands || c.length < cands.length) cands = c;
        }
        cands.sort((a, b) => lits(a) - lits(b));
        for (const p of cands) {
            picked.push(p);
            search(left.filter((x) => !covers(p, x)), picked, [cost[0] + 1, cost[1] + lits(p)]);
            picked.pop();
        }
    })(all, [], [0, 0]);
    const chosen = best;
    return chosen
        .map((p) => [...p].map((ch, k) => (ch === "-" ? "" : ch === "1" ? escapeHtml(names[k]) : escapeHtml(names[k]) + "'")).filter(Boolean).join("·") || "1")
        .join(" + ");
}

// ---------- menu actions ----------
$("#btn-menu").onclick = () => openSheet("menu-sheet");
$("#project-name").onclick = () => showProjects();

document.addEventListener("click", (e) => {
    const a = e.target.closest("[data-action]");
    if (!a) return;
    const act = a.dataset.action;
    closeSheets();
    if (act === "new") newProject();
    if (act === "projects") showProjects();
    if (act === "rename") renameProject();
    if (act === "export") exportFile();
    if (act === "import") $("#file-input").click();
    if (act === "examples") openSheet("examples-sheet");
    if (act === "about") openSheet("about-sheet");
    if (act === "help") openSheet("help-sheet");
    if (act === "clear") clearCircuit();
});

function newProject() {
    saveNow();
    setCircuit(emptyCircuit(), { name: "دائرة جديدة" });
    toast("مشروع جديد");
}
async function renameProject() {
    const n = await ask({ title: "اسم المشروع", input: app.projectName });
    if (n && n.trim()) {
        app.projectName = n.trim();
        $("#project-name").textContent = app.projectName;
        saveNow();
    }
}
function clearCircuit() {
    if (!app.circuit.components.length) return;
    app.snapshot();
    app.circuit.components = [];
    app.circuit.wires = [];
    editor.selection = null;
    app.changed();
    toast("تم مسح اللوحة", { action: "تراجع", onAction: undo });
}
function showProjects() {
    saveNow();
    const all = loadAll();
    const list = Object.entries(all).sort((a, b) => b[1].updated - a[1].updated);
    $("#projects-list").innerHTML = list.length
        ? list
              .map(
                  ([id, p]) => `<div class="proj${id === app.projectId ? " current" : ""}">
            <button class="proj-open" data-open-project="${escapeAttr(id)}"><b>${escapeHtml(p.name || "دائرة")}</b><small>${new Date(+p.updated || 0).toLocaleString("ar-IQ")} · ${Array.isArray(p.data.components) ? p.data.components.length : 0} قطعة</small></button>
            <button class="icon-btn danger" data-del-project="${escapeAttr(id)}" aria-label="حذف"><svg class="ic" aria-hidden="true"><use href="#i-trash"/></svg></button></div>`,
              )
              .join("")
        : `<p class="muted">لا توجد مشاريع محفوظة بعد.</p>`;
    openSheet("projects-sheet");
}
$("#projects-list").addEventListener("click", async (e) => {
    const o = e.target.closest("[data-open-project]");
    const d = e.target.closest("[data-del-project]");
    const all = loadAll();
    if (o) {
        const p = all[o.dataset.openProject];
        if (p) setCircuit(p.data, { id: o.dataset.openProject, name: p.name });
        closeSheets();
    }
    if (d) {
        const id = d.dataset.delProject;
        const ok = await ask({ title: "حذف المشروع", text: `هل تريد حذف "${all[id] && all[id].name}"؟ لا يمكن التراجع عن الحذف.`, ok: "حذف", danger: true });
        if (!ok) { showProjects(); return; }
        delete all[id];
        saveAll(all);
        if (id === app.projectId) {
            // open the most recent remaining project, or a fresh empty one
            const next = Object.entries(all).sort((a, b) => (b[1].updated || 0) - (a[1].updated || 0))[0];
            if (next) setCircuit(next[1].data, { id: next[0], name: next[1].name });
            else { app.projectId = null; setCircuit(emptyCircuit(), { name: "دائرة جديدة" }); }
        }
        showProjects();
    }
});

function exportFile() {
    saveNow();
    const data = JSON.stringify({ app: "manara-logic-lab", name: app.projectName, ...app.circuit }, null, 1);
    const blob = new Blob([data], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    // ASCII file name: some browsers drop non-Latin names and save a file
    // called "download" with no extension. The project name is kept inside the file.
    const d = new Date(), z = (n) => String(n).padStart(2, "0");
    a.download = `manara-lab-${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}-${z(d.getHours())}${z(d.getMinutes())}.circuit.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
$("#file-input").onchange = async (e) => {
    const f = e.target.files[0];
    e.target.value = "";
    if (!f) return;
    try {
        const text = await f.text();
        const data = JSON.parse(text);
        if (!data || !Array.isArray(data.components)) throw new Error("bad");
        saveNow();
        const name = (typeof data.name === "string" && data.name.trim()) || f.name.replace(/\.circuit\.json$|\.json$/i, "");
        setCircuit(data, { name: name.slice(0, 80) });
        saveNow();
        toast("تم فتح الملف");
    } catch {
        toast("تعذّر فتح الملف. اختر ملفاً محفوظاً من هذا التطبيق (.json)");
    }
};

// ---------- examples ----------
$("#examples-list").innerHTML = EXAMPLES.map((ex, i) => `<button class="example" data-example="${i}"><span><b>${ex.name}</b><small>${ex.desc}</small></span></button>`).join("");
$("#examples-list").addEventListener("click", (e) => {
    const b = e.target.closest("[data-example]");
    if (!b) return;
    const ex = EXAMPLES[+b.dataset.example];
    saveNow();
    setCircuit(JSON.parse(JSON.stringify(ex.circuit)), { name: ex.name });
    closeSheets();
    toast("جرّب الضغط على المفاتيح لتغيير القيم");
});

// ---------- keyboard ----------
document.addEventListener("keydown", (e) => {
    if (e.target.closest("input, select, textarea")) return;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === "z") { e.preventDefault(); e.shiftKey ? redo() : undo(); }
    else if (mod && e.key.toLowerCase() === "y") { e.preventDefault(); redo(); }
    else if (mod && e.key.toLowerCase() === "d") { e.preventDefault(); duplicateSelection(); }
    else if (e.key === "Delete" || e.key === "Backspace") { deleteSelection(); }
    else if (e.key.toLowerCase() === "r" && !mod) { rotateSelection(); }
    else if (e.key === "Escape") { editor.select(null); }
});

// ---------- misc ----------
function updateEmptyHint() {
    $("#empty-hint").hidden = app.circuit.components.length > 0;
}
function haptic() {
    if (navigator.vibrate) try { navigator.vibrate(8); } catch {}
}
function escapeHtml(s) {
    return String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
}
const escapeAttr = escapeHtml;
window.addEventListener("pagehide", saveNow);
document.addEventListener("visibilitychange", () => document.visibilityState === "hidden" && saveNow());

// ---------- start ----------
initShell();
buildPalette();
(function start() {
    const all = loadAll();
    const cur = localStorage.getItem(CURRENT);
    if (cur && all[cur]) {
        setCircuit(all[cur].data, { id: cur, name: all[cur].name });
    } else {
        // first visit: open the half-adder example so there is something to try
        setCircuit(JSON.parse(JSON.stringify(EXAMPLES[0].circuit)), { name: EXAMPLES[0].name });
        setTimeout(() => openSheet("help-sheet"), 600);
    }
})();

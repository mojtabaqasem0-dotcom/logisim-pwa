// SVG canvas: drawing the circuit and handling touch / mouse interaction.
//
// One finger (or left mouse) on empty space pans the view; two fingers pinch-zoom
// and pan. Dragging a part moves it; dragging from a pin draws a wire to another
// pin. Tapping selects (and toggles switches); the wheel zooms on desktop.
import { G, LIB, worldPins, bounds, rotatePoint } from "./components.js";

const NS = "http://www.w3.org/2000/svg";
const valClass = (v) => (v === 1 ? "v1" : v === 0 ? "v0" : v === "E" ? "vE" : "vX");

export class Editor extends EventTarget {
    constructor(svg, app) {
        super();
        this.svg = svg;
        this.app = app; // { circuit, sim, commit(), changed() }
        this.view = { x: -40, y: -40, scale: 1.6 };
        this.selection = null; // {kind:'comp'|'wire', id}
        this.pointers = new Map();
        // extra fingers pressing input parts (buttons, switches) while another
        // finger is already down: each one works on its own, like a real panel
        this.presses = new Map();
        this.gesture = null;

        this.root = document.createElementNS(NS, "g");
        this.gridRect = document.createElementNS(NS, "rect");
        this.gridRect.setAttribute("fill", "url(#grid)");
        this.wiresG = document.createElementNS(NS, "g");
        this.compsG = document.createElementNS(NS, "g");
        this.overlayG = document.createElementNS(NS, "g");
        svg.innerHTML = `<defs><pattern id="grid" width="${G}" height="${G}" patternUnits="userSpaceOnUse"><circle cx="0" cy="0" r="0.9" class="grid-dot"/></pattern></defs>`;
        svg.append(this.gridRect, this.root);
        this.root.append(this.wiresG, this.compsG, this.overlayG);

        svg.addEventListener("pointerdown", (e) => this.onDown(e));
        svg.addEventListener("pointermove", (e) => this.onMove(e));
        svg.addEventListener("pointerup", (e) => this.onUp(e));
        svg.addEventListener("pointercancel", (e) => this.onUp(e, true));
        svg.addEventListener("wheel", (e) => this.onWheel(e), { passive: false });
        svg.addEventListener("contextmenu", (e) => e.preventDefault());
        new ResizeObserver(() => this.applyView()).observe(svg);
        this.applyView();
    }

    get circuit() { return this.app.circuit; }
    get sim() { return this.app.sim; }
    isTouch(e) { return e.pointerType === "touch" || e.pointerType === "pen"; }

    // ---------- view ----------
    applyView() {
        const { x, y, scale } = this.view;
        this.root.setAttribute("transform", `translate(${-x * scale} ${-y * scale}) scale(${scale})`);
        const r = this.svg.getBoundingClientRect();
        // grid covers the visible area
        this.gridRect.setAttribute("x", 0);
        this.gridRect.setAttribute("y", 0);
        this.gridRect.setAttribute("width", r.width);
        this.gridRect.setAttribute("height", r.height);
        const pat = this.svg.querySelector("#grid");
        pat.setAttribute("width", G * scale);
        pat.setAttribute("height", G * scale);
        pat.setAttribute("x", (-x * scale) % (G * scale));
        pat.setAttribute("y", (-y * scale) % (G * scale));
        pat.firstChild.setAttribute("r", Math.max(0.6, Math.min(1.4, scale * 0.7)));
    }
    toWorld(clientX, clientY) {
        const r = this.svg.getBoundingClientRect();
        return { x: (clientX - r.left) / this.view.scale + this.view.x, y: (clientY - r.top) / this.view.scale + this.view.y };
    }
    zoomAt(clientX, clientY, factor) {
        const before = this.toWorld(clientX, clientY);
        this.view.scale = Math.min(5, Math.max(0.3, this.view.scale * factor));
        const r = this.svg.getBoundingClientRect();
        this.view.x = before.x - (clientX - r.left) / this.view.scale;
        this.view.y = before.y - (clientY - r.top) / this.view.scale;
        this.applyView();
    }
    zoomBy(factor) {
        const r = this.svg.getBoundingClientRect();
        this.zoomAt(r.left + r.width / 2, r.top + r.height / 2, factor);
    }
    fit() {
        const comps = this.circuit.components;
        const r = this.svg.getBoundingClientRect();
        if (!comps.length) {
            this.view = { x: -r.width / 2 / 1.6, y: -r.height / 2 / 1.6, scale: 1.6 };
            return this.applyView();
        }
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        for (const c of comps) {
            const b = bounds(c);
            x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y);
            x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h);
        }
        const pad = 4;
        const wW = (x1 - x0 + 2 * pad) * G, wH = (y1 - y0 + 2 * pad) * G;
        const scale = Math.min(3, Math.max(0.3, Math.min(r.width / wW, r.height / wH)));
        this.view.scale = scale;
        this.view.x = (x0 - pad) * G - (r.width / scale - wW) / 2;
        this.view.y = (y0 - pad) * G - (r.height / scale - wH) / 2;
        this.applyView();
    }
    // a free spot near the centre of the view for a new part
    centerGrid() {
        const r = this.svg.getBoundingClientRect();
        const p = this.toWorld(r.left + r.width / 2, r.top + r.height / 2);
        return { x: Math.round(p.x / G), y: Math.round(p.y / G) };
    }

    // ---------- rendering ----------
    render() {
        const sim = this.sim;
        // wires
        let ws = "";
        const pinPos = new Map();
        for (const c of this.circuit.components) {
            if (!LIB[c.type]) continue;
            for (const p of sim.pinsOf.get(c.id) || []) pinPos.set(c.id + ":" + p.id, p);
        }
        for (const w of this.circuit.wires) {
            const a = pinPos.get(w.a), b = pinPos.get(w.b);
            if (!a || !b) continue;
            const v = sim.valueAtPin(w.a);
            const sel = this.selection && this.selection.kind === "wire" && this.selection.id === w.id;
            const d = wirePath(a, b);
            ws += `<path d="${d}" class="wire-hit" data-wire="${w.id}"/>`;
            ws += `<path d="${d}" class="wire ${valClass(v)}${sel ? " selected" : ""}" data-wire="${w.id}"/>`;
        }
        this.wiresG.innerHTML = ws;
        this.pinPos = pinPos;

        // components
        let cs = "";
        for (const c of this.circuit.components) {
            const d = LIB[c.type];
            if (!d) continue;
            const { w, h } = d.size(c);
            const inp = sim.inputsOf(c);
            const st = sim.state.get(c.id);
            const sel = this.selection && this.selection.kind === "comp" && this.selection.id === c.id;
            const rot = c.rot || 0;
            const tr = `translate(${c.x * G} ${c.y * G}) rotate(${rot} ${(w * G) / 2} ${(h * G) / 2})`;
            let body = d.draw(c, st, inp);
            // keep writing on parts upright when the part is turned
            if (rot) body = body.replace(/<text x="([-\d.]+)" y="([-\d.]+)"/g, (m, x, y) => `<text transform="rotate(${-rot} ${x} ${y})" x="${x}" y="${y}"`);
            // colour lead lines by value
            const pins = sim.pinsOf.get(c.id) || [];
            body = body.replace(/class="lead" data-pin="([^"]+)"/g, (m, pid) => `class="lead ${valClass(sim.valueAtPin(c.id + ":" + pid))}"`);
            cs += `<g class="part${sel ? " selected" : ""}" data-comp="${c.id}" transform="${tr}">`;
            cs += `<rect class="hit" x="-4" y="-4" width="${w * G + 8}" height="${h * G + 8}" rx="6"/>`;
            if (sel) cs += `<rect class="sel-box" x="-5" y="-5" width="${w * G + 10}" height="${h * G + 10}" rx="7"/>`;
            cs += body + `</g>`;
            // pins (unrotated, world coordinates) and label
            for (const p of pins) {
                const v = sim.valueAtPin(c.id + ":" + p.id);
                cs += `<circle class="pin ${p.dir} ${valClass(v)}" cx="${p.wx * G}" cy="${p.wy * G}" r="3"/>`;
            }
            cs += this.pinLabels(c, d, pins);
            if (c.label) {
                const b = bounds(c);
                cs += `<text class="part-label" x="${(b.x + b.w / 2) * G}" y="${b.y * G - 8}" text-anchor="middle">${escapeHtml(c.label)}</text>`;
            }
        }
        this.compsG.innerHTML = cs;
    }

    // ---------- hit testing ----------
    pinAt(clientX, clientY, touch) {
        const p = this.toWorld(clientX, clientY);
        const radius = (touch ? 22 : 10) / this.view.scale; // screen px -> world
        let best = null, bestD = Infinity;
        for (const c of this.circuit.components) {
            for (const pin of this.sim.pinsOf.get(c.id) || []) {
                const d = Math.hypot(pin.wx * G - p.x, pin.wy * G - p.y);
                if (d < radius && d < bestD) { best = { comp: c, pin, key: c.id + ":" + pin.id }; bestD = d; }
            }
        }
        return best;
    }
    // nearest wire to a screen point, measured along its drawn segments
    wireAt(clientX, clientY, touch) {
        const p = this.toWorld(clientX, clientY);
        const radius = (touch ? 14 : 6) / this.view.scale;
        let best = null;
        for (const w of this.circuit.wires) {
            const a = this.pinPos && this.pinPos.get(w.a), b = this.pinPos && this.pinPos.get(w.b);
            if (!a || !b) continue;
            for (const [x1, y1, x2, y2] of wireSegments(a, b)) {
                const d = segDist(p.x, p.y, x1, y1, x2, y2);
                if (d < radius && (!best || d < best.d)) best = { id: w.id, d };
            }
        }
        return best;
    }
    // does any wire pass through this grid rectangle (with a margin)?
    wireCrosses(b, m = 1) {
        const x0 = (b.x - m) * G, y0 = (b.y - m) * G, x1 = (b.x + b.w + m) * G, y1 = (b.y + b.h + m) * G;
        for (const w of this.circuit.wires) {
            const a = this.pinPos && this.pinPos.get(w.a), c = this.pinPos && this.pinPos.get(w.b);
            if (!a || !c) continue;
            for (const [ax, ay, bx, by] of wireSegments(a, c)) {
                if (Math.max(ax, bx) >= x0 && Math.min(ax, bx) <= x1 && Math.max(ay, by) >= y0 && Math.min(ay, by) <= y1) return true;
            }
        }
        return false;
    }
    targetOf(e) {
        const t = e.target;
        const part = t.closest && t.closest("[data-comp]");
        if (part) return { kind: "comp", id: part.dataset.comp };
        const wire = t.closest && t.closest("[data-wire]");
        if (wire) return { kind: "wire", id: wire.dataset.wire };
        return null;
    }

    // pin names (A, B, Cin, a..g ...) drawn upright whatever the rotation,
    // just inside the body next to their pin, with a halo so they stay readable
    pinLabels(c, d, pins) {
        const b = bounds(c);
        let s = "";
        for (const p of pins) {
            if (!p.label) continue;
            let x = p.wx * G, y = p.wy * G, anchor = "middle";
            if (p.wx === b.x) { x += G + 4; anchor = "start"; }
            else if (p.wx === b.x + b.w) { x -= G + 4; anchor = "end"; }
            else if (p.wy === b.y) y += G + 7;
            else y -= G + 7;
            s += `<text class="pin-lbl${d.dark ? " dark" : ""}${p.label.length > 2 ? " long" : ""}" x="${x}" y="${y}" text-anchor="${anchor}">${escapeHtml(p.label)}</text>`;
        }
        return s;
    }

    // ---------- pointer handling ----------
    onDown(e) {
        this.svg.setPointerCapture(e.pointerId);
        if (this.pointers.size > 0 && this.isTouch(e) && this.extraPress(e)) return;
        this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

        if (this.pointers.size === 2) {
            // switch whatever was going on to a pinch
            this.cancelGesture();
            const [a, b] = [...this.pointers.values()];
            this.gesture = { type: "pinch", dist: Math.hypot(a.x - b.x, a.y - b.y), mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
            return;
        }
        if (this.pointers.size > 2) return;
        if (e.button === 2 || e.button === 1) {
            this.gesture = { type: "pan", last: { x: e.clientX, y: e.clientY }, moved: true };
            return;
        }

        const touch = this.isTouch(e);
        const start = { x: e.clientX, y: e.clientY };
        let pin = this.pinAt(e.clientX, e.clientY, touch);
        let tgt = this.targetOf(e);
        // a wire under the finger wins over the part body around it, and over
        // a pin unless the finger is clearly closer to the pin itself
        const wire = this.wireAt(e.clientX, e.clientY, touch);
        if (wire) {
            const pinD = pin ? Math.hypot(pin.pin.wx * G - this.toWorld(e.clientX, e.clientY).x, pin.pin.wy * G - this.toWorld(e.clientX, e.clientY).y) : Infinity;
            if (wire.d + (touch ? 8 : 3) / this.view.scale < pinD) {
                pin = null;
                tgt = { kind: "wire", id: wire.id };
            }
        }

        // a pin wins over the body under it, except for tapping input parts
        if (pin && !(tgt && tgt.kind === "comp" && tgt.id === pin.comp.id && LIB[pin.comp.type].pins(pin.comp).length === 1 && !this.nearPin(pin, e, touch, 0.5))) {
            this.gesture = { type: "wire", from: pin, start, moved: false };
            return;
        }
        if (tgt && tgt.kind === "comp") {
            const c = this.circuit.components.find((x) => x.id === tgt.id);
            const d = LIB[c.type];
            if (d.press) {
                d.press(c, true);
                this.app.changed({ structural: false, save: false });
            }
            this.gesture = { type: "move", comp: c, start, orig: { x: c.x, y: c.y }, moved: false, pressed: !!d.press };
            return;
        }
        if (tgt && tgt.kind === "wire") {
            this.gesture = { type: "tapwire", id: tgt.id, start, last: start, moved: false };
            return;
        }
        this.gesture = { type: "pan", start, last: start, moved: false };
    }

    // another finger is already down. A finger that lands on an input part
    // presses it by itself; a finger next to a held input part is ignored so
    // the held one stays pressed; anything else falls through (pinch).
    extraPress(e) {
        const tgt = this.targetOf(e);
        let c = tgt && tgt.kind === "comp" ? this.circuit.components.find((x) => x.id === tgt.id) : null;
        if (!c) {
            const pin = this.pinAt(e.clientX, e.clientY, true);
            if (pin && LIB[pin.comp.type].pins(pin.comp).length === 1) c = pin.comp;
        }
        const d = c && LIB[c.type];
        if (d && (d.press || d.tap)) {
            if (d.press) {
                d.press(c, true);
                this.app.changed({ structural: false, save: false });
            }
            this.presses.set(e.pointerId, this.pressEntry(e, c));
            return true;
        }
        const g = this.gesture;
        if (g && g.type === "move" && g.pressed && !g.moved) {
            this.presses.set(e.pointerId, this.pressEntry(e, null));
            return true;
        }
        return false;
    }

    pressEntry(e, comp) {
        const start = { x: e.clientX, y: e.clientY };
        const [m] = [...this.pointers.values()];
        return { comp, start, pos: start, moved: !comp, d0: m ? Math.hypot(m.x - start.x, m.y - start.y) : 0 };
    }

    // two fingers down, one of them pressing a part: if they spread apart or
    // pinch together it is a zoom after all, wherever they started
    checkPinch() {
        if (this.pointers.size !== 1 || this.presses.size !== 1) return;
        const [[pid, pr]] = [...this.presses];
        const [m] = [...this.pointers.values()];
        const dist = Math.hypot(m.x - pr.pos.x, m.y - pr.pos.y);
        if (Math.abs(dist - pr.d0) < 24) return;
        this.presses.delete(pid);
        if (pr.comp && LIB[pr.comp.type].press && this.circuit.components.includes(pr.comp)) {
            LIB[pr.comp.type].press(pr.comp, false);
            this.app.changed({ structural: false, save: false });
        }
        this.cancelGesture();
        this.pointers.set(pid, pr.pos);
        const [a, b] = [...this.pointers.values()];
        this.gesture = { type: "pinch", dist: Math.hypot(a.x - b.x, a.y - b.y), mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
    }

    endPress(e, cancelled) {
        const p = this.presses.get(e.pointerId);
        this.presses.delete(e.pointerId);
        if (!p.comp) return;
        const d = LIB[p.comp.type];
        if (!this.circuit.components.includes(p.comp)) return;
        if (d.press) {
            d.press(p.comp, false);
            this.app.changed({ structural: false, save: false });
        }
        if (!cancelled && !p.moved && d.tap) {
            this.app.snapshot();
            d.tap(p.comp);
            this.app.changed({ structural: false, save: true, history: false });
        }
    }

    nearPin(pin, e, touch, frac) {
        const p = this.toWorld(e.clientX, e.clientY);
        const radius = ((touch ? 22 : 10) * frac) / this.view.scale;
        return Math.hypot(pin.pin.wx * G - p.x, pin.pin.wy * G - p.y) < radius;
    }

    onMove(e) {
        const pr = this.presses.get(e.pointerId);
        if (pr) {
            pr.pos = { x: e.clientX, y: e.clientY };
            // a finger that slides far off is a slip, not a tap
            if (Math.hypot(e.clientX - pr.start.x, e.clientY - pr.start.y) > 24) pr.moved = true;
            this.checkPinch();
            return;
        }
        if (!this.pointers.has(e.pointerId)) {
            this.hover(e);
            return;
        }
        this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (this.presses.size > 0 && this.gesture && this.gesture.type !== "pinch") {
            // another finger is pressing: hold still (no drag/pan) unless it turns into a pinch
            this.checkPinch();
            return;
        }
        const g = this.gesture;
        if (!g) return;
        const slop = this.isTouch(e) ? 8 : 4;

        if (g.type === "pinch" && this.pointers.size >= 2) {
            const [a, b] = [...this.pointers.values()];
            const dist = Math.hypot(a.x - b.x, a.y - b.y);
            const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
            this.view.x -= (mid.x - g.mid.x) / this.view.scale;
            this.view.y -= (mid.y - g.mid.y) / this.view.scale;
            this.zoomAt(mid.x, mid.y, dist / g.dist);
            g.dist = dist;
            g.mid = mid;
            return;
        }
        if (g.type === "pan" || g.type === "tapwire") {
            if (!g.moved && Math.hypot(e.clientX - g.start.x, e.clientY - g.start.y) < slop) return;
            g.moved = true;
            g.type = "pan";
            this.view.x -= (e.clientX - g.last.x) / this.view.scale;
            this.view.y -= (e.clientY - g.last.y) / this.view.scale;
            g.last = { x: e.clientX, y: e.clientY };
            this.applyView();
            return;
        }
        if (g.type === "move") {
            if (!g.moved && Math.hypot(e.clientX - g.start.x, e.clientY - g.start.y) < slop) return;
            if (!g.moved) {
                g.moved = true;
                if (g.pressed) { LIB[g.comp.type].press(g.comp, false); }
                this.app.snapshot();
                this.select({ kind: "comp", id: g.comp.id });
            }
            const dx = Math.round((e.clientX - g.start.x) / this.view.scale / G);
            const dy = Math.round((e.clientY - g.start.y) / this.view.scale / G);
            if (g.comp.x !== g.orig.x + dx || g.comp.y !== g.orig.y + dy) {
                g.comp.x = g.orig.x + dx;
                g.comp.y = g.orig.y + dy;
                this.app.changed({ structural: true, save: false, history: false });
            }
            this.autoScroll(e);
            return;
        }
        if (g.type === "wire") {
            if (!g.moved && Math.hypot(e.clientX - g.start.x, e.clientY - g.start.y) < slop) return;
            g.moved = true;
            const p = this.toWorld(e.clientX, e.clientY);
            const target = this.pinAt(e.clientX, e.clientY, this.isTouch(e));
            const a = g.from.pin;
            const end = target && target.key !== g.from.key ? { wx: target.pin.wx, wy: target.pin.wy } : { wx: p.x / G, wy: p.y / G };
            this.overlayG.innerHTML =
                `<path d="${wirePath(a, end)}" class="wire drawing"/>` +
                (target && target.key !== g.from.key ? `<circle cx="${target.pin.wx * G}" cy="${target.pin.wy * G}" r="7" class="pin-target"/>` : "") +
                `<circle cx="${a.wx * G}" cy="${a.wy * G}" r="6" class="pin-target"/>`;
            g.target = target;
            this.autoScroll(e);
        }
    }

    onUp(e, cancelled) {
        if (this.presses.has(e.pointerId)) { this.endPress(e, cancelled); return; }
        const g = this.gesture;
        this.pointers.delete(e.pointerId);
        if (g && g.type === "pinch") {
            if (this.pointers.size === 1) {
                const [p] = [...this.pointers.values()];
                this.gesture = { type: "pan", start: p, last: p, moved: true };
            } else if (this.pointers.size === 0) this.gesture = null;
            return;
        }
        if (this.pointers.size > 0) return;
        this.gesture = null;
        this.stopAutoScroll();
        if (!g || cancelled) {
            this.overlayG.innerHTML = "";
            if (g && g.type === "move" && g.pressed) { LIB[g.comp.type].press(g.comp, false); this.app.changed({ structural: false, save: false }); }
            return;
        }

        if (g.type === "pan" && !g.moved) {
            this.select(null);
            return;
        }
        if (g.type === "tapwire" && !g.moved) {
            this.select({ kind: "wire", id: g.id });
            return;
        }
        if (g.type === "move") {
            const d = LIB[g.comp.type];
            if (g.pressed) {
                d.press(g.comp, false);
                this.app.changed({ structural: false, save: false });
            }
            if (g.moved) {
                this.app.changed({ structural: true, save: true, history: false });
            } else {
                if (d.tap) {
                    this.app.snapshot();
                    d.tap(g.comp);
                    this.app.changed({ structural: false, save: true, history: false });
                }
                this.select({ kind: "comp", id: g.comp.id });
            }
            return;
        }
        if (g.type === "wire") {
            this.overlayG.innerHTML = "";
            if (!g.moved) {
                // tap on a pin: select its part
                this.select({ kind: "comp", id: g.from.comp.id });
                const d = LIB[g.from.comp.type];
                if (d.tap && LIB[g.from.comp.type].pins(g.from.comp).length === 1) {
                    this.app.snapshot();
                    d.tap(g.from.comp);
                    this.app.changed({ structural: false, save: true, history: false });
                }
                return;
            }
            const t = g.target;
            if (t && t.key !== g.from.key) this.app.addWire(g.from.key, t.key);
        }
    }

    cancelGesture() {
        const g = this.gesture;
        this.overlayG.innerHTML = "";
        this.stopAutoScroll();
        if (g && g.type === "move") {
            if (g.pressed) LIB[g.comp.type].press(g.comp, false);
            if (g.moved) { g.comp.x = g.orig.x; g.comp.y = g.orig.y; }
            // save:true also drops the now-empty undo step of the cancelled move
            this.app.changed({ structural: true, save: g.moved, history: false });
        }
        this.gesture = null;
    }

    hover(e) {
        if (this.isTouch(e)) return;
        const pin = this.pinAt(e.clientX, e.clientY, false);
        this.svg.style.cursor = pin ? "crosshair" : this.targetOf(e) ? "move" : "grab";
    }

    onWheel(e) {
        e.preventDefault();
        if (e.ctrlKey || Math.abs(e.deltaY) > 0 && !e.shiftKey && Math.abs(e.deltaX) < 1 && e.deltaMode === 0 && Math.abs(e.deltaY) >= 50) {
            this.zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)));
        } else {
            this.view.x += e.deltaX / this.view.scale;
            this.view.y += e.deltaY / this.view.scale;
            this.applyView();
        }
    }

    // keep dragging near the edge scrolling the view
    autoScroll(e) {
        const r = this.svg.getBoundingClientRect();
        const m = 30;
        const vx = e.clientX < r.left + m ? -1 : e.clientX > r.right - m ? 1 : 0;
        const vy = e.clientY < r.top + m ? -1 : e.clientY > r.bottom - m ? 1 : 0;
        this.scrollDir = { vx, vy, e };
        if ((vx || vy) && !this.scrollTimer) {
            this.scrollTimer = setInterval(() => {
                const { vx, vy, e } = this.scrollDir;
                if (!vx && !vy) return this.stopAutoScroll();
                this.view.x += (vx * 8) / this.view.scale;
                this.view.y += (vy * 8) / this.view.scale;
                this.applyView();
                if (this.gesture && this.gesture.type === "move") {
                    this.gesture.start.x -= vx * 8;
                    this.gesture.start.y -= vy * 8;
                }
                this.onMove({ pointerId: [...this.pointers.keys()][0], clientX: e.clientX, clientY: e.clientY, pointerType: e.pointerType });
            }, 30);
        }
    }
    stopAutoScroll() {
        clearInterval(this.scrollTimer);
        this.scrollTimer = null;
    }

    select(sel) {
        this.selection = sel;
        this.render();
        this.dispatchEvent(new CustomEvent("selection", { detail: sel }));
    }
}

// Orthogonal route between two pins (world grid coords -> px path).
function wireSegments(a, b) {
    const ax = a.wx * G, ay = a.wy * G, bx = b.wx * G, by = b.wy * G;
    if (ay === by || ax === bx) return [[ax, ay, bx, by]];
    const mx = Math.round((ax + bx) / 2 / G) * G;
    return [[ax, ay, mx, ay], [mx, ay, mx, by], [mx, by, bx, by]];
}
function segDist(px, py, x1, y1, x2, y2) {
    const dx = x2 - x1, dy = y2 - y1, L = dx * dx + dy * dy;
    const t = L ? Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / L)) : 0;
    return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

export function wirePath(a, b) {
    const ax = a.wx * G, ay = a.wy * G, bx = b.wx * G, by = b.wy * G;
    if (ay === by || ax === bx) return `M${ax} ${ay} L${bx} ${by}`;
    const mx = Math.round((ax + bx) / 2 / G) * G;
    return `M${ax} ${ay} H${mx} V${by} H${bx}`;
}

function escapeHtml(s) {
    return String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
}
export { rotatePoint };

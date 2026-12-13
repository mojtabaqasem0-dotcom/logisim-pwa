// Component library: geometry, pins, behaviour and drawing of every part.
// Coordinates are in grid units (G px each). A component's local box is
// [0,w] x [0,h]; it is rotated about its centre. Values are 0, 1, "X" (unknown)
// or "E" (conflict).

export const G = 10;

const X = "X";
const E = "E";
// undecided result: a conflict (E) on any input is shown as a conflict
const undecided = (vals) => (vals.includes(E) ? E : X);
const isBit = (v) => v === 0 || v === 1;

// ---------- logic helpers ----------
function and(vals) {
    if (vals.some((v) => v === 0)) return 0;
    return vals.every((v) => v === 1) ? 1 : undecided(vals);
}
function or(vals) {
    if (vals.some((v) => v === 1)) return 1;
    return vals.every((v) => v === 0) ? 0 : undecided(vals);
}
function xor(vals) {
    if (!vals.every(isBit)) return undecided(vals);
    return vals.reduce((a, b) => a ^ b, 0);
}
const not = (v) => (isBit(v) ? 1 - v : v === E ? E : X);
function bitsToNum(bits) {
    if (!bits.every(isBit)) return null;
    return bits.reduce((n, b, i) => n | (b << i), 0);
}

// ---------- drawing helpers ----------
const S = (n) => n * G;
const stroke = 'stroke="currentColor" stroke-width="2" fill="none"';
const bodyFill = 'fill="var(--part-fill)" stroke="var(--part-stroke)" stroke-width="2"';
function txt(x, y, s, size = 11, anchor = "middle", extra = "") {
    return `<text x="${x}" y="${y}" font-size="${size}" text-anchor="${anchor}" dominant-baseline="central" ${extra}>${s}</text>`;
}
function stubs(pins) {
    // short lead lines from each pin to the body edge
    return pins
        .map((p) => {
            if (!p.lead) return "";
            const [x1, y1, x2, y2] = p.lead;
            return `<line x1="${S(x1)}" y1="${S(y1)}" x2="${S(x2)}" y2="${S(y2)}" class="lead" data-pin="${p.id}"/>`;
        })
        .join("");
}

// pin factories (with a lead going 1 grid inward)
const inL = (id, y, label) => ({ id, x: 0, y, dir: "in", label, lead: [0, y, 1, y] });
const outR = (id, w, y, label) => ({ id, x: w, y, dir: "out", label, lead: [w - 1, y, w, y] });
const inB = (id, x, h, label) => ({ id, x, y: h, dir: "in", label, lead: [x, h - 1, x, h] });

function spacedYs(n, h) {
    const start = (h - 2 * (n - 1)) / 2;
    return Array.from({ length: n }, (_, i) => start + 2 * i);
}

// ---------- gates ----------
function gate(type, name, fn, shape, negate) {
    return {
        type,
        name,
        category: "gates",
        props: { inputs: type === "NOT" || type === "BUF" ? 1 : 2 },
        propSpec: type === "NOT" || type === "BUF" ? [] : [{ key: "inputs", label: "عدد المداخل", options: [2, 3, 4, 5, 6, 8] }],
        size(c) {
            const n = c.props.inputs;
            if (n === 1) return { w: 6, h: 4 };
            return { w: 6, h: Math.max(4, 2 * n) };
        },
        pins(c) {
            const { w, h } = this.size(c);
            const n = c.props.inputs;
            const ins = n === 1 ? [inL("in0", h / 2)] : spacedYs(n, h).map((y, i) => inL("in" + i, y));
            return [...ins, outR("out", w, h / 2)];
        },
        eval(c, inp) {
            const vals = Object.keys(inp).filter((k) => k.startsWith("in")).map((k) => inp[k]);
            const v = fn(vals);
            return { out: negate ? not(v) : v };
        },
        draw(c) {
            const { w, h } = this.size(c);
            return stubs(this.pins(c)) + shape(w, h, negate);
        },
    };
}

function bubble(x, y) {
    return `<circle cx="${x + 4}" cy="${y}" r="4" ${bodyFill}/>`;
}
function andShape(w, h, neg) {
    const x0 = S(1), x1 = S(w - 1) - (neg ? 8 : 0), y0 = 2, y1 = S(h) - 2;
    const r = (y1 - y0) / 2;
    const xm = Math.max(x0, x1 - r);
    return `<path d="M${x0} ${y0} H${xm} A${r} ${r} 0 0 1 ${xm} ${y1} H${x0} Z" ${bodyFill}/>` + (neg ? bubble(x1, S(h) / 2) : "");
}
function orShape(w, h, neg, isXor) {
    const x0 = S(1), x1 = S(w - 1) - (neg ? 8 : 0), y0 = 2, y1 = S(h) - 2, ym = S(h) / 2;
    const back = `Q${x0 + 10} ${ym} ${x0} ${y0}`;
    let d = `M${x0} ${y0} Q${x0 + (x1 - x0) * 0.6} ${y0} ${x1} ${ym} Q${x0 + (x1 - x0) * 0.6} ${y1} ${x0} ${y1} ${back} Z`;
    let extra = isXor ? `<path d="M${x0 - 5} ${y0} Q${x0 + 5} ${ym} ${x0 - 5} ${y1}" ${stroke} class="outline"/>` : "";
    return `<path d="${d}" ${bodyFill}/>` + extra + (neg ? bubble(x1, ym) : "");
}
function bufShape(w, h, neg) {
    const x0 = S(1), x1 = S(w - 1) - (neg ? 8 : 0), ym = S(h) / 2;
    return `<path d="M${x0} ${ym - 14} L${x1} ${ym} L${x0} ${ym + 14} Z" ${bodyFill}/>` + (neg ? bubble(x1, ym) : "");
}

// ---------- library ----------
export const LIB = {};
function def(d) {
    LIB[d.type] = d;
}

def(gate("AND", "AND", and, (w, h) => andShape(w, h, false), false));
def(gate("OR", "OR", or, (w, h) => orShape(w, h, false), false));
def(gate("NOT", "NOT", (v) => v[0], (w, h) => bufShape(w, h, true), true));
def(gate("NAND", "NAND", and, (w, h) => andShape(w, h, true), true));
def(gate("NOR", "NOR", or, (w, h) => orShape(w, h, true), true));
def(gate("XOR", "XOR", xor, (w, h) => orShape(w, h, false, true), false));
def(gate("XNOR", "XNOR", xor, (w, h) => orShape(w, h, true, true), true));
def(gate("BUF", "Buffer", (v) => v[0], (w, h) => bufShape(w, h, false), false));

// ---------- inputs ----------
def({
    type: "SWITCH",
    name: "مفتاح",
    category: "io",
    props: { value: 0 },
    autoLabel: "input",
    size: () => ({ w: 4, h: 2 }),
    pins: () => [{ id: "out", x: 4, y: 1, dir: "out", lead: [3, 1, 4, 1] }],
    eval: (c) => ({ out: c.props.value ? 1 : 0 }),
    tap(c) {
        c.props.value = c.props.value ? 0 : 1;
        return true;
    },
    draw(c) {
        const on = !!c.props.value;
        return (
            stubs(this.pins(c)) +
            `<rect x="1" y="1" width="${S(3) - 2}" height="${S(2) - 2}" rx="4" ${bodyFill}/>` +
            `<rect x="4" y="4" width="${S(3) - 8}" height="${S(2) - 8}" rx="3" fill="${on ? "var(--v1)" : "#94a3b8"}"/>` +
            `<circle cx="${on ? S(3) - 9 : 9}" cy="${S(1)}" r="5" fill="#fff"/>`
        );
    },
});

def({
    type: "BUTTON",
    name: "زر ضغط",
    category: "io",
    props: { value: 0 },
    autoLabel: "input",
    size: () => ({ w: 4, h: 2 }),
    pins: () => [{ id: "out", x: 4, y: 1, dir: "out", lead: [3, 1, 4, 1] }],
    eval: (c) => ({ out: c.props.value ? 1 : 0 }),
    press(c, down) {
        c.props.value = down ? 1 : 0;
        return true;
    },
    draw(c) {
        const on = !!c.props.value;
        return (
            stubs(this.pins(c)) +
            `<rect x="1" y="1" width="${S(3) - 2}" height="${S(2) - 2}" rx="4" ${bodyFill}/>` +
            `<circle cx="${S(1.5)}" cy="${S(1)}" r="6" fill="${on ? "var(--v1)" : "var(--btn)"}" stroke="var(--part-stroke)" stroke-width="1.5"/>`
        );
    },
});

def({
    type: "CLOCK",
    name: "ساعة",
    category: "io",
    props: {},
    size: () => ({ w: 4, h: 2 }),
    pins: () => [{ id: "out", x: 4, y: 1, dir: "out", lead: [3, 1, 4, 1] }],
    init: (c, st) => (st.v = 0),
    eval: (c, inp, st) => ({ out: st.v ? 1 : 0 }),
    draw(c, st) {
        const on = st && st.v;
        return (
            stubs(this.pins(c)) +
            `<rect x="1" y="1" width="${S(3) - 2}" height="${S(2) - 2}" rx="4" ${bodyFill}/>` +
            `<path d="M5 14 H10 V6 H16 V14 H21 V6 H25" stroke="${on ? "var(--v1)" : "var(--v0)"}" stroke-width="2" fill="none"/>`
        );
    },
});

def({
    type: "CONST",
    name: "ثابت",
    category: "io",
    props: { value: 1 },
    propSpec: [{ key: "value", label: "القيمة", options: [0, 1] }],
    size: () => ({ w: 2, h: 2 }),
    pins: () => [{ id: "out", x: 2, y: 1, dir: "out" }],
    eval: (c) => ({ out: c.props.value ? 1 : 0 }),
    draw(c) {
        return txt(S(1) - 2, S(1), String(c.props.value), 15, "middle", 'font-weight="700" fill="currentColor"');
    },
});

// ---------- outputs ----------
def({
    type: "LED",
    name: "مصباح",
    category: "io",
    props: { color: "red" },
    autoLabel: "output",
    propSpec: [{ key: "color", label: "اللون", options: ["red", "green", "yellow", "blue"], names: { red: "أحمر", green: "أخضر", yellow: "أصفر", blue: "أزرق" } }],
    size: () => ({ w: 2, h: 2 }),
    pins: () => [{ id: "in", x: 0, y: 1, dir: "in" }],
    eval: () => ({}),
    draw(c, st, inp) {
        const colors = { red: "#ef4444", green: "#22c55e", yellow: "#facc15", blue: "#3b82f6" };
        const v = inp ? inp.in : X;
        const fill = v === 1 ? colors[c.props.color] || "#ef4444" : v === 0 ? "#3f3f46" : "#a1a1aa";
        const glow = v === 1 ? `<circle cx="${S(1)}" cy="${S(1)}" r="12" fill="${fill}" opacity=".35"/>` : "";
        return glow + `<circle cx="${S(1)}" cy="${S(1)}" r="8" fill="${fill}" stroke="var(--part-stroke)" stroke-width="2"/>`;
    },
});

function hexDigitSegs(n) {
    // segments a..g for 0..F
    const map = [0x3f, 0x06, 0x5b, 0x4f, 0x66, 0x6d, 0x7d, 0x07, 0x7f, 0x6f, 0x77, 0x7c, 0x39, 0x5e, 0x79, 0x71];
    return map[n];
}
function sevenSegSvg(x, y, segOn, dp) {
    // digit box ~ 36x60 at x,y
    const seg = (on, d) => `<path d="${d}" fill="${on ? "#ef4444" : "#3f3f46"}" opacity="${on ? 1 : 0.35}"/>`;
    const W = 30, H = 52, t = 5;
    const hseg = (yy) => `M${x + t} ${yy} h${W - 2 * t} l-${t / 2} ${t / 2} h-${W - 3 * t} z M${x + t} ${yy} l${t / 2} -${t / 2} h${W - 3 * t} l${t / 2} ${t / 2} z`;
    const vseg = (xx, yy) => `M${xx} ${yy + t} v${H / 2 - 2 * t} l${t / 2} ${t / 2} l${t / 2} -${t / 2} v-${H / 2 - 2 * t} l-${t / 2} -${t / 2} z`;
    let s = "";
    s += seg(segOn[0], hseg(y)); // a
    s += seg(segOn[1], vseg(x + W - t, y)); // b
    s += seg(segOn[2], vseg(x + W - t, y + H / 2)); // c
    s += seg(segOn[3], hseg(y + H)); // d
    s += seg(segOn[4], vseg(x - 0, y + H / 2)); // e
    s += seg(segOn[5], vseg(x - 0, y)); // f
    s += seg(segOn[6], hseg(y + H / 2)); // g
    s += `<circle cx="${x + W + 6}" cy="${y + H}" r="3" fill="${dp ? "#ef4444" : "#3f3f46"}" opacity="${dp ? 1 : 0.35}"/>`;
    return s;
}

def({
    type: "HEX",
    name: "شاشة سداسية",
    category: "io",
    props: {},
    size: () => ({ w: 6, h: 8 }),
    pins: () => ["b0", "b1", "b2", "b3"].map((id, i) => ({ ...inL(id, 1 + 2 * i, String(i)), lead: null })),
    eval: () => ({}),
    draw(c, st, inp) {
        // an unconnected bit counts as 0 (like a partly wired display); a conflict blanks it
        const bits = ["b0", "b1", "b2", "b3"].map((k) => (inp && inp[k] === "E" ? X : inp && inp[k] === 1 ? 1 : 0));
        const n = bitsToNum(bits);
        const segs = n === null ? 0 : hexDigitSegs(n);
        const on = [0, 1, 2, 3, 4, 5, 6].map((i) => (segs >> i) & 1);
        return (
            `<rect x="0" y="0" width="${S(6)}" height="${S(8)}" rx="6" fill="#18181b" stroke="var(--part-stroke)" stroke-width="2"/>` +
            sevenSegSvg(18, 12, on, 0) +
            ["1", "2", "4", "8"].map((l, i) => txt(5, S(1 + 2 * i), l, 7, "start", 'fill="#a1a1aa"')).join("")
        );
    },
});

def({
    type: "SEG7",
    name: "شاشة 7 مقاطع",
    category: "io",
    props: {},
    size: () => ({ w: 6, h: 16 }),
    pins: () => ["a", "b", "c", "d", "e", "f", "g", "dp"].map((id, i) => ({ id, x: 0, y: 1 + 2 * i, dir: "in", label: id })),
    eval: () => ({}),
    draw(c, st, inp) {
        const on = ["a", "b", "c", "d", "e", "f", "g"].map((k) => (inp && inp[k] === 1 ? 1 : 0));
        return (
            `<rect x="0" y="0" width="${S(6)}" height="${S(16)}" rx="6" fill="#18181b" stroke="var(--part-stroke)" stroke-width="2"/>` +
            sevenSegSvg(18, 50, on, inp && inp.dp === 1) +
            ["a", "b", "c", "d", "e", "f", "g", "dp"].map((l, i) => txt(5, S(1 + 2 * i), l, 7, "start", 'fill="#a1a1aa"')).join("")
        );
    },
});

// ---------- boxes (plexers, arithmetic, memory) ----------
function boxDraw(w, h, title, pins, opts = {}) {
    let s = stubs(pins);
    const x0 = S(1), x1 = S(w - 1), y0 = 2, y1 = S(h) - (opts.bottomPins ? S(1) : 2);
    if (opts.trapezoid) {
        s += `<path d="M${x0} ${y0} L${x1} ${y0 + 10} L${x1} ${y1 - 10} L${x0} ${y1} Z" ${bodyFill}/>`;
    } else {
        s += `<rect x="${x0}" y="${y0}" width="${x1 - x0}" height="${y1 - y0}" rx="4" ${bodyFill}/>`;
    }
    s += txt((x0 + x1) / 2, (y0 + y1) / 2, title, opts.titleSize || 10, "middle", 'font-weight="700" fill="currentColor"');
    for (const p of pins) {
        if (!p.label) continue;
        if (p.x === 0) s += txt(x0 + 3, S(p.y), p.label, 8, "start", 'fill="var(--pin-label)"');
        else if (p.x === w) s += txt(x1 - 3, S(p.y), p.label, 8, "end", 'fill="var(--pin-label)"');
        else s += txt(S(p.x), y1 - 6, p.label, 8, "middle", 'fill="var(--pin-label)"');
    }
    if (opts.clock) {
        const cy = S(opts.clock);
        s += `<path d="M${x0} ${cy - 5} L${x0 + 7} ${cy} L${x0} ${cy + 5}" stroke="var(--part-stroke)" stroke-width="1.5" fill="none"/>`;
    }
    return s;
}

def({
    type: "HALFADD",
    name: "نصف جامع",
    category: "arith",
    props: {},
    size: () => ({ w: 6, h: 4 }),
    pins: () => [inL("a", 1, "A"), inL("b", 3, "B"), outR("s", 6, 1, "S"), outR("c", 6, 3, "C")],
    eval(c, i) {
        return { s: xor([i.a, i.b]), c: and([i.a, i.b]) };
    },
    draw(c) {
        return boxDraw(6, 4, "HA", this.pins(c));
    },
});

def({
    type: "FULLADD",
    name: "جامع كامل",
    category: "arith",
    props: {},
    size: () => ({ w: 6, h: 6 }),
    pins: () => [inL("a", 1, "A"), inL("b", 3, "B"), inL("cin", 5, "Cin"), outR("s", 6, 1, "S"), outR("cout", 6, 5, "Cout")],
    eval(c, i) {
        const s = xor([i.a, i.b, i.cin]);
        const co = or([and([i.a, i.b]), and([i.cin, xor([i.a, i.b])])]);
        return { s, cout: co };
    },
    draw(c) {
        return boxDraw(6, 6, "FA", this.pins(c));
    },
});

def({
    type: "MUX",
    name: "مُجمِّع MUX",
    category: "plex",
    props: { inputs: 2 },
    propSpec: [{ key: "inputs", label: "عدد المداخل", options: [2, 4, 8] }],
    size(c) {
        const n = c.props.inputs, sel = Math.log2(n);
        return { w: 2 * sel + 2 + (sel === 1 ? 2 : 0), h: 2 * n + 2 };
    },
    pins(c) {
        const n = c.props.inputs, sel = Math.log2(n);
        const { w, h } = this.size(c);
        const ins = Array.from({ length: n }, (_, i) => inL("i" + i, 1 + 2 * i, String(i)));
        const sels = Array.from({ length: sel }, (_, i) => inB("s" + i, 2 + 2 * i, h, "S" + i));
        return [...ins, ...sels, outR("out", w, (h - 2) / 2 + (n === 2 ? 0 : 0))];
    },
    eval(c, i) {
        const n = c.props.inputs, sel = Math.log2(n);
        const s = bitsToNum(Array.from({ length: sel }, (_, k) => i["s" + k]));
        return { out: s === null ? X : i["i" + s] };
    },
    draw(c) {
        const { w, h } = this.size(c);
        return boxDraw(w, h, "MUX", this.pins(c), { trapezoid: true, bottomPins: true, titleSize: 9 });
    },
});

def({
    type: "DEMUX",
    name: "موزِّع DEMUX",
    category: "plex",
    props: { outputs: 2 },
    propSpec: [{ key: "outputs", label: "عدد المخارج", options: [2, 4, 8] }],
    size(c) {
        const n = c.props.outputs, sel = Math.log2(n);
        return { w: 2 * sel + 2 + (sel === 1 ? 2 : 0), h: 2 * n + 2 };
    },
    pins(c) {
        const n = c.props.outputs, sel = Math.log2(n);
        const { w, h } = this.size(c);
        const outs = Array.from({ length: n }, (_, i) => outR("o" + i, w, 1 + 2 * i, String(i)));
        const sels = Array.from({ length: sel }, (_, i) => inB("s" + i, 2 + 2 * i, h, "S" + i));
        return [inL("in", (h - 2) / 2), ...sels, ...outs];
    },
    eval(c, i) {
        const n = c.props.outputs, sel = Math.log2(n);
        const s = bitsToNum(Array.from({ length: sel }, (_, k) => i["s" + k]));
        const o = {};
        for (let k = 0; k < n; k++) o["o" + k] = s === null ? X : k === s ? i.in : 0;
        return o;
    },
    draw(c) {
        const { w, h } = this.size(c);
        return boxDraw(w, h, "DMX", this.pins(c), { bottomPins: true, titleSize: 9 });
    },
});

def({
    type: "DECODER",
    name: "مُفكِّك Decoder",
    category: "plex",
    props: { bits: 2 },
    propSpec: [{ key: "bits", label: "عدد البتات", options: [1, 2, 3] }],
    size(c) {
        const n = 1 << c.props.bits;
        return { w: 6, h: 2 * n + 2 };
    },
    pins(c) {
        const bits = c.props.bits, n = 1 << bits;
        const { w } = this.size(c);
        const ins = Array.from({ length: bits }, (_, i) => inL("a" + i, 1 + 2 * i, "A" + i));
        const outs = Array.from({ length: n }, (_, i) => outR("y" + i, w, 1 + 2 * i, "Y" + i));
        return [...ins, ...outs];
    },
    eval(c, i) {
        const bits = c.props.bits, n = 1 << bits;
        const s = bitsToNum(Array.from({ length: bits }, (_, k) => i["a" + k]));
        const o = {};
        for (let k = 0; k < n; k++) o["y" + k] = s === null ? X : k === s ? 1 : 0;
        return o;
    },
    draw(c) {
        const { w, h } = this.size(c);
        return boxDraw(w, h, "DEC", this.pins(c), { titleSize: 9 });
    },
});

// flip-flops: rising-edge triggered, Q and Q̄ outputs
function flipflop(type, name, ins, next) {
    return {
        type,
        name,
        category: "memory",
        props: {},
        size: () => ({ w: 6, h: 6 }),
        pins: () => [...ins, outR("q", 6, 1, "Q"), outR("nq", 6, 5, "Q̄")],
        init: (c, st) => {
            st.q = 0;
            st.clk = X;
        },
        eval(c, i, st) {
            const clk = i.clk;
            if (st.clk === 0 && clk === 1) {
                const n = next(i, st.q);
                if (n !== undefined) st.q = n;
            }
            st.clk = clk;
            return { q: st.q, nq: not(st.q) };
        },
        draw(c) {
            return boxDraw(6, 6, type.replace("FF", ""), this.pins(c), { clock: this.pins(c).find((p) => p.id === "clk").y });
        },
    };
}
def(flipflop("DFF", "قلّاب D", [inL("d", 1, "D"), inL("clk", 5)], (i) => (isBit(i.d) ? i.d : undefined)));
def(flipflop("TFF", "قلّاب T", [inL("t", 1, "T"), inL("clk", 5)], (i, q) => (i.t === 1 ? 1 - q : i.t === 0 ? q : undefined)));
def(
    flipflop("JKFF", "قلّاب JK", [inL("j", 1, "J"), inL("clk", 3), inL("k", 5, "K")], (i, q) => {
        if (!isBit(i.j) || !isBit(i.k)) return undefined;
        if (i.j && i.k) return 1 - q;
        if (i.j) return 1;
        if (i.k) return 0;
        return q;
    }),
);
def(
    flipflop("SRFF", "قلّاب SR", [inL("s", 1, "S"), inL("clk", 3), inL("r", 5, "R")], (i, q) => {
        if (i.s === 1 && i.r === 1) return undefined; // forbidden: hold
        if (i.s === 1) return 1;
        if (i.r === 1) return 0;
        return q;
    }),
);

// ---------- text ----------
def({
    type: "TEXT",
    name: "نص",
    category: "other",
    props: { text: "ملاحظة" },
    propSpec: [{ key: "text", label: "النص", type: "text" }],
    size(c) {
        const len = Math.max(2, Math.ceil((c.props.text || "").length * 0.8));
        return { w: len + (len % 2), h: 2 };
    },
    pins: () => [],
    eval: () => ({}),
    draw(c) {
        return txt(0, S(1), escapeXml(c.props.text || ""), 13, "start", 'fill="currentColor" direction="rtl" unicode-bidi="plaintext"');
    },
});

export function escapeXml(s) {
    return String(s).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);
}

// palette layout
export const CATEGORIES = [
    { id: "io", name: "مداخل ومخارج", types: ["SWITCH", "BUTTON", "CLOCK", "CONST", "LED", "HEX", "SEG7"] },
    { id: "gates", name: "البوابات", types: ["AND", "OR", "NOT", "NAND", "NOR", "XOR", "XNOR", "BUF"] },
    { id: "plex", name: "المُجمِّعات", types: ["MUX", "DEMUX", "DECODER"] },
    { id: "arith", name: "الحساب", types: ["HALFADD", "FULLADD"] },
    { id: "memory", name: "الذاكرة", types: ["DFF", "TFF", "JKFF", "SRFF"] },
    { id: "other", name: "أخرى", types: ["TEXT"] },
];

// ---------- geometry with rotation ----------
export function rotatePoint(px, py, w, h, rot) {
    // rotate (px,py) about the box centre by rot degrees (clockwise)
    const cx = w / 2, cy = h / 2;
    const dx = px - cx, dy = py - cy;
    switch (((rot % 360) + 360) % 360) {
        case 90: return [cx - dy, cy + dx];
        case 180: return [cx - dx, cy - dy];
        case 270: return [cx + dy, cy - dx];
        default: return [px, py];
    }
}

export function worldPins(c) {
    const d = LIB[c.type];
    const { w, h } = d.size(c);
    return d.pins(c).map((p) => {
        const [x, y] = rotatePoint(p.x, p.y, w, h, c.rot || 0);
        return { ...p, wx: c.x + x, wy: c.y + y };
    });
}

export function bounds(c) {
    const d = LIB[c.type];
    const { w, h } = d.size(c);
    const corners = [
        [0, 0], [w, 0], [0, h], [w, h],
    ].map(([x, y]) => rotatePoint(x, y, w, h, c.rot || 0));
    const xs = corners.map((p) => p[0]), ys = corners.map((p) => p[1]);
    return { x: c.x + Math.min(...xs), y: c.y + Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
}

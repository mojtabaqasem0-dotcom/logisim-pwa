// Ready-made circuits to learn from.
let n = 0;
const C = (type, x, y, props = {}, label = "") => ({ id: "e" + n++, type, x, y, rot: 0, props, label });
const W = (a, ap, b, bp) => ({ id: "w" + n++, a: a.id + ":" + ap, b: b.id + ":" + bp });

function halfAdder() {
    const A = C("SWITCH", 0, 0, { value: 0 }, "A"), B = C("SWITCH", 0, 8, { value: 0 }, "B");
    const x = C("XOR", 12, 0, { inputs: 2 }), a = C("AND", 12, 8, { inputs: 2 });
    const S = C("LED", 24, 1, { color: "green" }, "S"), Cy = C("LED", 24, 9, { color: "red" }, "C");
    return {
        components: [A, B, x, a, S, Cy],
        wires: [W(A, "out", x, "in0"), W(A, "out", a, "in0"), W(B, "out", x, "in1"), W(B, "out", a, "in1"), W(x, "out", S, "in"), W(a, "out", Cy, "in")],
    };
}
function fullAdder() {
    const A = C("SWITCH", 0, 0, { value: 0 }, "A"), B = C("SWITCH", 0, 6, { value: 0 }, "B"), Ci = C("SWITCH", 0, 14, { value: 0 }, "Cin");
    const x1 = C("XOR", 10, 0, { inputs: 2 }), x2 = C("XOR", 22, 4, { inputs: 2 });
    const a1 = C("AND", 10, 18, { inputs: 2 }), a2 = C("AND", 22, 12, { inputs: 2 });
    const o = C("OR", 34, 14, { inputs: 2 });
    const S = C("LED", 36, 5, { color: "green" }, "S"), Co = C("LED", 46, 15, { color: "red" }, "Cout");
    return {
        components: [A, B, Ci, x1, x2, a1, a2, o, S, Co],
        wires: [
            W(A, "out", x1, "in0"), W(B, "out", x1, "in1"), W(x1, "out", x2, "in0"), W(Ci, "out", x2, "in1"),
            W(A, "out", a1, "in0"), W(B, "out", a1, "in1"), W(x1, "out", a2, "in0"), W(Ci, "out", a2, "in1"),
            W(a2, "out", o, "in0"), W(a1, "out", o, "in1"), W(x2, "out", S, "in"), W(o, "out", Co, "in"),
        ],
    };
}
function mux() {
    const I0 = C("SWITCH", 0, 0, { value: 0 }, "I0"), I1 = C("SWITCH", 0, 6, { value: 1 }, "I1"), S = C("SWITCH", 0, 14, { value: 0 }, "S");
    const m = C("MUX", 12, 0, { inputs: 2 });
    const Y = C("LED", 24, 1, { color: "yellow" }, "Y");
    return { components: [I0, I1, S, m, Y], wires: [W(I0, "out", m, "i0"), W(I1, "out", m, "i1"), W(S, "out", m, "s0"), W(m, "out", Y, "in")] };
}
function counter() {
    const one = C("CONST", 0, 0, { value: 1 }), clk = C("CLOCK", 0, 8);
    const f0 = C("TFF", 8, 0), f1 = C("TFF", 20, 0), f2 = C("TFF", 32, 0);
    const hex = C("HEX", 46, 0), zero = C("CONST", 40, 10, { value: 0 });
    const t = C("TEXT", 8, -6, { text: "عدّاد ثنائي 3 بت: الساعة تعدّ من 0 إلى 7" });
    return {
        components: [one, clk, f0, f1, f2, hex, zero, t],
        wires: [
            W(one, "out", f0, "t"), W(one, "out", f1, "t"), W(one, "out", f2, "t"),
            W(clk, "out", f0, "clk"), W(f0, "nq", f1, "clk"), W(f1, "nq", f2, "clk"),
            W(f0, "q", hex, "b0"), W(f1, "q", hex, "b1"), W(f2, "q", hex, "b2"), W(zero, "out", hex, "b3"),
        ],
    };
}
function hexDisplay() {
    const s = [0, 1, 2, 3].map((i) => C("SWITCH", 0, i * 4, { value: i === 0 ? 1 : 0 }, "B" + i));
    const h = C("HEX", 12, 0);
    return { components: [...s, h], wires: s.map((sw, i) => W(sw, "out", h, "b" + i)) };
}
function srLatch() {
    const R = C("SWITCH", 0, 0, { value: 0 }, "R"), S = C("SWITCH", 0, 12, { value: 0 }, "S");
    const n1 = C("NOR", 12, 0, { inputs: 2 }), n2 = C("NOR", 12, 10, { inputs: 2 });
    const Q = C("LED", 24, 1, { color: "green" }, "Q"), nQ = C("LED", 24, 11, { color: "red" }, "Q'");
    return {
        components: [R, S, n1, n2, Q, nQ],
        wires: [W(R, "out", n1, "in0"), W(n2, "out", n1, "in1"), W(n1, "out", n2, "in0"), W(S, "out", n2, "in1"), W(n1, "out", Q, "in"), W(n2, "out", nQ, "in")],
    };
}

export const EXAMPLES = [
    { name: "نصف جامع", desc: "جمع بتّين باستخدام XOR و AND", circuit: halfAdder() },
    { name: "جامع كامل", desc: "جمع ثلاث بتات بالبوابات المنطقية", circuit: fullAdder() },
    { name: "مُجمِّع 2 إلى 1", desc: "اختيار أحد مدخلين بواسطة S", circuit: mux() },
    { name: "قلّاب SR بالبوابات", desc: "ذاكرة بسيطة من بوابتي NOR", circuit: srLatch() },
    { name: "شاشة سداسية", desc: "حوّل 4 بتات إلى رقم من 0 إلى F", circuit: hexDisplay() },
    { name: "عدّاد ثنائي", desc: "ثلاثة قلابات T مع ساعة وشاشة", circuit: counter() },
];
for (const e of EXAMPLES) e.circuit = { version: 1, clockHz: 1, ...e.circuit };

// Circuit simulator: builds nets from wires (and touching pins), then propagates
// values until the circuit settles.
import { LIB, worldPins } from "./components.js";

const X = "X", E = "E";

export class Simulator {
    constructor(circuit) {
        this.circuit = circuit;
        this.state = new Map(); // component id -> internal state (flip-flops, clock)
        this.rebuild();
    }

    // Recompute connectivity after any structural change.
    rebuild() {
        const parent = new Map();
        const find = (k) => {
            while (parent.get(k) !== k) {
                parent.set(k, parent.get(parent.get(k)));
                k = parent.get(k);
            }
            return k;
        };
        const add = (k) => { if (!parent.has(k)) parent.set(k, k); };
        const union = (a, b) => { add(a); add(b); const ra = find(a), rb = find(b); if (ra !== rb) parent.set(ra, rb); };

        this.pinsOf = new Map(); // comp id -> world pins
        const byPos = new Map();
        for (const c of this.circuit.components) {
            if (!LIB[c.type]) continue;
            const pins = worldPins(c);
            this.pinsOf.set(c.id, pins);
            for (const p of pins) {
                const key = c.id + ":" + p.id;
                add(key);
                const pos = p.wx + "," + p.wy;
                if (byPos.has(pos)) union(key, byPos.get(pos));
                else byPos.set(pos, key);
            }
            if (!this.state.has(c.id)) {
                const st = {};
                LIB[c.type].init && LIB[c.type].init(c, st);
                this.state.set(c.id, st);
            }
        }
        for (const w of this.circuit.wires) {
            if (parent.has(w.a) && parent.has(w.b)) union(w.a, w.b);
        }
        // drop state of removed components
        for (const id of [...this.state.keys()]) if (!this.pinsOf.has(id)) this.state.delete(id);

        this.netOf = new Map();
        const nets = new Map();
        for (const k of parent.keys()) {
            const r = find(k);
            if (!nets.has(r)) nets.set(r, { id: r, pins: [], drivers: [] });
            nets.get(r).pins.push(k);
            this.netOf.set(k, nets.get(r));
        }
        for (const c of this.circuit.components) {
            const pins = this.pinsOf.get(c.id) || [];
            for (const p of pins) if (p.dir === "out") this.netOf.get(c.id + ":" + p.id).drivers.push(c.id + ":" + p.id);
        }
        this.nets = [...nets.values()];
        this.outVals = new Map(); // "cid:pin" -> value driven
        this.netVal = new Map(); // net id -> value
        this.settle();
    }

    resolveNet(net) {
        let v = X;
        let any = false;
        for (const d of net.drivers) {
            const dv = this.outVals.has(d) ? this.outVals.get(d) : X;
            if (dv === X) continue;
            if (dv === E) return E;
            if (!any) { v = dv; any = true; }
            else if (v !== dv) return E;
        }
        return v;
    }

    inputsOf(c) {
        const inp = {};
        for (const p of this.pinsOf.get(c.id) || []) {
            if (p.dir !== "in") continue;
            const net = this.netOf.get(c.id + ":" + p.id);
            const v = net ? this.netVal.get(net.id) : X;
            inp[p.id] = v === undefined ? X : v;
        }
        return inp;
    }

    // Propagate until nothing changes. Returns false if the circuit oscillates.
    settle(maxRounds = 200) {
        this.oscillating = false;
        for (let round = 0; round < maxRounds; round++) {
            let changed = false;
            for (const net of this.nets) {
                const v = this.resolveNet(net);
                if (this.netVal.get(net.id) !== v) { this.netVal.set(net.id, v); changed = true; }
            }
            for (const c of this.circuit.components) {
                const d = LIB[c.type];
                if (!d) continue;
                const out = d.eval(c, this.inputsOf(c), this.state.get(c.id)) || {};
                for (const [pid, v] of Object.entries(out)) {
                    const key = c.id + ":" + pid;
                    if (this.outVals.get(key) !== v) { this.outVals.set(key, v); changed = true; }
                }
            }
            if (!changed) return true;
        }
        this.oscillating = true;
        return false;
    }

    valueAtPin(key) {
        const net = this.netOf.get(key);
        if (!net) return X;
        const v = this.netVal.get(net.id);
        return v === undefined ? X : v;
    }

    tickClocks() {
        let any = false;
        for (const c of this.circuit.components) {
            if (c.type !== "CLOCK") continue;
            const st = this.state.get(c.id);
            st.v = st.v ? 0 : 1;
            any = true;
        }
        if (any) this.settle();
        return any;
    }

    resetState() {
        this.state.clear();
        this.outVals.clear();
        this.netVal.clear();
        this.rebuild();
    }

    // Truth table for the combinational part: inputs = switches/buttons, outputs = LEDs.
    truthTable(maxInputs = 8) {
        const comps = this.circuit.components;
        const byLabel = (a, b) => (a.label || "").localeCompare(b.label || "", "en", { numeric: true }) || a.y - b.y || a.x - b.x;
        const inputs = comps.filter((c) => c.type === "SWITCH" || c.type === "BUTTON").sort(byLabel);
        const outputs = comps.filter((c) => c.type === "LED").sort(byLabel);
        if (!inputs.length || !outputs.length) return { error: "noio", inputs, outputs };
        if (inputs.length > maxInputs) return { error: "toomany", inputs, outputs };
        const saved = inputs.map((c) => c.props.value);
        const savedState = new Map([...this.state].map(([k, v]) => [k, { ...v }]));
        const rows = [];
        const n = inputs.length;
        for (let m = 0; m < 1 << n; m++) {
            inputs.forEach((c, i) => (c.props.value = (m >> (n - 1 - i)) & 1));
            this.settle();
            const ins = inputs.map((c) => c.props.value);
            const outs = outputs.map((c) => this.valueAtPin(c.id + ":in"));
            rows.push({ ins, outs });
        }
        inputs.forEach((c, i) => (c.props.value = saved[i]));
        this.state = savedState;
        this.settle();
        const sequential = comps.some((c) => LIB[c.type] && LIB[c.type].category === "memory");
        return { inputs, outputs, rows, sequential };
    }
}

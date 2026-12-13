// Reading circuits from storage or from a file: everything is checked and
// cleaned, so a damaged, old or hand-edited file can never break the app or
// inject anything into the page.
import { LIB } from "./components.js";

export const CLOCK_RATES = [0.5, 1, 2, 4, 8, 16];
const SAFE_ID = /^[A-Za-z0-9_-]{1,40}$/;
const MAX_PARTS = 5000;
const MAX_WIRES = 20000;

const newId = () => Math.random().toString(36).slice(2, 9);
const num = (v, lo, hi, dflt) => {
    const n = typeof v === "string" && v.trim() !== "" ? Number(v) : v;
    return typeof n === "number" && Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n))) : dflt;
};
const str = (v, max) => (typeof v === "string" ? v : typeof v === "number" && Number.isFinite(v) ? String(v) : "").slice(0, max);

function cleanProps(type, raw) {
    const d = LIB[type];
    const props = { ...d.props };
    const src = raw && typeof raw === "object" ? raw : {};
    for (const spec of d.propSpec || []) {
        if (!(spec.key in src)) continue;
        const v = src[spec.key];
        if (spec.type === "text") props[spec.key] = str(v, 200);
        else {
            const hit = spec.options.find((o) => String(o) === String(v));
            if (hit !== undefined) props[spec.key] = hit;
        }
    }
    // the 0/1 value of switches, buttons and constants
    if ("value" in d.props) props.value = src.value === 1 || src.value === "1" || src.value === true ? 1 : 0;
    return props;
}

export function normalizeCircuit(input) {
    const c = input && typeof input === "object" && !Array.isArray(input) ? input : {};
    const out = { version: 1, components: [], wires: [], clockHz: 1 };
    const hz = Number(c.clockHz);
    if (CLOCK_RATES.includes(hz)) out.clockHz = hz;

    const ids = new Map(); // old id -> new id
    const pinSets = new Map(); // new id -> Set(pin ids)
    for (const x of Array.isArray(c.components) ? c.components : []) {
        if (out.components.length >= MAX_PARTS) break;
        if (!x || typeof x !== "object" || typeof x.type !== "string" || !Object.hasOwn(LIB, x.type)) continue;
        const oldId = str(x.id, 100);
        if (oldId && ids.has(oldId)) continue; // duplicate part id: keep the first
        let id = SAFE_ID.test(oldId) ? oldId : newId();
        while (pinSets.has(id)) id = newId();
        const comp = {
            id,
            type: x.type,
            x: num(x.x, -100000, 100000, 0),
            y: num(x.y, -100000, 100000, 0),
            rot: [0, 90, 180, 270].includes(Number(x.rot)) ? Number(x.rot) : 0,
            props: cleanProps(x.type, x.props),
            label: str(x.label, 24),
        };
        if (oldId) ids.set(oldId, id);
        pinSets.set(id, new Set(LIB[x.type].pins(comp).map((p) => p.id)));
        out.components.push(comp);
    }

    const seen = new Set();
    const end = (k) => {
        if (typeof k !== "string") return null;
        const i = k.lastIndexOf(":");
        if (i <= 0) return null;
        const id = ids.get(k.slice(0, i));
        const pin = k.slice(i + 1);
        return id && pinSets.get(id).has(pin) ? id + ":" + pin : null;
    };
    for (const w of Array.isArray(c.wires) ? c.wires : []) {
        if (out.wires.length >= MAX_WIRES) break;
        if (!w || typeof w !== "object") continue;
        const a = end(w.a), b = end(w.b);
        if (!a || !b || a === b) continue;
        const key = a < b ? a + "|" + b : b + "|" + a;
        if (seen.has(key)) continue;
        seen.add(key);
        const wid = str(w.id, 100);
        const id = SAFE_ID.test(wid) ? wid : newId();
        out.wires.push({ id, a, b });
    }
    const wireIds = new Set();
    for (const w of out.wires) { while (wireIds.has(w.id)) w.id = newId(); wireIds.add(w.id); }
    return out;
}

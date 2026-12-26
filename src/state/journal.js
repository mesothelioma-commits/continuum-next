// v0.99.92 (audit ENG-001): a refused operation leaves the state exactly as it was.
// Handlers often write before they find a problem ("unknown account" after moving the traveller,
// a balance lowered before the memo was refused), and applyOp only caught the error. Rewriting every
// handler to check first is easy to get wrong again, so applyOp runs each one through a recorder: every
// write to the state (set, delete, define) is logged with the value it replaced, and a refusal undoes
// them in reverse. Ops called from inside another op (a happening's steps) share the outer log with a
// savepoint, so a refused step is undone alone and a refused whole is undone whole.

const OP = Object.prototype, AP = Array.prototype;
const plain = v => { if (v === null || typeof v !== 'object') return false; const p = Object.getPrototypeOf(v); return p === OP || p === AP || p === null; };

// One view per object for as long as the object lives, shared by every op: building fresh views for each op
// made a full replay more than twice as slow. A view writes into the log of the op running now (none: it
// just writes).
const proxyOf = new WeakMap(), targetOf = new WeakMap();
let log = null;

// Methods that move many elements of an array at once (trimming a list from the front shifts all of it):
// the array is copied once and the method runs on it directly, instead of one recorded write per element.
const BULK = new Set(['splice', 'shift', 'unshift', 'sort', 'reverse', 'fill', 'copyWithin']);
const WHOLE = Symbol('whole array');
const view = x => (plain(x) ? wrap(x) : x);
function bulk(t, k, p) {
    return function (...args) {
        if (log) log.push([t, WHOLE, true, t.slice()]);
        const r = AP[k].apply(t, args.map(a => raw(a)));
        if (r === t) return p;
        return k === 'splice' ? r.map(view) : view(r);
    };
}

const record = (t, k) => { if (log) log.push([t, k, Object.prototype.hasOwnProperty.call(t, k), t[k]]); };
// What is stored is always the raw object, never a view of it.
function raw(v, seen) {
    if (v === null || typeof v !== 'object') return v;
    const t = targetOf.get(v);
    if (t) return t;
    if (proxyOf.has(v) || !plain(v)) return v;         // state already (it has a view), or not plain data
    seen ??= new Set();
    if (seen.has(v)) return v;
    seen.add(v);
    for (const k of Object.keys(v)) { const x = v[k], r = raw(x, seen); if (r !== x) v[k] = r; }
    return v;
}
const handler = {
    get(t, k, p) {
        if (BULK.has(k) && Array.isArray(t)) return bulk(t, k, p);
        const v = t[k];
        if (v === null || typeof v !== 'object') return v;
        return proxyOf.get(v) ?? (plain(v) ? wrap(v) : v);
    },
    set(t, k, v) { record(t, k); t[k] = raw(v); return true; },
    deleteProperty(t, k) { if (Object.prototype.hasOwnProperty.call(t, k)) { record(t, k); delete t[k]; } return true; },
    defineProperty(t, k, d) { record(t, k); return Reflect.defineProperty(t, k, 'value' in d ? { ...d, value: raw(d.value) } : d); },
};
/** The object behind a view (for code that only reads a lot and returns no state). */
export const rawOf = v => (v !== null && typeof v === 'object' && targetOf.get(v)) || v;

function wrap(o) {
    let p = proxyOf.get(o);
    if (!p) { p = new Proxy(o, handler); proxyOf.set(o, p); targetOf.set(p, o); }
    return p;
}

/**
 * Run `fn(view)` on a recorded view of `s`. If it throws, every write it made is undone and the error is
 * thrown on. Returns fn's result (raw, never a view).
 */
export function guarded(s, fn) {
    if (log) {
        // Inside another op: the same log, undone back to here on failure.
        const mark = log.length;
        try { return raw(fn(targetOf.has(s) ? s : wrap(s))); }
        catch (e) { undo(log, mark); throw e; }
    }
    log = [];
    // structuredClone cannot copy a view: while an op runs it is handed the raw objects.
    const sc = globalThis.structuredClone;
    if (sc) globalThis.structuredClone = (v, o) => sc(raw(v), o);
    try { return raw(fn(wrap(s))); }
    catch (e) { undo(log, 0); throw e; }
    finally { log = null; if (sc) globalThis.structuredClone = sc; }
}

function undo(log, mark) {
    for (let i = log.length - 1; i >= mark; i--) {
        const [t, k, had, old] = log[i];
        if (k === WHOLE) t.splice(0, t.length, ...old);
        else if (had) t[k] = old; else delete t[k];
    }
    log.length = mark;
}

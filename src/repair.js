// Reply repair (v0.97): swap the exact wrong words of a continuity slip for the true ones (pure: text in, text out).

const MAX_FIXES = 3;

/**
 * Applies the tracker's slips that carry `find` (the exact wrong words in the reply) and `fix` (the
 * words that make it true). Only short, exact, unambiguous matches change, so a sloppy suggestion
 * leaves the reply as it was instead of mangling it.
 * @returns {{ text: string, done: {find: string, fix: string}[], skipped: {find: string, why: string}[] }}
 */
export function repairReply(text, slips) {
    let out = String(text ?? '');
    const done = [], skipped = [];
    for (const s of slips ?? []) {
        const find = typeof s?.find === 'string' ? s.find : '';
        const fix = typeof s?.fix === 'string' ? s.fix : null;
        if (!find || fix == null) continue;
        if (done.length >= MAX_FIXES) { skipped.push({ find, why: 'more than three fixes in one reply' }); continue; }
        if (find.trim().length < 3 || find.length > 200 || fix.length > 240) { skipped.push({ find, why: 'too short or too long to swap safely' }); continue; }
        if (find === fix) continue;
        const first = out.indexOf(find);
        if (first < 0) { skipped.push({ find, why: 'not in the reply word for word' }); continue; }
        if (out.indexOf(find, first + 1) >= 0) { skipped.push({ find, why: 'appears more than once' }); continue; }
        out = out.slice(0, first) + fix + out.slice(first + find.length);
        done.push({ find, fix });
    }
    // A removal can leave a doubled space or a space before punctuation.
    if (done.some(d => !d.fix.trim())) out = out.replace(/ {2,}/g, ' ').replace(/ ([,.!?])/g, '$1');
    return { text: out, done, skipped };
}

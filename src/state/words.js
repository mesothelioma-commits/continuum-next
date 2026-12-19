// Significant words of a text, shared by relevance scoring and duplicate checks. A leaf module.

export const STOP = new Set('that this with from they them their there then than have been were what when where which while would could should about after again also before being both down each into just like more most much only other over same some such very will your yours mine ours here back said says says even still well want need know think looks look going really little right make made take took give gave come came feel felt down away onto upon'.split(' '));
export const stem = w => (w.length > 4 && w.endsWith('s') ? w.slice(0, -1) : w);

/** Significant words of a text (lowercase, 4+ letters, no stopwords, light plural folding). */
export function sigWords(text) {
    return new Set((String(text ?? '').toLowerCase().match(/[\p{L}\p{N}']+/gu) || []).map(w => w.replace(/'s$/, '')).filter(w => w.length >= 4 && !STOP.has(w)).map(stem));
}

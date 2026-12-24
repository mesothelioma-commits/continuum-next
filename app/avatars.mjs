// Tells a real picture from SillyTavern's "?" silhouette placeholder, so the app shows an initial instead.
import { inflateSync } from 'node:zlib';
import { createHash } from 'node:crypto';

const seen = new Map();

/**
 * A placeholder is flat: nearly every pixel is one of two colours (a black silhouette on a plain
 * background). SillyTavern re-saves its default avatars into cards and personas, so the bytes never
 * match its own files; the flatness does. No photo or drawing comes close. Only PNG is read; anything
 * else counts as a real picture.
 */
export function isPlaceholderPicture(buf) {
    if (!buf?.length) return true;
    const key = createHash('sha1').update(buf).digest('hex');
    if (!seen.has(key)) {
        let flat = false;
        try { flat = flatness(Buffer.from(buf)) >= 0.97; } catch { flat = false; }
        if (seen.size > 200) seen.clear();
        seen.set(key, flat);
    }
    return seen.get(key);
}

/** The share of sampled pixels in the two commonest (coarse) colours of a PNG. */
export function flatness(b) {
    if (b.readUInt32BE(0) !== 0x89504e47) throw new Error('not a PNG');
    let o = 8, ihdr = null;
    const idat = [];
    while (o + 8 <= b.length) {
        const n = b.readUInt32BE(o), t = b.toString('latin1', o + 4, o + 8);
        if (t === 'IHDR') ihdr = b.subarray(o + 8, o + 8 + n);
        else if (t === 'IDAT') idat.push(b.subarray(o + 8, o + 8 + n));
        else if (t === 'IEND') break;
        o += 12 + n;
    }
    const w = ihdr.readUInt32BE(0), h = ihdr.readUInt32BE(4), depth = ihdr[8], ct = ihdr[9], inter = ihdr[12];
    const ch = { 0: 1, 2: 3, 4: 2, 6: 4 }[ct];
    if (depth !== 8 || !ch || inter) throw new Error('unsupported PNG');
    const raw = inflateSync(Buffer.concat(idat)), stride = w * ch;
    let prev = Buffer.alloc(stride), cur = Buffer.alloc(stride);
    const counts = new Map();
    let total = 0;
    for (let y = 0; y < h; y++) {
        const f = raw[y * (stride + 1)], line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
        for (let x = 0; x < stride; x++) {
            const a = x >= ch ? cur[x - ch] : 0, up = prev[x], c = x >= ch ? prev[x - ch] : 0;
            let v = line[x];
            if (f === 1) v += a;
            else if (f === 2) v += up;
            else if (f === 3) v += (a + up) >> 1;
            else if (f === 4) { const p = a + up - c, pa = Math.abs(p - a), pb = Math.abs(p - up), pc = Math.abs(p - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? up : c; }
            cur[x] = v & 255;
        }
        if (y % 4 === 0) for (let x = 0; x < w; x += 4) {
            const i = x * ch, g = ch < 3;
            const k = g ? cur[i] >> 4 : ((cur[i] >> 4) << 8) | ((cur[i + 1] >> 4) << 4) | (cur[i + 2] >> 4);
            counts.set(k, (counts.get(k) ?? 0) + 1);
            total++;
        }
        [prev, cur] = [cur, prev];
    }
    const top = [...counts.values()].sort((p, q) => q - p);
    return total ? ((top[0] ?? 0) + (top[1] ?? 0)) / total : 1;
}

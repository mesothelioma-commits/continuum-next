// v0.99.91: being at an appointment's place around its time means it is happening. A story played a
// whole piercing appointment at the atelier, but the tracker never marked it done, and for eight
// weeks the notes said it "still has not happened". Only a named venue counts (a shop, studio,
// clinic …): never a home, building, district or city, so "Landlord: home posts" stays open at home.
import { diffMinutes } from '../clock.js';
import { playerId } from './model.js';

const WIDE = new Set(['room', '', 'apartment', 'building', 'estate', 'district', 'city', 'hotel', 'parking', 'transit', 'outdoor', 'park']);
const EARLY = 90, LATE = 6 * 60;

/** The venue the player is at: the place itself, or the venue a room belongs to. Null when none. */
function venueHere(s) {
    const pid = playerId(s);
    let p = pid ? s.characters[pid]?.location : null;
    for (let n = 0; p && n < 4; n++, p = s.places?.[p]?.parent) {
        const pl = s.places?.[p];
        if (!pl) return null;
        if (!WIDE.has(pl.kind ?? '')) return pl;
        if (pl.kind !== 'room' && pl.kind !== '') return null; // a home or a district: no venue
    }
    return null;
}

const plain = t => String(t ?? '').toLowerCase().replace(/^the\s+/, '').replace(/[’']/g, "'").trim();

/** After each step: open appointments at this venue, from 90 min before to 6 h after, are done. Returns their ids. */
export function arrivalPass(s) {
    const v = venueHere(s);
    const name = plain(v?.name);
    if (!v || name.length < 4) return [];
    const done = [];
    for (const e of Object.values(s.schedule ?? {})) {
        if (!['pending', 'due'].includes(e.status)) continue;
        const after = diffMinutes(e.at, s.clock.now);
        if (after < -EARLY || after > LATE) continue;
        if (!plain(e.title).includes(name)) continue;
        e.status = 'done';
        e.doneBy = 'arrival';
        done.push(e.id);
    }
    return done;
}

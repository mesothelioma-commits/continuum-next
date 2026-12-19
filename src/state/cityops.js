// The city.event op (kept apart from world.js so ops.js can load it without an import cycle).
import { lookup } from './model.js';

const CITY_LOG_MAX = 300;

export const WORLD_OPS = {
    /** A noticeable public happening in the city: a closure, an opening, a fire, a festival. */
    'city.event'(s, op, ctx) {
        const text = String(op.text ?? '').trim().slice(0, 300);
        if (!text) throw new Error('text is required');
        s.city ??= { log: [] };
        const pid = op.place ? lookup(s.places ?? {}, op.place) : null;
        const p = pid ? s.places[pid] : null;
        const at = ctx?.src === 'world' && op.at ? op.at : s.clock.now;
        if (s.city.log.some(x => x.text === text && x.at === at)) return;
        s.city.log.push({ at, text, ...(p ? { place: p.id } : {}), ...(ctx?.src === 'world' ? { from: op.from || 'another story' } : {}) });
        if (s.city.log.length > CITY_LOG_MAX) s.city.log.splice(0, s.city.log.length - CITY_LOG_MAX);
    },
};
export const WORLD_MODEL_OPS = ['city.event'];

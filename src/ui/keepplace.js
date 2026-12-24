// Keeps your place in SillyTavern's chat when the phone turns: the chat box keeps its pixel offset, but the text
// reflows to the new width, so that offset lands on another message. Remembers what you were reading (or that you
// were at the bottom) and puts it back once the new width has settled. Continuum's own page does the same in app.js.

/** Where you are: at the bottom, or which message is at the top and how far into it (a fraction of its height). */
export function placeOf(items, { atBottom }) {
    if (atBottom) return { bottom: true };
    const top = items.find(x => x.bottom > 0);
    return top ? { bottom: false, key: top.key, frac: top.height ? top.top / top.height : 0 } : { bottom: true };
}

/** How far to scroll by so that message sits where it did, given where it is now. */
export function shiftFor(place, rect) {
    return rect.top - place.frac * rect.height;
}

/** Attach to SillyTavern's chat box. Safe to call more than once. */
export function keepPlace(doc = document, win = window) {
    if (win.__cnKeepPlace) return;
    win.__cnKeepPlace = true;
    const chat = () => doc.getElementById('chat');
    let width = win.innerWidth, place = { bottom: true }, pending = false, timer = null;
    const note = () => {
        const box = chat();
        if (!box || win.innerWidth !== width) return; // mid-turn: these scrolls come from the reflow, not from you
        const view = box.getBoundingClientRect();
        const items = [...box.querySelectorAll('.mes[mesid]')].map(el => {
            const r = el.getBoundingClientRect();
            return { key: el.getAttribute('mesid'), top: r.top - view.top, bottom: r.bottom - view.top, height: r.height };
        });
        if (items.length) place = placeOf(items, { atBottom: box.scrollTop + box.clientHeight >= box.scrollHeight - 80 });
    };
    const restore = () => {
        const box = chat();
        if (!box) return;
        if (place.bottom) { box.scrollTop = box.scrollHeight; return; }
        const el = box.querySelector(`.mes[mesid="${place.key}"]`);
        if (!el) return;
        const r = el.getBoundingClientRect(), view = box.getBoundingClientRect();
        box.scrollTop += shiftFor(place, { top: r.top - view.top, height: r.height });
    };
    // Scroll events don't bubble: listen while capturing, so a chat box SillyTavern rebuilds is still heard.
    doc.addEventListener('scroll', e => {
        if (e.target !== chat() || pending) return;
        pending = true;
        win.requestAnimationFrame(() => { pending = false; note(); });
    }, { capture: true, passive: true });
    const turned = () => {
        if (win.innerWidth === width) return; // the keyboard or the address bar, not a turn
        clearTimeout(timer);
        win.requestAnimationFrame(restore);
        // Phones report the final size late; settle once more, then accept the new width.
        timer = setTimeout(() => { restore(); width = win.innerWidth; note(); }, 350);
    };
    win.addEventListener('resize', turned);
    win.addEventListener('orientationchange', () => setTimeout(turned, 50));
}

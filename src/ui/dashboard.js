// The dashboard overlay: a full-screen window over SillyTavern with the story's tiles
// (time and place, countdown, objective, the main character, latest message, studio, actions).
// It reads state through src/dashboard.js and changes the story only through existing paths
// (campaign actions go into the message box; the fan desk and the side panel open as usual).

import * as store from '../store.js';
import { formatClock, toMs } from '../clock.js';
import { library } from '../library.js';
import { TILES, extraPages, readyToPost, channelModel, bondModel, columns, dollars, latestModel, metersModel, moneyModel, moveOps, needsModel, payOps, sendTextOps, textsModel, mediaModel, portraitPeople, priceOps, undecidedPriceOps, recordMediaOps, sendMediaOps, copyMediaOps, uploadMediaOps, deleteMediaOps, shootsModel, shootDraft, draftLength, conceptChoices, applyConcept, shootPlanOps, pitchLine, editModel, editOps, postModel, postOps, recentModel, toCents, todayModel, layoutFor, moveTile, nextModel, objectiveModel, portraitModel, sceneModel, studioModel, tileOrder, toggleTile } from '../dashboard.js';
import { addAction } from './actionbar.js';
import { faceFor, framePrompts, generateFrame, generatePrompt, liveStills, mediaArt, mediaFrames, promptsFor, storyboardFrames } from '../shots.js';
import { appendLine } from '../actions.js';
import { tubeModel } from '../state/tube.js';
import { marketingModel } from '../state/marketing.js';
import { liveModel } from '../state/live.js';
import { fanCount, mountDesk, unmountDesk } from './fandesk.js';
import { toggle as togglePanel } from './panel.js';

let root = null;
let view = 'home'; // home, chat and more (phone screens), money, fans, texts, media, shoots, tube, marketing or edit
let draft = null;  // the shoot being planned in the full planner (v0.62)
let shootOpen = null; // a wrapped shoot opened: { id, tab: 'takes' | 'edit' | 'post' }
const ef = { by: null, thumb: null, outlet: '', access: 'ppv', price: '', title: '' }; // edit and post choices
const form = { pay: null, payAccount: '', payAmount: '', from: '', to: '', moveAmount: '', thread: null, textTo: '', textBody: '', waitWho: '', waitFrom: '', waitAbout: '', mOpen: null, mAct: null, mKind: 'photo', mTitle: '', mShows: '', mOn: '', mPurpose: 'private', mTo: '', mVia: 'text', mCaption: '', mDest: '', mFrom: '', mMove: '', mSite: '', mPublic: '', pVideo: '', pSub: '', tubeSite: '', tubeQ: '', tubeShown: '', tubePage: 0, liveSite: '', liveTitle: '', mktSite: '', mktRelease: '', mktPick: {}, mktHandle: {}, mShots: null, error: {}, busy: false };
let layout = 'front';

const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = c => `$${(Math.abs(c) / 100).toLocaleString('en-US', { minimumFractionDigits: Math.abs(c) % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
// Picture paths are checked by the campaign check (file names and folder paths only); escaped again here.
const bg = (src, shade, y = null) => (src ? ` style="background-image:${shade},url('${esc(src)}')${y != null ? `;background-position:center ${y}%` : ''}"` : '');

const ICON = {
    home: '<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
    chat: '<path d="M4 5h16v11H9l-5 4z"/>',
    fans: '<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/>',
    swap: '<path d="M7 7h13l-3-3M17 17H4l3 3"/>',
    camera: '<path d="M4 7h3l2-3h6l2 3h3a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1z"/><circle cx="12" cy="13" r="4"/>',
    phone: '<path d="M8 2h8a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2zM11 18h2"/>',
    panel: '<path d="M4 4h16v16H4zM14 4v16"/>',
    edit: '<path d="M4 20h4L19 9l-4-4L4 16zM14 6l4 4"/>',
    close: '<path d="M6 6l12 12M18 6L6 18"/>',
    more: '<circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/>',
    up: '<path d="M6 15l6-6 6 6"/>',
    down: '<path d="M6 9l6 6 6-6"/>',
    money: '<path d="M3 7h18v10H3zM7 12h.01M17 12h.01"/><circle cx="12" cy="12" r="2.5"/>',
    back: '<path d="M15 6l-6 6 6 6"/>',
    check: '<path d="M5 12l5 5 9-10"/>',
    clap: '<path d="M4 10h16v10H4zM4 10l2-5 14 0-2 5M9 5l-2 5M14 5l-2 5"/>',
    trash: '<path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13"/>',
    rain: '<path d="M7 16a4 4 0 0 1 .5-8A5.5 5.5 0 0 1 18 9a3.5 3.5 0 0 1 0 7zM9 19l-1 2M13 19l-1 2M17 19l-1 2"/>',
};
const icon = (n, size = 22) => `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICON[n]}</svg>`;

// Kept here rather than in style.css: the module path carries the version, so a phone with an
// old stylesheet still gets these. Sized from the screen and painted in solid colors: SillyTavern's
// <html> has a transform and is 0 px tall, so "inset: 0" would collapse the window.
const CSS = `
.cn-dash { position: fixed; top: 0; left: 0; width: 100vw; height: 100vh; height: 100dvh; z-index: 29990; /* the fan desk (30000) opens on top */ display: flex; flex-direction: column;
  background: #120E10; color: #FFF4E4; font-family: Inter, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif; font-size: 15px; line-height: 1.4;
  isolation: isolate; overscroll-behavior: contain; -webkit-tap-highlight-color: transparent; }
.cn-dash[hidden] { display: none; }
.cn-dash * { box-sizing: border-box; }
.cn-dash button { font: inherit; color: inherit; cursor: pointer; }
.cn-dash, .cn-dash * { font-style: normal; }
.cn-dash button:focus-visible { outline: 2px solid #FFE0A5; outline-offset: 3px; }
.cn-dash-head { display: flex; align-items: center; gap: 10px; padding: 10px 14px; padding-top: max(10px, env(safe-area-inset-top)); }
.cn-dash-brand { flex: 1; min-width: 0; }
.cn-dash-brand b { display: block; font-size: 11px; letter-spacing: .22em; color: #F8CF88; font-weight: 800; }
.cn-dash-brand span { display: block; font-size: 13px; color: #CDBFAE; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.cn-dash-iconbtn { width: 44px; height: 44px; border-radius: 22px; border: 1px solid #3A3134; background: #1A1517; display: grid; place-items: center; }
.cn-dash-iconbtn.on { border-color: #F8CF88; color: #F8CF88; }
.cn-dash-tabs { display: flex; gap: 6px; }
.cn-dash-tab { height: 40px; padding: 0 14px; border-radius: 20px; border: 1px solid #3A3134; background: #1A1517; display: flex; align-items: center; gap: 8px; font-weight: 600; font-size: 14px; }
.cn-dash-body { flex: 1; min-height: 0; overflow-y: auto; -webkit-overflow-scrolling: touch; padding: 4px 14px 16px; }
.cn-dash-col { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
.cn-dash-grid { display: grid; gap: 14px; height: 100%; }
.cn-dash-open .cn-dash-grid { grid-template-columns: minmax(0, 1fr) minmax(0, 1.25fr) minmax(0, 1fr); }
.cn-dash-desk .cn-dash-grid { grid-template-columns: 300px minmax(0, 1fr) 340px; }
.cn-dash-grid > .cn-dash-col { overflow-y: auto; }
.cn-tile { flex-shrink: 0; position: relative; border-radius: 22px; border: 1px solid #3A3134; background: #1A1517; padding: 14px 16px; overflow: hidden;
  background-size: cover; background-position: center; box-shadow: 0 10px 24px -16px #000; }
button.cn-tile { text-align: left; width: 100%; display: block; }
.cn-tile:active { filter: brightness(.94); }
.cn-kicker { font-size: 11px; font-weight: 800; letter-spacing: .16em; text-transform: uppercase; color: #F8CF88; }
.cn-dmuted { color: #CDBFAE; font-size: 13px; }
.cn-scene { min-height: 168px; display: flex; flex-direction: column; justify-content: flex-end; background-color: #101720; background-position: 70% center; }
.cn-scene-time { font-size: 46px; font-weight: 800; letter-spacing: -.02em; line-height: 1; text-shadow: 0 2px 12px #0008; }
.cn-scene-date { font-size: 14px; font-weight: 600; margin-top: 6px; }
.cn-scene-where { display: flex; align-items: center; gap: 6px; font-size: 13px; color: #E8DCCB; margin-top: 2px; }
.cn-next { display: flex; align-items: center; gap: 14px; }
.cn-next-big { min-width: 78px; text-align: center; border-radius: 16px; background: #262022; border: 1px solid #3A3134; padding: 8px 6px; }
.cn-next-big b { display: block; font-size: 28px; line-height: 1; color: #FFE3AE; }
.cn-next-big small { font-size: 11px; color: #CDBFAE; text-transform: uppercase; letter-spacing: .12em; }
.cn-next-title { font-weight: 700; font-size: 15px; }
.cn-obj { background: #2A1119; border-color: #6E2B40; }
.cn-obj-title { font-size: 19px; font-weight: 800; margin: 4px 0 2px; }
.cn-bar { height: 10px; border-radius: 5px; background: #1A0B10; border: 1px solid #5A2434; margin: 10px 0 8px; overflow: hidden; }
.cn-bar i { display: block; height: 100%; border-radius: 5px; background: #F8CF88; }
.cn-obj.late .cn-bar i { background: #E2675A; }
.cn-portrait { min-height: 300px; display: flex; flex-direction: column; justify-content: flex-end; background-position: center 16%; background-color: #231A1C; }
.cn-dash-front .cn-portrait { min-height: 250px; }
.cn-portrait-name { font-size: 24px; font-weight: 800; }
.cn-pill { display: inline-block; padding: 3px 10px; border-radius: 12px; font-size: 12px; font-weight: 700; background: #F8CF8826; color: #FFE3AE; border: 1px solid #F8CF8855; margin: 4px 6px 0 0; }
.cn-chat-who { font-weight: 700; color: #FFE3AE; }
.cn-chat-text { margin: 6px 0 12px; color: #EFE3D2; }
.cn-dash .cn-gold { display: inline-flex; align-items: center; justify-content: center; gap: 8px; min-height: 44px; padding: 0 18px; border-radius: 22px; font-weight: 700; color: #241605; background: #F8CF88;
  background-image: linear-gradient(180deg, #FFE3AE 0%, #F8CF88 45%, #D6A25A 100%); border: 1px solid #FFE0A5; box-shadow: inset 0 1px 0 #FFF4DA, 0 6px 16px -6px #F8CF8888; }
.cn-dash .cn-gold:active { filter: brightness(.92); }
.cn-ghost { min-height: 44px; padding: 0 16px; border-radius: 22px; font-weight: 600; background: #262022; border: 1px solid #3A3134; }
.cn-acts { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; }
.cn-acts .cn-ghost { padding: 0 14px; }
.cn-studio { min-height: 150px; background-color: #2A1119; border-color: #6E2B40; background-position: right center; display: flex; flex-direction: column; justify-content: space-between; gap: 10px; }
.cn-studio-name { font-size: 22px; font-weight: 800; }
.cn-badge { display: inline-block; min-width: 22px; padding: 1px 7px; border-radius: 11px; background: #E8A0B4; color: #1A0B10; font-weight: 800; font-size: 12px; text-align: center; }
.cn-chatcol { display: flex; flex-direction: column; border-radius: 22px; border: 1px solid #3A3134; background: #1A1517; padding: 18px; min-height: 0; }
.cn-chatlog { flex: 1; min-height: 0; overflow-y: auto; margin: 8px 0 12px; display: flex; flex-direction: column; gap: 10px; }
.cn-msg { padding: 10px 14px; border-radius: 16px; background: #262022; font-size: 15px; line-height: 1.55; color: #EFE3D2; max-width: 88%; }
.cn-msg.me { align-self: flex-end; background: #3A2A1E; }
.cn-msg b { display: block; font-size: 12px; color: #FFE3AE; margin-bottom: 2px; }
.cn-dash-nav { display: flex; justify-content: space-around; gap: 4px; margin: 0 12px; margin-bottom: max(10px, env(safe-area-inset-bottom)); padding: 6px; border-radius: 30px; background: #1A1517; border: 1px solid #3A3134; }
.cn-navb { flex: 1; min-height: 52px; border: none; background: none; border-radius: 24px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px; font-size: 11px; font-weight: 600; color: #CDBFAE; }
.cn-navb.on { background: #F8CF88; color: #241605; }
button.cn-more-b { display: flex; align-items: center; gap: 14px; min-height: 56px; padding: 12px 18px; font-size: 17px; font-weight: 600; color: #FFF4E4; text-align: left; cursor: pointer; }
.cn-edit-row { display: flex; align-items: center; gap: 8px; padding: 10px 12px; border-radius: 16px; background: #1A1517; border: 1px solid #3A3134; }
.cn-edit-row.off { opacity: .55; }
.cn-edit-row label { flex: 1; display: flex; align-items: center; gap: 12px; min-height: 44px; cursor: pointer; }
.cn-edit-row input { width: 22px; height: 22px; accent-color: #F8CF88; }
.cn-edit-row .cn-dash-iconbtn:disabled { opacity: .3; cursor: default; }
.cn-empty { padding: 30px 10px; text-align: center; color: #CDBFAE; }

.cn-dash-tab.on { background: #F8CF88; color: #241605; border-color: #FFE0A5; }
.cn-big { font-size: 26px; font-weight: 800; margin: 2px 0; } .cn-big small { font-size: 13px; font-weight: 600; color: #CDBFAE; }
.cn-sub { font-size: 12px; font-weight: 700; color: #CDBFAE; margin: 12px 0 4px; text-transform: uppercase; letter-spacing: .1em; }
.cn-list { list-style: none; margin: 6px 0 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.cn-list li { display: flex; gap: 10px; align-items: baseline; }
.cn-when { flex: 0 0 auto; min-width: 64px; font-weight: 700; color: #FFE3AE; font-size: 13px; }
.cn-done > span:last-child { color: #A99C8C; }
.cn-dtag { display: inline-flex; align-items: center; gap: 3px; padding: 1px 8px; border-radius: 10px; font-size: 11px; font-weight: 700; border: 1px solid #4A3F42; color: #CDBFAE; vertical-align: 1px; }
.cn-dtag.ok { border-color: #4F7A5E; color: #9FD8B0; } .cn-dtag.bad { border-color: #8A3A3A; color: #FFB0A8; } .cn-dtag.warn { border-color: #8A6A2E; color: #FFD58A; }
.cn-meters { display: flex; flex-direction: column; gap: 8px; margin-top: 8px; }
.cn-dmeter { display: grid; grid-template-columns: 92px 1fr 30px; gap: 4px 10px; align-items: center; font-size: 13px; }
.cn-dmeter b { text-align: right; font-size: 13px; } .cn-dmeter em { grid-column: 2 / 4; font-size: 12px; color: #CDBFAE; margin-top: -4px; }
.cn-bar.thin { height: 8px; margin: 0; border-color: #3A3134; background: #262022; }
.cn-money { display: grid; gap: 14px; grid-template-columns: minmax(0, 1fr); max-width: 1100px; margin: 0 auto; }
.cn-dash-open .cn-money, .cn-dash-desk .cn-money { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); align-items: start; }
.cn-drow { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 8px 0; border-bottom: 1px solid #2E2629; }
.cn-drow:last-child { border-bottom: none; } .cn-drow > span { flex: 1; min-width: 0; }
.cn-debt { border-bottom: 1px solid #2E2629; } .cn-debt:last-child { border-bottom: none; } .cn-debt .cn-drow { border: none; }
.cn-dform { display: flex; flex-wrap: wrap; gap: 10px; align-items: flex-end; padding: 6px 0 10px; }
.cn-dform label { display: flex; flex-direction: column; gap: 4px; font-size: 12px; font-weight: 700; color: #CDBFAE; flex: 1 1 140px; }
.cn-dash .cn-dform select, .cn-dash .cn-dform input { height: 44px; padding: 0 12px; border-radius: 12px; border: 1px solid #4A3F42; background: #262022; color: #FFF4E4; font: inherit; font-size: 16px; width: 100%; margin: 0; }
.cn-dash .cn-dform select:focus, .cn-dash .cn-dform input:focus { outline: 2px solid #FFE0A5; outline-offset: 1px; }
.cn-err { flex-basis: 100%; color: #FF9F8F; font-size: 13px; font-weight: 600; }
.cn-neg { color: #FF9F8F; } .cn-pos { color: #9FD8B0; }
.cn-note { font-size: 12px; padding: 0 4px; }

.cn-chatslot { display: flex; min-height: 0; min-width: 0; border-radius: 22px; border: 1px solid #3A3134; background: #1A1517; overflow: hidden; }
.cn-dash-grid > .cn-chatslot { height: 100%; }
.cn-dash.cn-chatmode .cn-dash-body { display: flex; overflow: hidden; padding: 0 6px 6px; }
.cn-dash.cn-chatmode .cn-chatslot { flex: 1; border-radius: 18px; }
.cn-dash.cn-chatmode .cn-dash-body > * { flex: 1; min-width: 0; }
#sheld.cn-hosted { position: relative !important; top: auto !important; left: auto !important; right: auto !important; bottom: auto !important; transform: none !important;
  width: 100% !important; max-width: 100% !important; height: 100% !important; max-height: 100% !important; min-height: 0 !important; margin: 0 !important; z-index: auto !important; resize: none !important; flex: 1; }
#sheld.cn-hosted #cn-actionbar .cn-act-dash { display: none; }

.cn-stats { display: flex; gap: 8px; }
.cn-stats > div { flex: 1; min-width: 0; padding: 8px 10px; border-radius: 14px; background: #1A0B10cc; border: 1px solid #5A2434; }
.cn-stats b { display: block; font-size: 18px; } .cn-stats span { font-size: 11px; color: #CDBFAE; text-transform: uppercase; letter-spacing: .08em; }
.cn-rec { display: inline-flex; align-items: center; gap: 6px; margin-top: 6px; padding: 2px 10px; border-radius: 10px; background: #5A1020; color: #FFD0D8; font-size: 12px; font-weight: 700; }
.cn-rec i { width: 8px; height: 8px; border-radius: 50%; background: #FF4D6A; }
.cn-waiting { font-size: 13px; font-weight: 700; color: #FFD58A; }
.cn-fans-col { display: flex; flex-direction: column; gap: 10px; min-height: 0; min-width: 0; flex: 1; height: 100%; }
.cn-fans-top .cn-studio { min-height: 0; }
/* v0.94.4: on a phone the studio card took the screen and the desk got the sliver left over, its list
   scrolling inside a few lines. There the page scrolls instead, and the desk is a full screen tall. */
.cn-dash-front.cn-chatmode[data-view*=":fans:"] .cn-dash-body { display: block; overflow-y: auto; padding: 4px 6px 6px; }
.cn-dash-front[data-view*=":fans:"] .cn-fans-col { height: auto; flex: none; }
.cn-dash-front[data-view*=":fans:"] .cn-fans-col > .cn-fandesk.cn-fd-embedded { flex: none !important; height: var(--cn-desk-h, 78vh) !important; }
.cn-dash-front .cn-fans-top .cn-stats, .cn-dash-front .cn-fans-top .cn-dmuted { display: none; }
.cn-dash .cn-fans-grid { grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr); }

.cn-needs { border-color: #8A6A2E; }
.cn-needs.urgent { border-color: #A3434A; background: linear-gradient(180deg, #2A1216, #1A1517); }
.cn-needlist { list-style: none; margin: 4px 0 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.cn-dash .cn-need { display: flex; align-items: center; gap: 10px; width: 100%; min-height: 48px; padding: 8px 12px; border-radius: 14px; border: 1px solid #3A3134; background: #241D20; text-align: left; cursor: pointer; }
.cn-dash .cn-need:hover, .cn-dash .cn-need:focus-visible { border-color: #F8CF88; }
.cn-need-dot { flex: none; width: 10px; height: 10px; border-radius: 50%; background: #FFD58A; }
.cn-need.urgent .cn-need-dot { background: #FF6B6B; box-shadow: 0 0 0 3px #FF6B6B33; }
.cn-need-text { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.cn-need-text b { font-size: 15px; } .cn-need-text .cn-dmuted { font-size: 13px; }
.cn-need-go { flex: none; font-size: 12px; font-weight: 700; color: #F8CF88; white-space: nowrap; }

.cn-dash .cn-input { width: 100%; min-height: 44px; padding: 10px 12px; border-radius: 12px; border: 1px solid #4A3F42; background: #262022; color: #FFF4E4; font: inherit; font-size: 16px; margin: 0; box-sizing: border-box; resize: vertical; }
.cn-dash .cn-input:focus { outline: 2px solid #FFE0A5; outline-offset: 1px; }
.cn-flabel { display: flex; flex-direction: column; gap: 4px; font-size: 12px; font-weight: 700; color: #CDBFAE; }
.cn-dash .cn-thread { display: flex; flex-direction: column; gap: 2px; width: 100%; min-height: 48px; padding: 8px 12px; border-radius: 14px; border: 1px solid #3A3134; background: #241D20; text-align: left; cursor: pointer; }
.cn-dash .cn-thread:hover, .cn-dash .cn-thread:focus-visible { border-color: #F8CF88; }
.cn-thread-top { display: flex; justify-content: space-between; gap: 8px; }
.cn-thread-last { font-size: 14px; color: #CDBFAE; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cn-thread-last.unread { color: #FFF4E4; font-weight: 700; }
.cn-unread-dot { display: inline-block; width: 8px; height: 8px; border-radius: 50%; background: #FF6B6B; margin-right: 6px; vertical-align: middle; }
.cn-texts { gap: 10px; }
.cn-phone { min-height: 0; }
.cn-phone-head { display: flex; align-items: center; gap: 10px; }
.cn-phone-head b { font-size: 18px; }
.cn-bubbles { display: flex; flex-direction: column; gap: 6px; max-height: 50vh; overflow-y: auto; padding: 4px 2px; }
.cn-bubble { align-self: flex-start; max-width: 82%; padding: 8px 12px; border-radius: 16px 16px 16px 4px; background: #2E2629; border: 1px solid #3A3134; white-space: pre-wrap; overflow-wrap: anywhere; }
.cn-bubble.me { align-self: flex-end; border-radius: 16px 16px 4px 16px; background: #5A4320; border-color: #8A6A2E; }
.cn-bubble span { display: block; font-size: 11px; color: #CDBFAE; margin-top: 2px; text-align: right; }
.cn-day { align-self: center; font-size: 12px; color: #CDBFAE; margin: 6px 0 2px; }
.cn-compose { display: flex; gap: 8px; align-items: flex-end; }
.cn-compose .cn-input { flex: 1; }
.cn-addwait summary { cursor: pointer; color: #F8CF88; font-weight: 700; min-height: 44px; display: flex; align-items: center; }
.cn-addwait[open] { display: flex; flex-direction: column; gap: 8px; }
.cn-media { display: flex; flex-direction: column; gap: 8px; }
.cn-mcard { border: 1px solid #3A3134; border-radius: 14px; background: #241D20; }
.cn-mcard.open { border-color: #8A6A2E; }
.cn-dash .cn-mhead { display: grid; grid-template-columns: 36px 1fr; gap: 10px; align-items: center; width: 100%; min-height: 56px; padding: 8px 12px; background: none; border: 0; text-align: left; cursor: pointer; color: inherit; font: inherit; }
.cn-mhead:focus-visible { outline: 2px solid #FFE0A5; border-radius: 14px; }
.cn-mkind { display: grid; place-items: center; width: 36px; height: 36px; border-radius: 10px; background: #3A2E22; color: #F8CF88; }
.cn-mtitle { display: block; font-weight: 700; overflow-wrap: anywhere; }
.cn-mbody { display: flex; flex-direction: column; gap: 8px; padding: 0 12px 12px; }
.cn-mfacts { display: grid; grid-template-columns: max-content 1fr; gap: 4px 12px; font-size: 14px; margin: 0; }
.cn-mfacts dt { color: #CDBFAE; }
.cn-mfacts dd { margin: 0; }
.cn-copies { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.cn-copies li { display: flex; justify-content: space-between; align-items: center; gap: 8px; padding: 6px 10px; border-radius: 10px; background: #2E2629; }
.cn-tag { font-size: 11px; font-weight: 700; padding: 2px 6px; border-radius: 6px; background: #3A3134; color: #CDBFAE; margin-left: 6px; }
.cn-tag.outside { background: #3B2A4A; color: #E2CCFF; }
.cn-tag.resident { background: #22384A; color: #CDE7FF; }
.cn-tag.online { background: #4A2A22; color: #FFD2C2; }
.cn-mactions { display: flex; flex-wrap: wrap; gap: 6px; }
.cn-mactions .on { border-color: #F8CF88; color: #FFE0A5; }
.cn-mform { display: flex; flex-direction: column; gap: 8px; padding: 10px; border-radius: 12px; background: #1E181A; border: 1px solid #3A3134; }
.cn-mrow { display: flex; gap: 8px; flex-wrap: wrap; }
.cn-mrow > * { flex: 1 1 140px; }
.cn-mlog { font-size: 13px; color: #CDBFAE; margin: 0; padding-left: 18px; }
.cn-shots { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 12px; }
.cn-shot { border-top: 1px solid #3A3134; padding-top: 10px; display: flex; flex-direction: column; gap: 6px; }
.cn-shot-pics { display: flex; gap: 8px; overflow-x: auto; }
.cn-shot-img { height: 140px; width: auto; border-radius: 12px; display: block; }
.cn-shot-text { font-size: 13px; color: #CDBFAE; white-space: pre-wrap; overflow-wrap: anywhere; user-select: text; }
.cn-portrait { position: relative; }
.cn-portrait-tools { position: absolute; top: 10px; right: 10px; display: flex; gap: 6px; }
.cn-dash .cn-ptool { display: inline-flex; align-items: center; gap: 6px; min-height: 44px; padding: 0 12px; border-radius: 999px; border: 1px solid #ffffff33; background: #120c0eb3; color: #FFF4E4; font: inherit; font-size: 14px; font-weight: 700; cursor: pointer; backdrop-filter: blur(6px); }
.cn-dash .cn-ptool:hover, .cn-dash .cn-ptool:focus-visible { border-color: #F8CF88; outline: none; }
.cn-prow { display: grid; grid-template-columns: 84px 1fr; gap: 12px; align-items: start; padding: 10px; border-radius: 14px; background: #241D20; border: 1px solid #3A3134; }
.cn-pthumb { width: 84px; height: 112px; border-radius: 10px; background: #2E2629 center 16% / cover no-repeat; display: grid; place-items: center; color: #CDBFAE; font-size: 12px; }
.cn-pctl { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.cn-pbtns { display: flex; flex-wrap: wrap; gap: 6px; }
.cn-dash .cn-filebtn { position: relative; overflow: hidden; display: inline-flex; align-items: center; justify-content: center; }
.cn-dash .cn-filebtn input { position: absolute; inset: 0; opacity: 0; cursor: pointer; font-size: 0; }
.cn-dash .cn-filebtn:focus-within { outline: 2px solid #FFE0A5; outline-offset: 2px; }
.cn-dash .cn-prange { -webkit-appearance: none; appearance: none; width: 100%; height: 32px; margin: 0; padding: 0; background: transparent; border: 0; box-shadow: none; cursor: pointer; }
.cn-dash .cn-prange::-webkit-slider-runnable-track { height: 6px; border-radius: 3px; background: #4A3F42; }
.cn-dash .cn-prange::-moz-range-track { height: 6px; border-radius: 3px; background: #4A3F42; }
.cn-dash .cn-prange::-webkit-slider-thumb { -webkit-appearance: none; width: 26px; height: 26px; margin-top: -10px; border-radius: 50%; background: #F8CF88; border: 2px solid #120c0e; }
.cn-dash .cn-prange::-moz-range-thumb { width: 22px; height: 22px; border-radius: 50%; background: #F8CF88; border: 2px solid #120c0e; }
.cn-dash .cn-prange:focus-visible { outline: 2px solid #FFE0A5; outline-offset: 2px; }
@media (prefers-reduced-motion: no-preference) { .cn-tile, .cn-gold, .cn-navb { transition: filter .12s, background-color .15s; } }
/* Shoots: the full planner (v0.62). Phone first: a beat is a card; its controls wrap under the text. */
.cn-sd-card { display: flex; flex-direction: column; gap: 8px; padding: 12px; }
.cn-media .cn-sd-card + .cn-sd-card { margin-top: 8px; }
.cn-sd-len { display: flex; flex-wrap: wrap; gap: 4px 14px; padding: 10px 12px; border-radius: 14px; background: #241D20; border: 1px solid #3A3134; font-variant-numeric: tabular-nums; }
.cn-sd-len b { color: #F8CF88; }
.cn-sd-len .cn-sd-warn { flex-basis: 100%; color: #F0C070; font-size: 13px; }
.cn-sd-beats { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; counter-reset: beat; }
.cn-sd-beat { display: grid; grid-template-columns: 28px minmax(0, 1fr); gap: 6px 8px; padding: 8px; border-radius: 14px; background: #211B1D; border: 1px solid #3A3134; }
.cn-sd-beat.now { border-color: #E04848; }
.cn-sd-beat.filmed .cn-sd-n { background: #3E6B4A; color: #EFFFF2; }
.cn-sd-n { width: 28px; height: 28px; border-radius: 14px; background: #3A3134; display: grid; place-items: center; font-weight: 800; font-size: 13px; }
.cn-sd-bctl { grid-column: 1 / -1; display: flex; gap: 6px; align-items: center; min-width: 0; }
.cn-dash .cn-sd-bctl .cn-input { width: auto; flex: 1 1 0; min-width: 0; padding: 8px 10px; }
.cn-dash .cn-sd-bctl .cn-sd-min { flex: 0 0 68px; width: 68px; }
.cn-dash .cn-sd-ib { flex: 0 0 44px; }
.cn-dash .cn-sd-ib { width: 44px; height: 44px; padding: 0; display: inline-grid; place-items: center; border-radius: 22px; background: #262022; border: 1px solid #3A3134; }
.cn-dash .cn-sd-ib:disabled { opacity: .35; cursor: default; }
.cn-sd-roles { display: flex; flex-direction: column; gap: 6px; }
.cn-sd-role { display: flex; align-items: center; gap: 10px; justify-content: space-between; }
.cn-sd-role .cn-input { width: auto; min-width: 150px; }
.cn-sd-btns { display: flex; flex-wrap: wrap; gap: 8px; }
.cn-dash .cn-sd-sticky { position: sticky; bottom: 0; z-index: 1; padding: 10px 12px; border-color: #5A4A3A; box-shadow: 0 -8px 18px #0009; }
.cn-sd-sticky .cn-sd-btns { flex-wrap: nowrap; }
.cn-sd-sticky .cn-sd-btns > * { flex: 1 1 auto; padding: 0 12px; white-space: nowrap; }
.cn-sd-takes { width: 100%; border-collapse: collapse; font-size: 14px; font-variant-numeric: tabular-nums; }
.cn-sd-takes th { text-align: left; color: #CDBFAE; font-size: 12px; font-weight: 700; padding: 4px 6px; }
.cn-sd-takes td { padding: 6px; border-top: 1px solid #2E2629; vertical-align: top; }
.cn-sd-takes tr.retake td { color: #9C8F86; text-decoration: line-through; }
.cn-sd-tag { display: inline-block; padding: 1px 8px; border-radius: 10px; background: #2E2629; font-size: 12px; margin: 0 4px 4px 0; }
.cn-sd-tag.ok { background: #2F5038; } .cn-sd-tag.miss { background: #4A2A2A; }
@media (min-width: 720px) {
  .cn-sd-beat { grid-template-columns: 28px minmax(0, 1fr) auto; align-items: center; }
  .cn-sd-bctl { grid-column: 3; }
  .cn-dash .cn-sd-bctl .cn-input:not(.cn-sd-min) { flex: 0 0 140px; }
}

/* The score (v0.63). */
.cn-sd-score { display: flex; align-items: baseline; gap: 10px; flex-wrap: wrap; }
.cn-sd-score b { font-size: 30px; line-height: 1; font-variant-numeric: tabular-nums; }
.cn-sd-score.great b { color: #8FE3A2; } .cn-sd-score.good b { color: #F8CF88; } .cn-sd-score.ok b { color: #F0B070; } .cn-sd-score.rough b { color: #F08080; }
.cn-sd-parts { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.cn-sd-part { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 2px 10px; font-size: 14px; }
.cn-sd-part .cn-sd-bar { grid-column: 1 / -1; height: 6px; border-radius: 3px; background: #2E2629; overflow: hidden; }
.cn-sd-part .cn-sd-bar i { display: block; height: 100%; border-radius: 3px; background: #F8CF88; }
.cn-sd-part.low .cn-sd-bar i { background: #E08070; }
.cn-sd-part.full .cn-sd-bar i { background: #8FE3A2; }
.cn-sd-part .cn-dmuted { grid-column: 1 / -1; }
.cn-sd-pts { font-variant-numeric: tabular-nums; color: #CDBFAE; }

`;

function addStyle() {
    let el = document.getElementById('cn-dash-style');
    if (!el) { el = document.createElement('style'); el.id = 'cn-dash-style'; document.head.appendChild(el); }
    if (el.textContent !== CSS) el.textContent = CSS;
}

// The chat's copy of the campaign settings; chats started on an older campaign version have none
// until they are refreshed, so the library's copy of the same campaign fills in.
function baseCfg() {
    const m = store.meta();
    if (m?.campaign?.dashboard) return m.campaign.dashboard;
    try { return library.playable(m?.campaign?.id ?? store.current()?.state?.campaign?.id)?.dashboard ?? {}; } catch { return {}; }
}
/** The campaign's dashboard settings plus this player's own portraits and pick (v0.59). */
function cfg() {
    const k = campKey();
    const st = store.settings();
    return { ...baseCfg(), portraits: st.portraits?.[k] ?? {}, pick: st.portraitPick?.[k] ?? null };
}
/** Portraits are kept per campaign, in the extension's settings (on the server, so every device sees them). */
const campKey = () => store.meta()?.campaign?.id ?? store.current()?.state?.campaign?.id ?? 'default';
const saved = () => store.settings().dashTiles ?? {};
function save(next) {
    store.settings().dashTiles = next;
    store.saveSettings();
    render();
}

export function isDashOpen() {
    return !!root && !root.hidden;
}

/** Open the dashboard, or switch it to a view if it is open ('home', 'chat', 'money', 'fans'). */
export function openDash(which = null) {
    addStyle();
    if (!root) {
        root = document.createElement('div');
        root.id = 'cn-dash';
        root.setAttribute('role', 'dialog');
        root.setAttribute('aria-label', 'Story dashboard');
        // Solid and on top even if the stylesheet is missing.
        Object.assign(root.style, { position: 'fixed', zIndex: '29990', background: '#120E10' });
        document.body.appendChild(root);
        root.addEventListener('click', onClick);
        root.addEventListener('change', onChange);
        root.addEventListener('input', onInput);
        window.addEventListener('resize', () => { if (isDashOpen() && layoutFor(window.innerWidth) !== layout) render(); });
        // Escape inside the chat belongs to SillyTavern (it cancels an edit); elsewhere it closes the dashboard.
        document.addEventListener('keydown', e => { if (e.key === 'Escape' && isDashOpen() && !e.target.closest?.('#sheld, #cn-fandesk') && !document.querySelector('dialog[open]')) closeDash(); });
    }
    view = which && ['home', 'chat', 'money', 'fans', 'shoots'].includes(which) ? which : (isDashOpen() ? view : 'home');
    if ((view === 'chat' || view === 'more') && layoutFor(window.innerWidth) !== 'front') view = 'home';
    root.hidden = false;
    render();
}

export function closeDash() {
    releaseChat();
    if (deskEl) { unmountDesk(); deskEl = null; }
    if (root) { root.hidden = true; delete root.dataset.view; }
}

export function toggleDash() {
    return isDashOpen() ? closeDash() : openDash();
}

/** Redraw if open (called after story changes). */
export function refreshDash() {
    if (isDashOpen()) render();
}

function render() {
    layout = layoutFor(window.innerWidth);
    if (view === 'more' && layout !== 'front') view = 'home';
    root.className = `cn-dash cn-dash-${layout}`;
    const s = store.isActive() ? store.current()?.state : null;
    const title = s?.campaign?.title ?? 'Continuum Next';
    const wide = layout !== 'front';
    const tabs = wide ? `<nav class="cn-dash-tabs" aria-label="Dashboard">
        <button class="cn-dash-tab ${view === 'home' ? 'on' : ''}" data-d="home">${icon('home', 18)}Home</button>
        ${s ? `<button class="cn-dash-tab ${view === 'money' ? 'on' : ''}" data-d="money">${icon('money', 18)}Money</button>` : ''}
        ${s && textsModel(s) ? `<button class="cn-dash-tab ${view === 'texts' ? 'on' : ''}" data-d="texts">${icon('phone', 18)}Texts${textBadge(s)}</button>` : ''}
        ${s && mediaModel(s) ? `<button class="cn-dash-tab ${view === 'media' ? 'on' : ''}" data-d="media">${icon('camera', 18)}Media</button>` : ''}
        ${s && shootsModel(s) ? `<button class="cn-dash-tab ${view === 'shoots' ? 'on' : ''}" data-d="shoots">${icon('clap', 18)}Shoots</button>` : ''}
        ${s && (tubeModel(s) || liveModel(s)) ? `<button class="cn-dash-tab ${view === 'tube' ? 'on' : ''}" data-d="tube">${icon('camera', 18)}Video sites</button>` : ''}
        ${s && marketingModel(s) ? `<button class="cn-dash-tab ${view === 'marketing' ? 'on' : ''}" data-d="marketing">${icon('swap', 18)}Marketing</button>` : ''}
        ${s && channelModel(s) ? `<button class="cn-dash-tab ${view === 'channel' ? 'on' : ''}" data-d="channel">${icon('fans', 18)}${esc(channelModel(s).name)}</button>` : ''}
        ${s && studioModel(s) ? `<button class="cn-dash-tab ${view === 'fans' ? 'on' : ''}" data-d="fans">${icon('fans', 18)}Fans${badge()}</button>` : ''}
        <button class="cn-dash-tab" data-d="panel">${icon('panel', 18)}Tracker</button></nav>` : '';
    const head = `<header class="cn-dash-head">
        <div class="cn-dash-brand"><b>CONTINUUM</b><span>${esc(title)}</span></div>${tabs}
        ${s ? `<button class="cn-dash-iconbtn ${view === 'edit' ? 'on' : ''}" data-d="edit" aria-pressed="${view === 'edit'}" aria-label="Choose and arrange tiles" title="Choose and arrange tiles">${icon('edit', 20)}</button>` : ''}
        <button class="cn-dash-iconbtn" data-d="close" aria-label="Close the dashboard" title="Close">${icon('close', 20)}</button></header>`;
    let body;
    if (!s) body = `<div class="cn-empty"><p>Continuum Next is not on for this chat.</p><button class="cn-gold" data-d="panel">Open Continuum Next</button></div>`;
    else if (view === 'edit') body = editView();
    else if (view === 'money') body = moneyView(s);
    else if (view === 'chat') body = CHAT_ANCHOR;
    else if (view === 'texts') {
        const col = `<div class="cn-dash-col cn-texts" data-col="texts">${textsView(s)}</div>`;
        body = wide && hasChat() ? `<div class="cn-dash-grid cn-fans-grid">${col}${CHAT_ANCHOR}</div>` : col;
    } else if (view === 'media') {
        const col = `<div class="cn-dash-col cn-texts" data-col="media">${mediaView(s)}</div>`;
        body = wide && hasChat() ? `<div class="cn-dash-grid cn-fans-grid">${col}${CHAT_ANCHOR}</div>` : col;
    } else if (view === 'marketing') {
        const col = `<div class="cn-dash-col cn-texts" data-col="marketing">${marketingView(s)}</div>`;
        body = wide && hasChat() ? `<div class="cn-dash-grid cn-fans-grid">${col}${CHAT_ANCHOR}</div>` : col;
    } else if (view === 'channel') {
        const col = `<div class="cn-dash-col cn-texts" data-col="channel">${channelView(s)}</div>`;
        body = wide && hasChat() ? `<div class="cn-dash-grid cn-fans-grid">${col}${CHAT_ANCHOR}</div>` : col;
    } else if (view === 'tube') {
        const col = `<div class="cn-dash-col cn-texts" data-col="tube">${tubeView(s)}</div>`;
        body = wide && hasChat() ? `<div class="cn-dash-grid cn-fans-grid">${col}${CHAT_ANCHOR}</div>` : col;
    } else if (view === 'shoots') {
        const col = `<div class="cn-dash-col cn-texts" data-col="shoots">${shootsView(s)}</div>`;
        body = wide && hasChat() ? `<div class="cn-dash-grid cn-fans-grid">${col}${CHAT_ANCHOR}</div>` : col;
    } else if (view === 'fans') {
        const card = `<div class="cn-dash-col cn-fans-top" data-col="studio">${tile('studio', { studio: studioModel(s, cfg()) })}</div>`;
        body = wide && hasChat()
            ? `<div class="cn-dash-grid cn-fans-grid"><div class="cn-fans-col">${card}${DESK_ANCHOR}</div>${CHAT_ANCHOR}</div>`
            : `<div class="cn-fans-col">${card}${DESK_ANCHOR}</div>`;
    } else {
        const list = tileOrder(saved(), layout);
        const m = models(s);
        if (!wide) body = `<div class="cn-dash-col">${list.map(id => tile(id, m)).join('')}</div>`;
        else {
            const c = columns(list, layout);
            body = `<div class="cn-dash-grid"><div class="cn-dash-col" data-col="left">${c.left.map(id => tile(id, m)).join('')}</div>
                ${hasChat() ? CHAT_ANCHOR : chatColumn(m)}<div class="cn-dash-col" data-col="right">${c.right.map(id => tile(id, m)).join('')}</div></div>`;
        }
    }
    // v0.86.2: the front screen's bar holds five; the other pages are under More (they were unreachable there).
    const extra = extraPages(s).map(p => [p.d, p.icon, p.d === 'texts' ? `${p.label}${textBadge(s)}` : p.label]);
    if (view === 'more') body = `<div class="cn-dash-col cn-more" style="max-width:640px;margin:0 auto">
        ${extra.map(([d, ic, label]) => `<button class="cn-tile cn-more-b" data-d="${d}">${icon(ic)}<span>${label}</span></button>`).join('')}
        <button class="cn-tile cn-more-b" data-d="panel">${icon('panel')}<span>Tracker</span></button></div>`;
    const moreOn = view === 'more' || extra.some(([d]) => d === view);
    const nav = wide ? '' : `<nav class="cn-dash-nav" aria-label="Dashboard">
        <button class="cn-navb ${view === 'home' ? 'on' : ''}" data-d="home" ${view === 'home' ? 'aria-current="page"' : ''}>${icon('home')}Home</button>
        <button class="cn-navb ${view === 'chat' ? 'on' : ''}" data-d="chat" ${view === 'chat' ? 'aria-current="page"' : ''}>${icon('chat')}Chat</button>
        ${s ? `<button class="cn-navb ${view === 'money' ? 'on' : ''}" data-d="money" ${view === 'money' ? 'aria-current="page"' : ''}>${icon('money')}Money</button>` : ''}
        ${s && studioModel(s) ? `<button class="cn-navb ${view === 'fans' ? 'on' : ''}" data-d="fans" ${view === 'fans' ? 'aria-current="page"' : ''}>${icon('fans')}Fans${badge()}</button>` : ''}
        ${extra.length ? `<button class="cn-navb ${moreOn ? 'on' : ''}" data-d="more" ${moreOn ? 'aria-current="page"' : ''}>${icon('more')}More${s && textsModel(s) ? textBadge(s) : ''}</button>`
            : '<button class="cn-navb" data-d="panel">' + icon('panel') + 'Tracker</button>'}</nav>`;
    // Keep the caret where it was if a redraw replaces the box being typed in.
    const act = document.activeElement;
    const typing = act && root.contains(act) && act.dataset?.f ? { f: act.dataset.f, a: act.selectionStart, b: act.selectionEnd } : null;
    const refocus = () => {
        const el = typing && root.querySelector(`[data-f="${typing.f}"]`);
        if (!el || el === document.activeElement) return;
        el.focus({ preventScroll: true });
        try { el.setSelectionRange(typing.a, typing.b); } catch { /* selects have no caret */ }
    };
    const key = `${layout}:${view}:${!!s}`;
    const wantChat = body.includes(CHAT_ANCHOR), wantDesk = body.includes(DESK_ANCHOR);
    root.classList.toggle('cn-chatmode', view === 'chat' || view === 'fans');
    // The chat (and the fan desk) are already in place: redraw around them, never through them, so
    // typing, the phone's keyboard and scroll positions are left alone while replies and tracker
    // updates arrive. The fan desk redraws its own contents.
    if ((wantChat || wantDesk) && root.dataset.view === key && (!wantChat || (slot && root.contains(slot))) && (!wantDesk || (deskEl && root.contains(deskEl)))) {
        const t = document.createElement('template');
        t.innerHTML = head + `<main>${body}</main>` + nav;
        root.querySelector('.cn-dash-head').replaceWith(t.content.querySelector('.cn-dash-head'));
        const oldNav = root.querySelector('.cn-dash-nav'), newNav = t.content.querySelector('.cn-dash-nav');
        if (oldNav && newNav) oldNav.replaceWith(newNav);
        for (const col of t.content.querySelectorAll('[data-col]')) {
            const mine = root.querySelector(`[data-col="${col.dataset.col}"]`);
            if (mine) { const y = mine.scrollTop; mine.innerHTML = col.innerHTML; mine.scrollTop = y; }
        }
        refocus();
        return;
    }
    const top = root.dataset.view === key ? root.querySelector('.cn-dash-body')?.scrollTop ?? 0 : 0;
    root.dataset.view = key;
    const chatY = slot?.isConnected ? chatEl()?.scrollTop ?? null : null;
    slot?.remove(); // keep the borrowed chat out of the rebuild; it goes back in below, in the same moment
    if (deskEl?.parentNode && root.contains(deskEl)) deskEl.remove();
    root.innerHTML = head + `<main class="cn-dash-body">${body}</main>` + nav;
    root.querySelector('.cn-dash-body').scrollTop = top;
    refocus();
    const anchor = root.querySelector('[data-chat-anchor]');
    if (anchor) hostChat(anchor, chatY);
    else releaseChat(chatY);
    const deskAnchor = root.querySelector('[data-desk-anchor]');
    if (deskAnchor) {
        deskEl = mountDesk({
            onClose: () => { view = 'home'; render(); },
            // "Show in chat": the line is in the message box; show the chat (on wide screens it is already beside the desk).
            onShow: () => { if (layout === 'front') { view = 'chat'; render(); } },
        });
        deskAnchor.replaceWith(deskEl);
        // On a phone the desk is as tall as the space between the header and the menu.
        const b = root.querySelector('.cn-dash-body');
        if (layout === 'front' && b?.clientHeight) root.style.setProperty('--cn-desk-h', `${Math.max(320, b.clientHeight - 10)}px`);
    } else if (deskEl) { unmountDesk(); deskEl = null; }
}

// ---------- the fan desk inside the dashboard ----------
const DESK_ANCHOR = '<div data-desk-anchor></div>';
let deskEl = null;

// ---------- the chat inside the dashboard ----------
// SillyTavern's own chat area (#sheld: the messages, the message box, the action bar) is moved in while
// the dashboard shows it and put back where it was afterwards, so sending, swipes, editing and the
// message menus all work as usual. Nothing is copied or rebuilt.
const CHAT_ANCHOR = '<div data-chat-anchor></div>';
let slot = null, home = null, sheldStyle = null;

const hasChat = () => !!document.getElementById('sheld') && !!document.getElementById('send_form');

// While the dashboard rebuilds, the chat sits in the detached slot, where getElementById cannot see it.
const sheldEl = () => document.getElementById('sheld') ?? slot?.querySelector('#sheld') ?? null;
const chatEl = () => sheldEl()?.querySelector('#chat') ?? null;

function hostChat(anchor, keepY) {
    const sh = sheldEl();
    if (!sh) { anchor.outerHTML = '<div class="cn-empty">The chat is not available.</div>'; return; }
    if (!home) {
        home = document.createComment('continuum-next: the chat goes back here');
        sh.parentNode.insertBefore(home, sh);
        sheldStyle = sh.getAttribute('style');
    }
    if (!slot) { slot = document.createElement('section'); slot.className = 'cn-chatslot'; slot.setAttribute('aria-label', 'Chat'); }
    if (sh.parentNode !== slot) slot.appendChild(sh);
    sh.classList.add('cn-hosted');
    sh.removeAttribute('style'); // a moved or resized SillyTavern window keeps its place in inline styles
    anchor.replaceWith(slot);
    const chat = chatEl();
    if (chat) chat.scrollTop = keepY ?? chat.scrollHeight;
}

function releaseChat(keepY = null) {
    const sh = sheldEl();
    if (home && sh) {
        const y = keepY ?? (sh.isConnected ? chatEl()?.scrollTop : null);
        home.parentNode.insertBefore(sh, home);
        sh.classList.remove('cn-hosted');
        if (sheldStyle != null) sh.setAttribute('style', sheldStyle);
        const chat = chatEl();
        if (chat && y != null) chat.scrollTop = y;
    }
    home?.remove();
    home = null;
    slot?.remove();
}

function textBadge(s) {
    const n = textsModel(s)?.unread ?? 0;
    return n ? ` <span class="cn-badge">${n}</span>` : '';
}

function badge() {
    const n = fanCount();
    return n ? ` <span class="cn-badge">${n > 99 ? '99+' : n}</span>` : '';
}

function models(s) {
    const c = cfg();
    return {
        scene: sceneModel(s, c), next: nextModel(s), objective: objectiveModel(s, c), portrait: portraitModel(s, c),
        money: moneyModel(s), needs: needsModel(s), texts: textsModel(s), media: mediaModel(s), shoots: shootsModel(s), tube: tubeModel(s), live: liveModel(s), marketing: marketingModel(s), today: todayModel(s), meters: metersModel(s, c), bond: bondModel(s, c),
        latest: latestModel(store.ctx().chat), recent: layout === 'front' ? [] : recentModel(store.ctx().chat), studio: studioModel(s, c), actions: store.chatActions(),
    };
}

function tile(id, m) {
    switch (id) {
        case 'scene': {
            const x = m.scene;
            return `<section class="cn-tile cn-scene"${bg(x.art, 'linear-gradient(90deg,#101720f0 0%,#10172099 45%,#1017200a 85%)')}>
                <div class="cn-scene-time">${esc(x.time)}</div><div class="cn-scene-date">${esc(x.date)}</div>
                <div class="cn-scene-where">${x.rain ? icon('rain', 16) : ''}${esc([x.place, x.weather].filter(Boolean).join(' · '))}</div></section>`;
        }
        case 'needs': {
            const x = m.needs;
            if (!x.items.length) return '';
            const GO = { money: 'Money', fans: 'Fan desk', chat: 'Chat', panel: 'Tracker' };
            const urgent = x.items.some(i => i.level === 'urgent');
            return `<section class="cn-tile cn-needs ${urgent ? 'urgent' : ''}" aria-label="Needs you"><div class="cn-kicker">Needs you</div>
                <ul class="cn-needlist">${x.items.map(i => `<li><button class="cn-need ${i.level}" data-d="${i.go}" title="Open ${GO[i.go]}">
                    <span class="cn-need-dot" aria-hidden="true"></span><span class="cn-need-text"><b>${esc(i.text)}</b><span class="cn-dmuted">${esc(i.detail)}</span></span>
                    <span class="cn-need-go">${GO[i.go]} ›</span></button></li>`).join('')}</ul>
                ${x.more ? `<div class="cn-dmuted">and ${x.more} more</div>` : ''}</section>`;
        }
        case 'texts': {
            const x = m.texts;
            if (!x) return '';
            const rows = x.threads.slice(0, 3).map(t => `<li><button class="cn-thread" data-d="thread" data-id="${esc(t.name)}">
                <span class="cn-thread-top"><b>${esc(t.name)}</b><span class="cn-dmuted">${esc(t.last.when)}</span></span>
                <span class="cn-thread-last ${t.unread ? 'unread' : ''}">${t.unread ? '<i class="cn-unread-dot" aria-label="unread"></i>' : ''}${t.last.mine ? 'You: ' : ''}${esc(t.last.text)}</span></button></li>`).join('');
            const waits = x.waits.filter(w => w.mine).slice(0, 2).map(w => `<div class="cn-dmuted">Waiting on ${esc(w.from)}${w.due ? ' · any moment' : ''}</div>`).join('');
            return `<section class="cn-tile"><div class="cn-kicker">Texts${x.unread ? ` <span class="cn-badge">${x.unread}</span>` : ''}</div>
                ${rows ? `<ul class="cn-needlist">${rows}</ul>` : '<div class="cn-dmuted">No texts yet.</div>'}${waits}
                <button class="cn-gold" data-d="texts" style="align-self:flex-start">${icon('phone', 18)}${rows ? 'Open texts' : 'Send a text'}</button></section>`;
        }
        case 'media': {
            const x = m.media;
            if (!x) return '';
            const rows = x.list.slice(0, 3).map(i => `<li><button class="cn-thread" data-d="media-open" data-id="${esc(i.id)}">
                <span class="cn-thread-top"><b>${esc(i.title)}</b><span class="cn-dmuted">${esc(i.when)}</span></span>
                <span class="cn-thread-last">${esc(KIND_LABEL[i.kind])} · ${esc(i.copies.length ? i.copies.map(c => c.label).join(', ') : 'deleted')}</span></button></li>`).join('');
            return `<section class="cn-tile"><div class="cn-kicker">Photos and videos${x.count ? ` <span class="cn-dmuted">${x.count}</span>` : ''}</div>
                ${rows ? `<ul class="cn-needlist">${rows}</ul>` : '<div class="cn-dmuted">Nothing recorded yet.</div>'}
                <button class="cn-gold" data-d="media" style="align-self:flex-start">${icon('camera', 18)}${rows ? 'All media' : 'Take a photo or video'}</button></section>`;
        }
        case 'tube': {
            const x = m.tube, l = m.live;
            if (!x && !l) return '';
            const what = l?.live ? `LIVE on ${esc(l.live.name)}: ${l.live.viewers} watching, ${money(l.live.tipsCents)} in tips`
                : x?.watching ? `Watching “${esc(x.watching.title)}” on ${esc(x.name)}`
                : [x ? `${esc(x.sites.map(t => t.name).join(', '))}: free videos to browse and watch` : '', l ? `${esc(l.sites.map(t => t.name).join(', '))}: live shows` : ''].filter(Boolean).join('. ');
            return `<section class="cn-tile"><div class="cn-kicker">Video sites</div><div class="cn-dmuted">${what}</div>
                <button class="cn-gold" data-d="tube" style="align-self:flex-start">${icon('camera', 18)}Open video sites</button></section>`;
        }
        case 'marketing': {
            const x = m.marketing;
            if (!x) return '';
            const accts = x.accounts.map(a => `${esc(a.site)} ${a.followers} follower${a.followers === 1 ? '' : 's'}`).join(' · ');
            const top = x.traffic?.[0];
            const what = [accts || 'No accounts on promotion sites yet', top ? `most traffic from ${esc(top.site)} (${top.views} views)` : '', x.spendCents ? `${money(x.spendCents)} spent on ads` : ''].filter(Boolean).join('. ');
            return `<section class="cn-tile"><div class="cn-kicker">Marketing${x.name ? ` · ${esc(x.name)}` : ''}</div><div class="cn-dmuted">${what}</div>
                <button class="cn-gold" data-d="marketing" style="align-self:flex-start">${icon('swap', 18)}Open marketing</button></section>`;
        }
        case 'shoots': {
            const x = m.shoots;
            if (!x) return '';
            const on = x.onSet;
            const rows = [...(on ? [on] : []), ...x.planned].slice(0, 3).map(sh => `<li><button class="cn-thread" data-d="sd-edit" data-id="${esc(sh.id)}">
                <span class="cn-thread-top"><b>${esc(sh.title)}</b><span class="cn-dmuted">${sh.status === 'active' ? (sh.rolling ? '● REC' : 'on set') : 'planned'}</span></span>
                <span class="cn-thread-last">${esc(shootSummary(sh))}</span></button></li>`).join('');
            return `<section class="cn-tile"><div class="cn-kicker">Shoots${x.wrapped.length ? ` <span class="cn-dmuted">${x.wrapped.length} filmed</span>` : ''}</div>
                ${rows ? `<ul class="cn-needlist">${rows}</ul>` : '<div class="cn-dmuted">Nothing planned. Plan a video beat by beat, or ask for an idea.</div>'}
                <button class="cn-gold" data-d="shoots" style="align-self:flex-start">${icon('clap', 18)}${rows ? 'Open the planner' : 'Plan a shoot'}</button></section>`;
        }
        case 'next': {
            const x = m.next;
            if (!x) return `<section class="cn-tile"><div class="cn-kicker">Next on the clock</div><div class="cn-dmuted">Nothing scheduled ahead.</div></section>`;
            return `<section class="cn-tile cn-next"><div class="cn-next-big"><b>${esc(x.big)}</b><small>${esc(x.unit || 'left')}</small></div>
                <div><div class="cn-kicker">Next on the clock</div><div class="cn-next-title">${esc(x.title)}</div>
                <div class="cn-dmuted">${esc(x.sameDay ? `at ${x.at}` : `${x.date} at ${x.at}`)}</div></div></section>`;
        }
        case 'objective': {
            const x = m.objective;
            if (!x) return '';
            const tag = view === 'money' ? 'section' : 'button';
            return `<${tag} class="cn-tile cn-obj ${x.overdue ? 'late' : ''}" ${tag === 'button' ? `data-d="money" aria-label="${esc(`${x.title}: ${money(x.onHand)} of ${money(x.owed)} on hand. Open Money`)}"` : ''}>
                <div class="cn-kicker">${esc(x.label)}</div><div class="cn-obj-title">${esc(x.title)}</div>
                <div class="cn-bar" role="progressbar" aria-valuenow="${x.pct}" aria-valuemin="0" aria-valuemax="100"><i style="width:${x.pct}%"></i></div>
                <div class="cn-dmuted">${x.paid ? 'Paid' : `${money(x.onHand)} of ${money(x.owed)} on hand`}${x.dueText ? ` · Due ${esc(x.dueText)}` : ''}${x.leftText && !x.paid ? ` · <b style="color:#FFE3AE">${esc(x.leftText)}</b>` : ''}</div></${tag}>`;
        }
        case 'portrait': {
            const x = m.portrait;
            if (!x) return '';
            return `<section class="cn-tile cn-portrait"${bg(x.art, 'linear-gradient(0deg,#120c0ef2 0%,#120c0e66 38%,#120c0e00 65%)', x.y)}>
                <div class="cn-portrait-tools">${x.next ? `<button class="cn-ptool" data-d="portrait-next" data-id="${esc(x.next)}" aria-label="Show ${esc(x.next)}">${icon('swap', 16)}${esc(x.next.split(' ')[0])}</button>` : ''}
                  <button class="cn-ptool" data-d="portraits" aria-label="Change portrait photos">${icon('camera', 16)}Photo</button></div>
                <div class="cn-portrait-name">${esc(x.name)}</div>
                <div>${x.status ? `<span class="cn-pill">${esc(x.status)}</span>` : ''}<span class="cn-pill">${x.here ? 'In the scene' : 'Elsewhere'}</span></div>
                ${x.meters ? `<div class="cn-dmuted" style="margin-top:6px">${esc(x.meters)}</div>` : ''}</section>`;
        }
        case 'chat': {
            if (layout !== 'front') return '';
            const x = m.latest;
            return `<section class="cn-tile"><div class="cn-kicker">Latest</div>
                ${x ? `<div class="cn-chat-text"><span class="cn-chat-who">${esc(x.name)}:</span> ${esc(x.text)}</div>` : '<div class="cn-chat-text cn-dmuted">No messages yet.</div>'}
                <button class="cn-gold" data-d="chat">${icon('chat', 18)} Continue the chat</button></section>`;
        }
        case 'studio': {
            const x = m.studio;
            if (!x) return '';
            const n = x.waiting.requests + x.waiting.inbox + x.waiting.comments;
            const num = v => v.toLocaleString('en-US');
            const waiting = [[x.waiting.requests, 'request'], [x.waiting.inbox, 'message'], [x.waiting.comments, 'comment']].filter(([c]) => c).map(([c, w]) => `${c} ${w}${c === 1 ? '' : 's'}`);
            const inner = `<div><div class="cn-kicker">Studio${x.handle ? ` · ${esc(x.handle)}` : ''}</div><div class="cn-studio-name">${esc(x.name)}</div>
                <div class="cn-dmuted">${x.live ? 'Live' : 'Not launched yet'}${x.releases ? ` · ${x.releases} video${x.releases === 1 ? '' : 's'} out` : ''}</div>
                ${x.recording ? `<div class="cn-rec"><i></i>Recording: ${esc(x.recording)}</div>` : ''}</div>
                <div class="cn-stats"><div><b>${num(x.followers)}</b><span>followers</span></div><div><b>${num(x.subscribers)}</b><span>subscribers</span></div><div><b>${num(x.views)}</b><span>views</span></div></div>
                <div class="cn-dmuted">Earned ${esc(dollars(x.gross))}${x.holding ? ` · ${esc(dollars(x.holding))} on hold` : ''}${x.cleared ? ` · ${esc(dollars(x.cleared))} cleared` : ''}${x.paid ? ` · ${esc(dollars(x.paid))} paid out` : ''}</div>
                ${waiting.length ? `<div class="cn-waiting">Waiting: ${esc(waiting.join(' · '))}</div>` : ''}`;
            if (view === 'fans') return `<section class="cn-tile cn-studio"${bg(x.art, 'linear-gradient(90deg,#1c0a12f2 0%,#1c0a12b8 55%,#1c0a1250 100%)')}>${inner}</section>${cashTile(x)}${pricesTile(x)}`;
            return `<button class="cn-tile cn-studio" data-d="fans"${bg(x.art, 'linear-gradient(90deg,#1c0a12f2 0%,#1c0a12b8 55%,#1c0a1250 100%)')}>${inner}
                <span class="cn-gold" style="align-self:flex-start">${icon('fans', 18)}Fan desk${n ? ` <span class="cn-badge">${n}</span>` : ''}</span></button>`;
        }
        case 'actions': {
            if (!m.actions.length) return '';
            return `<section class="cn-tile"><div class="cn-kicker">Quick actions</div>
                <div class="cn-dmuted">Adds a line to your message.</div>
                <div class="cn-acts">${m.actions.map(a => `<button class="cn-ghost" data-d="act" data-id="${esc(a.id)}" title="${esc(a.draft ?? '')}">${esc(a.label)}</button>`).join('')}</div></section>`;
        }
        case 'accounts': {
            const x = m.money;
            return `<button class="cn-tile" data-d="money" aria-label="Accounts: ${esc(dollars(x.onHand))} on hand. Open Money">
                <div class="cn-kicker">Accounts</div><div class="cn-big">${esc(dollars(x.onHand))} <small>on hand</small></div>
                <div class="cn-dmuted">${x.people.map(p => `${esc(p.name.split(' ')[0])} ${esc(dollars(p.total))}`).join(' · ')}</div>
                ${x.debts.length ? `<div class="cn-dmuted">Owed: ${x.debts.slice(0, 3).map(d => `${esc(d.name)} ${esc(dollars(d.cents))}`).join(' · ')}</div>` : ''}</button>`;
        }
        case 'today': {
            const x = m.today;
            const ev = x.events.map(e => `<li class="${e.done || e.missed ? 'cn-done' : ''}"><span class="cn-when">${esc(e.at)}</span><span>${esc(e.title)}${e.done ? ` <span class="cn-dtag ok">${icon('check', 12)} done</span>` : e.missed ? ' <span class="cn-dtag">missed</span>' : ''}</span></li>`).join('');
            const STATE = { now: ['now', 'warn'], 'last call': ['last call', 'warn'], missed: ['missed', 'bad'], done: ['done', 'ok'], behind: ['behind', 'warn'], later: ['later', ''] };
            const ro = x.routines.map(r => `<li><span class="cn-when">${esc(r.who)}</span><span>${esc(r.what)} <span class="cn-dmuted">${esc(r.when)}</span> <span class="cn-dtag ${STATE[r.state][1]}">${STATE[r.state][0]}</span>${r.startBy ? ` <span class="cn-dmuted">start by ${esc(r.startBy)}</span>` : ''}</span></li>`).join('');
            const ti = x.timers.map(t => `<li><span class="cn-when">⏲</span><span>${esc(t.what)} <span class="cn-dmuted">${t.left > 0 ? `${t.left} min left` : 'done'}</span></span></li>`).join('');
            return `<section class="cn-tile"><div class="cn-kicker">Today</div>
                ${ev ? `<ul class="cn-list">${ev}</ul>` : '<div class="cn-dmuted">Nothing on the schedule today.</div>'}
                ${ro ? `<div class="cn-sub">Routines</div><ul class="cn-list">${ro}</ul>` : ''}${ti ? `<div class="cn-sub">Timers</div><ul class="cn-list">${ti}</ul>` : ''}</section>`;
        }
        case 'meters': {
            const x = m.meters;
            if (!x?.list.length) return '';
            return `<section class="cn-tile"><div class="cn-kicker">${esc(x.name)} right now</div>
                <div class="cn-meters">${x.list.map(v => `<div class="cn-dmeter"><span>${esc(v.name)}</span><div class="cn-bar thin" role="meter" aria-label="${esc(v.name)}" aria-valuenow="${v.value}" aria-valuemin="0" aria-valuemax="100"><i style="width:${v.pct}%"></i></div><b>${v.value}</b>${v.text ? `<em>${esc(v.text)}</em>` : ''}</div>`).join('')}</div></section>`;
        }
        case 'bond': {
            const x = m.bond;
            if (!x) return '';
            return `<section class="cn-tile"><div class="cn-kicker">${esc(x.names)}</div>
                ${x.status ? `<div>${x.status.split(' + ').map(t => `<span class="cn-pill">${esc(t)}</span>`).join('')}</div>` : ''}
                ${x.firsts.length ? `<div class="cn-dmuted" style="margin-top:6px">Firsts: ${esc(x.firsts.join(' · '))}</div>` : ''}
                ${x.deals.length ? `<div class="cn-sub">Agreements</div><ul class="cn-list">${x.deals.slice(0, 5).map(d => `<li><span>${esc(d.title)} <span class="cn-dtag ${d.status === 'agreed' ? 'ok' : 'warn'}">${d.status === 'agreed' ? 'agreed' : d.status === 'recheck' ? 'ask again' : 'open'}</span></span></li>`).join('')}</ul>` : ''}
                ${x.permissions.length ? `<div class="cn-sub">Standing permissions</div><ul class="cn-list">${x.permissions.slice(0, 4).map(t => `<li><span>${esc(t.length > 160 ? `${t.slice(0, 159)}…` : t)}</span></li>`).join('')}</ul>` : ''}</section>`;
        }
        default: return '';
    }
}

/** The Money screen: the objective, every account, debts with Pay, moving money, bills and the latest entries. */
function moneyView(s) {
    const x = moneyModel(s);
    const m = { objective: objectiveModel(s, cfg()) };
    const all = [...x.people.flatMap(p => p.accounts), ...x.shared];
    const opt = (sel, list) => list.map(a => `<option value="${esc(a.id)}" ${a.id === sel ? 'selected' : ''}>${esc(a.name)} (${esc(dollars(a.cents))})</option>`).join('');
    const payable = all.filter(a => a.cents > 0);
    const err = k => (form.error[k] ? `<div class="cn-err" role="alert">${esc(form.error[k])}</div>` : '');
    const acct = a => `<div class="cn-drow"><span>${esc(a.name)}</span><b class="${a.cents < 0 ? 'cn-neg' : ''}">${esc(dollars(a.cents))}</b></div>`;
    const debts = x.debts.map(d => {
        const open = form.pay === d.id;
        const due = d.due ? `${d.min ? `minimum ${dollars(d.min)} ` : ''}due ${new Date(toMs(d.due)).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })}${d.left < 0 ? ' · overdue' : ''}` : 'no due date';
        return `<div class="cn-debt ${open ? 'open' : ''}"><div class="cn-drow"><span><b>${esc(d.name)}</b><br><span class="cn-dmuted">${esc([d.owner, due].filter(Boolean).join(' · '))}</span></span>
            <b>${esc(dollars(d.cents))}</b><button class="cn-ghost" data-d="pay-open" data-id="${esc(d.id)}" aria-expanded="${open}">${open ? 'Cancel' : 'Pay'}</button></div>
            ${open ? `<div class="cn-dform"><label>From<select data-f="payAccount">${opt(form.payAccount, payable)}</select></label>
            <label>Amount<input data-f="payAmount" inputmode="decimal" placeholder="${esc((Math.min(d.min ?? d.cents, payable.find(a => a.id === (form.payAccount || payable[0]?.id))?.cents ?? 0) / 100).toFixed(2))}" value="${esc(form.payAmount)}"></label>
            <button class="cn-gold" data-d="pay" ${form.busy ? 'disabled' : ''}>Pay</button>${err('pay')}</div>` : ''}</div>`;
    }).join('');
    const bills = x.bills.map(b => `<div class="cn-drow"><span>${esc(b.name)}<br><span class="cn-dmuted">${b.next ? `next ${esc(new Date(toMs(b.next)).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }))}` : ''}${b.auto ? ` · paid automatically from ${esc(b.account)}` : ' · added to what is owed'}</span></span><b>${esc(dollars(b.cents))}</b></div>`).join('');
    const ledger = x.ledger.map(t => `<div class="cn-drow"><span>${esc(t.memo || t.account)}<br><span class="cn-dmuted">${esc(t.account)} · ${esc(formatShort(t.at))}</span></span><b class="${t.cents < 0 ? 'cn-neg' : 'cn-pos'}">${t.cents > 0 ? '+' : ''}${esc(dollars(t.cents))}</b></div>`).join('');
    return `<div class="cn-money">
      <div class="cn-dash-col">${tile('objective', m)}
        <section class="cn-tile"><div class="cn-kicker">Accounts</div>
          ${x.people.map(p => `<div class="cn-sub">${esc(p.name)} · ${esc(dollars(p.total))}</div>${p.accounts.map(acct).join('')}`).join('')}
          ${x.shared.length ? `<div class="cn-sub">Shared and business</div>${x.shared.map(acct).join('')}` : ''}</section>
        <section class="cn-tile"><div class="cn-kicker">Move money</div>
          <div class="cn-dform"><label>From<select data-f="from">${opt(form.from, payable)}</select></label>
          <label>To<select data-f="to">${opt(form.to || all.find(a => a.id !== (form.from || payable[0]?.id))?.id, all)}</select></label>
          <label>Amount<input data-f="moveAmount" inputmode="decimal" placeholder="0.00" value="${esc(form.moveAmount)}"></label>
          <button class="cn-gold" data-d="move" ${form.busy ? 'disabled' : ''}>Move</button>${err('move')}</div></section></div>
      <div class="cn-dash-col">
        <section class="cn-tile"><div class="cn-kicker">Owed</div>${debts || '<div class="cn-dmuted">Nothing owed.</div>'}</section>
        ${bills ? `<section class="cn-tile"><div class="cn-kicker">Bills</div>${bills}</section>` : ''}
        <section class="cn-tile"><div class="cn-kicker">Latest</div>${ledger || '<div class="cn-dmuted">No money has moved yet in this story.</div>'}</section>
        <p class="cn-dmuted cn-note">Changes here are recorded at the latest message, and the story sees the new balances. To have the characters do it in the story, say so in your message instead.</p></div></div>`;
}

const formatShort = t => `${new Date(toMs(t)).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })}, ${formatClock(t)}`;

async function moneyAction(kind) {
    const s = store.current()?.state;
    if (!s || form.busy) return;
    const payable = Object.values(s.accounts).filter(a => a.cents > 0);
    const r = kind === 'pay'
        ? payOps(s, { debt: form.pay, account: form.payAccount || payable[0]?.id, cents: form.payAmount ? toCents(form.payAmount) : Math.min((s.debts[form.pay]?.min > 0 ? Math.min(s.debts[form.pay].min, s.debts[form.pay].cents) : s.debts[form.pay]?.cents) ?? 0, s.accounts[form.payAccount || payable[0]?.id]?.cents ?? 0) })
        : moveOps(s, { from: form.from || payable[0]?.id, to: form.to || Object.keys(s.accounts).find(id => id !== (form.from || payable[0]?.id)), cents: toCents(form.moveAmount) });
    form.error = {};
    if (r.error) { form.error[kind] = r.error; return render(); }
    form.busy = true;
    render();
    try {
        const { rejected } = await store.commitOps(r.ops, 'user');
        if (rejected.length) form.error[kind] = rejected.map(x => x.reason).join(' ');
        else {
            const amount = dollars(-r.ops[0].cents);
            globalThis.toastr?.success(kind === 'pay' ? `Paid ${amount} toward ${s.debts[form.pay]?.name.toLowerCase()}` : `Moved ${amount}`, '', { timeOut: 2000 });
            if (kind === 'pay') { form.pay = null; form.payAmount = ''; } else form.moveAmount = '';
        }
    } catch (e) {
        form.error[kind] = e.message;
    }
    form.busy = false;
    window.dispatchEvent(new Event('cn:changed'));
    render();
}

function onInput(e) {
    // Framing: move the preview as the slider moves; it is saved when let go (onChange).
    if (e.target.dataset?.portraitY) { const t = e.target.closest('.cn-prow')?.querySelector('.cn-pthumb'); if (t) t.style.backgroundPosition = `center ${e.target.value}%`; return; }
    if (e.target.dataset?.mktHandle) form.mktHandle[e.target.dataset.mktHandle] = e.target.value;
    const k = e.target.dataset?.f;
    if (k) form[k] = e.target.value;
    if (draft && shootInput(e.target)) updateTotal();
    if (e.target.dataset?.ef) ef[e.target.dataset.ef] = e.target.value;
}

/** Wide screens: the middle column. The full chat arrives in a later step; for now the last few messages and a way back. */
function chatColumn(m) {
    const list = m.recent.length ? m.recent.map(x => `<div class="cn-msg ${x.user ? 'me' : ''}"><b>${esc(x.name)}</b>${esc(x.text)}</div>`).join('') : '<div class="cn-dmuted">No messages yet.</div>';
    return `<section class="cn-chatcol" aria-label="Recent messages"><div class="cn-kicker">Recent</div>
        <div class="cn-chatlog">${list}</div>
        <div><button class="cn-gold" data-d="chat">${icon('chat', 18)} Back to the chat</button></div></section>`;
}

function editView() {
    const list = tileOrder(saved(), layout);
    const off = Object.keys(TILES).filter(id => !list.includes(id));
    const name = { front: 'this phone screen', open: 'wide screens like an open foldable', desk: 'computer screens' }[layout];
    const row = (id, on, i) => `<div class="cn-edit-row ${on ? '' : 'off'}">
        <label><input type="checkbox" data-tile="${id}" ${on ? 'checked' : ''} ${TILES[id].fixed ? 'disabled' : ''}>
        <span><b>${esc(TILES[id].label)}</b><br><span class="cn-dmuted">${esc(TILES[id].note)}${TILES[id].fixed ? ' · always shown' : ''}</span></span></label>
        ${on ? `<button class="cn-dash-iconbtn" data-d="up" data-id="${id}" ${i === 0 ? 'disabled' : ''} aria-label="Move ${esc(TILES[id].label)} up">${icon('up', 20)}</button>
        <button class="cn-dash-iconbtn" data-d="down" data-id="${id}" ${i === list.length - 1 ? 'disabled' : ''} aria-label="Move ${esc(TILES[id].label)} down">${icon('down', 20)}</button>` : ''}</div>`;
    return `<div class="cn-dash-col" style="max-width:640px;margin:0 auto">
        <div><div class="cn-kicker">Tiles</div><div class="cn-dmuted">For ${name}. Each screen size keeps its own choice.${layout !== 'front' ? ' The chat stays in the middle.' : ''}</div></div>
        ${list.map((id, i) => row(id, true, i)).join('')}${off.map(id => row(id, false)).join('')}
        <div style="display:flex;gap:10px;flex-wrap:wrap"><button class="cn-gold" data-d="edit">Done</button><button class="cn-ghost" data-d="reset">Reset to default</button></div>
        ${portraitsEditor()}</div>`;
}

function onClick(e) {
    const b = e.target.closest('[data-d]');
    if (!b || b.disabled) return;
    const d = b.dataset.d;
    if (d === 'close') return closeDash();
    if (d === 'chat') { view = layout === 'front' ? 'chat' : 'home'; render(); return document.getElementById('send_textarea')?.focus({ preventScroll: true }); }
    if (d === 'home') { view = 'home'; return render(); }
    if (d === 'more') { view = 'more'; return render(); }
    if (d === 'edit') { view = view === 'edit' ? 'home' : 'edit'; return render(); }
    if (d === 'money') { view = 'money'; return render(); }
    if (d === 'pay-open') { form.pay = form.pay === b.dataset.id ? null : b.dataset.id; form.payAmount = ''; form.error = {}; return render(); }
    if (d === 'pay' || d === 'move') return moneyAction(d);
    if (d === 'fans') { view = 'fans'; return render(); }
    if (d === 'shoots' || d.startsWith('sd-')) return shootClick(d, b);
    if (d === 'texts') { view = 'texts'; form.thread = null; form.error = {}; return render(); }
    if (d === 'tube') { view = 'tube'; form.error = {}; return render(); }
    if (d === 'marketing') { view = 'marketing'; form.error = {}; return render(); }
    if (d === 'channel') { view = 'channel'; return render(); }
    if (d.startsWith('mkt-')) return mktAction(d.slice(4), b);
    if (d.startsWith('tube-')) return tubeAction(d.slice(5), b);
    if (d === 'thread') return openThread(b.dataset.id);
    if (d === 'media') { view = 'media'; form.mOpen = null; form.mAct = null; form.error = {}; return render(); }
    if (d === 'media-open') { view = 'media'; form.mOpen = form.mOpen === b.dataset.id && view === 'media' && b.closest('.cn-media') ? null : b.dataset.id; form.mAct = null; form.error = {}; return render(); }
    if (d === 'media-act') { form.mAct = form.mAct === b.dataset.act ? null : b.dataset.act; form.error = {}; return render(); }
    if (d.startsWith('media-do-')) return mediaAction(d.slice(9), b);
    if (d.startsWith('shot-')) return shotAction(d.slice(5), b);
    if (d === 'portrait-next') { savePortraits(null, b.dataset.id); return render(); }
    if (d === 'portraits') { view = 'edit'; render(); return root.querySelector('#cn-d-portraits')?.scrollIntoView({ block: 'start' }); }
    if (d === 'portrait-reset') return resetPortrait(b.dataset.id);
    if (d === 'prices-set' || d === 'prices-undecided') return priceAction(d);
    if (d === 'cashout') return cashOut(b.dataset.id);
    if (d === 'thread-back') { form.thread = null; form.textBody = ''; form.error = {}; return render(); }
    if (d === 'send-text' || d === 'await-add' || d === 'await-done') return textAction(d, b);
    if (d === 'panel') { closeDash(); return togglePanel(true); }
    if (d === 'up' || d === 'down') return save(moveTile(saved(), layout, b.dataset.id, d === 'up' ? -1 : 1));
    if (d === 'reset') { const next = { ...saved() }; delete next[layout]; return save(next); }
    if (d === 'act') {
        if (addAction(b.dataset.id)) globalThis.toastr?.success(`${b.textContent.trim()}: added to your message`, '', { timeOut: 1500 });
    }
}

function onChange(e) {
    if (e.target.dataset?.portraitFile) return uploadPortrait(e.target.dataset.portraitFile, e.target.files?.[0], e.target);
    if (e.target.dataset?.portraitY) { const own = { ...(cfg().portraits[e.target.dataset.portraitY] ?? {}) }; own.y = +e.target.value; return savePortraits({ [e.target.dataset.portraitY]: own }); }
    // A picked option redraws (amounts and names depend on it); typed text is already kept by onInput,
    // and redrawing when a box loses focus would swap out the button being clicked.
    if (draft && shootInput(e.target)) { if (e.target.tagName === 'SELECT') render(); else updateTotal(); return; }
    if (e.target.dataset?.ef) { ef[e.target.dataset.ef] = e.target.value; form.error = {}; if (e.target.tagName === 'SELECT') render(); return; }
    if (e.target.dataset?.mktPick) { form.mktPick[e.target.dataset.mktPick] = e.target.checked; return; }
    if (e.target.dataset?.f) { form[e.target.dataset.f] = e.target.value; if (e.target.tagName === 'SELECT') { form.error = {}; render(); } return; }
    const id = e.target.dataset?.tile;
    if (id) save(toggleTile(saved(), layout, id, e.target.checked));
}

// ---------- video sites (v0.76) ----------
// v0.86.5: the fan platform's creator dashboard: channel numbers, money, prices, and every posted
// video with its numbers and the description fans react to.
function channelView(s) {
    const x = channelModel(s, store.meta()?.fanText?.releases ?? {});
    if (!x) return '<section class="cn-tile"><div class="cn-dmuted">This chat has no fan platform.</div></section>';
    const n = v => Number(v ?? 0).toLocaleString('en-US');
    const day = at => new Date(toMs(at)).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
    const q = v => v == null ? 'average (not scored)' : `${v}/10`;
    const head = `<section class="cn-tile"><div class="cn-kicker">${esc(x.name)}${x.handle ? ` · ${esc(x.handle)}` : ''}</div>
        ${x.live ? '' : '<div class="cn-dmuted">Not signed up yet: the channel opens when they register in the story.</div>'}
        <div class="cn-stats"><div><b>${n(x.followers)}</b><span>followers</span></div><div><b>${n(x.subscribers)}</b><span>subscribers</span></div><div><b>${n(x.views)}</b><span>views</span></div></div></section>`;
    const cash = `<section class="cn-tile"><div class="cn-kicker">Earnings</div>
        <div class="cn-drow"><span>Earned after fees</span><b>${money(x.earned)}</b></div>
        <div class="cn-drow"><span>On hold</span><b>${money(x.holding)}</b></div>
        <div class="cn-drow"><span>Ready to pay out</span><b>${money(x.ready)}</b></div>
        <div class="cn-drow"><span>Paid out</span><b>${money(x.paid)}</b></div>
        ${cashButton({ id: x.id, name: x.name, cleared: x.ready, minPayout: x.minPayout, nextClear: x.nextClear, payoutTo: x.payoutTo })}
        <div class="cn-dmuted">${[x.feePct ? `${x.name} keeps ${x.feePct}%` : '', x.holdHours ? `sales are held ${x.holdHours} h` : '', x.minPayout ? `pays out once ${money(x.minPayout)} is ready` : '', x.payoutTo ? `to ${esc(x.payoutTo)}` : ''].filter(Boolean).join(' · ')}</div></section>`;
    const prices = `<section class="cn-tile"><div class="cn-kicker">Prices</div>
        <div class="cn-drow"><span>Video (pay per view)</span><b>${x.prices.open.includes('video price') || !x.prices.video ? 'not chosen yet' : money(x.prices.video)}</b></div>
        ${x.prices.sub != null ? `<div class="cn-drow"><span>Subscription</span><b>${x.prices.open.includes('subscription price') || !x.prices.sub ? 'not chosen yet' : `${money(x.prices.sub)} a month`}</b></div>` : ''}</section>`;
    const vids = x.videos.map(v => `<div class="cn-mcard"><div class="cn-thread-top"><b>${esc(v.title)}</b><span class="cn-dmuted">posted ${esc(day(v.at))}</span></div>
        <div class="cn-dmuted">${esc(v.status)}</div>
        <div class="cn-dmuted">${v.access === 'ppv' ? `${money(v.gross)} in sales · ` : ''}${v.comments} comment${v.comments === 1 ? '' : 's'} · quality ${esc(q(v.quality))}</div>
        <details ${x.videos.length === 1 ? 'open' : ''}><summary class="cn-dmuted">What fans see in it</summary>
          <div>${v.about ? esc(v.about) : '<i>Not written yet: it is written from the messages recorded on camera, shortly after posting.</i>'}</div></details></div>`).join('');
    const list = `<section class="cn-tile cn-media"><div class="cn-kicker">Videos</div>
        ${vids || '<div class="cn-dmuted">Nothing posted yet.</div>'}
        ${x.unposted ? `<button class="cn-ghost" data-d="shoots" style="align-self:flex-start">${x.unposted} finished, not posted: open Shoots</button>` : ''}
        <button class="cn-ghost" data-d="fans" style="align-self:flex-start">Comments and messages</button></section>`;
    return head + list + cash + prices;
}

function tubeView(s) {
    const live = liveView(s);
    const x = tubeModel(s, form.tubeSite || null, form.tubeShown, form.tubePage);
    if (!x) return live || '<section class="cn-tile"><div class="cn-dmuted">No video site is on in this chat. Switch one on in the Packs tab (Creator platforms).</div></section>';
    const err = form.error.tube ? `<div class="cn-err" role="alert">${esc(form.error.tube)}</div>` : '';
    const sites = x.sites.length > 1 ? `<label class="cn-flabel">Site <select class="cn-input" data-f="tubeSite">${x.sites.map(t => `<option value="${esc(t.id)}" ${t.id === x.outlet ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select></label>` : '';
    const rows = x.videos.map(v => `<li class="cn-thread"><span class="cn-thread-top"><b>${esc(v.title)}</b><span class="cn-dmuted">${v.minutes ? `${v.minutes} min` : ''}</span></span>
        <span class="cn-thread-last">${esc(v.line.replace(/^"[^"]*" /, ''))}</span>
        <button class="cn-ghost" data-d="tube-watch" data-id="${esc(v.id)}" style="align-self:flex-start">Watch</button></li>`).join('');
    const pager = x.pages > 1 ? `<div class="cn-mrow"><button class="cn-ghost" data-d="tube-page" data-page="${x.page - 1}" ${x.page ? '' : 'disabled'}>‹ Newer</button><span class="cn-dmuted">Page ${x.page + 1} of ${x.pages}</span><button class="cn-ghost" data-d="tube-page" data-page="${x.page + 1}" ${x.page + 1 < x.pages ? '' : 'disabled'}>More ›</button></div>` : '';
    return `${live}${x.watching ? `<section class="cn-tile"><div class="cn-kicker">Watching on ${esc(x.name)}</div><b>${esc(x.watching.title)}</b><div class="cn-dmuted">${esc(x.watching.shows ?? '')}</div><button class="cn-ghost" data-d="tube-stop" style="align-self:flex-start">Stop watching</button></section>` : ''}
      <section class="cn-tile"><div class="cn-kicker">${esc(x.name)}</div>${sites}
        <div class="cn-mrow"><input class="cn-input" data-f="tubeQ" value="${esc(form.tubeQ)}" placeholder="Search ${esc(x.name)}" aria-label="Search ${esc(x.name)}" autocomplete="off"><button class="cn-ghost" data-d="tube-search">Search</button></div>
        <div class="cn-dmuted">${x.search ? `“${esc(x.search)}”: ` : 'Front page: '}${x.total.toLocaleString('en-US')} videos. Looking here is just for you; <b>Watch</b> or <b>Show in the story</b> puts it in the scene.</div>${err}
        ${rows ? `<ul class="cn-needlist">${rows}</ul>` : '<div class="cn-dmuted">Nothing matches.</div>'}${pager}
        <button class="cn-ghost" data-d="tube-show" style="align-self:flex-start">Show in the story</button></section>`;
}

// v0.76: going live on a cam site, and the show's counter while it runs.
function liveView(s) {
    const l = liveModel(s);
    if (!l) return '';
    const err = form.error.live ? `<div class="cn-err" role="alert">${esc(form.error.live)}</div>` : '';
    if (l.live) {
        const tips = l.live.tips.map(t => `<li class="cn-thread"><span class="cn-thread-top"><b>${esc(t.name)}</b><span>${money(t.cents)}</span></span>${t.ask ? `<span class="cn-thread-last">“${esc(t.ask)}”</span>` : ''}</li>`).join('');
        return `<section class="cn-tile"><div class="cn-kicker">LIVE on ${esc(l.live.name)} · ${l.live.minutes} min</div>
            <div><b>${l.live.viewers}</b> watching (peak ${l.live.peak}) · <b>${money(l.live.tipsCents)}</b> in tips</div>
            ${tips ? `<ul class="cn-needlist">${tips}</ul>` : '<div class="cn-dmuted">No tips yet.</div>'}${err}
            <button class="cn-ghost" data-d="tube-golive-end" style="align-self:flex-start">End the show</button></section>`;
    }
    const site = l.sites.find(t => t.id === form.liveSite) ?? l.sites[0];
    const pick = l.sites.length > 1 ? `<label class="cn-flabel">Site <select class="cn-input" data-f="liveSite">${l.sites.map(t => `<option value="${esc(t.id)}" ${t.id === site.id ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select></label>` : '';
    return `<section class="cn-tile"><div class="cn-kicker">Live on ${esc(site.name)}</div>${pick}
        <div class="cn-dmuted">${site.followers} followers${site.last ? ` · last show ${site.last.minutes} min, ${money(site.last.tipsCents)} in tips` : ''}. Viewers and tips come by themselves while you are live.</div>
        <label class="cn-flabel">Show title <input class="cn-input" data-f="liveTitle" value="${esc(form.liveTitle)}" placeholder="Optional" autocomplete="off"></label>${err}
        <button class="cn-gold" data-d="tube-golive" data-id="${esc(site.id)}" style="align-self:flex-start">${icon('camera', 18)}Go live</button></section>`;
}

// ---------- marketing (v0.77) ----------
function marketingView(s) {
    const x = marketingModel(s, form.mktSite || null);
    if (!x) return '<section class="cn-tile"><div class="cn-dmuted">Nothing to market yet: register a channel first.</div></section>';
    const err = form.error.mkt ? `<div class="cn-err" role="alert">${esc(form.error.mkt)}</div>` : '';
    const pick = x.channels.length > 1 ? `<label class="cn-flabel">Channel <select class="cn-input" data-f="mktSite">${x.channels.map(c => `<option value="${esc(c.id)}" ${c.id === x.outlet ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>` : '';
    if (!x.outlet) return `<section class="cn-tile"><div class="cn-kicker">Accounts</div>${x.accounts.map(a => `<div>${esc(a.site)} ${esc(a.handle)}: <b>${a.followers}</b> followers</div>`).join('')}</section>`;
    // Sites and their accounts.
    const siteRows = x.sites.map(t => {
        const a = t.account;
        const right = a ? `<b>${a.followers}</b> follower${a.followers === 1 ? '' : 's'}`
            : t.accounts ? `<span class="cn-mrow"><input class="cn-input" data-mkt-handle="${esc(t.name)}" value="${esc(form.mktHandle[t.name] ?? '')}" placeholder="@handle" aria-label="Handle on ${esc(t.name)}" autocomplete="off" style="max-width:140px">
                <button class="cn-ghost" data-d="mkt-join" data-id="${esc(t.name)}">Make an account</button></span>` : '<span class="cn-dmuted">anonymous posts only</span>';
        const sub = [a ? `${esc(a.handle || 'no handle')} · ${a.posts} post${a.posts === 1 ? '' : 's'}${a.lastPost ? ` · last post ${a.lastPost.views} views (${a.lastPost.fromAcct} from followers)` : ''}` : esc(t.note || ''),
            t.limitPerWeek ? `at most ${t.limitPerWeek} a week` : '', t.banned ? `banned until ${t.banned}` : ''].filter(Boolean).join(' · ');
        return `<li class="cn-thread"><span class="cn-thread-top"><b>${esc(t.name)}</b><span>${right}</span></span><span class="cn-thread-last">${sub}</span></li>`;
    }).join('');
    const sites = x.sites.length ? `<section class="cn-tile"><div class="cn-kicker">Promotion sites and your accounts</div><ul class="cn-needlist">${siteRows}</ul></section>` : '';
    // Post a release now.
    const rel = x.releases.find(r => r.id === form.mktRelease) ?? x.releases[0];
    const post = x.canPost && x.sites.length ? `<section class="cn-tile"><div class="cn-kicker">Post now</div>
        ${x.releases.length ? `<label class="cn-flabel">Video <select class="cn-input" data-f="mktRelease">${x.releases.map(r => `<option value="${esc(r.id)}" ${r.id === rel.id ? 'selected' : ''}>${esc(r.title)}</option>`).join('')}</select></label>
        <div class="cn-mrow" role="group" aria-label="Sites to post on">${x.sites.map(t => `<label class="cn-flabel" style="flex-direction:row;gap:6px;align-items:center"><input type="checkbox" data-mkt-pick="${esc(t.name)}" ${form.mktPick[t.name] ? 'checked' : ''}${t.banned ? ' disabled' : ''}>${esc(t.name)}</label>`).join('')}</div>
        <button class="cn-gold" data-d="mkt-post" style="align-self:flex-start">Post it</button>` : '<div class="cn-dmuted">Nothing posted on this channel yet.</div>'}</section>` : '';
    // Paid ads.
    const adRows = x.ads.map(a => `<li class="cn-thread"><span class="cn-thread-top"><b>${esc(a.name)}</b><span>${money(a.costCents)}</span></span>
        <span class="cn-thread-last">${esc(a.note || '')}${a.live ? ' (during a live show)' : ''}</span>
        ${x.adsOn ? `<span class="cn-mrow"><button class="cn-ghost" data-d="mkt-ad" data-id="${esc(a.id)}" ${a.ready ? '' : 'disabled'}>Run now</button>
        ${a.live ? '' : `<button class="cn-ghost" data-d="mkt-auto" data-id="${esc(a.id)}" aria-pressed="${a.auto}">${a.auto ? '✓ On every release' : 'Run on every release'}</button>`}</span>` : ''}</li>`).join('');
    const ads = x.ads.length ? `<section class="cn-tile"><div class="cn-kicker">Paid ads · ${x.adsOn ? 'on' : 'off'}</div>
        <div class="cn-dmuted">${x.adAccount ? `Paid from ${esc(x.adAccount.name)} (${money(x.adAccount.cents)}).` : 'No account to pay from.'}${x.spendCents ? ` Spent ${money(x.spendCents)}, earned back ${money(x.adNetCents)}.` : ''}</div>
        <ul class="cn-needlist">${adRows}</ul>
        <button class="cn-ghost" data-d="mkt-ads" style="align-self:flex-start">${x.adsOn ? 'Switch ads off' : 'Switch ads on'}</button></section>` : '';
    // Posting agent.
    const agent = x.canPost && x.sites.length ? `<section class="cn-tile"><div class="cn-kicker">Posting agent</div>
        <div class="cn-dmuted">Posts every new release on the sites you tick, within each site's rules.</div>
        <div class="cn-mrow">${x.sites.map(t => `<button class="cn-ghost" data-d="mkt-agent" data-id="${esc(t.name)}" aria-pressed="${t.agent}">${t.agent ? '✓ ' : ''}${esc(t.name)}</button>`).join('')}</div></section>` : '';
    // Traffic.
    const rows = x.traffic.map(t => `<li class="cn-thread"><span class="cn-thread-top"><b>${esc(t.site)}</b><span>${money(t.netCents)}</span></span>
        <span class="cn-thread-last">${t.posts ? `${t.posts} post${t.posts === 1 ? '' : 's'}` : ''}${t.posts && t.ads ? ', ' : ''}${t.ads ? `${t.ads} ad${t.ads === 1 ? '' : 's'}` : ''} · ${t.views} views · ${t.followers} followers · ${t.subs} subs · ${t.buys} bought${t.running ? ' · still running' : ''}</span></li>`).join('');
    const traffic = `<section class="cn-tile"><div class="cn-kicker">Where traffic comes from</div>${rows ? `<ul class="cn-needlist">${rows}</ul>` : '<div class="cn-dmuted">No posts or ads yet.</div>'}
        <button class="cn-ghost" data-d="mkt-tell" style="align-self:flex-start">Put this in my message</button></section>`;
    return `<section class="cn-tile"><div class="cn-kicker">Marketing · ${esc(x.name)}${x.handle ? ` (${esc(x.handle)})` : ''}</div>${pick}${err}</section>${sites}${post}${ads}${agent}${traffic}`;
}

async function mktAction(kind, b) {
    const s = store.current()?.state;
    if (!s || form.busy) return;
    const x = marketingModel(s, form.mktSite || null);
    if (!x?.outlet) return;
    form.error = {};
    const id = b.dataset.id;
    let ops = [], line = '';
    if (kind === 'tell') {
        const t = x.traffic.map(r => `${r.site}: ${r.views} views, ${r.followers} followers, ${r.subs} subs, ${r.buys} bought`).join('; ');
        const a = x.accounts.map(r => `${r.site} ${r.handle}: ${r.followers} followers`).join('; ');
        line = `*I check where our ${x.name} traffic comes from. ${t || 'No posts or ads yet'}.${a ? ` Our accounts: ${a}.` : ''}*`;
    } else if (kind === 'join') {
        const handle = (form.mktHandle[id] ?? '').trim();
        ops = [{ op: 'social.join', site: id, handle }];
        line = `*I make us an account on ${id}${handle ? `: ${handle}` : ''}.*`;
    } else if (kind === 'post') {
        const rel = x.releases.find(r => r.id === form.mktRelease) ?? x.releases[0];
        const sites = x.sites.filter(t => form.mktPick[t.name] && !t.banned).map(t => t.name);
        if (!rel || !sites.length) { form.error.mkt = 'Pick a video and at least one site.'; return render(); }
        ops = [{ op: 'promo.run', outlet: x.outlet, project: rel.id, sites }];
        line = `*I post “${rel.title}” on ${sites.join(' and ')}.*`;
    } else if (kind === 'ads') {
        ops = [{ op: 'ads.set', outlet: x.outlet, on: !x.adsOn }];
        line = x.adsOn ? `*I switch off our paid ads on ${x.name}.*` : `*I switch on paid ads for ${x.name}.*`;
    } else if (kind === 'ad') {
        const a = x.ads.find(y => y.id === id);
        ops = [{ op: 'ad.run', outlet: x.outlet, ad: id }];
        line = `*I pay ${money(a?.costCents ?? 0)} for a ${a?.name ?? 'paid ad'} on ${x.name}.*`;
    } else if (kind === 'auto') {
        const auto = x.ads.filter(a => a.auto).map(a => a.id);
        const on = !auto.includes(id);
        ops = [{ op: 'ads.set', outlet: x.outlet, auto: on ? [...auto, id] : auto.filter(a => a !== id) }];
        line = `*I set ${x.ads.find(a => a.id === id)?.name ?? 'the ad'} to ${on ? 'run on every new release' : 'stop running on new releases'}.*`;
    } else if (kind === 'agent') {
        const now = x.sites.filter(t => t.agent).map(t => t.name);
        const on = !now.includes(id);
        ops = [{ op: 'outlet.set', outlet: x.outlet, autoPromote: on ? [...now, id] : now.filter(t => t !== id) }];
        line = on ? `*I set the posting agent to post our new releases on ${id} too.*` : `*I take ${id} off the posting agent's list.*`;
    } else return;
    form.busy = true;
    render();
    try {
        const { rejected } = ops.length ? await store.commitOps(ops, 'user') : { rejected: [] };
        if (rejected.length) form.error.mkt = rejected.map(r => r.reason).join(' ');
        else {
            if (kind === 'join') delete form.mktHandle[id];
            if (kind === 'post') form.mktPick = {};
            const ta = document.getElementById('send_textarea');
            if (ta) { ta.value = appendLine(ta.value, line); ta.dispatchEvent(new Event('input', { bubbles: true })); }
        }
    } catch (e) { form.error.mkt = e.message; }
    form.busy = false;
    window.dispatchEvent(new Event('cn:changed'));
    render();
}

async function tubeAction(kind, b) {
    const s = store.current()?.state;
    if (!s || form.busy) return;
    form.error = {};
    if (kind === 'golive' || kind === 'golive-end') {
        const ops = kind === 'golive' ? [{ op: 'live.start', outlet: b.dataset.id, title: form.liveTitle.trim() || undefined }] : [{ op: 'live.end' }];
        const name = s.outlets[b.dataset.id]?.name ?? s.outlets[s.live?.outlet]?.name ?? '';
        const line = kind === 'golive' ? `*I go live on ${name}.*` : '*I end the show.*';
        form.busy = true;
        render();
        try {
            const { rejected } = await store.commitOps(ops, 'user');
            if (rejected.length) form.error.live = rejected.map(r => r.reason).join(' ');
            else {
                if (kind === 'golive') form.liveTitle = '';
                const ta = document.getElementById('send_textarea');
                if (ta) { ta.value = appendLine(ta.value, line); ta.dispatchEvent(new Event('input', { bubbles: true })); }
            }
        } catch (e) { form.error.live = e.message; }
        form.busy = false;
        window.dispatchEvent(new Event('cn:changed'));
        return render();
    }
    if (kind === 'search') { form.tubeShown = form.tubeQ.trim(); form.tubePage = 0; return render(); }
    if (kind === 'page') { form.tubePage = Math.max(0, Number(b.dataset.page) || 0); return render(); }
    const x = tubeModel(s, form.tubeSite || null, form.tubeShown, form.tubePage);
    if (!x) return;
    const v = kind === 'watch' ? x.videos.find(y => y.id === b.dataset.id) : null;
    const ops = kind === 'watch' ? [{ op: 'tube.watch', outlet: x.outlet, video: b.dataset.id }]
        : kind === 'show' ? [{ op: 'tube.browse', outlet: x.outlet, search: x.search, page: x.page }]
        : [{ op: 'tube.stop' }];
    const line = kind === 'watch' && v ? `*I put on “${v.title}” on ${x.name}.*` : kind === 'show' ? `*I pull up ${x.name}${x.search ? ` and search “${x.search}”` : ''}.*` : '*I stop the video.*';
    form.busy = true;
    render();
    try {
        const { rejected } = await store.commitOps(ops, 'user');
        if (rejected.length) form.error.tube = rejected.map(r => r.reason).join(' ');
        else {
            const ta = document.getElementById('send_textarea');
            if (ta) { ta.value = appendLine(ta.value, line); ta.dispatchEvent(new Event('input', { bubbles: true })); }
            globalThis.toastr?.success('It is in the scene and in your message.', '', { timeOut: 2000 });
        }
    } catch (e) { form.error.tube = e.message; }
    form.busy = false;
    window.dispatchEvent(new Event('cn:changed'));
    render();
}

// ---------- texts (v0.57) ----------
function textsView(s) {
    const x = textsModel(s);
    if (!x) return '<div class="cn-empty">This chat has no player character to text from.</div>';
    const err = k => (form.error[k] ? `<div class="cn-err" role="alert">${esc(form.error[k])}</div>` : '');
    const contacts = `<datalist id="cn-d-contacts">${x.contacts.map(n => `<option value="${esc(n)}">`).join('')}</datalist>`;
    const thread = form.thread && x.threads.find(t => t.name.toLowerCase() === form.thread.toLowerCase());
    if (form.thread) {
        const name = thread?.name ?? form.thread;
        let day = '';
        const bubbles = (thread?.messages ?? []).map(mm => {
            const sep = mm.day !== day ? `<div class="cn-day">${esc(new Date(`${mm.day}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric', timeZone: 'UTC' }))}</div>` : '';
            day = mm.day;
            return `${sep}<div class="cn-bubble ${mm.mine ? 'me' : ''}">${esc(mm.text)}<span>${esc(mm.when)}</span></div>`;
        }).join('');
        const wait = x.waits.find(w => w.mine && w.from.toLowerCase() === name.toLowerCase());
        return `<section class="cn-tile cn-phone"><div class="cn-phone-head"><button class="cn-ghost" data-d="thread-back" aria-label="All texts">‹ Texts</button><b>${esc(name)}</b></div>
            <div class="cn-bubbles">${bubbles || '<div class="cn-dmuted">No texts with them yet.</div>'}</div>
            ${wait ? `<div class="cn-dmuted">Waiting on a reply${wait.due ? ' · it could come any moment' : ''}.</div>` : ''}
            <div class="cn-compose"><textarea class="cn-input" rows="2" data-f="textBody" placeholder="Text ${esc(name.split(' ')[0])}" aria-label="Text to ${esc(name)}">${esc(form.textBody)}</textarea>
            <button class="cn-gold" data-d="send-text" ${form.busy ? 'disabled' : ''}>Send</button></div>${err('text')}
            <div class="cn-dmuted">Sending records the text and adds it to your message, so the story sees it when you send.</div></section>`;
    }
    const rows = x.threads.map(t => `<li><button class="cn-thread" data-d="thread" data-id="${esc(t.name)}">
        <span class="cn-thread-top"><b>${esc(t.name)}</b><span class="cn-dmuted">${esc(t.last.when)}</span></span>
        <span class="cn-thread-last ${t.unread ? 'unread' : ''}">${t.unread ? `<i class="cn-unread-dot"></i>${t.unread} new · ` : ''}${t.last.mine ? 'You: ' : ''}${esc(t.last.text)}</span></button></li>`).join('');
    const waits = x.waits.map(w => `<li class="cn-drow"><span><b>${esc(w.who.split(' ')[0])}</b> waits on <b>${esc(w.from)}</b><br><span class="cn-dmuted">${esc(w.about)} · since ${esc(w.since)}${w.due ? ' · reply due now' : ''}</span></span>
        <span><button class="cn-ghost" data-d="await-done" data-from="${esc(w.from)}" data-who="${esc(w.who)}" data-how="answered">Answered</button>
        <button class="cn-ghost" data-d="await-done" data-from="${esc(w.from)}" data-who="${esc(w.who)}" data-how="dropped">Stop waiting</button></span></li>`).join('');
    return `${contacts}<section class="cn-tile"><div class="cn-kicker">New text from ${esc(x.me)}</div>
        <label class="cn-flabel">To <input class="cn-input" list="cn-d-contacts" data-f="textTo" value="${esc(form.textTo)}" placeholder="Name" autocomplete="off"></label>
        <textarea class="cn-input" rows="2" data-f="textBody" placeholder="Message" aria-label="Message">${esc(form.textBody)}</textarea>
        <button class="cn-gold" data-d="send-text" style="align-self:flex-start" ${form.busy ? 'disabled' : ''}>Send</button>${err('text')}</section>
      <section class="cn-tile"><div class="cn-kicker">Conversations</div>${rows ? `<ul class="cn-needlist">${rows}</ul>` : '<div class="cn-dmuted">No texts yet. People can text when they have a reason; replies you are waiting on come by themselves.</div>'}</section>
      <section class="cn-tile"><div class="cn-kicker">Waiting on a reply</div>${waits ? `<ul class="cn-list">${waits}</ul>` : '<div class="cn-dmuted">Nobody is waiting on a reply.</div>'}
        <details class="cn-addwait"><summary>Someone is waiting on a reply…</summary>
          <label class="cn-flabel">Who is waiting <select class="cn-input" data-f="waitWho">${x.people.map(n => `<option ${n === form.waitWho ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></label>
          <label class="cn-flabel">From <input class="cn-input" list="cn-d-contacts" data-f="waitFrom" value="${esc(form.waitFrom)}" placeholder="Name, office or business"></label>
          <label class="cn-flabel">About <input class="cn-input" data-f="waitAbout" value="${esc(form.waitAbout)}" placeholder="paying the rent in installments"></label>
          <button class="cn-ghost" data-d="await-add">Add</button>${err('wait')}
          <div class="cn-dmuted">The reply comes by itself at a believable time, as a text; the story writes what it says.</div></details></section>`;
}

async function textAction(kind, b) {
    const s = store.current()?.state;
    if (!s || form.busy) return;
    form.error = {};
    let ops, line = null, key = kind === 'await-add' ? 'wait' : 'text';
    if (kind === 'send-text') {
        const r = sendTextOps(s, { to: form.thread ?? form.textTo, text: form.textBody });
        if (r.error) { form.error.text = r.error; return render(); }
        ({ ops, line } = r);
    } else if (kind === 'await-add') {
        if (!form.waitFrom.trim() || !form.waitAbout.trim()) { form.error.wait = 'Fill in who it is from and what it is about.'; return render(); }
        ops = [{ op: 'await.add', who: form.waitWho || textsModel(s)?.people[0], from: form.waitFrom.trim(), about: form.waitAbout.trim() }];
    } else if (kind === 'await-done') {
        ops = [{ op: 'await.done', who: b.dataset.who, from: b.dataset.from, how: b.dataset.how }];
    } else if (kind === 'read') {
        ops = [{ op: 'text.read', who: s.characters[Object.values(s.characters).find(c => c.player)?.id]?.name, from: b }];
    }
    form.busy = kind !== 'read';
    if (form.busy) render();
    try {
        const { rejected } = await store.commitOps(ops, 'user');
        if (rejected.length) form.error[key] = rejected.map(x => x.reason).join(' ');
        else if (kind === 'send-text') {
            if (!form.thread) form.thread = form.textTo.trim();
            form.textBody = ''; form.textTo = '';
            const ta = document.getElementById('send_textarea');
            if (ta && line) { ta.value = appendLine(ta.value, line); ta.dispatchEvent(new Event('input', { bubbles: true })); }
            globalThis.toastr?.success('Text sent. It is in your message too.', '', { timeOut: 2000 });
        } else if (kind === 'await-add') { form.waitFrom = ''; form.waitAbout = ''; }
    } catch (e) {
        form.error[key] = e.message;
    }
    form.busy = false;
    window.dispatchEvent(new Event('cn:changed'));
    render();
}

function openThread(name) {
    view = 'texts';
    form.thread = name;
    form.textBody = '';
    form.error = {};
    render();
    const s = store.current()?.state;
    const t = s && textsModel(s)?.threads.find(x => x.name === name);
    if (t?.unread) textAction('read', t.id);
}

// ---------- photos and videos (v0.58) ----------
const KIND_LABEL = { photo: 'Photo', video: 'Video', audio: 'Voice clip' };
const PURPOSE_LABEL = { private: 'Private', channel: 'For the channel', other: 'Other' };
const WHO_TAG = { outside: 'outside this story', resident: 'in town' };

function mediaView(s) {
    const x = mediaModel(s);
    if (!x) return '<div class="cn-empty">This chat has no player character.</div>';
    const err = k => (form.error[k] ? `<div class="cn-err" role="alert">${esc(form.error[k])}</div>` : '');
    const opt = (v, label, cur) => `<option value="${esc(v)}" ${v === cur ? 'selected' : ''}>${esc(label)}</option>`;
    const people = `<datalist id="cn-d-mpeople">${[...x.people, ...(textsModel(s)?.contacts ?? [])].filter((v, i, a) => a.indexOf(v) === i).map(n => `<option value="${esc(n)}">`).join('')}</datalist>`;
    const places = `<datalist id="cn-d-mdev">${x.devices.map(d => `<option value="${esc(d.label)}">`).join('')}</datalist>`;
    const myDevices = x.devices.filter(d => d.mine);
    const record = `<section class="cn-tile"><div class="cn-kicker">Take a photo or video (${esc(x.me)})</div>
        <div class="cn-mrow"><label class="cn-flabel">Kind <select class="cn-input" data-f="mKind">${['photo', 'video', 'audio'].map(k => opt(k, KIND_LABEL[k], form.mKind)).join('')}</select></label>
          <label class="cn-flabel">On <select class="cn-input" data-f="mOn">${(myDevices.length ? myDevices : [{ id: '', label: 'My phone' }]).map(d => opt(d.id, d.label, form.mOn)).join('')}</select></label></div>
        <label class="cn-flabel">What it is <input class="cn-input" data-f="mTitle" value="${esc(form.mTitle)}" placeholder="In the green dress, from the doorway" autocomplete="off"></label>
        <div class="cn-mrow"><label class="cn-flabel">Who is in it <input class="cn-input" list="cn-d-mpeople" data-f="mShows" value="${esc(form.mShows)}" placeholder="Names, comma between" autocomplete="off"></label>
          <label class="cn-flabel">For <select class="cn-input" data-f="mPurpose">${['private', 'channel', 'other'].map(k => opt(k, PURPOSE_LABEL[k], form.mPurpose)).join('')}</select></label></div>
        <button class="cn-gold" data-d="media-do-record" style="align-self:flex-start" ${form.busy ? 'disabled' : ''}>${icon('camera', 18)}Record it</button>${err('record')}
        <div class="cn-dmuted">Records it on your device and adds a line to your message. Photos and takes from the story's cameras appear here by themselves.</div></section>`;
    const cards = x.list.map(i => {
        const open = form.mOpen === i.id;
        const head = `<button class="cn-mhead" data-d="media-open" data-id="${esc(i.id)}" aria-expanded="${open}">
            <span class="cn-mkind" aria-hidden="true">${icon(i.kind === 'photo' ? 'camera' : i.kind === 'audio' ? 'chat' : 'camera', 20)}</span>
            <span><span class="cn-mtitle">${esc(i.title)}</span><span class="cn-dmuted">${esc(KIND_LABEL[i.kind])} · ${esc(i.when)}${i.minutes ? ` · ${i.minutes} min` : ''} · ${i.copies.length ? `${i.copies.length} cop${i.copies.length === 1 ? 'y' : 'ies'}` : 'deleted'}</span></span></button>`;
        if (!open) return `<div class="cn-mcard">${head}</div>`;
        const tag = h => h ? `${esc(h.name)}${WHO_TAG[h.kind] ? `<span class="cn-tag ${h.kind}">${WHO_TAG[h.kind]}</span>` : ''}` : '';
        const copies = i.copies.map(c => `<li><span>${esc(c.label)}${c.online ? `<span class="cn-tag online">${c.public ? 'public' : 'online, private'}</span>` : ''}${c.holder && !c.label.startsWith(c.holder.name.split(' ')[0]) ? ` · ${tag(c.holder)}` : ''}</span>
            <button class="cn-ghost" data-d="media-do-delete" data-copy="${esc(c.id)}" aria-label="Delete the copy on ${esc(c.label)}">${c.online ? 'Take down' : 'Delete'}</button></li>`).join('');
        const facts = `<dl class="cn-mfacts">
            <dt>Recorded by</dt><dd>${esc(i.by.join(' and ') || 'not known')}</dd>
            ${i.shows.length ? `<dt>Shows</dt><dd>${esc(i.shows.join(', '))}</dd>` : ''}
            <dt>For</dt><dd>${esc(PURPOSE_LABEL[i.purpose])}${i.project ? ` · ${esc(i.project)}${i.posted ? ' (posted)' : ' (not posted)'}` : ''}</dd>
            <dt>Who has it</dt><dd>${i.holders.length ? i.holders.map(tag).join(', ') : 'Nobody (shared or online only)'}</dd></dl>`;
        const acts = [['send', 'Send'], ['copy', 'Copy or move'], ['upload', 'Upload'], ['edit', 'For…']]
            .map(([k, l]) => `<button class="cn-ghost ${form.mAct === k ? 'on' : ''}" data-d="media-act" data-act="${k}" aria-pressed="${form.mAct === k}">${l}</button>`).join('');
        let panel = '';
        if (form.mAct === 'send') panel = `<div class="cn-mform"><div class="cn-mrow">
              <label class="cn-flabel">To <input class="cn-input" list="cn-d-mpeople" data-f="mTo" value="${esc(form.mTo)}" placeholder="Name" autocomplete="off"></label>
              <label class="cn-flabel">How <select class="cn-input" data-f="mVia">${[['text', 'Text'], ['email', 'Email'], ['airdrop', 'AirDrop'], ['message', 'Message app']].map(([k, l]) => opt(k, l, form.mVia)).join('')}</select></label></div>
            <label class="cn-flabel">Caption <input class="cn-input" data-f="mCaption" value="${esc(form.mCaption)}" placeholder="Optional" autocomplete="off"></label>
            <button class="cn-gold" data-d="media-do-send" style="align-self:flex-start" ${form.busy ? 'disabled' : ''}>Send</button>
            <div class="cn-dmuted">By text it also shows in your texts with them.</div></div>`;
        else if (form.mAct === 'copy') panel = `<div class="cn-mform">
            <label class="cn-flabel">To <input class="cn-input" list="cn-d-mdev" data-f="mDest" value="${esc(form.mDest)}" placeholder="A device, or anywhere: a thumb drive in the glovebox" autocomplete="off"></label>
            <label class="cn-flabel">From <select class="cn-input" data-f="mFrom">${opt('', 'Keep the original (copy)', form.mFrom)}${i.copies.filter(c => !c.online).map(c => opt(c.label, `Move it off ${c.label}`, form.mFrom)).join('')}</select></label>
            <button class="cn-gold" data-d="media-do-copy" style="align-self:flex-start" ${form.busy ? 'disabled' : ''}>${form.mFrom ? 'Move' : 'Copy'}</button></div>`;
        else if (form.mAct === 'upload') panel = `<div class="cn-mform"><div class="cn-mrow">
              <label class="cn-flabel">Where <input class="cn-input" data-f="mSite" value="${esc(form.mSite)}" placeholder="Cloud folder, server, a site" autocomplete="off"></label>
              <label class="cn-flabel">Who can see it <select class="cn-input" data-f="mPublic">${opt('', 'Private', form.mPublic)}${opt('1', 'Public', form.mPublic)}</select></label></div>
            <button class="cn-gold" data-d="media-do-upload" style="align-self:flex-start" ${form.busy ? 'disabled' : ''}>Upload</button>
            <div class="cn-dmuted">Selling it on the channel is a release in the fan desk; this is a plain upload.</div></div>`;
        else if (form.mAct === 'edit') panel = `<div class="cn-mform"><div class="cn-mactions">${['private', 'channel', 'other'].map(k => `<button class="cn-ghost ${i.purpose === k ? 'on' : ''}" data-d="media-do-purpose" data-p="${k}">${PURPOSE_LABEL[k]}</button>`).join('')}</div>
            <button class="cn-ghost" data-d="media-do-delete" data-all="1" style="align-self:flex-start">Delete every copy</button></div>`;
        const pics = shotsPanel(i);
        const logs = i.log.length ? `<details><summary class="cn-dmuted">History</summary><ul class="cn-mlog">${i.log.map(l => `<li>${esc(l.when)} · ${esc(l.text)}</li>`).join('')}</ul></details>` : '';
        return `<div class="cn-mcard open">${head}<div class="cn-mbody">${facts}
            <div class="cn-kicker">Copies</div>${copies ? `<ul class="cn-copies">${copies}</ul>` : '<div class="cn-dmuted">No copies left.</div>'}
            <div class="cn-mactions">${acts}</div>${panel}${err('item')}${pics}${logs}</div></div>`;
    }).join('');
    return `${people}${places}${record}<section class="cn-tile cn-media"><div class="cn-kicker">Photos and videos</div>
        ${cards || '<div class="cn-dmuted">Nothing recorded yet. When someone takes a photo or video in the story, it shows here.</div>'}</section>`;
}

// ---------- v0.79: picture prompts for a photo or video ----------
function shotsPanel(i) {
    const sh = form.mShots;
    if (!sh || sh.id !== i.id) {
        return `<div class="cn-mactions"><button class="cn-ghost" data-d="shot-open" data-id="${esc(i.id)}" ${form.busy ? 'disabled' : ''}>${icon('camera', 16)}Picture prompts</button></div>`;
    }
    if (sh.error) return `<div class="cn-err" role="alert">${esc(sh.error)}</div>`;
    if (!sh.frames.length) return '<div class="cn-dmuted">No moment in this chat matches it (it may come from a deleted reply).</div>';
    const art = mediaArt(i.id);
    const live = liveStills(i.id).slice().reverse();
    const liveRow = live.length ? `<div class="cn-kicker">Stills taken while filming</div><div class="cn-shot-pics">${live.map(u => `<a href="${esc(u)}" target="_blank" rel="noopener"><img class="cn-shot-img" src="${esc(u)}" alt="Still" loading="lazy"></a>`).join('')}</div>` : '';
    const rows = sh.frames.map((f, n) => {
        const pics = (art[f.key] ?? []).slice().reverse().map(u => `<a href="${esc(u)}" target="_blank" rel="noopener"><img class="cn-shot-img" src="${esc(u)}" alt="${esc(f.label)}" loading="lazy"></a>`).join('');
        const p = f.p;
        return `<li class="cn-shot"><div class="cn-mtitle">${esc(f.label)}</div>
            ${pics ? `<div class="cn-shot-pics">${pics}</div>` : ''}
            ${p ? `<details><summary class="cn-dmuted">Prompt (${p.width}×${p.height})</summary><div class="cn-shot-text">${esc(p.prompt)}</div>${p.video ? `<div class="cn-kicker">For a video tool</div><div class="cn-shot-text">${esc(p.video)}</div>` : ''}</details>` : ''}
            ${p?.warnings?.length ? `<div class="cn-dmuted">${p.warnings.map(esc).join(' ')}</div>` : ''}
            <div class="cn-mactions"><button class="cn-gold" data-d="shot-gen" data-n="${n}" ${form.busy ? 'disabled' : ''}>${sh.busy === n ? 'Generating…' : 'Generate'}</button>
            <button class="cn-ghost" data-d="shot-copy" data-n="${n}">Copy prompt</button>
            ${p?.video ? `<button class="cn-ghost" data-d="shot-copyv" data-n="${n}">Copy video prompt</button>` : ''}</div></li>`;
    }).join('');
    return `${liveRow}<div class="cn-kicker">Pictures of it</div><ul class="cn-shots">${rows}</ul>
        <div class="cn-dmuted">Each moment is rebuilt from the story as it stood then, with what the camera saw. The prompt style is in Continuum Next's settings.</div>
        <div class="cn-mactions"><button class="cn-ghost" data-d="shot-close">Hide picture prompts</button></div>`;
}

async function shotAction(kind, b) {
    if (kind === 'close') { form.mShots = null; return render(); }
    if (kind === 'open') {
        form.busy = true;
        render();
        try {
            const frames = mediaFrames(b.dataset.id).map(f => ({ ...f, p: framePrompts(f) }));
            form.mShots = { id: b.dataset.id, frames, busy: null };
        } catch (err) {
            form.mShots = { id: b.dataset.id, frames: [], error: `Could not rebuild it: ${err?.message ?? err}` };
        } finally { form.busy = false; }
        return render();
    }
    const sh = form.mShots;
    const f = sh?.frames?.[Number(b.dataset.n)];
    if (!f) return;
    if (kind === 'copy' || kind === 'copyv') {
        const text = kind === 'copy' ? f.p?.prompt : f.p?.video;
        try { await navigator.clipboard.writeText(text ?? ''); globalThis.toastr?.success('Prompt copied', '', { timeOut: 1500 }); } catch { globalThis.toastr?.warning('Copy is blocked here; open Prompt and copy it by hand'); }
        return;
    }
    if (kind === 'gen') {
        if (form.busy) return;
        form.busy = true; sh.busy = Number(b.dataset.n);
        render();
        try { await generateFrame(sh.id, f); } catch (err) { globalThis.toastr?.error(String(err?.message ?? err)); } finally { form.busy = false; sh.busy = null; }
        return render();
    }
}

async function mediaAction(kind, b) {
    const s = store.current()?.state;
    if (!s || form.busy) return;
    form.error = {};
    const media = form.mOpen;
    const devLabel = l => mediaModel(s).devices.find(d => d.label.toLowerCase() === String(l).trim().toLowerCase())?.id ?? l;
    let r, key = kind === 'record' ? 'record' : 'item';
    if (kind === 'record') r = recordMediaOps(s, { kind: form.mKind, title: form.mTitle, shows: form.mShows.split(',').map(x => x.trim()).filter(Boolean), on: form.mOn || undefined, purpose: form.mPurpose });
    else if (kind === 'send') r = sendMediaOps(s, { media, to: form.mTo, via: form.mVia, caption: form.mCaption });
    else if (kind === 'copy') r = copyMediaOps(s, { media, to: devLabel(form.mDest), from: form.mFrom ? devLabel(form.mFrom) : undefined, move: !!form.mFrom });
    else if (kind === 'upload') r = uploadMediaOps(s, { media, to: form.mSite, isPublic: !!form.mPublic });
    else if (kind === 'delete') r = deleteMediaOps(s, { media, copy: b.dataset.copy, all: !!b.dataset.all });
    else if (kind === 'purpose') r = { ops: [{ op: 'media.set', media, purpose: b.dataset.p }], line: null };
    if (r.error) { form.error[key] = r.error; return render(); }
    if (kind === 'delete' && b.dataset.all && !globalThis.confirm?.('Delete every copy? Anyone it was sent to keeps theirs only if you leave their copy here.')) return;
    form.busy = true;
    render();
    try {
        const { rejected } = await store.commitOps(r.ops, 'user');
        if (rejected.length) form.error[key] = rejected.map(x => x.reason).join(' ');
        else {
            const ta = document.getElementById('send_textarea');
            if (ta && r.line) { ta.value = appendLine(ta.value, r.line); ta.dispatchEvent(new Event('input', { bubbles: true })); }
            if (kind === 'record') { form.mTitle = ''; form.mShows = ''; form.mOpen = Object.values(store.current().state.media ?? {}).at(-1)?.id ?? null; }
            if (kind === 'send') { form.mTo = ''; form.mCaption = ''; }
            if (kind === 'copy') { form.mDest = ''; form.mFrom = ''; }
            if (kind === 'upload') form.mSite = '';
            form.mAct = null;
            if (r.line) globalThis.toastr?.success('Done. It is in your message too.', '', { timeOut: 1800 });
        }
    } catch (e) {
        form.error[key] = e.message;
    }
    form.busy = false;
    window.dispatchEvent(new Event('cn:changed'));
    render();
}

// ---------- platform prices (v0.58.1) ----------
// v0.95: cash out what has cleared, like a creator site's "Withdraw"; held sales stay held.
function cashButton(x) {
    const when = x.nextClear ? new Date(toMs(x.nextClear)).toLocaleString('en-US', { weekday: 'long', hour: 'numeric', minute: '2-digit', timeZone: 'UTC' }) : '';
    const err = form.error.cash ? `<div class="cn-err" role="alert">${esc(form.error.cash)}</div>` : '';
    const short = x.minPayout && x.cleared < x.minPayout;
    const why = !x.cleared ? `Nothing has cleared yet${when ? `; the next sales clear ${when}` : ''}.`
        : short ? `${x.name} pays out from ${dollars(x.minPayout)}${when ? `; more clears ${when}` : ''}.` : `Goes to ${x.payoutTo || 'the payout account'} now${when ? `; more clears ${when}` : ''}.`;
    return `${err}<button class="cn-gold" data-d="cashout" data-id="${esc(x.id)}" ${!x.cleared || short || form.busy ? 'disabled' : ''} style="align-self:flex-start">Cash out ${esc(dollars(x.cleared))}</button>
        <div class="cn-dmuted">${esc(why)}</div>`;
}

function cashTile(x) {
    return `<section class="cn-tile"><div class="cn-kicker">Earnings</div>
        <dl class="cn-mfacts"><dt>Ready to cash out</dt><dd><b>${esc(dollars(x.cleared))}</b></dd><dt>On hold</dt><dd>${esc(dollars(x.holding))}</dd><dt>Paid out</dt><dd>${esc(dollars(x.paid))}</dd></dl>
        ${cashButton(x)}</section>`;
}

async function cashOut(id) {
    form.error = {};
    form.busy = true;
    render();
    try {
        const before = studioModel(store.current().state)?.cleared ?? 0;
        const { rejected } = await store.commitOps([{ op: 'outlet.payout', outlet: id }], 'user');
        if (rejected.length) form.error.cash = rejected.map(x => x.reason).join(' ');
        else globalThis.toastr?.success(`Cashed out ${dollars(before)}`, '', { timeOut: 2500 });
    } catch (e) {
        form.error.cash = String(e?.message ?? e);
    } finally {
        form.busy = false;
        render();
    }
}

function pricesTile(x) {
    const p = x.prices;
    if (!p) return '';
    const err = form.error.prices ? `<div class="cn-err" role="alert">${esc(form.error.prices)}</div>` : '';
    const show = (c, k) => p.suggested.includes(k) ? `<span class="cn-dmuted">not chosen</span> <span class="cn-dmuted">(${esc(x.name)} suggests ${esc(dollars(c))})</span>` : `<b>${esc(dollars(c))}</b>`;
    const rows = `<dl class="cn-mfacts"><dt>Per video</dt><dd>${show(p.video, 'price')}</dd>${p.sub != null ? `<dt>Subscription</dt><dd>${show(p.sub, 'sub')}${p.suggested.includes('sub') ? '' : ' a month'}</dd>` : ''}</dl>`;
    const undecided = !p.open.length && !x.releases
        ? `<button class="cn-ghost" data-d="prices-undecided" title="For a chat started before prices were tracked as your choice">We never actually chose these</button>` : '';
    return `<section class="cn-tile"><div class="cn-kicker">Prices${p.open.length ? ' <span class="cn-badge">to decide</span>' : ''}</div>${rows}
        <details class="cn-addwait" ${p.open.length ? 'open' : ''}><summary>${p.open.length ? 'Set the prices you decided on' : 'Change prices'}</summary>
          <div class="cn-mrow"><label class="cn-flabel">Per video ($) <input class="cn-input" inputmode="decimal" data-f="pVideo" value="${esc(form.pVideo)}" placeholder="${esc((p.video / 100).toFixed(2))}"></label>
          ${p.sub != null ? `<label class="cn-flabel">Per month ($) <input class="cn-input" inputmode="decimal" data-f="pSub" value="${esc(form.pSub)}" placeholder="${esc((p.sub / 100).toFixed(2))}"></label>` : ''}</div>
          <button class="cn-gold" data-d="prices-set" style="align-self:flex-start" ${form.busy ? 'disabled' : ''}>Save prices</button>${err}
          <div class="cn-dmuted">Saving adds a line to your message, so the story knows. Or talk it over in the story; the tracker records what you agree on.</div></details>
        ${undecided}</section>`;
}

async function priceAction(kind) {
    const s = store.current()?.state;
    const x = s && studioModel(s, cfg());
    if (!x || form.busy) return;
    form.error = {};
    const r = kind === 'prices-set' ? priceOps(s, { outlet: x.id, video: form.pVideo, sub: form.pSub }) : undecidedPriceOps(s, x.id);
    if (r.error) { form.error.prices = r.error; return render(); }
    form.busy = true;
    render();
    try {
        const { rejected } = await store.commitOps(r.ops, 'user');
        if (rejected.length) form.error.prices = rejected.map(e => e.reason).join(' ');
        else {
            form.pVideo = ''; form.pSub = '';
            const ta = document.getElementById('send_textarea');
            if (ta && r.line) { ta.value = appendLine(ta.value, r.line); ta.dispatchEvent(new Event('input', { bubbles: true })); }
            globalThis.toastr?.success(r.line ? 'Prices saved. It is in your message too.' : 'Marked as not decided. The story will bring it up.', '', { timeOut: 2200 });
        }
    } catch (e) {
        form.error.prices = e.message;
    }
    form.busy = false;
    window.dispatchEvent(new Event('cn:changed'));
    render();
}

// ---------- portraits (v0.59) ----------
let portraitBusy = null; // the name whose photo is uploading
let portraitError = '';

function portraitsEditor() {
    const s = store.isActive() ? store.current()?.state : null;
    if (!s) return '';
    const people = portraitPeople(s, cfg());
    const rows = people.map(p => `<div class="cn-prow">
        <div class="cn-pthumb" ${p.url ? `style="background-image:url('${esc(p.url)}');background-position:center ${p.y}%"` : ''}>${p.url ? '' : 'No photo'}</div>
        <div class="cn-pctl"><b>${esc(p.name)}${p.player ? ' <span class="cn-dmuted">(you)</span>' : ''}</b>
          <span class="cn-dmuted">${p.custom ? 'Your photo' : p.url ? 'The campaign’s picture' : 'No picture yet'}</span>
          <div class="cn-pbtns"><label class="cn-ghost cn-filebtn">${portraitBusy === p.name ? 'Uploading…' : p.url ? 'Replace photo' : 'Choose photo'}
              <input type="file" accept="image/*" data-portrait-file="${esc(p.name)}" aria-label="Choose a photo for ${esc(p.name)}" ${portraitBusy ? 'disabled' : ''}></label>
            ${p.custom ? `<button class="cn-ghost" data-d="portrait-reset" data-id="${esc(p.name)}">Use the campaign’s</button>` : ''}</div>
          ${p.url ? `<label class="cn-flabel">Framing (top to bottom)<input type="range" class="cn-prange" min="0" max="100" value="${p.y}" data-portrait-y="${esc(p.name)}" aria-label="Framing for ${esc(p.name)}"></label>` : ''}</div></div>`).join('');
    return `<div id="cn-d-portraits"><div class="cn-kicker">Portraits</div>
        <div class="cn-dmuted">Your own photos replace the campaign’s, for this campaign, on every device. The photo button on the portrait brings you here; the arrow button switches whose portrait is shown.</div></div>
        ${portraitError ? `<div class="cn-err" role="alert">${esc(portraitError)}</div>` : ''}${rows}`;
}

/** Save portrait changes ({ name: { url, y, file } | null }) and/or who the tile shows. */
function savePortraits(changes, pick) {
    const st = store.settings();
    const k = campKey();
    if (changes) {
        const mine = { ...(st.portraits?.[k] ?? {}) };
        for (const [n, v] of Object.entries(changes)) { if (v) mine[n] = v; else delete mine[n]; }
        st.portraits = { ...(st.portraits ?? {}), [k]: mine };
    }
    if (pick !== undefined) st.portraitPick = { ...(st.portraitPick ?? {}), [k]: pick };
    store.saveSettings();
    render();
}

const slug = t => String(t).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'x';

/** Shrink to at most 1400 px on the long side, as WebP (JPEG where WebP is not supported). */
async function shrink(file) {
    const img = await createImageBitmap(file);
    const k = Math.min(1, 1400 / Math.max(img.width, img.height));
    const c = document.createElement('canvas');
    c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    img.close?.();
    let blob = await new Promise(r => c.toBlob(r, 'image/webp', 0.86));
    let ext = 'webp';
    if (!blob || blob.type !== 'image/webp') { blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.88)); ext = 'jpg'; }
    if (!blob) throw new Error('This picture could not be read.');
    return { blob, ext };
}

async function filesApi(path, body) {
    const h = store.ctx()?.getRequestHeaders?.() ?? { 'Content-Type': 'application/json' };
    const res = await fetch(`/api/files/${path}`, { method: 'POST', headers: h, body: JSON.stringify(body) });
    if (!res.ok) throw new Error(`The server refused it (${res.status})`);
    return res;
}

async function uploadPortrait(name, file, input) {
    if (!file || portraitBusy) return;
    portraitError = '';
    if (!/^image\//.test(file.type)) { portraitError = 'That is not a picture.'; return render(); }
    if (file.size > 40e6) { portraitError = 'That picture is too large (over 40 MB).'; return render(); }
    portraitBusy = name;
    render();
    try {
        const { blob, ext } = await shrink(file);
        const bytes = new Uint8Array(await blob.arrayBuffer());
        let bin = '';
        for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
        const fname = `continuum-portrait-${slug(campKey())}-${slug(name)}-${Date.now().toString(36)}.${ext}`;
        await filesApi('upload', { name: fname, data: btoa(bin) });
        const old = cfg().portraits[name];
        savePortraits({ [name]: { url: `/user/files/${fname}`, file: fname, y: old?.y ?? 16 } });
        if (old?.file) filesApi('delete', { path: `/user/files/${old.file}` }).catch(() => {});
        globalThis.toastr?.success(`${name.split(' ')[0]}'s portrait updated.`, '', { timeOut: 1800 });
    } catch (e) {
        portraitError = `Could not use that picture: ${e.message}`;
    }
    portraitBusy = null;
    if (input) input.value = '';
    render();
}

function resetPortrait(name) {
    const old = cfg().portraits[name];
    savePortraits({ [name]: null });
    if (old?.file) filesApi('delete', { path: `/user/files/${old.file}` }).catch(() => {});
}

// ---------- shoots: the full planner (v0.62) ----------
/** Open the full planner (from the quick planner or the action bar): a new plan, or the Shoots list. */
export function openShoots(newPlan = false) {
    const s = store.isActive() ? store.current()?.state : null;
    if (newPlan && s && !draft) draft = shootDraft(s);
    openDash('shoots');
}

const KEEP = { title: 120, idea: 400, wardrobe: 300, props: 300 };

function shootSummary(sh) {
    const l = sh.length;
    const bits = [sh.private ? 'private' : 'channel'];
    if (sh.beats.length) bits.push(`${sh.beats.length} beat${sh.beats.length === 1 ? '' : 's'}`);
    if (sh.status === 'planned') { if (l.planned) bits.push(`~${l.planned} min`); }
    else bits.push(`${l.footage} min filmed`, `cut ~${l.final}${l.planned ? ` of ~${l.planned}` : ''} min`);
    if (sh.cast.length) bits.push(sh.cast.join(' & '));
    return bits.join(' · ');
}

/** Typing in the planner: kept in the draft, no redraw (focus and the keyboard stay put). */
function shootInput(t) {
    const ds = t.dataset ?? {};
    if (ds.sd) {
        const k = ds.sd;
        draft[k] = k === 'private' ? t.value === 'private' : KEEP[k] ? t.value.slice(0, KEEP[k]) : t.value;
        return true;
    }
    if (ds.sdb != null) { const b = draft.beats[+ds.sdb]; if (b) b[ds.k] = t.value; return true; }
    if (ds.sdr) { draft.roles[ds.sdr] = t.value; return true; }
    if (ds.sdAdd !== undefined) { if (t.value) draft.roles[t.value] = 'cast'; return true; }
    if (ds.sdConcept !== undefined) {
        if (t.tagName === 'SELECT' && draft.concept !== t.value) {
            const s = store.current()?.state;
            if (s && (!draft.beats.some(b => String(b.text).trim()) || globalThis.confirm?.('Replace your beats with this kind of video\'s?') !== false)) draft = applyConcept(s, draft, t.value);
        }
        return true;
    }
    return false;
}

function lengthHtml(d) {
    const l = draftLength(d);
    if (!l.planned) return '<span class="cn-dmuted">Add beats or a target length to see how long the video runs.</span>';
    return `<span>Planned <b>~${l.planned} min</b></span>${l.sum != null && l.target ? `<span>Beats add up to ~${l.sum} min</span>` : ''}<span>Likely final cut <b>~${l.final} min</b></span>${l.note ? `<span class="cn-sd-warn">${esc(l.note)}</span>` : ''}`;
}

function updateTotal() {
    const el = root?.querySelector('[data-sd-total]');
    if (el) el.innerHTML = lengthHtml(draft);
}

function shootsView(s) {
    const x = shootsModel(s);
    if (!x) return '<div class="cn-empty">This chat has no player character.</div>';
    const err = form.error.shoot ? `<div class="cn-err" role="alert">${esc(form.error.shoot)}</div>` : '';
    if (draft) return plannerView(s, x, err);
    const card = (sh, kind) => {
        const tab = shootOpen?.id === sh.id ? shootOpen.tab : null;
        const board = `<button class="cn-ghost ${tab === 'board' ? 'on' : ''}" data-d="sd-tab" data-tab="board" data-id="${esc(sh.id)}" aria-expanded="${tab === 'board'}">Storyboard</button>`;
        const em = kind === 'wrapped' ? editModel(s, sh.id) : null;
        const btns = kind === 'active'
            ? `<button class="cn-gold" data-d="chat">${icon('chat', 18)}Back on set</button><button class="cn-ghost" data-d="sd-edit" data-id="${esc(sh.id)}">Edit the plan</button>${board}`
            : kind === 'planned'
                ? `<button class="cn-gold" data-d="sd-startplan" data-id="${esc(sh.id)}" ${x.onSet || form.busy ? 'disabled' : ''}>▶ Start</button><button class="cn-ghost" data-d="sd-edit" data-id="${esc(sh.id)}">Edit</button><button class="cn-ghost" data-d="sd-pitchplan" data-id="${esc(sh.id)}">Pitch it</button>${board}<button class="cn-ghost" data-d="sd-drop" data-id="${esc(sh.id)}">Drop</button>`
                : [em?.posted ? '' : `<button class="${em?.done ? 'cn-ghost' : 'cn-gold'} ${tab === 'edit' ? 'on' : ''}" data-d="sd-tab" data-tab="edit" data-id="${esc(sh.id)}" aria-expanded="${tab === 'edit'}">${em?.done ? 'Re-edit' : 'Edit &amp; score'}</button>`,
                    em?.canPost && em.done ? `<button class="cn-gold ${tab === 'post' ? 'on' : ''}" data-d="sd-tab" data-tab="post" data-id="${esc(sh.id)}" aria-expanded="${tab === 'post'}">Post</button>` : '',
                    `<button class="cn-ghost ${tab === 'takes' ? 'on' : ''}" data-d="sd-tab" data-tab="takes" data-id="${esc(sh.id)}" aria-expanded="${tab === 'takes'}">Takes</button>`,
                    sh.project ? '<button class="cn-ghost" data-d="media">Footage</button>' : ''].join('');
        return `<div class="cn-mcard cn-sd-card"><div class="cn-thread-top"><b>${esc(sh.title)}</b><span class="cn-dmuted">${kind === 'active' ? (sh.rolling ? '<span style="color:#FF6B6B">● REC</span>' : 'on set') : kind === 'planned' ? 'planned' : em?.posted ? 'posted' : em?.done ? 'edited' : 'filmed'}</span></div>
            <div class="cn-dmuted">${esc(shootSummary(sh))}${sh.project && kind === 'wrapped' ? ` · project: ${esc(sh.project.stage)}${sh.project.posted ? ', posted' : ''}` : ''}</div>
            ${sh.idea ? `<div>${esc(sh.idea)}</div>` : ''}
            ${kind === 'active' && sh.beats.length ? `<div class="cn-dmuted">Beat ${sh.beats.findIndex(b => b.now) + 1} of ${sh.beats.length}</div>` : ''}
            ${em?.done ? scoreBadge(em) : ''}
            <div class="cn-sd-btns">${btns}</div>${tab === 'board' ? boardHtml(s, sh.id) : tab === 'takes' ? takesHtml(sh) : tab === 'edit' ? editHtml(s, sh.id) : tab === 'post' ? postHtml(s, sh.id) : ''}</div>`;
    };
    const lead = `<section class="cn-tile"><div class="cn-kicker">Plan a video</div>
        <div class="cn-dmuted">Plan it yourself beat by beat, or let ${esc(x.partner ?? 'them')} pitch: the tracker saves a plan anyone describes in the story.</div>
        <div class="cn-sd-btns"><button class="cn-gold" data-d="sd-new">${icon('clap', 18)}New plan</button><button class="cn-ghost" data-d="sd-ask">Ask ${esc(x.partner ?? 'them')} for an idea</button></div>${err}</section>`;
    const sect = (label, list, kind) => list.length ? `<section class="cn-tile cn-media"><div class="cn-kicker">${label}</div>${list.map(sh => card(sh, kind)).join('')}</section>` : '';
    // v0.86.3: finished in the story, not through a filmed shoot: posted from here.
    const ready = readyToPost(s);
    const readyHtml = ready.length ? `<section class="cn-tile cn-media"><div class="cn-kicker">Ready to post</div>${ready.map(p => {
        const open = shootOpen?.id === p.id && shootOpen.tab === 'post';
        return `<div class="cn-mcard cn-sd-card"><div class="cn-thread-top"><b>${esc(p.title)}</b><span class="cn-dmuted">${p.stage === 'ready' ? 'finished' : esc(p.stage)}</span></div>
            <div class="cn-dmuted">Made in the story; not posted anywhere yet.</div>
            <div class="cn-sd-btns"><button class="cn-gold ${open ? 'on' : ''}" data-d="sd-tab" data-tab="post" data-id="${esc(p.id)}" aria-expanded="${open}">Post</button></div>${open ? postHtml(s, p.id) : ''}</div>`;
    }).join('')}</section>` : '';
    return `${lead}${readyHtml}${x.onSet ? sect('On set', [x.onSet], 'active') : ''}${sect('Planned', x.planned, 'planned')}${sect('Filmed', x.wrapped, 'wrapped')}`;
}

// v0.80: one picture prompt per beat, from the plan (room, wardrobe, framing).
function boardHtml(s, id) {
    const frames = storyboardFrames(s, id);
    if (!frames.length) return '<div class="cn-dmuted">Add beats to the plan to storyboard it.</div>';
    const art = mediaArt(`shoot:${id}`);
    const style = store.settings().promptStyle;
    const rows = frames.map((f, n) => {
        const p = promptsFor(s, f, style);
        const pics = (art[f.key] ?? []).slice().reverse().map(u => `<a href="${esc(u)}" target="_blank" rel="noopener"><img class="cn-shot-img" src="${esc(u)}" alt="${esc(f.label)}" loading="lazy"></a>`).join('');
        const busy = form.boardBusy === `${id}:${n}`;
        return `<li class="cn-shot"><div class="cn-mtitle">${esc(f.label)}</div>
            ${pics ? `<div class="cn-shot-pics">${pics}</div>` : ''}
            <details><summary class="cn-dmuted">Prompt (${p.width}×${p.height})</summary><div class="cn-shot-text">${esc(p.prompt)}</div><div class="cn-kicker">For a video tool</div><div class="cn-shot-text">${esc(p.video)}</div></details>
            ${p.warnings.length ? `<div class="cn-dmuted">${p.warnings.map(esc).join(' ')}</div>` : ''}
            <div class="cn-mactions"><button class="cn-gold" data-d="sd-bgen" data-id="${esc(id)}" data-n="${n}" ${form.busy ? 'disabled' : ''}>${busy ? 'Generating…' : 'Generate'}</button>
            <button class="cn-ghost" data-d="sd-bcopy" data-id="${esc(id)}" data-n="${n}">Copy prompt</button>
            <button class="cn-ghost" data-d="sd-bcopyv" data-id="${esc(id)}" data-n="${n}">Copy video prompt</button></div></li>`;
    }).join('');
    return `<div class="cn-mform"><div class="cn-dmuted">A picture for each beat as planned: the room, the wardrobe and the framing. Who holds the camera follows the framing (POV and selfie are yours; otherwise whoever helps, or it is set down).</div><ul class="cn-shots">${rows}</ul></div>`;
}

async function boardAction(d, b) {
    const s = store.current()?.state;
    const id = b.dataset.id, n = Number(b.dataset.n);
    const f = s && storyboardFrames(s, id)[n];
    if (!f) return;
    const p = promptsFor(s, f, store.settings().promptStyle);
    if (d === 'sd-bcopy' || d === 'sd-bcopyv') {
        try { await navigator.clipboard.writeText(d === 'sd-bcopy' ? p.prompt : p.video); globalThis.toastr?.success('Prompt copied', '', { timeOut: 1500 }); } catch { globalThis.toastr?.warning('Copy is blocked here; open Prompt and copy it by hand'); }
        return;
    }
    if (form.busy) return;
    form.busy = true; form.boardBusy = `${id}:${n}`;
    render();
    try { await generatePrompt(`shoot:${id}`, f.key, p, 6, faceFor(s, f)); } catch (err) { globalThis.toastr?.error(String(err?.message ?? err)); } finally { form.busy = false; form.boardBusy = null; }
    return render();
}

function takesHtml(sh) {
    const rows = sh.takes.map(t => `<tr class="${t.retake ? 'retake' : ''}"><td>${t.n}</td><td>${t.minutes} min</td><td>${t.beats.join(', ')}</td><td>${esc(t.shots.join(', '))}</td><td>${t.retake ? 'retake' : t.open ? 'rolling' : ''}</td></tr>`).join('');
    const cover = sh.beats.length ? `<div>${sh.beats.map(b => `<span class="cn-sd-tag ${b.filmed ? 'ok' : 'miss'}" title="${esc(b.text)}">${b.n} ${b.filmed ? '✓' : '—'}</span>`).join('')}<span class="cn-dmuted">beats filmed</span></div>` : '';
    const marks = sh.marks.length ? `<div class="cn-dmuted">Marked moments: ${sh.marks.map(m => `${esc(m.when)} (beat ${m.beat}${m.note && !/^beat \d+$/.test(m.note) ? `, ${esc(m.note)}` : ''})`).join('; ')}</div>` : '';
    return `<div class="cn-mform">${rows ? `<table class="cn-sd-takes"><thead><tr><th>Take</th><th>Length</th><th>Beats</th><th>Framing</th><th></th></tr></thead><tbody>${rows}</tbody></table>` : '<div class="cn-dmuted">No takes: the camera never rolled.</div>'}${cover}${marks}
        <div class="cn-dmuted">Footage ${sh.length.footage} min · likely final cut ~${sh.length.final} min${sh.length.planned ? ` (planned ~${sh.length.planned})` : ''}.</div></div>`;
}

function plannerView(s, x, err) {
    const d = draft;
    const opt = (v, label, cur) => `<option value="${esc(v)}" ${String(v) === String(cur) ? 'selected' : ''}>${esc(label)}</option>`;
    const editingOn = d.id && s.shoots?.[d.id]?.status === 'active';
    const beats = d.beats.map((b, i) => `<li class="cn-sd-beat"><span class="cn-sd-n" aria-hidden="true">${i + 1}</span>
        <textarea class="cn-input" rows="2" data-sdb="${i}" data-k="text" aria-label="Beat ${i + 1}" placeholder="What happens in this beat" maxlength="300">${esc(b.text)}</textarea>
        <div class="cn-sd-bctl"><input class="cn-input cn-sd-min" type="number" min="0.5" max="120" step="0.5" inputmode="decimal" data-sdb="${i}" data-k="minutes" value="${esc(b.minutes)}" placeholder="min" aria-label="Minutes for beat ${i + 1}">
          <select class="cn-input" data-sdb="${i}" data-k="angle" aria-label="Framing for beat ${i + 1}">${opt('', 'Any framing', b.angle)}${x.shots.map(o => opt(o.id, o.label, b.angle)).join('')}</select>
          <button class="cn-sd-ib" data-d="sd-beat-up" data-i="${i}" ${i === 0 ? 'disabled' : ''} aria-label="Move beat ${i + 1} up">${icon('up', 18)}</button>
          <button class="cn-sd-ib" data-d="sd-beat-down" data-i="${i}" ${i === d.beats.length - 1 ? 'disabled' : ''} aria-label="Move beat ${i + 1} down">${icon('down', 18)}</button>
          <button class="cn-sd-ib" data-d="sd-beat-del" data-i="${i}" aria-label="Remove beat ${i + 1}">${icon('trash', 18)}</button></div></li>`).join('');
    const roles = x.people.filter(p => p.here || d.roles[p.id]).map(p => `<label class="cn-sd-role"><span>${esc(p.name)}${p.me ? ' <span class="cn-dmuted">(you)</span>' : ''}${p.here ? '' : ' <span class="cn-dmuted">(not here)</span>'}</span>
        <select class="cn-input" data-sdr="${esc(p.id)}">${opt('cast', 'In it', d.roles[p.id])}${opt('crew', 'Helping (crew)', d.roles[p.id])}${opt('', 'Not part of it', d.roles[p.id] ?? '')}</select></label>`).join('');
    const away = x.people.filter(p => !p.here && !d.roles[p.id]);
    return `<datalist id="cn-d-props">${x.props.map(n => `<option value="${esc(n)}">`).join('')}</datalist>
      <section class="cn-tile"><div class="cn-phone-head"><button class="cn-ghost" data-d="sd-cancel" aria-label="Back to shoots">‹ Shoots</button><b>${d.id ? 'Edit the plan' : 'New plan'}</b></div>
        ${(() => { const cs = conceptChoices(s, d); return cs.length ? `<label class="cn-flabel">Start from <select class="cn-input" data-sd-concept>${opt('', d.concept ? 'My own plan' : 'My own plan (or pick a kind of video)', d.concept)}${cs.map(c => opt(c.id, `${c.name}${c.cast !== 2 ? ` (${c.cast === 1 ? 'solo' : `${c.cast} people`})` : ''}${c.length ? ` · ~${c.length} min` : ''}`, d.concept)).join('')}</select></label>
          ${d.concept && s.shootConcepts?.[d.concept]?.direction ? `<div class="cn-dmuted">How it plays: ${esc(s.shootConcepts[d.concept].direction)}</div>` : ''}` : ''; })()}
        <label class="cn-flabel">Title <input class="cn-input" data-sd="title" value="${esc(d.title)}" maxlength="120" placeholder="What is this video called?" autocomplete="off"></label>
        <div class="cn-mrow"><label class="cn-flabel">For <select class="cn-input" data-sd="private">${opt('channel', 'The channel', d.private ? 'private' : 'channel')}${opt('private', 'Just for us (private)', d.private ? 'private' : 'channel')}</select></label>
          <label class="cn-flabel">Target length (min) <input class="cn-input" type="number" min="1" max="240" inputmode="numeric" data-sd="length" value="${esc(d.length)}" placeholder="optional"></label></div>
        <label class="cn-flabel">Idea <textarea class="cn-input" rows="2" data-sd="idea" maxlength="400" placeholder="The concept in a line or two">${esc(d.idea)}</textarea></label>
        <div class="cn-mrow"><label class="cn-flabel">Where <select class="cn-input" data-sd="room">${opt('', 'Decide later', d.room)}${x.rooms.map(r => opt(r.id, r.name, d.room)).join('')}</select></label>
          <label class="cn-flabel">Wardrobe <input class="cn-input" data-sd="wardrobe" value="${esc(d.wardrobe)}" maxlength="300" placeholder="What they wear" autocomplete="off"></label></div>
        <label class="cn-flabel">Props <input class="cn-input" list="cn-d-props" data-sd="props" value="${esc(d.props)}" maxlength="300" placeholder="What is on set" autocomplete="off"></label></section>
      <section class="cn-tile"><div class="cn-kicker">Beats</div>
        <div class="cn-dmuted">The scenes in order. A beat with no minutes counts as 3. Framing is a suggestion for whoever holds the camera.</div>
        ${beats ? `<ol class="cn-sd-beats">${beats}</ol>` : ''}
        <button class="cn-ghost" data-d="sd-beat-add" style="align-self:flex-start">+ Add a beat</button>
        <div class="cn-sd-len" data-sd-total aria-live="polite">${lengthHtml(d)}</div></section>
      <section class="cn-tile"><div class="cn-kicker">Who is in it</div>
        <div class="cn-dmuted">Helping means crew: they hold a camera or the lights and stay out of frame unless asked. Privacy and a pay split are for official collaborations, agreed in the story.</div>
        <div class="cn-sd-roles">${roles}</div>
        ${away.length ? `<label class="cn-flabel">Add someone who is not here <select class="cn-input" data-sd-add>${opt('', 'Choose…', '')}${away.map(p => opt(p.id, p.name, '')).join('')}</select></label>` : ''}</section>
      <section class="cn-tile cn-sd-sticky">${err}<div class="cn-sd-btns">
        <button class="cn-gold" data-d="sd-save" ${form.busy ? 'disabled' : ''}>Save</button>
        ${editingOn ? '' : `<button class="cn-gold" data-d="sd-start" ${form.busy || (x.onSet && x.onSet.id !== d.id) ? 'disabled' : ''} title="${x.onSet && x.onSet.id !== d.id ? 'Wrap the shoot on set first' : 'Save it and put it on set: the director bar appears in the chat'}">▶ Save &amp; start</button>`}
        <button class="cn-ghost" data-d="sd-pitch" title="Put the idea in your message, so it comes up in the story">Pitch</button></div></section>`;
}

async function shootClick(d, b) {
    const s = store.current()?.state;
    if (!s) return;
    form.error = {};
    if (d === 'shoots') { view = 'shoots'; return render(); }
    if (d === 'sd-bgen' || d === 'sd-bcopy' || d === 'sd-bcopyv') return boardAction(d, b);
    if (d === 'sd-new') { draft = shootDraft(s); view = 'shoots'; render(); return root.querySelector('[data-sd=title]')?.focus(); }
    if (d === 'sd-edit') { draft = shootDraft(s, b.dataset.id); view = 'shoots'; return render(); }
    if (d === 'sd-cancel') { draft = null; return render(); }
    if (d === 'sd-tab') {
        const same = shootOpen?.id === b.dataset.id && shootOpen.tab === b.dataset.tab;
        shootOpen = same ? null : { id: b.dataset.id, tab: b.dataset.tab };
        Object.assign(ef, { by: null, thumb: null, outlet: '', access: 'ppv', price: '', title: '' });
        return render();
    }
    if (d === 'sd-ask') return toMessage(pitchLine(s, null), 'Added to your message. When the idea comes up in the story, it is saved as a plan.');
    if (d === 'sd-pitch') return toMessage(pitchLine(s, draft), 'Your pitch is in the message box. Save the plan too if you want it kept as it is.');
    if (d === 'sd-pitchplan') return toMessage(pitchLine(s, shootDraft(s, b.dataset.id)), 'Your pitch is in the message box.');
    if (d.startsWith('sd-beat-')) {
        const i = +b.dataset.i, list = draft.beats;
        if (d === 'sd-beat-add') { list.push({ text: '', minutes: '', angle: '' }); render(); return root.querySelectorAll('[data-k=text]')[list.length - 1]?.focus(); }
        if (d === 'sd-beat-del') list.splice(i, 1);
        if (d === 'sd-beat-up' && i > 0) [list[i - 1], list[i]] = [list[i], list[i - 1]];
        if (d === 'sd-beat-down' && i < list.length - 1) [list[i + 1], list[i]] = [list[i], list[i + 1]];
        return render();
    }
    let r;
    if (d === 'sd-edit-do') r = editOps(s, { shoot: b.dataset.id, by: ef.by, thumb: ef.thumb });
    else if (d === 'sd-post-do') r = postOps(s, { shoot: b.dataset.id, outlet: ef.outlet, access: ef.access, price: ef.price, title: ef.title });
    else if (d === 'sd-save' || d === 'sd-start') r = shootPlanOps(s, draft, { start: d === 'sd-start' });
    else if (d === 'sd-startplan') r = { ops: [{ op: 'shoot.start', shoot: b.dataset.id }] };
    else if (d === 'sd-drop') {
        if (!globalThis.confirm?.('Drop this plan? Nothing filmed is lost.')) return;
        r = { ops: [{ op: 'shoot.drop', shoot: b.dataset.id }] };
    } else return;
    if (r.error) { form.error.shoot = r.error; return render(); }
    form.busy = true;
    render();
    try {
        const { rejected } = await store.commitOps(r.ops, 'user');
        if (rejected.length) form.error.shoot = rejected.map(x => x.reason).join(' ');
        else if (d === 'sd-edit-do' || d === 'sd-post-do') {
            toMessage(r.line, d === 'sd-edit-do' ? 'Edited. The score is on the card; it is in your message too.' : 'Posted. It is in your message too.');
            shootOpen = d === 'sd-edit-do' && postModel(store.current().state, b.dataset.id) ? { id: b.dataset.id, tab: 'post' } : null;
        } else {
            const started = d === 'sd-start' || d === 'sd-startplan';
            draft = null;
            globalThis.toastr?.success(started ? 'On set: the director bar is above the message box.' : d === 'sd-drop' ? 'Plan dropped.' : 'Plan saved.', '', { timeOut: 2200 });
            if (started) { form.busy = false; window.dispatchEvent(new Event('cn:changed')); view = layout === 'front' ? 'chat' : 'shoots'; return render(); }
        }
    } catch (e) {
        form.error.shoot = e.message;
    }
    form.busy = false;
    window.dispatchEvent(new Event('cn:changed'));
    render();
}

function toMessage(line, note) {
    const ta = document.getElementById('send_textarea');
    if (!ta || !line) return;
    ta.value = appendLine(ta.value, line);
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    globalThis.toastr?.success(note, '', { timeOut: 2600 });
}

// ---------- shoots: edit, score and post (v0.63) ----------
const scoreWord = n => (n >= 80 ? ['great', 'Great'] : n >= 60 ? ['good', 'Good'] : n >= 40 ? ['ok', 'Okay'] : ['rough', 'Rough']);

function scoreBadge(em) {
    const [cls, word] = scoreWord(em.done.score);
    return `<div class="cn-sd-score ${cls}"><b>${em.done.score}</b><span>/ 100 · ${word} · ${em.done.final} min cut by ${esc(em.done.by)}</span>
        ${em.posted ? `<span class="cn-dmuted">Posted on ${esc(em.posted.outlet)}, ${esc(em.posted.price)}, ${esc(em.posted.when)}</span>` : em.private ? '<span class="cn-dmuted">Private: just for you</span>' : '<span class="cn-dmuted">Not posted yet</span>'}</div>`;
}

function partsHtml(parts) {
    return `<ul class="cn-sd-parts">${parts.map(p => {
        const r = p.points / p.max;
        return `<li class="cn-sd-part ${r >= 0.999 ? 'full' : r < 0.6 ? 'low' : ''}"><span>${esc(p.label)}</span><span class="cn-sd-pts">${Math.round(p.points)} / ${p.max}</span>
            <span class="cn-sd-bar" aria-hidden="true"><i style="width:${Math.round(r * 100)}%"></i></span>${p.tip ? `<span class="cn-dmuted">${esc(p.tip)}</span>` : ''}</li>`;
    }).join('')}</ul>`;
}

function editHtml(s, id) {
    const m = editModel(s, id, { by: ef.by, thumb: ef.thumb });
    if (!m) return '';
    const err = form.error.shoot ? `<div class="cn-err" role="alert">${esc(form.error.shoot)}</div>` : '';
    const opt = (v, label, cur) => `<option value="${esc(v)}" ${String(v) === String(cur ?? '') ? 'selected' : ''}>${esc(label)}</option>`;
    const [cls, word] = scoreWord(m.score);
    return `<div class="cn-mform">
        <div class="cn-mrow"><label class="cn-flabel">Who edits <select class="cn-input" data-ef="by">${m.editors.map(e => opt(e.id, `${e.first}${e.me ? ' (you)' : ''} · editing ${e.skill}`, m.by)).join('')}</select></label>
          <label class="cn-flabel">Thumbnail <select class="cn-input" data-ef="thumb">${opt('', m.marks.length ? 'Pick one later' : 'No marked moments', m.thumb ?? '')}${m.marks.map(x => opt(x.n, x.label, m.thumb)).join('')}</select></label></div>
        <div class="cn-sd-score ${cls}"><b>${m.score}</b><span>/ 100 · ${word} · a ~${m.final} min cut · about ${esc(m.editTime)} of editing</span></div>
        ${partsHtml(m.parts)}
        ${err}<div class="cn-sd-btns"><button class="cn-gold" data-d="sd-edit-do" data-id="${esc(id)}" ${form.busy || !m.usable ? 'disabled' : ''}>${m.done ? 'Edit it again' : 'Edit it'}</button></div>
        <div class="cn-dmuted">The score sets how good the video is, which is what the audience reacts to. Editing adds a line to your message, so the story knows it happened.</div></div>`;
}

function postHtml(s, id) {
    const m = postModel(s, id);
    if (!m) return '';
    const err = form.error.shoot ? `<div class="cn-err" role="alert">${esc(form.error.shoot)}</div>` : '';
    if (!m.outlets.length) return `<div class="cn-mform"><div class="cn-dmuted">No platform is registered yet. Sign up for one in the story first.</div></div>`;
    const opt = (v, label, cur) => `<option value="${esc(v)}" ${String(v) === String(cur ?? '') ? 'selected' : ''}>${esc(label)}</option>`;
    const o = m.outlets.find(x => x.id === ef.outlet) ?? m.outlets[0];
    const ppv = ef.access !== 'subscribers';
    return `<div class="cn-mform">
        <label class="cn-flabel">Title <input class="cn-input" data-ef="title" value="${esc(ef.title)}" placeholder="${esc(m.title)}" maxlength="120" autocomplete="off"></label>
        <div class="cn-mrow"><label class="cn-flabel">Where <select class="cn-input" data-ef="outlet">${m.outlets.map(x => opt(x.id, x.name, o.id)).join('')}</select></label>
          ${o.subs ? `<label class="cn-flabel">Sold as <select class="cn-input" data-ef="access">${opt('ppv', 'Pay per view', ef.access)}${opt('subscribers', 'For subscribers', ef.access)}</select></label>` : ''}</div>
        ${ppv ? `<label class="cn-flabel">Price ($) <input class="cn-input" inputmode="decimal" data-ef="price" value="${esc(ef.price)}" placeholder="${o.unchosen || !o.price ? 'not chosen yet' : esc((o.price / 100).toFixed(2))}"></label>
          ${o.unchosen ? `<div class="cn-dmuted">You have not settled a ${esc(o.name)} video price yet: type the one you agreed on.</div>` : ''}` : ''}
        ${m.edited ? '' : '<div class="cn-dmuted">Not edited yet: it goes up as raw footage, at an ordinary quality.</div>'}
        ${err}<div class="cn-sd-btns"><button class="cn-gold" data-d="sd-post-do" data-id="${esc(id)}" ${form.busy ? 'disabled' : ''}>Post it</button></div>
        <div class="cn-dmuted">Posting starts the audience's reaction: views, follows and sales over the next days.</div></div>`;
}

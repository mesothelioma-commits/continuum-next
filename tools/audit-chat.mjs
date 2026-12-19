// Replay a SillyTavern chat file turn by turn and print what Continuum Next tracked.
// Usage: node tools/audit-chat.mjs <chat.jsonl>
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from "node:url";
import path from 'node:path';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const imp = p => import(pathToFileURL(path.join(root, p)).href);
const { derive, messageKey } = await imp('src/state/history.js');
const { formatClock } = await imp('src/clock.js');
const lines = readFileSync(process.argv[2], 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l));
const head = lines[0], chat = lines.slice(1);
const m = head.chat_metadata?.continuumNext;
console.log('enabled', m.enabled, '| campaign', m.campaign?.id, '| turns', Object.keys(m.turns).length, '| review', m.review?.length, '| other metadata keys', Object.keys(head.chat_metadata).join(','));
const snap = s => {
  const loc = id => s.places[s.characters[id]?.location]?.name;
  const worn = id => Object.values(s.items).filter(i => i.holder?.type === 'worn' && i.holder.ref === id).map(i => i.name).join(', ');
  const mt = id => Object.entries(s.meters[id] || {}).filter(([k]) => !k.startsWith('skill')).map(([k, v]) => `${k}=${Math.round(v * 10) / 10}`).join(' ');
  const people = Object.values(s.characters).map(c => `  ${c.name.split(' ')[0]} @${loc(c.id) ?? '?'} [${c.posture ?? ''}] wears: ${worn(c.id)}\n    ${mt(c.id)}`).join('\n');
  return `  ⏱ ${formatClock(s.clock.now)} | scene ${s.places[s.scene.location]?.name}\n${people}\n  $ ${Object.values(s.accounts).map(a => `${a.name}=${a.cents}`).join(' ')}`;
};
for (let i = 0; i < chat.length; i++) {
  const msg = chat[i];
  const t = m.turns[messageKey(msg)];
  console.log(`\n#${i} ${msg.is_user ? 'USER' : 'AI'} ${msg.name} (swipes ${msg.swipes?.length ?? 1}) :: ${String(msg.mes).replace(/\s+/g, ' ')}`);
  if (t) console.log('  OPS:', JSON.stringify(t.ops.map(({ src, ...o }) => ({ ...o, src }))));
  else console.log('  (no turn record)');
  const d = derive(m.base, chat.slice(0, i + 1), m.turns);
  const c = d.rows.at(-1)?.conflicts; if (c?.length) console.log('  CONFLICTS', JSON.stringify(c));
  console.log(snap(d.state));
}
console.log('\nREVIEW QUEUE:'); for (const r of m.review || []) console.log(' -', r.reason, JSON.stringify(r.op), 'msg', chat.findIndex(x => messageKey(x) === r.key));
console.log('\nLAST EXTRACTION:', JSON.stringify(m.lastExtraction)?.slice(0, 1500));
const orphans = Object.keys(m.turns).filter(k => !chat.some(x => messageKey(x) === k));
console.log('\nturn records not matching current messages (old swipes/edits):', orphans.length);
for (const k of orphans) console.log('  ', JSON.stringify(m.turns[k].ops.map(({ src, ...o }) => o)).slice(0, 300));

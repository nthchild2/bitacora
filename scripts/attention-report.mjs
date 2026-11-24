// Prints what the Needs attention rules decided for each lab test, and the notes they made. Read-only.
//   node scripts/attention-report.mjs [base-url]      (default http://127.0.0.1:4317)
const base = (process.argv[2] ?? 'http://127.0.0.1:4317').replace(/\/$/, '');
const res = await fetch(`${base}/api/attention`);
if (!res.ok) { console.error(`${base}/api/attention answered ${res.status}`); process.exit(1); }
const { today, notes, decisions } = await res.json();

console.log(`Decisions as of ${today}`);
for (const d of decisions) {
  const dist = d.distance == null ? '-' : `${(d.distance * 100).toFixed(0)}%`;
  console.log([d.label, d.date ?? '-', d.value ?? '-', `streak ${d.streak}`, `distance ${dist}`, d.level ?? `skipped: ${d.skipped ?? 'in range'}`].join('  |  '));
}
console.log(`\nNotes (${notes.length})`);
for (const n of notes) console.log(`${n.level.padEnd(8)} ${n.kind === 'hand' ? 'hand      ' : 'calculated'}  ${n.title}${n.newer_since ? `  (newer results since ${n.newer_since})` : ''}`);

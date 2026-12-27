// Rebuilds everything people read, from kept/ alone: README.md, CHANGES.md, latest.json,
// one README.md per month and one per kept set. Safe to run at any time.
import fs from 'node:fs';
import path from 'node:path';
import { config, allKept, lineDiff } from './lib.mjs';

const kept = allKept();
const names = [...new Set([...config.pages.map((p) => p.name), ...kept.flatMap((k) => k.record.pages.map((p) => p.name))])]; // pages dropped since stay in the tables
const md = (s) => String(s).replace(/\s+/g, ' ').replace(/[\\`*_{}\[\]<>|#~]/g, '\\$&');
const rel = (from, to) => path.relative(from, to).split(path.sep).join('/');
const fence = (s) => { const f = '`'.repeat(Math.max(3, ...[...s.matchAll(/`+/g)].map((m) => m[0].length + 1))); return `${f}diff\n${s}\n${f}`; };
const plain = (s) => fence(s).replace('diff\n', 'text\n');
const what = (r) => (r.kind === 'daily' ? 'daily' : 'release') + (r.label ? `: ${md(r.label)}` : '');

// ---- What changed, set by set ----
const last = {}, changes = [];
for (const { dir, record } of kept)
  for (const p of record.pages) {
    if (!p.files.text || p.status !== 200) continue;
    const text = fs.readFileSync(path.join(dir, p.files.text), 'utf8'), old = last[p.name];
    if (!old) p.first = true;
    if (old && old.text !== text) { p.changed = true; changes.push({ p, dir, at: p.at, since: old.at, lines: lineDiff(old.text, text) }); }
    else if (old && p.pageOnlySha256 !== old.look) p.looks = true;
    last[p.name] = { text, at: p.at, look: p.pageOnlySha256 };
  }

const mark = (p) => (!p.ok ? '⚠️ look' : p.first ? 'first' : p.changed ? '**new words**' : p.looks ? 'new look' : 'same');
function table(sets, from) {
  const rows = sets.map(({ dir, record }) => {
    const cells = names.map((n) => { const p = record.pages.find((x) => x.name === n); return !p ? '' : p.files.picture ? `[${mark(p)}](${rel(from, path.join(dir, p.files.picture))})` : '❌ none'; });
    return `| [${record.day} ${record.startedAt.slice(11, 16)}](${rel(from, dir)}) | ${what(record)} | ${cells.join(' | ')} |`;
  });
  return `| Day and time (UTC) | Why | ${names.join(' | ')} |\n|---|---|${names.map(() => '---').join('|')}|\n${rows.join('\n')}\n`;
}

// ---- One page per kept set ----
for (const { dir, record } of kept) {
  const s = [`# ${record.day}, ${record.startedAt.slice(11, 16)} UTC (${what(record)})\n`,
    `Pictures of ${record.site}, taken ${/^http/.test(record.madeBy) ? `by [this run on GitHub's own machines](${record.madeBy})` : md(record.madeBy)}, ${record.browser}, ${record.width} pixels wide. \`SHA256SUMS\` holds a fingerprint of every file${fs.existsSync(path.join(dir, 'SHA256SUMS.tsr')) ? ', and `SHA256SUMS.tsr` is DigiCert\'s signed word that those fingerprints existed at that time' : ''}.\n`];
  for (const p of record.pages) {
    s.push(`## ${p.name}\n`, `<${p.url}>, ${p.at ? `taken ${p.at}` : 'not taken'}${p.siteClock ? `; the site's own clock said ${p.siteClock}` : ''}; answer ${p.status ?? 'none'}; tries: ${p.tries.length}.\n`);
    for (const x of p.problems) s.push(`- ⚠️ ${md(x)}`);
    for (const x of p.notes) s.push(`- ${md(x)}${p.files.withBox ? ` [The page with the box](${p.files.withBox})` : ''}`);
    s.push('');
    if (p.files.picture) s.push(`![${p.name} on ${record.day}](${p.files.picture})\n`);
    if (p.files.text) s.push(`<details><summary>The words on the page</summary>\n\n${plain(fs.readFileSync(path.join(dir, p.files.text), 'utf8'))}\n\n</details>\n`);
  }
  fs.writeFileSync(path.join(dir, 'README.md'), s.join('\n'));
}

// ---- One page per month ----
const months = [...new Set(kept.map((k) => path.dirname(k.dir)))].sort();
for (const m of months) fs.writeFileSync(path.join(m, 'README.md'), `# ${path.basename(m)}\n\n${table(kept.filter((k) => path.dirname(k.dir) === m), m)}`);

// ---- What changed ----
fs.writeFileSync('CHANGES.md', `# When the words changed\n\nNewest first. A line with - went, a line with + came. The change happened between the two times given.\n\n${changes.reverse().map((c) =>
  `## ${c.p.name}, ${c.at.slice(0, 10)}\n\nBetween ${c.since.slice(0, 16).replace('T', ' ')} and ${c.at.slice(0, 16).replace('T', ' ')} UTC. [The picture](${rel('.', path.join(c.dir, c.p.files.picture || ''))})${c.p.ok ? '' : ` ⚠️ Something was wrong with the page then: ${md(c.p.problems.join('; '))}`}\n\n${fence(c.lines.join('\n') || '(only the spacing)')}\n`).join('\n') || 'Nothing has changed yet.\n'}`);

// ---- The front page, and the small file the server reads ----
fs.writeFileSync('README.md', `# What our pages said, day by day

Pictures of ${config.pages.length} pages of <${config.site}>: every day at ${config.dailyAtUTC} UTC, and after each release.

- **A day:** open its month, then press the page's cell in that day's row. [All that ever changed](CHANGES.md) is on one page.
- **Months:** ${months.map((m) => `[${path.basename(m)}](${rel('.', m)})`).reverse().join(' · ') || 'none yet'}
- **How it works, and what to do when it doesn't:** [HOW.md](HOW.md)

## The last 14 sets

${kept.length ? table(kept.slice(-14).reverse(), '.') : 'Nothing is kept yet.\n'}`);

const days = [...new Set(kept.filter((k) => k.record.kind === 'daily').map((k) => k.record.day))].sort();
const complete = days.filter((d) => { // whole: every page asked for on that day has a good picture
  const all = kept.filter((k) => k.record.kind === 'daily' && k.record.day === d).flatMap((k) => k.record.pages);
  return all.every((p) => all.some((q) => q.name === p.name && q.ok));
});
fs.writeFileSync('latest.json', JSON.stringify({ lastCompleteDay: complete.at(-1) || null, completeDays: complete.slice(-14) }) + '\n');

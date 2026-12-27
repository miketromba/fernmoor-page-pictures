// Reading what has been kept. Used by keep.mjs and index.mjs.
import fs from 'node:fs';
import path from 'node:path';

export const config = JSON.parse(fs.readFileSync('pages.json', 'utf8'));

// Every kept set, oldest first: [{ dir, record }]
export function allKept(root = 'kept') {
  const out = [];
  if (!fs.existsSync(root)) return out;
  for (const month of fs.readdirSync(root).sort()) {
    const m = path.join(root, month);
    if (!fs.statSync(m).isDirectory()) continue;
    for (const set of fs.readdirSync(m).sort()) {
      const f = path.join(m, set, 'record.json');
      if (fs.existsSync(f)) out.push({ dir: path.join(m, set), record: JSON.parse(fs.readFileSync(f, 'utf8')) });
    }
  }
  return out.sort((a, b) => a.record.startedAt.localeCompare(b.record.startedAt));
}

// The pages that still have no good daily picture on this day (YYYY-MM-DD, UTC).
export function missingOn(day, kept) {
  const good = new Set();
  for (const { record } of kept)
    if (record.kind === 'daily' && record.day === day)
      for (const p of record.pages) if (p.ok) good.add(p.name);
  return config.pages.filter((p) => !good.has(p.name));
}

// Lines taken out and put in between two texts.
export function lineDiff(a, b) {
  const A = a.split('\n').filter((l) => l.trim()), B = b.split('\n').filter((l) => l.trim());
  const t = Array.from({ length: A.length + 1 }, () => new Uint32Array(B.length + 1));
  for (let i = A.length - 1; i >= 0; i--)
    for (let j = B.length - 1; j >= 0; j--)
      t[i][j] = A[i] === B[j] ? t[i + 1][j + 1] + 1 : Math.max(t[i + 1][j], t[i][j + 1]);
  const out = [];
  let i = 0, j = 0;
  while (i < A.length || j < B.length) {
    if (i < A.length && j < B.length && A[i] === B[j]) { i++; j++; }
    else if (i < A.length && (j >= B.length || t[i + 1][j] >= t[i][j + 1])) out.push('- ' + A[i++]);
    else out.push('+ ' + B[j++]);
  }
  return out;
}

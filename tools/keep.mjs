// Takes the pictures. Writes one dated set into new/, and never touches kept/.
//   KIND=daily|release  LABEL="v1.4"  node tools/keep.mjs
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { chromium } from 'playwright-core';
import { config, allKept, missingOn } from './lib.mjs';

const kind = process.env.KIND === 'release' ? 'release' : 'daily';
const label = (process.env.LABEL || '').replace(/[^\w .,:+#()/-]/g, '').trim().slice(0, 60);
const PAUSES = (process.env.PAUSES || '30,120,240').split(',').map(Number); // seconds before tries 2, 3 and 4
const WIDTH = 1280, HEIGHT = 800;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

fs.rmSync('new', { recursive: true, force: true });

// ---- Is anything due? ----
const kept = allKept();
let todo = config.pages;
if (kind === 'daily') {
  const [h, m] = config.dailyAtUTC.split(':').map(Number);
  const due = new Date(); due.setUTCHours(h, m, 0, 0);
  const wait = due - Date.now();
  if (wait > 30 * 60e3 && !process.env.ANY_TIME) { console.log(`Nothing is due before ${config.dailyAtUTC} UTC.`); process.exit(0); }
  if (wait > 0 && !process.env.ANY_TIME) { console.log(`Waiting ${Math.round(wait / 1000)} s for ${config.dailyAtUTC} UTC.`); await sleep(wait); }
  todo = missingOn(new Date().toISOString().slice(0, 10), kept);
  if (!todo.length) { console.log("Today's six are already kept."); process.exit(0); }
}

const started = new Date();
const day = started.toISOString().slice(0, 10);
const stamp = `${day}_${started.toISOString().slice(11, 16).replace(':', '')}`;
const slug = [kind, label.replace(/[^A-Za-z0-9.]+/g, '-').replace(/^[-.]+|[-.]+$/g, '')].filter(Boolean).join('-');
const dir = path.join('new', day.slice(0, 7), `${stamp}_${slug}`);
fs.mkdirSync(dir, { recursive: true });

function lastText(name) {
  for (const { dir, record } of [...kept].reverse()) {
    const p = record.pages.find((x) => x.name === name && x.status === 200 && x.files?.text);
    if (p) return fs.readFileSync(path.join(dir, p.files.text), 'utf8');
  }
  return null;
}

// Runs in the page: marks the first box that lies over the page (a cookie question, a pop-up).
function findBox() {
  const vw = innerWidth, vh = innerHeight;
  for (const el of document.querySelectorAll('body *')) {
    const s = getComputedStyle(el);
    const open = el.matches('dialog[open],[role=dialog],[aria-modal=true]');
    if (s.position !== 'fixed' && !open && !(s.position === 'absolute' && +s.zIndex >= 100)) continue;
    if (s.visibility === 'hidden' || +s.opacity === 0 || s.pointerEvents === 'none') continue;
    const r = el.getBoundingClientRect();
    const w = Math.min(r.right, vw) - Math.max(r.left, 0), h = Math.min(r.bottom, vh) - Math.max(r.top, 0);
    if (w <= 0 || h <= 0) continue;
    const asks = /cookie|consent|privacy|subscribe|newsletter/i.test(el.innerText || '') && el.querySelector('button,a,input');
    if ((w * h) / (vw * vh) < 0.2 && !open && !asks) continue;
    el.setAttribute('data-kept-box', '');
    return (el.innerText || '').trim().slice(0, 500) || '(a box without words)';
  }
  return null;
}

async function closeBox(page) {
  const no = /^(reject|decline|refuse|deny|no\b|not now|later|skip|only (the )?(necessary|essential|needed)|(necessary|essential) only|use necessary)/i;
  const shut = /^(close|dismiss|×|✕|✖|x$|ok\b|okay|got it|continue|i understand|accept|agree|allow|yes)/i;
  const buttons = page.locator('[data-kept-box]').locator('button, [role=button], a, input[type=button], input[type=submit]');
  const names = await buttons.evaluateAll((els) => els.map((e) => (e.innerText || e.value || e.getAttribute('aria-label') || '').trim()));
  for (const want of [no, shut]) {
    const i = names.findIndex((n) => want.test(n));
    if (i < 0) continue;
    const before = page.url();
    try { await buttons.nth(i).click({ timeout: 3000 }); } catch { continue; }
    await sleep(700);
    if (page.url() === before && !(await page.locator('[data-kept-box]').filter({ visible: true }).count())) return `closed by pressing "${names[i]}"`;
  }
  await page.addStyleTag({ content: '[data-kept-box]{display:none!important} html,body{overflow:visible!important}' });
  return 'no button closed it, so it was hidden for the picture';
}

async function settled(page) { // the words have stopped changing, and nothing says "Loading"
  let last = null, since = Date.now();
  const end = Date.now() + 25e3;
  while (Date.now() < end) {
    const now = await page.evaluate(() => document.body?.innerText ?? '');
    if (now !== last) { last = now; since = Date.now(); }
    else if (Date.now() - since > 2500 && !/^\s*(loading|please wait)\b.{0,20}$/im.test(now)) return true;
    await sleep(300);
  }
  return false;
}

async function takeOne(browser, p) {
  const url = new URL(p.path, config.site).href;
  const out = { name: p.name, url, ok: false, problems: [], notes: [] };
  const bad = (s) => out.problems.push(s);
  const context = await browser.newContext({ viewport: { width: WIDTH, height: HEIGHT }, locale: 'en-GB', timezoneId: 'UTC', reducedMotion: 'reduce', serviceWorkers: 'block' });
  try {
    const page = await context.newPage();
    page.on('dialog', (d) => d.dismiss().catch(() => {}));
    const lost = new Set();
    page.on('response', (r) => { if (r.status() >= 400 && ['stylesheet', 'image', 'font', 'script', 'fetch', 'xhr'].includes(r.request().resourceType())) lost.add(`${r.url()} (${r.status()})`); });
    page.on('requestfailed', (r) => { if (['stylesheet', 'image', 'font', 'script'].includes(r.resourceType())) lost.add(`${r.url()} (${r.failure()?.errorText})`); });

    const res = await page.goto(url, { waitUntil: 'load', timeout: 60e3 });
    out.at = new Date().toISOString();
    out.status = res.status();
    out.siteClock = res.headers()['date'] || null; // the web server's own date
    out.endedAt = page.url();
    if (out.status !== 200) bad(`the site answered ${out.status}, not 200`);
    if (new URL(out.endedAt).pathname.replace(/\/$/, '') !== new URL(url).pathname.replace(/\/$/, '') || new URL(out.endedAt).host !== new URL(url).host) bad(`the address led to ${out.endedAt}`);

    await page.waitForLoadState('networkidle', { timeout: 10e3 }).catch(() => {});
    await page.evaluate(async () => { // walk down once, so parts that load on the way are there
      for (let y = 0; y < Math.min(document.documentElement.scrollHeight, 30000); y += 600) { scrollTo(0, y); await new Promise((r) => setTimeout(r, 80)); }
      scrollTo(0, 0); await document.fonts.ready;
    });
    if (!(await settled(page))) bad('the page was still loading after 25 seconds');

    const shoot = () => page.screenshot({ fullPage: true, animations: 'disabled', caret: 'hide', timeout: 60e3 });
    let raw = null;
    for (let i = 0; i < 4; i++) { // a box can come late: look again after each picture
      const box = await page.evaluate(findBox);
      if (!box) { if (raw) break; raw = await shoot(); await sleep(500); continue; }
      out.withBox ??= await page.screenshot({ timeout: 60e3 });
      const how = await closeBox(page);
      out.notes.push(`A box lay over the page (${how}). It said: ${box.replace(/\s+/g, ' ')}`);
      await page.evaluate(() => document.querySelectorAll('[data-kept-box]').forEach((e) => e.removeAttribute('data-kept-box') || e.style.setProperty('display', 'none', 'important')));
      raw = null;
    }
    out.raw = raw ?? await shoot();

    const seen = await page.evaluate(() => ({
      title: document.title, text: document.body.innerText, h1: document.querySelector('h1')?.innerText || '',
      main: (document.querySelector('main') || document.body).innerText.trim().length,
      tall: document.documentElement.scrollHeight,
      broken: [...document.images].filter((i) => i.currentSrc && (!i.complete || !i.naturalWidth)).map((i) => i.currentSrc),
    }));
    out.title = seen.title;
    out.text = `${seen.text.replace(/[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n').trim()}\n`;
    out.html = await page.content();
    if (!seen.title.includes(p.titleMustSay)) bad(`the title is "${seen.title}", without "${p.titleMustSay}"`);
    if (seen.main < 80) bad('the page is all but empty');
    if (/\b(error|not found|went wrong|unavailable|bad gateway|maintenance|just a moment|access denied|sign in|log in)\b/i.test(`${seen.title}\n${seen.h1}`)) bad(`it reads like an error page: "${seen.h1 || seen.title}"`);
    if (seen.tall > 16000) bad(`the page is ${seen.tall} pixels tall, more than one picture holds`);
    for (const u of new Set([...lost, ...seen.broken.filter((b) => ![...lost].some((l) => l.startsWith(b)))])) bad(`a part of the page didn't load: ${u}`);
    const before = lastText(p.name);
    if (before && out.text.length < before.length * 0.5) bad('the page has less than half the words it had last time');
  } catch (e) {
    const why = String(e.message).split('\n')[0];
    bad(/net::|Timeout/.test(why) && !out.status ? `the site didn't answer (${why.match(/net::\w+/)?.[0] || '60 seconds'})` : why);
  } finally { await context.close().catch(() => {}); }
  out.ok = out.problems.length === 0;
  return out;
}

// The page's own picture, untouched, under a strip that says what it is and when.
async function withStrip(browser, r) {
  const at = new Date(r.at);
  const when = `${at.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })}, ${at.toISOString().slice(11, 19)} UTC`;
  const page = await browser.newPage({ viewport: { width: WIDTH, height: 400 } });
  await page.setContent(`<style>body{margin:0;font:16px/1.45 sans-serif;background:#fff}div{background:#12233f;color:#fff;padding:14px 22px}b{font-size:21px}p{margin:2px 0;overflow-wrap:anywhere}.bad{background:#a01818;margin:8px -22px -14px;padding:8px 22px}img{display:block;width:${WIDTH}px}</style>
<div><p><b>${esc(when)}</b></p><p>${esc(r.url)}</p><p>${kind === 'daily' ? 'Daily picture' : 'After a release'}${label ? `: ${esc(label)}` : ''}. The site answered ${r.status}. The page starts below this strip.</p>
${r.notes.map((n) => `<p>${esc(n)}</p>`).join('')}${r.ok ? '' : `<p class="bad">Something was wrong: ${esc(r.problems.join('; '))}</p>`}</div><img src="data:image/png;base64,${r.raw.toString('base64')}">`, { waitUntil: 'load' });
  const png = await page.screenshot({ fullPage: true });
  await page.close();
  return png;
}

const done = new Map();
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
try {
  let left = todo;
  for (let t = 0; t <= PAUSES.length && left.length; t++) {
    if (t) { console.log(`Trying ${left.map((p) => p.name).join(', ')} again in ${PAUSES[t - 1]} s.`); await sleep(PAUSES[t - 1] * 1000); }
    for (const p of left) {
      const r = await takeOne(browser, p), old = done.get(p.name);
      r.tries = [...(old?.tries || []), { at: r.at || new Date().toISOString(), problems: r.problems }];
      // A later try that got no picture doesn't push out an earlier one that did.
      done.set(p.name, !r.raw && old?.raw ? { ...old, tries: r.tries } : r);
      console.log(`${r.ok ? 'ok ' : 'BAD'} ${p.name} ${r.problems.join('; ')}`);
    }
    left = left.filter((p) => !done.get(p.name).ok);
  }

  const record = { site: config.site, kind, label, day, startedAt: started.toISOString(), madeBy: process.env.RUN_URL || 'by hand', browser: `Chromium ${browser.version()}`, width: WIDTH, pages: [] };
  for (const r of done.values()) {
    const base = `${stamp}_${r.name}`, files = {};
    const put = (key, name, data) => { fs.writeFileSync(path.join(dir, name), data); files[key] = name; };
    if (r.raw) put('picture', `${base}.png`, await withStrip(browser, r));
    if (r.withBox) put('withBox', `${base}_box.png`, r.withBox);
    if (r.text) put('text', `${base}.txt`, r.text);
    if (r.html) put('html', `${base}.html`, r.html);
    const { raw, withBox, text, html, ...facts } = r;
    record.pages.push({ ...facts, files, pageOnlySha256: raw ? sha(raw) : null });
  }
  fs.writeFileSync(path.join(dir, 'record.json'), JSON.stringify(record, null, 2) + '\n');
  fs.writeFileSync(path.join(dir, 'SHA256SUMS'), fs.readdirSync(dir).filter((f) => f !== 'SHA256SUMS').sort().map((f) => `${sha(fs.readFileSync(path.join(dir, f)))}  ${f}\n`).join(''));
  const wrong = record.pages.filter((p) => !p.ok);
  if (wrong.length) fs.writeFileSync('new/problems.txt', wrong.map((p) => `${p.name}: ${p.problems.join('; ')}\n`).join(''));
  console.log(`Kept ${record.pages.length - wrong.length} of ${record.pages.length} in ${dir}`);
} finally { await browser.close(); }

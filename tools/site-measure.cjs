// Validated website measurement for outreach and audits (390x844 phone view).
// Usage: NODE_PATH=$(npm root -g) node tools/site-measure.cjs <url> [<url> ...]   (prints one JSON object per URL)
// Self test: NODE_PATH=$(npm root -g) node tools/site-measure.cjs --selftest
// RULES (decision 30.11): an image counts as "missing alt" ONLY when the alt ATTRIBUTE is absent. alt="" is valid for decorative images,
// so it is reported separately and counted as a finding only when the image is informative (inside a link/button, or its file name says logo/call/quote/badge/etc).
const { chromium } = require('playwright');
const http = require('http');

const INFORMATIVE = /logo|call|phone|quote|button|btn|badge|trust|niceic|gas.?safe|checkatrade|review|award|accredit|certif|cta/i;

async function measure(url, browser) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148' });
  const pg = await ctx.newPage();
  const insecure = [], failed = [];
  pg.on('console', (m) => { if (m.type() === 'error' && /Mixed Content/i.test(m.text())) insecure.push(m.text().slice(0, 120)); });
  pg.on('response', (r) => { const u = r.url(); if (r.status() >= 400 && new URL(u).origin === new URL(pg.url() || url).origin) failed.push(`${r.status()} ${u.slice(0, 80)}`); });
  let status = 0;
  try { const r = await pg.goto(url, { waitUntil: 'load', timeout: 30000 }); status = r ? r.status() : 0; } catch (e) { await ctx.close(); return { url, error: 'load_failed' }; }
  await pg.waitForTimeout(2500);
  const d = await pg.evaluate((INF) => {
    const re = new RegExp(INF, 'i');
    const imgs = [...document.images].filter((i) => i.naturalWidth > 40 && i.getBoundingClientRect().width > 40);
    const missing = imgs.filter((i) => i.getAttribute('alt') === null);
    const emptyInformative = imgs.filter((i) => i.getAttribute('alt') === '' && (i.closest('a,button') || re.test(i.getAttribute('src') || '') || re.test(i.className || '')));
    const h1s = [...document.querySelectorAll('h1')];
    const text = document.body.innerText;
    const years = [...text.matchAll(/(?:©|copyright)[^\n]{0,40}?(20\d{2}|19\d{2})/gi)].map((m) => Number(m[1]));
    return {
      images: imgs.length, imagesMissingAlt: missing.length, imagesEmptyAlt: imgs.filter((i) => i.getAttribute('alt') === '').length, imagesEmptyAltInformative: emptyInformative.length,
      h1: h1s.length, h1Empty: h1s.filter((h) => !h.innerText.trim()).length,
      scrollWidth: document.documentElement.scrollWidth, innerWidth: innerWidth,
      telLink: !!document.querySelector('a[href^="tel:"]'), forms: document.forms.length, mailto: !!document.querySelector('a[href^="mailto:"]'),
      copyrightYear: years.length ? Math.max(...years) : null, viewportMeta: !!document.querySelector('meta[name=viewport]'),
      emails: [...new Set([...document.querySelectorAll('a[href^="mailto:"]')].map((a) => a.href.replace('mailto:', '').split('?')[0].toLowerCase()))].slice(0, 4),
    };
  }, INFORMATIVE.source);
  const https = pg.url().startsWith('https://');
  const raw = process.env.SHOT_DIR ? await pg.screenshot({ type: 'png' }).catch(() => null) : null;
  await ctx.close();
  const findings = [];
  if (d.scrollWidth > d.innerWidth + 5) findings.push({ strong: true, text: `The page is ${d.scrollWidth}px wide on a 390px phone, so visitors have to scroll sideways.` });
  if (d.imagesMissingAlt >= 2) findings.push({ strong: true, text: `${d.imagesMissingAlt} of ${d.images} images have no alt attribute at all.` });
  if (d.imagesEmptyAltInformative >= 2) findings.push({ strong: false, text: `${d.imagesEmptyAltInformative} informative images (buttons, logos or badges) have an empty alt text.` });
  if (d.h1 === 0) findings.push({ strong: false, text: 'The home page has no h1 heading.' });
  if (d.h1Empty > 0) findings.push({ strong: true, text: `${d.h1Empty} of ${d.h1} h1 headings are empty.` });
  if (insecure.length) findings.push({ strong: true, text: `The page requests insecure (http://) files that browsers block (${insecure.length} console errors).` });
  if (!https) findings.push({ strong: true, text: 'The site opens over http:// without redirecting to https.' });
  if (failed.length) findings.push({ strong: false, text: `${failed.length} of the site's own files return an error (${failed.slice(0, 2).join(', ')}).` });
  if (d.copyrightYear && d.copyrightYear <= new Date().getFullYear() - 2) findings.push({ strong: false, text: `The footer still says ${d.copyrightYear}.` });
  if (!d.telLink) findings.push({ strong: false, text: 'There is no tap-to-call phone link on the phone view.' });
  if (!d.forms && !d.mailto) findings.push({ strong: false, text: 'There is no contact form or e-mail link on the home page.' });
  const strong = findings.filter((f) => f.strong).length;
  const out = { url, status, https, ...d, insecureCount: insecure.length, failed: failed.slice(0, 4), findings, strongCount: strong, qualifies: strong >= 1 && findings.length >= 2 };
  if (raw && findings.length) out.shot = await annotate(browser, raw, url, (findings.find((f) => f.strong) || findings[0]).text);
  return out;
}

// Annotated phone screenshot for outreach (SHOT_DIR=<dir>): the real page as a visitor sees it + the one finding we will mention.
async function annotate(browser, raw, url, finding) {
  const fs = require('fs'), path = require('path'), crypto = require('crypto');
  const id = crypto.createHash('sha256').update(url + '|' + Date.now()).digest('hex').slice(0, 16);
  const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const host = new URL(url).hostname.replace(/^www\./, '');
  const html = `<html><body style="margin:0;width:600px;background:#0c0a28;font:16px/1.35 system-ui,sans-serif;color:#fff">
<div style="padding:22px 24px 12px;font-weight:800;font-size:22px">Your home page on a phone: ${esc(host)}</div>
<div style="display:flex;justify-content:center;padding:6px 0 0"><div style="width:390px;border:10px solid #000;border-radius:34px;overflow:hidden;box-shadow:0 0 0 3px #ff3b5c"><img src="data:image/png;base64,${raw.toString('base64')}" style="display:block;width:390px;height:auto"></div></div>
<div style="margin:18px 24px 0;padding:14px 16px;background:#ff3b5c;border-radius:14px;font-weight:700;font-size:18px">⚠ ${esc(finding)}</div>
<div style="padding:14px 24px 22px;color:#c9c4ee;font-size:14px">Measured by NovoPix on ${new Date().toISOString().slice(0, 10)} · novopix.uk</div></body></html>`;
  const pg = await browser.newPage({ viewport: { width: 600, height: 800 } });
  await pg.setContent(html, { waitUntil: 'load' });
  fs.mkdirSync(process.env.SHOT_DIR, { recursive: true });
  const file = path.join(process.env.SHOT_DIR, id + '.jpg');
  await pg.screenshot({ path: file, type: 'jpeg', quality: 78, fullPage: true });
  await pg.close();
  return file;
}

async function selftest() {
  const pages = {
    '/missing': '<html lang=en><head><meta name=viewport content="width=device-width"></head><body><h1>Hi</h1><img src="/a.png" width=200 height=200><img src="/b.png" width=200 height=200><img src="/c.png" width=200 height=200><a href="tel:1">call</a><form></form><p>© 2026</p></body></html>',
    '/empty': '<html lang=en><head><meta name=viewport content="width=device-width"></head><body><h1>Hi</h1><img alt="" src="/a.png" width=200 height=200><img alt="" src="/b.png" width=200 height=200><a href="tel:1">call</a><form></form><p>© 2026</p></body></html>',
    '/button': '<html lang=en><head><meta name=viewport content="width=device-width"></head><body><h1>Hi</h1><a href="/q"><img alt="" src="/callnow.png" width=200 height=200></a><a href="/q"><img alt="" src="/quote.png" width=200 height=200></a><a href="tel:1">call</a><form></form></body></html>',
    '/wide': '<html lang=en><body><h1></h1><div style="width:960px">x</div></body></html>',
  };
  const srv = http.createServer((q, s) => { const p = pages[q.url]; if (p) { s.setHeader('content-type', 'text/html'); s.end(p); } else { s.setHeader('content-type', 'image/png'); s.end(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAGQAAABkCAIAAAD/gAIDAAABFUlEQVR4nO3OUQkAIABEsetfWiv4Nx4IC7Cd7XvkByF+EOIHIX4Q4gchfhDiByF+EOIHIX4Q4gchfhDiByF+EOIHIX4Q4gchfhDiByF+EOIHIX4Q4gchfhDiByF+EOIHIX4Q4gchfhDiByF+EOIHIX4Q4gchfhDiByF+EOIHIX4Q4gchfhDiByF+EOIHIX4Q4gchfhDiByF+EOIHIX4Q4gchfhDiByF+EOIHIX4Q4gchfhDiByF+EOIHIX4Q4gchfhDiByF+EOIHIX4Q4gchfhDiByF+EOIHIX4Q4gchfhDiByF+EOIHIX4Q4gchfhDiByF+EOIHIX4Q4gchfhDiByF+EOIHIX4Q4gchfhDiByF+EOIHIReeLesrH9s1agAAAABJRU5ErkJggg==', 'base64')); } }).listen(0);
  const base = `http://127.0.0.1:${srv.address().port}`;
  const b = await chromium.launch();
  const r = {};
  for (const k of Object.keys(pages)) r[k] = await measure(base + k, b);
  await b.close(); srv.close();
  const ok = [];
  const chk = (name, cond) => { ok.push([name, cond]); };
  chk('missing alt counted (3)', r['/missing'].imagesMissingAlt === 3);
  chk('empty alt NOT counted as missing', r['/empty'].imagesMissingAlt === 0 && r['/empty'].imagesEmptyAlt === 2);
  chk('empty decorative alt is not a finding', !r['/empty'].findings.some((f) => /alt/.test(f.text)));
  chk('empty alt on buttons IS an informative finding', r['/button'].imagesEmptyAltInformative === 2 && r['/button'].findings.some((f) => /informative/.test(f.text)));
  chk('horizontal scroll detected', r['/wide'].scrollWidth > 390 && r['/wide'].findings.some((f) => /sideways/.test(f.text)));
  chk('empty h1 detected', r['/wide'].h1Empty === 1);
  chk('http site flagged', r['/missing'].https === false && r['/missing'].findings.some((f) => /http:\/\//.test(f.text)));
  for (const [n, c] of ok) console.log(c ? 'PASS' : 'FAIL', n);
  process.exit(ok.every(([, c]) => c) ? 0 : 1);
}

(async () => {
  const args = process.argv.slice(2);
  if (args[0] === '--selftest') return selftest();
  const b = await chromium.launch();
  for (const u of args) console.log(JSON.stringify(await measure(u, b)));
  await b.close();
})();

#!/usr/bin/env node
// Audyt postów Metricool (getScheduledPosts) pod reguły z docs/plan-wspolny.md.
// Użycie: node tools/audit-posts.cjs <novopix|pepsafe|night> <plik.json>   (plik = odpowiedź getScheduledPosts, {"data":[...]})
// Kod wyjścia 1 = są błędy. --selftest = testy na znanych przypadkach.
const fs = require('fs');
const NETS = { novopix: ['instagram', 'tiktok', 'linkedin'], pepsafe: ['instagram', 'facebook', 'tiktok', 'youtube'], night: ['tiktok', 'instagram', 'youtube'] };
const OTHER = { novopix: /pepsafe|night ?stories|nightstories/i, pepsafe: /novopix|night ?stories|nightstories/i, night: /pepsafe|novopix/i };

function audit(brand, posts) {
  const out = [];
  for (const p of posts) {
    const t = p.text || '', nets = (p.providers || []).map((x) => x.network);
    const id = `${p.publicationDate && p.publicationDate.dateTime} ${nets.join('+')}`;
    const err = (m) => out.push({ id, level: 'ERR', m });
    const warn = (m) => out.push({ id, level: 'WARN', m });
    for (const n of nets) if (!NETS[brand].includes(n)) err(`sieć ${n} nie należy do marki`);
    if (OTHER[brand].test(t)) err('tekst wymienia inną markę');
    if (brand === 'novopix') {
      if (/(?<!https?:\/\/)(?<![\w.-])(scanner\.)?novopix\.uk\/[^\s]+/i.test(t.replace(/See novopix\.uk/gi, ''))) err('link bez https://');
      for (const u of t.match(/https?:\/\/(?:scanner\.)?novopix\.uk[^\s)]*/g) || []) {
        if (!/utm_source=/.test(u) || !/utm_medium=/.test(u) || !/utm_campaign=/.test(u)) err(`link bez UTM: ${u}`);
      }
      if (/See novopix\.uk(?!\/)/i.test(t) && !/https:\/\/novopix\.uk/.test(t)) err('„See novopix.uk” bez linku z https:// i UTM');
      if (!/\d/.test((t.split('\n')[0]) || '')) err('pierwsza linijka bez liczby');
      if (/hosting[^.\n]{0,40}£\s?\d|£\s?\d[^.\n]{0,40}hosting/i.test(t)) err('cena hostingu');
      if (/free websites?|websites? for free/i.test(t) && !/pay only for hosting/i.test(t)) warn('„free” bez „you pay only for hosting”');
      if (nets.includes('instagram') && /https?:\/\//.test(t) && !/link in bio/i.test(t)) err('IG z linkiem bez „(link in bio)”');
      if (nets.includes('tiktok') && /link in bio/i.test(t)) err('TikTok z „link in bio”');
    }
    if (brand === 'pepsafe') {
      if (!/More at pepsafe\.info/.test(t)) err('brak „More at pepsafe.info”');
      if (!/#pepsafe\b/.test(t)) err('brak #pepsafe');
      if (/\b(ask|tell|talk to|speak to|consult|check with|see)\s+(your|a)\s+(doctor|gp|pharmacist|healthcare|physician)/i.test(t)) err('porada medyczna („ask/tell your doctor”)');
      const n = (t.match(/#\w+/g) || []).length;
      if (n < 8 || n > 12) warn(`hashtagów ${n} (reguła 8–12)`);
    }
    if (brand === 'night') {
      const n = (t.match(/#\w+/g) || []).length;
      if (n !== 5) err(`hashtagów ${n}, ma być 5`);
      if (!/Want a Part 2\?|Should I tell you what happened next\?/.test(t)) err('brak zaproszenia do Part 2');
      if (/\b[ap]\.?m\.?\b/i.test(t)) err('a.m./p.m.');
      if (nets.includes('instagram') && (p.firstCommentText || '').trim()) err('IG z firstCommentText');
    }
  }
  return out;
}
module.exports = { audit };
if (require.main === module) {
  const [a, b] = process.argv.slice(2);
  if (a === '--selftest') {
    const good = { novopix: { publicationDate: { dateTime: 'x' }, providers: [{ network: 'instagram' }], text: 'Our free check looks at 4 things.\nTry it: https://scanner.novopix.uk/?utm_source=instagram&utm_medium=post&utm_campaign=c1 (link in bio)\nWant a demo of your idea? See https://novopix.uk/?utm_source=instagram&utm_medium=post&utm_campaign=c1\n#novopix' } };
    const bad = [
      ['novopix', 'Is your website OK?\nTry it: scanner.novopix.uk/check (link in bio)\nSee novopix.uk', ['bez liczby', 'bez https', 'See novopix.uk']],
      ['novopix', 'We build 3 sites. https://novopix.uk/?x=1 hosting costs £5', ['bez UTM', 'cena hostingu']],
      ['night', 'At 3 a.m. I heard it #a #b', ['hashtag', 'a.m.', 'Part 2']],
      ['pepsafe', 'Fact about NovoPix. #pepsafe', ['inną markę', 'More at']],
      ['pepsafe', 'Vomiting causes fluid loss. Tell your doctor if symptoms persist.\nMore at pepsafe.info #pepsafe', ['porada medyczna']],
    ];
    let fails = 0;
    const g = audit('novopix', [good.novopix]); if (g.filter((x) => x.level === 'ERR').length) { console.log('FAIL good', g); fails++; } else console.log('PASS good');
    for (const [br, t, want] of bad) {
      const r = audit(br, [{ publicationDate: { dateTime: 'x' }, providers: [{ network: br === 'night' ? 'tiktok' : 'instagram' }], text: t }]).map((x) => x.m).join(' | ');
      const ok = want.every((w) => r.includes(w)); if (!ok) fails++;
      console.log(ok ? 'PASS' : 'FAIL', br, r);
    }
    process.exit(fails ? 1 : 0);
  }
  const posts = JSON.parse(fs.readFileSync(b, 'utf8')).data || [];
  const r = audit(a, posts);
  for (const x of r) console.log(x.level, x.id, x.m);
  console.log(`posts: ${posts.length}, ERR: ${r.filter((x) => x.level === 'ERR').length}, WARN: ${r.filter((x) => x.level === 'WARN').length}`);
  process.exit(r.some((x) => x.level === 'ERR') ? 1 : 0);
}

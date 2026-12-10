import crypto from "crypto";
import fs from "fs";
import path from "path";
import { promises as dns } from "dns";
import type { Express, Request, Response } from "express";
import { sendMail, smtpConfigured, smtpFrom } from "./mailer";
import { checkRateLimit } from "./security";
import { utmSummary, oneThingSummary } from "./stats";
import { oneThingFeedback } from "./transcribe";
import { resetChatPause } from "./chat";
import { inboxFolders, pollInbox, suppressAddress, addExempt, checkMailAi, inboxDebug, verifyOfficeSmtp, saveGeminiKeys, isSuppressed, officeConfigured, recordOutreach, lastSentAtMs, sendAsOffice, sentLastHourCount, sentTodayCount, wasSentTo } from "./inbox";

// Sender for a few hand-checked business offers (decision of the owner, 29.11). Protected by a secret token; only its SHA-256 is stored here.
// Limits: 20 messages per UTC day, 6 per hour, at least 3 minutes apart, one message per recipient per process lifetime, recipients outside novopix.uk only.
// Several operators may hold a token (the offers session and the main session); only SHA-256 hashes are stored.
const TOKEN_SHA256S = ["72e5c9a689b90643a9bbc55ae8b11aa2bbfb015f29110b5cbe3a687c83c59b28", "6c3719a2c5004aa4705adb6ace56caf5cd9975c89f967df2e947757231536a4e", "2fc5581c85515f2a6e6047579e53af195fc6be52559f108af45b1d29a6bcd521", "229358bc5187e7561df9ce539ed912437bea481928d3bf49b4678295a0de0489", "32dedffe001dc41f520940188719cbd80d5895b90ec58096da09ab8f5f90afa8"];
// Bezpiecznik, nie ograniczenie: Spacemail blokuje konta, które wysyłają zrywami, a czarna lista domeny zepsułaby też zwykłą pocztę. Zmiana: OUTREACH_DAILY_MAX / OUTREACH_HOURLY_MAX.
const DAILY_MAX = Number(process.env.OUTREACH_DAILY_MAX) || 150;
const HOURLY_MAX = Number(process.env.OUTREACH_HOURLY_MAX) || 40;
const MIN_GAP_SEC = Number(process.env.OUTREACH_MIN_GAP_SEC) || 45; // spokojne tempo: min. 45 s między wiadomościami (decyzja właściciela 4.12: na maxa)
const sentTo = new Set<string>();
let day = "";
let countToday = 0;

function tokenOk(req: Request): boolean {
  const t = String(req.headers["x-outreach-token"] || "");
  if (t.length < 20) return false;
  const h = crypto.createHash("sha256").update(t).digest();
  return TOKEN_SHA256S.some((x) => crypto.timingSafeEqual(h, Buffer.from(x, "hex")));
}
function gate(req: Request, res: Response): boolean {
  const limit = checkRateLimit(`outreach_${req.ip || "local"}`, 20, 10 * 60 * 1000);
  if (!limit.allowed) { res.status(429).json({ ok: false }); return false; }
  if (!tokenOk(req)) { res.status(403).json({ ok: false }); return false; }
  return true;
}
const today = () => new Date().toISOString().slice(0, 10);

async function doSend(b: any): Promise<{ status: number; body: any }> {
    if (!smtpConfigured()) return { status: 503, body: { ok: false, reason: "not_configured" } };
    if (day !== today()) { day = today(); countToday = 0; }
    
    const to = String(b.to || "").trim().toLowerCase();
    const subject = String(b.subject || "").trim();
    const text = String(b.text || "").trim();
    const fromOverride = b.from ? String(b.from).trim().toLowerCase() : undefined;
    const replyTo = b.replyTo ? String(b.replyTo).trim().toLowerCase() : undefined;
    const okMail = (s: string) => /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[a-z]{2,}$/i.test(s) && s.length <= 120;
    if (!okMail(to) || /@(?:[a-z0-9-]+\.)*novopix\.uk$/.test(to)) return { status: 422, body: { ok: false, reason: "bad_recipient" } };
    if (subject.length < 3 || subject.length > 150 || /[\r\n]/.test(subject) || text.length < 40 || text.length > 6000) return { status: 422, body: { ok: false, reason: "bad_content" } };
    if (fromOverride && !/^[a-z0-9._-]+@novopix\.uk$/.test(fromOverride)) return { status: 422, body: { ok: false, reason: "bad_from" } };
    if (replyTo && !/^[a-z0-9._-]+@novopix\.uk$/.test(replyTo)) return { status: 422, body: { ok: false, reason: "bad_reply_to" } };
    if (isSuppressed(to)) return { status: 409, body: { ok: false, reason: "suppressed" } };
    // Limity i odstęp sprawdzamy przed zapytaniem DNS: kolejka pyta co 10 s, a DNS ma kosztować tylko wtedy, gdy wysyłka jest możliwa.
    if (Math.max(countToday, sentTodayCount()) >= DAILY_MAX) return { status: 429, body: { ok: false, reason: "daily_limit" } };
    if (sentLastHourCount() >= HOURLY_MAX) return { status: 429, body: { ok: false, reason: "hourly_limit" } };
    { const w = Math.ceil((lastSentAtMs() + MIN_GAP_SEC * 1000 - Date.now()) / 1000); if (w > 0) return { status: 429, body: { ok: false, reason: "too_soon", retryAfterSec: w } }; }
    // Domena bez serwera poczty (brak MX/A) = na pewno odbicie: nie wysyłamy, nie psujemy reputacji nadawcy.
    try {
      const dom = to.split("@")[1];
      const mx = await dns.resolveMx(dom).catch(() => []);
      if (!mx.length) { const a = await dns.resolve4(dom).catch(() => []); if (!a.length) return { status: 422, body: { ok: false, reason: "no_mail_server" } }; }
    } catch { /* błąd DNS po naszej stronie: nie blokuj */ }
    if (sentTo.has(to) || wasSentTo(to)) return { status: 409, body: { ok: false, reason: "already_sent" } };
    if (Math.max(countToday, sentTodayCount()) >= DAILY_MAX) return { status: 429, body: { ok: false, reason: "daily_limit" } };
    if (sentLastHourCount() >= HOURLY_MAX) return { status: 429, body: { ok: false, reason: "hourly_limit" } };
    const waitSec = Math.ceil((lastSentAtMs() + MIN_GAP_SEC * 1000 - Date.now()) / 1000);
    if (waitSec > 0) return { status: 429, body: { ok: false, reason: "too_soon", retryAfterSec: waitSec } };
    // Gdy w panelu jest skonfigurowana skrzynka office@, oferty wychodzą z niej (nadawca = office@); w przeciwnym razie z konta SMTP panelu.
    let out: { ok: true; messageId: string } | { ok: false; reason: string; error?: string };
    if (officeConfigured()) {
      const r = await sendAsOffice({ to, subject, text });
      out = r.ok ? r : { ok: false, reason: "failed", error: r.error };
    } else {
      out = await sendMail({ to, subject, text, replyTo, from: fromOverride });
    }
    if (!out.ok) return { status: 502, body: { ok: false, reason: out.reason, error: out.error } };
    recordOutreach(to, subject, text);
    sentTo.add(to); countToday++;
    return { status: 200, body: { ok: true, messageId: out.messageId, sentToday: countToday } };
}

type QItem = { to: string; subject: string; text: string; replyTo?: string; tries: number };
const queueLog: string[] = [];
const queueFile = () => path.join(process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(process.cwd(), "data"), "outreach-queue.json");
function loadQueue(): QItem[] { try { return JSON.parse(fs.readFileSync(queueFile(), "utf-8")) || []; } catch { return []; } }
function saveQueue(q: QItem[]) { try { fs.mkdirSync(path.dirname(queueFile()), { recursive: true }); fs.writeFileSync(queueFile(), JSON.stringify(q), { mode: 0o600 }); } catch { /* brak zapisu: kolejka zostaje w pamięci następnego odczytu pustą */ } }
let queueBusy = false;
async function queueTick() {
  if (queueBusy) return;
  const q = loadQueue();
  if (!q.length) return;
  queueBusy = true;
  try {
    const it = q[0];
    const r = await doSend({ to: it.to, subject: it.subject, text: it.text, replyTo: it.replyTo });
    const reason = String(r.body?.reason || "");
    if (r.status === 429) return; // za wcześnie / limit: spróbuj przy następnym ticku
    if (r.status === 200) queueLog.push(`${new Date().toISOString()} sent ${it.to.replace(/^(.).*@/, "$1***@")}`);
    else if (r.status === 502 && ++it.tries < 3) { saveQueue(q); return; }
    else queueLog.push(`${new Date().toISOString()} drop ${it.to.replace(/^(.).*@/, "$1***@")} ${reason || r.status}`);
    saveQueue(q.slice(1));
  } finally { queueBusy = false; }
}

export function registerOutreach(app: Express) {
  // Owner-supplied Gemini keys (one for the website chat, one for e-mail drafts). Stored encrypted; never returned.
  app.post("/api/outreach/smtp-check", async (req, res) => { if (!gate(req, res)) return; res.json({ ok: true, results: await verifyOfficeSmtp() }); });
  app.post("/api/outreach/folders", async (req, res) => { if (!gate(req, res)) return; res.json(await inboxFolders()); });
  app.post("/api/outreach/poll", async (req, res) => { if (!gate(req, res)) return; res.json({ ok: true, result: await pollInbox(), inbox: inboxDebug() }); });
  app.post("/api/outreach/ai-check", async (req, res) => { if (!gate(req, res)) return; res.json({ ok: true, results: await checkMailAi(), inbox: inboxDebug() }); });
  app.get("/api/outreach/onething", (req, res) => { if (!gate(req, res)) return; res.json({ ok: true, usage: oneThingSummary(Number(req.query.days) || 7), feedback: oneThingFeedback().slice(0, 50) }); });
  app.get("/api/outreach/visits", (req, res) => { if (!gate(req, res)) return; res.json({ ok: true, days: Math.min(Math.max(Number(req.query.days) || 7, 1), 90), campaigns: utmSummary(Number(req.query.days) || 7) }); });
  app.post("/api/outreach/suppress", (req, res) => { if (!gate(req, res)) return; const e = String((req.body || {}).email || "").trim().toLowerCase(); if (!/^@?[^\s@]+(@[^\s@]+)?\.[a-z]{2,}$/.test(e)) return res.status(422).json({ ok: false }); const n = suppressAddress(e); res.json({ ok: true, suppressed: isSuppressed(e.startsWith("@") ? "x" + e : e), count: n }); });
  app.post("/api/outreach/exempt", (req, res) => { if (!gate(req, res)) return; const list = addExempt(String((req.body || {}).email || "")); res.json({ ok: true, count: list.length }); });
  app.post("/api/outreach/keys", (req, res) => {
    if (!gate(req, res)) return;
    const b: any = req.body || {};
    const saved = saveGeminiKeys({ chat: b.chat, mail: b.mail });
    resetChatPause();
    res.json({ ok: true, saved });
  });
  // Zapis wcześniejszej wysyłki (bez wysyłania), żeby nie dublować i żeby AI znało kontekst.
  app.post("/api/outreach/note", (req, res) => {
    if (!gate(req, res)) return;
    const b: any = req.body || {};
    const to = String(b.to || "").trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/.test(to) || !b.subject || !b.text) return res.status(422).json({ ok: false });
    recordOutreach(to, String(b.subject).slice(0, 150), String(b.text).slice(0, 4000));
    res.json({ ok: true });
  });
  // Codzienny raport do właściciela (decyzja 10.12). Adres podaje wywołujący; w repo tylko jego SHA-256. Nie liczy się do limitów ofert.
  app.post("/api/outreach/report", async (req, res) => {
    if (!gate(req, res)) return;
    const b: any = req.body || {};
    const to = String(b.to || "").trim().toLowerCase();
    const subject = String(b.subject || "").trim().slice(0, 150);
    const text = String(b.text || "").trim().slice(0, 20000);
    if (crypto.createHash("sha256").update(to).digest("hex") !== "691d2aef089beac3eab4623b16a3133941275092735f369172feec1fb70e9f53") return res.status(422).json({ ok: false, reason: "bad_recipient" });
    if (subject.length < 3 || /[\r\n]/.test(subject) || text.length < 10) return res.status(422).json({ ok: false, reason: "bad_content" });
    const out = officeConfigured() ? await sendAsOffice({ to, subject, text }) : await sendMail({ to, subject, text });
    res.status(out.ok ? 200 : 502).json(out.ok ? { ok: true } : { ok: false, error: (out as any).error });
  });
  app.get("/api/outreach/status", (req, res) => {
    if (!gate(req, res)) return;
    if (day !== today()) { day = today(); countToday = 0; }
    res.json({ ok: true, configured: smtpConfigured(), office: officeConfigured(), from: officeConfigured() ? "office" : smtpFrom(), sentToday: Math.max(countToday, sentTodayCount()), dailyMax: DAILY_MAX, hourlyMax: HOURLY_MAX, minGapSec: MIN_GAP_SEC });
  });
  app.post("/api/outreach/send", async (req, res) => {
    if (!gate(req, res)) return;
    const r = await doSend(req.body || {});
    res.status(r.status).json(r.body);
  });
  // Kolejka po stronie panelu: wysyła sama, z zachowaniem odstępu i limitów, niezależnie od restartów klienta.
  app.post("/api/outreach/queue", (req, res) => {
    if (!gate(req, res)) return;
    const items = Array.isArray((req.body || {}).items) ? (req.body as any).items.slice(0, 200) : [];
    const q = loadQueue(); let added = 0;
    for (const it of items) {
      const to = String(it?.to || "").trim().toLowerCase();
      if (!to || q.some((x) => x.to === to)) continue;
      q.push({ to, subject: String(it.subject || ""), text: String(it.text || ""), replyTo: it.replyTo ? String(it.replyTo) : undefined, tries: 0 });
      added++;
    }
    saveQueue(q);
    res.json({ ok: true, added, queued: q.length });
  });
  app.get("/api/outreach/queue", (req, res) => { if (!gate(req, res)) return; const q = loadQueue(); res.json({ ok: true, queued: q.length, next: q[0]?.to?.replace(/^(.).*@/, "$1***@") || null, log: queueLog.slice(-20) }); });
  app.delete("/api/outreach/queue", (req, res) => { if (!gate(req, res)) return; saveQueue([]); res.json({ ok: true, queued: 0 }); });
  setInterval(queueTick, 10_000).unref();
}

import crypto from "crypto";
import fs from "fs";
import path from "path";
import type { Express } from "express";
import nodemailer from "nodemailer";
import { GoogleGenAI } from "@google/genai";
import { ImapFlow } from "imapflow";
import { simpleParser } from "mailparser";
import { requireAgencyAuth } from "./security";
import { sendMail, smtpConfigured, alertRecipient } from "./mailer";

// Skrzynka office@novopix.uk: odczyt odpowiedzi (IMAP), automatyczne wypisy, szkice odpowiedzi od AI i wysyłka DOPIERO po zatwierdzeniu w panelu.
// Hasło skrzynki i klucz AI są szyfrowane (AES-256-GCM, klucz z INTERNAL_TOKEN) i nigdy nie wracają do przeglądarki.

export type ItemStatus = "new" | "draft" | "sent" | "rejected" | "unsub" | "ignored";
export interface InboxItem {
  id: string; uid: number; from: string; name: string; subject: string; text: string; messageId: string;
  receivedAt: string; status: ItemStatus; draft: string; aiError?: string; sentAt?: string; finalText?: string; autoSent?: boolean; draftReal?: boolean; alerted?: boolean; smtp?: string;
}
interface Settings {
  enabled: boolean; user: string; passEnc: string; aiKeyEnc: string; gemMailEnc?: string; gemChatEnc?: string; autoSend?: boolean; lastReportWeek?: string; lastBackupDay?: string; exempt?: string[];
  imapHost: string; imapPort: number; smtpHost: string; smtpPort: number;
  lastPoll: string | null; lastError: string | null; lastUid: number;
}
interface State { settings: Settings; suppress: string[]; items: InboxItem[]; sent: Record<string, { subject: string; text: string; at: string }> }

const DEFAULTS: Settings = {
  enabled: false, user: "office@novopix.uk", passEnc: "", aiKeyEnc: "", autoSend: true,
  imapHost: "mail.spacemail.com", imapPort: 993, smtpHost: "smtp.spacemail.com", smtpPort: 465,
  lastPoll: null, lastError: null, lastUid: 0,
};
const AI_MODEL = process.env.INBOX_AI_MODEL || "claude-haiku-5-5";
const aiBase = () => (process.env.ANTHROPIC_BASE_URL || "https://api.anthropic.com").replace(/\/$/, "");
const stateFile = () => path.join(process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(process.cwd(), "data"), "inbox-state.json");

let state: State | null = null;
function load(): State {
  if (state) return state;
  let s: Partial<State> = {};
  try { s = JSON.parse(fs.readFileSync(stateFile(), "utf-8")) || {}; } catch { /* pierwszy start */ }
  state = { settings: { ...DEFAULTS, ...(s.settings || {}), ...(s.settings?.imapHost === "imap.spacemail.com" ? { imapHost: "mail.spacemail.com" } : {}) }, suppress: s.suppress || [], items: s.items || [], sent: s.sent || {} };
  return state;
}
function save() {
  const f = stateFile();
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const tmp = f + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(load()), { mode: 0o600 });
  fs.renameSync(tmp, f);
}

// --- szyfrowanie sekretów ---
function key(): Buffer | null {
  const m = String(process.env.INTERNAL_TOKEN || "");
  return m.length >= 24 ? crypto.scryptSync(m, "novopix-inbox-v1", 32) : null;
}
export function encryptSecret(plain: string): string {
  const k = key();
  if (!k) throw new Error("no_key");
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", k, iv);
  const enc = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return ["v1", iv.toString("base64"), c.getAuthTag().toString("base64"), enc.toString("base64")].join(":");
}
export function decryptSecret(blob: string): string {
  const k = key();
  if (!k || !blob) return "";
  try {
    const [v, iv, tag, data] = blob.split(":");
    if (v !== "v1") return "";
    const d = crypto.createDecipheriv("aes-256-gcm", k, Buffer.from(iv, "base64"));
    d.setAuthTag(Buffer.from(tag, "base64"));
    return Buffer.concat([d.update(Buffer.from(data, "base64")), d.final()]).toString("utf8");
  } catch { return ""; }
}

// --- czysta logika (testowana) ---
export function stripQuoted(text: string): string {
  const lines = String(text || "").replace(/\r/g, "").split("\n");
  const out: string[] = [];
  for (const l of lines) {
    if (/^>/.test(l) || /^On .{5,200} wrote:\s*$/i.test(l) || /^-{2,}\s*(Original Message|Forwarded)/i.test(l) || /^From:\s.+@/i.test(l)) break;
    out.push(l);
  }
  return out.join("\n").trim();
}
export function classify(from: string, subject: string, text: string, headers: { autoSubmitted?: string; precedence?: string } = {}): "unsubscribe" | "auto" | "reply" {
  const f = from.toLowerCase();
  if (/mailer-daemon|postmaster|no-?reply|donotreply/.test(f)) return "auto";
  if (headers.autoSubmitted && headers.autoSubmitted.toLowerCase() !== "no") return "auto";
  if (/^(bulk|junk|list)$/i.test(headers.precedence || "")) return "auto";
  if (/^(undeliverable|delivery status|out of office|automatic reply|auto:|autoreply)/i.test(subject.trim())) return "auto";
  const head = stripQuoted(text).slice(0, 600);
  if (/\b(no,? thanks|no thank you|unsubscribe|stop (emailing|contacting|sending|writing)|remove (me|us)( from)?|do not (contact|email|write)|don'?t (contact|email|write)|not interested|take (me|us) off|opt.?out)\b/i.test(head)) return "unsubscribe";
  return "reply";
}
export function isSuppressed(email: string): boolean {
  const e = String(email || "").trim().toLowerCase();
  const dom = e.split("@")[1] || "";
  return load().suppress.some((s) => s === e || (s.startsWith("@") && s === "@" + dom));
}
function addSuppressed(email: string) {
  const e = email.trim().toLowerCase();
  const s = load();
  if (e && !s.suppress.includes(e)) s.suppress.push(e);
}
export function suppressAddress(email: string): number {
  const e = String(email || "").trim().toLowerCase();
  const st = load();
  if (/^@?[^\s@]+(@[^\s@]+)?\.[a-z]{2,}$/.test(e) && !st.suppress.includes(e)) { st.suppress.push(e); save(); }
  return st.suppress.length;
}
export function wasSentTo(email: string): boolean { return !!load().sent[String(email || "").trim().toLowerCase()]; }
export function sentTodayCount(): number { const d = new Date().toISOString().slice(0, 10); return Object.values(load().sent).filter((x) => x.at.slice(0, 10) === d).length; }
export function sentLastHourCount(): number { const since = Date.now() - 3600000; return Object.values(load().sent).filter((x) => Date.parse(x.at) >= since).length; }
export function lastSentAtMs(): number { return Object.values(load().sent).reduce((m, x) => Math.max(m, Date.parse(x.at) || 0), 0); }
export function recordOutreach(to: string, subject: string, text: string) {
  const s = load();
  s.sent[to.trim().toLowerCase()] = { subject, text: text.slice(0, 4000), at: new Date().toISOString() };
  save();
}

// --- wysyłka jako office@ ---
// Gemini keys saved from the owner (encrypted at rest); fall back to the server's GEMINI_API_KEY.
export function mailGeminiKey(): string { return decryptSecret(load().settings.gemMailEnc || "") || String(process.env.GEMINI_API_KEY || ""); }
export function chatGeminiKey(): string { return decryptSecret(load().settings.gemChatEnc || "") || String(process.env.GEMINI_API_KEY || ""); }
export function saveGeminiKeys(k: { chat?: string; mail?: string }): { chat: boolean; mail: boolean } {
  const s = load().settings;
  const ok = (v?: string) => typeof v === "string" && /^[\w.\-]{20,200}$/.test(v.trim());
  if (ok(k.chat)) s.gemChatEnc = encryptSecret(k.chat!.trim());
  if (ok(k.mail)) s.gemMailEnc = encryptSecret(k.mail!.trim());
  save();
  return { chat: !!s.gemChatEnc, mail: !!s.gemMailEnc };
}
function officePass() { return decryptSecret(load().settings.passEnc); }
export function officeConfigured(): boolean { const s = load().settings; return !!(s.user && officePass()); }
function transportFor(host: string, port: number) {
  const s = load().settings;
  return nodemailer.createTransport({
    host, port, secure: process.env.INBOX_SMTP_SECURE ? process.env.INBOX_SMTP_SECURE === "true" : port === 465,
    auth: { user: s.user, pass: officePass() }, connectionTimeout: 12000, greetingTimeout: 12000, socketTimeout: 20000,
  });
}
// Same mail server as the contact@ account first (known to work from the VPS), then the usual Spacemail endpoints.
function smtpCandidates(): { host: string; port: number }[] {
  const s = load().settings;
  if (process.env.INBOX_SMTP_HOST) return [{ host: process.env.INBOX_SMTP_HOST, port: Number(process.env.INBOX_SMTP_PORT) || s.smtpPort }];
  const list: { host: string; port: number }[] = [];
  if (process.env.SMTP_HOST) list.push({ host: process.env.SMTP_HOST, port: Number(process.env.SMTP_PORT) || 587 });
  list.push({ host: s.smtpHost, port: s.smtpPort }, { host: "mail.spacemail.com", port: 465 }, { host: "smtp.spacemail.com", port: 587 }, { host: "mail.spacemail.com", port: 587 });
  return list.filter((c, i) => list.findIndex((x) => x.host === c.host && x.port === c.port) === i);
}
// Connection and login check only (no mail is sent): which server/port works for office@.
export async function verifyOfficeSmtp(): Promise<{ host: string; port: number; ok: boolean; error?: string }[]> {
  const out: { host: string; port: number; ok: boolean; error?: string }[] = [];
  for (const c of smtpCandidates()) {
    try { await transportFor(c.host, c.port).verify(); out.push({ ...c, ok: true }); }
    catch (e: any) { out.push({ ...c, ok: false, error: String(e?.message || e).slice(0, 100) }); }
  }
  return out;
}
// Diagnostic: can the e-mail draft key answer on each model? (no mail is sent)
export async function checkMailAi(): Promise<{ model: string; ok: boolean; error?: string }[]> {
  const out: { model: string; ok: boolean; error?: string }[] = [];
  for (const m of [process.env.GEMINI_DRAFT_MODEL || "gemini-3.5-flash-lite", process.env.GEMINI_MODEL || "gemini-3.5-flash"]) {
    const r = await draftWithGemini("Their reply: How much is a website? Write our reply.", m);
    out.push(r.ok ? { model: m, ok: true } : { model: m, ok: false, error: r.error.slice(0, 160) });
  }
  return out;
}
export function addExempt(email: string): string[] { const st = load(); const e = email.trim().toLowerCase(); if (/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/.test(e)) { st.settings.exempt = Array.from(new Set([...(st.settings.exempt || []), e])); save(); } return st.settings.exempt || []; }
export function inboxDebug() { const st = load(); return { lastPoll: st.settings.lastPoll, lastError: st.settings.lastError, lastUid: st.settings.lastUid, autoSend: st.settings.autoSend !== false, enabled: st.settings.enabled, smtp: `${st.settings.smtpHost}:${st.settings.smtpPort}`, items: st.items.slice(0, 8).map((i) => ({ from: i.from.replace(/(.).+(@.+)/, "$1***$2"), status: i.status, auto: !!i.autoSent, draftReal: i.draftReal, err: i.aiError, age: Math.round((Date.now() - Date.parse(i.receivedAt)) / 60000) })) }; }
export async function sendAsOffice(m: { to: string; subject: string; text: string; inReplyTo?: string; references?: string }): Promise<{ ok: true; messageId: string; smtp?: string } | { ok: false; error: string }> {
  if (!officeConfigured()) return { ok: false, error: "not_configured" };
  let lastErr = "";
  for (const c of smtpCandidates()) {
    try {
      const info = await transportFor(c.host, c.port).sendMail({
        from: `NovoPix <${load().settings.user}>`, to: m.to, subject: m.subject, text: m.text, replyTo: load().settings.user,
        inReplyTo: m.inReplyTo, references: m.references,
      });
      const st = load().settings;
      if (st.smtpHost !== c.host || st.smtpPort !== c.port) { st.smtpHost = c.host; st.smtpPort = c.port; save(); } // remember what works
      const smtp = `${c.host}:${c.port} accepted=${(info.accepted || []).join(",") || "-"} rejected=${(info.rejected || []).join(",") || "-"} ${String(info.response || "").slice(0, 80)}`;
      if ((info.rejected || []).length && !(info.accepted || []).length) return { ok: false, error: `rejected: ${smtp}` };
      return { ok: true, messageId: String(info.messageId || ""), smtp };
    } catch (e: any) {
      lastErr = `${c.host}:${c.port} ${String(e?.message || e).slice(0, 120)}`;
      if (/Invalid login|535|auth/i.test(String(e?.message || e))) return { ok: false, error: lastErr }; // wrong password: other hosts will not help
    }
  }
  return { ok: false, error: lastErr.slice(0, 300) };
}

// --- szkic od AI ---
const SYSTEM = `You write short e-mail replies for NovoPix, a small new UK web studio. Write ONLY the reply text, plain text, no markdown, no subject line.
Facts you may use (nothing else): NovoPix builds and fixes websites for small businesses. Websites: Start GBP 349 (one-page site from our template, your brand and content, contact form, basic SEO) and Pro GBP 599 (up to 5 pages, forms, SEO basics, mobile-first, speed-checked), one-off, excluding VAT. Start and Pro can be ready in 5 working days from the moment we have the customer's content (text, logo, photos). Larger sites (up to 10 pages, two languages, integrations) are quoted separately and take longer. Free website check (the visitor can run it on their own site and get a list of concrete problems): https://scanner.novopix.uk/ . If their reply asks what we found, repeat only the observations from our earlier e-mail shown above. Pricing and an estimate calculator: novopix.uk/pricing/. Phone 07435 532 408 (9:00 to 16:00 UK time) but e-mail is preferred because phone is not always answered.
Rules: reply in the language of the message. Maximum 110 words. Warm, plain, no pressure, no sales language. Never invent prices, dates, guarantees, discounts, clients, or technical facts. If you do not know something or the person asks for something not listed, say we will check and reply by e-mail. Never promise a call or meeting. Do not give legal advice. Sign as "The NovoPix team". Do not add an unsubscribe line.`;
function draftPrompt(item: InboxItem): string {
  const ours = load().sent[item.from.toLowerCase()];
  return `${ours ? `Our earlier e-mail to them (subject: ${ours.subject}):\n${ours.text}\n\n` : ""}Their reply (subject: ${item.subject}):\n${item.text.slice(0, 3000)}\n\nWrite our reply.`;
}
async function draftWithGemini(prompt: string, model = process.env.GEMINI_DRAFT_MODEL || "gemini-3.5-flash-lite"): Promise<{ ok: true; text: string } | { ok: false; error: string }> {
  try {
    const ai = new GoogleGenAI({
      apiKey: mailGeminiKey(),
      httpOptions: { headers: { "User-Agent": "aistudio-build" }, ...(process.env.GEMINI_BASE_URL ? { baseUrl: process.env.GEMINI_BASE_URL } : {}) },
    });
    const r: any = await ai.models.generateContent({
      model,
      contents: prompt,
      config: { systemInstruction: SYSTEM, maxOutputTokens: 600, temperature: 0.4 },
    });
    noteAi("mail", false);
    const text = String(r?.text || "").trim();
    return text.length >= 10 ? { ok: true, text: text.slice(0, 1500) } : { ok: false, error: "ai_empty" };
  } catch (e: any) {
    noteAi("mail", /429|quota|RESOURCE_EXHAUSTED/i.test(String(e?.message || e)));
    return { ok: false, error: `gemini_failed: ${String(e?.message || e).slice(0, 160)}` };
  }
}
// Used when the AI service is out of quota or down: a safe, neutral draft the owner edits before sending.
export function templateDraft(item: InboxItem): string {
  const pl = /[ąćęłńóśźż]|\b(dzień dobry|dziękuję|proszę|cena|ile)\b/i.test(item.text + " " + item.subject);
  return pl
    ? "Dzień dobry,\n\ndziękujemy za odpowiedź. Sprawdzimy temat i odpiszemy e-mailem ze szczegółami. Jeśli chcesz, napisz nam więcej o tym, czego potrzebujesz.\n\nPozdrawiamy,\nThe NovoPix team"
    : "Hello,\n\nThank you for your reply. We'll look into this and get back to you by e-mail with the details. If it helps, feel free to tell us a little more about what you need.\n\nKind regards,\nThe NovoPix team";
}
export function aiProvider(): "anthropic" | "gemini" | "none" {
  if (decryptSecret(load().settings.aiKeyEnc)) return "anthropic";
  return mailGeminiKey() ? "gemini" : "none";
}
export async function draftReply(item: InboxItem, allowTemplate = true): Promise<{ ok: true; text: string; real?: boolean } | { ok: false; error: string }> {
  const apiKey = decryptSecret(load().settings.aiKeyEnc);
  const user = draftPrompt(item);
  if (!apiKey) {
    if (!mailGeminiKey()) return { ok: false, error: "no_ai_key" };
    let g = await draftWithGemini(user);
    if (!g.ok) g = await draftWithGemini(user, process.env.GEMINI_MODEL || "gemini-3.5-flash");
    if (g.ok) return { ...g, real: true };
    return allowTemplate ? { ok: true, text: templateDraft(item) } : g; // quota or outage: neutral template (manual approval) instead of nothing
  }
  try {
    const r = await fetch(`${aiBase()}/v1/messages`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": apiKey, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({ model: AI_MODEL, max_tokens: 450, system: SYSTEM, messages: [{ role: "user", content: user }] }),
      signal: AbortSignal.timeout(45000),
    });
    const j: any = await r.json().catch(() => ({}));
    if (!r.ok) return { ok: false, error: `ai_${r.status}: ${String(j?.error?.message || "").slice(0, 160)}` };
    const text = String((j.content || []).map((c: any) => c.text || "").join("")).trim();
    return text.length >= 10 ? { ok: true, text: text.slice(0, 1500) } : { ok: false, error: "ai_empty" };
  } catch (e: any) {
    return { ok: false, error: `ai_failed: ${String(e?.message || e).slice(0, 160)}` };
  }
}

// --- pełny automat: AI odpowiada samo (decyzja właściciela 29.11) ---
const AUTO_DAILY_MAX = Number(process.env.INBOX_AUTO_DAILY_MAX) || 20;
const AUTO_MIN_GAP_MS = 60 * 1000;
let lastAutoMs = 0;
// Messages that need a human: complaints, legal threats, data requests, abuse.
export const NEEDS_HUMAN = /\b(spam|report(ed)? you|solicitor|lawyer|legal action|sue|gdpr|data protection|ico\b|complain|harass|police|fraud|scam|stop (emailing|contacting)|remove me|reklamacj|skarg|prawnik|rodo|oszust)/i;
function autoSentToday(): number { const d = new Date().toISOString().slice(0, 10); return load().items.filter((x) => x.autoSent && (x.sentAt || "").startsWith(d)).length; }
// Gemini usage today (memory only): how many calls and how many were refused for quota.
const usage: { day: string; chat: { calls: number; limited: number }; mail: { calls: number; limited: number } } = { day: "", chat: { calls: 0, limited: 0 }, mail: { calls: 0, limited: 0 } };
export function noteAi(kind: "chat" | "mail", limited: boolean) {
  const d = new Date().toISOString().slice(0, 10);
  if (usage.day !== d) { usage.day = d; usage.chat = { calls: 0, limited: 0 }; usage.mail = { calls: 0, limited: 0 }; }
  usage[kind].calls++;
  if (limited) { usage[kind].limited++; if (usage[kind].limited === 1) alertOwner("Gemini limit reached", `The Gemini quota for ${kind === "chat" ? "the website chat" : "e-mail replies"} was refused today (after ${usage[kind].calls} calls). The chat uses ready-made answers and e-mail replies wait and retry automatically. If this repeats, enable billing for the key in Google AI Studio.`); }
}
export function aiUsageToday() { return usage; }
let lastErrAlert = 0;
function alertOwner(subject: string, text: string) { if (smtpConfigured()) void sendMail({ to: alertRecipient(), subject: `[NovoPix] ${subject}`, text }).catch(() => {}); }
// Everything that is not fine goes to contact@ once; everything else stays automatic.
function needsYou(item: InboxItem, reason: string) {
  if (item.alerted) return; item.alerted = true;
  alertOwner(`Needs you: reply from ${item.from}`, `${reason}\n\nFrom: ${item.from}\nSubject: ${item.subject}\n\n${item.text.slice(0, 800)}\n\nOpen the panel, tab "Replies", to answer it.`);
}
export async function autoReply(item: InboxItem): Promise<"sent" | "held" | "failed"> {
  const st = load();
  if (!st.settings.autoSend || !officeConfigured()) return "held";
  if (isSuppressed(item.from)) return "held";
  if (NEEDS_HUMAN.test(`${item.subject} ${item.text}`) || item.text.trim().length < 3) { item.status = item.draft ? "draft" : "new"; needsYou(item, "This message looks like a complaint, a legal or data request, or is empty, so it was not answered automatically."); return "held"; }
  if (autoSentToday() >= AUTO_DAILY_MAX) { needsYou(item, `The daily limit of ${AUTO_DAILY_MAX} automatic replies was reached.`); return "held"; }
  const exempt = (st.settings.exempt || []).includes(item.from.toLowerCase());
  if (!exempt && st.items.filter((x) => x.id !== item.id && x.from === item.from && x.autoSent && Date.now() - Date.parse(x.sentAt || "") < 24 * 3600 * 1000).length >= 6) { needsYou(item, "This sender already got 6 automatic replies in 24 h, so this one was not answered automatically."); return "held"; } // conversations may continue; only a runaway loop is stopped
  let draft = item.draft && item.draftReal ? item.draft : "";
  if (!draft) { const d = await draftReply(item, false); if (!d.ok || !d.text) { item.aiError = d.ok ? "ai_empty" : d.error; if (Date.now() - Date.parse(item.receivedAt) > 30 * 60 * 1000) needsYou(item, `The AI could not write a reply for over 30 minutes (${item.aiError}). It keeps trying every 5 minutes; you can also answer it by hand.`); return "held"; } draft = d.text; item.draft = draft; item.draftReal = true; item.aiError = undefined; }
  const wait = AUTO_MIN_GAP_MS - (Date.now() - lastAutoMs); if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  const out = await sendAsOffice({ to: item.from, subject: /^re:/i.test(item.subject) ? item.subject : `Re: ${item.subject}`, text: draft, inReplyTo: item.messageId || undefined, references: item.messageId || undefined });
  if (!out.ok) { item.aiError = `send_failed: ${out.error}`; needsYou(item, `Sending the automatic reply failed: ${out.error}`); return "failed"; }
  lastAutoMs = Date.now(); item.status = "sent"; item.sentAt = new Date().toISOString(); item.finalText = draft; item.autoSent = true; item.smtp = (out as any).smtp; item.aiError = undefined;
  return "sent";
}
// Items that are waiting (AI was unavailable): try again on every poll.
async function retryPending() {
  const st = load();
  for (const it of st.items) {
    if (it.status === "sent" || it.status === "unsub" || it.status === "ignored" || it.status === "rejected") continue;
    if (Date.now() - Date.parse(it.receivedAt) > 48 * 3600 * 1000) continue;
    if (it.draftReal === false) continue;
    await autoReply(it);
  }
}

// --- odczyt skrzynki ---
let polling = false;
// Diagnostyka: lista folderow skrzynki z liczba wiadomosci i ostatnimi nadawcami (zamaskowani), do szukania odpowiedzi poza INBOX.
export async function inboxFolders(): Promise<any> {
  const s = load();
  if (!officeConfigured()) return { ok: false, error: "not_configured" };
  const client = new ImapFlow({
    host: process.env.INBOX_IMAP_HOST || s.settings.imapHost, port: Number(process.env.INBOX_IMAP_PORT) || s.settings.imapPort,
    secure: process.env.INBOX_IMAP_SECURE ? process.env.INBOX_IMAP_SECURE === "true" : s.settings.imapPort === 993,
    auth: { user: s.settings.user, pass: officePass() }, logger: false,
  } as any);
  try {
    await client.connect();
    const out: any[] = [];
    for (const f of await client.list()) {
      let n = 0; const last: string[] = [];
      try {
        const lock = await client.getMailboxLock(f.path);
        try {
          n = Number((client.mailbox as any)?.exists || 0);
          if (n) for await (const m of client.fetch(`${Math.max(1, n - 4)}:*`, { envelope: true })) last.push(`${(m.envelope?.from?.[0]?.address || "").replace(/(.).+(@.+)/, "$1***$2")} | ${String(m.envelope?.subject || "").slice(0, 50)} | ${String(m.envelope?.date || "")}`);
        } finally { lock.release(); }
      } catch { /* folder not selectable */ }
      out.push({ path: f.path, exists: n, last });
    }
    return { ok: true, folders: out };
  } catch (e: any) { return { ok: false, error: String(e?.message || e).slice(0, 200) }; }
  finally { try { await client.logout(); } catch { /* ignore */ } }
}

export async function pollInbox(): Promise<{ ok: boolean; added: number; error?: string }> {
  const s = load();
  if (polling) return { ok: false, added: 0, error: "busy" };
  if (!officeConfigured()) return { ok: false, added: 0, error: "not_configured" };
  polling = true;
  let added = 0;
  const client = new ImapFlow({
    host: process.env.INBOX_IMAP_HOST || s.settings.imapHost, port: Number(process.env.INBOX_IMAP_PORT) || s.settings.imapPort,
    secure: process.env.INBOX_IMAP_SECURE ? process.env.INBOX_IMAP_SECURE === "true" : s.settings.imapPort === 993,
    auth: { user: s.settings.user, pass: officePass() }, logger: false,
  } as any);
  try {
    await client.connect();
    for (const folder of ["INBOX", "Spam", "Archive"]) {
    const uidKey = folder === "INBOX" ? "lastUid" : folder === "Spam" ? "lastUidSpam" : "lastUidArchive";
    let lock: any;
    try { lock = await client.getMailboxLock(folder); } catch { continue; }
    try {
      const max = Math.max(0, Number((client.mailbox as any)?.uidNext || 1) - 1);
      if (!(s.settings as any)[uidKey]) {
        // pierwszy odczyt: nie przetwarzamy historii skrzynki
        (s.settings as any)[uidKey] = max;
      } else if (max > (s.settings as any)[uidKey]) {
        for await (const msg of client.fetch(`${(s.settings as any)[uidKey] + 1}:*`, { uid: true, source: true }, { uid: true })) {
          if (msg.uid <= (s.settings as any)[uidKey]) continue;
          (s.settings as any)[uidKey] = Math.max((s.settings as any)[uidKey], msg.uid);
          const p = await simpleParser(msg.source as Buffer);
          const addr = (p.from?.value?.[0]?.address || "").toLowerCase();
          if (!addr || addr.endsWith("@novopix.uk")) continue;
          const text = stripQuoted(String(p.text || "")).slice(0, 4000);
          const kind = classify(addr, String(p.subject || ""), String(p.text || ""), {
            autoSubmitted: String(p.headers.get("auto-submitted") || ""), precedence: String(p.headers.get("precedence") || ""),
          });
          const item: InboxItem = {
            id: crypto.randomUUID(), uid: msg.uid, from: addr, name: String(p.from?.value?.[0]?.name || ""), subject: String(p.subject || "").slice(0, 200),
            text, messageId: String(p.messageId || ""), receivedAt: (p.date || new Date()).toISOString(),
            status: kind === "unsubscribe" ? "unsub" : kind === "auto" ? "ignored" : "new", draft: "",
          };
          if (kind === "unsubscribe") addSuppressed(addr);
          if (kind === "auto" && /mailer-daemon|postmaster/i.test(addr)) {
            // Odbicie (bounce): trwały błąd adresata (550/5.1.1) = adres nie istnieje, wpisz na listę wypisanych.
            const raw = String(p.text || "");
            if (/permanent|5\.1\.[01]|user unknown|recipient not found|does not exist|no such user/i.test(raw)) {
              const m = raw.match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi) || [];
              const bad = m.map((x) => x.toLowerCase()).find((x) => !x.endsWith("@novopix.uk") && !/mailer-daemon|postmaster/.test(x));
              if (bad) addSuppressed(bad);
            }
          }
          if (kind === "reply") {
            const d = await draftReply(item);
            if (d.ok) { item.draft = d.text; item.status = "draft"; item.draftReal = !!(d as any).real; } else item.aiError = d.error;
          }
          s.items.unshift(item); added++;
          if (kind === "reply") { try { await autoReply(item); } catch { /* stays for approval */ } }
          if (kind === "reply" && !load().settings.autoSend) alertOwner(`Reply from ${addr}: approve in the panel`, `${addr} replied: "${item.subject}".\n\n${text.slice(0, 600)}\n\nOpen the panel, tab "Replies", to approve or edit the draft.`);
        }
      }
    } finally { lock.release(); }
    }
    s.items = s.items.slice(0, 300);
    try { await retryPending(); } catch { /* ignore */ }
    s.settings.lastPoll = new Date().toISOString(); s.settings.lastError = null;
    save();
    return { ok: true, added };
  } catch (e: any) {
    s.settings.lastPoll = new Date().toISOString(); s.settings.lastError = String(e?.message || e).slice(0, 200);
    if (Date.now() - lastErrAlert > 6 * 3600 * 1000) { lastErrAlert = Date.now(); alertOwner("Inbox problem", `The panel could not read office@novopix.uk: ${s.settings.lastError}\nReplies from companies will not be answered until this works.`); }
    save();
    return { ok: false, added, error: s.settings.lastError || "failed" };
  } finally {
    polling = false;
    try { await client.logout(); } catch { /* ignore */ }
  }
}

// Daily state backup and Monday report, both by e-mail to contact@ (no secrets inside).
function isoWeek(d: Date): string { const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())); const day = t.getUTCDay() || 7; t.setUTCDate(t.getUTCDate() + 4 - day); const y0 = new Date(Date.UTC(t.getUTCFullYear(), 0, 1)); return `${t.getUTCFullYear()}-W${Math.ceil(((t.getTime() - y0.getTime()) / 86400000 + 1) / 7)}`; }
export async function maintenance(now = new Date()) {
  const st = load(); if (!smtpConfigured()) return;
  const day = now.toISOString().slice(0, 10);
  if (now.getUTCHours() >= 3 && st.settings.lastBackupDay !== day) {
    st.settings.lastBackupDay = day; save();
    const snap = { exportedAt: now.toISOString(), suppress: st.suppress, sent: st.sent, items: st.items.map((i) => ({ ...i })) };
    void sendMail({ to: alertRecipient(), subject: `[NovoPix] Daily backup ${day}`, text: "Daily copy of the replies panel state (suppression list, sent offers, replies). No passwords or keys inside.", attachments: [{ filename: `novopix-panel-${day}.json`, content: Buffer.from(JSON.stringify(snap)), contentType: "application/json" }] }).catch(() => {});
  }
  if (now.getUTCDay() === 1 && now.getUTCHours() >= 7 && st.settings.lastReportWeek !== isoWeek(now)) {
    st.settings.lastReportWeek = isoWeek(now); save();
    const weekAgo = Date.now() - 7 * 86400000;
    const items = st.items.filter((i) => Date.parse(i.receivedAt) >= weekAgo);
    const offers = Object.values(st.sent).filter((x) => Date.parse(x.at) >= weekAgo).length;
    const auto = items.filter((i) => i.autoSent).length, held = items.filter((i) => i.status !== "sent" && i.status !== "unsub" && i.status !== "ignored").length;
    alertOwner(`Weekly report ${isoWeek(now)}`, `Offers sent (last 7 days): ${offers}\nReplies received: ${items.filter((i) => i.status !== "ignored" && i.status !== "unsub").length}\nAnswered automatically: ${auto}\nWaiting for you: ${held}\nUnsubscribed ("no thanks"): ${items.filter((i) => i.status === "unsub").length} (total on the list: ${st.suppress.length})\nGemini today: chat ${usage.chat.calls} calls / ${usage.chat.limited} refused, e-mail ${usage.mail.calls} / ${usage.mail.limited}\nPanel: https://panel.novopix.uk/`);
  }
}
let timer: NodeJS.Timeout | null = null;
export function startInbox() {
  if (timer) return;
  const every = Number(process.env.INBOX_POLL_MS) || 5 * 60 * 1000;
  const tick = () => { if (load().settings.enabled) void pollInbox().catch(() => {}); };
  setTimeout(tick, 30000).unref?.();
  timer = setInterval(tick, every);
  timer.unref?.();
  const mt = setInterval(() => void maintenance().catch(() => {}), 60 * 60 * 1000); mt.unref?.();
  setTimeout(() => void maintenance().catch(() => {}), 60000).unref?.();
}

const pub = () => {
  const s = load();
  return {
    enabled: s.settings.enabled, user: s.settings.user, hasPassword: !!s.settings.passEnc, aiUsage: usage, autoSend: s.settings.autoSend !== false, hasAiKey: !!s.settings.aiKeyEnc, aiProvider: aiProvider(), canEncrypt: !!key(),
    lastPoll: s.settings.lastPoll, lastError: s.settings.lastError, suppressed: s.suppress.length,
  };
};

export function registerInboxRoutes(app: Express) {
  app.get("/api/inbox", requireAgencyAuth, (_req, res) => res.json({ settings: pub(), items: load().items.slice(0, 60) }));
  app.post("/api/inbox/settings", requireAgencyAuth, (req, res) => {
    const b: any = req.body || {};
    const s = load().settings;
    try {
      if (typeof b.pass === "string" && b.pass.trim()) s.passEnc = encryptSecret(b.pass.trim());
      if (typeof b.aiKey === "string" && b.aiKey.trim()) s.aiKeyEnc = encryptSecret(b.aiKey.trim());
    } catch { return res.status(503).json({ error: "Brak klucza szyfrowania na serwerze (INTERNAL_TOKEN)." }); }
    if (typeof b.user === "string" && /^[a-z0-9._-]+@novopix\.uk$/i.test(b.user.trim())) s.user = b.user.trim().toLowerCase();
    if (typeof b.enabled === "boolean") s.enabled = b.enabled;
    if (typeof b.autoSend === "boolean") s.autoSend = b.autoSend;
    if (b.resetCursor) s.lastUid = 0;
    save();
    res.json({ settings: pub() });
  });
  app.post("/api/inbox/poll", requireAgencyAuth, async (_req, res) => { res.json({ result: await pollInbox(), settings: pub(), items: load().items.slice(0, 60) }); });
  app.post("/api/inbox/:id/redraft", requireAgencyAuth, async (req, res) => {
    const it = load().items.find((x) => x.id === req.params.id);
    if (!it || it.status === "sent" || it.status === "unsub") return res.status(404).json({ error: "Not found" });
    const d = await draftReply(it);
    if (d.ok) { it.draft = d.text; it.status = "draft"; it.aiError = undefined; } else it.aiError = d.error;
    save();
    res.json({ item: it });
  });
  app.post("/api/inbox/:id/send", requireAgencyAuth, async (req, res) => {
    const it = load().items.find((x) => x.id === req.params.id);
    if (!it || it.status === "sent" || it.status === "unsub" || it.status === "ignored") return res.status(404).json({ error: "Not found" });
    const text = String((req.body || {}).text || "").trim();
    if (text.length < 5 || text.length > 4000) return res.status(422).json({ error: "Treść 5–4000 znaków." });
    if (isSuppressed(it.from)) return res.status(409).json({ error: "Ten adres jest na liście wypisanych." });
    const out = await sendAsOffice({ to: it.from, subject: /^re:/i.test(it.subject) ? it.subject : `Re: ${it.subject}`, text, inReplyTo: it.messageId || undefined, references: it.messageId || undefined });
    if (!out.ok) return res.status(502).json({ error: `Nie wysłano: ${out.error}` });
    it.status = "sent"; it.sentAt = new Date().toISOString(); it.finalText = text; it.smtp = (out as any).smtp;
    save();
    res.json({ item: it });
  });
  app.post("/api/inbox/:id/reject", requireAgencyAuth, (req, res) => {
    const it = load().items.find((x) => x.id === req.params.id);
    if (!it || it.status === "sent") return res.status(404).json({ error: "Not found" });
    it.status = "rejected"; save();
    res.json({ item: it });
  });
  app.post("/api/inbox/suppress", requireAgencyAuth, (req, res) => {
    const e = String((req.body || {}).email || "").trim().toLowerCase();
    if (!/^@?[^\s@]+(@[^\s@]+)?\.[a-z]{2,}$/.test(e)) return res.status(422).json({ error: "Zły adres." });
    addSuppressed(e); save();
    res.json({ settings: pub() });
  });
}

export function _resetInboxForTests() { state = null; polling = false; }

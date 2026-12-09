import type { Express, Request, Response } from "express";
import { GoogleGenAI } from "@google/genai";
import fs from "fs";
import path from "path";
import { checkRateLimit } from "./security";
import { chatGeminiKey, noteAi, sendAsOffice, officeConfigured } from "./inbox";
import { sendMail, smtpConfigured } from "./mailer";

// One Thing (novopix.uk/one-thing/): turns a short voice clip into a task line. Audio is processed in memory and never stored.
const ORIGINS = new Set(["https://novopix.uk", "https://www.novopix.uk"]);
const MIMES = /^audio\/(webm|mp4|m4a|x-m4a|aac|ogg|mpeg|wav)(;.*)?$/;
const DAILY_CAP = Number(process.env.TRANSCRIBE_DAILY_CAP || 300);
let capDay = "", capCount = 0;

function cors(req: Request, res: Response) {
  const o = String(req.headers.origin || "");
  if (ORIGINS.has(o)) { res.setHeader("Access-Control-Allow-Origin", o); res.setHeader("Vary", "Origin"); }
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "content-type");
  res.setHeader("Access-Control-Max-Age", "86400");
}

export function cleanTranscript(t: string): string {
  return String(t || "").replace(/[\r\n]+/g, " ").replace(/^["'“”\s]+|["'“”\s.]+$/g, "").replace(/\s{2,}/g, " ").trim().slice(0, 120);
}

export function registerTranscribe(app: Express) {
  app.options("/api/transcribe", (req, res) => { cors(req, res); res.sendStatus(204); });
  app.post("/api/transcribe", async (req, res) => {
    cors(req, res);
    const origin = String(req.headers.origin || "");
    if (origin && !ORIGINS.has(origin)) return res.status(403).json({ ok: false });
    const ip = req.ip || "local";
    if (!checkRateLimit(`tr_${ip}`, 15, 10 * 60 * 1000).allowed || !checkRateLimit("tr_all", 200, 60 * 60 * 1000).allowed) return res.status(429).json({ ok: false, error: "rate" });
    const mime = String(req.body?.mime || ""), audio = String(req.body?.audio || "");
    if (!MIMES.test(mime) || audio.length < 200 || audio.length > 700000 || !/^[A-Za-z0-9+/=]+$/.test(audio)) return res.status(422).json({ ok: false, error: "bad_input" });
    const lang = req.body?.lang === "pl" ? "Polish" : "English";
    if (!chatGeminiKey()) return res.status(503).json({ ok: false, error: "unavailable" });
    const d = new Date().toISOString().slice(0, 10);
    if (capDay !== d) { capDay = d; capCount = 0; }
    if (capCount >= DAILY_CAP) return res.status(503).json({ ok: false, error: "cap" });
    capCount++;
    try {
      const ai = new GoogleGenAI({ apiKey: chatGeminiKey(), httpOptions: { headers: { "User-Agent": "aistudio-build" }, ...(process.env.GEMINI_BASE_URL ? { baseUrl: process.env.GEMINI_BASE_URL } : {}) } } as any);
      const r: any = await Promise.race([
        ai.models.generateContent({
          model: process.env.GEMINI_CHAT_MODEL || "gemini-3.5-flash-lite",
          contents: [{ role: "user", parts: [
            { inlineData: { mimeType: mime.split(";")[0], data: audio } },
            { text: `Transcribe this short voice note. It is a to-do task, most likely in ${lang} (it may be Polish or English). Return only the spoken words as one short line, no quotes, no comments. If there is no clear speech, return an empty string.` },
          ] }],
          config: { maxOutputTokens: 200, temperature: 0 },
        } as any),
        new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), 20000)),
      ]);
      noteAi("chat", false);
      return res.json({ ok: true, text: cleanTranscript(r?.text || "") });
    } catch (e: any) {
      const m = String(e?.message || e).slice(0, 160); console.error("[transcribe]", m); noteAi("chat", /429|quota|RESOURCE_EXHAUSTED/i.test(m));
      return res.status(502).json({ ok: false, error: "ai" });
    }
  });
}

// One Thing: suggest 3-5 tiny steps for a task (AI). Nothing is stored.
export function cleanSteps(t: string): string[] {
  return String(t || "").split("\n").map((l) => l.replace(/^\s*(\d+[.)]|[-*•])\s*/, "").replace(/\*\*/g, "").trim()).filter((l) => l.length > 1).slice(0, 5).map((l) => l.slice(0, 80));
}

// One Thing sync: the browser encrypts its data with a key derived from the sync code; we store only ciphertext under a hash of the code.
const SYNC_MAX = 400000, SYNC_DAYS = 120;
const syncDir = () => path.join(process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(process.cwd(), "data"), "ot-sync");
const idOk = (v: unknown) => typeof v === "string" && /^[a-f0-9]{64}$/.test(v);

export function registerOneThing(app: Express) {
  for (const r of ["/api/steps", "/api/sync/push", "/api/sync/pull", "/api/feedback"]) app.options(r, (req, res) => { cors(req, res); res.sendStatus(204); });
  const gate = (req: Request, res: Response, key: string, n: number) => {
    cors(req, res);
    const o = String(req.headers.origin || "");
    if (o && !ORIGINS.has(o)) { res.status(403).json({ ok: false }); return false; }
    if (!checkRateLimit(`${key}_${req.ip || "local"}`, n, 10 * 60 * 1000).allowed) { res.status(429).json({ ok: false, error: "rate" }); return false; }
    return true;
  };
  app.post("/api/steps", async (req, res) => {
    if (!gate(req, res, "steps", 20)) return;
    const title = String(req.body?.title || "").replace(/\s+/g, " ").trim().slice(0, 120);
    if (title.length < 2) return res.status(422).json({ ok: false, error: "bad_input" });
    if (!chatGeminiKey()) return res.status(503).json({ ok: false, error: "unavailable" });
    const d = new Date().toISOString().slice(0, 10);
    if (capDay !== d) { capDay = d; capCount = 0; }
    if (capCount >= DAILY_CAP) return res.status(503).json({ ok: false, error: "cap" });
    capCount++;
    const lang = req.body?.lang === "pl" ? "Polish" : "English";
    try {
      const ai = new GoogleGenAI({ apiKey: chatGeminiKey(), httpOptions: { headers: { "User-Agent": "aistudio-build" }, ...(process.env.GEMINI_BASE_URL ? { baseUrl: process.env.GEMINI_BASE_URL } : {}) } } as any);
      const r: any = await Promise.race([
        ai.models.generateContent({
          model: process.env.GEMINI_CHAT_MODEL || "gemini-3.5-flash-lite",
          contents: [{ role: "user", parts: [{ text: `Task: "${title}"\nSplit this task into 3 to 5 tiny, concrete, physical first steps for someone with ADHD. The first step must take under 2 minutes. Write in ${lang}. One step per line, each under 60 characters, no numbering, no extra text. Practical everyday steps only; no medical, legal or financial advice. If the task is unsafe or not a task, return nothing.` }] }],
          config: { maxOutputTokens: 300, temperature: 0.3 },
        } as any),
        new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), 20000)),
      ]);
      noteAi("chat", false);
      return res.json({ ok: true, steps: cleanSteps(r?.text || "") });
    } catch (e: any) {
      const m = String(e?.message || e).slice(0, 160); console.error("[steps]", m); noteAi("chat", /429|quota|RESOURCE_EXHAUSTED/i.test(m));
      return res.status(502).json({ ok: false, error: "ai" });
    }
  });
  app.post("/api/sync/push", (req, res) => {
    if (!gate(req, res, "syncw", 60)) return;
    const id = req.body?.id, blob = req.body?.blob, at = Number(req.body?.at);
    if (!idOk(id) || typeof blob !== "string" || blob.length < 20 || blob.length > SYNC_MAX || !/^[A-Za-z0-9+/=.]+$/.test(blob) || !Number.isFinite(at)) return res.status(422).json({ ok: false, error: "bad_input" });
    try {
      fs.mkdirSync(syncDir(), { recursive: true });
      const f = path.join(syncDir(), id + ".json");
      fs.writeFileSync(f + ".tmp", JSON.stringify({ blob, at, saved: Date.now() }));
      fs.renameSync(f + ".tmp", f);
      if (Math.random() < 0.02) for (const n of fs.readdirSync(syncDir())) { const fp = path.join(syncDir(), n); if (Date.now() - fs.statSync(fp).mtimeMs > SYNC_DAYS * 864e5) fs.unlinkSync(fp); }
      res.json({ ok: true });
    } catch (e: any) { console.error("[sync]", String(e?.message || e).slice(0, 120)); res.status(500).json({ ok: false }); }
  });
  app.post("/api/sync/pull", (req, res) => {
    if (!gate(req, res, "syncr", 60)) return;
    const id = req.body?.id;
    if (!idOk(id)) return res.status(422).json({ ok: false, error: "bad_input" });
    const f = path.join(syncDir(), id + ".json");
    if (!fs.existsSync(f)) return res.json({ ok: true, found: false });
    try { const j = JSON.parse(fs.readFileSync(f, "utf8")); res.json({ ok: true, found: true, blob: j.blob, at: j.at }); } catch { res.status(500).json({ ok: false }); }
  });
  // One Thing feedback: kept in a small file and e-mailed to contact@ when mail is configured. No account, optional reply address.
  app.post("/api/feedback", async (req, res) => {
    if (!gate(req, res, "fb", 5)) return;
    const text = String(req.body?.text || "").replace(/\s+\n/g, "\n").trim().slice(0, 2000);
    const email = String(req.body?.email || "").trim().slice(0, 120);
    const okMail = !email || /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(email);
    if (text.length < 3 || !okMail) return res.status(422).json({ ok: false, error: "bad_input" });
    const item = { at: new Date().toISOString(), app: "one-thing", lang: req.body?.lang === "pl" ? "pl" : "en", text, email: email || undefined };
    try {
      fs.mkdirSync(path.dirname(fbFile()), { recursive: true });
      let all: any[] = []; try { all = JSON.parse(fs.readFileSync(fbFile(), "utf8")); } catch {}
      all.unshift(item); fs.writeFileSync(fbFile(), JSON.stringify(all.slice(0, 500)));
    } catch (e: any) { console.error("[feedback]", String(e?.message || e).slice(0, 120)); return res.status(500).json({ ok: false }); }
    const subject = `One Thing feedback (${item.lang})`, body = `${text}\n\nReply to: ${email || "(not given)"}\nTime: ${item.at}`;
    try { if (smtpConfigured()) await sendMail({ to: "contact@novopix.uk", subject, text: body, replyTo: email || undefined }); else if (officeConfigured()) await sendAsOffice({ to: "contact@novopix.uk", subject, text: body }); } catch {}
    res.json({ ok: true });
  });
}
export function oneThingFeedback(): any[] { try { return JSON.parse(fs.readFileSync(fbFile(), "utf8")); } catch { return []; } }
const fbFile = () => path.join(process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(process.cwd(), "data"), "ot-feedback.json");

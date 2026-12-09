import type { Express, Request, Response } from "express";
import { GoogleGenAI } from "@google/genai";
import { checkRateLimit } from "./security";
import { chatGeminiKey, noteAi } from "./inbox";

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

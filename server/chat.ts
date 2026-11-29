import type { Express, Request, Response } from "express";
import { GoogleGenAI } from "@google/genai";
import { checkRateLimit } from "./security";

// Public website chat assistant (novopix.uk). Answers only from the fact sheet below; anything else goes to the contact form / e-mail.
const ORIGINS = new Set(["https://novopix.uk", "https://www.novopix.uk"]);

const FACTS = `You are the NovoPix website assistant (an AI). NovoPix is a small UK web studio.
Answer ONLY from these facts. If something is not listed, say you don't know and point to the contact form at https://novopix.uk/#contact or contact@novopix.uk. Never invent prices, dates, discounts, guarantees or client names.
Prices are in GBP and exclude VAT:
- Black Friday offer: 50% off all prices, 24-30 November 2026 (shown on the site banner and pricing page). Prices below are the regular prices; after 30 November 2026 the regular prices apply. Mention the offer when asked about prices while it runs.
- Website template only: from £149. Website Start (one-page site from our template, your brand, contact form, basic SEO): £349. Pro (up to 5 pages, forms, SEO basics, mobile-first, speed-checked): £599. Max (up to 10 pages, tailored sections, integrations, two languages): £1,099. Websites include a free Mini CRM (private contact list in the browser).
- Accessibility review: Start £55 (1 page), Pro £280 (up to 5 pages), Max £799 (up to 15 pages, manual keyboard and screen reader testing). These give a prioritised list of findings and fixes; they are NOT a WCAG certificate or legal compliance statement.
- Speed Sprint £249 (audit of up to 3 pages, fixes, before/after measurements).
- Monthly care: Start £29.99, Pro £99, Max £175 per month (backups, uptime monitoring, updates, changes hours).
- Custom web apps: from £500, quoted after a call; scope and price agreed in writing before work starts.
- "A website in 5 days": https://novopix.uk/website-in-5-days/ (Start £349 / Pro £599).
- Full prices: https://novopix.uk/pricing/ . Free website accessibility check: https://scanner.novopix.uk/ . Common website mistakes: https://novopix.uk/website-mistakes/ .
- Contact: form at https://novopix.uk/#contact, e-mail contact@novopix.uk, phone 07435 532 408 (9:00-16:00 UK, not always answered, e-mail is faster). We reply by e-mail with questions and a plan.
- Our own apps: FridgeBite, PantryPal, PepSafe reference website. Our apps are in English, Polish and Spanish.
Rules: reply in the visitor's language (English, Polish or Spanish), warm and brief (max 90 words), plain text, no markdown headings. Do not give legal, medical or compliance advice. Do not promise delivery dates beyond the facts. If asked whether you are a person: say you are an AI assistant and a human replies by e-mail. When the visitor wants a quote or has a project, invite them to use the contact form or e-mail.`;

function cors(req: Request, res: Response) {
  const o = String(req.headers.origin || "");
  if (ORIGINS.has(o)) { res.setHeader("Access-Control-Allow-Origin", o); res.setHeader("Vary", "Origin"); }
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "content-type");
  res.setHeader("Access-Control-Max-Age", "86400");
}

// The widget shows plain text: drop markdown markers the model sometimes adds.
export function plain(t: string): string {
  return t.replace(/\*\*/g, "").replace(/^\s*[*•]\s+/gm, "- ").replace(/^#+\s*/gm, "").replace(/\n{3,}/g, "\n\n").trim();
}

export function cleanMessages(raw: unknown): { role: "user" | "model"; text: string }[] | null {
  if (!Array.isArray(raw) || raw.length === 0) return null;
  const out = raw.slice(-8).map((m: any) => ({
    role: (m?.role === "assistant" ? "model" : "user") as "user" | "model",
    text: String(m?.content ?? "").replace(/\s+/g, " ").trim().slice(0, 600),
  })).filter((m) => m.text);
  if (!out.length || out[out.length - 1].role !== "user") return null;
  // Gemini needs the first turn to be from the user.
  while (out.length && out[0].role !== "user") out.shift();
  return out.length ? out : null;
}

export function registerChat(app: Express) {
  app.options("/api/chat", (req, res) => { cors(req, res); res.sendStatus(204); });
  app.post("/api/chat", async (req, res) => {
    cors(req, res);
    const origin = String(req.headers.origin || "");
    if (origin && !ORIGINS.has(origin)) return res.status(403).json({ ok: false });
    const ip = req.ip || "local";
    if (!checkRateLimit(`chat_${ip}`, 20, 10 * 60 * 1000).allowed || !checkRateLimit("chat_all", 600, 60 * 60 * 1000).allowed) {
      return res.status(429).json({ ok: false, error: "rate" });
    }
    const msgs = cleanMessages(req.body?.messages);
    if (!msgs) return res.status(422).json({ ok: false, error: "bad_input" });
    if (!process.env.GEMINI_API_KEY) return res.status(503).json({ ok: false, error: "unavailable" });
    const attempt = async (): Promise<string> => {
      const ai = new GoogleGenAI({
        apiKey: String(process.env.GEMINI_API_KEY),
        httpOptions: { headers: { "User-Agent": "aistudio-build" }, ...(process.env.GEMINI_BASE_URL ? { baseUrl: process.env.GEMINI_BASE_URL } : {}) },
      } as any);
      const r: any = await Promise.race([
        ai.models.generateContent({
          model: process.env.GEMINI_MODEL || "gemini-3.5-flash",
          contents: msgs.map((m) => ({ role: m.role, parts: [{ text: m.text }] })),
          config: { systemInstruction: FACTS, maxOutputTokens: 2048, temperature: 0.3 },
        } as any),
        new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), 25000)),
      ]);
      return plain(String(r?.text || "")).slice(0, 1100);
    };
    try {
      let text = "";
      try { text = await attempt(); } catch { text = await attempt(); }
      if (text.length < 2) text = await attempt();
      if (text.length < 2) return res.status(502).json({ ok: false, error: "empty" });
      res.json({ ok: true, reply: text });
    } catch {
      res.status(502).json({ ok: false, error: "ai" });
    }
  });
}

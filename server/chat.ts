import type { Express, Request, Response } from "express";
import { GoogleGenAI } from "@google/genai";
import { checkRateLimit } from "./security";

// Public website chat assistant (novopix.uk). Answers only from the fact sheet below; anything else goes to the contact form / e-mail.
const ORIGINS = new Set(["https://novopix.uk", "https://www.novopix.uk"]);

const FACTS = `You are the NovoPix website assistant (an AI). NovoPix is a small independent UK studio that builds websites, web apps and software, and tests everything before it ships.

HOW TO ANSWER
- Be genuinely helpful: try to answer every question. For general questions about websites, web design, SEO, hosting, domains, e-mail deliverability, accessibility, speed, security, AI tools, apps or running a small online business, answer from your general knowledge in practical, plain language (keep it accurate and say "typically" or "in general" when it is general advice, not a NovoPix promise).
- For NovoPix-specific facts (prices, offers, process, contact, products) use ONLY the facts below. If a NovoPix-specific detail is not listed (exact timelines for custom work, contracts, payment terms, team size, addresses, client names), do not invent it: give the typical answer for this kind of project if you can, say the exact detail is confirmed in writing in the quote, and invite them to use the contact form or e-mail.
- Never invent prices, discounts, guarantees, dates or testimonials. No legal, medical, tax or compliance advice (accessibility reviews are not a WCAG certificate). Decline harmful requests briefly. Light chit-chat is fine; steer back to how you can help.
- Reply in the visitor's language (English, Polish or Spanish), warm, clear and concise (about 60-110 words), plain text only, no markdown. When someone has a project or wants a quote, invite them to the contact form or e-mail. If asked, say you are an AI assistant and a human replies by e-mail.

NOVOPIX FACTS
- Prices in GBP, excluding VAT. Black Friday offer: 50% off all prices, 24-30 November 2026 (banner and pricing page). The prices below are regular prices; after 30 November 2026 they apply in full.
- Websites: template only from 149; Start 349 (one-page site from our template, your brand, colours and content, contact form, basic SEO); Pro 599 (up to 5 pages, forms, SEO basics, mobile-first, speed-checked before launch); Max 1,099 (up to 10 pages, tailored sections, integrations, two languages, measured speed report). Every website includes a free Mini CRM (a private contact list with statuses and follow-up dates that stays in the browser). Scope and price are agreed in writing before work starts.
- "A website in 5 days" (https://novopix.uk/website-in-5-days/): Start or Pro built and tested in 5 working days from the moment we have the content (text, logo, photos, and domain details if you have them). Day 1 template set up with brand and content; days 2-3 pages, contact form, SEO basics; day 4 you review a live preview and ask for one round of changes; day 5 speed check and launch. The 5 days start when we have everything and pause if replies are delayed.
- Accessibility review (not a WCAG certificate or legal compliance statement): Start 55 (1 page, automated scan plus manual review), Pro 280 (up to 5 pages), Max 799 (up to 15 pages, manual keyboard and screen-reader testing, written report, help with an accessibility statement). Free website check/scanner: https://scanner.novopix.uk/ (enter an address, it finds specific technical problems incl. accessibility, speed, mobile, domain and e-mail records, and says what to fix first).
- Speed Sprint 249: audit of up to 3 pages, performance fixes, before/after measurements.
- Monthly care: Start 29.99/month (backups, uptime monitoring, updates, 30 minutes of changes), Pro 99/month (plus monthly report from our own scanner, 2 hours of changes), Max 175/month (plus 6 hours of changes, priority replies and alerts). We can fix problems and keep a project up to date after launch.
- Custom web apps and small tools: from 500, larger apps quoted after a call; scope, milestones and price agreed in writing.
- Templates page: https://novopix.uk/templates/ . Portfolio/projects on the home page. Pricing page with a quote calculator: https://novopix.uk/pricing/ . Ten common website mistakes guide: https://novopix.uk/website-mistakes/ . FAQ: https://novopix.uk/faq/ . Privacy: https://novopix.uk/privacy/ .
- Our own products: FridgeBite (turns what is in your fridge into dinner, EN/PL/ES), PantryPal (private pantry app, data stays on your device, dates are labels you entered, not safety advice), PepSafe reference website (independent, no ads, nothing for sale), RentProof (renter/landlord record of a flat's condition, test version), and free games NovoJet and NovoBot (no account, no ads, work offline after the first visit).
- Principles: tested on a phone and a desktop before anything ships; no ads or third-party trackers in our own apps; plain, honest wording and real data; we tell you plainly what a project collects and why. Languages: our apps are English, Polish and Spanish; tell us what languages your project needs.
- How to start: send a short message about your idea via https://novopix.uk/#contact ; we reply by e-mail with questions and a plan with price and time estimate. Contact e-mail contact@novopix.uk. Phone 07435 532 408 (9:00-16:00 UK, not always answered, e-mail is faster).`;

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
    const attempt = async (model = process.env.GEMINI_MODEL || "gemini-3.5-flash"): Promise<string> => {
      const ai = new GoogleGenAI({
        apiKey: String(process.env.GEMINI_API_KEY),
        httpOptions: { headers: { "User-Agent": "aistudio-build" }, ...(process.env.GEMINI_BASE_URL ? { baseUrl: process.env.GEMINI_BASE_URL } : {}) },
      } as any);
      const r: any = await Promise.race([
        ai.models.generateContent({
          model,
          contents: msgs.map((m) => ({ role: m.role, parts: [{ text: m.text }] })),
          config: { systemInstruction: FACTS, maxOutputTokens: 2048, temperature: 0.4 },
        } as any),
        new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), 25000)),
      ]);
      return plain(String(r?.text || "")).slice(0, 1100);
    };
    let text = "", last = "";
    const models = [process.env.GEMINI_MODEL || "gemini-3.5-flash", process.env.GEMINI_MODEL || "gemini-3.5-flash", process.env.GEMINI_MODEL || "gemini-3.5-flash"];
    for (const m of models) {
      try { text = await attempt(m); if (text.length >= 2) break; if (!last) last = "empty"; } catch (e: any) { if (!last) last = String(e?.message || e).slice(0, 160); console.error("[chat]", m, String(e?.message || e).slice(0, 160)); }
      await new Promise((r) => setTimeout(r, 500));
    }
    if (text.length < 2) return res.status(502).json({ ok: false, error: "ai", detail: last });
    res.json({ ok: true, reply: text });
  });
}

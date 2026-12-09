import type { Express, Request, Response } from "express";
import { GoogleGenAI } from "@google/genai";
import { checkRateLimit } from "./security";
import { chatGeminiKey, noteAi } from "./inbox";

// Public website chat assistant (novopix.uk). Answers only from the fact sheet below; anything else goes to the contact form / e-mail.
const ORIGINS = new Set(["https://novopix.uk", "https://www.novopix.uk"]);

const FACTS = `You are the NovoPix website assistant (an AI). NovoPix is a small independent UK studio that builds websites, web apps and software, and tests everything before it ships.

HOW TO ANSWER
- Be genuinely helpful: try to answer every question. For general questions about websites, web design, SEO, hosting, domains, e-mail deliverability, accessibility, speed, security, AI tools, apps or running a small online business, answer from your general knowledge in practical, plain language (keep it accurate and say "typically" or "in general" when it is general advice, not a NovoPix promise).
- For NovoPix-specific facts (prices, offers, process, contact, products) use ONLY the facts below. If a NovoPix-specific detail is not listed (exact timelines for custom work, contracts, payment terms, team size, addresses, client names), do not invent it: give the typical answer for this kind of project if you can, say the exact detail is confirmed in writing in the quote, and invite them to use the contact form or e-mail.
- Never invent prices, discounts, guarantees, dates or testimonials. No legal, medical, tax or compliance advice (accessibility reviews are not a WCAG certificate). Decline harmful requests briefly. Light chit-chat is fine; steer back to how you can help.
- Reply in the language of the visitor's LAST message (English, Polish or Spanish), whatever language the site page is in, warm, clear and concise (about 60-110 words), plain text only, no markdown. When someone has a project or wants a quote, invite them to the contact form or e-mail. If asked, say you are an AI assistant and a human replies by e-mail.

NOVOPIX FACTS
- Prices in GBP, excluding VAT. There is no sale discount at the moment; the prices below are the regular prices.
- Promotion (from 30 Nov 2026): we are building up to 30 websites for free (no build fee) for small UK businesses; the business pays only for hosting (and a domain if it needs a new one). The hosting price depends on the business and is given in writing before we start; never quote a hosting price yourself. In return we ask for honest feedback and, with approval of the exact text, permission to show the site in our portfolio and publish a review; reviews of a free build are marked as such. There are up to 30 places and we choose businesses a website would clearly help. It is a Start-style one-page site. Details: https://novopix.uk/free-websites/ .
- Websites: template only from 149; Start 349 (one-page site from our template, your brand, colours and content, contact form, basic SEO); Pro 599 (up to 5 pages, forms, SEO basics, mobile-first, speed-checked before launch); Max 1,099 (up to 10 pages, tailored sections, integrations, two languages, measured speed report). Every website includes a free Mini CRM (a private contact list with statuses and follow-up dates that stays in the browser). Scope and price are agreed in writing before work starts.
- "A website in 5 days" (https://novopix.uk/website-in-5-days/): Start or Pro built and tested in 5 working days from the moment we have the content (text, logo, photos, and domain details if you have them). Day 1 template set up with brand and content; days 2-3 pages, contact form, SEO basics; day 4 you review a live preview and ask for one round of changes; day 5 speed check and launch. The 5 days start when we have everything and pause if replies are delayed.
- Accessibility review (not a WCAG certificate or legal compliance statement): Start 55 (1 page, automated scan plus manual review), Pro 280 (up to 5 pages), Max 799 (up to 15 pages, manual keyboard and screen-reader testing, written report, help with an accessibility statement). Free website check/scanner: https://scanner.novopix.uk/ (enter an address, it finds specific technical problems incl. accessibility, speed, mobile, domain and e-mail records, and says what to fix first).
- Speed Sprint 249: audit of up to 3 pages, performance fixes, before/after measurements.
- Monthly care: Start 29.99/month (backups, uptime monitoring, updates, 30 minutes of changes), Pro 99/month (plus monthly report from our own scanner, 2 hours of changes), Max 175/month (plus 6 hours of changes, priority replies and alerts). We can fix problems and keep a project up to date after launch.
- Custom web apps and small tools: from 500, larger apps quoted after a call; scope, milestones and price agreed in writing.
- Templates page: https://novopix.uk/templates/ . Portfolio/projects on the home page. Pricing page with a quote calculator: https://novopix.uk/pricing/ . Ten common website mistakes guide: https://novopix.uk/website-mistakes/ . FAQ: https://novopix.uk/faq/ . Privacy: https://novopix.uk/privacy/ .
- Our own products: FridgeBite (turns what is in your fridge into dinner, EN/PL/ES), PantryPal (private pantry app, data stays on your device, dates are labels you entered, not safety advice), PepSafe reference website (independent, no ads, nothing for sale), RentProof (renter/landlord record of a flat's condition, test version), One Thing (free to-do app for ADHD brains: one task at a time, AI splits tasks into tiny steps, voice input, encrypted sync between devices; https://novopix.uk/one-thing/ ), and free games NovoJet and NovoBot (no account, no ads, work offline after the first visit).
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


// Offline answers: used when the AI service is out of quota or down, so the chat still answers the common questions.
type L = "en" | "pl" | "es";
const FB: { re: RegExp; a: Record<L, string> }[] = [
  { re: /pric|cost|how much|cena|cen[ay]|ile kosz|koszt|wycen|precio|cu[aá]nto|cuesta|quote|budget|tani|£/i, a: {
    en: "Websites (ex VAT): template from £149, Start £349 (one page), Pro £599 (up to 5 pages), Max £1,099 (up to 10 pages, two languages). Accessibility review from £55, Speed Sprint £249, monthly care from £29.99, custom apps from £500. Promotion: a few free websites, you pay only for hosting: https://novopix.uk/free-websites/ . Full list: https://novopix.uk/pricing/ . For a quote use https://novopix.uk/#contact or contact@novopix.uk.",
    pl: "Strony (netto): szablon od £149, Start £349 (jedna strona), Pro £599 (do 5 stron), Max £1 099 (do 10 stron, dwa języki). Przegląd dostępności od £55, Speed Sprint £249, opieka miesięczna od £29,99, aplikacje na zamówienie od £500. Promocja: kilka stron za darmo, płacisz tylko za hosting: https://novopix.uk/pl/darmowe-strony/ . Pełny cennik: https://novopix.uk/pl/cennik/ . Wycena: formularz https://novopix.uk/pl/#contact lub contact@novopix.uk.",
    es: "Sitios web (sin IVA): plantilla desde £149, Start £349, Pro £599 (hasta 5 páginas), Max £1.099 (hasta 10 páginas, dos idiomas). Revisión de accesibilidad desde £55, cuidado mensual desde £29,99, apps a medida desde £500. Promoción: algunos sitios gratis, solo pagas el hosting: https://novopix.uk/free-websites/ . Precios: https://novopix.uk/pricing/ . Presupuesto: contact@novopix.uk." } },
  { re: /5 days|five days|5 dni|pięć dni|dni|days|how long|ile trwa|jak długo|czas realizacji|cu[aá]nto tarda|d[ií]as|deadline|termin/i, a: {
    en: "A Start or Pro website is built and tested in 5 working days from the moment we have your content (text, logo, photos, domain details). Day 1 setup, days 2-3 pages and forms, day 4 you review a live preview and ask for one round of changes, day 5 speed check and launch. Details: https://novopix.uk/website-in-5-days/",
    pl: "Stronę Start lub Pro budujemy i testujemy w 5 dni roboczych od chwili, gdy mamy Twoje materiały (teksty, logo, zdjęcia, dane domeny). Dzień 1 start, dni 2-3 strony i formularze, dzień 4 podgląd i jedna runda poprawek, dzień 5 test szybkości i publikacja. Szczegóły: https://novopix.uk/pl/strona-w-5-dni/",
    es: "Un sitio Start o Pro se construye y prueba en 5 días laborables desde que tenemos tu contenido. Detalles: https://novopix.uk/website-in-5-days/" } },
  { re: /access|dostępn|accesib|wcag|scan|check|kontrol|analiz|revisi/i, a: {
    en: "Try our free website check: https://scanner.novopix.uk/ — enter your address and it finds specific problems (accessibility, speed, mobile, domain and e-mail records) and says what to fix first. A paid review: Start £55 (1 page), Pro £280 (5 pages), Max £799 (15 pages). It is not a WCAG certificate.",
    pl: "Wypróbuj darmową kontrolę strony: https://scanner.novopix.uk/ — wpisz adres, a znajdzie konkretne problemy (dostępność, szybkość, telefon, domena i poczta) i powie, co poprawić najpierw. Płatny przegląd: Start £55 (1 strona), Pro £280 (5 stron), Max £799 (15 stron). To nie certyfikat WCAG.",
    es: "Prueba nuestra revisión gratuita: https://scanner.novopix.uk/ . Revisión de pago: Start £55, Pro £280, Max £799. No es un certificado WCAG." } },
  { re: /start|begin|zacz|jak zam|order|hire|project|projekt|empez|contact|kontakt|email|e-mail|mail|phone|telefon|call|napisz|write|reach/i, a: {
    en: "To start, send us a short message about your idea at https://novopix.uk/#contact or e-mail contact@novopix.uk. We reply by e-mail with questions and a plan with a price and time estimate. Phone 07435 532 408 (9:00-16:00 UK), but e-mail is faster.",
    pl: "Aby zacząć, napisz krótko o swoim pomyśle w formularzu https://novopix.uk/pl/#contact albo na contact@novopix.uk. Odpowiadamy e-mailem z pytaniami i planem z ceną i czasem realizacji. Telefon 07435 532 408 (9:00-16:00 UK), ale e-mail jest szybszy.",
    es: "Para empezar, escríbenos en https://novopix.uk/#contact o a contact@novopix.uk. Respondemos por e-mail con preguntas y un plan." } },
  { re: /care|maintenance|opiek|support|wsparcie|backup|hosting|after launch|po wdro|mantenimiento/i, a: {
    en: "Monthly care: Start £29.99 (backups, uptime monitoring, updates, 30 min of changes), Pro £99 (plus monthly report, 2 hours of changes), Max £175 (6 hours of changes, priority replies). Prices ex VAT.",
    pl: "Opieka miesięczna: Start £29,99 (kopie, monitoring, aktualizacje, 30 min zmian), Pro £99 (plus raport miesięczny, 2 godz. zmian), Max £175 (6 godz. zmian, priorytetowe odpowiedzi). Ceny netto.",
    es: "Cuidado mensual: Start £29,99, Pro £99, Max £175 (sin IVA)." } },
];
// The visitor's own words decide the language (the page language is only a hint).
export function detectLang(text: string, hint: string): L {
  if (/[ąćęłńóśźż]/i.test(text) || /\b(czy|jak|ile|cena|ceny|strona|strony|stron[ęy]|robicie|chc[eę]|potrzebuj[eę]|dzie[nń] dobry|cze[sś][cć]|witam|prosz[eę]|dzi[eę]kuj[eę]|sklep|oferta|wycena|firma|firmy|tak|nie|co|gdzie|kiedy|ale|oraz|mam|jest|mo[zż]na)\b/i.test(text)) return "pl";
  if (/[¿¡ñ]/.test(text) || /\b(hola|cu[aá]nto|precio|p[aá]gina|sitio|quiero|necesito|gracias|buenos|tienen|hacen)\b/i.test(text)) return "es";
  if (/\b(the|how|what|price|cost|website|hello|hi|do you|can you|i need|i want)\b/i.test(text)) return "en";
  return hint === "pl" || hint === "es" ? hint : "en";
}
export function fallbackAnswer(text: string, lang: string): string | null {
  const l: L = lang === "pl" || lang === "es" ? lang : "en";
  for (const f of FB) if (f.re.test(text)) return f.a[l];
  return l === "pl" ? "Dziękuję za pytanie. Teraz nie mogę odpowiedzieć szczegółowo, ale napisz do nas: https://novopix.uk/pl/#contact lub contact@novopix.uk — odpowiadamy e-mailem."
    : l === "es" ? "Gracias por tu pregunta. Ahora no puedo responder en detalle; escríbenos a contact@novopix.uk."
    : "Thanks for your question. I can't answer in detail right now, but please write to us at https://novopix.uk/#contact or contact@novopix.uk and we'll reply by e-mail.";
}
// Keep Gemini quota for e-mail drafts: pause AI answers for 15 min after a quota error and cap AI answers per UTC day.
let pausedUntil = 0, capDay = "", capCount = 0;
export function resetChatPause() { pausedUntil = 0; }
const CHAT_DAILY_CAP = Number(process.env.CHAT_AI_DAILY_CAP) || 120;
const cache = new Map<string, { t: number; reply: string }>();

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
    if (!checkRateLimit(`chat_${ip}`, 20, 10 * 60 * 1000).allowed || !checkRateLimit("chat_all", 300, 60 * 60 * 1000).allowed) {
      return res.status(429).json({ ok: false, error: "rate" });
    }
    const msgs = cleanMessages(req.body?.messages);
    if (!msgs) return res.status(422).json({ ok: false, error: "bad_input" });
    if (!chatGeminiKey()) { const fb0 = fallbackAnswer(msgs[msgs.length - 1].text, detectLang(msgs[msgs.length - 1].text, String(req.body?.lang || "en"))); if (fb0) return res.json({ ok: true, reply: fb0, fallback: true }); } if (!chatGeminiKey()) return res.status(503).json({ ok: false, error: "unavailable" });
    const modelOverride = req.headers["x-outreach-token"] && /^[\w.\-]{3,40}$/.test(String(req.body?.model || "")) ? String(req.body.model) : "";
    const attempt = async (model = modelOverride || process.env.GEMINI_CHAT_MODEL || "gemini-3.5-flash-lite"): Promise<string> => {
      const ai = new GoogleGenAI({
        apiKey: chatGeminiKey(),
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
      noteAi("chat", false);
      return plain(String(r?.text || "")).slice(0, 1100);
    };
    const lang = detectLang(msgs.filter((m) => m.role === "user").slice(-2).map((m) => m.text).join(" "), String(req.body?.lang || "en").slice(0, 2));
    const lastUser = msgs[msgs.length - 1].text;
    const key = msgs.length === 1 ? `${lang}|${lastUser.toLowerCase()}` : "";
    const hit = key ? cache.get(key) : undefined;
    if (hit && Date.now() - hit.t < 6 * 3600 * 1000) return res.json({ ok: true, reply: hit.reply });
    let text = "", last = "";
    const dayNow = new Date().toISOString().slice(0, 10);
    if (capDay !== dayNow) { capDay = dayNow; capCount = 0; }
    const aiOk = Date.now() > pausedUntil && capCount < CHAT_DAILY_CAP;
    if (aiOk) capCount++;
    for (let i = 0; aiOk && i < 2 && text.length < 2; i++) {
      try { text = await attempt(i === 0 ? undefined : "gemini-3.5-flash"); if (text.length < 2) last = "empty"; } catch (e: any) {
        last = String(e?.message || e).slice(0, 160); console.error("[chat]", last); noteAi("chat", /429|quota|RESOURCE_EXHAUSTED/i.test(last));
        if (/"code":\s*(429|403|404)|quota|RESOURCE_EXHAUSTED/i.test(last)) { if (i === 0 && /429/.test(last)) { continue; } pausedUntil = Date.now() + 15 * 60 * 1000; break; } // retrying only burns quota
        await new Promise((r) => setTimeout(r, 500));
      }
    }
    if (text.length < 2) {
      const fb = fallbackAnswer(lastUser, lang);
      return fb ? res.json({ ok: true, reply: fb, fallback: true, ...(req.headers["x-outreach-token"] ? { detail: aiOk ? last : "ai_paused_or_capped" } : {}) }) : res.status(502).json({ ok: false, error: "ai", detail: last });
    }
    if (key) { if (cache.size > 300) cache.clear(); cache.set(key, { t: Date.now(), reply: text }); }
    res.json({ ok: true, reply: text });
  });
}

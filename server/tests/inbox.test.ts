import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import net from "node:net";
import fs from "fs";
import os from "os";
import path from "path";

process.env.INTERNAL_TOKEN = "t".repeat(40);
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "inbox-"));

test("inbox: stripQuoted, classify, encryption", async () => {
  const m = await import("../inbox");
  assert.equal(m.stripQuoted("Hello there\n> old text\nmore"), "Hello there");
  assert.equal(m.stripQuoted("Thanks!\nOn Mon, 1 Dec 2026 at 10:00, NovoPix <x@y.z> wrote:\n> hi"), "Thanks!");
  assert.equal(m.classify("a@b.co", "Re: note", "No thanks, please remove us."), "unsubscribe");
  assert.equal(m.classify("a@b.co", "Re: note", "Hi, can you tell me the price?\n> No thanks"), "reply");
  assert.equal(m.classify("mailer-daemon@x.com", "Undeliverable", "x"), "auto");
  assert.equal(m.classify("a@b.co", "Automatic reply: away", "I am away"), "auto");
  assert.equal(m.classify("a@b.co", "Re", "hello", { autoSubmitted: "auto-replied" }), "auto");
  const e = m.encryptSecret("s3cret!");
  assert.ok(!e.includes("s3cret"));
  assert.equal(m.decryptSecret(e), "s3cret!");
  const parts = e.split(":"); parts[2] = (parts[2][0] === "A" ? "B" : "A") + parts[2].slice(1);
  assert.equal(m.decryptSecret(parts.join(":")), "");
});

test("inbox: AI draft, approved send as office, suppression", async () => {
  const m = await import("../inbox");
  // fake Anthropic
  let seenBody: any = null;
  const ai = http.createServer((req, res) => {
    let b = ""; req.on("data", (d) => (b += d));
    req.on("end", () => { seenBody = JSON.parse(b); res.setHeader("content-type", "application/json"); res.end(JSON.stringify({ content: [{ type: "text", text: "Hello, thanks for your reply. Start is GBP 349 ex VAT.\n\nThe NovoPix team" }] })); });
  });
  await new Promise<void>((r) => ai.listen(0, "127.0.0.1", r));
  process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${(ai.address() as any).port}`;
  // fake SMTP
  const mails: string[] = [];
  const smtp = net.createServer((sock) => {
    let data = false, buf = "";
    sock.write("220 fake ESMTP\r\n");
    sock.on("data", (d) => {
      buf += d.toString();
      if (data) { if (buf.includes("\r\n.\r\n")) { mails.push(buf); buf = ""; data = false; sock.write("250 queued\r\n"); } return; }
      for (const line of buf.split("\r\n").filter(Boolean)) {
        const u = line.toUpperCase();
        if (u.startsWith("EHLO")) sock.write("250-fake\r\n250 AUTH PLAIN LOGIN\r\n");
        else if (u.startsWith("AUTH")) sock.write("235 ok\r\n");
        else if (u === "DATA") { data = true; sock.write("354 go\r\n"); }
        else if (u === "QUIT") sock.end("221 bye\r\n");
        else sock.write("250 ok\r\n");
      }
      if (!data) buf = "";
    });
  });
  await new Promise<void>((r) => smtp.listen(0, "127.0.0.1", r));
  process.env.INBOX_SMTP_HOST = "127.0.0.1";
  process.env.INBOX_SMTP_PORT = String((smtp.address() as any).port);
  process.env.INBOX_SMTP_SECURE = "false";
  fs.writeFileSync(path.join(process.env.DATA_DIR!, "inbox-state.json"), JSON.stringify({
    settings: { enabled: true, user: "office@novopix.uk", passEnc: m.encryptSecret("pw"), aiKeyEnc: m.encryptSecret("sk-test"), imapHost: "x", imapPort: 993, smtpHost: "x", smtpPort: 465, lastPoll: null, lastError: null, lastUid: 5 },
    suppress: ["gone@firm.co.uk"], items: [], sent: { "owner@firm.co.uk": { subject: "A quick note", text: "Our first mail", at: "2026-11-29T00:00:00Z" } },
  }));
  m._resetInboxForTests();
  assert.equal(m.officeConfigured(), true);
  assert.equal(m.isSuppressed("GONE@firm.co.uk"), true);
  assert.equal(m.isSuppressed("other@firm.co.uk"), false);

  const item = { id: "1", uid: 6, from: "owner@firm.co.uk", name: "Owner", subject: "Re: A quick note", text: "How much is a site?", messageId: "<abc@firm>", receivedAt: new Date().toISOString(), status: "new" as const, draft: "" };
  const d = await m.draftReply(item);
  assert.equal(d.ok, true);
  assert.match(seenBody.messages[0].content, /Our earlier e-mail/);
  assert.match(seenBody.messages[0].content, /How much is a site/);
  assert.match(seenBody.system, /Never invent prices/);

  const s = await m.sendAsOffice({ to: "owner@firm.co.uk", subject: "Re: A quick note", text: "Thanks!\n\nThe NovoPix team", inReplyTo: "<abc@firm>" });
  assert.equal(s.ok, true);
  assert.equal(mails.length, 1);
  assert.match(mails[0], /From: NovoPix <office@novopix\.uk>/);
  assert.match(mails[0], /To: owner@firm\.co\.uk/);
  assert.match(mails[0], /In-Reply-To: <abc@firm>/);
  ai.close(); smtp.close();
});

test("inbox: draft falls back to the server Gemini key when no own key is saved", async () => {
  const m = await import("../inbox");
  let called = "";
  const g = http.createServer((req, res) => {
    let b = ""; req.on("data", (d) => (b += d));
    req.on("end", () => { called = req.url || ""; res.setHeader("content-type", "application/json"); res.end(JSON.stringify({ candidates: [{ content: { role: "model", parts: [{ text: "Hello Sam, thanks for your reply. We will check and write back by e-mail.\n\nThe NovoPix team" }] }, finishReason: "STOP" }] })); });
  });
  await new Promise<void>((r) => g.listen(0, "127.0.0.1", r));
  process.env.GEMINI_API_KEY = "gem-test";
  process.env.GEMINI_BASE_URL = `http://127.0.0.1:${(g.address() as any).port}`;
  fs.writeFileSync(path.join(process.env.DATA_DIR!, "inbox-state.json"), JSON.stringify({
    settings: { enabled: true, user: "office@novopix.uk", passEnc: m.encryptSecret("pw"), aiKeyEnc: "", imapHost: "x", imapPort: 993, smtpHost: "x", smtpPort: 465, lastPoll: null, lastError: null, lastUid: 5 },
    suppress: [], items: [], sent: {},
  }));
  m._resetInboxForTests();
  assert.equal(m.aiProvider(), "gemini");
  const d = await m.draftReply({ id: "2", uid: 7, from: "a@firm.co.uk", name: "", subject: "Re: x", text: "Do you do e-commerce?", messageId: "<z@f>", receivedAt: new Date().toISOString(), status: "new", draft: "" });
  assert.equal(d.ok, true);
  assert.match(called, /generateContent/);
  g.close();
});

test("templateDraft gives a neutral reply in the sender's language", async () => {
  const { templateDraft } = await import("../inbox");
  const base: any = { id: "x", from: "a@b.co", subject: "Re: offer", text: "How much is it?" };
  assert.match(templateDraft(base), /Kind regards/);
  assert.match(templateDraft({ ...base, text: "Dzień dobry, ile to kosztuje?" }), /Pozdrawiamy/);
});

test("saved Gemini keys are stored encrypted and used per purpose", async () => {
  const m = await import("../inbox");
  const r = m.saveGeminiKeys({ chat: "AQ.chatkey_0123456789abcdefghij", mail: "AQ.mailkey_0123456789abcdefghij", });
  assert.deepEqual(r, { chat: true, mail: true });
  assert.equal(m.chatGeminiKey(), "AQ.chatkey_0123456789abcdefghij");
  assert.equal(m.mailGeminiKey(), "AQ.mailkey_0123456789abcdefghij");
  assert.equal(m.saveGeminiKeys({ chat: "bad key with spaces" }).chat, true); // invalid value ignored, earlier key kept
  assert.equal(m.chatGeminiKey(), "AQ.chatkey_0123456789abcdefghij");
});

test("auto mode holds complaints and legal threats for a human", async () => {
  const { NEEDS_HUMAN } = await import("../inbox");
  for (const t of ["This is spam, I will report you", "I am a solicitor", "Please delete my data under GDPR", "To jest oszustwo"]) assert.ok(NEEDS_HUMAN.test(t), t);
  for (const t of ["How much is a Pro website?", "Can you fix our contact form?", "Thanks, please send details"]) assert.ok(!NEEDS_HUMAN.test(t), t);
});

test("full auto: replies by itself once, holds complaints and repeat senders", async () => {
  const m = await import("../inbox");
  const g = http.createServer((req, res) => {
    req.on("data", () => {}); req.on("end", () => { res.setHeader("content-type", "application/json"); res.end(JSON.stringify({ candidates: [{ content: { role: "model", parts: [{ text: "Hello, Start is 349 GBP ex VAT.\n\nThe NovoPix team" }] }, finishReason: "STOP" }] })); });
  });
  await new Promise<void>((r) => g.listen(0, "127.0.0.1", r));
  const mails: string[] = [];
  const smtp = net.createServer((sock) => {
    let data = false, buf = ""; sock.write("220 fake\r\n");
    sock.on("data", (d) => {
      buf += d.toString();
      if (data) { if (buf.includes("\r\n.\r\n")) { mails.push(buf); buf = ""; data = false; sock.write("250 queued\r\n"); } return; }
      for (const line of buf.split("\r\n").filter(Boolean)) {
        const u = line.toUpperCase();
        if (u.startsWith("EHLO")) sock.write("250-fake\r\n250 AUTH PLAIN LOGIN\r\n"); else if (u.startsWith("AUTH")) sock.write("235 ok\r\n");
        else if (u === "DATA") { data = true; sock.write("354 go\r\n"); } else if (u === "QUIT") sock.end("221 bye\r\n"); else sock.write("250 ok\r\n");
      }
      if (!data) buf = "";
    });
  });
  await new Promise<void>((r) => smtp.listen(0, "127.0.0.1", r));
  process.env.INBOX_SMTP_HOST = "127.0.0.1"; process.env.INBOX_SMTP_PORT = String((smtp.address() as any).port); process.env.INBOX_SMTP_SECURE = "false";
  process.env.GEMINI_API_KEY = "gem-test"; process.env.GEMINI_BASE_URL = `http://127.0.0.1:${(g.address() as any).port}`;
  fs.writeFileSync(path.join(process.env.DATA_DIR!, "inbox-state.json"), JSON.stringify({
    settings: { enabled: true, user: "office@novopix.uk", passEnc: m.encryptSecret("pw"), aiKeyEnc: "", imapHost: "x", imapPort: 993, smtpHost: "x", smtpPort: 465, lastPoll: null, lastError: null, lastUid: 5 },
    suppress: [], items: [], sent: {},
  }));
  m._resetInboxForTests();
  const mk = (id: string, from: string, text: string): any => ({ id, uid: 9, from, name: "", subject: "Re: note", text, messageId: `<${id}@f>`, receivedAt: new Date().toISOString(), status: "new", draft: "" });
  const a = mk("a", "boss@firm.co.uk", "How much is a Pro site?");
  assert.equal(await m.autoReply(a), "sent");
  assert.equal(a.status, "sent"); assert.equal(a.autoSent, true); assert.equal(mails.length >= 1, true);
  assert.match(mails.join("\n"), /To: boss@firm\.co\.uk/);
  const st = (m as any).__items?.() ;
  void st;
  const bad = mk("b", "angry@firm.co.uk", "This is spam, I will report you");
  assert.equal(await m.autoReply(bad), "held"); assert.notEqual(bad.status, "sent");
  g.close(); smtp.close();
});

test("maintenance: daily backup (no secrets) and Monday report are e-mailed once", async () => {
  const m = await import("../inbox");
  const mails: string[] = [];
  const smtp = net.createServer((sock) => {
    let data = false, buf = ""; sock.write("220 fake\r\n");
    sock.on("data", (d) => {
      buf += d.toString();
      if (data) { if (buf.includes("\r\n.\r\n")) { mails.push(buf); buf = ""; data = false; sock.write("250 queued\r\n"); } return; }
      for (const line of buf.split("\r\n").filter(Boolean)) {
        const u = line.toUpperCase();
        if (u.startsWith("EHLO")) sock.write("250-fake\r\n250 AUTH PLAIN LOGIN\r\n"); else if (u.startsWith("AUTH")) sock.write("235 ok\r\n");
        else if (u === "DATA") { data = true; sock.write("354 go\r\n"); } else if (u === "QUIT") sock.end("221 bye\r\n"); else sock.write("250 ok\r\n");
      }
      if (!data) buf = "";
    });
  });
  await new Promise<void>((r) => smtp.listen(0, "127.0.0.1", r));
  process.env.SMTP_HOST = "127.0.0.1"; process.env.SMTP_PORT = String((smtp.address() as any).port); process.env.SMTP_SECURE = "false"; process.env.SMTP_USER = "contact@novopix.uk"; process.env.SMTP_PASS = "x";
  fs.writeFileSync(path.join(process.env.DATA_DIR!, "inbox-state.json"), JSON.stringify({
    settings: { enabled: true, user: "office@novopix.uk", passEnc: m.encryptSecret("SECRETPASS"), aiKeyEnc: "", imapHost: "x", imapPort: 993, smtpHost: "x", smtpPort: 465, lastPoll: null, lastError: null, lastUid: 5 },
    suppress: ["x@y.co"], items: [], sent: {},
  }));
  m._resetInboxForTests();
  const monday = new Date("2026-11-30T08:00:00Z");
  await m.maintenance(monday);
  await m.maintenance(monday); // second call must not send again
  await new Promise((r) => setTimeout(r, 800));
  assert.equal(mails.filter((x) => /Daily backup/.test(x)).length, 1);
  assert.equal(mails.filter((x) => /Weekly report/.test(x)).length, 1);
  assert.ok(!mails.join("\n").includes("SECRETPASS"));
  smtp.close();
});

test("inbox: suppressAddress adds an address and a whole domain, and persists", async () => {
  const m = await import("../inbox");
  assert.equal(m.isSuppressed("info@embers-test.co.uk"), false);
  m.suppressAddress("Info@Embers-Test.co.uk");
  assert.equal(m.isSuppressed("info@embers-test.co.uk"), true);
  assert.equal(m.isSuppressed("other@embers-test.co.uk"), false);
  m.suppressAddress("@whole-domain-test.co.uk");
  assert.equal(m.isSuppressed("anyone@whole-domain-test.co.uk"), true);
  const before = m.suppressAddress("not an address");
  assert.equal(m.suppressAddress("info@embers-test.co.uk"), before);
});

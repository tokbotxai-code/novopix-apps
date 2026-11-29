import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import net from "node:net";
import express from "express";
import fs from "fs";
import os from "os";
import path from "path";

process.env.INTERNAL_TOKEN = "t".repeat(40);
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "outreach-"));

// Sender endpoint: wrong/missing token is refused; with the real token (OUTREACH_TOKEN_FOR_TEST, never committed) the limits and the SMTP path work against a fake SMTP server.
test("outreach: token, validation, limits and delivery", async (t) => {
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
  process.env.SMTP_HOST = "127.0.0.1";
  process.env.SMTP_PORT = String((smtp.address() as any).port);
  process.env.SMTP_SECURE = "false";
  process.env.SMTP_USER = "office@novopix.uk";
  process.env.SMTP_PASS = "x";
  const { registerOutreach } = await import("../outreach");
  const app = express();
  app.use(express.json());
  registerOutreach(app);
  const srv = http.createServer(app);
  await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${(srv.address() as any).port}`;
  const call = (path: string, token: string | null, body?: unknown) =>
    fetch(base + path, { method: body ? "POST" : "GET", headers: { "content-type": "application/json", ...(token ? { "x-outreach-token": token } : {}) }, body: body ? JSON.stringify(body) : undefined });

  assert.equal((await call("/api/outreach/status", null)).status, 403);
  assert.equal((await call("/api/outreach/status", "wrong-token-wrong-token-1234")).status, 403);
  assert.equal((await call("/api/outreach/send", "wrong-token-wrong-token-1234", { to: "a@example.org", subject: "Hello there", text: "x".repeat(60) })).status, 403);

  const tok = process.env.OUTREACH_TOKEN_FOR_TEST;
  if (!tok) t.diagnostic("OUTREACH_TOKEN_FOR_TEST not set: delivery checks skipped");
  else {
    const body = { to: "firm@example.org", subject: "A quick note about your site", text: "Hello, this is a note about your website. ".repeat(3), replyTo: "office@novopix.uk" };
    assert.equal((await call("/api/outreach/send", tok, { ...body, to: "x@novopix.uk" })).status, 422);
    assert.equal((await call("/api/outreach/send", tok, { ...body, subject: "x\nBcc: y@z.com" })).status, 422);
    assert.equal((await call("/api/outreach/send", tok, { ...body, from: "boss@gmail.com" })).status, 422);
    const ok = await call("/api/outreach/send", tok, body);
    assert.equal(ok.status, 200);
    assert.equal((await call("/api/outreach/send", tok, body)).status, 409);
    assert.equal(mails.length, 1);
    assert.match(mails[0], /To: firm@example\.org/);
    assert.match(mails[0], /Reply-To: office@novopix\.uk/);
  }
  srv.close(); smtp.close();
});

import crypto from "crypto";
import fs from "fs";
import path from "path";
import express from "express";
import type { Express, Request, Response } from "express";

// Odbiór paczek z GitHub Actions bez sekretów: workflow wysyła token OIDC GitHuba (podpis RS256),
// serwer sprawdza podpis kluczami GitHuba, wydawcę, odbiorcę, repozytorium i gałąź.
// Dzięki temu repozytoria mogą być prywatne, a VPS nie potrzebuje tokenu ani klucza.
const ISS = "https://token.actions.githubusercontent.com";
const AUD = "novopix-deploy";
const DIR = path.join(process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(process.cwd(), "data"), "deploy");
// cel -> dozwolone repozytorium i gałąź
const TARGETS: Record<string, { repo: string; ref: string }> = {
  "novopix-apps": { repo: "tokbotxai-code/novopix-apps", ref: "refs/heads/main" },
  "night-media": { repo: "tokbotxai-code/Night", ref: "refs/heads/media" },
  "novopix-media": { repo: "tokbotxai-code/novopix-apps", ref: "refs/heads/main" },
  rentoroof: { repo: "tokbotxai-code/rentoroof", ref: "refs/heads/main" },
  kamilka: { repo: "tokbotxai-code/kamilka", ref: "refs/heads/main" },
};

let jwks: { at: number; keys: any[] } = { at: 0, keys: [] };
async function githubKeys(force = false) {
  if (!force && Date.now() - jwks.at < 3600_000 && jwks.keys.length) return jwks.keys;
  const r = await fetch(`${ISS}/.well-known/jwks`);
  if (!r.ok) throw new Error("jwks " + r.status);
  jwks = { at: Date.now(), keys: ((await r.json()) as any).keys || [] };
  return jwks.keys;
}

const b64 = (s: string) => Buffer.from(s.replace(/-/g, "+").replace(/_/g, "/"), "base64");

export async function verifyGithubOidc(token: string, keysOverride?: any[], now = Date.now() / 1000) {
  const parts = String(token || "").split(".");
  if (parts.length !== 3) throw new Error("format");
  const head = JSON.parse(b64(parts[0]).toString("utf8"));
  const claims = JSON.parse(b64(parts[1]).toString("utf8"));
  if (head.alg !== "RS256") throw new Error("alg");
  let keys = keysOverride || (await githubKeys());
  let jwk = keys.find((k: any) => k.kid === head.kid);
  if (!jwk && !keysOverride) { keys = await githubKeys(true); jwk = keys.find((k: any) => k.kid === head.kid); }
  if (!jwk) throw new Error("kid");
  const ok = crypto.verify("RSA-SHA256", Buffer.from(parts[0] + "." + parts[1]), crypto.createPublicKey({ key: jwk, format: "jwk" }), b64(parts[2]));
  if (!ok) throw new Error("signature");
  if (claims.iss !== ISS) throw new Error("iss");
  const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!aud.includes(AUD)) throw new Error("aud");
  if (typeof claims.exp !== "number" || claims.exp < now - 30) throw new Error("exp");
  if (typeof claims.nbf === "number" && claims.nbf > now + 60) throw new Error("nbf");
  return claims;
}

export function registerDeploy(app: Express) {
  const raw = express.raw({ type: () => true, limit: "120mb" });
  // POST /api/deploy/<cel>?name=<plik> : treść = paczka (tar.gz) albo film (mp4)
  app.post("/api/deploy/:target", raw, async (req: Request, res: Response) => {
    const t = TARGETS[String(req.params.target)];
    if (!t) return res.status(404).json({ ok: false });
    const auth = String(req.headers.authorization || "");
    let claims: any;
    try { claims = await verifyGithubOidc(auth.replace(/^Bearer\s+/i, "")); } catch (e: any) { return res.status(401).json({ ok: false, error: "token " + String(e?.message || e) }); }
    if (claims.repository !== t.repo || claims.ref !== t.ref) return res.status(403).json({ ok: false, error: "repo/ref" });
    const body = req.body as Buffer;
    if (!Buffer.isBuffer(body) || body.length < 100) return res.status(400).json({ ok: false, error: "empty" });
    const name = String(req.query.name || "").replace(/[^A-Za-z0-9._\/-]/g, "").replace(/\.\.+/g, ".").replace(/^\/+/, "");
    if (!name || name.length > 200) return res.status(400).json({ ok: false, error: "name" });
    const dest = path.join(DIR, String(req.params.target), name);
    if (!dest.startsWith(path.join(DIR, String(req.params.target)) + path.sep)) return res.status(400).json({ ok: false });
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest + ".part", body);
    fs.renameSync(dest + ".part", dest);
    fs.writeFileSync(path.join(DIR, String(req.params.target), "LATEST"), JSON.stringify({ name, sha: claims.sha, at: new Date().toISOString() }));
    res.json({ ok: true, bytes: body.length, sha: claims.sha });
  });
  // Obrazy i filmy postów NovoPix (tiktok/, instagram/, linkedin/ z repo) do Metricool
  app.get(/^\/media\/novopix\/((?:tiktok|instagram|linkedin)\/[A-Za-z0-9._\/-]+)$/, (req: Request, res: Response) => {
    const rel = String((req.params as any)[0]);
    if (rel.includes("..")) return res.sendStatus(404);
    const f = path.join(DIR, "novopix-media", rel);
    if (!fs.existsSync(f)) return res.sendStatus(404);
    res.sendFile(f);
  });
  // Filmy Night do Metricool (publiczny adres tylko do pobrania przy planowaniu)
  app.get("/media/night/:id/final.mp4", (req: Request, res: Response) => {
    const id = String(req.params.id).replace(/[^A-Za-z0-9_-]/g, "");
    const f = path.join(DIR, "night-media", id, "final.mp4");
    if (!id || !fs.existsSync(f)) return res.sendStatus(404);
    res.type("video/mp4").sendFile(f);
  });
}

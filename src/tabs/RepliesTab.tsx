import { Inbox, RefreshCw, Send, X } from "lucide-react";
import React, { useCallback, useEffect, useRef, useState } from "react";
import type { AgencyCtx } from "../agencyTypes";
import { api } from "./agencyApi";

interface Item {
  id: string; from: string; name: string; subject: string; text: string; receivedAt: string;
  status: "new" | "draft" | "sent" | "rejected" | "unsub" | "ignored"; draft: string; aiError?: string; sentAt?: string; finalText?: string; smtp?: string;
}
interface Settings {
  enabled: boolean; autoSend?: boolean; aiUsage?: { chat: { calls: number; limited: number }; mail: { calls: number; limited: number } }; user: string; hasPassword: boolean; hasAiKey: boolean; aiProvider: "anthropic" | "gemini" | "none"; canEncrypt: boolean;
  lastPoll: string | null; lastError: string | null; suppressed: number;
}

export default function RepliesTab({ ctx }: { ctx: AgencyCtx }) {
  const { isPolish: pl } = ctx;
  const [settings, setSettings] = useState<Settings | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [pass, setPass] = useState("");
  const [aiKey, setAiKey] = useState("");
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");
  const rootRef = useRef<HTMLDivElement>(null);
  // Zakładka rysuje się pod blokami skanera, więc po otwarciu przewijamy do niej (na telefonie inaczej wygląda, jakby nic się nie stało).
  useEffect(() => {
    const t = setTimeout(() => rootRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 150);
    return () => clearTimeout(t);
  }, []);

  const load = useCallback(async () => {
    const r = await api(ctx, "/api/inbox");
    if (r.ok) { setSettings(r.data.settings); setItems(r.data.items); }
  }, [ctx.token]);
  useEffect(() => {
    load();
    const t = setInterval(load, 60000);
    return () => clearInterval(t);
  }, [load]);

  const fmt = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString(pl ? "pl-PL" : "en-GB") : "—");
  const say = (t: string) => { setMsg(t); setTimeout(() => setMsg(""), 5000); };

  const saveSettings = async (extra: Record<string, unknown> = {}) => {
    setBusy("settings");
    const body: Record<string, unknown> = { ...extra };
    if (pass.trim()) body.pass = pass.trim();
    if (aiKey.trim()) body.aiKey = aiKey.trim();
    const r = await api(ctx, "/api/inbox/settings", { method: "POST", body });
    setBusy("");
    if (r.ok) { setSettings(r.data.settings); setPass(""); setAiKey(""); say(pl ? "Zapisano." : "Saved."); }
    else say(r.data?.error || (pl ? "Nie zapisano." : "Not saved."));
  };
  const pollNow = async () => {
    setBusy("poll");
    const r = await api(ctx, "/api/inbox/poll", { method: "POST", body: {} });
    setBusy("");
    if (r.ok) { setSettings(r.data.settings); setItems(r.data.items); say(r.data.result?.ok ? (pl ? `Sprawdzono skrzynkę, nowych: ${r.data.result.added}.` : `Checked, new: ${r.data.result.added}.`) : (pl ? "Błąd: " : "Error: ") + (r.data.result?.error || "")); }
  };
  const act = async (it: Item, what: "send" | "reject" | "redraft") => {
    setBusy(it.id + what);
    const text = drafts[it.id] ?? it.draft;
    const r = await api(ctx, `/api/inbox/${it.id}/${what}`, { method: "POST", body: what === "send" ? { text } : {} });
    setBusy("");
    if (r.ok) { setItems((xs) => xs.map((x) => (x.id === it.id ? r.data.item : x))); setDrafts((d) => { const n = { ...d }; delete n[it.id]; return n; }); say(what === "send" ? (pl ? "Wysłano." : "Sent.") : ""); }
    else say(r.data?.error || (pl ? "Nie udało się." : "Failed."));
  };

  const statusTxt = (s: Item["status"]) =>
    s === "draft" ? (pl ? "szkic AI czeka na Ciebie" : "AI draft waiting for you")
    : s === "new" ? (pl ? "bez szkicu" : "no draft")
    : s === "sent" ? (pl ? "wysłano" : "sent")
    : s === "rejected" ? (pl ? "odrzucono" : "rejected")
    : s === "unsub" ? (pl ? "wypisany automatycznie, nie piszemy więcej" : "unsubscribed automatically, no more mail")
    : (pl ? "automat / pominięto" : "automatic / skipped");

  const open = items.filter((i) => i.status === "draft" || i.status === "new");
  const rest = items.filter((i) => !(i.status === "draft" || i.status === "new"));

  return (
    <div ref={rootRef} className="space-y-4 scroll-mt-20">
      <div className="bg-white rounded-2xl p-6 border border-slate-200 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-lg font-extrabold text-slate-900 font-heading flex items-center gap-2">
            <Inbox className="w-5 h-5 text-sky-600" />
            {pl ? "Odpowiedzi na oferty" : "Replies to offers"}
          </h2>
          <button type="button" onClick={pollNow} disabled={busy === "poll"} className="px-3 py-2 rounded-lg border border-slate-200 text-xs font-bold cursor-pointer flex items-center gap-2" aria-label={pl ? "Sprawdź skrzynkę teraz" : "Check inbox now"}>
            <RefreshCw className={`w-4 h-4 ${busy === "poll" ? "animate-spin" : ""}`} />
            {pl ? "Sprawdź teraz" : "Check now"}
          </button>
        </div>
        <p className="text-xs text-slate-500">
          {pl
            ? "Panel czyta skrzynkę office@novopix.uk co 5 minut. Odpowiedź „no thanks” wypisuje firmę automatycznie. Na pozostałe AI pisze szkic, a wysyłka dopiero po Twoim kliknięciu."
            : "The panel reads the office@novopix.uk inbox every 5 minutes. A “no thanks” reply unsubscribes the company automatically. For the rest AI writes a draft and nothing is sent until you click."}
        </p>
        {settings && !settings.canEncrypt && (
          <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg p-2">{pl ? "Serwer nie ma klucza szyfrowania, więc nie zapisze haseł." : "The server has no encryption key, so it cannot store secrets."}</p>
        )}
        <p className="text-xs font-bold text-slate-700">
          {pl ? "Szkice pisze: " : "Drafts are written by: "}
          {settings?.aiProvider === "gemini" ? (pl ? "Gemini (klucz z serwera, nic nie wpisujesz)" : "Gemini (server key, nothing to enter)") : settings?.aiProvider === "anthropic" ? "Anthropic" : (pl ? "brak AI: wpisz klucz poniżej" : "no AI: enter a key below")}
        </p>
        <div className="grid sm:grid-cols-2 gap-3">
          <label className="text-xs font-bold text-slate-700 space-y-1 block">
            {pl ? "Hasło skrzynki office@novopix.uk" : "Password of office@novopix.uk"} {settings?.hasPassword && <span className="font-normal text-emerald-700">({pl ? "zapisane" : "saved"})</span>}
            <input type="password" autoComplete="new-password" value={pass} onChange={(e) => setPass(e.target.value)} placeholder={settings?.hasPassword ? "••••••••" : ""} className="w-full border border-slate-300 rounded-lg p-2 text-sm font-normal" />
          </label>
          <label className="text-xs font-bold text-slate-700 space-y-1 block">
            {pl ? "Własny klucz AI (Anthropic), opcjonalnie" : "Own AI key (Anthropic), optional"} {settings?.hasAiKey && <span className="font-normal text-emerald-700">({pl ? "zapisany" : "saved"})</span>}
            <input type="password" autoComplete="new-password" value={aiKey} onChange={(e) => setAiKey(e.target.value)} placeholder={settings?.hasAiKey ? "••••••••" : "sk-ant-…"} className="w-full border border-slate-300 rounded-lg p-2 text-sm font-normal" />
          </label>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" onClick={() => saveSettings()} disabled={busy === "settings" || (!pass.trim() && !aiKey.trim())} className="px-4 py-2 bg-slate-900 text-white rounded-lg text-xs font-bold cursor-pointer disabled:opacity-50">
            {pl ? "Zapisz hasła" : "Save secrets"}
          </button>
          <label className="text-xs font-bold text-slate-700 flex items-center gap-2 cursor-pointer">
            <input type="checkbox" checked={!!settings?.enabled} disabled={!settings?.hasPassword} onChange={(e) => saveSettings({ enabled: e.target.checked })} />
            {pl ? "Czytaj skrzynkę automatycznie" : "Read the inbox automatically"}
          </label>
          <label className="text-xs font-bold text-slate-700 flex items-center gap-2 cursor-pointer">
            <input type="checkbox" checked={settings?.autoSend !== false} disabled={!settings?.hasPassword} onChange={(e) => saveSettings({ autoSend: e.target.checked })} />
            {pl ? "Pełny automat: AI odpowiada samo (skargi i sprawy prawne czekają na Ciebie)" : "Full auto: AI replies by itself (complaints and legal matters wait for you)"}
          </label>
          <span className="text-xs text-slate-500">
            {pl ? "Ostatnie sprawdzenie" : "Last check"}: {fmt(settings?.lastPoll)} · {pl ? "wypisanych" : "unsubscribed"}: {settings?.suppressed ?? 0}{settings?.aiUsage ? ` · Gemini ${pl ? "dziś" : "today"}: ${pl ? "czat" : "chat"} ${settings.aiUsage.chat.calls}/${settings.aiUsage.chat.limited} · ${pl ? "maile" : "mail"} ${settings.aiUsage.mail.calls}/${settings.aiUsage.mail.limited}` : ""}
          </span>
        </div>
        {settings?.lastError && <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg p-2">{pl ? "Ostatni błąd" : "Last error"}: {settings.lastError}</p>}
        {msg && <p role="status" className="text-xs font-bold text-slate-700">{msg}</p>}
      </div>

      <div className="bg-white rounded-2xl p-6 border border-slate-200 space-y-3">
        <h3 className="text-sm font-extrabold text-slate-900">{pl ? "Do zatwierdzenia" : "Waiting for approval"} ({open.length})</h3>
        {open.length === 0 && <p className="text-xs text-slate-500">{pl ? "Brak nowych odpowiedzi." : "No new replies."}</p>}
        {open.map((it) => (
          <div key={it.id} className="rounded-xl border border-sky-200 bg-sky-50/40 p-3 space-y-2">
            <div className="text-xs text-slate-600"><b className="text-slate-900">{it.name || it.from}</b> &lt;{it.from}&gt; · {fmt(it.receivedAt)} · {statusTxt(it.status)}</div>
            <div className="text-xs font-bold text-slate-900">{it.subject}</div>
            <pre className="text-xs whitespace-pre-wrap bg-white border border-slate-200 rounded-lg p-2 text-slate-800 font-sans">{it.text}</pre>
            {it.aiError && <p className="text-xs text-amber-700">{pl ? "Szkic AI nie powstał" : "AI draft failed"}: {it.aiError}</p>}
            <label className="text-xs font-bold text-slate-700 block">
              {pl ? "Odpowiedź (możesz poprawić)" : "Reply (you can edit)"}
              <textarea rows={6} value={drafts[it.id] ?? it.draft} onChange={(e) => setDrafts((d) => ({ ...d, [it.id]: e.target.value }))} className="w-full border border-slate-300 rounded-lg p-2 text-sm font-normal mt-1" />
            </label>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => act(it, "send")} disabled={!!busy || !(drafts[it.id] ?? it.draft).trim()} className="px-3 py-2 bg-emerald-600 text-white rounded-lg text-xs font-bold cursor-pointer flex items-center gap-1 disabled:opacity-50">
                <Send className="w-3.5 h-3.5" />{pl ? "Zatwierdź i wyślij" : "Approve and send"}
              </button>
              <button type="button" onClick={() => act(it, "redraft")} disabled={!!busy} className="px-3 py-2 border border-slate-300 rounded-lg text-xs font-bold cursor-pointer disabled:opacity-50">{pl ? "Nowy szkic AI" : "New AI draft"}</button>
              <button type="button" onClick={() => act(it, "reject")} disabled={!!busy} className="px-3 py-2 border border-rose-300 text-rose-700 rounded-lg text-xs font-bold cursor-pointer flex items-center gap-1 disabled:opacity-50"><X className="w-3.5 h-3.5" />{pl ? "Odrzuć" : "Reject"}</button>
            </div>
          </div>
        ))}
      </div>

      {rest.length > 0 && (
        <div className="bg-white rounded-2xl p-6 border border-slate-200 space-y-2">
          <h3 className="text-sm font-extrabold text-slate-900">{pl ? "Historia" : "History"}</h3>
          <ul className="space-y-1">
            {rest.map((it) => (
              <li key={it.id} className="text-xs text-slate-600 border-b border-slate-100 py-1">
                <b className="text-slate-900">{it.from}</b> · {it.subject} · {statusTxt(it.status)} · {fmt(it.sentAt || it.receivedAt)}{it.smtp ? ` · ${it.smtp}` : ""}{it.aiError ? ` · ${it.aiError}` : ""}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

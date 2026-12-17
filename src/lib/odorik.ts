/**
 * Integrace s českým VoIP operátorem Odorik.cz (API v1):
 * - Ověření účtu a zůstatku (`GET /balance`)
 * - Zpětné volání (`POST /callback`) – funguje v jakýchkoli Bluetooth/drátových sluchátkách
 *   s prezentací tvého Vodafone čísla (CLIP) a čistým nahráváním obou stran na serveru Odoriku.
 * - Parsování názvů souborů nahrávek z Odoriku (`datum_čas-délka-linka-volající-volaný.mp3`)
 *   a automatický import nahraných MP3 ze Supabase Storage (bucket `hovory`).
 */
import { importujAudioHovoru, odhadLokaceCisla, odorikDotaz } from "./hovory";
import { klient } from "./supabase";

export const ODORIK_KEY_STORAGE = "slave:odorik";

export interface OdorikNastaveni {
  user: string;
  password: string;
  line: string;
  caller: string;
}

const PRAZDNE: OdorikNastaveni = { user: "", password: "", line: "", caller: "" };

export function nactiOdorik(): OdorikNastaveni {
  try {
    const raw = localStorage.getItem(ODORIK_KEY_STORAGE);
    if (!raw) return PRAZDNE;
    const o = JSON.parse(raw) as Partial<OdorikNastaveni>;
    return {
      user: typeof o.user === "string" ? o.user.trim() : "",
      password: typeof o.password === "string" ? o.password.trim() : "",
      line: typeof o.line === "string" ? o.line.trim() : "",
      caller: typeof o.caller === "string" ? o.caller.trim() : "",
    };
  } catch {
    return PRAZDNE;
  }
}

export function ulozOdorik(cfg: OdorikNastaveni): void {
  try {
    const clean: OdorikNastaveni = {
      user: cfg.user.trim(),
      password: cfg.password.trim(),
      line: cfg.line.trim(),
      caller: cfg.caller.trim(),
    };
    if (!clean.user && !clean.password) localStorage.removeItem(ODORIK_KEY_STORAGE);
    else localStorage.setItem(ODORIK_KEY_STORAGE, JSON.stringify(clean));
  } catch {}
}

export function jeOdorikNastaveny(cfg = nactiOdorik()): boolean {
  return Boolean(cfg.user && cfg.password && cfg.caller);
}

/** Normalizuje telefonní číslo pro Odorik (např. `+420 777 123 456` → `00420777123456`). */
export function normalizujCisloOdorik(raw: string): string {
  const c = raw.replace(/[\s\-()]/g, "");
  if (!c) return "";
  if (c.startsWith("+")) return `00${c.slice(1)}`;
  if (/^\d{9}$/.test(c)) return `00420${c}`;
  return c;
}

/** Zjistí aktuální kredit na účtu Odorik.cz (Kč). */
export async function ziskejKreditOdorik(cfg: OdorikNastaveni): Promise<string> {
  if (!cfg.user || !cfg.password) throw new Error("Zadej Odorik ID uživatele a API heslo.");
  const res = await odorikDotaz("GET", "/balance", { user: cfg.user, password: cfg.password });
  const body = res.body.trim();
  if (res.status >= 400 || /^error/i.test(body)) {
    throw new Error(body || `Odorik HTTP ${res.status}`);
  }
  return `${body} Kč`;
}

/** Objedná okamžitý VoIP callback (Odorik zavolá na tvé číslo a spojí tě s volaným). */
export async function objednejCallbackOdorik(cfg: OdorikNastaveni, recipient: string): Promise<string> {
  if (!cfg.user || !cfg.password || !cfg.caller) {
    throw new Error("Nejdřív nastav Odorik účet a svoje číslo v Nastavení → VoIP (Odorik).");
  }
  const cil = normalizujCisloOdorik(recipient);
  const volajici = normalizujCisloOdorik(cfg.caller);
  if (!cil) throw new Error("Zadej telefonní číslo, komu chceš volat.");

  const params: Record<string, string> = {
    user: cfg.user,
    password: cfg.password,
    caller: volajici,
    recipient: cil,
  };
  if (cfg.line) params.line = cfg.line;

  const res = await odorikDotaz("POST", "/callback", params);
  const body = res.body.trim();
  if (res.status >= 400 || /^error/i.test(body)) {
    throw new Error(body || `Odorik callback chyba (HTTP ${res.status})`);
  }
  return body || "callback_ordered";
}

export interface OdorikSouborMeta {
  timestamp: number;
  durationSec: number;
  number: string;
  direction: "outgoing" | "incoming";
}

/**
 * Z názvu souboru z Odoriku (`YYYYMMDD_HHMMSS-delka-linka-volajici-volany.mp3`)
 * vytáhne datum, délku a číslo protistrany.
 */
export function parsujNazevOdorikSouboru(fileName: string, mojeCislo = ""): OdorikSouborMeta | null {
  const base = fileName.replace(/^.*\//, "").replace(/\.[^.]+$/, "");
  const m = /^(\d{4})(\d{2})(\d{2})_(\d{2})(\d{2})(\d{2})-(\d+)-([^-]+)-([^-]+)-([^-]+)$/.exec(base);
  if (!m) return null;
  const ts = new Date(
    Number(m[1]),
    Number(m[2]) - 1,
    Number(m[3]),
    Number(m[4]),
    Number(m[5]),
    Number(m[6]),
  ).getTime();
  const durationSec = Math.max(1, Number(m[7]) || 1);
  const from = m[9];
  const to = m[10];
  const moje9 = mojeCislo.replace(/\D/g, "").slice(-9);
  const from9 = from.replace(/\D/g, "").slice(-9);
  const isOutgoing = !moje9 || from9 === moje9;
  const rawNum = isOutgoing ? to : from;
  const number = rawNum.startsWith("00") ? `+${rawNum.slice(2)}` : rawNum;
  return { timestamp: ts, durationSec, number, direction: isOutgoing ? "outgoing" : "incoming" };
}

function arrayBufferToBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let bin = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

/**
 * Stáhne nové Odorik nahrávky ze Supabase Storage (`hovory/<userId>/odorik/`)
 * a naimportuje je do místního úložiště hovorů.
 */
export async function synchronizujOdorikNahravky(existujiciIds: Set<string>): Promise<number> {
  const sb = klient();
  const { data: sessionData } = await sb.auth.getSession();
  const userId = sessionData.session?.user?.id;
  if (!userId) return 0;

  const folder = `${userId}/odorik`;
  const { data: files, error } = await sb.storage.from("hovory").list(folder, { limit: 50 });
  if (error || !files || files.length === 0) return 0;

  const cfg = nactiOdorik();
  let imported = 0;
  for (const f of files) {
    if (!f.name || f.name.startsWith(".")) continue;
    const id = `odorik_${f.name.replace(/[^a-zA-Z0-9_-]/g, "_")}`;
    if (existujiciIds.has(id)) continue;

    const { data: blob, error: dlErr } = await sb.storage.from("hovory").download(`${folder}/${f.name}`);
    if (dlErr || !blob) continue;

    const base64 = arrayBufferToBase64(await blob.arrayBuffer());
    const parsed = parsujNazevOdorikSouboru(f.name, cfg.caller);
    const number = parsed?.number || f.name.replace(/\.[^.]+$/, "");
    await importujAudioHovoru({
      id,
      timestamp: parsed?.timestamp || Date.now(),
      number,
      contactName: "",
      location: odhadLokaceCisla(number),
      durationSec: parsed?.durationSec || 1,
      direction: parsed?.direction || "outgoing",
      simName: "Odorik VoIP",
      fileName: f.name,
      base64,
    });
    imported++;
  }
  return imported;
}

/**
 * Aktivita: co se kdy dělalo na PC (BIG_brother/tracker.py) a v telefonu (nativní plugin `Aktivita`,
 * android/.../aktivita/). Obojí zapisuje do Supabase tabulky `aktivita` (supabase/schema.sql), tady se to čte.
 */
import { registerPlugin } from "@capacitor/core";
import { isNative } from "./native";
import { klient } from "./supabase";

export interface Radek {
  zarizeni: string;
  start: string;
  konec: string;
  app: string;
  titulek: string;
}

export interface StavTelefonu {
  prihlasen: boolean;
  vyuziti: boolean;
  oznameni: boolean;
  /** ms od epochy, 0 = zatím nic neodešlo */
  posledni: number;
  chyba: string;
}

interface AktivitaApi {
  stav(): Promise<StavTelefonu>;
  prihlasit(o: { email: string; heslo: string }): Promise<void>;
  odhlasit(): Promise<void>;
  odeslat(): Promise<void>;
  povolitVyuziti(): Promise<void>;
  povolitOznameni(): Promise<void>;
}

export const Aktivita = registerPlugin<AktivitaApi>("Aktivita");

/**
 * Nativní odesílání na pozadí má vlastní relaci (refresh token rotuje, sdílená relace by WebView odhlásila),
 * proto se při přihlášení v Nastavení přihlásí i ono. Chyba tu nevadí: v záložce Aktivita jde přihlásit zvlášť.
 */
export async function prihlasTelefon(email: string, heslo: string): Promise<void> {
  if (isNative()) await Aktivita.prihlasit({ email, heslo }).catch(() => {});
}

export async function odhlasTelefon(): Promise<void> {
  if (isNative()) await Aktivita.odhlasit().catch(() => {});
}

/** Všechny řádky, které začaly v daném místním dni (YYYY-MM-DD). */
export async function nactiDen(den: string): Promise<Radek[]> {
  const od = new Date(`${den}T00:00`);
  const doo = new Date(od);
  doo.setDate(doo.getDate() + 1);
  const out: Radek[] = [];
  for (let offset = 0; ; offset += 1000) {
    // Supabase vrací max 1000 řádků najednou
    const { data, error } = await klient()
      .from("aktivita")
      .select("zarizeni,start,konec,app,titulek")
      .gte("start", od.toISOString())
      .lt("start", doo.toISOString())
      .order("start")
      .range(offset, offset + 999);
    if (error) throw new Error(error.message);
    out.push(...(data as Radek[]));
    if (data.length < 1000) return out;
  }
}

/** Název videa: na PC z titulku okna „Název - YouTube - Prohlížeč“, v telefonu z oznámení přehrávání. */
export function video(r: Radek): string | null {
  if (r.titulek.includes(" - YouTube")) return r.titulek.split(" - YouTube")[0];
  return r.app === "YouTube" && r.titulek ? r.titulek : null;
}

export const sekundy = (r: Radek) => Math.max(1, Math.round((Date.parse(r.konec) - Date.parse(r.start)) / 1000));

const sestupne = (m: Map<string, number>) => [...m].sort((a, b) => b[1] - a[1]);

export function souhrn(radky: Radek[]) {
  const aplikace = new Map<string, number>();
  const videa = new Map<string, number>();
  const zarizeni = new Map<string, Radek[]>();
  for (const r of radky) {
    const s = sekundy(r);
    const klic = `${r.zarizeni} · ${r.app}`;
    aplikace.set(klic, (aplikace.get(klic) ?? 0) + s);
    const v = video(r);
    if (v) videa.set(v, (videa.get(v) ?? 0) + s);
    zarizeni.set(r.zarizeni, [...(zarizeni.get(r.zarizeni) ?? []), r]);
  }
  return { aplikace: sestupne(aplikace), videa: sestupne(videa), zarizeni };
}

export const delka = (s: number) =>
  s >= 3600 ? `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min` : s >= 60 ? `${Math.floor(s / 60)} min` : `${s} s`;

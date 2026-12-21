/**
 * Aktivita: co se kdy dělalo na PC (BIG_brother/tracker.py) a v telefonu (nativní plugin `Aktivita`,
 * android/.../aktivita/). Obojí zapisuje do Supabase tabulky `aktivita` (supabase/schema.sql), tady se to čte.
 */
import { registerPlugin } from "@capacitor/core";
import { kategorie as kategorieRadku, nazev, type Kategorie } from "./aktivita-kategorie";
import { isNative } from "./native";
import { klient } from "./supabase";

export interface Radek {
  zarizeni: string;
  start: string;
  konec: string;
  app: string;
  titulek: string;
  /** okno = v popředí (počítá se do času); media = co hrálo, jen zdroj názvu videa (překrývá se s oknem) */
  druh: "okno" | "media";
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

const posunDny = (d: Date, n: number) => {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
};
export const denIso = (d: Date) => d.toLocaleDateString("sv-SE");

/** Místní den (YYYY-MM-DD) jako [od, do). */
export function rozsahDne(den: string): [Date, Date] {
  const od = new Date(`${den}T00:00`);
  return [od, posunDny(od, 1)];
}

/** Týden od pondělí, ve kterém leží den. */
export function rozsahTydne(den: string): [Date, Date] {
  const d = new Date(`${den}T00:00`);
  const od = posunDny(d, -((d.getDay() + 6) % 7));
  return [od, posunDny(od, 7)];
}

/** Všechny řádky, které začaly v [od, doo). */
export async function nactiObdobi(od: Date, doo: Date): Promise<Radek[]> {
  const out: Radek[] = [];
  for (let offset = 0; ; offset += 1000) {
    // Supabase vrací max 1000 řádků najednou
    const { data, error } = await klient()
      .from("aktivita")
      .select("zarizeni,start,konec,app,titulek,druh")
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
  if (r.druh === "media") return r.app === "YouTube" && r.titulek ? r.titulek : null;
  if (r.titulek.includes(" - YouTube Music")) return null; // poslech hudby, ne video
  return r.titulek.includes(" - YouTube") ? r.titulek.split(" - YouTube")[0] : null;
}

export const sekundy = (r: Radek) => Math.max(1, Math.round((Date.parse(r.konec) - Date.parse(r.start)) / 1000));

const sestupne = (m: Map<string, number>) => [...m].sort((a, b) => b[1] - a[1]);

const pricti = <K>(m: Map<K, number>, k: K, s: number) => m.set(k, (m.get(k) ?? 0) + s);

export function souhrn(radky: Radek[]) {
  const aplikace = new Map<string, number>();
  const kategorie = new Map<Kategorie, number>();
  const videa = new Map<string, number>();
  const zarizeni = new Map<string, Radek[]>();
  for (const r of radky) {
    const s = sekundy(r);
    const v = video(r);
    if (v) pricti(videa, v, s);
    if (r.druh === "media") continue; // čas už nese okno aplikace, které hrálo
    pricti(aplikace, `${r.zarizeni} · ${nazev(r)}`, s);
    pricti(kategorie, kategorieRadku(r), s);
    const z = zarizeni.get(r.zarizeni);
    if (z) z.push(r);
    else zarizeni.set(r.zarizeni, [r]);
  }
  return { aplikace: sestupne(aplikace), kategorie: sestupne(kategorie) as [Kategorie, number][], videa: sestupne(videa), zarizeni };
}

/** Součty po dnech a kategoriích pro týdenní přehled (den podle začátku úseku, místní čas). */
export function poDnech(radky: Radek[]): Map<string, Map<Kategorie, number>> {
  const dny = new Map<string, Map<Kategorie, number>>();
  for (const r of radky) {
    if (r.druh === "media") continue;
    const den = denIso(new Date(r.start));
    if (!dny.has(den)) dny.set(den, new Map());
    pricti(dny.get(den)!, kategorieRadku(r), sekundy(r));
  }
  return dny;
}

export interface StatZarizeni {
  zarizeni: string;
  celkem: number;
  prvni: string;
  posledni: string;
  prepnuti: number;
  /** Nejdelší souvislé používání jedné aplikace/webu (mezery do 1 min se nepočítají jako přerušení). */
  nejdelsi: { nazev: string; sekundy: number };
}

export function staty(radky: Radek[]): StatZarizeni[] {
  return [...souhrn(radky).zarizeni].map(([zarizeni, rr]) => {
    const st: StatZarizeni = { zarizeni, celkem: 0, prvni: rr[0].start, posledni: rr[0].konec, prepnuti: 0, nejdelsi: { nazev: "", sekundy: 0 } };
    let blok = { nazev: "", od: 0, doo: 0 };
    for (const r of rr) {
      st.celkem += sekundy(r);
      if (r.konec > st.posledni) st.posledni = r.konec;
      const n = nazev(r), od = Date.parse(r.start), doo = Date.parse(r.konec);
      if (n === blok.nazev && od - blok.doo < 60_000) blok.doo = Math.max(blok.doo, doo);
      else {
        if (blok.nazev) st.prepnuti++;
        blok = { nazev: n, od, doo };
      }
      const s = Math.round((blok.doo - blok.od) / 1000);
      if (s > st.nejdelsi.sekundy) st.nejdelsi = { nazev: n, sekundy: s };
    }
    return st;
  });
}

export const delka = (s: number) =>
  s >= 3600 ? `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min` : s >= 60 ? `${Math.floor(s / 60)} min` : `${s} s`;

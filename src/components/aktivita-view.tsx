"use client";

import * as React from "react";
import { ChevronLeft, ChevronRight, RefreshCw, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/input";
import {
  Aktivita,
  delka,
  denIso,
  nactiObdobi,
  poDnech,
  rozsahDne,
  rozsahTydne,
  sekundy,
  souhrn,
  staty,
  video,
  type Radek,
  type StavTelefonu,
} from "@/lib/aktivita";
import { kategorieVideaS, nactiKategorieAi, roztridVideaAi } from "@/lib/aktivita-ai";
import { KATEGORIE, kategorie, nazev, type Kategorie } from "@/lib/aktivita-kategorie";
import { isNative } from "@/lib/native";
import { klient, prihlasenJako } from "@/lib/supabase";
import { cn } from "@/lib/utils";

const cas = (iso: string) => new Date(iso).toLocaleTimeString("cs-CZ", { hour: "2-digit", minute: "2-digit" });

// Pevné barvy, ať je kategorie poznat napříč dny i zařízeními.
const BARVA: Record<Kategorie, string> = {
  "Vývoj a práce": "#3b82f6",
  Komunikace: "#22c55e",
  "Sociální sítě": "#ec4899",
  "Video a zábava": "#ef4444",
  Hudba: "#a855f7",
  Hry: "#f97316",
  Vzdělávání: "#14b8a6",
  Nakupování: "#eab308",
  Zprávy: "#8b5cf6",
  Systém: "#94a3b8",
  Ostatní: "#71717a",
};

/** Stav sběru v tomhle telefonu: oprávnění a vlastní přihlášení pro odesílání na pozadí. */
function TelefonCard({ poOdeslani }: { poOdeslani: () => void }) {
  const [stav, setStav] = React.useState<StavTelefonu | null>(null);
  const [heslo, setHeslo] = React.useState("");
  const [zprava, setZprava] = React.useState("");
  const [prace, setPrace] = React.useState(false);

  // starší APK bez pluginu Aktivita (web přišel přes OTA): karta se jen neukáže
  const nacti = React.useCallback(() => void Aktivita.stav().then(setStav, () => setStav(null)), []);
  React.useEffect(() => {
    nacti();
    // po návratu z Nastavení Androidu (povolení přístupu) ukázat nový stav
    const priNavratu = () => document.visibilityState === "visible" && nacti();
    document.addEventListener("visibilitychange", priNavratu);
    return () => document.removeEventListener("visibilitychange", priNavratu);
  }, [nacti]);

  const prihlasit = async () => {
    const email = await prihlasenJako();
    if (!email) return;
    setPrace(true);
    setZprava("");
    try {
      await Aktivita.prihlasit({ email, heslo });
      setHeslo("");
      poOdeslani();
    } catch (e) {
      setZprava(`Nepovedlo se: ${e instanceof Error ? e.message : e}`);
    }
    setPrace(false);
    nacti();
  };

  const odeslat = async () => {
    setPrace(true);
    await Aktivita.odeslat();
    setPrace(false);
    nacti();
    poOdeslani();
  };

  if (!stav) return null;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Tento telefon</CardTitle>
        <CardDescription>
          Sbírá, které aplikace máš v popředí, a názvy přehrávaných videí. Odesílá každých 15 minut i na pozadí.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-2 text-sm">
        {!stav.vyuziti ? (
          <Button variant="brand" className="h-11" onClick={() => void Aktivita.povolitVyuziti()}>
            Povolit přístup k využití aplikací
          </Button>
        ) : null}
        {!stav.oznameni ? (
          <Button variant="outline" className="h-11" onClick={() => void Aktivita.povolitOznameni()}>
            Povolit čtení oznámení (názvy videí)
          </Button>
        ) : null}
        {!stav.prihlasen ? (
          <form
            className="flex flex-col gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void prihlasit();
            }}
          >
            <p className="text-muted-foreground">
              Odesílání na pozadí má vlastní přihlášení. Stačí jednou zadat heslo k účtu, se kterým jsi přihlášený.
            </p>
            <Field label="Heslo" htmlFor="aktivita-heslo">
              <Input id="aktivita-heslo" type="password" autoComplete="current-password" value={heslo} onChange={(e) => setHeslo(e.target.value)} />
            </Field>
            <Button type="submit" variant="brand" className="h-11" disabled={prace || !heslo}>
              Zapnout odesílání z telefonu
            </Button>
          </form>
        ) : (
          <div className="flex items-center gap-2">
            <p className="flex-1 text-muted-foreground">
              {stav.posledni ? `Odesláno v ${new Date(stav.posledni).toLocaleTimeString("cs-CZ", { hour: "2-digit", minute: "2-digit" })}` : "Zatím nic neodešlo"}
            </p>
            <Button variant="outline" className="h-11" disabled={prace} onClick={() => void odeslat()}>
              <RefreshCw className={cn(prace && "animate-spin")} /> Odeslat teď
            </Button>
          </div>
        )}
        {stav.chyba ? <p className="text-destructive">{stav.chyba}</p> : null}
        {zprava ? <p className="text-destructive">{zprava}</p> : null}
      </CardContent>
    </Card>
  );
}

function Seznam({ polozky, barva }: { polozky: [string, number][]; barva?: (k: string) => string }) {
  if (polozky.length === 0) return <p className="text-sm text-muted-foreground">nic</p>;
  const max = polozky[0][1];
  return (
    <ul className="flex flex-col gap-1.5 text-sm">
      {polozky.map(([k, s]) => (
        <li key={k} className="flex flex-col gap-0.5">
          <div className="flex gap-2">
            <span className="min-w-0 flex-1 break-words">{k}</span>
            <span className="tabular shrink-0 text-muted-foreground">{delka(s)}</span>
          </div>
          <div className="h-1.5 rounded-full bg-muted">
            <div className="h-full rounded-full" style={{ width: `${(s / max) * 100}%`, background: barva?.(k) ?? "var(--brand)" }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

/** YouTube videa seskupená podle kategorie; AI zpřesní kategorie a pamatuje si je. */
function YoutubeCard({ videa }: { videa: [string, number][] }) {
  const [ai, setAi] = React.useState(nactiKategorieAi);
  const [prace, setPrace] = React.useState(false);
  const [zprava, setZprava] = React.useState("");

  const skupiny = new Map<string, [string, number][]>();
  for (const v of videa) {
    const k = kategorieVideaS(v[0], ai);
    skupiny.set(k, [...(skupiny.get(k) ?? []), v]);
  }
  const serazene = [...skupiny].sort((a, b) => b[1].reduce((s, x) => s + x[1], 0) - a[1].reduce((s, x) => s + x[1], 0));

  const roztridit = async () => {
    setPrace(true);
    setZprava("");
    try {
      const n = await roztridVideaAi(videa.map(([t]) => t));
      setAi(nactiKategorieAi());
      setZprava(n ? `AI zařadila ${n} videí.` : "Všechna videa už jsou zařazená.");
    } catch (e) {
      setZprava(e instanceof Error ? e.message : String(e));
    }
    setPrace(false);
  };

  return (
    <Card>
      <CardHeader className="flex-row items-center gap-2">
        <CardTitle className="flex-1">YouTube</CardTitle>
        {videa.length ? (
          <Button variant="outline" size="sm" className="h-9" disabled={prace} onClick={() => void roztridit()}>
            <Sparkles /> {prace ? "Třídím…" : "Roztřídit AI"}
          </Button>
        ) : null}
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm">
        {zprava ? <p className="text-muted-foreground">{zprava}</p> : null}
        {videa.length === 0 ? <p className="text-muted-foreground">nic</p> : null}
        {serazene.map(([k, vv]) => (
          <div key={k} className="flex flex-col gap-1">
            <p className="font-medium">
              {k} <span className="tabular font-normal text-muted-foreground">· {delka(vv.reduce((s, x) => s + x[1], 0))}</span>
            </p>
            <ul className="flex flex-col gap-0.5 pl-3">
              {vv.map(([t, s]) => (
                <li key={t} className="flex gap-2">
                  <span className="min-w-0 flex-1 break-words">{t}</span>
                  <span className="tabular shrink-0 text-muted-foreground">{delka(s)}</span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

function Osa({ radky, od }: { radky: Radek[]; od: Date }) {
  const { zarizeni } = souhrn(radky);
  const pulnoc = od.getTime();
  const DEN = 86_400_000;
  if (zarizeni.size === 0) return <p className="text-sm text-muted-foreground">Pro tento den nejsou žádná data.</p>;
  return (
    <section className="flex flex-col gap-1">
      {[...zarizeni].map(([z, rr]) => (
        <div key={z} className="flex flex-col gap-1">
          <span className="text-sm font-medium">{z}</span>
          <div className="relative h-7 overflow-hidden rounded-md bg-muted" role="img" aria-label={`Časová osa ${z}`}>
            {rr.map((r) => {
              const l = ((Date.parse(r.start) - pulnoc) / DEN) * 100;
              const w = Math.min(100 - l, ((Date.parse(r.konec) - Date.parse(r.start)) / DEN) * 100);
              return (
                <span
                  key={r.start + r.app}
                  className="absolute inset-y-0 min-w-0.5"
                  style={{ left: `${l}%`, width: `${w}%`, background: BARVA[kategorie(r)] }}
                  title={`${cas(r.start)}–${cas(r.konec)} ${nazev(r)} ${r.titulek}`}
                />
              );
            })}
          </div>
        </div>
      ))}
      <div className="tabular flex justify-between text-[11px] text-muted-foreground">
        {[0, 3, 6, 9, 12, 15, 18, 21, 24].map((h) => (
          <span key={h}>{h}</span>
        ))}
      </div>
    </section>
  );
}

function Tyden({ radky, od }: { radky: Radek[]; od: Date }) {
  const dny = poDnech(radky);
  const souctyDnu = [...Array(7)].map((_, i) => {
    const d = new Date(od);
    d.setDate(d.getDate() + i);
    const m = dny.get(denIso(d)) ?? new Map<Kategorie, number>();
    return { d, m, celkem: [...m.values()].reduce((a, b) => a + b, 0) };
  });
  const max = Math.max(1, ...souctyDnu.map((x) => x.celkem));
  return (
    <ul className="flex flex-col gap-2">
      {souctyDnu.map(({ d, m, celkem }) => (
        <li key={d.toISOString()} className="flex flex-col gap-1">
          <div className="flex text-sm">
            <span className="flex-1 capitalize">{d.toLocaleDateString("cs-CZ", { weekday: "long", day: "numeric", month: "numeric" })}</span>
            <span className="tabular text-muted-foreground">{celkem ? delka(celkem) : "–"}</span>
          </div>
          <div className="flex h-4 overflow-hidden rounded-md bg-muted" style={{ width: `${Math.max(2, (celkem / max) * 100)}%` }}>
            {KATEGORIE.filter((k) => m.get(k)).map((k) => (
              <span key={k} style={{ width: `${(m.get(k)! / celkem) * 100}%`, background: BARVA[k] }} title={`${k}: ${delka(m.get(k)!)}`} />
            ))}
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Časová osa všech zařízení (PC přes BIG_brother/tracker.py, telefony přes plugin Aktivita). */
export function AktivitaView({ doNastaveni }: { doNastaveni: () => void }) {
  const [den, setDen] = React.useState(() => denIso(new Date()));
  const [tyden, setTyden] = React.useState(false);
  const [radky, setRadky] = React.useState<Radek[]>([]);
  const [chyba, setChyba] = React.useState("");
  const [prihlasen, setPrihlasen] = React.useState<boolean | null>(null);
  const [native, setNative] = React.useState(false);
  const [od, doo] = tyden ? rozsahTydne(den) : rozsahDne(den);
  const odIso = od.toISOString(), doIso = doo.toISOString();

  const nacti = React.useCallback(async () => {
    const ok = !!(await klient().auth.getSession()).data.session;
    setPrihlasen(ok);
    if (!ok) return;
    try {
      setRadky(await nactiObdobi(new Date(odIso), new Date(doIso)));
      setChyba("");
    } catch (e) {
      setChyba(e instanceof Error ? e.message : String(e));
    }
  }, [odIso, doIso]);

  React.useEffect(() => {
    setNative(isNative());
    void nacti();
    // obnovovat jen pohled, do kterého ještě přibývají data
    const t = setInterval(() => Date.now() < Date.parse(doIso) && void nacti(), 60_000);
    return () => clearInterval(t);
  }, [nacti, doIso]);

  const posun = (o: number) => {
    const d = new Date(`${den}T12:00`);
    d.setDate(d.getDate() + o * (tyden ? 7 : 1));
    setDen(denIso(d));
  };

  if (prihlasen === false) {
    return (
      <div className="flex flex-col items-center gap-3 px-4 py-10 text-center">
        <p className="text-sm text-muted-foreground">Aktivita z PC a telefonu je v databázi, nejdřív se přihlas v Nastavení.</p>
        <Button variant="brand" className="h-11" onClick={doNastaveni}>
          Otevřít Nastavení
        </Button>
      </div>
    );
  }

  const { aplikace, kategorie: kat, videa } = souhrn(radky);
  const barvaKategorie = (k: string) => BARVA[k as Kategorie] ?? BARVA.Ostatní;

  return (
    <div className="flex flex-col gap-4 px-4 py-4">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="flex-1 text-lg font-semibold tracking-tight">Aktivita</h1>
        <div className="flex rounded-md border p-0.5" role="group" aria-label="Období">
          {(["Den", "Týden"] as const).map((n) => {
            const on = (n === "Týden") === tyden;
            return (
              <button
                key={n}
                type="button"
                aria-pressed={on}
                onClick={() => setTyden(n === "Týden")}
                className={cn("h-9 rounded px-3 text-sm", on ? "bg-brand-muted text-brand" : "text-muted-foreground")}
              >
                {n}
              </button>
            );
          })}
        </div>
      </div>
      <div className="flex items-center gap-2">
        <Button variant="ghost" className="size-11" aria-label={tyden ? "Předchozí týden" : "Předchozí den"} onClick={() => posun(-1)}>
          <ChevronLeft className="size-5" />
        </Button>
        <Input type="date" aria-label="Den" className="h-11 flex-1" value={den} onChange={(e) => e.target.value && setDen(e.target.value)} />
        <Button variant="ghost" className="size-11" aria-label={tyden ? "Další týden" : "Další den"} onClick={() => posun(1)}>
          <ChevronRight className="size-5" />
        </Button>
      </div>

      {native ? <TelefonCard poOdeslani={() => void nacti()} /> : null}
      {chyba ? <p className="text-sm text-destructive">{chyba}</p> : null}

      {tyden ? (
        <Card>
          <CardHeader>
            <CardTitle>Týden</CardTitle>
          </CardHeader>
          <CardContent>
            <Tyden radky={radky} od={od} />
          </CardContent>
        </Card>
      ) : (
        <>
          <Osa radky={radky} od={od} />
          {staty(radky).map((s) => (
            <Card key={s.zarizeni}>
              <CardHeader>
                <CardTitle>{s.zarizeni}</CardTitle>
                <CardDescription>
                  {delka(s.celkem)} aktivně · {cas(s.prvni)}–{cas(s.posledni)}
                </CardDescription>
              </CardHeader>
              <CardContent className="grid grid-cols-2 gap-2 text-sm">
                <div>
                  <p className="text-muted-foreground">Nejdelší soustředění</p>
                  <p className="break-words">
                    {delka(s.nejdelsi.sekundy)} · {s.nejdelsi.nazev}
                  </p>
                </div>
                <div>
                  <p className="text-muted-foreground">Přepnutí aplikací</p>
                  <p className="tabular">
                    {s.prepnuti} ({Math.round(s.prepnuti / Math.max(1, s.celkem / 3600))} za hodinu)
                  </p>
                </div>
              </CardContent>
            </Card>
          ))}
        </>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Kategorie</CardTitle>
        </CardHeader>
        <CardContent>
          <Seznam polozky={kat} barva={barvaKategorie} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Aplikace a weby</CardTitle>
        </CardHeader>
        <CardContent>
          <Seznam polozky={aplikace.slice(0, 25)} barva={(k) => BARVA[kategorie({ app: k.split(" · ")[1] ?? k, titulek: "" })]} />
        </CardContent>
      </Card>

      <YoutubeCard videa={videa} />

      {!tyden ? (
        <Card>
          <CardHeader>
            <CardTitle>Podrobně</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="flex flex-col divide-y text-sm">
              {radky
                .filter((r) => r.druh !== "media")
                .map((r) => (
                  <li key={r.zarizeni + r.start + r.app} className="flex flex-col py-1.5">
                    <span className="tabular text-xs text-muted-foreground">
                      {cas(r.start)}–{cas(r.konec)} · {delka(sekundy(r))} · {r.zarizeni} · {kategorie(r)}
                    </span>
                    <span className={cn("break-words", video(r) && "text-destructive")}>
                      {nazev(r)}
                      {r.titulek ? ` – ${r.titulek}` : ""}
                    </span>
                  </li>
                ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}

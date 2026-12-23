"use client";

import * as React from "react";
import { Activity, ChevronLeft, ChevronRight, RefreshCw, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Prazdno, Prepinac, PrihlasSe } from "@/components/ui/casti";
import { Field, Input } from "@/components/ui/input";
import {
  Aktivita,
  delka,
  denIso,
  hodnotitel,
  nactiObdobi,
  poDnech,
  poHodinach,
  rozsahDne,
  rozsahTydne,
  sekundy,
  skore,
  souhrn,
  staty,
  type AiMapa,
  type Radek,
  type StavTelefonu,
} from "@/lib/aktivita";
import { kategorieVideaS, maAiKlic, nactiKategorieAi, roztridVideaAi } from "@/lib/aktivita-ai";
import { kategorie, KVALITA_VIDEA, KVALITY, nazev, type Kategorie, type Kvalita } from "@/lib/aktivita-kategorie";
import { isNative } from "@/lib/native";
import { cesky, klient, prihlasenJako } from "@/lib/supabase";
import { useDnes } from "@/lib/use-dnes";
import { cn } from "@/lib/utils";

const cas = (iso: string | number) => new Date(iso).toLocaleTimeString("cs-CZ", { hour: "2-digit", minute: "2-digit" });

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

const BARVA_KV: Record<Kvalita, string> = {
  Kvalitní: "var(--kv-kvalitni)",
  Hudba: "var(--kv-hudba)",
  Neutrální: "var(--kv-neutralni)",
  Waste: "var(--kv-waste)",
};
const POPIS_KV: Record<Kvalita, string> = {
  Kvalitní: "Kvalitní",
  Hudba: "Hudba",
  Neutrální: "Neutrální",
  Waste: "Waste of time",
};

const celkem = (m: Map<unknown, number>) => [...m.values()].reduce((a, b) => a + b, 0);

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
    setZprava("");
    try {
      await Aktivita.odeslat();
      poOdeslani();
    } catch (e) {
      setZprava(`Nepovedlo se: ${e instanceof Error ? e.message : e}`);
    }
    setPrace(false);
    nacti();
  };

  if (!stav) return null;
  // vše povoleno a přihlášeno: stačí nenápadný řádek, ať nezabírá místo
  if (stav.prihlasen && stav.vyuziti && stav.oznameni && !stav.chyba && !zprava) {
    return (
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <span className="flex-1">
          Telefon: {stav.posledni ? `odesláno v ${cas(stav.posledni)}` : "zatím nic neodešlo"}
        </span>
        <Button variant="ghost" className="h-11" disabled={prace} onClick={() => void odeslat()}>
          <RefreshCw className={cn(prace && "animate-spin")} /> Odeslat teď
        </Button>
      </div>
    );
  }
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
            <p className="flex-1 text-muted-foreground">{stav.posledni ? `Odesláno v ${cas(stav.posledni)}` : "Zatím nic neodešlo"}</p>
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

function Tecka({ barva }: { barva: string }) {
  return <span aria-hidden className="inline-block size-2.5 shrink-0 rounded-full" style={{ background: barva }} />;
}

function KvalitaStitek({ k }: { k: Kvalita }) {
  return (
    <span className="inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium">
      <Tecka barva={BARVA_KV[k]} />
      {POPIS_KV[k]}
    </span>
  );
}

/** Vodorovný skládaný pruh hodnocení; mezery mezi díly oddělují barvy i bez rozlišení barev. */
function Pruh({ kvalita, vyska = "h-3" }: { kvalita: Map<Kvalita, number>; vyska?: string }) {
  const c = celkem(kvalita);
  if (!c) return <div className={cn("rounded-full bg-muted", vyska)} />;
  return (
    <div className={cn("flex gap-0.5 overflow-hidden rounded-full", vyska)} role="img" aria-label={KVALITY.filter((k) => kvalita.get(k)).map((k) => `${POPIS_KV[k]} ${delka(Math.round(kvalita.get(k)!))}`).join(", ")}>
      {KVALITY.filter((k) => kvalita.get(k)).map((k) => (
        <span key={k} style={{ width: `${(kvalita.get(k)! / c) * 100}%`, background: BARVA_KV[k] }} title={`${POPIS_KV[k]}: ${delka(Math.round(kvalita.get(k)!))}`} />
      ))}
    </div>
  );
}

function Legenda({ kvalita }: { kvalita: Map<Kvalita, number> }) {
  const c = celkem(kvalita);
  return (
    <ul className="grid gap-x-6 gap-y-1.5 text-sm sm:grid-cols-2">
      {KVALITY.map((k) => {
        const s = kvalita.get(k) ?? 0;
        return (
          <li key={k} className="flex items-center gap-2">
            <Tecka barva={BARVA_KV[k]} />
            <span className="flex-1">{POPIS_KV[k]}</span>
            <span className="tabular text-muted-foreground">
              {s ? `${delka(Math.round(s))} · ${Math.round((s / c) * 100)} %` : "–"}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function verdikt(sk: number | null) {
  if (sk === null) return "Zatím není co hodnotit";
  if (sk >= 70) return "Kvalitně strávený čas";
  if (sk >= 40) return "Napůl užitečné, napůl waste";
  return "Hodně waste of time";
}

/** Co nejvíc táhlo do kvalitního a co do waste: videa jako ▶ název, jinak aplikace / web. */
function nejvic(radky: Radek[], ai: AiMapa) {
  const hodnot = hodnotitel(radky, ai);
  const out = new Map<Kvalita, Map<string, number>>();
  for (const r of radky) {
    if (r.druh === "media") continue;
    const { kvalita: k, video: v } = hodnot(r);
    const nazevPolozky = v ? `▶ ${v}` : nazev(r);
    const m = out.get(k) ?? new Map<string, number>();
    m.set(nazevPolozky, (m.get(nazevPolozky) ?? 0) + sekundy(r));
    out.set(k, m);
  }
  const top = (k: Kvalita) => [...(out.get(k) ?? [])].sort((a, b) => b[1] - a[1]).slice(0, 3);
  return { kvalitni: top("Kvalitní"), waste: top("Waste") };
}

function SkoreCard({ radky, ai, tyden }: { radky: Radek[]; ai: AiMapa; tyden: boolean }) {
  const { kvalita } = souhrn(radky, ai);
  const sk = skore(kvalita);
  const { kvalitni, waste } = nejvic(radky, ai);
  const barva = sk === null ? "var(--muted-foreground)" : sk >= 70 ? BARVA_KV.Kvalitní : sk >= 40 ? BARVA_KV.Neutrální : BARVA_KV.Waste;
  return (
    <Card>
      <CardContent className="flex flex-col gap-4 p-4">
        <div className="flex items-end gap-4">
          <div className="flex flex-col">
            <span className="text-xs text-muted-foreground">{tyden ? "Skóre týdne" : "Skóre dne"}</span>
            <span className="tabular text-5xl font-semibold leading-none tracking-tight">
              {sk ?? "–"}
              <span className="text-2xl text-muted-foreground">{sk === null ? "" : " %"}</span>
            </span>
          </div>
          <div className="flex min-w-0 flex-1 flex-col items-end gap-1 pb-1 text-right">
            <span className="flex items-center gap-1.5 text-sm font-medium">
              <Tecka barva={barva} />
              {verdikt(sk)}
            </span>
            <span className="tabular text-xs text-muted-foreground">{delka(Math.round(celkem(kvalita)))} aktivně celkem</span>
          </div>
        </div>
        <Pruh kvalita={kvalita} vyska="h-4" />
        <Legenda kvalita={kvalita} />
        <p className="text-xs text-muted-foreground">Skóre = podíl kvalitního času z kvalitního + waste. Hudba a neutrální se nepočítají.</p>
        {kvalitni.length || waste.length ? (
          <div className="grid gap-3 sm:grid-cols-2">
            {(
              [
                ["Nejvíc kvalitního", kvalitni, "Kvalitní"],
                ["Nejvíc waste", waste, "Waste"],
              ] as const
            ).map(([nadpis, polozky, k]) =>
              polozky.length ? (
                <div key={nadpis} className="flex min-w-0 flex-col gap-1 text-sm">
                  <p className="flex items-center gap-1.5 font-medium">
                    <Tecka barva={BARVA_KV[k]} /> {nadpis}
                  </p>
                  {polozky.map(([n, s]) => (
                    <p key={n} className="flex gap-2 pl-4">
                      <span className="min-w-0 flex-1 truncate" title={n}>
                        {n}
                      </span>
                      <span className="tabular shrink-0 text-muted-foreground">{delka(s)}</span>
                    </p>
                  ))}
                </div>
              ) : null,
            )}
          </div>
        ) : null}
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

/** YouTube: podíl kvality, videa po kategoriích. S Gemini klíčem se nová videa zařadí sama. */
function YoutubeCard({ videa, ai, setAi }: { videa: [string, number][]; ai: AiMapa; setAi: (a: AiMapa) => void }) {
  const [prace, setPrace] = React.useState(false);
  const [zprava, setZprava] = React.useState("");
  const [otevrene, setOtevrene] = React.useState<Set<string>>(new Set());

  const roztridit = React.useCallback(
    async (tise: boolean) => {
      setPrace(true);
      if (!tise) setZprava("");
      try {
        const n = await roztridVideaAi(videa.map(([t]) => t));
        setAi(nactiKategorieAi());
        if (!tise) setZprava(n ? `AI zařadila ${n} videí.` : "Všechna videa už jsou zařazená.");
      } catch (e) {
        if (!tise) setZprava(e instanceof Error ? e.message : String(e));
      }
      setPrace(false);
    },
    [videa, setAi],
  );

  // každý název zkusit automaticky jen jednou, ať chybný klíč nebo nejasná odpověď neposílá dotazy dokola
  const zkousene = React.useRef(new Set<string>());
  React.useEffect(() => {
    const nove = videa.map(([t]) => t).filter((t) => !(t in ai) && !zkousene.current.has(t));
    if (!nove.length || !maAiKlic()) return;
    nove.forEach((t) => zkousene.current.add(t));
    void roztridit(true);
  }, [videa, ai, roztridit]);

  const skupiny = new Map<string, [string, number][]>();
  const kvalita = new Map<Kvalita, number>();
  for (const v of videa) {
    const k = kategorieVideaS(v[0], ai);
    skupiny.set(k, [...(skupiny.get(k) ?? []), v]);
    kvalita.set(KVALITA_VIDEA[k], (kvalita.get(KVALITA_VIDEA[k]) ?? 0) + v[1]);
  }
  const soucet = (vv: [string, number][]) => vv.reduce((s, x) => s + x[1], 0);
  const serazene = [...skupiny].sort((a, b) => soucet(b[1]) - soucet(a[1]));
  const max = Math.max(1, ...serazene.map(([, vv]) => soucet(vv)));

  return (
    <Card>
      <CardHeader className="flex-row items-center gap-2">
        <div className="flex flex-1 flex-col gap-1">
          <CardTitle>YouTube</CardTitle>
          <CardDescription className="tabular">
            {videa.length ? `${videa.length} videí · ${delka(soucet(videa))}` : "Žádná videa"}
          </CardDescription>
        </div>
        {videa.length ? (
          <Button variant="outline" size="sm" className="h-11" disabled={prace} onClick={() => void roztridit(false)}>
            <Sparkles className={cn(prace && "animate-pulse")} /> {prace ? "Třídím…" : "Roztřídit AI"}
          </Button>
        ) : null}
      </CardHeader>
      <CardContent className="flex flex-col gap-4 text-sm">
        {zprava ? <p className="text-muted-foreground">{zprava}</p> : null}
        {videa.length ? (
          <>
            <Pruh kvalita={kvalita} />
            <Legenda kvalita={kvalita} />
          </>
        ) : null}
        {serazene.map(([k, vv]) => {
          const kv = KVALITA_VIDEA[k as keyof typeof KVALITA_VIDEA];
          const vse = otevrene.has(k);
          return (
            <div key={k} className="flex flex-col gap-1.5">
              <div className="flex items-center gap-2">
                <span className="font-medium">{k}</span>
                {kv !== k ? <KvalitaStitek k={kv} /> : null}
                <span className="tabular ml-auto text-muted-foreground">{delka(soucet(vv))}</span>
              </div>
              <div className="h-1.5 rounded-full bg-muted">
                <div className="h-full rounded-full" style={{ width: `${(soucet(vv) / max) * 100}%`, background: BARVA_KV[kv] }} />
              </div>
              <ul className="flex flex-col gap-0.5 pl-3">
                {(vse ? vv : vv.slice(0, 4)).map(([t, s]) => (
                  <li key={t} className="flex gap-2">
                    <span className="min-w-0 flex-1 break-words">{t}</span>
                    <span className="tabular shrink-0 text-muted-foreground">{delka(s)}</span>
                  </li>
                ))}
              </ul>
              {vv.length > 4 ? (
                <button
                  type="button"
                  className="h-9 self-start pl-3 text-xs text-brand"
                  onClick={() => setOtevrene((o) => new Set(vse ? [...o].filter((x) => x !== k) : [...o, k]))}
                >
                  {vse ? "Méně" : `+ ${vv.length - 4} dalších`}
                </button>
              ) : null}
            </div>
          );
        })}
        {videa.length && !maAiKlic() ? (
          <p className="text-xs text-muted-foreground">
            Kategorie jsou odhad podle názvu. S Gemini klíčem (Nastavení → Gemini AI) se videa zařadí přesněji a sama.
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}

type Barveni = "kvalita" | "kategorie";

/** Časová osa po zařízeních, oříznutá na hodiny, kdy se něco dělo; klepnutí ukáže detail úseku. */
function Osa({ radky, od, ai, barveni }: { radky: Radek[]; od: Date; ai: AiMapa; barveni: Barveni }) {
  const [vybranyKlic, setVybrany] = React.useState<string | null>(null);
  const klicUseku = (r: Radek) => `${r.zarizeni} ${r.start} ${r.app}`;
  const vybrany = radky.find((r) => r.druh !== "media" && klicUseku(r) === vybranyKlic) ?? null;
  const { zarizeni } = souhrn(radky);
  const hodnot = hodnotitel(radky, ai);
  if (zarizeni.size === 0) return <p className="text-sm text-muted-foreground">Pro tento den nejsou žádná data.</p>;

  const H = 3_600_000, pulnoc = od.getTime();
  const okna = radky.filter((r) => r.druh !== "media");
  let odH = Math.floor((Math.min(...okna.map((r) => Date.parse(r.start))) - pulnoc) / H);
  let doH = Math.ceil((Math.max(...okna.map((r) => Date.parse(r.konec))) - pulnoc) / H);
  odH = Math.max(0, odH);
  doH = Math.min(24, Math.max(doH, odH + 4));
  const rozsah = (doH - odH) * H, zacatek = pulnoc + odH * H;
  const krok = doH - odH > 12 ? 3 : doH - odH > 6 ? 2 : 1;
  const ticky = [...Array(Math.floor((doH - odH) / krok) + 1)].map((_, i) => odH + i * krok);
  const barva = (r: Radek) => (barveni === "kvalita" ? BARVA_KV[hodnot(r).kvalita] : BARVA[hodnot(r).kategorie]);
  const detail = vybrany ? hodnot(vybrany) : null;

  return (
    <section className="flex flex-col gap-2">
      {[...zarizeni].map(([z, rr]) => (
        <div key={z} className="flex flex-col gap-1">
          <span className="text-xs font-medium text-muted-foreground">{z}</span>
          <div className="relative h-9 overflow-hidden rounded-md bg-muted" role="img" aria-label={`Časová osa ${z}`}>
            {ticky.slice(1, -1).map((h) => (
              <span key={h} className="absolute inset-y-0 w-px bg-border" style={{ left: `${((h - odH) / (doH - odH)) * 100}%` }} />
            ))}
            {rr.map((r) => {
              const l = ((Date.parse(r.start) - zacatek) / rozsah) * 100;
              const w = Math.min(100 - l, ((Date.parse(r.konec) - Date.parse(r.start)) / rozsah) * 100);
              return (
                <button
                  type="button"
                  key={r.start + r.app}
                  aria-label={`${cas(r.start)}–${cas(r.konec)} ${nazev(r)}`}
                  className={cn("absolute inset-y-0 min-w-0.5", vybrany === r && "ring-2 ring-foreground ring-inset")}
                  style={{ left: `${l}%`, width: `${w}%`, background: barva(r) }}
                  title={`${cas(r.start)}–${cas(r.konec)} ${nazev(r)} ${r.titulek}`}
                  onClick={() => setVybrany(vybrany === r ? null : klicUseku(r))}
                />
              );
            })}
          </div>
        </div>
      ))}
      <div className="tabular relative h-4 text-[11px] text-muted-foreground">
        {ticky.map((h, i) => (
          <span
            key={h}
            className={cn("absolute", i === 0 ? "" : i === ticky.length - 1 ? "-translate-x-full" : "-translate-x-1/2")}
            style={{ left: `${((h - odH) / (doH - odH)) * 100}%` }}
          >
            {h}:00
          </span>
        ))}
      </div>
      {vybrany && detail ? (
        <div className="flex flex-col gap-1 rounded-xl bg-muted p-3 text-sm">
          <div className="flex items-center gap-2">
            <span className="tabular text-xs text-muted-foreground">
              {cas(vybrany.start)}–{cas(vybrany.konec)} · {delka(sekundy(vybrany))} · {vybrany.zarizeni} · {detail.kategorie}
            </span>
            <span className="ml-auto">
              <KvalitaStitek k={detail.kvalita} />
            </span>
          </div>
          <span className="break-words font-medium">{detail.video ? `▶ ${detail.video}` : nazev(vybrany)}</span>
          {vybrany.titulek && !detail.video ? <span className="break-words text-muted-foreground">{vybrany.titulek}</span> : null}
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">Klepni na úsek pro detail.</p>
      )}
    </section>
  );
}

/** Kolik minut v každé hodině a jak kvalitních. */
function Hodiny({ radky, od, ai }: { radky: Radek[]; od: Date; ai: AiMapa }) {
  const hodiny = poHodinach(radky, od, ai);
  const max = Math.max(60, ...hodiny.map((m) => celkem(m) / 60));
  return (
    <div className="flex flex-col gap-1">
      <div className="flex h-28 items-end gap-0.5" role="img" aria-label="Aktivní minuty po hodinách">
        {hodiny.map((m, h) => {
          const c = celkem(m);
          return (
            <div
              key={h}
              className="flex h-full flex-1 flex-col-reverse gap-px"
              title={`${h}:00 – ${Math.round(c / 60)} min${c ? ": " + KVALITY.filter((k) => m.get(k)).map((k) => `${POPIS_KV[k]} ${Math.round(m.get(k)! / 60)} min`).join(", ") : ""}`}
            >
              {c === 0 ? <span className="h-0.5 rounded-full bg-muted" /> : null}
              {KVALITY.filter((k) => m.get(k)).map((k, i, pole) => (
                <span
                  key={k}
                  className={cn(i === pole.length - 1 && "rounded-t-[3px]")}
                  style={{ height: `${(m.get(k)! / 60 / max) * 100}%`, background: BARVA_KV[k] }}
                />
              ))}
            </div>
          );
        })}
      </div>
      <div className="tabular flex text-[11px] text-muted-foreground">
        {hodiny.map((_, h) => (
          <span key={h} className="flex-1 text-center">
            {h % 3 === 0 ? h : ""}
          </span>
        ))}
      </div>
    </div>
  );
}

function Tyden({ radky, od, ai }: { radky: Radek[]; od: Date; ai: AiMapa }) {
  const dny = poDnech(radky, ai);
  const souctyDnu = [...Array(7)].map((_, i) => {
    const d = new Date(od);
    d.setDate(d.getDate() + i);
    const m = dny.get(denIso(d)) ?? new Map<Kvalita, number>();
    return { d, m, c: celkem(m) };
  });
  const max = Math.max(1, ...souctyDnu.map((x) => x.c));
  return (
    <ul className="flex flex-col gap-3">
      {souctyDnu.map(({ d, m, c }) => {
        const sk = skore(m);
        return (
          <li key={d.toISOString()} className="flex flex-col gap-1">
            <div className="flex gap-2 text-sm">
              <span className="flex-1 capitalize">{d.toLocaleDateString("cs-CZ", { weekday: "short", day: "numeric", month: "numeric" })}</span>
              <span className="tabular text-muted-foreground">{c ? delka(c) : "–"}</span>
              <span className="tabular w-12 text-right font-medium">{sk === null ? "" : `${sk} %`}</span>
            </div>
            <div style={{ width: `${Math.max(2, (c / max) * 100)}%` }}>
              <Pruh kvalita={m} />
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/** Časová osa všech zařízení (PC přes BIG_brother/tracker.py, telefony přes plugin Aktivita). */
export function AktivitaView({ doNastaveni }: { doNastaveni: () => void }) {
  const [den, setDen] = React.useState(() => denIso(new Date()));
  const dnesni = useDnes((novy, stary) => den === stary && setDen(novy));
  const [obdobi, setObdobi] = React.useState<"den" | "týden">("den");
  const [barveni, setBarveni] = React.useState<Barveni>("kvalita");
  const [data, setData] = React.useState<{ klic: string; radky: Radek[] } | null>(null);
  const [ai, setAi] = React.useState<AiMapa>({});
  const [chyba, setChyba] = React.useState("");
  const [prihlasen, setPrihlasen] = React.useState<boolean | null>(null);
  const [native, setNative] = React.useState(false);
  const tyden = obdobi === "týden";
  const [od, doo] = tyden ? rozsahTydne(den) : rozsahDne(den);
  const odIso = od.toISOString(), doIso = doo.toISOString();
  // Data nesou období, pro které se načetla: při listování nesmí pod novým dnem svítit starý (ani když pomalejší odpověď přijde později).
  const klic = `${odIso} ${doIso}`;
  const chtene = React.useRef(klic);
  chtene.current = klic;
  const nacteno = data?.klic === klic;
  const radky = nacteno ? data.radky : [];

  const nacti = React.useCallback(async () => {
    const ok = !!(await klient().auth.getSession()).data.session;
    setPrihlasen(ok);
    if (!ok) return;
    try {
      const nove = await nactiObdobi(new Date(odIso), new Date(doIso));
      if (chtene.current !== klic) return;
      setData({ klic, radky: nove });
      setChyba("");
    } catch (e) {
      if (chtene.current === klic) setChyba(`Nenačetlo se: ${cesky(e instanceof Error ? e.message : String(e))}`);
    }
  }, [odIso, doIso, klic]);

  React.useEffect(() => {
    setNative(isNative());
    setAi(nactiKategorieAi());
    setChyba("");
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

  if (prihlasen === false) return <PrihlasSe icon={Activity} co="Aktivita z PC a telefonu je v databázi." doNastaveni={doNastaveni} />;

  const { aplikace, kategorie: kat, videa } = souhrn(radky, ai);
  const barvaKategorie = (k: string) => BARVA[k as Kategorie] ?? BARVA.Ostatní;
  const dnes = den === dnesni;

  return (
    <div className="flex flex-col gap-3 px-4 pb-4">
      <Prepinac hodnoty={["den", "týden"] as const} hodnota={obdobi} nastav={setObdobi} popis="Období" />
      <div className="flex items-center gap-1">
        <Button variant="ghost" className="-ml-2 size-11" aria-label={tyden ? "Předchozí týden" : "Předchozí den"} onClick={() => posun(-1)}>
          <ChevronLeft className="size-5" />
        </Button>
        <Input type="date" aria-label="Den" className="h-11 flex-1 bg-card text-base" value={den} onChange={(e) => e.target.value && setDen(e.target.value)} />
        <Button variant="ghost" className="size-11" aria-label={tyden ? "Další týden" : "Další den"} onClick={() => posun(1)}>
          <ChevronRight className="size-5" />
        </Button>
        {!dnes ? (
          <Button variant="ghost" className="h-11 px-3 text-brand" onClick={() => setDen(dnesni)}>
            Dnes
          </Button>
        ) : null}
      </div>

      {native ? <TelefonCard poOdeslani={() => void nacti()} /> : null}
      {chyba ? <p role="alert" className="px-1 text-sm text-destructive">{chyba}</p> : null}

      {!nacteno ? (
        chyba ? null : <p className="px-1 py-10 text-center text-sm text-muted-foreground">Načítám…</p>
      ) : radky.length === 0 ? (
        <Prazdno icon={Activity} nadpis={tyden ? "Žádná data za tenhle týden" : "Žádná data za tenhle den"} />
      ) : (
        <>
      <SkoreCard radky={radky} ai={ai} tyden={tyden} />

      {tyden ? (
        <Card>
          <CardHeader>
            <CardTitle>Po dnech</CardTitle>
            <CardDescription>Aktivní čas a skóre každého dne.</CardDescription>
          </CardHeader>
          <CardContent>
            <Tyden radky={radky} od={od} ai={ai} />
          </CardContent>
        </Card>
      ) : (
        <>
          <Card>
            <CardHeader className="flex-row items-center gap-2">
              <CardTitle className="flex-1">Časová osa</CardTitle>
              <Prepinac hodnoty={["kvalita", "kategorie"] as const} hodnota={barveni} nastav={setBarveni} popis="Barvit podle" />
            </CardHeader>
            <CardContent>
              <Osa key={klic} radky={radky} od={od} ai={ai} barveni={barveni} />
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Po hodinách</CardTitle>
              <CardDescription>Aktivní minuty v každé hodině, všechna zařízení dohromady.</CardDescription>
            </CardHeader>
            <CardContent>
              <Hodiny radky={radky} od={od} ai={ai} />
            </CardContent>
          </Card>
          {staty(radky).length ? (
            <Card>
              <CardHeader>
                <CardTitle>Zařízení</CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col divide-y text-sm">
                {staty(radky).map((s) => (
                  <div key={s.zarizeni} className="grid grid-cols-2 gap-x-3 gap-y-1 py-2 first:pt-0 last:pb-0">
                    <p className="col-span-2 flex gap-2 font-medium">
                      <span className="flex-1">{s.zarizeni}</span>
                      <span className="tabular font-normal text-muted-foreground">
                        {delka(s.celkem)} · {cas(s.prvni)}–{cas(s.posledni)}
                      </span>
                    </p>
                    <p className="min-w-0">
                      <span className="block text-xs text-muted-foreground">Nejdelší soustředění</span>
                      <span className="block truncate" title={s.nejdelsi.nazev}>
                        {delka(s.nejdelsi.sekundy)} · {s.nejdelsi.nazev}
                      </span>
                    </p>
                    <p>
                      <span className="block text-xs text-muted-foreground">Přepnutí aplikací</span>
                      <span className="tabular">
                        {s.prepnuti} ({Math.round(s.prepnuti / Math.max(1, s.celkem / 3600))}/h)
                      </span>
                    </p>
                  </div>
                ))}
              </CardContent>
            </Card>
          ) : null}
        </>
      )}

      <YoutubeCard videa={videa} ai={ai} setAi={setAi} />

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
          <Seznam polozky={aplikace.slice(0, 15)} barva={(k) => BARVA[kategorie({ app: k.split(" · ")[1] ?? k, titulek: "" })]} />
        </CardContent>
      </Card>

      {!tyden ? (
        <details className="rounded-2xl border bg-card text-card-foreground">
          <summary className="flex h-12 cursor-pointer items-center px-4 text-[15px] font-semibold">Všechny záznamy ({radky.filter((r) => r.druh !== "media").length})</summary>
          <ul className="flex flex-col divide-y px-4 pb-4 text-sm">
            {radky
              .filter((r) => r.druh !== "media")
              .map((r) => (
                <li key={r.zarizeni + r.start + r.app} className="flex flex-col py-1.5">
                  <span className="tabular text-xs text-muted-foreground">
                    {cas(r.start)}–{cas(r.konec)} · {delka(sekundy(r))} · {r.zarizeni} · {kategorie(r)}
                  </span>
                  <span className="break-words">
                    {nazev(r)}
                    {r.titulek ? ` – ${r.titulek}` : ""}
                  </span>
                </li>
              ))}
          </ul>
        </details>
      ) : null}
        </>
      )}
    </div>
  );
}

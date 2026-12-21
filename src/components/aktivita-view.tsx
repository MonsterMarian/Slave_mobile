"use client";

import * as React from "react";
import { ChevronLeft, ChevronRight, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/input";
import { Aktivita, delka, nactiDen, sekundy, souhrn, video, type Radek, type StavTelefonu } from "@/lib/aktivita";
import { isNative } from "@/lib/native";
import { klient, prihlasenJako } from "@/lib/supabase";
import { cn } from "@/lib/utils";

const dnes = () => new Date().toLocaleDateString("sv-SE");
const cas = (iso: string) => new Date(iso).toLocaleTimeString("cs-CZ", { hour: "2-digit", minute: "2-digit" });
const barva = (s: string) => {
  let h = 0;
  for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return `hsl(${h % 360} 65% 55%)`;
};

/** Stav sběru v tomhle telefonu: oprávnění a vlastní přihlášení pro odesílání na pozadí. */
function TelefonCard({ poOdeslani }: { poOdeslani: () => void }) {
  const [stav, setStav] = React.useState<StavTelefonu | null>(null);
  const [heslo, setHeslo] = React.useState("");
  const [zprava, setZprava] = React.useState("");
  const [prace, setPrace] = React.useState(false);

  const nacti = React.useCallback(() => void Aktivita.stav().then(setStav), []);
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

/** Časová osa všech zařízení (PC přes BIG_brother/tracker.py, telefony přes plugin Aktivita) za jeden den. */
export function AktivitaView({ doNastaveni }: { doNastaveni: () => void }) {
  const [den, setDen] = React.useState(dnes);
  const [radky, setRadky] = React.useState<Radek[]>([]);
  const [chyba, setChyba] = React.useState("");
  const [prihlasen, setPrihlasen] = React.useState<boolean | null>(null);
  const [native, setNative] = React.useState(false);

  const nacti = React.useCallback(async () => {
    const ok = !!(await klient().auth.getSession()).data.session;
    setPrihlasen(ok);
    if (!ok) return;
    try {
      setRadky(await nactiDen(den));
      setChyba("");
    } catch (e) {
      setChyba(e instanceof Error ? e.message : String(e));
    }
  }, [den]);

  React.useEffect(() => {
    setNative(isNative());
    void nacti();
    const t = setInterval(() => den === dnes() && void nacti(), 60_000);
    return () => clearInterval(t);
  }, [nacti, den]);

  const posun = (o: number) => {
    const d = new Date(`${den}T12:00`);
    d.setDate(d.getDate() + o);
    setDen(d.toLocaleDateString("sv-SE"));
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

  const { aplikace, videa, zarizeni } = souhrn(radky);
  const pulnoc = new Date(`${den}T00:00`).getTime();
  const DEN = 86_400_000;

  return (
    <div className="flex flex-col gap-4 px-4 py-4">
      <div className="flex items-center gap-2">
        <h1 className="flex-1 text-lg font-semibold tracking-tight">Aktivita</h1>
        <Button variant="ghost" className="size-11" aria-label="Předchozí den" onClick={() => posun(-1)}>
          <ChevronLeft className="size-5" />
        </Button>
        <Input type="date" aria-label="Den" className="h-11 w-auto" value={den} onChange={(e) => e.target.value && setDen(e.target.value)} />
        <Button variant="ghost" className="size-11" aria-label="Další den" onClick={() => posun(1)}>
          <ChevronRight className="size-5" />
        </Button>
      </div>

      {native ? <TelefonCard poOdeslani={() => void nacti()} /> : null}
      {chyba ? <p className="text-sm text-destructive">{chyba}</p> : null}

      <section className="flex flex-col gap-1">
        {zarizeni.size === 0 ? <p className="text-sm text-muted-foreground">Pro tento den nejsou žádná data.</p> : null}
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
                    style={{ left: `${l}%`, width: `${w}%`, background: barva(r.app) }}
                    title={`${cas(r.start)}–${cas(r.konec)} ${r.app} ${r.titulek}`}
                  />
                );
              })}
            </div>
          </div>
        ))}
        {zarizeni.size ? (
          <div className="tabular flex justify-between text-[11px] text-muted-foreground">
            {[0, 3, 6, 9, 12, 15, 18, 21, 24].map((h) => (
              <span key={h}>{h}</span>
            ))}
          </div>
        ) : null}
      </section>

      <Card>
        <CardHeader>
          <CardTitle>Aplikace</CardTitle>
        </CardHeader>
        <CardContent>
          <ul className="flex flex-col gap-1 text-sm">
            {aplikace.slice(0, 25).map(([k, s]) => (
              <li key={k} className="flex gap-2">
                <span className="size-3 shrink-0 translate-y-1 rounded-sm" style={{ background: barva(k.split(" · ")[1]) }} />
                <span className="min-w-0 flex-1 break-words">{k}</span>
                <span className="tabular shrink-0 text-muted-foreground">{delka(s)}</span>
              </li>
            ))}
            {aplikace.length === 0 ? <li className="text-muted-foreground">nic</li> : null}
          </ul>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>YouTube</CardTitle>
        </CardHeader>
        <CardContent>
          <ul className="flex flex-col gap-1 text-sm">
            {videa.map(([v, s]) => (
              <li key={v} className="flex gap-2">
                <span className="min-w-0 flex-1 break-words">{v}</span>
                <span className="tabular shrink-0 text-muted-foreground">{delka(s)}</span>
              </li>
            ))}
            {videa.length === 0 ? <li className="text-muted-foreground">nic</li> : null}
          </ul>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Podrobně</CardTitle>
        </CardHeader>
        <CardContent>
          <ul className="flex flex-col divide-y text-sm">
            {radky.map((r) => (
              <li key={r.zarizeni + r.start + r.app} className="flex flex-col py-1.5">
                <span className="tabular text-xs text-muted-foreground">
                  {cas(r.start)}–{cas(r.konec)} · {delka(sekundy(r))} · {r.zarizeni}
                </span>
                <span className={cn("break-words", video(r) && "text-destructive")}>
                  {r.app}
                  {r.titulek ? ` – ${r.titulek}` : ""}
                </span>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}

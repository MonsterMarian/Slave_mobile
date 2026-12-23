"use client";

import * as React from "react";
import { Check, Globe, Monitor, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Prazdno, PrihlasSe } from "@/components/ui/casti";
import { cesky, klient } from "@/lib/supabase";
import { cn } from "@/lib/utils";

interface Tab {
  titulek: string;
  url: string;
  aktivni: boolean;
}

const web = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "") || url;
  } catch {
    return url;
  }
};

/**
 * Taby z Kiwi: rozšíření S/_ave Taby (Slave/desktop-agent/kiwi-taby) je posílá do `records`
 * (kind slave_taby). Odsud jde tab otevřít v telefonu nebo poslat na PC jako příkaz pro Slave.
 */
export function TabyView({ doNastaveni }: { doNastaveni: () => void }) {
  const [taby, setTaby] = React.useState<Tab[]>([]);
  const [kdy, setKdy] = React.useState("");
  const [chyba, setChyba] = React.useState("");
  const [pripojeno, setPripojeno] = React.useState<boolean | null>(null);
  const [poslano, setPoslano] = React.useState<string | null>(null);

  const nacti = React.useCallback(async () => {
    const sb = klient();
    const prihlasen = !!sb && !!(await sb.auth.getSession()).data.session;
    setPripojeno(prihlasen);
    if (!sb || !prihlasen) return;
    const { data, error } = await sb.from("records").select("data").eq("kind", "slave_taby").not("data", "is", null);
    if (error) return setChyba(`Taby se nenačetly: ${cesky(error.message)}`);
    setChyba("");
    const nej = (data as { data: { taby: Tab[]; kdy: string } }[])
      .map((r) => r.data)
      .sort((a, b) => b.kdy.localeCompare(a.kdy))[0];
    setTaby(nej?.taby ?? []);
    setKdy(nej?.kdy ?? "");
  }, []);

  React.useEffect(() => {
    void nacti();
    const znovu = () => document.visibilityState === "visible" && void nacti();
    document.addEventListener("visibilitychange", znovu);
    return () => document.removeEventListener("visibilitychange", znovu);
  }, [nacti]);

  // klic = url tabu, nebo "vse"; potvrzení na tlačítku zmizí po 3 s
  const prikaz = async (text: string, klic: string) => {
    const sb = klient();
    if (!sb) return;
    const { error } = await sb.from("prikazy").insert({ text });
    if (error) return setChyba(`Neodesláno: ${cesky(error.message)}`);
    setPoslano(klic);
    setTimeout(() => setPoslano((u) => (u === klic ? null : u)), 3000);
  };
  const naPc = (t: Tab) => prikaz(`Otevři na PC tuhle stránku: ${t.url}`, t.url);

  // Sdílet relaci z BN/MW nejde: Android dává každé appce vlastní úložiště a refresh token se při obnově mění, druhá appka by tu první odhlásila.
  if (pripojeno === false) return <PrihlasSe icon={Globe} co="Taby chodí z Kiwi přes databázi." doNastaveni={doNastaveni} />;

  return (
    <div className="flex flex-col gap-3 px-4 pb-4">
      <div className="flex items-center gap-2">
        {taby.length ? (
          <Button variant="brand" className="h-12 flex-1" onClick={() => void prikaz("Otevři mi na PC taby z telefonu.", "vse")}>
            {poslano === "vse" ? <Check /> : <Monitor />} {poslano === "vse" ? "Posláno na PC" : "Otevřít vše na PC"}
          </Button>
        ) : (
          <span className="flex-1" />
        )}
        <Button variant="secondary" className="size-12" aria-label="Načíst znovu" onClick={() => void nacti()}>
          <RefreshCw className="!size-5" />
        </Button>
      </div>
      {chyba ? <p role="alert" className="px-1 text-sm text-destructive">{chyba}</p> : null}
      {kdy ? (
        <p className="tabular px-1 text-xs text-muted-foreground">
          Z Kiwi {new Date(kdy).toLocaleString("cs-CZ", { day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit" })}
        </p>
      ) : null}
      {pripojeno && !taby.length && !chyba ? (
        <Prazdno icon={Globe} nadpis="Zatím žádné taby">
          <p>
            Rozšíření S/_ave Taby má vlastní přihlášení: v Kiwi otevři ⋮ → Rozšíření → S/_ave Taby a přihlas se stejným účtem jako tady.
          </p>
        </Prazdno>
      ) : null}

      <ul className="flex flex-col gap-2">
        {taby.map((t, i) => (
          // stejná stránka může být otevřená dvakrát, adresa sama jako klíč nestačí
          <li key={`${i} ${t.url}`} className={cn("flex items-center gap-1 rounded-2xl border bg-card pr-1", t.aktivni && "border-brand")}>
            <a href={t.url} target="_blank" rel="noreferrer" className="flex min-h-18 min-w-0 flex-1 items-center gap-3 pl-3">
              <span aria-hidden className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted text-base font-bold uppercase text-muted-foreground">
                {web(t.url)[0]}
              </span>
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="line-clamp-2 break-words text-[15px] font-semibold leading-snug">{t.titulek || t.url}</span>
                <span className="truncate text-xs text-muted-foreground">{web(t.url)}</span>
              </span>
            </a>
            <Button
              variant="ghost"
              className={cn("size-11 text-muted-foreground", poslano === t.url && "text-brand")}
              aria-label={poslano === t.url ? "Posláno na PC" : `Otevřít na PC: ${t.titulek || t.url}`}
              onClick={() => void naPc(t)}
            >
              {poslano === t.url ? <Check className="!size-5" /> : <Monitor className="!size-5" />}
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}

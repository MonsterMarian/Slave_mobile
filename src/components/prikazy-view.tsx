"use client";

import * as React from "react";
import { Check, Clock, LoaderCircle, Send, TriangleAlert, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Prazdno, PrihlasSe } from "@/components/ui/casti";
import { cesky, klient } from "@/lib/supabase";
import { odebirej } from "@/lib/sync";
import { cn } from "@/lib/utils";

interface Prikaz {
  id: string;
  text: string;
  stav: "ceka" | "bezi" | "hotovo" | "chyba";
  vysledek: string;
  vytvoreno: string;
}

const STAV: Record<Prikaz["stav"], { popis: string; ikona: LucideIcon; barva: string }> = {
  ceka: { popis: "Čeká na PC", ikona: Clock, barva: "text-muted-foreground" },
  bezi: { popis: "PC pracuje…", ikona: LoaderCircle, barva: "text-brand [&_svg]:animate-spin" },
  hotovo: { popis: "Hotovo", ikona: Check, barva: "text-brand" },
  chyba: { popis: "Chyba", ikona: TriangleAlert, barva: "text-destructive" },
};

/**
 * Příkaz pro PC: text jde do Supabase (`prikazy`), na PC ho vezme Slave (sidecar/tools/prikazy_telefon.py)
 * a provede svými nástroji jako hlasový povel. Změny tabulek a kalendáře přijdou zpátky synchronizací.
 */
export function PrikazyView({ doNastaveni }: { doNastaveni: () => void }) {
  const [text, setText] = React.useState("");
  const [seznam, setSeznam] = React.useState<Prikaz[]>([]);
  const [chyba, setChyba] = React.useState("");
  const [odesilam, setOdesilam] = React.useState(false);
  const [pripojeno, setPripojeno] = React.useState<boolean | null>(null);

  const nacti = React.useCallback(async () => {
    const sb = klient();
    const prihlasen = !!sb && !!(await sb.auth.getSession()).data.session;
    setPripojeno(prihlasen);
    if (!sb || !prihlasen) return;
    const { data, error } = await sb.from("prikazy").select("id,text,stav,vysledek,vytvoreno").order("vytvoreno", { ascending: false }).limit(30);
    if (error) setChyba(`Seznam se nenačetl: ${cesky(error.message)}`);
    else {
      setChyba("");
      setSeznam(data as Prikaz[]);
    }
  }, []);

  React.useEffect(() => {
    void nacti();
    const zrus = odebirej("prikazy", () => void nacti());
    // Na pozadí Android spojení uspí a hotový příkaz by po návratu pořád „čekal".
    const priNavratu = () => document.visibilityState === "visible" && void nacti();
    document.addEventListener("visibilitychange", priNavratu);
    return () => {
      zrus();
      document.removeEventListener("visibilitychange", priNavratu);
    };
  }, [nacti]);

  const odeslat = async () => {
    const sb = klient();
    if (!sb || !text.trim()) return;
    setOdesilam(true);
    const { error } = await sb.from("prikazy").insert({ text: text.trim() });
    setOdesilam(false);
    if (error) return setChyba(`Neodesláno: ${cesky(error.message)}`);
    setText("");
    void nacti();
  };

  if (pripojeno === false) return <PrihlasSe icon={Send} co="Příkazy jdou na PC přes databázi." doNastaveni={doNastaveni} />;

  return (
    <div className="flex flex-col gap-4 px-4 pb-4">
      <div className="rounded-2xl border bg-card p-3 focus-within:border-brand">
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Např. Zapiš do tabulky Kontakty do B2 777 123 456, nebo: co mám v MicroWins na dnes?"
          aria-label="Příkaz"
          className="block min-h-24 w-full resize-none bg-transparent p-1 text-base outline-none placeholder:text-muted-foreground"
        />
        <div className="flex items-center gap-3">
          <p className="flex-1 px-1 text-xs text-muted-foreground">PC ho provede, jakmile poběží.</p>
          <Button variant="brand" className="h-11 px-5" disabled={odesilam || !text.trim()} onClick={() => void odeslat()}>
            <Send /> {odesilam ? "Odesílám…" : "Odeslat"}
          </Button>
        </div>
      </div>
      {chyba ? <p role="alert" className="px-1 text-sm text-destructive">{chyba}</p> : null}

      {seznam.length ? (
        <ul className="flex flex-col gap-2">
          {seznam.map((p) => {
            const s = STAV[p.stav] ?? { ...STAV.ceka, popis: p.stav };
            return (
              <li key={p.id} className="flex flex-col gap-2 rounded-2xl border bg-card p-4">
                <p className="select-text whitespace-pre-wrap break-words text-[15px] font-semibold">{p.text}</p>
                {p.vysledek ? <p className="select-text whitespace-pre-wrap break-words text-sm text-muted-foreground">{p.vysledek}</p> : null}
                <div className="flex items-center gap-1.5 text-xs">
                  <span className={cn("flex flex-1 items-center gap-1.5 font-medium [&_svg]:size-3.5", s.barva)}>
                    <s.ikona /> {s.popis}
                  </span>
                  <span className="tabular text-muted-foreground">
                    {new Date(p.vytvoreno).toLocaleString("cs-CZ", { day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit" })}
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
      ) : pripojeno && !chyba ? (
        <Prazdno icon={Send} nadpis="Zatím žádný příkaz">
          <p>Napiš nahoru, co má PC udělat. Výsledek se objeví tady.</p>
        </Prazdno>
      ) : null}
    </div>
  );
}

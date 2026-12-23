"use client";

import * as React from "react";
import { CalendarDays, ChevronLeft, ChevronRight, MapPin } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PlovouciTlacitko, Prazdno } from "@/components/ui/casti";
import { Dialog, DialogContent, DialogFooter, DialogTitle, PotvrzeniDialog } from "@/components/ui/dialog";
import { Field, Input, Textarea } from "@/components/ui/input";
import { ToggleRow } from "@/components/ui/switch-pill";
import {
  DNY_ZKR,
  klicDne,
  MESICE,
  mrizkaMesice,
  nactiUdalosti,
  popisCasu,
  popisDne,
  posunMesic,
  posunZacatek,
  udalostiDne,
  ulozUdalosti,
  zkontroluj,
  zKlice,
  type Udalost,
} from "@/lib/udalosti";
import { naplanuj, odebirej } from "@/lib/sync";
import { noveId } from "@/lib/uloziste";
import { useDnes } from "@/lib/use-dnes";
import { cn } from "@/lib/utils";

const prazdna = (den: string): Udalost => ({
  id: "",
  nazev: "",
  od: den,
  do: den,
  celyDen: false,
  casOd: "09:00",
  casDo: "10:00",
  misto: "",
  poznamka: "",
});

function UdalostDialog({
  udalost,
  onZavrit,
  onUlozit,
  onSmazat,
}: {
  udalost: Udalost | null;
  onZavrit: () => void;
  onUlozit: (u: Udalost) => void;
  onSmazat: (u: Udalost) => void;
}) {
  const [u, setU] = React.useState<Udalost | null>(udalost);
  const [chyba, setChyba] = React.useState<string | null>(null);
  const [mazat, setMazat] = React.useState(false);
  React.useEffect(() => {
    setU(udalost);
    setChyba(null);
  }, [udalost]);
  if (!u) return null;
  const zmen = (p: Partial<Udalost>) => setU({ ...u, ...p });
  const ulozit = () => {
    const c = zkontroluj(u);
    if (c) return setChyba(c);
    onUlozit({ ...u, nazev: u.nazev.trim(), casOd: u.celyDen ? "" : u.casOd, casDo: u.celyDen ? "" : u.casDo });
  };

  return (
    <Dialog open={udalost !== null} onOpenChange={(o) => !o && onZavrit()}>
      <DialogContent>
        <DialogTitle>{u.id ? "Upravit událost" : "Nová událost"}</DialogTitle>
        <Field label="Název" htmlFor="u-nazev">
          <Input id="u-nazev" value={u.nazev} onChange={(e) => zmen({ nazev: e.target.value })} className="h-11 text-base" />
        </Field>
        <ToggleRow label="Celý den" on={u.celyDen} onToggle={() => zmen({ celyDen: !u.celyDen, casOd: u.casOd || "09:00" })} />
        <div className="grid grid-cols-2 gap-3">
          <Field label="Od" htmlFor="u-od">
            <Input
              id="u-od"
              type="date"
              value={u.od}
              onChange={(e) => setU(posunZacatek(u, e.target.value, u.casOd))}
              className="h-11 text-base"
            />
          </Field>
          <Field label="Do" htmlFor="u-do">
            <Input id="u-do" type="date" value={u.do} onChange={(e) => zmen({ do: e.target.value })} className="h-11 text-base" />
          </Field>
          {u.celyDen ? null : (
            <>
              <Field label="Čas od" htmlFor="u-cod">
                <Input id="u-cod" type="time" value={u.casOd} onChange={(e) => setU(posunZacatek(u, u.od, e.target.value))} className="h-11 text-base" />
              </Field>
              <Field label="Čas do" htmlFor="u-cdo">
                <Input id="u-cdo" type="time" value={u.casDo} onChange={(e) => zmen({ casDo: e.target.value })} className="h-11 text-base" />
              </Field>
            </>
          )}
        </div>
        <Field label="Místo" htmlFor="u-misto">
          <Input id="u-misto" value={u.misto} onChange={(e) => zmen({ misto: e.target.value })} className="h-11 text-base" />
        </Field>
        <Field label="Poznámka" htmlFor="u-pozn">
          <Textarea id="u-pozn" value={u.poznamka} onChange={(e) => zmen({ poznamka: e.target.value })} className="text-base" />
        </Field>
        {chyba ? <p className="text-sm text-destructive">{chyba}</p> : null}
        <DialogFooter>
          {u.id ? (
            <Button variant="outline" className="mr-auto h-11 text-destructive" onClick={() => setMazat(true)}>
              Smazat
            </Button>
          ) : null}
          <Button variant="outline" className="h-11" onClick={onZavrit}>
            Zrušit
          </Button>
          <Button variant="brand" className="h-11" onClick={ulozit}>
            Uložit
          </Button>
        </DialogFooter>
      </DialogContent>
      <PotvrzeniDialog
        otevreno={mazat}
        onZavrit={() => setMazat(false)}
        titulek="Smazat událost?"
        text={`„${u.nazev}“ se smaže z kalendáře.`}
        onPotvrdit={() => onSmazat(u)}
      />
    </Dialog>
  );
}

export function KalendarView() {
  const [udalosti, setUdalosti] = React.useState<Udalost[]>(nactiUdalosti);
  const [vybrany, setVybrany] = React.useState(() => klicDne(new Date()));
  const [mesic, setMesic] = React.useState(() => ({ rok: new Date().getFullYear(), mesic: new Date().getMonth() }));
  const [upravit, setUpravit] = React.useState<Udalost | null>(null);
  const [chybaUlozeni, setChybaUlozeni] = React.useState(false);

  const naMesic = (den: string) => {
    const d = zKlice(den);
    setMesic({ rok: d.getFullYear(), mesic: d.getMonth() });
  };
  const naDen = (den: string) => {
    setVybrany(den);
    naMesic(den);
  };
  const dnes = useDnes((novy, stary) => vybrany === stary && naDen(novy));

  React.useEffect(() => odebirej("udalosti", () => setUdalosti(nactiUdalosti())), []);

  const zmenit = (dalsi: Udalost[]) => {
    setUdalosti(dalsi);
    setChybaUlozeni(!ulozUdalosti(dalsi));
    naplanuj("udalosti");
  };

  const dny = mrizkaMesice(mesic.rok, mesic.mesic);
  const vybraneho = udalostiDne(udalosti, vybrany);
  const [rokDnes, mesicDnes] = dnes.split("-").map(Number);
  const jinde = vybrany !== dnes || mesic.rok !== rokDnes || mesic.mesic !== mesicDnes - 1;

  return (
    <div className="flex min-h-full flex-col gap-4 px-4 pb-4">
      <section className="rounded-2xl border bg-card p-2 pb-3">
        <div className="flex items-center">
          <h2 className="flex-1 pl-2 text-base font-semibold first-letter:uppercase">
            {MESICE[mesic.mesic]} <span className="font-normal text-muted-foreground">{mesic.rok}</span>
          </h2>
          {jinde ? (
            <Button variant="ghost" className="h-11 px-3 text-brand" onClick={() => naDen(dnes)}>
              Dnes
            </Button>
          ) : null}
          <Button variant="ghost" className="size-11" aria-label="Předchozí měsíc" onClick={() => setMesic(posunMesic(mesic.rok, mesic.mesic, -1))}>
            <ChevronLeft className="!size-5" />
          </Button>
          <Button variant="ghost" className="size-11" aria-label="Další měsíc" onClick={() => setMesic(posunMesic(mesic.rok, mesic.mesic, 1))}>
            <ChevronRight className="!size-5" />
          </Button>
        </div>
        <div className="grid grid-cols-7 text-center text-xs font-medium text-muted-foreground" aria-hidden>
          {DNY_ZKR.map((d) => (
            <span key={d} className="py-1.5">
              {d}
            </span>
          ))}
        </div>
        <div className="grid grid-cols-7">
          {dny.map((d) => {
            const k = klicDne(d);
            const jeho = udalostiDne(udalosti, k);
            const on = k === vybrany;
            return (
              <button
                key={k}
                type="button"
                onClick={() => naDen(k)}
                aria-pressed={on}
                aria-current={k === dnes ? "date" : undefined}
                aria-label={`${popisDne(k)}, událostí ${jeho.length}`}
                className={cn("flex h-12 min-w-0 flex-col items-center gap-0.5 pt-0.5", d.getMonth() !== mesic.mesic && "opacity-40")}
              >
                <span
                  className={cn(
                    "tabular flex size-9 items-center justify-center rounded-full text-[15px] transition-colors",
                    k === dnes && "font-bold text-brand ring-1 ring-inset ring-brand",
                    on && "bg-brand font-semibold text-brand-foreground",
                  )}
                >
                  {d.getDate()}
                </span>
                <span className="flex h-1.5 items-center gap-0.5">
                  {jeho.slice(0, 3).map((u) => (
                    <span key={u.id} className={cn("size-1.5 rounded-full", u.celyDen ? "bg-brand" : "bg-muted-foreground")} />
                  ))}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      <h2 className="flex items-baseline gap-2 px-1 text-base font-semibold">
        <span className="first-letter:uppercase">{popisDne(vybrany)}</span>
        {vybrany === dnes ? <span className="text-sm font-medium text-brand">dnes</span> : null}
      </h2>
      {chybaUlozeni ? <p className="text-sm text-destructive">Nepodařilo se uložit - úložiště telefonu je plné nebo zakázané.</p> : null}
      {vybraneho.length === 0 ? (
        <Prazdno icon={CalendarDays} nadpis="Volný den" />
      ) : (
        <ul className="-mt-2 flex flex-col gap-2">
          {vybraneho.map((u) => (
            <li key={u.id}>
              <button type="button" onClick={() => setUpravit(u)} className="flex min-h-16 w-full items-stretch gap-3 rounded-2xl border bg-card p-3 text-left">
                <span className="tabular flex w-12 shrink-0 flex-col justify-center text-right text-sm font-semibold leading-tight">
                  {u.celyDen ? "Celý den" : u.casOd}
                  {!u.celyDen && u.casDo ? <span className="text-xs font-normal text-muted-foreground">{u.casDo}</span> : null}
                </span>
                <span className={cn("w-1 shrink-0 rounded-full", u.celyDen ? "bg-brand" : "bg-muted-foreground/60")} />
                <span className="flex min-w-0 flex-1 flex-col justify-center gap-0.5">
                  <span className="break-words text-[15px] font-semibold">{u.nazev}</span>
                  {u.od !== u.do ? <span className="text-xs text-muted-foreground">{popisCasu(u)}</span> : null}
                  {u.misto ? (
                    <span className="flex items-center gap-1 text-xs text-muted-foreground">
                      <MapPin className="size-3 shrink-0" /> <span className="truncate">{u.misto}</span>
                    </span>
                  ) : null}
                  {u.poznamka ? <span className="line-clamp-2 whitespace-pre-line text-xs text-muted-foreground">{u.poznamka}</span> : null}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      <PlovouciTlacitko onClick={() => setUpravit(prazdna(vybrany))}>Událost</PlovouciTlacitko>

      <UdalostDialog
        udalost={upravit}
        onZavrit={() => setUpravit(null)}
        onUlozit={(u) => {
          // otevřenou událost mohla mezitím smazat synchronizace - úprava se neztratí, vrátí se do kalendáře
          zmenit(udalosti.some((x) => x.id === u.id) ? udalosti.map((x) => (x.id === u.id ? u : x)) : [...udalosti, { ...u, id: u.id || noveId() }]);
          setVybrany(u.od);
          naMesic(u.od);
          setUpravit(null);
        }}
        onSmazat={(u) => {
          zmenit(udalosti.filter((x) => x.id !== u.id));
          setUpravit(null);
        }}
      />
    </div>
  );
}

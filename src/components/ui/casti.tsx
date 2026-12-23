"use client";

import * as React from "react";
import { ChevronDown, Plus, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** Ikona ve čtverci - začátek řádku nebo karty. */
export function Dlazdice({ icon: Icon, className }: { icon: LucideIcon; className?: string }) {
  return (
    <span className={cn("flex size-10 shrink-0 items-center justify-center rounded-xl bg-brand-muted text-brand", className)}>
      <Icon className="size-5" />
    </span>
  );
}

/** Prázdná obrazovka: co tu bude a co s tím. */
export function Prazdno({ icon, nadpis, children }: { icon: LucideIcon; nadpis: string; children?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 px-6 py-10 text-center">
      <Dlazdice icon={icon} className="mb-1 size-14 rounded-2xl [&_svg]:size-7" />
      <p className="text-base font-semibold">{nadpis}</p>
      {children ? <div className="flex max-w-xs flex-col items-center gap-4 text-sm text-muted-foreground">{children}</div> : null}
    </div>
  );
}

/** Taby, Příkaz a Aktivita jsou v databázi - bez přihlášení není co ukázat. */
export function PrihlasSe({ icon, co, doNastaveni }: { icon: LucideIcon; co: string; doNastaveni: () => void }) {
  return (
    <Prazdno icon={icon} nadpis="Nejdřív se přihlas">
      <p>{co} Stačí jednou, stejným účtem jako MicroWins a BetterNotes. Přihlášení z nich se sem nepřenáší.</p>
      <Button variant="brand" className="h-12 px-6" onClick={doNastaveni}>
        Přihlásit se
      </Button>
    </Prazdno>
  );
}

/** Přepínač mezi pár pohledy. */
export function Prepinac<T extends string>({ hodnoty, hodnota, nastav, popis, className }: { hodnoty: readonly T[]; hodnota: T; nastav: (t: T) => void; popis: string; className?: string }) {
  return (
    <div className={cn("flex rounded-xl bg-muted p-1", className)} role="group" aria-label={popis}>
      {hodnoty.map((n) => (
        <button
          key={n}
          type="button"
          aria-pressed={n === hodnota}
          onClick={() => nastav(n)}
          className={cn(
            "h-9 flex-1 rounded-lg px-3 text-sm font-medium transition-colors first-letter:uppercase",
            n === hodnota ? "bg-card text-foreground shadow-sm dark:bg-muted-foreground/35" : "text-muted-foreground",
          )}
        >
          {n}
        </button>
      ))}
    </div>
  );
}

/** Filtr nebo volba v řadě. */
export function Cip({ on, className, ...props }: { on: boolean } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      aria-pressed={on}
      className={cn(
        "h-9 shrink-0 rounded-full px-3.5 text-[13px] font-medium transition-colors",
        on ? "bg-brand text-brand-foreground" : "bg-muted text-muted-foreground",
        className,
      )}
      {...props}
    />
  );
}

/** Karta, která se rozbalí klepnutím; v záhlaví je vidět stav, ať se nemusí otevírat. */
export function Sbalena({ icon, nadpis, stav, children }: { icon: LucideIcon; nadpis: string; stav: string; children: React.ReactNode }) {
  return (
    <details className="group rounded-2xl border bg-card text-card-foreground">
      <summary className="flex min-h-16 cursor-pointer list-none items-center gap-3 px-4 py-3 [&::-webkit-details-marker]:hidden">
        <Dlazdice icon={icon} />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="text-[15px] font-semibold">{nadpis}</span>
          <span className="truncate text-xs text-muted-foreground">{stav}</span>
        </span>
        <ChevronDown className="size-5 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
      </summary>
      <div className="flex flex-col gap-3 px-4 pb-4">{children}</div>
    </details>
  );
}

/** Hlavní akce obrazovky u palce. Rodič musí být `flex min-h-full flex-col`. */
export function PlovouciTlacitko({ children, onClick }: { children: string; onClick: () => void }) {
  return (
    <Button variant="brand" className="sticky bottom-4 mt-auto h-14 self-end rounded-2xl px-5 text-[15px] shadow-lg shadow-black/25" onClick={onClick}>
      <Plus className="!size-5" /> {children}
    </Button>
  );
}

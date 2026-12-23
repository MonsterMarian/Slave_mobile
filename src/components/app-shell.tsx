"use client";

import * as React from "react";
import { Activity, ArrowLeft, CalendarDays, Globe, Phone, Send, Settings, Sheet } from "lucide-react";
import { AktivitaView } from "@/components/aktivita-view";
import { HovoryView } from "@/components/hovory-view";
import { KalendarView } from "@/components/kalendar-view";
import { PrikazyView } from "@/components/prikazy-view";
import { TabyView } from "@/components/taby-view";
import { Button } from "@/components/ui/button";
import { SettingsView } from "@/components/settings-view";
import { TabulkyView } from "@/components/tabulky-view";
import { nactiHovory, odebirejHovory, synchronizujTabulkuHovoru } from "@/lib/hovory";
import { sladNahravani } from "@/lib/hovory-program";
import { markBootSucceeded, startAutoUpdate } from "@/lib/live-update";
import { hideSplash, isNative, registerBackButton, syncStatusBar, zavriDialog } from "@/lib/native";
import { spustSync } from "@/lib/sync";
import { cn } from "@/lib/utils";

// shortcut: spojení s PC je v UI vypnuté (2026-11-03) - Rozhovor a Přehled (chat-view, overview-view,
// slave-provider) vrátit do NAV, až uživatel řekne.
type Tab = "kalendar" | "tabulky" | "hovory" | "aktivita" | "taby" | "prikaz" | "nastaveni";

// Nastavení není v liště - otevírá se ozubeným kolem vpravo nahoře.
const NAV: { id: Tab; label: string; icon: typeof Settings }[] = [
  { id: "kalendar", label: "Kalendář", icon: CalendarDays },
  { id: "tabulky", label: "Tabulky", icon: Sheet },
  { id: "hovory", label: "Hovory", icon: Phone },
  { id: "aktivita", label: "Aktivita", icon: Activity },
  { id: "taby", label: "Taby", icon: Globe },
  { id: "prikaz", label: "Příkaz", icon: Send },
];

const NADPIS: Record<Tab, string> = {
  kalendar: "Kalendář",
  tabulky: "Tabulky",
  hovory: "Hovory",
  aktivita: "Aktivita",
  taby: "Taby z Kiwi",
  prikaz: "Příkaz pro PC",
  nastaveni: "Nastavení",
};

/**
 * Nativní chování appky: schování splash screenu po prvním vykreslení,
 * stavová lišta podle tématu, živé aktualizace a hardwarové Zpět
 * (nejdřív zavře otevřený dialog; z Nastavení tam, odkud se přišlo, z otevřené tabulky na seznam, z Tabulek
 * na Kalendář, z Kalendáře ven).
 * V prohlížeči nic.
 */
function useNativeShell(onBack: () => boolean) {
  const current = React.useRef(onBack);
  current.current = onBack;

  React.useEffect(() => {
    void hideSplash();
    void syncStatusBar(document.documentElement.classList.contains("dark"));
    markBootSucceeded();
    const stopSync = spustSync();
    const stopUpdates = startAutoUpdate();
    let stopHovory = () => {};
    // Program na nahrávání se mohl spustit nebo skončit, když appka nebyla vidět.
    const slad = () => {
      if (document.visibilityState !== "visible") return;
      void sladNahravani().catch((e) => console.error("Předání nahrávání selhalo:", e));
    };
    localStorage.removeItem("slave:odorik"); // zrušené volání přes Odorik tu mělo uložené heslo
    if (isNative()) {
      slad();
      document.addEventListener("visibilitychange", slad);
      void nactiHovory().then((list) => {
        if (list.length > 0) synchronizujTabulkuHovoru(list);
      });
      void odebirejHovory((list) => {
        synchronizujTabulkuHovoru(list);
      }).then((fn) => {
        stopHovory = fn;
      });
    }
    return () => {
      stopSync();
      stopUpdates();
      stopHovory();
      document.removeEventListener("visibilitychange", slad);
    };
  }, []);

  React.useEffect(() => {
    let cleanup = () => {};
    void registerBackButton(() => current.current()).then((fn) => {
      cleanup = fn;
    });
    return () => cleanup();
  }, []);
}

export function AppShell() {
  const [tab, setTab] = React.useState<Tab>("kalendar");
  const [odkud, setOdkud] = React.useState<Tab>("kalendar");
  const [tabulka, setTabulka] = React.useState<string | null>(null);
  const [native, setNative] = React.useState(false);

  const vNastaveni = tab === "nastaveni";
  // Editor tabulky má vlastní záhlaví a potřebuje každý řádek.
  const vEditoru = tab === "tabulky" && tabulka !== null;
  const zNastaveni = () => setTab(odkud);
  const doNastaveni = () => {
    if (vNastaveni) return;
    setOdkud(tab);
    setTab("nastaveni");
  };

  useNativeShell(() => {
    if (zavriDialog()) return true;
    if (vNastaveni) zNastaveni();
    else if (tab === "tabulky" && tabulka) setTabulka(null);
    else if (tab !== "kalendar") setTab("kalendar");
    else return false;
    return true;
  });
  React.useEffect(() => setNative(isNative()), []);

  return (
    // h-dvh: lišty stojí, roluje jen obsah záložky (editor tabulky má vlastní posuv).
    <div className={cn("flex h-dvh flex-col", native && "select-none")}>
      {vEditoru ? null : (
        <header className="mw-safe-top mw-safe-x">
          <div className="mx-auto flex h-18 w-full max-w-2xl items-center gap-2 px-4">
            {vNastaveni ? (
              <Button variant="ghost" className="-ml-2 size-11" aria-label="Zpět" onClick={zNastaveni}>
                <ArrowLeft className="!size-5" />
              </Button>
            ) : null}
            <div className="flex min-w-0 flex-1 flex-col">
              {/* Wordmark slashunderscore: „/_" v akcentu, logo je jen na ikoně a splashi. */}
              <span className="text-xs font-semibold tracking-wide text-muted-foreground" aria-label="Slave">
                S<span className="text-brand">/_</span>ave
              </span>
              <h1 className="truncate text-2xl font-bold leading-8 tracking-tight">{NADPIS[tab]}</h1>
            </div>
            {vNastaveni ? null : (
              <Button variant="secondary" className="size-11 rounded-full" aria-label="Nastavení" onClick={doNastaveni}>
                <Settings className="!size-5" />
              </Button>
            )}
          </div>
        </header>
      )}

      <main className="mw-safe-x mx-auto flex min-h-0 w-full max-w-2xl flex-1 flex-col">
        {tab === "tabulky" ? (
          <TabulkyView otevrena={tabulka} setOtevrena={setTabulka} />
        ) : (
          // key: každá záložka začíná nahoře, ne tam, kam se odrolovala ta předchozí
          <div key={tab} className="min-h-0 flex-1 overflow-y-auto">
            {tab === "kalendar" ? (
              <KalendarView />
            ) : tab === "hovory" ? (
              <HovoryView
                otevriTabulku={(id) => {
                  setTabulka(id);
                  setTab("tabulky");
                }}
                doNastaveni={doNastaveni}
              />
            ) : tab === "aktivita" ? (
              <AktivitaView doNastaveni={doNastaveni} />
            ) : tab === "taby" ? (
              <TabyView doNastaveni={doNastaveni} />
            ) : tab === "prikaz" ? (
              <PrikazyView doNastaveni={doNastaveni} />
            ) : (
              <SettingsView />
            )}
          </div>
        )}
      </main>

      <nav className="mw-safe-bottom mw-safe-x border-t bg-card">
        <div className="mx-auto flex w-full max-w-2xl">
          {NAV.map(({ id, label, icon: Icon }) => {
            const on = tab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  if (id === tab && id === "tabulky") setTabulka(null);
                  setTab(id);
                }}
                aria-current={on ? "page" : undefined}
                className={cn(
                  "flex min-h-14 min-w-0 flex-1 flex-col items-center gap-0.5 py-2 text-[11px] font-medium transition-colors",
                  on ? "text-brand" : "text-muted-foreground",
                )}
              >
                <span
                  className={cn(
                    "flex h-8 w-13 items-center justify-center rounded-full transition-colors",
                    on && "bg-brand-muted",
                  )}
                >
                  <Icon className="size-5" />
                </span>
                {label}
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}

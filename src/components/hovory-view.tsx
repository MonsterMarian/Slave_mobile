"use client";

import * as React from "react";
import {
  AlertCircle,
  Mic,
  PhoneOutgoing,
  Play,
  RefreshCw,
  Sheet,
  ShieldCheck,
  Square,
  Trash2,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogTitle, PotvrzeniDialog } from "@/components/ui/dialog";
import { SwitchPill } from "@/components/ui/switch-pill";
import {
  formatujDatumHovoru,
  formatujDelku,
  HOVORY_TABULKA_ID,
  lokaceHovoru,
  nactiHovory,
  nactiStavHovoru,
  nastavHlidaniHovoru,
  nastavPrichoziHovory,
  odebirejHovory,
  otevriUsnadneni,
  pozadejOpravneniHovoru,
  prehrajHovor,
  prepisHovorZnovu,
  smazHovor,
  smerPopisek,
  spustTestNahravky,
  synchronizujTabulkuHovoru,
  zastavPrehravani,
  type HovorZaznam,
  type StavHovoru,
} from "@/lib/hovory";
import { isNative } from "@/lib/native";
import { cn } from "@/lib/utils";

export function HovoryView({ otevriTabulku }: { otevriTabulku: (id: string) => void }) {
  const [stav, setStav] = React.useState<StavHovoru | null>(null);
  const [hovory, setHovory] = React.useState<HovorZaznam[]>([]);
  const [playingId, setPlayingId] = React.useState<string | null>(null);
  const [detail, setDetail] = React.useState<HovorZaznam | null>(null);
  const [smazat, setSmazat] = React.useState<HovorZaznam | null>(null);
  const [testBezi, setTestBezi] = React.useState(false);
  const [chyba, setChyba] = React.useState("");
  const native = isNative();

  const obnov = React.useCallback(async () => {
    try {
      const [s, list] = await Promise.all([nactiStavHovoru(), nactiHovory()]);
      setStav(s);
      setPlayingId(s.playingId);
      setHovory(list);
      synchronizujTabulkuHovoru(list);
    } catch (e) {
      setChyba(e instanceof Error ? e.message : String(e));
    }
  }, []);

  React.useEffect(() => {
    void obnov();
    let cleanup = () => {};
    void odebirejHovory(
      (list) => {
        setHovory(list);
        synchronizujTabulkuHovoru(list);
      },
      (pid) => setPlayingId(pid),
    ).then((fn) => {
      cleanup = fn;
    });

    const priNavratu = () => {
      if (document.visibilityState === "visible") void obnov();
    };
    document.addEventListener("visibilitychange", priNavratu);
    return () => {
      cleanup();
      document.removeEventListener("visibilitychange", priNavratu);
      void zastavPrehravani();
    };
  }, [obnov]);

  const chybiOpravneni =
    stav !== null &&
    (!stav.permissions.audio || !stav.permissions.phoneState || !stav.permissions.callLog);

  const togglePlay = async (id: string) => {
    setChyba("");
    try {
      const next = await prehrajHovor(id);
      setPlayingId(next);
    } catch (e) {
      setChyba(e instanceof Error ? e.message : String(e));
    }
  };

  const spustitTest = async () => {
    setChyba("");
    setTestBezi(true);
    try {
      await spustTestNahravky(4);
      setTimeout(() => {
        setTestBezi(false);
        void obnov();
      }, 4500);
    } catch (e) {
      setTestBezi(false);
      setChyba(e instanceof Error ? e.message : String(e));
    }
  };

  const otevritVTabulkach = () => {
    synchronizujTabulkuHovoru(hovory);
    otevriTabulku(HOVORY_TABULKA_ID);
  };

  return (
    <div className="flex flex-col gap-3 px-4 py-4">
      <div className="flex items-center gap-2">
        <h1 className="flex-1 text-lg font-semibold tracking-tight">Hovory Vodafone</h1>
        <Button variant="outline" className="h-10 gap-1.5 text-xs" onClick={otevritVTabulkach}>
          <Sheet className="size-4 text-brand" /> Tabulka
        </Button>
      </div>

      {!native ? (
        <Card>
          <CardContent className="py-4 text-sm text-muted-foreground">
            Automatické nahrávání hovorů z Vodafone SIM funguje v Android aplikaci.
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between gap-2">
              <CardTitle className="flex items-center gap-2 text-base">
                <PhoneOutgoing className="size-4 text-brand" />
                {stav?.vodafoneSim
                  ? `${stav.vodafoneSim.carrierName} · SIM ${stav.vodafoneSim.slotIndex + 1}`
                  : "Vodafone SIM"}
              </CardTitle>
              <Badge variant={stav?.recording ? "solid" : stav?.monitoring ? "brand" : "outline"}>
                {stav?.recording ? "Nahrávám…" : stav?.monitoring ? "Hlídá" : "Vypnuto"}
              </Badge>
            </div>
            <CardDescription>
              {stav?.vodafoneSim
                ? "Odchozí hovory z této SIM se automaticky nahrají, uloží do tabulky a přepíšou do češtiny."
                : chybiOpravneni
                  ? "Povol oprávnění telefonu, aby šla rozpoznat Vodafone SIM."
                  : "SIM karta Vodafone nebyla nalezena."}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-2">
            <button
              type="button"
              aria-pressed={stav?.enabled ?? false}
              onClick={() => void nastavHlidaniHovoru(!(stav?.enabled ?? true)).then(setStav)}
              className="flex min-h-11 w-full items-center justify-between gap-3 py-1 text-left"
            >
              <span className="text-sm font-medium">Automaticky nahrávat hovory z Vodafone</span>
              <SwitchPill on={stav?.enabled ?? false} />
            </button>

            <button
              type="button"
              aria-pressed={stav?.includeIncoming ?? false}
              onClick={() => void nastavPrichoziHovory(!(stav?.includeIncoming ?? false)).then(setStav)}
              className="flex min-h-11 w-full items-center justify-between gap-3 py-1 text-left"
            >
              <span className="flex flex-col">
                <span className="text-sm font-medium">Zahrnout i příchozí hovory</span>
                <span className="text-xs text-muted-foreground">Výchozí jsou jen odchozí hovory z Vodafone</span>
              </span>
              <SwitchPill on={stav?.includeIncoming ?? false} />
            </button>

            {(chybiOpravneni || (stav && !stav.accessibilityEnabled)) && (
              <div className="flex flex-wrap gap-2 pt-1">
                {chybiOpravneni && (
                  <Button
                    variant="brand"
                    className="h-10 gap-1.5 text-xs"
                    onClick={() => void pozadejOpravneniHovoru().then(setStav)}
                  >
                    <ShieldCheck className="size-4" /> Povolit oprávnění
                  </Button>
                )}
                {stav && !stav.accessibilityEnabled && (
                  <Button
                    variant="outline"
                    className="h-10 gap-1.5 text-xs"
                    onClick={() => void otevriUsnadneni()}
                  >
                    <AlertCircle className="size-4 text-amber-500" /> Zapnout Usnadnění (nahrávání)
                  </Button>
                )}
              </div>
            )}

            <div className="flex flex-wrap gap-2 pt-1">
              <Button
                variant="secondary"
                className="h-10 gap-1.5 text-xs"
                disabled={testBezi || chybiOpravneni}
                onClick={() => void spustitTest()}
              >
                <Mic className="size-4" /> {testBezi ? "Nahrávám test (4 s)…" : "Zkušební nahrávka (4 s)"}
              </Button>
              <Button variant="ghost" className="h-10 gap-1.5 text-xs" onClick={() => void obnov()}>
                <RefreshCw className="size-4" /> Obnovit
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {chyba ? <p className="text-sm text-destructive">{chyba}</p> : null}

      <div className="overflow-hidden rounded-xl border bg-card">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b bg-muted/60 text-xs text-muted-foreground">
                <th className="w-12 px-2 py-2.5 text-center font-medium">Audio</th>
                <th className="whitespace-nowrap px-2.5 py-2.5 font-medium">Datum</th>
                <th className="whitespace-nowrap px-2.5 py-2.5 font-medium">Kontakt / Číslo</th>
                <th className="whitespace-nowrap px-2.5 py-2.5 font-medium">Lokace</th>
                <th className="whitespace-nowrap px-2.5 py-2.5 font-medium">Délka</th>
                <th className="min-w-[200px] px-2.5 py-2.5 font-medium">Přepis</th>
                <th className="w-10 px-1 py-2.5" />
              </tr>
            </thead>
            <tbody>
              {hovory.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-sm text-muted-foreground">
                    Zatím žádné nahrané hovory. Zavolej z Vodafone SIM nebo spusť zkušební nahrávku.
                  </td>
                </tr>
              ) : (
                hovory.map((h) => {
                  const hraje = playingId === h.id;
                  return (
                    <tr key={h.id} className="border-b last:border-b-0">
                      <td className="px-2 py-2 text-center align-top">
                        <Button
                          variant={hraje ? "brand" : "secondary"}
                          className="size-9 rounded-full p-0"
                          aria-label={hraje ? "Zastavit přehrávání" : "Přehrát hovor"}
                          onClick={() => void togglePlay(h.id)}
                        >
                          {hraje ? <Square className="size-3.5 fill-current" /> : <Play className="size-4 fill-current" />}
                        </Button>
                      </td>
                      <td className="whitespace-nowrap px-2.5 py-2 align-top text-xs text-muted-foreground">
                        {formatujDatumHovoru(h.timestamp)}
                      </td>
                      <td className="whitespace-nowrap px-2.5 py-2 align-top">
                        <div className="font-medium leading-tight">
                          {h.contactName || h.number || "Neznámé číslo"}
                        </div>
                        <div className="text-xs text-muted-foreground">
                          {h.contactName && h.number ? `${h.number} · ` : ""}
                          {smerPopisek(h.direction)}
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-2.5 py-2 align-top text-xs text-muted-foreground">
                        {lokaceHovoru(h) || "—"}
                      </td>
                      <td className="tabular whitespace-nowrap px-2.5 py-2 align-top text-xs">
                        {formatujDelku(h.durationSec)}
                      </td>
                      <td className="max-w-[260px] px-2.5 py-2 align-top">
                        {h.transcriptStatus === "transcribing" || h.transcriptStatus === "pending" ? (
                          <span className="text-xs text-brand">Přepisuje se…</span>
                        ) : h.transcriptStatus === "error" ? (
                          <div className="flex items-center gap-1.5">
                            <span className="text-xs text-destructive">{h.transcriptError || "Chyba přepisu"}</span>
                            <Button
                              variant="ghost"
                              className="h-7 px-2 text-xs"
                              onClick={() => void prepisHovorZnovu(h.id)}
                            >
                              <RefreshCw className="size-3" />
                            </Button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setDetail(h)}
                            className={cn(
                              "line-clamp-3 text-left text-xs leading-relaxed hover:underline",
                              !h.transcript && "text-muted-foreground",
                            )}
                          >
                            {h.transcript || "(bez rozpoznané řeči)"}
                          </button>
                        )}
                      </td>
                      <td className="px-1 py-2 align-top">
                        <Button
                          variant="ghost"
                          className="size-9 text-destructive"
                          aria-label="Smazat nahrávku"
                          onClick={() => setSmazat(h)}
                        >
                          <Trash2 className="size-4" />
                        </Button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <Dialog open={detail !== null} onOpenChange={(o) => !o && setDetail(null)}>
        <DialogContent>
          <DialogTitle>
            {detail ? detail.contactName || detail.number || "Přepis hovoru" : "Přepis hovoru"}
          </DialogTitle>
          {detail && (
            <div className="flex flex-col gap-3">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>{formatujDatumHovoru(detail.timestamp)}</span>
                <span>
                  {formatujDelku(detail.durationSec)} · {detail.simName}
                </span>
              </div>
              {lokaceHovoru(detail) ? (
                <p className="text-xs text-muted-foreground">Lokace: {lokaceHovoru(detail)}</p>
              ) : null}
              <p className="max-h-72 overflow-y-auto whitespace-pre-wrap rounded-lg bg-muted/50 p-3 text-sm leading-relaxed">
                {detail.transcript || "(bez rozpoznané řeči)"}
              </p>
              <div className="flex flex-wrap gap-2">
                <Button variant="brand" className="h-10 gap-1.5" onClick={() => void togglePlay(detail.id)}>
                  {playingId === detail.id ? <Square className="size-4" /> : <Play className="size-4" />}
                  {playingId === detail.id ? "Zastavit" : "Přehrát nahrávku"}
                </Button>
                <Button
                  variant="outline"
                  className="h-10 gap-1.5"
                  onClick={() => {
                    void prepisHovorZnovu(detail.id);
                    setDetail(null);
                  }}
                >
                  <RefreshCw className="size-4" /> Přepsat znovu
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <PotvrzeniDialog
        otevreno={smazat !== null}
        onZavrit={() => setSmazat(null)}
        titulek="Smazat nahrávku hovoru?"
        text={
          smazat
            ? `Záznam „${smazat.contactName || smazat.number || smazat.fileName}“ i audiostopa se trvale smažou.`
            : undefined
        }
        onPotvrdit={() => {
          if (smazat) void smazHovor(smazat.id);
        }}
      />
    </div>
  );
}

"use client";

import * as React from "react";
import {
  AlertCircle,
  CalendarPlus,
  Check,
  CloudUpload,
  Mic,
  Pause,
  PhoneCall,
  PhoneOutgoing,
  Play,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Search,
  Share2,
  Sheet,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  UserPlus,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogTitle, PotvrzeniDialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { SwitchPill } from "@/components/ui/switch-pill";
import {
  analyzujAudioGemini,
  analyzujPrepisGemini,
  nactiGeminiKlic,
  nahrajAudioDoSupabase,
  pouzivatGeminiAudio,
  pridejUkolDoKalendare,
  zapisDoTabulkyKontakty,
} from "@/lib/gemini-hovory";
import {
  filtrujHovory,
  formatujDatumHovoru,
  formatujDelku,
  HOVORY_TABULKA_ID,
  importujAudioHovoru,
  lokaceHovoru,
  nactiAudioBase64,
  nactiHovory,
  nactiStavHovoru,
  nastavAutoReproduktor,
  nastavHlidaniHovoru,
  nastavPrichoziHovory,
  nastavZdrojZvuku,
  odebirejHovory,
  odhadLokaceCisla,
  otevriUsnadneni,
  posunPrehravani,
  pozadejOpravneniHovoru,
  prehrajHovor,
  prepisHovorZnovu,
  rozdelMluvci,
  sdilejHovor,
  smazHovor,
  smerPopisek,
  spustTestNahravky,
  synchronizujTabulkuHovoru,
  upravMetaHovoru,
  VYSLEDKY_HOVORU,
  zastavPrehravani,
  type HovorUkol,
  type HovorZaznam,
  type ObdobiFiltr,
  type StavHovoru,
  type StavPrehravani,
  type VysledekHovoru,
} from "@/lib/hovory";
import {
  jeOdorikNastaveny,
  nactiOdorik,
  objednejCallbackOdorik,
  parsujNazevOdorikSouboru,
  synchronizujOdorikNahravky,
} from "@/lib/odorik";
import { isNative } from "@/lib/native";
import { cn } from "@/lib/utils";

const OBDOBI: { id: ObdobiFiltr; label: string }[] = [
  { id: "vse", label: "Vše" },
  { id: "dnes", label: "Dnes" },
  { id: "7dni", label: "7 dní" },
  { id: "30dni", label: "30 dní" },
];

const PRAZDNE_PREHR: StavPrehravani = { playingId: null, playing: false, positionMs: 0, durationMs: 0 };

function PrehravacBar({
  hovor,
  prehr,
  onToggle,
  onSeek,
  onStop,
}: {
  hovor: HovorZaznam;
  prehr: StavPrehravani;
  onToggle: () => void;
  onSeek: (ms: number) => void;
  onStop: () => void;
}) {
  const trvaniMs = Math.max(1000, prehr.durationMs || hovor.durationSec * 1000);
  const poziceMs = Math.min(trvaniMs, Math.max(0, prehr.positionMs));
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-brand/30 bg-card p-3 shadow-sm">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="truncate text-xs font-semibold">
            {hovor.contactName || hovor.number || "Nahrávka hovoru"}
          </div>
          <div className="tabular text-[11px] text-muted-foreground">
            {formatujDelku(Math.floor(poziceMs / 1000))} / {formatujDelku(Math.round(trvaniMs / 1000))}
          </div>
        </div>
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            className="h-9 px-2 text-xs"
            aria-label="Zpět o 10 sekund"
            onClick={() => onSeek(Math.max(0, poziceMs - 10_000))}
          >
            <RotateCcw className="size-3.5" /> 10s
          </Button>
          <Button
            variant="brand"
            className="size-9 rounded-full p-0"
            aria-label={prehr.playing ? "Pozastavit" : "Přehrát"}
            onClick={onToggle}
          >
            {prehr.playing ? <Pause className="size-4 fill-current" /> : <Play className="size-4 fill-current" />}
          </Button>
          <Button
            variant="ghost"
            className="h-9 px-2 text-xs"
            aria-label="Dopředu o 10 sekund"
            onClick={() => onSeek(Math.min(trvaniMs, poziceMs + 10_000))}
          >
            10s <RotateCw className="size-3.5" />
          </Button>
          <Button variant="ghost" className="size-9 p-0" aria-label="Zavřít přehrávač" onClick={onStop}>
            <X className="size-4" />
          </Button>
        </div>
      </div>
      <input
        type="range"
        min={0}
        max={trvaniMs}
        step={250}
        value={poziceMs}
        aria-label="Časová osa nahrávky"
        onChange={(e) => onSeek(Number(e.target.value))}
        className="h-6 w-full cursor-pointer accent-brand"
      />
    </div>
  );
}

export function HovoryView({
  otevriTabulku,
  doNastaveni,
}: {
  otevriTabulku: (id: string) => void;
  doNastaveni: () => void;
}) {
  const [stav, setStav] = React.useState<StavHovoru | null>(null);
  const [hovory, setHovory] = React.useState<HovorZaznam[]>([]);
  const [prehr, setPrehr] = React.useState<StavPrehravani>(PRAZDNE_PREHR);
  const [detailId, setDetailId] = React.useState<string | null>(null);
  const [smazat, setSmazat] = React.useState<HovorZaznam | null>(null);
  const [testBezi, setTestBezi] = React.useState(false);
  const [chyba, setChyba] = React.useState("");
  const [info, setInfo] = React.useState("");

  // Vyhledávání a filtry
  const [hledat, setHledat] = React.useState("");
  const [filtrVysledek, setFiltrVysledek] = React.useState<VysledekHovoru | "vse">("vse");
  const [filtrObdobi, setFiltrObdobi] = React.useState<ObdobiFiltr>("vse");

  // Stav uvnitř detailu hovoru
  const [poznamkaDraft, setPoznamkaDraft] = React.useState("");
  const [aiPrace, setAiPrace] = React.useState(false);
  const [cloudPrace, setCloudPrace] = React.useState(false);
  const [pridaneUkoly, setPridaneUkoly] = React.useState<Record<string, boolean>>({});
  const [voipCislo, setVoipCislo] = React.useState("");
  const [voipPrace, setVoipPrace] = React.useState(false);
  const fileInputRef = React.useRef<HTMLInputElement>(null);
  const autoZpracovane = React.useRef(new Set<string>());

  const native = isNative();
  const detail = hovory.find((h) => h.id === detailId) ?? null;

  React.useEffect(() => {
    setPoznamkaDraft(detail?.note ?? "");
    setInfo("");
  }, [detail?.id, detail?.note]);

  const spustGeminiAudio = React.useCallback(async (h: HovorZaznam) => {
    const klic = nactiGeminiKlic();
    if (!klic) {
      setChyba("Nejdřív zadej Gemini API klíč v Nastavení.");
      return;
    }
    setChyba("");
    setInfo("");
    setAiPrace(true);
    try {
      await upravMetaHovoru(h.id, { transcriptStatus: "transcribing", transcriptError: "" });
      const { base64, mimeType } = await nactiAudioBase64(h.id);
      const res = await analyzujAudioGemini(base64, mimeType, klic);
      await upravMetaHovoru(h.id, {
        transcript: res.transcript || h.transcript || "(bez rozpoznané řeči)",
        transcriptStatus: "done",
        transcriptError: "",
        summary: res.summary,
        tasks: res.tasks,
        ...(!h.outcome && res.suggestedOutcome ? { outcome: res.suggestedOutcome } : {}),
      });
      setInfo("Přepis s rozlišením mluvčích a AI shrnutí hotové.");
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setChyba(`Gemini AI: ${msg}`);
      await upravMetaHovoru(h.id, { transcriptStatus: "error", transcriptError: msg });
    } finally {
      setAiPrace(false);
    }
  }, []);

  const spustGeminiShrnuti = React.useCallback(async (h: HovorZaznam) => {
    const klic = nactiGeminiKlic();
    if (!klic) {
      setChyba("Nejdřív zadej Gemini API klíč v Nastavení.");
      return;
    }
    if (!h.transcript || h.transcript === "(bez rozpoznané řeči)") {
      setChyba("Hovor nemá text přepisu – použij tlačítko Gemini AI (audio).");
      return;
    }
    setChyba("");
    setInfo("");
    setAiPrace(true);
    try {
      const res = await analyzujPrepisGemini(h.transcript, klic);
      await upravMetaHovoru(h.id, {
        summary: res.summary,
        tasks: res.tasks,
        ...(!h.outcome && res.suggestedOutcome ? { outcome: res.suggestedOutcome } : {}),
      });
      setInfo("AI shrnutí a úkoly vygenerované.");
    } catch (e) {
      setChyba(`Gemini AI: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setAiPrace(false);
    }
  }, []);

  const zpracujNoveHovory = React.useCallback(
    (list: HovorZaznam[]) => {
      setHovory(list);
      synchronizujTabulkuHovoru(list);
      // Pokud má uživatel zapnutý Gemini cloudový přepis a API klíč, automaticky přepíše + shrne nové hovory
      if (pouzivatGeminiAudio() && nactiGeminiKlic()) {
        for (const h of list) {
          if (!h.summary && !autoZpracovane.current.has(h.id) && h.transcriptStatus === "done") {
            autoZpracovane.current.add(h.id);
            void spustGeminiAudio(h);
            break; // jeden po druhém
          }
        }
      }
    },
    [spustGeminiAudio],
  );

  const obnov = React.useCallback(async () => {
    try {
      const [s, list] = await Promise.all([nactiStavHovoru(), nactiHovory()]);
      setStav(s);
      if (!s.playingId) setPrehr(PRAZDNE_PREHR);
      zpracujNoveHovory(list);
      // Pokud přibyly Odorik nahrávky v Supabase Storage, automaticky je stáhne
      void synchronizujOdorikNahravky(new Set(list.map((h) => h.id))).then((n) => {
        if (n > 0) void nactiHovory().then(zpracujNoveHovory);
      });
    } catch (e) {
      setChyba(e instanceof Error ? e.message : String(e));
    }
  }, [zpracujNoveHovory]);

  React.useEffect(() => {
    void obnov();
    let cleanup = () => {};
    void odebirejHovory(
      (list) => zpracujNoveHovory(list),
      (p) => setPrehr(p),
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
  }, [obnov, zpracujNoveHovory]);

  const chybiOpravneni =
    stav !== null &&
    (!stav.permissions.audio || !stav.permissions.phoneState || !stav.permissions.callLog);

  const maGeminiKlic = Boolean(nactiGeminiKlic());
  const zobrazene = React.useMemo(
    () => filtrujHovory(hovory, { hledat, vysledek: filtrVysledek, obdobi: filtrObdobi }),
    [hovory, hledat, filtrVysledek, filtrObdobi],
  );

  const togglePlay = async (id: string) => {
    setChyba("");
    try {
      const next = await prehrajHovor(id);
      setPrehr(next);
    } catch (e) {
      setChyba(e instanceof Error ? e.message : String(e));
    }
  };

  const posunNa = (ms: number) => {
    setPrehr((prev) => ({ ...prev, positionMs: ms }));
    void posunPrehravani(ms);
  };

  const zastav = () => {
    setPrehr(PRAZDNE_PREHR);
    void zastavPrehravani();
  };

  const aktivniHovor = prehr.playingId ? hovory.find((h) => h.id === prehr.playingId) ?? null : null;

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

  const ulozitVysledek = async (h: HovorZaznam, outcome: VysledekHovoru) => {
    const next = h.outcome === outcome ? "" : outcome;
    await upravMetaHovoru(h.id, { outcome: next });
  };

  const ulozitPoznamku = async (h: HovorZaznam) => {
    await upravMetaHovoru(h.id, { note: poznamkaDraft.trim() });
    setInfo("Poznámka uložena.");
  };

  const nahratDoCloudu = async (h: HovorZaznam) => {
    setChyba("");
    setInfo("");
    setCloudPrace(true);
    try {
      const { base64, fileName } = await nactiAudioBase64(h.id);
      const url = await nahrajAudioDoSupabase(base64, fileName);
      await upravMetaHovoru(h.id, { audioUrl: url });
      setInfo("Audio nahráno do Supabase Storage (odkaz je v tabulce i pro PC).");
    } catch (e) {
      setChyba(e instanceof Error ? e.message : String(e));
    } finally {
      setCloudPrace(false);
    }
  };

  const pridatDoKalendare = (ukol: HovorUkol, idx: number, h: HovorZaznam) => {
    pridejUkolDoKalendare(ukol, h);
    setPridaneUkoly((prev) => ({ ...prev, [`${h.id}:${idx}`]: true }));
    setInfo(`Přidáno do Kalendáře: ${ukol.title}`);
  };

  const zapsatDoKontaktu = (h: HovorZaznam) => {
    const zprava = zapisDoTabulkyKontakty({ ...h, note: poznamkaDraft.trim() });
    setInfo(zprava);
  };

  const zavolatVoip = async () => {
    setChyba("");
    setInfo("");
    setVoipPrace(true);
    try {
      const cfg = nactiOdorik();
      await objednejCallbackOdorik(cfg, voipCislo);
      setInfo(`Odorik callback objednán na ${voipCislo} – zvedni příchozí hovor (funguje i ve sluchátkách).`);
      setVoipCislo("");
    } catch (e) {
      setChyba(e instanceof Error ? e.message : String(e));
    } finally {
      setVoipPrace(false);
    }
  };

  const importovatSoubor = async (file: File) => {
    setChyba("");
    setInfo("");
    try {
      const buf = await file.arrayBuffer();
      const bytes = new Uint8Array(buf);
      let bin = "";
      for (let i = 0; i < bytes.length; i += 0x8000) {
        bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      }
      const base64 = btoa(bin);
      const parsed = parsujNazevOdorikSouboru(file.name, nactiOdorik().caller);
      const number = parsed?.number || file.name.replace(/\.[^.]+$/, "");
      await importujAudioHovoru({
        id: `imp_${Date.now()}`,
        timestamp: parsed?.timestamp || file.lastModified || Date.now(),
        number,
        contactName: "",
        location: odhadLokaceCisla(number),
        durationSec: parsed?.durationSec || 1,
        direction: parsed?.direction || "outgoing",
        simName: parsed ? "Odorik VoIP" : "Import audia",
        fileName: file.name,
        base64,
      });
      setInfo(`Nahrávka „${file.name}“ importována do tabulky.`);
      void obnov();
    } catch (e) {
      setChyba(e instanceof Error ? e.message : String(e));
    }
  };

  const maOdorik = jeOdorikNastaveny();

  return (
    <div className="flex flex-col gap-3 px-4 py-4">
      <div className="flex items-center gap-2">
        <h1 className="flex-1 text-lg font-semibold tracking-tight">Hovory Vodafone</h1>
        {!maGeminiKlic && (
          <Button variant="outline" className="h-10 gap-1.5 text-xs" onClick={doNastaveni}>
            <Sparkles className="size-4 text-brand" /> Gemini klíč
          </Button>
        )}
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
                ? "Odchozí hovory se nahrají, uloží do tabulky, přepíšou a přes Gemini AI shrnou."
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

            <button
              type="button"
              aria-pressed={stav?.autoSpeakerphone ?? true}
              onClick={() => void nastavAutoReproduktor(!(stav?.autoSpeakerphone ?? true)).then(setStav)}
              className="flex min-h-11 w-full items-center justify-between gap-3 py-1 text-left"
            >
              <span className="flex flex-col">
                <span className="text-sm font-medium">Automatický hlasitý odposlech</span>
                <span className="text-xs text-muted-foreground">Zapne reproduktor + zesílí hovor, aby byla čistě slyšet druhá strana</span>
              </span>
              <SwitchPill on={stav?.autoSpeakerphone ?? true} />
            </button>

            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
              <span className="text-xs text-muted-foreground">Zdroj:</span>
              {[
                { id: "auto", label: "Auto (Voice Rec)" },
                { id: "VOICE_COMMUNICATION", label: "Voice Comm" },
                { id: "MIC", label: "Mikrofon" },
                { id: "VOICE_CALL", label: "Linka" },
              ].map((src) => (
                <button
                  key={src.id}
                  type="button"
                  onClick={() => void nastavZdrojZvuku(src.id).then(setStav)}
                  className={cn(
                    "rounded-full border px-2 py-0.5 text-[11px] font-medium transition-colors",
                    (stav?.audioSourceMode ?? "auto") === src.id
                      ? "border-transparent bg-brand-muted text-brand"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {src.label}
                </button>
              ))}
            </div>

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
              <Button
                variant="outline"
                className="h-10 gap-1.5 text-xs"
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload className="size-4" /> Import audio
              </Button>
              <input
                ref={fileInputRef}
                type="file"
                accept="audio/*,.mp3,.wav,.m4a,.ogg,.amr"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (f) void importovatSoubor(f);
                }}
              />
              <Button variant="ghost" className="h-10 gap-1.5 text-xs" onClick={() => void obnov()}>
                <RefreshCw className="size-4" /> Obnovit
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* VoIP Odorik dialer: funguje i v Bluetooth sluchátkách s čistým 2stranným nahráváním */}
      <Card>
        <CardContent className="flex flex-col gap-2 py-3">
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-xs font-medium">
              <PhoneCall className="size-3.5 text-brand" /> VoIP volání (Odorik – i ve sluchátkách)
            </span>
            {!maOdorik && (
              <button type="button" onClick={doNastaveni} className="text-xs text-brand underline">
                Nastavit Odorik
              </button>
            )}
          </div>
          {maOdorik ? (
            <div className="flex gap-2">
              <Input
                type="tel"
                value={voipCislo}
                onChange={(e) => setVoipCislo(e.target.value)}
                placeholder="Zadej číslo (+420…)"
                className="h-10 text-sm"
              />
              <Button
                variant="brand"
                className="h-10 shrink-0 gap-1.5 px-3 text-xs"
                disabled={voipPrace || !voipCislo.trim()}
                onClick={() => void zavolatVoip()}
              >
                <PhoneCall className="size-3.5" /> {voipPrace ? "Volám…" : "Zavolat"}
              </Button>
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">
              Pro nahrávání obou stran i v Bluetooth sluchátkách si propoj účet Odorik.cz v Nastavení.
            </p>
          )}
        </CardContent>
      </Card>

      {/* Vyhledávání a filtry */}
      <div className="flex flex-col gap-2">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={hledat}
            onChange={(e) => setHledat(e.target.value)}
            placeholder="Hledat v přepisech, kontaktech, poznámkách…"
            className="h-10 pl-9 text-sm"
          />
        </div>
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
          {OBDOBI.map((o) => (
            <button
              key={o.id}
              type="button"
              onClick={() => setFiltrObdobi(o.id)}
              className={cn(
                "shrink-0 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors",
                filtrObdobi === o.id
                  ? "border-transparent bg-brand-muted text-brand"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {o.label}
            </button>
          ))}
          <span className="mx-1 h-4 w-px shrink-0 bg-border" />
          <button
            type="button"
            onClick={() => setFiltrVysledek("vse")}
            className={cn(
              "shrink-0 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors",
              filtrVysledek === "vse"
                ? "border-transparent bg-secondary text-secondary-foreground"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            Všechny stavy
          </button>
          {VYSLEDKY_HOVORU.map((v) => (
            <button
              key={v}
              type="button"
              onClick={() => setFiltrVysledek(filtrVysledek === v ? "vse" : v)}
              className={cn(
                "shrink-0 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors",
                filtrVysledek === v
                  ? "border-transparent bg-brand text-brand-foreground"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {v}
            </button>
          ))}
        </div>
      </div>

      {chyba ? <p className="text-sm text-destructive">{chyba}</p> : null}
      {info ? <p className="text-sm text-brand">{info}</p> : null}

      {aktivniHovor && !detail ? (
        <PrehravacBar
          hovor={aktivniHovor}
          prehr={prehr}
          onToggle={() => void togglePlay(aktivniHovor.id)}
          onSeek={posunNa}
          onStop={zastav}
        />
      ) : null}

      <div className="overflow-hidden rounded-xl border bg-card">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b bg-muted/60 text-xs text-muted-foreground">
                <th className="w-12 px-2 py-2.5 text-center font-medium">Audio</th>
                <th className="whitespace-nowrap px-2.5 py-2.5 font-medium">Datum</th>
                <th className="whitespace-nowrap px-2.5 py-2.5 font-medium">Kontakt / Číslo</th>
                <th className="whitespace-nowrap px-2.5 py-2.5 font-medium">Lokace</th>
                <th className="whitespace-nowrap px-2.5 py-2.5 font-medium">Výsledek</th>
                <th className="whitespace-nowrap px-2.5 py-2.5 font-medium">Délka</th>
                <th className="min-w-[200px] px-2.5 py-2.5 font-medium">Shrnutí / Přepis</th>
                <th className="w-20 px-1 py-2.5" />
              </tr>
            </thead>
            <tbody>
              {zobrazene.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-sm text-muted-foreground">
                    {hovory.length === 0
                      ? "Zatím žádné nahrané hovory. Zavolej z Vodafone SIM nebo spusť zkušební nahrávku."
                      : "Žádný hovor neodpovídá filtru."}
                  </td>
                </tr>
              ) : (
                zobrazene.map((h) => {
                  const hraje = prehr.playingId === h.id && prehr.playing;
                  return (
                    <tr key={h.id} className="border-b last:border-b-0">
                      <td className="px-2 py-2 text-center align-top">
                        <Button
                          variant={hraje ? "brand" : "secondary"}
                          className="size-9 rounded-full p-0"
                          aria-label={hraje ? "Pozastavit přehrávání" : "Přehrát hovor"}
                          onClick={() => void togglePlay(h.id)}
                        >
                          {hraje ? <Pause className="size-4 fill-current" /> : <Play className="size-4 fill-current" />}
                        </Button>
                      </td>
                      <td className="whitespace-nowrap px-2.5 py-2 align-top text-xs text-muted-foreground">
                        {formatujDatumHovoru(h.timestamp)}
                      </td>
                      <td className="whitespace-nowrap px-2.5 py-2 align-top">
                        <button type="button" onClick={() => setDetailId(h.id)} className="text-left">
                          <div className="font-medium leading-tight">
                            {h.contactName || h.number || "Neznámé číslo"}
                          </div>
                          <div className="text-xs text-muted-foreground">
                            {h.contactName && h.number ? `${h.number} · ` : ""}
                            {smerPopisek(h.direction)}
                          </div>
                        </button>
                      </td>
                      <td className="whitespace-nowrap px-2.5 py-2 align-top text-xs text-muted-foreground">
                        {lokaceHovoru(h) || "—"}
                      </td>
                      <td className="whitespace-nowrap px-2.5 py-2 align-top">
                        <button type="button" onClick={() => setDetailId(h.id)}>
                          <Badge variant={h.outcome ? "brand" : "outline"}>
                            {h.outcome || "+ Stav"}
                          </Badge>
                        </button>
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
                            onClick={() => setDetailId(h.id)}
                            className={cn(
                              "line-clamp-3 text-left text-xs leading-relaxed hover:underline",
                              !h.summary && !h.transcript && "text-muted-foreground",
                            )}
                          >
                            {h.summary || h.transcript || "(bez rozpoznané řeči)"}
                          </button>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-1 py-2 align-top">
                        <div className="flex items-center">
                          <Button
                            variant="ghost"
                            className="size-9"
                            aria-label="Sdílet hovor"
                            onClick={() => void sdilejHovor(h)}
                          >
                            <Share2 className="size-4" />
                          </Button>
                          <Button
                            variant="ghost"
                            className="size-9 text-destructive"
                            aria-label="Smazat nahrávku"
                            onClick={() => setSmazat(h)}
                          >
                            <Trash2 className="size-4" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Detail hovoru: CRM, Gemini AI, úkoly do Kalendáře, Kontakty, sdílení & cloud */}
      <Dialog open={detail !== null} onOpenChange={(o) => !o && setDetailId(null)}>
        <DialogContent>
          <DialogTitle>
            {detail ? detail.contactName || detail.number || "Detail hovoru" : "Detail hovoru"}
          </DialogTitle>
          {detail && (
            <div className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-1 text-xs text-muted-foreground">
                <span>{formatujDatumHovoru(detail.timestamp)}</span>
                <span>
                  {formatujDelku(detail.durationSec)} · {detail.simName}
                </span>
              </div>
              {lokaceHovoru(detail) ? (
                <p className="text-xs text-muted-foreground">Lokace: {lokaceHovoru(detail)}</p>
              ) : null}

              {/* Mini CRM: Výsledek + Poznámka */}
              <div className="flex flex-col gap-2 rounded-lg border p-3">
                <span className="text-xs font-medium text-muted-foreground">Výsledek hovoru (CRM)</span>
                <div className="flex flex-wrap gap-1.5">
                  {VYSLEDKY_HOVORU.map((v) => (
                    <button
                      key={v}
                      type="button"
                      onClick={() => void ulozitVysledek(detail, v)}
                      className={cn(
                        "rounded-full border px-2.5 py-1 text-xs font-medium transition-colors",
                        detail.outcome === v
                          ? "border-transparent bg-brand text-brand-foreground"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {v}
                    </button>
                  ))}
                </div>
                <div className="flex gap-2 pt-1">
                  <Input
                    value={poznamkaDraft}
                    onChange={(e) => setPoznamkaDraft(e.target.value)}
                    placeholder="Poznámka k hovoru…"
                    className="h-9 text-sm"
                  />
                  <Button variant="secondary" className="h-9 shrink-0 px-3 text-xs" onClick={() => void ulozitPoznamku(detail)}>
                    Uložit
                  </Button>
                </div>
                <Button
                  variant="outline"
                  className="h-9 justify-start gap-1.5 text-xs"
                  onClick={() => zapsatDoKontaktu(detail)}
                >
                  <UserPlus className="size-4 text-brand" /> Zapsat status do tabulky Kontakty
                </Button>
              </div>

              {/* Gemini AI: Přepis s mluvčími + Shrnutí + Úkoly */}
              <div className="flex flex-col gap-2 rounded-lg border p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-xs font-medium">
                    <Sparkles className="size-3.5 text-brand" /> Gemini AI
                  </span>
                  {!maGeminiKlic && (
                    <button type="button" onClick={doNastaveni} className="text-xs text-brand underline">
                      Nastavit API klíč
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="brand"
                    className="h-9 gap-1.5 text-xs"
                    disabled={aiPrace}
                    onClick={() => void spustGeminiAudio(detail)}
                  >
                    <Sparkles className="size-3.5" />
                    {aiPrace ? "Analyzuji…" : "Přepis (Já/Volaný) + shrnutí"}
                  </Button>
                  <Button
                    variant="outline"
                    className="h-9 gap-1.5 text-xs"
                    disabled={aiPrace || !detail.transcript}
                    onClick={() => void spustGeminiShrnuti(detail)}
                  >
                    Shrnout text
                  </Button>
                </div>

                {detail.summary ? (
                  <div className="whitespace-pre-wrap rounded-md bg-muted/50 p-2.5 text-xs leading-relaxed">
                    {detail.summary}
                  </div>
                ) : null}

                {detail.tasks && detail.tasks.length > 0 ? (
                  <div className="flex flex-col gap-1.5 pt-1">
                    <span className="text-xs font-medium text-muted-foreground">Domluvené úkoly / termíny</span>
                    {detail.tasks.map((u, idx) => {
                      const pridano = Boolean(pridaneUkoly[`${detail.id}:${idx}`]);
                      return (
                        <div key={`${u.title}-${idx}`} className="flex items-center justify-between gap-2 rounded-md border px-2.5 py-2">
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-xs font-medium">{u.title}</div>
                            {(u.date || u.time) && (
                              <div className="text-[11px] text-muted-foreground">
                                {[u.date, u.time].filter(Boolean).join(" ")}
                              </div>
                            )}
                          </div>
                          <Button
                            variant={pridano ? "secondary" : "outline"}
                            className="h-8 shrink-0 gap-1 px-2 text-xs"
                            disabled={pridano}
                            onClick={() => pridatDoKalendare(u, idx, detail)}
                          >
                            {pridano ? <Check className="size-3.5" /> : <CalendarPlus className="size-3.5 text-brand" />}
                            {pridano ? "V kalendáři" : "Kalendář"}
                          </Button>
                        </div>
                      );
                    })}
                  </div>
                ) : null}
              </div>

              {/* Přepis s barevným rozlišením Já / Protistrana */}
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-muted-foreground">Přepis hovoru</span>
                  {detail.transcript &&
                  !rozdelMluvci(detail.transcript).some((r) => r.mluvci !== null) ? (
                    <button
                      type="button"
                      disabled={aiPrace}
                      onClick={() => void spustGeminiAudio(detail)}
                      className="text-[11px] text-brand underline disabled:opacity-50"
                    >
                      Rozlišit Já / Protistrana (Gemini)
                    </button>
                  ) : null}
                </div>
                <div className="flex max-h-60 flex-col gap-2 overflow-y-auto rounded-lg bg-muted/40 p-3 text-sm leading-relaxed">
                  {detail.transcript ? (
                    rozdelMluvci(detail.transcript).map((r, i) =>
                      r.mluvci === "ja" ? (
                        <div key={i} className="ml-6 flex flex-col items-end gap-0.5">
                          <span className="text-[10px] font-semibold uppercase tracking-wide text-brand">Já</span>
                          <div className="rounded-xl rounded-tr-sm bg-brand-muted px-3 py-1.5 text-sm text-foreground">
                            {r.text}
                          </div>
                        </div>
                      ) : r.mluvci === "protistrana" ? (
                        <div key={i} className="mr-6 flex flex-col items-start gap-0.5">
                          <span className="text-[10px] font-semibold uppercase tracking-wide text-amber-500">
                            {detail.contactName || "Protistrana"}
                          </span>
                          <div className="rounded-xl rounded-tl-sm border bg-card px-3 py-1.5 text-sm text-foreground">
                            {r.text}
                          </div>
                        </div>
                      ) : (
                        <p key={i} className="whitespace-pre-wrap text-sm">
                          {r.text}
                        </p>
                      ),
                    )
                  ) : (
                    <span className="text-muted-foreground">(bez rozpoznané řeči)</span>
                  )}
                </div>
              </div>

              {prehr.playingId === detail.id ? (
                <PrehravacBar
                  hovor={detail}
                  prehr={prehr}
                  onToggle={() => void togglePlay(detail.id)}
                  onSeek={posunNa}
                  onStop={zastav}
                />
              ) : null}

              {/* Akce: Přehrát, Sdílet, Cloud, Přepis v telefonu */}
              <div className="flex flex-wrap gap-2">
                <Button variant="brand" className="h-10 gap-1.5 text-xs" onClick={() => void togglePlay(detail.id)}>
                  {prehr.playingId === detail.id && prehr.playing ? (
                    <Pause className="size-3.5" />
                  ) : (
                    <Play className="size-3.5" />
                  )}
                  {prehr.playingId === detail.id && prehr.playing ? "Pozastavit" : "Přehrát"}
                </Button>
                <Button variant="outline" className="h-10 gap-1.5 text-xs" onClick={() => void sdilejHovor(detail)}>
                  <Share2 className="size-3.5" /> Sdílet (.wav + text)
                </Button>
                <Button
                  variant="outline"
                  className="h-10 gap-1.5 text-xs"
                  disabled={cloudPrace}
                  onClick={() => void nahratDoCloudu(detail)}
                >
                  <CloudUpload className="size-3.5" />
                  {cloudPrace ? "Nahrávám…" : detail.audioUrl ? "V cloudu (znovu)" : "Do cloudu (PC)"}
                </Button>
                <Button
                  variant="ghost"
                  className="h-10 gap-1.5 text-xs"
                  onClick={() => {
                    void prepisHovorZnovu(detail.id);
                    setDetailId(null);
                  }}
                >
                  <RefreshCw className="size-3.5" /> Přepsat v telefonu
                </Button>
              </div>
              {detail.audioUrl ? (
                <p className="truncate text-[11px] text-muted-foreground">Cloud audio uloženo (v tabulce pro PC).</p>
              ) : null}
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

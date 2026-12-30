"use client";

import * as React from "react";
import {
  AlertCircle,
  ChevronRight,
  CalendarPlus,
  Check,
  CloudUpload,
  Mic,
  Pause,
  PhoneOutgoing,
  Play,
  Phone,
  PhoneIncoming,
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
import { Cip, Prazdno, Prepinac, Sbalena } from "@/components/ui/casti";
import { Dialog, DialogContent, DialogTitle, PotvrzeniDialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { ToggleRow } from "@/components/ui/switch-pill";
import {
  analyzujAudioGemini,
  analyzujPrepisGemini,
  dalsiDoCloudu,
  nactiGeminiKlic,
  nahrajAudioDoSupabase,
  pouzivatGeminiAudio,
  pridejUkolDoKalendare,
  smazAudioZeSupabase,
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
  nastavAutoReproduktor,
  nastavPrichoziHovory,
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
  type StavPrehravani,
  type VysledekHovoru,
} from "@/lib/hovory";
import { nastavNahravani, sladNahravani, type StavNahravani } from "@/lib/hovory-program";
import { isNative } from "@/lib/native";
import { prihlasenJako } from "@/lib/supabase";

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
    <div className="flex flex-col gap-2 rounded-2xl border border-brand/40 bg-card p-3">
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
  const [stav, setStav] = React.useState<StavNahravani | null>(null);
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
  const fileInputRef = React.useRef<HTMLInputElement>(null);
  const autoZpracovane = React.useRef(new Set<string>());
  const autoPrepsane = React.useRef(new Set<string>());
  const autoNahrane = React.useRef(new Set<string>());

  const native = isNative();
  const detail = hovory.find((h) => h.id === detailId) ?? null;

  React.useEffect(() => {
    setPoznamkaDraft(detail?.note ?? "");
  }, [detail?.id, detail?.note]);
  // Hlášky patří k tomu, co je zrovna otevřené (uložení poznámky je nesmí smazat, jiný hovor ano).
  React.useEffect(() => {
    setInfo("");
    setChyba("");
  }, [detailId]);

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
      // Program nahrávku jen uloží, přepis umí spustit až appka.
      for (const h of list) {
        if (h.audioSource !== "PROGRAM" || h.transcriptStatus !== "pending" || autoPrepsane.current.has(h.id)) continue;
        autoPrepsane.current.add(h.id);
        void prepisHovorZnovu(h.id);
      }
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
      const [s, list] = await Promise.all([sladNahravani(), nactiHovory()]);
      setStav(s);
      if (!s.playingId) setPrehr(PRAZDNE_PREHR);
      zpracujNoveHovory(list);
    } catch (e) {
      setChyba(e instanceof Error ? e.message : String(e));
    }
  }, [zpracujNoveHovory]);

  React.useEffect(() => {
    void obnov();
    let cleanup = () => {};
    let pryc = false;
    let podruhe: ReturnType<typeof setTimeout> | undefined;
    void odebirejHovory(
      (list) => zpracujNoveHovory(list),
      (p) => setPrehr(p),
    ).then((fn) => {
      // odchod ze záložky dřív, než se posluchač připojí
      if (pryc) fn();
      else cleanup = fn;
    });

    const priNavratu = () => {
      if (document.visibilityState !== "visible") return;
      void obnov();
      // Program ukládá hovor pár vteřin po zavěšení, appka se o tom sama nedozví.
      clearTimeout(podruhe);
      podruhe = setTimeout(() => void obnov(), 6000);
    };
    document.addEventListener("visibilitychange", priNavratu);
    return () => {
      pryc = true;
      clearTimeout(podruhe);
      cleanup();
      document.removeEventListener("visibilitychange", priNavratu);
      void zastavPrehravani();
    };
  }, [obnov, zpracujNoveHovory]);

  const nahratDoCloudu = React.useCallback(async (h: HovorZaznam) => {
    setCloudPrace(true);
    try {
      const { base64, fileName } = await nactiAudioBase64(h.id);
      const url = await nahrajAudioDoSupabase(base64, fileName);
      await upravMetaHovoru(h.id, { audioUrl: url });
      return true;
    } catch (e) {
      setChyba(e instanceof Error ? e.message : String(e));
      return false;
    } finally {
      setCloudPrace(false);
    }
  }, []);

  // Nahrávky jdou do databáze samy, jedna po druhé. Co neprojde, zkusí se znovu při dalším otevření záložky.
  React.useEffect(() => {
    if (!native || cloudPrace) return;
    const dalsi = dalsiDoCloudu(hovory, autoNahrane.current);
    if (!dalsi) return;
    void prihlasenJako().then((kdo) => {
      if (!kdo || autoNahrane.current.has(dalsi.id)) return;
      autoNahrane.current.add(dalsi.id);
      void nahratDoCloudu(dalsi);
    });
  }, [native, cloudPrace, hovory, nahratDoCloudu]);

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

  /** Volání do telefonu z tlačítek: chyba se ukáže, ne zmizí. */
  const zkus = (co: Promise<unknown>) => {
    setChyba("");
    void co.catch((e: unknown) => setChyba(e instanceof Error ? e.message : String(e)));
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

  const nahratZnovu = async (h: HovorZaznam) => {
    setChyba("");
    setInfo("");
    if (await nahratDoCloudu(h)) setInfo("Nahrávka je v databázi, přehraješ ji i na PC.");
  };

  const smazatVsude = async (h: HovorZaznam) => {
    if (h.audioUrl) await smazAudioZeSupabase(h.fileName);
    await smazHovor(h.id);
  };

  const pridatDoKalendare = (ukol: HovorUkol, idx: number, h: HovorZaznam) => {
    setChyba("");
    try {
      pridejUkolDoKalendare(ukol, h);
    } catch (e) {
      return setChyba(e instanceof Error ? e.message : String(e));
    }
    setPridaneUkoly((prev) => ({ ...prev, [`${h.id}:${idx}`]: true }));
    setInfo(`Přidáno do Kalendáře: ${ukol.title}`);
  };

  const zapsatDoKontaktu = (h: HovorZaznam) => {
    setChyba("");
    try {
      setInfo(zapisDoTabulkyKontakty({ ...h, note: poznamkaDraft.trim() }));
    } catch (e) {
      setChyba(e instanceof Error ? e.message : String(e));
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
      const number = file.name.replace(/\.[^.]+$/, "");
      await importujAudioHovoru({
        id: `imp_${Date.now()}`,
        timestamp: file.lastModified || Date.now(),
        number,
        contactName: "",
        location: odhadLokaceCisla(number),
        durationSec: 1,
        direction: "outgoing",
        simName: "Import audia",
        fileName: file.name,
        base64,
      });
      setInfo(`Nahrávka „${file.name}“ importována do tabulky.`);
      void obnov();
    } catch (e) {
      setChyba(e instanceof Error ? e.message : String(e));
    }
  };

  const hlasky = (
    <>
      {chyba ? <p role="alert" className="px-1 text-sm text-destructive">{chyba}</p> : null}
      {info ? <p role="status" className="px-1 text-sm text-brand">{info}</p> : null}
    </>
  );

  return (
    <div className="flex flex-col gap-3 px-4 pb-4">
      {native ? (
        <>
          {chybiOpravneni ? (
            <Button variant="brand" className="h-12" onClick={() => zkus(pozadejOpravneniHovoru().then(sladNahravani).then(setStav))}>
              <ShieldCheck /> Povolit oprávnění k nahrávání
            </Button>
          ) : null}
          {stav && !stav.program && !stav.accessibilityEnabled ? (
            <Button variant="secondary" className="h-12" onClick={() => zkus(otevriUsnadneni())}>
              <AlertCircle className="text-destructive" /> Zapnout Usnadnění pro nahrávání
            </Button>
          ) : null}
          <Sbalena
            icon={Mic}
            nadpis={stav?.recording ? "Nahrávám hovor…" : stav?.monitoring ? "Nahrávání zapnuté" : "Nahrávání vypnuté"}
            stav={
              stav?.vodafoneSim
                ? `${stav.vodafoneSim.carrierName} · SIM ${stav.vodafoneSim.slotIndex + 1} · ${stav.includeIncoming ? "odchozí i příchozí" : "odchozí hovory"}`
                : chybiOpravneni
                  ? "Povol telefon, ať jde SIM poznat"
                  : stav
                    ? "SIM karta Vodafone nebyla nalezena"
                    : "Zjišťuji…"
            }
          >
            <div className="flex flex-col">
              <ToggleRow label="Nahrávat hovory z Vodafone" on={stav?.enabled ?? false} onToggle={() => zkus(nastavNahravani(!stav?.enabled).then(setStav))} />
              <ToggleRow
                label="I příchozí hovory"
                hint="Jinak jen odchozí"
                on={stav?.includeIncoming ?? false}
                onToggle={() => zkus(nastavPrichoziHovory(!stav?.includeIncoming).then(sladNahravani).then(setStav))}
              />
              {stav?.program ? null : (
                <ToggleRow
                  label="Hlasitý odposlech"
                  hint="Zapne reproduktor, aby byla slyšet i druhá strana"
                  on={stav?.autoSpeakerphone ?? true}
                  onToggle={() => zkus(nastavAutoReproduktor(!(stav?.autoSpeakerphone ?? true)).then(sladNahravani).then(setStav))}
                />
              )}
            </div>
            {stav ? (
              <p className="text-sm text-muted-foreground">
                {stav.program
                  ? "Nahrává se přímo z linky: obě strany, i do sluchátek a bez reproduktoru."
                  : "Program na nahrávání z linky neběží (po restartu telefonu se musí spustit znovu). Připoj telefon k počítači a spusť npm run hovory. Zatím se nahrává jen mikrofonem."}
              </p>
            ) : null}
            <div className="grid grid-cols-2 gap-2">
              <Button variant="secondary" className="h-11" disabled={testBezi || chybiOpravneni} onClick={() => void spustitTest()}>
                <Mic /> {testBezi ? "Nahrávám…" : "Zkouška 4 s"}
              </Button>
              <Button variant="secondary" className="h-11" onClick={() => fileInputRef.current?.click()}>
                <Upload /> Import audia
              </Button>
            </div>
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
          </Sbalena>
        </>
      ) : (
        <p className="rounded-2xl border bg-card p-4 text-sm text-muted-foreground">Nahrávání hovorů z Vodafone SIM funguje jen v appce v telefonu.</p>
      )}

      {hovory.length ? (
        <>
          <div className="flex gap-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input value={hledat} onChange={(e) => setHledat(e.target.value)} placeholder="Hledat v hovorech" aria-label="Hledat v hovorech" className="h-11 bg-card pl-9 text-base" />
            </div>
            <Button variant="secondary" className="size-11" aria-label="Otevřít jako tabulku" onClick={otevritVTabulkach}>
              <Sheet className="!size-5" />
            </Button>
            <Button variant="secondary" className="size-11" aria-label="Obnovit" onClick={() => void obnov()}>
              <RefreshCw className="!size-5" />
            </Button>
          </div>
          <Prepinac
            hodnoty={OBDOBI.map((o) => o.label)}
            hodnota={OBDOBI.find((o) => o.id === filtrObdobi)!.label}
            nastav={(l) => setFiltrObdobi(OBDOBI.find((o) => o.label === l)!.id)}
            popis="Období"
          />
          <div className="-mx-4 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none]" role="group" aria-label="Výsledek hovoru">
            {VYSLEDKY_HOVORU.map((v) => (
              <Cip key={v} on={filtrVysledek === v} onClick={() => setFiltrVysledek(filtrVysledek === v ? "vse" : v)}>
                {v}
              </Cip>
            ))}
          </div>
        </>
      ) : null}

      {detail ? null : hlasky}

      {aktivniHovor && !detail ? (
        <PrehravacBar
          hovor={aktivniHovor}
          prehr={prehr}
          onToggle={() => void togglePlay(aktivniHovor.id)}
          onSeek={posunNa}
          onStop={zastav}
        />
      ) : null}

      {hovory.length === 0 ? (
        <Prazdno icon={Phone} nadpis="Zatím žádné hovory">
          <p>{native ? "Zavolej z Vodafone SIM nebo zkus zkušební nahrávku v části Nahrávání." : "Hovory sem pošle telefon, jakmile v něm otevřeš appku. Přihlášení je v Nastavení, tady i v telefonu."}</p>
        </Prazdno>
      ) : zobrazene.length === 0 ? (
        <p className="py-8 text-center text-sm text-muted-foreground">Žádný hovor neodpovídá filtru.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {zobrazene.map((h) => {
            const hraje = prehr.playingId === h.id && prehr.playing;
            const Smer = h.direction === "incoming" ? PhoneIncoming : PhoneOutgoing;
            return (
              <li key={h.id} className="flex items-start gap-3 rounded-2xl border bg-card p-3">
                {native ? (
                  <Button
                    variant={hraje ? "brand" : "secondary"}
                    className="size-11 shrink-0 rounded-full p-0"
                    aria-label={hraje ? "Pozastavit přehrávání" : `Přehrát hovor ${h.contactName || h.number}`}
                    onClick={() => void togglePlay(h.id)}
                  >
                    {hraje ? <Pause className="fill-current" /> : <Play className="fill-current" />}
                  </Button>
                ) : null}
                <button type="button" onClick={() => setDetailId(h.id)} className="flex min-w-0 flex-1 flex-col gap-1 text-left">
                  <span className="flex w-full items-center gap-2">
                    <span className="min-w-0 flex-1 truncate text-[15px] font-semibold">{h.contactName || h.number || "Neznámé číslo"}</span>
                    {h.outcome ? <Badge variant="brand">{h.outcome}</Badge> : null}
                  </span>
                  <span className="tabular flex items-center gap-1.5 text-xs text-muted-foreground">
                    <Smer className="size-3.5 shrink-0" aria-label={smerPopisek(h.direction)} />
                    <span className="truncate">
                      {[formatujDatumHovoru(h.timestamp), formatujDelku(h.durationSec), lokaceHovoru(h)].filter(Boolean).join(" · ")}
                    </span>
                  </span>
                  {h.transcriptStatus === "transcribing" || h.transcriptStatus === "pending" ? (
                    <span className="text-[13px] text-brand">Přepisuje se…</span>
                  ) : h.transcriptStatus === "error" ? (
                    <span className="line-clamp-2 text-[13px] text-destructive">{h.transcriptError || "Přepis se nepovedl"}</span>
                  ) : (
                    <span className="line-clamp-2 break-words text-[13px] leading-snug text-muted-foreground">{h.summary || h.transcript || "Bez rozpoznané řeči"}</span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {native && !maGeminiKlic ? (
        <button type="button" onClick={doNastaveni} className="flex min-h-14 items-center gap-3 rounded-2xl border bg-card px-4 py-3 text-left">
          <Sparkles className="size-5 shrink-0 text-brand" />
          <span className="flex-1 text-sm text-muted-foreground">
            Přepisy a shrnutí (Gemini) se zapínají v Nastavení
          </span>
          <ChevronRight className="size-5 shrink-0 text-muted-foreground" />
        </button>
      ) : null}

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

              {hlasky}

              {/* Mini CRM: Výsledek + Poznámka */}
              {native ? (
                <div className="flex flex-col gap-2 rounded-xl bg-muted/50 p-3">
                  <span className="text-xs font-medium text-muted-foreground">Jak to dopadlo</span>
                  <div className="flex flex-wrap gap-1.5">
                    {VYSLEDKY_HOVORU.map((v) => (
                      <Cip key={v} on={detail.outcome === v} onClick={() => zkus(ulozitVysledek(detail, v))}>
                        {v}
                      </Cip>
                    ))}
                  </div>
                  <div className="flex gap-2 pt-1">
                    <Input
                      value={poznamkaDraft}
                      onChange={(e) => setPoznamkaDraft(e.target.value)}
                      placeholder="Poznámka k hovoru…"
                      className="h-11 text-sm"
                    />
                    <Button variant="secondary" className="h-11 shrink-0 px-3 text-xs" onClick={() => zkus(ulozitPoznamku(detail))}>
                      Uložit
                    </Button>
                  </div>
                  <Button
                    variant="outline"
                    className="h-11 justify-start gap-1.5 text-[13px]"
                    onClick={() => zapsatDoKontaktu(detail)}
                  >
                    <UserPlus className="size-4 text-brand" /> Zapsat status do tabulky Kontakty
                  </Button>
                </div>
              ) : detail.outcome || detail.note ? (
                <div className="flex flex-col items-start gap-1.5 rounded-xl bg-muted/50 p-3">
                  <span className="text-xs font-medium text-muted-foreground">Jak to dopadlo</span>
                  {detail.outcome ? <Badge variant="brand">{detail.outcome}</Badge> : null}
                  {detail.note ? <p className="select-text text-sm">{detail.note}</p> : null}
                </div>
              ) : null}

              {/* Gemini AI: Přepis s mluvčími + Shrnutí + Úkoly */}
              {native || detail.summary ? (
                <div className="flex flex-col gap-2 rounded-xl bg-muted/50 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 text-[13px] font-medium">
                      <Sparkles className="size-3.5 text-brand" /> Gemini AI
                    </span>
                    {native && !maGeminiKlic && (
                      <button type="button" onClick={doNastaveni} className="text-xs text-brand underline">
                        Nastavit API klíč
                      </button>
                    )}
                  </div>
                  {native ? (
                    <div className="flex flex-wrap gap-2">
                      <Button
                        variant="brand"
                        className="h-11 gap-1.5 text-[13px]"
                        disabled={aiPrace}
                        onClick={() => void spustGeminiAudio(detail)}
                      >
                        <Sparkles className="size-3.5" />
                        {aiPrace ? "Analyzuji…" : "Přepis (Já/Volaný) + shrnutí"}
                      </Button>
                      <Button
                        variant="outline"
                        className="h-11 gap-1.5 text-[13px]"
                        disabled={aiPrace || !detail.transcript}
                        onClick={() => void spustGeminiShrnuti(detail)}
                      >
                        Shrnout text
                      </Button>
                    </div>
                  ) : null}

                  {detail.summary ? (
                    <div className="select-text whitespace-pre-wrap rounded-xl bg-card p-3 text-sm leading-relaxed">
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
                              className="h-10 shrink-0 gap-1 px-2 text-xs"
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
              ) : null}

              {/* Přepis s barevným rozlišením Já / Protistrana */}
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-muted-foreground">Přepis hovoru</span>
                  {native &&
                  detail.transcript &&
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
                          <span className="text-[11px] font-semibold uppercase tracking-wide text-brand">Já</span>
                          <div className="rounded-xl rounded-tr-sm bg-brand-muted px-3 py-1.5 text-sm text-foreground">
                            {r.text}
                          </div>
                        </div>
                      ) : r.mluvci === "protistrana" ? (
                        <div key={i} className="mr-6 flex flex-col items-start gap-0.5">
                          <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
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
              {native ? (
                <div className="flex flex-wrap gap-2">
                  <Button variant="brand" className="h-11 gap-1.5 text-[13px]" onClick={() => void togglePlay(detail.id)}>
                    {prehr.playingId === detail.id && prehr.playing ? (
                      <Pause className="size-3.5" />
                    ) : (
                      <Play className="size-3.5" />
                    )}
                    {prehr.playingId === detail.id && prehr.playing ? "Pozastavit" : "Přehrát"}
                  </Button>
                  <Button variant="outline" className="h-11 gap-1.5 text-[13px]" onClick={() => zkus(sdilejHovor(detail))}>
                    <Share2 className="size-3.5" /> Sdílet (.wav + text)
                  </Button>
                  <Button
                    variant="outline"
                    className="h-11 gap-1.5 text-[13px]"
                    disabled={cloudPrace}
                    onClick={() => void nahratZnovu(detail)}
                  >
                    <CloudUpload className="size-3.5" />
                    {cloudPrace ? "Nahrávám…" : detail.audioUrl ? "V cloudu (znovu)" : "Do cloudu (PC)"}
                  </Button>
                  <Button
                    variant="ghost"
                    className="h-11 gap-1.5 text-[13px]"
                    onClick={() => {
                      zkus(prepisHovorZnovu(detail.id));
                      setDetailId(null);
                    }}
                  >
                    <RefreshCw className="size-3.5" /> Přepsat v telefonu
                  </Button>
                  <Button
                    variant="ghost"
                    className="h-11 gap-1.5 text-[13px] text-destructive"
                    onClick={() => {
                      setDetailId(null);
                      setSmazat(detail);
                    }}
                  >
                    <Trash2 className="size-3.5" /> Smazat
                  </Button>
                </div>
              ) : detail.audioUrl ? (
                <audio controls preload="none" src={detail.audioUrl} className="w-full" />
              ) : (
                <p className="text-xs text-muted-foreground">Nahrávka je zatím jen v telefonu. Do databáze ji pošle appka v telefonu, když v ní otevřeš Hovory.</p>
              )}
              {native && detail.audioUrl ? (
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
          if (smazat) zkus(smazatVsude(smazat));
        }}
      />
    </div>
  );
}

/**
 * Most k nativnímu Android pluginu `CallRecorder` (nahrávání hovorů z Vodafone SIM,
 * přehrávání WAV a automatický přepis) + synchronizace do tabulky „Hovory Vodafone“ v Tabulkách.
 */
import { registerPlugin, type PluginListenerHandle } from "@capacitor/core";
import { isNative } from "./native";
import { naplanuj } from "./sync";
import { nactiTabulky, novyList, ulozTabulky, type List, type Tabulka } from "./tabulky";

export type StavPrepisu = "pending" | "transcribing" | "done" | "error";

export interface HovorZaznam {
  id: string;
  timestamp: number;
  number: string;
  contactName: string;
  durationSec: number;
  direction: "outgoing" | "incoming" | "test" | string;
  simName: string;
  audioPath: string;
  fileName: string;
  fileSize: number;
  audioSource?: string;
  transcript: string;
  transcriptStatus: StavPrepisu;
  transcriptError: string;
}

export interface VodafoneSimInfo {
  subId: number;
  slotIndex: number;
  carrierName: string;
  displayName: string;
  number: string;
}

export interface StavHovoru {
  enabled: boolean;
  monitoring: boolean;
  recording: boolean;
  includeIncoming: boolean;
  accessibilityEnabled: boolean;
  permissions: {
    audio: boolean;
    phoneState: boolean;
    callLog: boolean;
    contacts: boolean;
    notifications: boolean;
  };
  vodafoneSim: VodafoneSimInfo | null;
  playingId: string | null;
}

interface CallRecorderPluginApi {
  getStatus(): Promise<StavHovoru>;
  requestAllPermissions(): Promise<StavHovoru>;
  openAccessibilitySettings(): Promise<void>;
  setMonitoring(opts: { enabled: boolean }): Promise<StavHovoru>;
  setIncludeIncoming(opts: { enabled: boolean }): Promise<StavHovoru>;
  listCalls(): Promise<{ calls: HovorZaznam[] }>;
  playCall(opts: { id: string }): Promise<{ playingId: string | null; durationMs?: number }>;
  stopPlayback(): Promise<{ playingId: string | null }>;
  transcribeCall(opts: { id: string }): Promise<void>;
  deleteCall(opts: { id: string }): Promise<{ deleted: boolean }>;
  testRecord(opts?: { durationSec?: number }): Promise<{ started: boolean; durationSec: number }>;
  addListener(
    eventName: "callsUpdated",
    listenerFunc: (data: { calls: HovorZaznam[] }) => void,
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: "playbackState",
    listenerFunc: (data: { playingId: string | null; playing: boolean }) => void,
  ): Promise<PluginListenerHandle>;
}

const CallRecorder = registerPlugin<CallRecorderPluginApi>("CallRecorder");

export const HOVORY_TABULKA_ID = "hovory-vodafone";
export const HOVORY_TABULKA_NAZEV = "Hovory Vodafone";

const ZAHLAVI = ["Datum", "Číslo", "Kontakt", "Směr", "Délka", "SIM", "Audio", "Přepis"] as const;

export function formatujDelku(sekundy: number): string {
  const s = Math.max(0, Math.round(sekundy));
  const hod = Math.floor(s / 3600);
  const min = Math.floor((s % 3600) / 60);
  const sek = s % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return hod > 0 ? `${hod}:${pad(min)}:${pad(sek)}` : `${min}:${pad(sek)}`;
}

export function formatujDatumHovoru(timestamp: number): string {
  if (!timestamp || !Number.isFinite(timestamp)) return "";
  const d = new Date(timestamp);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getDate()}. ${d.getMonth() + 1}. ${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function smerPopisek(dir: string): string {
  if (dir === "outgoing") return "Odchozí";
  if (dir === "incoming") return "Příchozí";
  if (dir === "test") return "Test";
  return dir || "Odchozí";
}

export function textPrepisuDoTabulky(h: HovorZaznam): string {
  if (h.transcript && h.transcript.trim()) return h.transcript.trim();
  if (h.transcriptStatus === "transcribing") return "Přepisuje se…";
  if (h.transcriptStatus === "pending") return "Čeká na přepis…";
  if (h.transcriptStatus === "error") return h.transcriptError ? `Chyba: ${h.transcriptError}` : "Chyba přepisu";
  return "";
}

/**
 * Sestaví tabulku „Hovory Vodafone“ ve formátu `Tabulka`, aby byla rovnou dostupná
 * v záložce Tabulky, dala se exportovat do .xlsx a synchronizovala se se Supabase/PC.
 */
export function sestavTabulkuHovoru(hovory: HovorZaznam[], existujici?: Tabulka): Tabulka {
  const serazene = [...hovory].sort((a, b) => b.timestamp - a.timestamp);
  const bunky: Record<string, string> = {};
  ZAHLAVI.forEach((h, c) => {
    bunky[`0,${c}`] = h;
  });

  serazene.forEach((h, idx) => {
    const r = idx + 1;
    const radka = [
      formatujDatumHovoru(h.timestamp),
      h.number || "Neznámé číslo",
      h.contactName || "",
      smerPopisek(h.direction),
      formatujDelku(h.durationSec),
      h.simName || "Vodafone CZ",
      h.fileName || "",
      textPrepisuDoTabulky(h),
    ];
    radka.forEach((val, c) => {
      if (val !== "") bunky[`${r},${c}`] = val;
    });
  });

  const prvniListExistujici = existujici?.listy[0];
  const hlavniList: List = {
    ...(prvniListExistujici ? { id: prvniListExistujici.id, nazev: prvniListExistujici.nazev } : novyList("Hovory")),
    bunky,
    ...(prvniListExistujici?.sirky ? { sirky: prvniListExistujici.sirky } : {}),
  };

  const dalsiListy = existujici ? existujici.listy.slice(1) : [];
  return {
    id: HOVORY_TABULKA_ID,
    nazev: existujici?.nazev || HOVORY_TABULKA_NAZEV,
    listy: [hlavniList, ...dalsiListy],
    upraveno: Date.now(),
  };
}

function stejneBunky(a: Record<string, string>, b: Record<string, string>): boolean {
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  for (const k of ka) {
    if (a[k] !== b[k]) return false;
  }
  return true;
}

/**
 * Zapíše aktuální hovory do tabulky „Hovory Vodafone“ v `slave:tabulky` a naplánuje sync.
 * Vrací true, pokud se tabulka skutečně změnila.
 */
export function synchronizujTabulkuHovoru(hovory: HovorZaznam[]): boolean {
  const vsechny = nactiTabulky();
  const idx = vsechny.findIndex((t) => t.id === HOVORY_TABULKA_ID);
  const existujici = idx >= 0 ? vsechny[idx] : undefined;
  const nova = sestavTabulkuHovoru(hovory, existujici);

  if (existujici && stejneBunky(existujici.listy[0]?.bunky ?? {}, nova.listy[0].bunky)) {
    return false;
  }

  const dalsi = idx >= 0 ? vsechny.map((t, i) => (i === idx ? nova : t)) : [nova, ...vsechny];
  const ok = ulozTabulky(dalsi);
  if (ok) naplanuj("tabulky");
  return ok;
}

// --- Volání nativního pluginu (v prohlížeči vrací bezpečné výchozí hodnoty) ---

const WEB_STATUS: StavHovoru = {
  enabled: false,
  monitoring: false,
  recording: false,
  includeIncoming: false,
  accessibilityEnabled: false,
  permissions: { audio: false, phoneState: false, callLog: false, contacts: false, notifications: false },
  vodafoneSim: null,
  playingId: null,
};

export async function nactiStavHovoru(): Promise<StavHovoru> {
  if (!isNative()) return WEB_STATUS;
  return CallRecorder.getStatus();
}

export async function pozadejOpravneniHovoru(): Promise<StavHovoru> {
  if (!isNative()) return WEB_STATUS;
  return CallRecorder.requestAllPermissions();
}

export async function otevriUsnadneni(): Promise<void> {
  if (!isNative()) return;
  await CallRecorder.openAccessibilitySettings();
}

export async function nastavHlidaniHovoru(enabled: boolean): Promise<StavHovoru> {
  if (!isNative()) return WEB_STATUS;
  return CallRecorder.setMonitoring({ enabled });
}

export async function nastavPrichoziHovory(enabled: boolean): Promise<StavHovoru> {
  if (!isNative()) return WEB_STATUS;
  return CallRecorder.setIncludeIncoming({ enabled });
}

export async function nactiHovory(): Promise<HovorZaznam[]> {
  if (!isNative()) return [];
  const { calls } = await CallRecorder.listCalls();
  return Array.isArray(calls) ? calls : [];
}

export async function prehrajHovor(id: string): Promise<string | null> {
  if (!isNative()) return null;
  const res = await CallRecorder.playCall({ id });
  return res.playingId ?? null;
}

export async function zastavPrehravani(): Promise<void> {
  if (!isNative()) return;
  await CallRecorder.stopPlayback();
}

export async function prepisHovorZnovu(id: string): Promise<void> {
  if (!isNative()) return;
  await CallRecorder.transcribeCall({ id });
}

export async function smazHovor(id: string): Promise<void> {
  if (!isNative()) return;
  await CallRecorder.deleteCall({ id });
}

export async function spustTestNahravky(durationSec = 4): Promise<void> {
  if (!isNative()) return;
  await CallRecorder.testRecord({ durationSec });
}

export async function odebirejHovory(
  onCalls: (calls: HovorZaznam[]) => void,
  onPlayback?: (playingId: string | null) => void,
): Promise<() => void> {
  if (!isNative()) return () => {};
  const handles: PluginListenerHandle[] = [];
  handles.push(await CallRecorder.addListener("callsUpdated", ({ calls }) => onCalls(Array.isArray(calls) ? calls : [])));
  if (onPlayback) {
    handles.push(await CallRecorder.addListener("playbackState", ({ playingId }) => onPlayback(playingId ?? null)));
  }
  return () => {
    for (const h of handles) void h.remove();
  };
}

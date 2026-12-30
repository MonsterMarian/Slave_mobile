/**
 * Most k nativnímu Android pluginu `CallRecorder` (nahrávání hovorů z Vodafone SIM,
 * přehrávání WAV a automatický přepis) + synchronizace do tabulky „Hovory Vodafone“ v Tabulkách.
 */
import { registerPlugin, type PluginListenerHandle } from "@capacitor/core";
import { isNative } from "./native";
import { odebirej, upravMimoPohled } from "./sync";
import { nactiTabulky, novyList, ulozTabulky, type List, type Tabulka } from "./tabulky";

export type StavPrepisu = "pending" | "transcribing" | "done" | "error";

export const VYSLEDKY_HOVORU = ["Zájem", "Domluveno", "Zavolat později", "Nedovoláno", "Nezájem"] as const;
export type VysledekHovoru = (typeof VYSLEDKY_HOVORU)[number] | "";

export interface HovorUkol {
  title: string;
  date?: string;
  time?: string;
  note?: string;
}

export interface HovorZaznam {
  id: string;
  timestamp: number;
  number: string;
  contactName: string;
  location?: string;
  outcome?: VysledekHovoru;
  note?: string;
  summary?: string;
  tasks?: HovorUkol[];
  audioUrl?: string;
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
  autoSpeakerphone?: boolean;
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

export interface StavPrehravani {
  playingId: string | null;
  playing: boolean;
  positionMs: number;
  durationMs: number;
}

interface CallRecorderPluginApi {
  getStatus(): Promise<StavHovoru>;
  requestAllPermissions(): Promise<StavHovoru>;
  openAccessibilitySettings(): Promise<void>;
  setMonitoring(opts: { enabled: boolean }): Promise<StavHovoru>;
  setIncludeIncoming(opts: { enabled: boolean }): Promise<StavHovoru>;
  setAutoSpeakerphone(opts: { enabled: boolean }): Promise<StavHovoru>;
  listCalls(): Promise<{ calls: HovorZaznam[] }>;
  playCall(opts: { id: string }): Promise<StavPrehravani>;
  seekTo(opts: { positionMs: number }): Promise<StavPrehravani | void>;
  stopPlayback(): Promise<StavPrehravani>;
  transcribeCall(opts: { id: string }): Promise<void>;
  deleteCall(opts: { id: string }): Promise<{ deleted: boolean }>;
  updateCallMeta(opts: {
    id: string;
    outcome?: string;
    note?: string;
    summary?: string;
    tasks?: HovorUkol[];
    transcript?: string;
    transcriptStatus?: StavPrepisu;
    transcriptError?: string;
    audioUrl?: string;
  }): Promise<{ updated: boolean }>;
  readCallAudioBase64(opts: { id: string }): Promise<{ base64: string; fileName: string; mimeType: string; fileSize: number }>;
  shareCall(opts: { id: string; text?: string }): Promise<void>;
  importCallAudio(opts: {
    id: string;
    timestamp: number;
    number: string;
    contactName: string;
    location: string;
    durationSec: number;
    direction: string;
    simName: string;
    fileName: string;
    base64: string;
  }): Promise<{ id: string; fileName: string; fileSize: number }>;
  testRecord(opts?: { durationSec?: number }): Promise<{ started: boolean; durationSec: number }>;
  addListener(
    eventName: "callsUpdated",
    listenerFunc: (data: { calls: HovorZaznam[] }) => void,
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: "playbackState",
    listenerFunc: (data: StavPrehravani) => void,
  ): Promise<PluginListenerHandle>;
}

const CallRecorder = registerPlugin<CallRecorderPluginApi>("CallRecorder");

export const HOVORY_TABULKA_ID = "hovory-vodafone";
export const HOVORY_TABULKA_NAZEV = "Hovory Vodafone";

const ZAHLAVI = [
  "Datum",
  "Číslo",
  "Kontakt",
  "Lokace",
  "Směr",
  "Výsledek",
  "Poznámka",
  "Délka",
  "SIM",
  "Audio",
  "Shrnutí",
  "Přepis",
] as const;

export type ObdobiFiltr = "vse" | "dnes" | "7dni" | "30dni";

export interface FiltrHovoru {
  hledat: string;
  vysledek: VysledekHovoru | "vse";
  obdobi: ObdobiFiltr;
}

/** Fulltextové filtrování hovorů podle textu, výsledku a období. */
export function filtrujHovory(hovory: HovorZaznam[], filtr: FiltrHovoru, tedMs = Date.now()): HovorZaznam[] {
  const q = filtr.hledat.trim().toLowerCase();
  const dnesStart = new Date(tedMs);
  dnesStart.setHours(0, 0, 0, 0);
  const prahMs =
    filtr.obdobi === "dnes"
      ? dnesStart.getTime()
      : filtr.obdobi === "7dni"
        ? tedMs - 7 * 86_400_000
        : filtr.obdobi === "30dni"
          ? tedMs - 30 * 86_400_000
          : 0;

  return hovory.filter((h) => {
    if (prahMs > 0 && h.timestamp < prahMs) return false;
    if (filtr.vysledek !== "vse" && (h.outcome ?? "") !== filtr.vysledek) return false;
    if (!q) return true;
    const pole = [
      h.contactName,
      h.number,
      lokaceHovoru(h),
      h.outcome ?? "",
      h.note ?? "",
      h.summary ?? "",
      h.transcript ?? "",
    ];
    return pole.some((p) => p.toLowerCase().includes(q));
  });
}

export function sestavTextSdileny(h: HovorZaznam): string {
  const radky = [
    `Hovor: ${h.contactName || h.number || "Neznámé číslo"}${h.contactName && h.number ? ` (${h.number})` : ""}`,
    `Datum: ${formatujDatumHovoru(h.timestamp)} · Délka: ${formatujDelku(h.durationSec)}`,
  ];
  const lok = lokaceHovoru(h);
  if (lok) radky.push(`Lokace: ${lok}`);
  if (h.outcome) radky.push(`Výsledek: ${h.outcome}`);
  if (h.note) radky.push(`Poznámka: ${h.note}`);
  if (h.summary) radky.push(`\nShrnutí:\n${h.summary}`);
  if (h.transcript) radky.push(`\nPřepis:\n${h.transcript}`);
  return radky.join("\n");
}

export interface RadekPrepisu {
  mluvci: "ja" | "protistrana" | null;
  stitek: string;
  text: string;
}

/**
 * Rozdělí přepis po řádcích a rozpozná mluvčí („Já:“ vs „Volaný:“ / „Protistrana:“),
 * aby šlo v UI barevně a přehledně odlišit, kdo co řekl.
 */
export function rozdelMluvci(transcript: string): RadekPrepisu[] {
  if (!transcript || !transcript.trim()) return [];
  return transcript
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const mJa = /^(?:já|ja|volající|operátor)\s*:\s*(.*)$/i.exec(line);
      if (mJa) return { mluvci: "ja", stitek: "Já", text: mJa[1].trim() };
      const mDruhy = /^(?:volaný|volany|protistrana|klient|zákazník|zakaznik|druhá strana)\s*:\s*(.*)$/i.exec(line);
      if (mDruhy) return { mluvci: "protistrana", stitek: "Protistrana", text: mDruhy[1].trim() };
      return { mluvci: null, stitek: "", text: line };
    });
}

const CZ_KRAJE: Record<string, string> = {
  "31": "Česko – Středočeský kraj",
  "32": "Česko – Středočeský kraj",
  "35": "Česko – Karlovarský kraj",
  "37": "Česko – Plzeňský kraj",
  "38": "Česko – Jihočeský kraj",
  "39": "Česko – Jihočeský kraj",
  "41": "Česko – Ústecký kraj",
  "46": "Česko – Pardubický kraj",
  "47": "Česko – Ústecký kraj",
  "48": "Česko – Liberecký kraj",
  "49": "Česko – Královéhradecký kraj",
  "51": "Česko – Jihomoravský kraj",
  "53": "Česko – Jihomoravský kraj",
  "54": "Česko – Jihomoravský kraj",
  "55": "Česko – Moravskoslezský kraj",
  "56": "Česko – Vysočina",
  "57": "Česko – Zlínský kraj",
  "58": "Česko – Olomoucký kraj",
  "59": "Česko – Moravskoslezský kraj",
};

const ZAHRANICI: [string, string][] = [
  ["+421", "Slovensko"],
  ["+380", "Ukrajina"],
  ["+49", "Německo"],
  ["+43", "Rakousko"],
  ["+48", "Polsko"],
  ["+44", "Velká Británie"],
  ["+33", "Francie"],
  ["+39", "Itálie"],
  ["+34", "Španělsko"],
  ["+31", "Nizozemsko"],
  ["+41", "Švýcarsko"],
  ["+1", "USA / Kanada"],
];

/** Odhad lokace volaného čísla z předvolby (české kraje pevných linek, CZ mobil, zahraničí). */
export function odhadLokaceCisla(raw: string): string {
  if (!raw) return "";
  let c = raw.replace(/[\s\-()]/g, "");
  if (c.startsWith("00")) c = `+${c.slice(2)}`;
  if (!c) return "";

  const cz = c.startsWith("+420") ? c.slice(4) : !c.startsWith("+") && /^\d{9}$/.test(c) ? c : null;
  if (cz && /^\d{9}$/.test(cz)) {
    if (cz.startsWith("2")) return "Česko – Praha / Středočeský kraj";
    const kraj = CZ_KRAJE[cz.slice(0, 2)];
    if (kraj) return kraj;
    if (cz.startsWith("60") || cz.startsWith("7")) return "Česko (mobil)";
    if (cz.startsWith("800")) return "Česko (bezplatná linka)";
    return "Česko";
  }

  for (const [prefix, stat] of ZAHRANICI) {
    if (c.startsWith(prefix)) return stat;
  }
  return "";
}

export function lokaceHovoru(h: Pick<HovorZaznam, "location" | "number">): string {
  return h.location?.trim() || odhadLokaceCisla(h.number);
}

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
      h.number || CISLO_NEZNAME,
      h.contactName || "",
      lokaceHovoru(h),
      smerPopisek(h.direction),
      h.outcome || "",
      h.note || "",
      formatujDelku(h.durationSec),
      h.simName || "Vodafone CZ",
      h.audioUrl || h.fileName || "",
      h.summary || "",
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

const CISLO_NEZNAME = "Neznámé číslo";

/** Opak `sestavTabulkuHovoru`: na PC nahrávky nejsou, hovory se tam čtou ze synchronizované tabulky. */
export function hovoryZTabulky(tabulka: Tabulka | undefined): HovorZaznam[] {
  const bunky = tabulka?.listy[0]?.bunky ?? {};
  const radku = Math.max(0, ...Object.keys(bunky).map((k) => Number(k.split(",")[0])));
  const hovory: HovorZaznam[] = [];
  for (let r = 1; r <= radku; r++) {
    const b = (sloupec: (typeof ZAHLAVI)[number]) => bunky[`${r},${ZAHLAVI.indexOf(sloupec)}`] ?? "";
    const d = /^(\d+)\. (\d+)\. (\d+) (\d+):(\d+)$/.exec(b("Datum"));
    if (!d) continue;
    const audio = b("Audio");
    const vCloudu = audio.startsWith("https://");
    hovory.push({
      id: [b("Datum"), b("Číslo"), b("Délka"), audio].join("|"),
      timestamp: new Date(+d[3], +d[2] - 1, +d[1], +d[4], +d[5]).getTime(),
      number: b("Číslo") === CISLO_NEZNAME ? "" : b("Číslo"),
      contactName: b("Kontakt"),
      location: b("Lokace"),
      outcome: VYSLEDKY_HOVORU.find((v) => v === b("Výsledek")) ?? "",
      note: b("Poznámka"),
      summary: b("Shrnutí"),
      ...(vCloudu ? { audioUrl: audio } : {}),
      durationSec: b("Délka").split(":").reduce((s, x) => s * 60 + (Number(x) || 0), 0),
      direction: ["outgoing", "incoming", "test"].find((s) => smerPopisek(s) === b("Směr")) ?? b("Směr"),
      simName: b("SIM"),
      audioPath: "",
      fileName: vCloudu ? "" : audio,
      fileSize: 0,
      transcript: b("Přepis"),
      transcriptStatus: "done",
      transcriptError: "",
    });
  }
  return hovory;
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
 * Vrací true, pokud se tabulka skutečně změnila. Píše ji jen telefon, PC z ní hovory čte.
 */
export function synchronizujTabulkuHovoru(hovory: HovorZaznam[]): boolean {
  if (!isNative()) return false;
  if (!zmeniTabulkuHovoru(hovory)) return false;
  // Teprve teď se data čtou znovu: otevřený editor si před zápisem uložil, co měl rozepsané.
  return upravMimoPohled("tabulky", () => ulozTabulky(zmeniTabulkuHovoru(hovory) ?? nactiTabulky()));
}

/** Tabulky s doplněnými hovory, nebo null, když se nic nemění. */
function zmeniTabulkuHovoru(hovory: HovorZaznam[]): Tabulka[] | null {
  const vsechny = nactiTabulky();
  const idx = vsechny.findIndex((t) => t.id === HOVORY_TABULKA_ID);
  const existujici = idx >= 0 ? vsechny[idx] : undefined;
  const nova = sestavTabulkuHovoru(hovory, existujici);

  if (existujici && stejneBunky(existujici.listy[0]?.bunky ?? {}, nova.listy[0].bunky)) {
    return null;
  }
  return idx >= 0 ? vsechny.map((t, i) => (i === idx ? nova : t)) : [nova, ...vsechny];
}

// --- Volání nativního pluginu (v prohlížeči vrací bezpečné výchozí hodnoty, hovory z tabulky) ---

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

export async function nastavAutoReproduktor(enabled: boolean): Promise<StavHovoru> {
  if (!isNative()) return WEB_STATUS;
  return CallRecorder.setAutoSpeakerphone({ enabled });
}

export async function nactiHovory(): Promise<HovorZaznam[]> {
  if (!isNative()) return hovoryZTabulky(nactiTabulky().find((t) => t.id === HOVORY_TABULKA_ID));
  const { calls } = await CallRecorder.listCalls();
  return Array.isArray(calls) ? calls : [];
}

export async function prehrajHovor(id: string): Promise<StavPrehravani> {
  if (!isNative()) return { playingId: null, playing: false, positionMs: 0, durationMs: 0 };
  const res = await CallRecorder.playCall({ id });
  return {
    playingId: res.playingId ?? null,
    playing: Boolean(res.playing),
    positionMs: res.positionMs ?? 0,
    durationMs: res.durationMs ?? 0,
  };
}

export async function posunPrehravani(positionMs: number): Promise<void> {
  if (!isNative()) return;
  await CallRecorder.seekTo({ positionMs: Math.max(0, Math.round(positionMs)) });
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

export async function upravMetaHovoru(
  id: string,
  patch: Partial<Pick<HovorZaznam, "outcome" | "note" | "summary" | "tasks" | "transcript" | "transcriptStatus" | "transcriptError" | "audioUrl">>,
): Promise<void> {
  if (!isNative()) return;
  await CallRecorder.updateCallMeta({ id, ...patch });
}

export async function nactiAudioBase64(id: string): Promise<{ base64: string; fileName: string; mimeType: string; fileSize: number }> {
  if (!isNative()) throw new Error("Čtení audia funguje jen v Android aplikaci.");
  return CallRecorder.readCallAudioBase64({ id });
}

export async function sdilejHovor(h: HovorZaznam): Promise<void> {
  const text = sestavTextSdileny(h);
  if (isNative()) {
    await CallRecorder.shareCall({ id: h.id, text });
    return;
  }
  if (typeof navigator !== "undefined" && navigator.share) {
    await navigator.share({ title: `Hovor – ${h.contactName || h.number}`, text });
  }
}

export async function importujAudioHovoru(opts: {
  id: string;
  timestamp: number;
  number: string;
  contactName: string;
  location: string;
  durationSec: number;
  direction: string;
  simName: string;
  fileName: string;
  base64: string;
}): Promise<{ id: string; fileName: string; fileSize: number }> {
  if (!isNative()) throw new Error("Import audia funguje v Android aplikaci.");
  return CallRecorder.importCallAudio(opts);
}

export async function spustTestNahravky(durationSec = 4): Promise<void> {
  if (!isNative()) return;
  await CallRecorder.testRecord({ durationSec });
}

export async function odebirejHovory(
  onCalls: (calls: HovorZaznam[]) => void,
  onPlayback?: (stav: StavPrehravani) => void,
): Promise<() => void> {
  if (!isNative()) return odebirej("tabulky", () => void nactiHovory().then(onCalls));
  const handles: PluginListenerHandle[] = [];
  handles.push(await CallRecorder.addListener("callsUpdated", ({ calls }) => onCalls(Array.isArray(calls) ? calls : [])));
  if (onPlayback) {
    handles.push(
      await CallRecorder.addListener("playbackState", (data) =>
        onPlayback({
          playingId: data.playingId ?? null,
          playing: Boolean(data.playing),
          positionMs: data.positionMs ?? 0,
          durationMs: data.durationMs ?? 0,
        }),
      ),
    );
  }
  return () => {
    for (const h of handles) void h.remove();
  };
}

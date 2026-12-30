/**
 * Integrace s Gemini Free API (gemini-2.5-flash) pro hovory:
 * 1) Cloudový přepis WAV audia s rozlišením mluvčích (Já / Volaný) + shrnutí + úkoly v jednom dotazu.
 * 2) AI shrnutí a extrakce termínů/úkolů z existujícího přepisu.
 * 3) Zápis úkolu do Kalendáře (`slave:kalendar`), aktualizace tabulky `Kontakty` a upload WAV do Supabase Storage.
 */
import { klient } from "./supabase";
import { naplanuj } from "./sync";
import { nactiTabulky, nastavBunku, ulozTabulky } from "./tabulky";
import { klicDne, nactiUdalosti, ulozUdalosti, type Udalost } from "./udalosti";
import { noveId } from "./uloziste";
import type { HovorUkol, HovorZaznam, VysledekHovoru } from "./hovory";
import { VYSLEDKY_HOVORU } from "./hovory";

export const GEMINI_KEY_STORAGE = "slave:gemini-key";
export const GEMINI_AUDIO_STORAGE = "slave:gemini-audio";
const GEMINI_MODEL = "gemini-2.5-flash";

export function nactiGeminiKlic(): string {
  try {
    return (localStorage.getItem(GEMINI_KEY_STORAGE) ?? "").trim();
  } catch {
    return "";
  }
}

export function ulozGeminiKlic(klic: string): void {
  try {
    const c = klic.trim();
    if (c) localStorage.setItem(GEMINI_KEY_STORAGE, c);
    else localStorage.removeItem(GEMINI_KEY_STORAGE);
  } catch {}
}

export function pouzivatGeminiAudio(): boolean {
  try {
    return localStorage.getItem(GEMINI_AUDIO_STORAGE) === "1";
  } catch {
    return false;
  }
}

export function nastavGeminiAudio(on: boolean): void {
  try {
    if (on) localStorage.setItem(GEMINI_AUDIO_STORAGE, "1");
    else localStorage.removeItem(GEMINI_AUDIO_STORAGE);
  } catch {}
}

export interface GeminiAnalyzaVysledek {
  transcript?: string;
  summary: string;
  tasks: HovorUkol[];
  suggestedOutcome: VysledekHovoru;
}

const VALID_OUTCOMES = new Set<string>(VYSLEDKY_HOVORU);

export function parsujGeminiJson(rawText: string): GeminiAnalyzaVysledek {
  const cleaned = rawText
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  const parsed = JSON.parse(cleaned) as Record<string, unknown>;

  const summary =
    typeof parsed.summary === "string"
      ? parsed.summary.trim()
      : Array.isArray(parsed.summary)
        ? parsed.summary.map((x) => `• ${String(x).trim()}`).join("\n")
        : "";

  const rawTasks = Array.isArray(parsed.tasks) ? parsed.tasks : [];
  const tasks: HovorUkol[] = rawTasks
    .map((t): HovorUkol | null => {
      if (!t || typeof t !== "object") return null;
      const o = t as Record<string, unknown>;
      const title = typeof o.title === "string" ? o.title.trim() : "";
      if (!title) return null;
      const date = typeof o.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(o.date.trim()) ? o.date.trim() : "";
      const time = typeof o.time === "string" && /^\d{2}:\d{2}$/.test(o.time.trim()) ? o.time.trim() : "";
      const note = typeof o.note === "string" ? o.note.trim() : "";
      return { title, date, time, note };
    })
    .filter((x): x is HovorUkol => x !== null);

  const outcomeRaw = typeof parsed.suggestedOutcome === "string" ? parsed.suggestedOutcome.trim() : "";
  const suggestedOutcome = (VALID_OUTCOMES.has(outcomeRaw) ? outcomeRaw : "") as VysledekHovoru;
  const transcript = typeof parsed.transcript === "string" ? parsed.transcript.trim() : undefined;

  return { transcript, summary, tasks, suggestedOutcome };
}

export async function volejGemini(apiKey: string, parts: unknown[]): Promise<string> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [{ role: "user", parts }],
      generationConfig: {
        responseMimeType: "application/json",
        temperature: 0.2,
      },
    }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    candidates?: { content?: { parts?: { text?: string }[] } }[];
    error?: { message?: string };
  };
  if (!res.ok) {
    throw new Error(data.error?.message || `Gemini HTTP ${res.status}`);
  }
  const text = data.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
  if (!text) throw new Error("Gemini vrátilo prázdnou odpověď.");
  return text;
}

/**
 * Pošle WAV nahrávku přímo do Gemini 2.5 Flash: vrátí český přepis s rozlišením
 * mluvčích (Já / Volaný), 2–3 body shrnutí, domluvené úkoly/termíny a doporučený výsledek.
 */
export async function analyzujAudioGemini(
  base64Wav: string,
  mimeType: string,
  apiKey: string,
  dnesniDatum = klicDne(new Date()),
): Promise<GeminiAnalyzaVysledek> {
  const prompt = [
    `Dnešní datum je ${dnesniDatum}.`,
    "Analyzuj tuto telefonní nahrávku v češtině a vrať POUZE platný JSON objekt s těmito poli:",
    '{ "transcript": string, "summary": string, "tasks": [{ "title": string, "date": "YYYY-MM-DD nebo prázdný řetězec", "time": "HH:MM nebo prázdný řetězec", "note": string }], "suggestedOutcome": "Zájem" | "Domluveno" | "Zavolat později" | "Nedovoláno" | "Nezájem" | "" }',
    "Pravidla:",
    "- transcript: přesný český přepis s rozlišením mluvčích na nových řádcích PŘESNĚ ve formátu 'Já: ...' (volající, bližší/hlasitější hlas u mikrofonu telefonu) a 'Protistrana: ...' (druhý člověk na lince z reproduktoru). Každá změna mluvčího na nový řádek. Pokud v nahrávce není žádná řeč, vrať '(bez rozpoznané řeči)'.",
    "- summary: stručné české shrnutí v 2–3 odrážkách (každá odrážka na novém řádku začínající '• ').",
    "- tasks: konkrétní domluvené termíny, schůzky nebo úkoly (jinak prázdné pole []).",
    "- suggestedOutcome: vyber nejvhodnější stav hovoru, nebo prázdný řetězec.",
  ].join("\n");

  const text = await volejGemini(apiKey, [
    { text: prompt },
    { inline_data: { mime_type: mimeType || "audio/wav", data: base64Wav } },
  ]);
  return parsujGeminiJson(text);
}

/** AI shrnutí + úkoly + doporučený výsledek z již hotového přepisu. */
export async function analyzujPrepisGemini(
  transcript: string,
  apiKey: string,
  dnesniDatum = klicDne(new Date()),
): Promise<GeminiAnalyzaVysledek> {
  const prompt = [
    `Dnešní datum je ${dnesniDatum}.`,
    "Z následujícího českého přepisu telefonního hovoru vrať POUZE platný JSON objekt:",
    '{ "summary": string, "tasks": [{ "title": string, "date": "YYYY-MM-DD nebo prázdný řetězec", "time": "HH:MM nebo prázdný řetězec", "note": string }], "suggestedOutcome": "Zájem" | "Domluveno" | "Zavolat později" | "Nedovoláno" | "Nezájem" | "" }',
    "- summary: stručné české shrnutí v 2–3 odrážkách ('• ...').",
    "- tasks: konkrétní domluvené schůzky, zavolání zpět nebo úkoly (jinak []).",
    "",
    "Přepis:",
    transcript,
  ].join("\n");

  const text = await volejGemini(apiKey, [{ text: prompt }]);
  return parsujGeminiJson(text);
}

export async function overGeminiKlic(apiKey: string): Promise<void> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}?key=${encodeURIComponent(apiKey.trim())}`;
  const res = await fetch(url);
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
    throw new Error(data.error?.message || `Neplatný klíč (HTTP ${res.status})`);
  }
}

/** Přidá extrahovaný úkol/termín přímo do Kalendáře a naplánuje sync. */
export function pridejUkolDoKalendare(ukol: HovorUkol, hovor: Pick<HovorZaznam, "contactName" | "number">): Udalost {
  const den = ukol.date && /^\d{4}-\d{2}-\d{2}$/.test(ukol.date) ? ukol.date : klicDne(new Date());
  const cas = ukol.time && /^\d{2}:\d{2}$/.test(ukol.time) ? ukol.time : "";
  const kdo = hovor.contactName || hovor.number || "Hovor Vodafone";
  const nova: Udalost = {
    id: noveId(),
    nazev: ukol.title,
    od: den,
    do: den,
    celyDen: !cas,
    casOd: cas,
    casDo: "",
    misto: "",
    poznamka: [kdo, ukol.note].filter(Boolean).join(" – "),
  };
  const stavajici = nactiUdalosti();
  if (!ulozUdalosti([...stavajici, nova])) throw new Error("Nepodařilo se uložit, úložiště telefonu je plné.");
  naplanuj("udalosti");
  return nova;
}

const jenCislice = (s: string) => s.replace(/\D/g, "").slice(-9);

/**
 * Zapíše nebo aktualizuje status hovoru do tabulky „Kontakty“ (pokud existuje v `slave:tabulky`).
 * Vrací popisek výsledku, co se udělalo.
 */
export function zapisDoTabulkyKontakty(hovor: Pick<HovorZaznam, "contactName" | "number" | "outcome" | "note" | "summary">): string {
  const tabulky = nactiTabulky();
  const idx = tabulky.findIndex((t) => t.nazev.trim().toLowerCase() === "kontakty");
  if (idx < 0) {
    return "Tabulka „Kontakty“ nebyla nalezena – vytvoř ji v Tabulkách.";
  }

  const tab = tabulky[idx];
  const list = tab.listy[0];
  // Najdi indexy sloupců v hlavičce (řádek 0)
  let colJmeno = 1;
  let colTel = 2;
  let colStatus = 3;
  let maxRow = 0;
  for (const [k, v] of Object.entries(list.bunky)) {
    const [r, c] = k.split(",").map(Number);
    if (r > maxRow) maxRow = r;
    if (r === 0) {
      const h = v.trim().toLowerCase();
      if (h.includes("jméno") || h.includes("jmeno") || h.includes("název") || h.includes("nazev")) colJmeno = c;
      else if (h.includes("tel") || h.includes("číslo") || h.includes("cislo")) colTel = c;
      else if (h.includes("status") || h.includes("stav") || h.includes("výsledek")) colStatus = c;
    }
  }

  const targetDigits = jenCislice(hovor.number || "");
  const targetName = (hovor.contactName || "").trim().toLowerCase();
  let matchedRow = -1;

  for (let r = 1; r <= maxRow; r++) {
    const rowTel = jenCislice(list.bunky[`${r},${colTel}`] ?? "");
    const rowName = (list.bunky[`${r},${colJmeno}`] ?? "").trim().toLowerCase();
    if ((targetDigits.length >= 6 && rowTel === targetDigits) || (targetName && rowName === targetName)) {
      matchedRow = r;
      break;
    }
  }

  const novyStatus = [hovor.outcome, hovor.note].filter(Boolean).join(" – ") || hovor.summary?.split("\n")[0] || "Voláno";
  let upravenyList = list;
  let akce = "";

  if (matchedRow >= 1) {
    upravenyList = nastavBunku(upravenyList, matchedRow, colStatus, novyStatus);
    akce = `Aktualizován řádek ${matchedRow + 1} v tabulce Kontakty.`;
  } else {
    const r = maxRow + 1;
    upravenyList = nastavBunku(upravenyList, r, 0, String(r));
    if (hovor.contactName) upravenyList = nastavBunku(upravenyList, r, colJmeno, hovor.contactName);
    if (hovor.number) upravenyList = nastavBunku(upravenyList, r, colTel, hovor.number);
    upravenyList = nastavBunku(upravenyList, r, colStatus, novyStatus);
    akce = `Přidán nový řádek do tabulky Kontakty.`;
  }

  const dalsi = tabulky.map((t, i) =>
    i === idx ? { ...t, listy: [upravenyList, ...t.listy.slice(1)], upraveno: Date.now() } : t,
  );
  if (!ulozTabulky(dalsi)) throw new Error("Nepodařilo se uložit, úložiště telefonu je plné.");
  naplanuj("tabulky");
  return akce;
}

/**
 * Nahraje WAV soubor do Supabase Storage bucketu `hovory` a vrátí podepsaný odkaz (platnost 1 rok)
 * pro přehrávání i z PC.
 */
export async function nahrajAudioDoSupabase(base64: string, fileName: string): Promise<string> {
  const sb = klient();
  const { data: sessionData } = await sb.auth.getSession();
  const userId = sessionData.session?.user?.id;
  if (!userId) {
    throw new Error("Nejdřív se přihlas v Nastavení → Synchronizace s PC.");
  }

  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);

  const storagePath = `${userId}/${fileName}`;
  const { error: uploadErr } = await sb.storage.from("hovory").upload(storagePath, bytes, {
    contentType: "audio/wav",
    upsert: true,
  });
  if (uploadErr) {
    if (/bucket/i.test(uploadErr.message)) {
      throw new Error("V Supabase chybí úložiště nahrávek. Spusť konec souboru supabase/schema.sql v SQL Editoru.");
    }
    throw new Error(`Nahrání audia selhalo: ${uploadErr.message}`);
  }

  const { data: signed, error: signErr } = await sb.storage.from("hovory").createSignedUrl(storagePath, 60 * 60 * 24 * 365);
  if (signErr) throw new Error(`Odkaz na nahrávku nejde vytvořit: ${signErr.message}`);
  return signed.signedUrl;
}

export async function smazAudioZeSupabase(fileName: string): Promise<void> {
  const sb = klient();
  const userId = (await sb.auth.getSession()).data.session?.user?.id;
  if (!userId) throw new Error("Nahrávka je i v databázi. Nejdřív se přihlas v Nastavení → Synchronizace s PC.");
  const { error } = await sb.storage.from("hovory").remove([`${userId}/${fileName}`]);
  if (error) throw new Error(`Smazání z databáze selhalo: ${error.message}`);
}

/** Další nahrávka, která v databázi ještě není (zkušební nahrávky se neposílají). */
export function dalsiDoCloudu(hovory: HovorZaznam[], zkusene: Set<string>): HovorZaznam | undefined {
  return hovory.find((h) => !h.audioUrl && h.direction !== "test" && !zkusene.has(h.id));
}

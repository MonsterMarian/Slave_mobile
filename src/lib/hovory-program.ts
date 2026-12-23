/**
 * Program v telefonu, který nahrává hovory přímo z linky (`telefon/HovoryProgram.java`, spouští `npm run hovory`).
 *
 * Nahrává vždy jen jeden: když program běží, vlastní hlídání appky (mikrofon + reproduktor) se vypne,
 * a když neběží (třeba po restartu telefonu), zase se zapne. Přepínač v appce platí pro oba.
 */
import { Directory, Encoding, Filesystem } from "@capacitor/filesystem";
import { nactiStavHovoru, nastavHlidaniHovoru, type StavHovoru } from "./hovory";
import { isNative } from "./native";

const ADRESA = "http://127.0.0.1:47811/";
/** Uživatelův přepínač v době, kdy nahrává program („1" zapnuto, „0" vypnuto); chybí, když nahrává appka. */
const PREVZATO_KEY = "slave:hovory:program";
/** Soubor, podle kterého program pozná, že nahrávat nemá. */
const VYPNUTO = { path: "hovory-vypnuto", directory: Directory.Data };

export interface StavNahravani extends StavHovoru {
  program: boolean;
}

async function zeptejSeProgramu(): Promise<{ bezi: boolean; nahrava: boolean }> {
  try {
    const res = await fetch(ADRESA, { cache: "no-store", signal: AbortSignal.timeout(1500) });
    return (await res.json()) as { bezi: boolean; nahrava: boolean };
  } catch {
    return { bezi: false, nahrava: false };
  }
}

async function rekniProgramu(nahravat: boolean): Promise<void> {
  if (nahravat) await Filesystem.deleteFile(VYPNUTO).catch(() => {}); // nejde smazat = není tam
  else await Filesystem.writeFile({ ...VYPNUTO, data: "1", encoding: Encoding.UTF8 });
  localStorage.setItem(PREVZATO_KEY, nahravat ? "1" : "0");
}

/** Zjistí, kdo nahrává, a předá hlídání tomu pravému. */
export async function sladNahravani(): Promise<StavNahravani> {
  let stav = await nactiStavHovoru();
  if (!isNative()) return { ...stav, program: false };
  const { bezi, nahrava } = await zeptejSeProgramu();
  const prevzato = localStorage.getItem(PREVZATO_KEY);
  if (bezi) {
    if (prevzato === null) await rekniProgramu(stav.enabled);
    if (stav.enabled) stav = await nastavHlidaniHovoru(false);
    const zapnuto = localStorage.getItem(PREVZATO_KEY) !== "0";
    return { ...stav, program: true, enabled: zapnuto, monitoring: zapnuto, recording: nahrava || stav.recording };
  }
  if (prevzato !== null) {
    stav = await nastavHlidaniHovoru(prevzato !== "0");
    localStorage.removeItem(PREVZATO_KEY);
  }
  return { ...stav, program: false };
}

export async function nastavNahravani(zapnout: boolean): Promise<StavNahravani> {
  if (localStorage.getItem(PREVZATO_KEY) !== null) await rekniProgramu(zapnout);
  else await nastavHlidaniHovoru(zapnout);
  return sladNahravani();
}

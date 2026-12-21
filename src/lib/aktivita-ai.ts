/**
 * Třídění YouTube videí přes Gemini (klíč z Nastavení → Hovory). Výsledek se pamatuje v localStorage,
 * každý název se posílá jen jednou a má přednost před odhadem podle klíčových slov.
 */
import { KATEGORIE_VIDEI, kategorieVidea, type KategorieVidea } from "./aktivita-kategorie";
import { nactiGeminiKlic, volejGemini } from "./gemini-hovory";
import { nactiJson, ulozJson } from "./uloziste";

const KLIC = "slave:aktivita:videa-ai";
const PLATNE = new Set<string>(KATEGORIE_VIDEI);

/** Uložené zařazení; položky se starými názvy kategorií se zahodí a zařadí znovu. */
export function nactiKategorieAi(): Record<string, KategorieVidea> {
  const v = nactiJson(KLIC);
  if (!v || typeof v !== "object" || Array.isArray(v)) return {};
  return Object.fromEntries(Object.entries(v).filter(([, k]) => PLATNE.has(k as string))) as Record<string, KategorieVidea>;
}

export const kategorieVideaS = (titul: string, ai: Record<string, KategorieVidea>) => ai[titul] ?? kategorieVidea(titul);

export const maAiKlic = () => !!nactiGeminiKlic();

/** Odpověď Gemini: JSON pole kategorií ve stejném pořadí jako názvy. Neplatné položky se zahodí. */
export function parsujOdpoved(text: string, tituly: string[]): Record<string, KategorieVidea> {
  let pole: unknown;
  try {
    pole = JSON.parse(text);
  } catch {
    return {};
  }
  if (!Array.isArray(pole)) return {};
  const out: Record<string, KategorieVidea> = {};
  tituly.forEach((t, i) => {
    if (typeof pole[i] === "string" && PLATNE.has(pole[i])) out[t] = pole[i] as KategorieVidea;
  });
  return out;
}

/** Roztřídí názvy, které ještě AI neviděla (max 200 najednou). Vrací počet nově zařazených. */
export async function roztridVideaAi(tituly: string[]): Promise<number> {
  const klic = nactiGeminiKlic();
  if (!klic) throw new Error("Chybí Gemini klíč, nastav ho v Nastavení → Hovory.");
  const ulozene = nactiKategorieAi();
  const nove = [...new Set(tituly)].filter((t) => !(t in ulozene)).slice(0, 200);
  if (nove.length === 0) return 0;
  const prompt =
    `Zařaď názvy YouTube videí do kategorií: ${KATEGORIE_VIDEI.join(", ")}.\n` +
    `„Seberozvoj“ = disciplína, produktivita, komunikace, psychologie. „Zábava a reakce“ = reakce, memes, drama, ` +
    `prank, shorts, let's play pro pobavení. „Hudba“ = písně, klipy, remixy, alba v jakémkoli jazyce.\n` +
    `Vrať jen JSON pole řetězců (přesně jednu z kategorií pro každé video) ve stejném pořadí.\n` +
    JSON.stringify(nove);
  const vysledek = parsujOdpoved(await volejGemini(klic, [{ text: prompt }]), nove);
  ulozJson(KLIC, { ...ulozene, ...vysledek });
  return Object.keys(vysledek).length;
}

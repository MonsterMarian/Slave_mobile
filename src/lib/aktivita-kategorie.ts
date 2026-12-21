/**
 * Kategorie aktivity podle pravidel (název aplikace, titulek okna, web). Běží offline a hned;
 * u YouTube videí jde výsledek zpřesnit přes AI (aktivita-ai.ts), to má přednost.
 */
import type { Radek } from "./aktivita";

export const KATEGORIE = [
  "Vývoj a práce",
  "Komunikace",
  "Sociální sítě",
  "Video a zábava",
  "Hudba",
  "Hry",
  "Vzdělávání",
  "Nakupování",
  "Zprávy",
  "Systém",
  "Ostatní",
] as const;
export type Kategorie = (typeof KATEGORIE)[number];

// Pořadí rozhoduje: první shoda vyhraje (YouTube Music je Hudba, ne Video; Messenger je Komunikace, ne Facebook).
const PRAVIDLA: [Kategorie, RegExp][] = [
  ["Hudba", /spotify|youtube music|apple music|deezer|soundcloud|tidal/i],
  ["Komunikace", /whatsapp|messenger|telegram|discord|signal|outlook|gmail|e-?mail|thunderbird|teams|slack|zoom|skype|\bzprávy\b|messages|telefon|dialer|kontakty/i],
  ["Sociální sítě", /instagram|facebook|tiktok|twitter|\bx\.com|reddit|linkedin|snapchat|threads|pinterest/i],
  ["Hry", /steam|epic games|minecraft|roblox|riot client|league of legends|valorant|fortnite|counter-strike|battle\.net|\bgames?\b/i],
  ["Video a zábava", /youtube|netflix|twitch|hbo|disney\+|prime video|\bvlc\b|kodi|voyo|iprima|oneplay|ivysílání/i],
  ["Vývoj a práce", /\bcode\.exe|cursor|visual studio|idea64|pycharm|android studio|studio64|terminal|powershell|cmd\.exe|github|gitlab|stack overflow|claude|chatgpt|supabase|figma|notion|winword|excel|powerpnt|google (docs|sheets|tabulky|dokumenty)|obsidian|onenote|miro|jira|trello|\bs\/_ave\b|microwins|better ?notes/i],
  ["Vzdělávání", /wikipedi|coursera|udemy|duolingo|khan academy|moodle|bakaláři|škola/i],
  ["Nakupování", /alza|mall\.cz|amazon|aliexpress|temu|shein|heureka|bazoš|bazos|vinted|sbazar|ebay|rohlík|košík/i],
  ["Zprávy", /idnes|novinky|seznam zprávy|seznamzpravy|aktuálně|aktualne|irozhlas|čt24|ct24|deník|bbc|cnn|blesk|lidovky/i],
  ["Systém", /explorer\.exe|nastavení|settings|taskmgr|systemsettings|správce souborů|file manager|kalkula|calculator|launcher/i],
];

export function kategorie(r: Pick<Radek, "app" | "titulek">): Kategorie {
  const text = `${r.app} ${r.titulek}`;
  return PRAVIDLA.find(([, re]) => re.test(text))?.[0] ?? "Ostatní";
}

const PROHLIZEC = /^(chrome|msedge|firefox|brave|opera|vivaldi|arc)\.exe$/i;
const WEBY = [
  "YouTube Music", "YouTube", "Gmail", "GitHub", "Facebook", "Messenger", "Instagram", "WhatsApp", "ChatGPT", "Claude",
  "Netflix", "Twitch", "Reddit", "LinkedIn", "TikTok", "Discord", "Wikipedie", "Wikipedia", "Seznam", "Google Docs",
  "Google Sheets", "Google Tabulky", "Google Dokumenty", "Stack Overflow", "Spotify", "Supabase", "Alza", "Notion", "Figma",
];

/** Web z titulku okna prohlížeče na PC („Inbox - Gmail - Google Chrome“ → Gmail), jinak null. */
export function web(r: Pick<Radek, "app" | "titulek">): string | null {
  if (!PROHLIZEC.test(r.app)) return null;
  const t = r.titulek.toLowerCase();
  return WEBY.find((w) => t.includes(w.toLowerCase())) ?? null;
}

/** Jak to ukázat v souhrnu: web místo prohlížeče, jinak aplikace. */
export const nazev = (r: Pick<Radek, "app" | "titulek">) => web(r) ?? r.app;

export const KATEGORIE_VIDEI = [
  "Návody a vzdělávání",
  "Seberozvoj",
  "Technologie",
  "Podcasty a rozhovory",
  "Zprávy a politika",
  "Hudba",
  "Sport",
  "Hry",
  "Zábava a reakce",
  "Ostatní",
] as const;
export type KategorieVidea = (typeof KATEGORIE_VIDEI)[number];

// Pořadí rozhoduje: silné znaky (reakce, návod) dřív než obecné (remix, „Interpret - Píseň“).
const PRAVIDLA_VIDEI: [KategorieVidea, RegExp][] = [
  ["Zábava a reakce", /reakce|reaguj|\breact(s|ion|ing)\b|wole|agraelus|drama|funny|meme|prank|vtip|comedy|#shorts|try not to laugh|challenge|z pekla|kompilace|compilation|\bfails?\b/i],
  ["Seberozvoj", /disciplin|motivac|motivat|productiv|produktiv|habits?\b|návyk|mindset|self[- ]?improvement|seberozvoj|articulate|communication|komunikac|confiden|sebevědom|stoic|psycholog/i],
  ["Návody a vzdělávání", /tutorial|návod|how to|\bjak\b|kurz|course|lecture|přednáš|explained|vysvětl|lesson|learn|guide|programming|python|javascript|react\.?js|matemati|\bmath|dokument|documentary|histori|science|věda/i],
  ["Podcasty a rozhovory", /podcast|interview|rozhovor|\bep\.|episode|\bdíl\b/i],
  ["Hry", /gameplay|let'?s play|minecraft|fortnite|\bgta\b|cs2|counter-strike|valorant|speedrun|walkthrough|roblox|\bgaming\b/i],
  ["Hudba", /official (music )?(video|audio)|lyrics?|\bft\.|feat\.|remix|nightcore|speed ?up|slowed|hardstyle|album|\bmv\b|song|písn|klip|\bpiano|пианино|клип|трек|премьер|концерт|live at|\(audio\)/i],
  ["Zprávy a politika", /news|zprávy|breaking|politi|válka|\bwar\b|election|volby/i],
  ["Technologie", /review|recenze|unboxing|iphone|android|pc build|\btech\b|\bai\b|\brtx\b/i],
  ["Sport", /highlights|\bgoal\b|\bgól|zápas|\bmatch\b|\bnba\b|\bnhl\b|fotbal|football|\bufc\b|\bf1\b/i],
  // „Interpret - Píseň“ bez dalších znaků je skoro vždy hudba
  ["Hudba", /^(\d+\.\s*)?[^|:!?#]{1,40} - [^|:!?#]{1,70}$/],
];

export function kategorieVidea(titul: string): KategorieVidea {
  return PRAVIDLA_VIDEI.find(([, re]) => re.test(titul))?.[0] ?? "Ostatní";
}

/** Hodnocení času: kvalitní (učení, práce), hudba (většinou na pozadí), neutrální, waste of time. */
export const KVALITY = ["Kvalitní", "Hudba", "Neutrální", "Waste"] as const;
export type Kvalita = (typeof KVALITY)[number];

export const KVALITA_VIDEA: Record<KategorieVidea, Kvalita> = {
  "Návody a vzdělávání": "Kvalitní",
  Seberozvoj: "Kvalitní",
  Technologie: "Neutrální",
  "Podcasty a rozhovory": "Neutrální",
  "Zprávy a politika": "Neutrální",
  Hudba: "Hudba",
  Sport: "Waste",
  Hry: "Waste",
  "Zábava a reakce": "Waste",
  Ostatní: "Neutrální",
};

/** Video na YouTube se do kategorií času počítá podle obsahu (hudební klip je Hudba, ne Video). */
export const KATEGORIE_Z_VIDEA: Record<KategorieVidea, Kategorie> = {
  "Návody a vzdělávání": "Vzdělávání",
  Seberozvoj: "Vzdělávání",
  Technologie: "Video a zábava",
  "Podcasty a rozhovory": "Video a zábava",
  "Zprávy a politika": "Zprávy",
  Hudba: "Hudba",
  Sport: "Video a zábava",
  Hry: "Hry",
  "Zábava a reakce": "Video a zábava",
  Ostatní: "Video a zábava",
};

export const KVALITA_KATEGORIE: Record<Kategorie, Kvalita> = {
  "Vývoj a práce": "Kvalitní",
  Vzdělávání: "Kvalitní",
  Komunikace: "Neutrální",
  Nakupování: "Neutrální",
  Zprávy: "Neutrální",
  Systém: "Neutrální",
  Ostatní: "Neutrální",
  Hudba: "Hudba",
  "Sociální sítě": "Waste",
  "Video a zábava": "Waste",
  Hry: "Waste",
};

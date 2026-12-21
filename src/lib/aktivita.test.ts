import { describe, expect, it } from "vitest";
import { delka, poDnech, rozsahTydne, souhrn, staty, video, type Radek } from "./aktivita";

const r = (zarizeni: string, app: string, titulek: string, od: string, doo: string, druh: Radek["druh"] = "okno"): Radek => ({
  zarizeni, app, titulek, druh, start: `2026-12-21T${od}:00`, konec: `2026-12-21T${doo}:00`,
});

describe("video", () => {
  it("pozná YouTube z titulku okna na PC a z přehrávání v telefonu", () => {
    expect(video(r("PC", "chrome.exe", "Pes skáče - YouTube - Google Chrome", "10:00", "10:05"))).toBe("Pes skáče");
    expect(video(r("Xiaomi", "YouTube", "Video z mobilu", "10:00", "10:05", "media"))).toBe("Video z mobilu");
    expect(video(r("Xiaomi", "YouTube", "", "10:00", "10:05"))).toBeNull();
    expect(video(r("Xiaomi", "Spotify", "Píseň", "10:00", "10:05", "media"))).toBeNull();
    expect(video(r("PC", "chrome.exe", "Mix - YouTube Music - Google Chrome", "10:00", "10:05"))).toBeNull();
  });
});

const den = [
  r("PC", "Code.exe", "a.py", "09:00", "09:10"),
  r("PC", "chrome.exe", "X - YouTube - Chrome", "09:10", "09:40"),
  r("PC", "Code.exe", "b.py", "09:40", "09:45"),
  r("PC", "Code.exe", "c.py", "09:45", "10:30"),
  r("Xiaomi", "YouTube", "", "20:00", "20:05"),
  r("Xiaomi", "YouTube", "Y", "20:00", "20:04", "media"),
];

describe("souhrn", () => {
  it("sečte čas po zařízení, webu a kategorii; přehrávání se do času nepočítá", () => {
    const s = souhrn(den);
    expect(s.aplikace).toEqual([["PC · Code.exe", 3600], ["PC · YouTube", 1800], ["Xiaomi · YouTube", 300]]);
    expect(s.kategorie).toEqual([["Vývoj a práce", 3600], ["Video a zábava", 2100]]);
    expect(s.videa).toEqual([["X", 1800], ["Y", 240]]);
    expect(s.zarizeni.get("Xiaomi")).toHaveLength(1);
  });
});

describe("staty", () => {
  it("počítá celkový čas, přepnutí a nejdelší souvislý blok", () => {
    const [pc, tel] = staty(den);
    expect(pc).toMatchObject({ zarizeni: "PC", celkem: 5400, prepnuti: 2, nejdelsi: { nazev: "Code.exe", sekundy: 3000 } });
    expect(Date.parse(pc.posledni)).toBe(Date.parse("2026-12-21T10:30:00"));
    expect(tel).toMatchObject({ celkem: 300, prepnuti: 0 });
  });
});

describe("poDnech", () => {
  it("rozdělí čas do dnů a kategorií", () => {
    expect(poDnech(den).get("2026-12-21")?.get("Vývoj a práce")).toBe(3600);
  });
});

describe("rozsahTydne", () => {
  it("začíná pondělím", () => {
    const [od, doo] = rozsahTydne("2026-12-24"); // čtvrtek
    expect([od.getDate(), od.getDay(), doo.getDate()]).toEqual([21, 1, 28]);
  });
});

describe("delka", () => {
  it("formátuje sekundy, minuty a hodiny", () => {
    expect([delka(5), delka(125), delka(3725)]).toEqual(["5 s", "2 min", "1 h 2 min"]);
  });
});

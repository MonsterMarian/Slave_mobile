import { describe, expect, it } from "vitest";
import { delka, souhrn, video, type Radek } from "./aktivita";

const r = (zarizeni: string, app: string, titulek: string, od: string, doo: string): Radek => ({
  zarizeni, app, titulek, start: `2026-12-21T${od}:00Z`, konec: `2026-12-21T${doo}:00Z`,
});

describe("video", () => {
  it("pozná YouTube z titulku okna na PC i z oznámení v telefonu", () => {
    expect(video(r("PC", "chrome.exe", "Pes skáče - YouTube - Google Chrome", "10:00", "10:05"))).toBe("Pes skáče");
    expect(video(r("Xiaomi", "YouTube", "Video z mobilu", "10:00", "10:05"))).toBe("Video z mobilu");
    expect(video(r("Xiaomi", "YouTube", "", "10:00", "10:05"))).toBeNull();
    expect(video(r("PC", "chrome.exe", "YouTube Music", "10:00", "10:05"))).toBeNull();
  });
});

describe("souhrn", () => {
  it("sečte čas po zařízení a aplikaci a seřadí sestupně", () => {
    const s = souhrn([
      r("PC", "Code.exe", "a.py", "09:00", "09:10"),
      r("PC", "chrome.exe", "X - YouTube - Chrome", "09:10", "09:40"),
      r("PC", "Code.exe", "b.py", "09:40", "09:45"),
      r("Xiaomi", "YouTube", "X", "20:00", "20:05"),
    ]);
    expect(s.aplikace).toEqual([["PC · chrome.exe", 1800], ["PC · Code.exe", 900], ["Xiaomi · YouTube", 300]]);
    expect(s.videa).toEqual([["X", 2100]]);
    expect([...s.zarizeni.keys()]).toEqual(["PC", "Xiaomi"]);
  });
});

describe("delka", () => {
  it("formátuje sekundy, minuty a hodiny", () => {
    expect([delka(5), delka(125), delka(3725)]).toEqual(["5 s", "2 min", "1 h 2 min"]);
  });
});

import { describe, expect, it } from "vitest";
import { kategorie, kategorieVidea, nazev, web } from "./aktivita-kategorie";

const r = (app: string, titulek = "") => ({ app, titulek });

describe("kategorie", () => {
  it("třídí aplikace z PC i telefonu", () => {
    expect(kategorie(r("Code.exe", "tracker.py - BIG_brother"))).toBe("Vývoj a práce");
    expect(kategorie(r("WhatsApp"))).toBe("Komunikace");
    expect(kategorie(r("Instagram"))).toBe("Sociální sítě");
    expect(kategorie(r("YouTube", "Video"))).toBe("Video a zábava");
    expect(kategorie(r("chrome.exe", "Mix - YouTube Music - Google Chrome"))).toBe("Hudba");
    expect(kategorie(r("chrome.exe", "Messenger | Facebook - Google Chrome"))).toBe("Komunikace");
    expect(kategorie(r("explorer.exe", "Stažené soubory"))).toBe("Systém");
    expect(kategorie(r("neznama.exe", "Něco"))).toBe("Ostatní");
  });
});

describe("web", () => {
  it("najde web v titulku prohlížeče, jinde nic", () => {
    expect(web(r("chrome.exe", "Doručená pošta (3) - x@gmail.com - Gmail - Google Chrome"))).toBe("Gmail");
    expect(web(r("msedge.exe", "GitHub - MonsterMarian/Slave_mobile - Profil 1 - Microsoft Edge"))).toBe("GitHub");
    expect(web(r("chrome.exe", "Mix - YouTube Music - Google Chrome"))).toBe("YouTube Music");
    expect(web(r("Code.exe", "GitHub - x"))).toBeNull();
    expect(nazev(r("chrome.exe", "Neznámá stránka - Google Chrome"))).toBe("chrome.exe");
  });
});

describe("kategorieVidea", () => {
  it("odhadne kategorii podle názvu", () => {
    expect(kategorieVidea("Тима Белорусских - Маршрутки (ПРЕМЬЕРА ТРЕКА)")).toBe("Hudba");
    expect(kategorieVidea("Python tutorial for beginners")).toBe("Návody a vzdělávání");
    expect(kategorieVidea("Minecraft gameplay #5")).toBe("Hry");
    expect(kategorieVidea("iPhone 17 review")).toBe("Technologie");
    expect(kategorieVidea("Pes skáče")).toBe("Ostatní");
  });

  it("pozná reálné tituly z historie: hudbu, reakce a seberozvoj", () => {
    expect(kategorieVidea("Гречка - Люби меня, люби - Пианино")).toBe("Hudba");
    expect(kategorieVidea("просто Лера - Не звони (официальный клип)")).toBe("Hudba");
    expect(kategorieVidea("Rockefeller Street (Hardstyle Remix)")).toBe("Hudba");
    expect(kategorieVidea("O-Zone - Dragostea Din Tei (lyrics)")).toBe("Hudba");
    expect(kategorieVidea("Mýval přimo z PEKLA! - WoLe #666 w/@AgraelusReakce")).toBe("Zábava a reakce");
    expect(kategorieVidea("If I Couldn't Stay Disciplined, I'd Study This for 1 Hour")).toBe("Seberozvoj");
    expect(kategorieVidea("#1 Communication Expert: How to Stop Rambling and Be More Articulate | Vinh Giang")).toBe("Seberozvoj");
    expect(kategorieVidea("React tutorial for beginners")).toBe("Návody a vzdělávání");
  });
});

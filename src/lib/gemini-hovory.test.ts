import { beforeEach, describe, expect, it } from "vitest";
import {
  dalsiDoCloudu,
  nactiGeminiKlic,
  nastavGeminiAudio,
  parsujGeminiJson,
  pouzivatGeminiAudio,
  pridejUkolDoKalendare,
  ulozGeminiKlic,
  zapisDoTabulkyKontakty,
} from "./gemini-hovory";
import type { HovorZaznam } from "./hovory";
import { nactiTabulky, novaTabulka, ulozTabulky } from "./tabulky";
import { falesneUloziste } from "./test-uloziste";
import { nactiUdalosti } from "./udalosti";

describe("gemini-hovory", () => {
  beforeEach(() => {
    falesneUloziste();
  });

  it("ukládá a čte Gemini API klíč a přepínač cloudového přepisu", () => {
    expect(nactiGeminiKlic()).toBe("");
    ulozGeminiKlic("  AIzaTest123  ");
    expect(nactiGeminiKlic()).toBe("AIzaTest123");
    expect(pouzivatGeminiAudio()).toBe(false);
    nastavGeminiAudio(true);
    expect(pouzivatGeminiAudio()).toBe(true);
    ulozGeminiKlic("");
    expect(nactiGeminiKlic()).toBe("");
  });

  it("do databáze pošle jen skutečné hovory, které tam ještě nejsou, a každý zkusí jednou", () => {
    const hovor = (id: string, zmena: Partial<HovorZaznam> = {}) => ({ id, direction: "incoming", ...zmena }) as HovorZaznam;
    const hovory = [hovor("hotovy", { audioUrl: "https://x" }), hovor("zkouska", { direction: "test" }), hovor("a"), hovor("b")];
    expect(dalsiDoCloudu(hovory, new Set())?.id).toBe("a");
    expect(dalsiDoCloudu(hovory, new Set(["a"]))?.id).toBe("b");
    expect(dalsiDoCloudu(hovory, new Set(["a", "b"]))).toBeUndefined();
  });

  it("parsuje JSON z Gemini včetně markdown bloku a filtruje neplatný výsledek", () => {
    const raw = [
      "```json",
      JSON.stringify({
        transcript: "Já: Dobrý den\nVolaný: Zavolejte zítra v 10.",
        summary: ["Klient má zájem", "Domluven telefonát zítra"],
        tasks: [
          { title: "Zavolat zpět", date: "2026-12-18", time: "10:00", note: "poslat ceník" },
          { title: "", date: "bad" },
        ],
        suggestedOutcome: "Zavolat později",
      }),
      "```",
    ].join("\n");

    const res = parsujGeminiJson(raw);
    expect(res.transcript).toContain("Já: Dobrý den");
    expect(res.summary).toBe("• Klient má zájem\n• Domluven telefonát zítra");
    expect(res.tasks).toEqual([{ title: "Zavolat zpět", date: "2026-12-18", time: "10:00", note: "poslat ceník" }]);
    expect(res.suggestedOutcome).toBe("Zavolat později");
  });

  it("přidá extrahovaný úkol přímo do Kalendáře", () => {
    const u = pridejUkolDoKalendare(
      { title: "Schůzka s klientem", date: "2026-12-20", time: "14:30", note: "nabídka webu" },
      { contactName: "Karel", number: "+420777000111" },
    );
    expect(u.od).toBe("2026-12-20");
    expect(u.casOd).toBe("14:30");
    expect(u.celyDen).toBe(false);
    expect(nactiUdalosti()).toHaveLength(1);
    expect(nactiUdalosti()[0].poznamka).toBe("Karel – nabídka webu");
  });

  it("aktualizuje existující řádek nebo přidá nový do tabulky Kontakty", () => {
    const tab = novaTabulka("Kontakty");
    tab.listy[0].bunky = {
      "0,0": "id",
      "0,1": "jméno",
      "0,2": "telefonní číslo",
      "0,3": "status",
      "1,0": "1",
      "1,1": "Firma ABC",
      "1,2": "+420 777 123 456",
      "1,3": "Nový",
    };
    ulozTabulky([tab]);

    const msg1 = zapisDoTabulkyKontakty({
      contactName: "Firma ABC",
      number: "777123456",
      outcome: "Zájem",
      note: "poslat nabídku",
    });
    expect(msg1).toContain("Aktualizován řádek 2");
    expect(nactiTabulky()[0].listy[0].bunky["1,3"]).toBe("Zájem – poslat nabídku");

    const msg2 = zapisDoTabulkyKontakty({
      contactName: "Nový kontakt",
      number: "+420602999888",
      outcome: "Nedovoláno",
    });
    expect(msg2).toContain("Přidán nový řádek");
    expect(nactiTabulky()[0].listy[0].bunky["2,1"]).toBe("Nový kontakt");
    expect(nactiTabulky()[0].listy[0].bunky["2,3"]).toBe("Nedovoláno");
  });
});

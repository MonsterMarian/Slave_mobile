import { beforeEach, describe, expect, it } from "vitest";
import {
  formatujDatumHovoru,
  formatujDelku,
  HOVORY_TABULKA_ID,
  HOVORY_TABULKA_NAZEV,
  lokaceHovoru,
  odhadLokaceCisla,
  sestavTabulkuHovoru,
  smerPopisek,
  synchronizujTabulkuHovoru,
  textPrepisuDoTabulky,
  type HovorZaznam,
} from "./hovory";
import { nactiTabulky, novyList } from "./tabulky";
import { falesneUloziste } from "./test-uloziste";

const vzorek = (overrides: Partial<HovorZaznam> = {}): HovorZaznam => ({
  id: "call_1",
  timestamp: new Date(2026, 11, 17, 19, 45).getTime(),
  number: "+420777123456",
  contactName: "Jan Novák",
  durationSec: 83,
  direction: "outgoing",
  simName: "Vodafone CZ",
  audioPath: "/data/user/0/cz.slave.mobil/files/call_recordings/call_1.wav",
  fileName: "call_1.wav",
  fileSize: 2656044,
  transcript: "Ahoj, domluvíme se na zítra.",
  transcriptStatus: "done",
  transcriptError: "",
  ...overrides,
});

describe("hovory", () => {
  beforeEach(() => {
    falesneUloziste();
  });

  it("formátuje délku a datum hovoru", () => {
    expect(formatujDelku(5)).toBe("0:05");
    expect(formatujDelku(83)).toBe("1:23");
    expect(formatujDelku(3665)).toBe("1:01:05");
    expect(formatujDatumHovoru(new Date(2026, 11, 17, 9, 5).getTime())).toBe("17. 12. 2026 09:05");
    expect(smerPopisek("outgoing")).toBe("Odchozí");
    expect(smerPopisek("incoming")).toBe("Příchozí");
    expect(smerPopisek("test")).toBe("Test");
  });

  it("zobrazuje stav přepisu v buňce tabulky", () => {
    expect(textPrepisuDoTabulky(vzorek())).toBe("Ahoj, domluvíme se na zítra.");
    expect(textPrepisuDoTabulky(vzorek({ transcript: "", transcriptStatus: "transcribing" }))).toBe("Přepisuje se…");
    expect(textPrepisuDoTabulky(vzorek({ transcript: "", transcriptStatus: "pending" }))).toBe("Čeká na přepis…");
    expect(textPrepisuDoTabulky(vzorek({ transcript: "", transcriptStatus: "error", transcriptError: "Bez sítě" }))).toBe(
      "Chyba: Bez sítě",
    );
  });

  it("sestaví tabulku Hovory Vodafone se záhlavím a zachová uživatelské šířky a další listy", () => {
    const existujici = {
      id: HOVORY_TABULKA_ID,
      nazev: HOVORY_TABULKA_NAZEV,
      listy: [
        { ...novyList("Hovory"), sirky: { "7": 320 } },
        novyList("Poznámky"),
      ],
      upraveno: 100,
    };
    const t = sestavTabulkuHovoru(
      [
        vzorek({ id: "call_1", timestamp: 1000, number: "111" }),
        vzorek({ id: "call_2", timestamp: 2000, number: "222", contactName: "" }),
      ],
      existujici,
    );
    expect(t.id).toBe(HOVORY_TABULKA_ID);
    expect(t.listy).toHaveLength(2);
    expect(t.listy[0].sirky).toEqual({ "7": 320 });
    expect(t.listy[0].bunky["0,0"]).toBe("Datum");
    expect(t.listy[0].bunky["0,3"]).toBe("Lokace");
    expect(t.listy[0].bunky["0,7"]).toBe("Audio");
    expect(t.listy[0].bunky["0,8"]).toBe("Přepis");
    // Novější hovor je první (řádek 1)
    expect(t.listy[0].bunky["1,1"]).toBe("222");
    expect(t.listy[0].bunky["2,1"]).toBe("111");
  });

  it("odhaduje lokaci čísla z předvolby a upřednostní lokaci z Androidu", () => {
    expect(odhadLokaceCisla("+420 222 111 000")).toBe("Česko – Praha / Středočeský kraj");
    expect(odhadLokaceCisla("541 123 456")).toBe("Česko – Jihomoravský kraj");
    expect(odhadLokaceCisla("+420 777 123 456")).toBe("Česko (mobil)");
    expect(odhadLokaceCisla("+421 903 123 456")).toBe("Slovensko");
    expect(odhadLokaceCisla("0049 30 123456")).toBe("Německo");
    expect(lokaceHovoru({ number: "+420777123456", location: "Brno" })).toBe("Brno");
    expect(lokaceHovoru({ number: "+420541123456", location: "" })).toBe("Česko – Jihomoravský kraj");
  });

  it("synchronizuje tabulku do slave:tabulky a podruhé beze změny nezapisuje", () => {
    const list = [vzorek()];
    expect(synchronizujTabulkuHovoru(list)).toBe(true);
    const ulozene = nactiTabulky();
    expect(ulozene).toHaveLength(1);
    expect(ulozene[0].id).toBe(HOVORY_TABULKA_ID);
    expect(ulozene[0].listy[0].bunky["1,3"]).toBe("Česko (mobil)");
    expect(ulozene[0].listy[0].bunky["1,8"]).toBe("Ahoj, domluvíme se na zítra.");

    // Podruhé se stejnými daty nehlásí změnu
    expect(synchronizujTabulkuHovoru(list)).toBe(false);
  });
});

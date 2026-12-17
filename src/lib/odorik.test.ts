import { beforeEach, describe, expect, it } from "vitest";
import {
  jeOdorikNastaveny,
  nactiOdorik,
  normalizujCisloOdorik,
  parsujNazevOdorikSouboru,
  ulozOdorik,
} from "./odorik";
import { falesneUloziste } from "./test-uloziste";

describe("odorik", () => {
  beforeEach(() => {
    falesneUloziste();
  });

  it("ukládá a čte nastavení Odorik účtu", () => {
    expect(jeOdorikNastaveny()).toBe(false);
    ulozOdorik({ user: " 12345 ", password: " secret ", line: "654321", caller: "+420777111222" });
    expect(nactiOdorik()).toEqual({ user: "12345", password: "secret", line: "654321", caller: "+420777111222" });
    expect(jeOdorikNastaveny()).toBe(true);
  });

  it("normalizuje česká i mezinárodní čísla pro Odorik API", () => {
    expect(normalizujCisloOdorik("+420 777 123 456")).toBe("00420777123456");
    expect(normalizujCisloOdorik("777 123 456")).toBe("00420777123456");
    expect(normalizujCisloOdorik("+421 903 111 222")).toBe("00421903111222");
  });

  it("parsuje název nahrávky z Odoriku (odchozí i příchozí)", () => {
    const out = parsujNazevOdorikSouboru(
      "20261217_221500-142-654321-00420777111222-00420774201023.mp3",
      "+420777111222",
    );
    expect(out).not.toBeNull();
    expect(out?.durationSec).toBe(142);
    expect(out?.number).toBe("+420774201023");
    expect(out?.direction).toBe("outgoing");

    const inc = parsujNazevOdorikSouboru(
      "20261217_221500-65-654321-00420602999888-00420777111222.mp3",
      "+420777111222",
    );
    expect(inc?.direction).toBe("incoming");
    expect(inc?.number).toBe("+420602999888");
  });
});

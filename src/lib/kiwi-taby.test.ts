import { describe, expect, it } from "vitest";
// @ts-expect-error skript pro Node bez typů
import { jeAnonymni } from "../../scripts/kiwi-taby.mjs";

const rozsireni = { type: "service_worker", url: "chrome-extension://gnikpafjebldpggggiejafigdebbgneh/background.js", browserContextId: "A" };
const tab = (browserContextId: string) => ({ type: "page", url: "https://a.cz/", browserContextId });

describe("anonymní taby v Kiwi", () => {
  it("jen běžné taby = seznam je celý bezpečný", () => {
    expect(jeAnonymni([rozsireni, tab("A")], "tag=neco_jineho")).toBe(false);
  });

  it("pozná načtený, nenačtený i případ, kdy to poznat nejde", () => {
    expect(jeAnonymni([rozsireni, tab("A"), tab("X")], "")).toBe(true);
    expect(jeAnonymni([rozsireni, tab("A")], "tag=incognito_tabs_open")).toBe(true);
    expect(jeAnonymni([tab("A")], "")).toBe(true);
  });
});

import { beforeEach, describe, expect, it, vi } from "vitest";
import { falesneUloziste } from "./test-uloziste";

const t = vi.hoisted(() => ({ enabled: true, soubor: false, bezi: false }));

vi.mock("./native", () => ({ isNative: () => true }));
vi.mock("./hovory", () => ({
  nactiStavHovoru: async () => ({ enabled: t.enabled, monitoring: t.enabled, recording: false }),
  nastavHlidaniHovoru: async (enabled: boolean) => {
    t.enabled = enabled;
    return { enabled, monitoring: enabled, recording: false };
  },
}));
vi.mock("@capacitor/filesystem", () => ({
  Directory: { Data: "DATA" },
  Encoding: { UTF8: "utf8" },
  Filesystem: {
    writeFile: async () => void (t.soubor = true),
    deleteFile: async () => {
      if (!t.soubor) throw new Error("neexistuje");
      t.soubor = false;
    },
  },
}));

import { nastavNahravani, sladNahravani } from "./hovory-program";

describe("předávání nahrávání mezi appkou a programem", () => {
  beforeEach(() => {
    falesneUloziste();
    Object.assign(t, { enabled: true, soubor: false, bezi: false });
    vi.stubGlobal("fetch", async () => {
      if (!t.bezi) throw new TypeError("Failed to fetch");
      return { json: async () => ({ bezi: true, nahrava: false }) };
    });
  });

  it("bez programu nahrává appka", async () => {
    expect(await sladNahravani()).toMatchObject({ program: false, enabled: true });
    expect(t.enabled).toBe(true);
  });

  it("s programem appka nenahrává, po jeho konci zase ano", async () => {
    t.bezi = true;
    expect(await sladNahravani()).toMatchObject({ program: true, enabled: true });
    expect(t).toMatchObject({ enabled: false, soubor: false });
    expect(await sladNahravani()).toMatchObject({ program: true, enabled: true });
    t.bezi = false;
    expect(await sladNahravani()).toMatchObject({ program: false, enabled: true });
    expect(t.enabled).toBe(true);
  });

  it("vypnuté nahrávání zůstane vypnuté při předání tam i zpátky", async () => {
    t.enabled = false;
    t.bezi = true;
    expect(await sladNahravani()).toMatchObject({ program: true, enabled: false });
    expect(t.soubor).toBe(true);
    t.bezi = false;
    expect(await sladNahravani()).toMatchObject({ enabled: false });
    expect(t.enabled).toBe(false);
  });

  it("přepínač ovládá program, dokud běží", async () => {
    t.bezi = true;
    await sladNahravani();
    expect(await nastavNahravani(false)).toMatchObject({ program: true, enabled: false });
    expect(t).toMatchObject({ enabled: false, soubor: true });
    expect(await nastavNahravani(true)).toMatchObject({ program: true, enabled: true });
    expect(t).toMatchObject({ enabled: false, soubor: false });
  });
});

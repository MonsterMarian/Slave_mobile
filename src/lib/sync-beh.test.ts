import { beforeEach, describe, expect, it, vi } from "vitest";
import { falesneUloziste } from "./test-uloziste";

/** Falešná databáze: jen to, co `probehni` volá. */
const db = vi.hoisted(() => ({ radky: [] as Record<string, unknown>[], smazane: [] as string[] }));
vi.mock("./supabase", () => ({
  klient: () => ({
    auth: { getSession: async () => ({ data: { session: {} } }) },
    from: () => ({
      select: () => ({ order: () => ({ range: async (od: number, doo: number) => ({ data: db.radky.slice(od, doo + 1), error: null }) }) }),
      upsert: async (rr: Record<string, unknown>[]) => (db.radky.push(...rr.filter((n) => !db.radky.some((r) => r.id === n.id))), { error: null }),
      delete: () => ({ in: async (_: string, ids: string[]) => (db.smazane.push(...ids), { error: null }) }),
    }),
  }),
}));

const { predPrepsanim, stavSync, synchronizuj } = await import("./sync");
const { nactiUdalosti, ulozUdalosti } = await import("./udalosti");

const radek = (id: string) => ({ id, nazev: id, od: "2026-12-23", do: "2026-12-23", cely_den: true, cas_od: "", cas_do: "", misto: "", poznamka: "" });

describe("synchronizace nesmí smazat, co uživatel nesmazal", () => {
  let uloziste: Map<string, string>;
  beforeEach(async () => {
    uloziste = falesneUloziste();
    db.radky = [radek("a"), radek("b")];
    db.smazane = [];
    await synchronizuj("udalosti");
    expect(nactiUdalosti().map((u) => u.id)).toEqual(["a", "b"]);
  });

  it("smazaná událost se smaže i v databázi", async () => {
    ulozUdalosti(nactiUdalosti().filter((u) => u.id !== "a"));
    await synchronizuj("udalosti");
    expect(db.smazane).toEqual(["a"]);
  });

  it.each([["poškozená", "{rozbité"], ["chybějící", null]])("%s místní data se stáhnou zpátky", async (_, raw) => {
    if (raw === null) uloziste.delete("slave:kalendar");
    else uloziste.set("slave:kalendar", raw);
    await synchronizuj("udalosti");
    expect(db.smazane).toEqual([]);
    expect(nactiUdalosti().map((u) => u.id)).toEqual(["a", "b"]);
  });

  it("plné úložiště: chyba, a další běh nic nesmaže", async () => {
    db.radky.push(radek("c"));
    const uloz = localStorage.setItem;
    localStorage.setItem = (k, v) => {
      if (k === "slave:kalendar") throw new Error("QuotaExceeded");
      uloz(k, v);
    };
    await synchronizuj("udalosti");
    expect(stavSync().chyba).toContain("plné");
    await synchronizuj("udalosti");
    expect(db.smazane).toEqual([]);
  });

  it("víc než 1000 řádků se načte celé", async () => {
    db.radky = Array.from({ length: 1500 }, (_, i) => radek(`r${i}`));
    await synchronizuj("udalosti");
    expect(nactiUdalosti()).toHaveLength(1500);
  });

  it("rozepsané změny pohledu se uloží dřív, než se data sloučí", async () => {
    const zrus = predPrepsanim("udalosti", () => ulozUdalosti([...nactiUdalosti(), { ...nactiUdalosti()[0], id: "rozepsana" }]));
    db.radky.push(radek("z-pc"));
    await synchronizuj("udalosti");
    zrus();
    expect(nactiUdalosti().map((u) => u.id).sort()).toEqual(["a", "b", "rozepsana", "z-pc"]);
  });
});

import { describe, expect, it } from "vitest";
import { kategorieVideaS, parsujOdpoved } from "./aktivita-ai";

describe("parsujOdpoved", () => {
  it("spáruje kategorie s názvy podle pořadí a zahodí neplatné", () => {
    expect(parsujOdpoved('["Hudba","Nesmysl","Sport"]', ["a", "b", "c"])).toEqual({ a: "Hudba", c: "Sport" });
    expect(parsujOdpoved("není json", ["a"])).toEqual({});
    expect(parsujOdpoved('{"a":"Hudba"}', ["a"])).toEqual({});
  });
});

describe("kategorieVideaS", () => {
  it("AI má přednost před klíčovými slovy", () => {
    expect(kategorieVideaS("Minecraft gameplay", {})).toBe("Hry");
    expect(kategorieVideaS("Minecraft gameplay", { "Minecraft gameplay": "Zábava a reakce" })).toBe("Zábava a reakce");
  });
});

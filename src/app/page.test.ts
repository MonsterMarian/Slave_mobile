import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { expect, it } from "vitest";
import HomePage from "./page";

it("do HTML při buildu nejde nic z appky - neshoda s telefonem by smazala tmavý režim", () => {
  expect(renderToString(createElement(HomePage))).toBe("");
});

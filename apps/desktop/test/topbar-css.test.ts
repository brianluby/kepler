import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// The top bar at the window's minimum (820×560): the name and the status chip keep their width
// and the search field gives up width first, so a long chip text never runs under the search.
// jsdom has no layout: the audit's sizing walk measures it in the built app.
describe("the top bar's columns", () => {
  const css = readFileSync(
    fileURLToPath(new URL("../src/renderer/src/shell/TopBar.module.css", import.meta.url)),
    "utf8",
  );
  const rule = (selector: string) =>
    css.match(new RegExp(String.raw`(?:^|\n)${selector}\s*\{([^}]*)\}`))?.[1] ?? "";

  it("the start column keeps its content's width and the middle one may shrink to nothing", () => {
    expect(rule(String.raw`\.bar`)).toMatch(
      /grid-template-columns:\s*calc\(var\(--rail-width\) - 12px\)\s+minmax\(max-content, 1fr\)\s+minmax\(0, auto\)\s+minmax\(\s*0,\s*1fr\s*\);/,
    );
  });

  it("the search field fits the middle column", () => {
    expect(rule(String.raw`\.search`)).toMatch(/max-width:\s*100%;/);
  });
});

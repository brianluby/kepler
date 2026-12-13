import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// Connected agents' focus targets are given focus by Kepler (after a run, a Disconnect, or when
// the control that had it went away). Each must show the 2 px white ring, or focus looks lost.
const read = (name: string) =>
  readFileSync(
    fileURLToPath(new URL(`../src/renderer/src/sheets/settings/${name}`, import.meta.url)),
    "utf8",
  );
const ruleIn = (css: string, selector: string) =>
  css.match(new RegExp(String.raw`(?:^|\n)${selector}\s*\{([^}]*)\}`))?.[1] ?? "";

describe("Connected agents: focus rings", () => {
  const section = read("settings.module.css");
  const list = read("AgentList.module.css");

  it("the section's last-resort target shows the ring, but not for a click inside the section", () => {
    expect(ruleIn(section, String.raw`\.connect:focus-visible`)).toContain(
      "2px solid var(--focus)",
    );
    expect(ruleIn(section, String.raw`\.connect:focus:not\(:focus-visible\)`)).toContain(
      "outline: none",
    );
  });

  it("a row's line, the banner's text and a quieter line show the ring for keyboard or programmatic focus, not for a click", () => {
    for (const selector of [
      String.raw`\.line\[tabindex\]`,
      String.raw`\.bannerText`,
      String.raw`\.noteText`,
    ]) {
      expect(ruleIn(list, `${selector}:focus-visible`)).toContain("2px solid var(--focus)");
      // A bare :focus rule would draw it for a mouse click too.
      expect(ruleIn(list, `${selector}:focus`)).toBe("");
    }
  });

  it("the menu's items and the fold keep the app's ring inside their edges", () => {
    expect(list).toMatch(/\n\.menuItem:focus-visible \{\s*outline-offset: -2px/);
    expect(list).toMatch(/\n\.fold:focus-visible \{\s*outline-offset: -2px/);
  });

  it("the menu and the popover redraw their edge as an outline in forced colours", () => {
    const forced = list.slice(list.indexOf("@media (forced-colors: active)"));
    expect(forced).toMatch(/\.menu:not\(:focus-visible\)/);
    expect(forced).toMatch(/\.explain:not\(:focus-visible\)/);
  });
});

describe("Connected agents: motion", () => {
  const list = read("AgentList.module.css");

  it("the banner's height, line and mark follow the motion tokens, so reduced motion cuts them", () => {
    // The disclosure's height glides at --dur (cut with reduced motion), so the whole banner
    // (height, line, mark) is in within about 300 ms.
    expect(ruleIn(list, String.raw`\.joined`)).toContain(
      "grid-template-rows calc(var(--dur) * var(--motion)) var(--ease)",
    );
    // The line is whole when motion is off; the mark only fades.
    expect(ruleIn(list, String.raw`\.tieLine`)).toContain("scaleX(calc(1 - var(--motion)))");
    expect(ruleIn(list, String.raw`\.tieLogo`)).toContain("calc(1 - 0.1 * var(--motion))");
    // Both are born in the same commit as the banner, so their start is @starting-style.
    expect(ruleIn(list, String.raw`\.tieLine`)).toContain("@starting-style");
    expect(ruleIn(list, String.raw`\.tieLogo`)).toContain("@starting-style");
  });

  it("the menu and the popover grow from the control that opened them and leave faster", () => {
    expect(list).toMatch(/\.menu \{[^}]*transform-origin: 100% 0/);
    expect(list).toMatch(/\.explain \{[^}]*transform-origin: 0 100%/);
    // Arriving takes --dur; leaving keeps --dur-fast (the base transition) and shrinks a little.
    expect(list).toMatch(
      /\.menu:not\(\[data-leaving\]\),\s*\.explain:not\(\[data-leaving\]\) \{[^}]*--dur\)/,
    );
    expect(ruleIn(list, String.raw`\.menu\[data-leaving\],\s*\.explain\[data-leaving\]`)).toContain(
      "scale(var(--pop-scale))",
    );
  });
});

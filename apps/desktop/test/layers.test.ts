import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// What sits over what is set once, by the --layer-* tokens, and every overlay uses its own.
const read = (path: string) =>
  readFileSync(fileURLToPath(new URL(`../src/renderer/src/${path}`, import.meta.url)), "utf8");

const tokens = read("tokens.css");
const layer = (name: string) =>
  Number(tokens.match(new RegExp(`--layer-${name}:\\s*(\\d+);`))?.[1]);

describe("stacking order", () => {
  it("space < sheet < panel < dock < Activity < toast < first-run setup < tour < palette < dialogs", () => {
    const order = [
      "sheet",
      "panel",
      "dock",
      "popover",
      "toast",
      "setup",
      "tour",
      "palette",
      "dialog",
    ].map(layer);
    expect(order.every((z) => Number.isInteger(z) && z > 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(new Set(order).size).toBe(order.length);
  });

  it("each overlay takes its layer", () => {
    const uses = (path: string, selector: string, name: string) => {
      const css = read(path);
      const body = css.match(new RegExp(`\\${selector} \\{([^}]*)\\}`))?.[1] ?? "";
      expect(body, `${path} ${selector}`).toContain(`z-index: var(--layer-${name})`);
    };
    uses("shell/Shell.module.css", ".dim", "sheet");
    uses("shell/SettingsWindow.module.css", ".place", "sheet");
    uses("panel/ReadingPanel.module.css", ".panel", "panel");
    // The sheets sit on the sheet layer, under the reading panel; the title bar and the rail over both.
    uses("shell/Stage.module.css", ".area", "sheet");
    uses("shell/TopBar.module.css", ".bar", "dock");
    uses("shell/Rail.module.css", ".rail", "dock");
    uses("shell/Activity.module.css", ".popover", "popover");
    uses("shell/Shell.module.css", ".toastSlot", "toast");
    uses("first-run/FirstRun.module.css", ".backdrop", "setup");
    // The tour's spotlight and popover share one layer over the inert window.
    uses("tour/Tour.module.css", ".layer", "tour");
    // The palette's backdrop covers the rail, so the rail can't be clicked under it.
    uses("palette/Palette.module.css", ".backdrop", "palette");
    uses("components/ConfirmDialog.module.css", ".backdrop", "dialog");
  });
});

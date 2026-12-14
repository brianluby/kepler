import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  ANTIGRAVITY_PATH,
  CLAUDE_PATH,
  COPILOT_PATH,
  CURSOR_PATH,
  GEMINI_PATH,
  OPENAI_PATH,
  ZED_PATH,
} from "../src/renderer/src/components/brand/marks";
import { AGENT_INFO } from "../src/renderer/src/data/agents";

const brand = new URL("../src/renderer/src/components/brand/", import.meta.url);
const pathIn = (name: string) =>
  readFileSync(fileURLToPath(new URL(`${name}.svg`, brand)), "utf8").match(
    /<path d="([^"]+)"/,
  )?.[1];

describe("agent marks", () => {
  it("draw exactly the paths in the official SVG files", () => {
    expect(CLAUDE_PATH).toBe(pathIn("claude"));
    expect(OPENAI_PATH).toBe(pathIn("openai"));
    expect(CURSOR_PATH).toBe(pathIn("cursor"));
    expect(COPILOT_PATH).toBe(pathIn("githubcopilot"));
    expect(GEMINI_PATH).toBe(pathIn("googlegemini"));
    expect(ZED_PATH).toBe(pathIn("zedindustries"));
    expect(ANTIGRAVITY_PATH).toBe(pathIn("antigravity"));
  });

  it("every SVG file is listed in the README, and every mark an agent uses comes from one", () => {
    const readme = readFileSync(fileURLToPath(new URL("README.md", brand)), "utf8");
    const files = readdirSync(fileURLToPath(brand)).filter((f) => f.endsWith(".svg"));
    for (const file of files) expect(readme).toContain(`\`${file}\``);
    const paths = new Set(files.map((f) => pathIn(f.replace(/\.svg$/, ""))));
    for (const info of Object.values(AGENT_INFO)) {
      if (info.mark !== null) expect(paths.has(info.mark)).toBe(true);
    }
  });

  it("the SVG files hold one path in currentColor's place: no fill, no style of their own", () => {
    for (const file of readdirSync(fileURLToPath(brand)).filter((f) => f.endsWith(".svg"))) {
      const svg = readFileSync(fileURLToPath(new URL(file, brand)), "utf8");
      expect(svg.match(/<path /g)).toHaveLength(1);
      expect(svg).not.toMatch(/fill="#|style=/);
    }
  });
});

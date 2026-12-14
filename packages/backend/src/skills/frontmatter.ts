// A tolerant reader for a SKILL.md's front matter: only `name` and `description` are wanted, so
// this reads top-level `key: value` lines (plain, quoted, folded `>` and literal `|` values) and
// never throws. Anything it can't make sense of is simply absent. No YAML dependency on purpose.
import { createHash } from "node:crypto";

export interface ParsedSkill {
  /** From the front matter, trimmed; undefined when absent or empty. */
  name?: string;
  description?: string;
  /** The text after the front matter (the whole file when there is none). */
  body: string;
}

const FENCE = /^---[ \t]*$/;
const END_FENCE = /^(---|\.\.\.)[ \t]*$/;

export function parseSkillFile(text: string): ParsedSkill {
  const src = text.replace(/^﻿/, "");
  const lines = src.split(/\r?\n/);
  if (!FENCE.test(lines[0] ?? "")) return { body: src };
  const end = lines.findIndex((line, i) => i > 0 && END_FENCE.test(line));
  if (end < 0) return { body: src };

  const fields = readFields(lines.slice(1, end));
  const out: ParsedSkill = { body: lines.slice(end + 1).join("\n") };
  const name = fields.get("name")?.trim();
  const description = fields.get("description")?.trim();
  if (name) out.name = name;
  if (description) out.description = description;
  return out;
}

/** Top-level keys only. A value may continue on more-indented lines. */
function readFields(lines: string[]): Map<string, string> {
  const fields = new Map<string, string>();
  let i = 0;
  while (i < lines.length) {
    const line = lines[i] as string;
    const m = /^([A-Za-z_][\w-]*)[ \t]*:[ \t]*(.*)$/.exec(line);
    i++;
    if (!m) continue;
    const key = (m[1] as string).toLowerCase();
    const first = (m[2] ?? "").trim();
    const more: string[] = [];
    while (i < lines.length) {
      const next = lines[i] as string;
      if (next.trim() !== "" && !/^[ \t]/.test(next)) break;
      more.push(next);
      i++;
    }
    while (more.length > 0 && (more.at(-1) as string).trim() === "") more.pop();
    if (!fields.has(key)) fields.set(key, readValue(first, more));
  }
  return fields;
}

function readValue(first: string, more: string[]): string {
  const block = /^([|>])[+-]?[0-9]?(?:[ \t]+#.*)?$/.exec(first);
  if (block) {
    const indent = Math.min(
      ...more.filter((l) => l.trim() !== "").map((l) => /^[ \t]*/.exec(l)?.[0].length ?? 0),
    );
    const body = more.map((l) => l.slice(Number.isFinite(indent) ? indent : 0));
    return block[1] === "|" ? body.join("\n") : fold(body);
  }
  const joined = [first, ...more.map((l) => l.trim())].filter((s) => s !== "").join(" ");
  return unquote(stripComment(joined));
}

/** A folded block: lines join with spaces, blank lines become line breaks. */
function fold(lines: string[]): string {
  const out: string[] = [];
  let para: string[] = [];
  for (const line of lines) {
    if (line.trim() === "") {
      out.push(para.join(" "));
      para = [];
    } else para.push(line.trim());
  }
  out.push(para.join(" "));
  return out.join("\n").trim();
}

function stripComment(value: string): string {
  if (value.startsWith('"') || value.startsWith("'")) return value;
  const at = value.search(/[ \t]#/);
  return at >= 0 ? value.slice(0, at) : value;
}

function unquote(value: string): string {
  const v = value.trim();
  if (v.length >= 2 && v.startsWith("'") && v.endsWith("'")) {
    return v.slice(1, -1).replace(/''/g, "'");
  }
  if (v.length >= 2 && v.startsWith('"') && v.endsWith('"')) {
    return v
      .slice(1, -1)
      .replace(/\\n/g, "\n")
      .replace(/\\t/g, "\t")
      .replace(/\\(["\\/])/g, "$1");
  }
  return v;
}

export function sha256(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

/** The hash renames are matched on: the body with line endings and outer whitespace evened out. */
export function bodyHash(body: string): string {
  return sha256(body.replace(/\r\n/g, "\n").trim());
}

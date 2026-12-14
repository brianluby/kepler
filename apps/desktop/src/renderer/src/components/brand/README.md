# Agent marks

The marks shown next to the agents Kepler connects to.

| File | Mark | Used for | Path data licence | Owner of the mark |
|---|---|---|---|---|
| `claude.svg` | Claude | Claude Code, Claude Desktop | CC0-1.0 | Anthropic |
| `openai.svg` | OpenAI | Codex | CC0-1.0 | OpenAI |
| `cursor.svg` | Cursor | Cursor | CC0-1.0 (Simple Icons' source: cursor.com/brand) | Anysphere |
| `githubcopilot.svg` | GitHub Copilot | GitHub Copilot (VS Code and the Copilot CLI) | MIT: Simple Icons took it from [Primer Octicons](https://primer.style/foundations/icons/copilot-24); the licence text ships in `public/licenses/Primer-Octicons-MIT.txt` | GitHub |
| `googlegemini.svg` | Google Gemini | Gemini CLI | CC0-1.0 (source: gemini.google.com) | Google |
| `antigravity.svg` | Antigravity | Antigravity | MIT: [LobeHub Icons](https://github.com/lobehub/lobe-icons) (`@lobehub/icons-static-svg` 1.107.0, `antigravity.svg`, the one-colour version, unchanged); the licence text ships in `public/licenses/LobeHub-Icons-MIT.txt` | Google |
| `zedindustries.svg` | Zed Industries | Zed | CC0-1.0 (source: the zed-industries/zed repo's logo) | Zed Industries |

- Source: [Simple Icons](https://simpleicons.org) 15.22.0, unchanged (Antigravity: LobeHub Icons, above). The four added on 2026-12-12 are byte for byte the same in 16.40.0. `marks.ts` holds each file's path data; `test/agent-marks.test.ts` keeps the two equal.
- The marks themselves are their owners' trademarks. Kepler uses them only to name the agent a memory or session came from, or the agent a Settings card connects. Don't alter them, recolour them into a brand look, or use them as Kepler's own logo.
- Draw them in a single neutral colour (`currentColor` from a text token), never in their brand colours: the sun stays the only warm thing on screen. The one exception is the project page's agent colours (decisions.md, 2026-12-11), which cover the Claude apps, Codex and You only.
- An agent without a mark here is drawn as a neutral letter monogram (`AgentMark`, `Monogram`). None is today. Simple Icons has no **Antigravity** mark (checked 2026-12-13, version 16.41.0), so its mark comes from LobeHub Icons instead.
- Credited in Settings → About.

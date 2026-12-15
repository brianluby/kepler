# Decisions

## 2026-12-15

**Agreed.** [Local contradiction detection](specs/2026-12-15-local-contradictions-design.md) checks existing and changed individual memories in the background. Session summaries supply context only. The user decides in chat or in Kepler. A colored top-bar widget opens review over the current page. Settings holds the detector controls.

**Builder.** Offer the two [evaluated q8 models](evaluation/local-contradictions.md) on demand. Detection starts off. Amber flags a possible conflict and coral marks one the user has confirmed. Both states include words and an icon.

## 2026-12-14

**Agreed.** Redesign the [Memories reader and resize grips](specs/2026-12-14-interface-design.md#reading-and-resizing) and extend resizing to more panes. Sessions and Space now remember their pane widths.

**Agreed.** Give Kepler a sharper visual style. The [interface specification](specs/2026-12-14-interface-design.md) records the corner sizes, borders and shadows chosen for this pass.

**Agreed.** Use animated project icons in the Memories sidebar and make the [Space panel](specs/2026-12-14-knowledge-galaxy-design.md#memories-sidebar-and-space-panel) more visual, with less repeated text.

**Agreed.** The [Projects overview](specs/2026-12-14-projects-overview-design.md) expands statistics in place when a project is selected. Its animated SVGs match the galaxy stars and personal cloud. The New project form, project header and Settings use the same SVGs. The saved colour applies to each icon’s planets and dust, with the star colour inherited from Space.

**Agreed.** The [knowledge galaxy](specs/2026-12-14-knowledge-galaxy-design.md) replaces the single solar system. The central cloud holds personal memories. Each project is a star, each topic a planet, and each assigned memory a moon. Loose memories form an asteroid belt. Agents and the user share organization controls.

**Agreed.** Drag horizontally to turn around the active focus. Use the wheel or pinch to zoom, moving the pivot toward the intended target. Keep the 20° elevation, 160% depth and 2× orbital speed. Camera glides have independent timing.

**Agreed, 2026-12-14.** The [Overview tab inside a project](specs/2026-12-14-projects-overview-design.md#overview-inside-a-project) uses monochrome statistics and interactive charts, including memories saved by hand. Agent logos retain their existing branding.

**Builder, 2026-12-14.** [Settings → Updates](specs/2026-12-14-interface-design.md#settings-and-updates) distinguishes the browser preview from the installed updater. Builds without update checks offer the Kepler releases page.

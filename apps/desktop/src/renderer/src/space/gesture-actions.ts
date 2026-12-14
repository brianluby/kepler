// What the app does for a click on the space: the pointer finds a moon, a planet, the sun or
// nothing (picking.ts), and this says which actions that dispatches.
import type { Action } from "../state/app-state";
import type { MoonGesture } from "./picking";

export function gestureActions(gesture: MoonGesture, at: { x: number; y: number }): Action[] {
  switch (gesture.type) {
    case "select":
      return [{ type: "selectMemory", id: gesture.id }];
    case "focus":
      return [
        gesture.body.kind === "sun"
          ? { type: "focusSun" }
          : { type: "focusProject", id: gesture.body.projectId },
      ];
    case "menu":
      return [{ type: "openMoonMenu", id: gesture.id, ...at }];
    case "closeMenu":
      return [{ type: "closeMoonMenu" }];
    case "none":
      return [];
  }
}

// Every word the tour ("Show me around") says, and the Example planet's name.
import { TOUR_STOPS } from "../state/app-state";

export type TourStopId = "sun" | "planet" | "search" | "rail" | "status";

export interface TourStop {
  id: TourStopId;
  title: string;
  text: string;
  /** Said instead of `text` when the stop shows the Example planet (no project yet). */
  exampleText?: string;
}

export const TOUR: readonly TourStop[] = [
  {
    id: "sun",
    title: "About me",
    text: "The sun holds what every AI app should know about you. After the tour, click it to read or edit.",
  },
  {
    id: "planet",
    title: "A project and its memories",
    text: "Each planet is a project. Its moons are the memories saved to it, in rings by kind.",
    exampleText:
      "Your projects appear as planets once an app saves to them. This example goes away when the tour ends.",
  },
  {
    id: "search",
    title: "Search everything",
    text: "Find any memory, project or session. Press Ctrl K from anywhere.",
  },
  {
    id: "rail",
    title: "The rail",
    text: "Space, List, Sessions, Projects and Settings, and a button to write a memory yourself.",
  },
  {
    id: "status",
    title: "Status",
    text: "When an app needs you or Kepler is busy, a short note shows here, beside the name. Click it for the details.",
  },
];

if (TOUR.length !== TOUR_STOPS) throw new Error("The tour's copy and TOUR_STOPS disagree");

export const TOUR_COPY = {
  /** The palette command and the Settings button that start the tour. */
  command: "Show me around",
  commandKeywords: "tour help guide onboarding",
  /** Settings → About's row. */
  settingsTitle: "Tour",
  settingsText: "A short tour of the space, search, the rail and the status.",
  settingsButton: "Show me around",
  /** The popover's controls. */
  next: "Next",
  back: "Back",
  done: "Done",
  close: "Close the tour",
  /** The popover's dialog name for screen readers. */
  dialog: "Tour",
  count: (n: number, of: number) => `${n} of ${of}`,
  /** The Example planet's name in the space. */
  example: "Example",
} as const;

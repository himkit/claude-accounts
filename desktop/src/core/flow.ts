// The state of the two flows of the main window: switch accounts, and sign in (store/flows.ts).
// Only the UI and the store use these; what the engine prints is in types.ts.

import type { CliSession } from "./types";

/** The two places that use an account, each with its own login. */
export type Place = "desktop" | "cli";

/** The account ID chosen for each place in the table, before the user confirms the switch. */
export type SwitchChoice = Partial<Record<Place, string>>;

export type SwitchStep = "quit" | "desktop" | "verify" | "cli";

/** The result of a switch in one place. */
export interface SwitchItem {
  place: Place;
  id: string;
  /** signin: the desktop app switched, but the saved login does not work any more. skipped: not tried. */
  state: "done" | "signin" | "failed" | "skipped";
  /** The engine's text for signin and failed. */
  message: string | null;
}

/** A confirmed switch: running, or its result until the user closes it. */
export type SwitchFlow =
  | { kind: "run"; steps: SwitchStep[]; at: number; choice: SwitchChoice }
  | {
      kind: "done";
      items: SwitchItem[];
      notes: string[];
      /** The claude sessions that quit for this switch, so the user can open them again. */
      quit: CliSession[];
      /** What each place used before, for Switch back. */
      before: SwitchChoice;
    };

/** The sign-in sheet. */
export interface SignInFlow {
  place: Place;
  /** The account to sign in to; null for a new one. */
  id: string | null;
  /** The account `place` used when the sheet opened, for "go back". */
  before: string | null;
  phase: "ready" | "saving" | "waiting" | "saved" | "failed";
  savedId: string | null;
  message: string | null;
  /** The claude sessions that quit for this sign-in, so the user can open them again. */
  quit: CliSession[];
}

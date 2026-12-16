// Ported from Sources/ClaudeAccountsCore/Promotion.swift.
// One polite star request after the app proved its value, and a "What's new" link after an update.
// Nothing is sent anywhere: the counts stay in the app's preferences, and the app never stars the repo.

export const repoURL = "https://github.com/himkit/claude-accounts";

export function releaseURL(version: string): string {
  return `${repoURL}/releases/tag/v${version}`;
}

/** The star request shows after this many successful switches. */
export const starAfterSwitches = 10;

/** True from the 10th successful switch until the user answers (either button), then never again. */
export function shouldAskForStar(successfulSwitches: number, answered: boolean): boolean {
  return !answered && successfulSwitches >= starAfterSwitches;
}

export function starRequestText(successfulSwitches: number): string {
  return `Claude Accounts saved you ${successfulSwitches} sign-outs. A star on GitHub helps other people find it.`;
}

/** A released version such as "1.3.0", not a development build such as "1.2.0-8-g68e5dc3". */
export function isRelease(version: string): boolean {
  return /^\d+\.\d+\.\d+$/.test(version);
}

/**
 * The version to announce with "What's new", or null. Not on the first install (`lastSeen` is null),
 * and never for a development build.
 */
export function whatsNew(current: string, lastSeen: string | null): string | null {
  if (!isRelease(current)) return null;
  if (lastSeen == null || lastSeen === current) return null;
  return current;
}

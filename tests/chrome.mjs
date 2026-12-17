// The Chromium binary for the tests: CHROME if set, else the first one found, else Playwright's own.
import { existsSync } from 'node:fs';

export function chromePath() {
  if (process.env.CHROME) return process.env.CHROME;
  return ['/opt/pw-browsers/chromium', '/opt/pw-browsers/chromium-1194/chrome-linux/chrome'].find((p) => existsSync(p));
}

/**
 * Newer Chromium builds log a GL driver performance note ("GPU stall due to ReadPixels") as a
 * warning when the game reads back its one-off thumbnail renders under software rendering. It is
 * the browser's note about the driver, not a warning from the game, so the tests do not count it.
 */
export function driverNote(text) {
  return /GL Driver Message .*GPU stall due to ReadPixels/.test(text);
}

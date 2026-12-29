// Opens the installed Chrome (or Edge) without a window, for tests.
import { existsSync } from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';
export function chromePath() {
  const pf = [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA].filter(Boolean);
  return process.env.CHROME_PATH ?? pf.flatMap((p) => [path.join(p, 'Google/Chrome/Application/chrome.exe'), path.join(p, 'Microsoft/Edge/Application/msedge.exe')]).find(existsSync);
}
export const openBrowser = (o = {}) => chromium.launch({ executablePath: chromePath(), headless: true, ...o });

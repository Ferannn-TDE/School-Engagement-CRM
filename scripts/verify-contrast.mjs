/**
 * Fails if a text or control colour the app uses doesn't meet WCAG AA against the
 * surfaces it sits on, in light mode (audit E05).
 *
 * Run:  npm run verify:contrast
 *
 * The app's colours live in src/index.css (:root --palette-*). This reads them from
 * there, so changing a token re-checks every pair that uses it. Tailwind's own tints
 * (amber-100 behind a warning badge, and so on) are listed below as the sRGB values the
 * browser draws. The browser checks (npm run test:a11y) measure the real pages too;
 * this catches a token change without a browser.
 */
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../src/index.css', import.meta.url), 'utf8');
const root = css.slice(css.indexOf(':root {'), css.indexOf('}', css.indexOf(':root {')));
const palette = Object.fromEntries([...root.matchAll(/--palette-([\w-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)].map((m) => [m[1], m[2]]));

// Tailwind v4 tints used as badge and banner surfaces, as rendered.
const TAILWIND = {
  'amber-50': '#fffbeb', 'amber-100': '#fef3c6', 'green-100': '#dcfce7', 'red-50': '#fef2f2',
  'red-100': '#ffe2e2', 'blue-50': '#eff6ff', 'blue-100': '#dbeafe', white: '#ffffff',
};
const color = (name) => palette[name] ?? TAILWIND[name] ?? null;

/** [text, surface, minimum ratio, where it's used] */
const PAIRS = [
  // Body and supporting text on the page, cards and table stripes.
  ...['neutral-400', 'neutral-500', 'neutral-600', 'neutral-700', 'neutral-800'].flatMap((t) => [
    [t, 'white', 4.5, 'text on cards'],
    [t, 'neutral-50', 4.5, 'text on the page and table stripes'],
  ]),
  ['neutral-500', 'neutral-100', 4.5, 'disabled button label'],
  ['neutral-600', 'neutral-100', 4.5, 'neutral badge'],
  // Status ink on white and on its own badge tint.
  ['success', 'white', 4.5, 'success text'], ['success', 'green-100', 4.5, 'success badge'],
  ['warning', 'white', 4.5, 'warning text'], ['warning', 'amber-100', 4.5, 'warning badge (Unverified, Medium)'],
  ['warning', 'amber-50', 4.5, 'warning banner text'],
  ['error', 'white', 4.5, 'error text'], ['error', 'red-100', 4.5, 'error badge'], ['error', 'red-50', 4.5, 'error banner text'],
  ['info', 'white', 4.5, 'info text'], ['info', 'blue-100', 4.5, 'info badge'], ['info', 'blue-50', 4.5, 'calendar Today'],
  ['siue-red', 'white', 4.5, 'links and secondary buttons'],
  ['attention-high-text', 'white', 4.5, 'overdue priority text'],
  // White text on filled buttons.
  ['white', 'siue-red', 4.5, 'primary button'], ['white', 'siue-maroon', 4.5, 'primary button on hover'],
  ['white', 'error', 4.5, 'destructive button'],
  // Non-text: control edges and the focus ring need 3:1 (WCAG 1.4.11).
  ['control-border', 'white', 3, 'input, select and text area edges'],
  ['focus', 'white', 3, 'keyboard focus ring'], ['focus', 'neutral-50', 3, 'keyboard focus ring on the page'],
];

/**
 * The design system's colour roles (audit/design-system.md "Proposed tokens"): each
 * ink on its own surface and on white. Each role is also a Tailwind utility through
 * @theme (text-positive, bg-positive-surface, border-control, ...), checked below.
 */
const ROLES = [
  ['brand', 'white'], ['brand-pressed', 'brand-pressed-surface'], ['ink', 'white'],
  ['supporting', 'supporting-surface'], ['link', 'white'], ['positive', 'positive-surface'],
  ['attention', 'attention-surface'], ['destructive', 'destructive-surface'],
  ['informational', 'informational-surface'], ['neutral-ink', 'neutral-surface'],
];
for (const [ink, surface] of ROLES) {
  PAIRS.push([ink, surface, 4.5, `${ink} role on its surface`]);
  if (surface !== 'white') PAIRS.push([ink, 'white', 4.5, `${ink} role on white`]);
}
PAIRS.push(['control', 'white', 3, 'border role: control edges']);
const theme = css.slice(css.indexOf('@theme inline {'), css.indexOf('}', css.indexOf('@theme inline {')));
const missingUtilities = [...new Set([...ROLES.flat(), 'control', 'separator', 'focus'])]
  .filter((name) => name !== 'white' && !theme.includes(`--color-${name}: var(--palette-${name});`));

const channel = (v) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const luminance = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => channel(parseInt(hex.slice(i, i + 2), 16)));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a, b) => { const [l1, l2] = [luminance(a), luminance(b)].sort((x, y) => y - x); return (l1 + 0.05) / (l2 + 0.05); };

let failed = 0;
for (const name of missingUtilities) {
  failed++;
  console.log(`FAIL  no Tailwind utility for the ${name} role: add --color-${name}: var(--palette-${name}); to @theme inline`);
}
for (const [text, surface, min, use] of PAIRS) {
  if (!color(text) || !color(surface)) {
    failed++;
    console.log(`FAIL  unknown colour: ${[text, surface].filter((n) => !color(n)).join(' and ')} (not in index.css :root or the Tailwind list)  ${use}`);
    continue;
  }
  const r = ratio(color(text), color(surface));
  const ok = r >= min;
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${r.toFixed(2).padStart(5)}:1 (needs ${min})  ${text} ${color(text)} on ${surface} ${color(surface)}  ${use}`);
}
if (failed) {
  console.error(`\n${failed} colour pair(s) are below WCAG AA. Change the token in src/index.css, not the check.`);
  process.exit(1);
}
console.log(`\nAll ${PAIRS.length} colour pairs meet WCAG AA in light mode.`);

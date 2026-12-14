/**
 * Browser safety settings (audit C11): every page is served with the security headers in
 * vercel.json (no Content-Security-Policy yet), and every link that opens a new tab or
 * leaves the app has rel="noopener noreferrer".
 *
 * Run:  npm run verify:headers
 */
import { strict as assert } from 'node:assert';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

let passed = 0;
let failed = 0;
const check = (name: string, fn: () => void) => {
  try { fn(); passed++; } catch (e) { failed++; console.error(`FAIL ${name}\n  ${(e as Error).message}`); }
};

interface HeaderRule { source: string; headers: Array<{ key: string; value: string }> }
const config = JSON.parse(readFileSync('vercel.json', 'utf8')) as { headers?: HeaderRule[]; rewrites?: unknown[] };

const WANT: Record<string, (v: string) => boolean> = {
  'X-Content-Type-Options': (v) => v === 'nosniff',
  'Referrer-Policy': (v) => v === 'strict-origin-when-cross-origin',
  'X-Frame-Options': (v) => v === 'DENY',
  'Permissions-Policy': (v) => ['camera=()', 'microphone=()', 'geolocation=()'].every((p) => v.split(/,\s*/).includes(p)),
  'Strict-Transport-Security': (v) => /^max-age=(\d+)/.test(v) && Number(/^max-age=(\d+)/.exec(v)![1]) >= 31536000,
};

check('every page gets the security headers', () => {
  const all = (config.headers ?? []).find((r) => r.source === '/(.*)');
  assert.ok(all, 'no headers rule for "/(.*)" in vercel.json');
  for (const [key, ok] of Object.entries(WANT)) {
    const h = all.headers.find((x) => x.key.toLowerCase() === key.toLowerCase());
    assert.ok(h, `missing ${key}`);
    assert.ok(ok(h.value), `${key}: ${h.value}`);
  }
});

check('no Content-Security-Policy yet', () => {
  const keys = (config.headers ?? []).flatMap((r) => r.headers.map((h) => h.key.toLowerCase()));
  assert.ok(!keys.includes('content-security-policy'), 'a CSP is a separate, tested change');
});

check('the app still serves index.html for every route', () => {
  assert.deepEqual(config.rewrites, [{ source: '/(.*)', destination: '/index.html' }]);
});

/** Each <a ...> opening tag in a TSX file, braces in attributes included. */
function anchors(text: string): string[] {
  const out: string[] = [];
  const re = /<a\b/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    let depth = 0;
    let i = m.index;
    for (; i < text.length; i++) {
      const ch = text[i];
      if (ch === '{') depth++;
      else if (ch === '}') depth--;
      else if (ch === '>' && depth === 0) break;
    }
    out.push(text.slice(m.index, i + 1));
  }
  return out;
}

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : f.endsWith('.tsx') ? [p] : [];
  });
}

check('links that open a new tab or leave the app have rel="noopener noreferrer"', () => {
  const bad: string[] = [];
  for (const f of files('src')) {
    for (const tag of anchors(readFileSync(f, 'utf8'))) {
      const external = /target=["{']*_blank/.test(tag) || /href=\{?[`"']https?:/.test(tag) || /href=\{websiteHref\(/.test(tag);
      if (!external) continue;
      const rel = /rel="([^"]*)"/.exec(tag)?.[1].split(/\s+/) ?? [];
      if (!rel.includes('noopener') || !rel.includes('noreferrer')) bad.push(`${relative('.', f)}: ${tag.replace(/\s+/g, ' ').slice(0, 120)}`);
    }
  }
  assert.deepEqual(bad, []);
});

check('no window.open without noopener', () => {
  const bad = files('src').filter((f) => /window\.open\((?![^)]*noopener)/.test(readFileSync(f, 'utf8')));
  assert.deepEqual(bad, []);
});

console.log(`verify:headers  ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);

/**
 * Fails if any app code under src/ checks the sign-in assurance level (aal) or calls
 * Supabase's MFA API.
 *
 * Run:  npm run verify:no-mfa
 *
 * Access is by role only (db/037): nobody needs an authenticator at any level, and the
 * database no longer checks aal anywhere. A screen, guard or role check that looks at aal
 * again would send people to a step that no longer exists, or quietly treat editors and
 * admins as viewers.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const srcDir = join(root, 'src');

const RULES = [
  // supabase.auth.mfa.enroll / challenge / verify / listFactors / unenroll / …
  { name: 'MFA API call', pattern: /\bmfa\s*\??\.\s*[A-Za-z]/g },
  { name: 'assurance level check', pattern: /AuthenticatorAssuranceLevel|\b(currentLevel|nextLevel)\b/g },
  // 'aal', "aal1", aal2, jwt.aal, ->> 'aal' — the level itself, in code or text.
  { name: 'aal check', pattern: /\baal[12]?\b/gi },
  { name: 'MFA route or screen', pattern: /\/mfa\/(enroll|verify)\b|\bMfa(Enroll|Verify)Page\b|\bmfaService\b/g },
];

function* sourceFiles(dir) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) yield* sourceFiles(path);
    else if (/\.(ts|tsx|js|jsx)$/.test(name)) yield path;
  }
}

const found = [];
for (const file of sourceFiles(srcDir)) {
  const text = readFileSync(file, 'utf8');
  const lines = text.split('\n');
  for (const { name, pattern } of RULES) {
    for (const match of text.matchAll(pattern)) {
      const line = text.slice(0, match.index).split('\n').length;
      found.push(`  ${relative(root, file)}:${line}  [${name}]  ${lines[line - 1].trim()}`);
    }
  }
}

if (found.length > 0) {
  console.error(`\nverify:no-mfa FAILED: ${found.length} MFA or aal reference${found.length === 1 ? '' : 's'} in src/\n`);
  console.error([...new Set(found)].join('\n'));
  console.error(`
Access is by role only (db/037): sign-in is email and password for everyone, and the
database gives each account its assigned role at any sign-in level. Don't check aal or
call supabase.auth.mfa in the app; use the role from useRole() for what someone may do.
`);
  process.exit(1);
}

console.log('verify:no-mfa: no aal checks or MFA calls in src/');

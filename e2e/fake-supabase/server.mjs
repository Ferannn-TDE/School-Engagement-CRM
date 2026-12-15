// A stand-in for Supabase, for the browser checks and screenshots only. It serves the
// invented rows in fixtures.mjs and nothing else: no request ever reaches the real
// project, because the app is started with this server's address.
//
// Rule: a request this server does not handle gets an error that names it (method, path
// and query), never an empty success, and is logged to /__fake/unhandled so a test can
// fail on it. Writes are not handled: the checks only read.
//
//   node e2e/fake-supabase/server.mjs            (port 54400, or FAKE_SUPABASE_PORT)
//
// Sign in as admin@example.test, editor@example.test or viewer@example.test with the
// password "fake-password"; app_role answers with that role.

import http from 'node:http';
import { TABLES } from './fixtures.mjs';

const PORT = Number(process.env.FAKE_SUPABASE_PORT ?? 54400);
const PASSWORD = 'fake-password';
const ROLES = { 'admin@example.test': 'admin', 'editor@example.test': 'editor', 'viewer@example.test': 'viewer' };
const unhandled = [];

const b64url = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url');
function tokenFor(email) {
  const now = Math.floor(Date.now() / 1000);
  const payload = { sub: `fake-${ROLES[email]}`, email, role: 'authenticated', aud: 'authenticated', iat: now, exp: now + 3600 };
  return `${b64url({ alg: 'HS256', typ: 'JWT' })}.${b64url(payload)}.fake-signature`;
}
function emailFromToken(auth) {
  const token = (auth ?? '').replace(/^Bearer\s+/i, '');
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const { email } = JSON.parse(Buffer.from(parts[1], 'base64url').toString());
    return ROLES[email] ? email : null;
  } catch {
    return null;
  }
}
const userFor = (email) => ({
  id: `fake-${ROLES[email]}`, aud: 'authenticated', role: 'authenticated', email,
  email_confirmed_at: '2026-01-01T00:00:00Z', app_metadata: { provider: 'email' }, user_metadata: {},
  created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z',
});
function sessionFor(email) {
  const now = Math.floor(Date.now() / 1000);
  return {
    access_token: tokenFor(email), token_type: 'bearer', expires_in: 3600, expires_at: now + 3600,
    refresh_token: `fake-refresh-${ROLES[email]}`, user: userFor(email),
  };
}

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,POST,PATCH,PUT,DELETE,HEAD,OPTIONS',
  'Access-Control-Allow-Headers': '*',
  'Access-Control-Expose-Headers': 'Content-Range, Content-Type',
};
function send(res, status, body, headers = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json', ...CORS, ...headers });
  res.end(body === undefined ? '' : JSON.stringify(body));
}
function refuse(req, res, url, why) {
  const request = `${req.method} ${url.pathname}${url.search}`;
  unhandled.push({ request, why });
  console.error(`[fake-supabase] NOT HANDLED: ${request} (${why})`);
  send(res, 501, { code: 'FAKE501', message: `Fake backend does not handle ${request}: ${why}`, details: why, hint: null });
}

// PostgREST filters: col=op.value. Only the operators the app uses; any other is refused.
function parseValue(raw) {
  if (raw === 'null') return null;
  if (raw === 'true') return true;
  if (raw === 'false') return false;
  return raw;
}
const same = (a, b) => (a === null || b === null ? a === b : String(a) === String(b));
function makeFilter(col, expr) {
  const negate = expr.startsWith('not.');
  const body = negate ? expr.slice(4) : expr;
  const dot = body.indexOf('.');
  const op = body.slice(0, dot);
  const raw = body.slice(dot + 1);
  let test;
  switch (op) {
    case 'eq': test = (v) => same(v ?? null, parseValue(raw)); break;
    case 'neq': test = (v) => !same(v ?? null, parseValue(raw)); break;
    case 'is': test = (v) => same(v ?? null, parseValue(raw)); break;
    case 'in': {
      const list = raw.replace(/^\(|\)$/g, '').split(',').map((s) => s.replace(/^"|"$/g, ''));
      test = (v) => list.some((x) => same(v ?? null, parseValue(x)));
      break;
    }
    case 'gt': test = (v) => v != null && v > raw; break;
    case 'gte': test = (v) => v != null && v >= raw; break;
    case 'lt': test = (v) => v != null && v < raw; break;
    case 'lte': test = (v) => v != null && v <= raw; break;
    default: return null;
  }
  return (row) => (negate ? !test(row[col]) : test(row[col]));
}

function readTable(req, res, url, name) {
  const rows = TABLES[name];
  if (!rows) return refuse(req, res, url, `no table or view named "${name}" in the fake`);
  let out = rows.slice();
  let offset = 0;
  let limit = Infinity;
  for (const [key, value] of url.searchParams) {
    if (key === 'select') continue; // every fixture row already has every column
    if (key === 'offset') { offset = Number(value); continue; }
    if (key === 'limit') { limit = Number(value); continue; }
    if (key === 'order') {
      const keys = value.split(',').map((part) => {
        const [col, dir = 'asc'] = part.split('.');
        return { col, desc: dir === 'desc' };
      });
      out.sort((a, b) => {
        for (const { col, desc } of keys) {
          const x = a[col] ?? '';
          const y = b[col] ?? '';
          if (x < y) return desc ? 1 : -1;
          if (x > y) return desc ? -1 : 1;
        }
        return 0;
      });
      continue;
    }
    const filter = makeFilter(key, value);
    if (!filter) return refuse(req, res, url, `filter "${key}=${value}" is not supported`);
    out = out.filter(filter);
  }
  const range = req.headers.range;
  if (range) {
    const m = /^(\d+)-(\d+)$/.exec(range);
    if (m) { offset = Number(m[1]); limit = Number(m[2]) - offset + 1; }
  }
  const total = out.length;
  const page = out.slice(offset, offset + limit);
  const contentRange = `${page.length ? `${offset}-${offset + page.length - 1}` : '*'}/${total}`;
  const accept = req.headers.accept ?? '';
  if (accept.includes('vnd.pgrst.object')) {
    if (page.length !== 1) {
      return send(res, 406, { code: 'PGRST116', message: `JSON object requested, multiple (or no) rows returned`, details: `${page.length} rows`, hint: null });
    }
    return send(res, 200, page[0], { 'Content-Range': contentRange });
  }
  if (req.method === 'HEAD') return send(res, 200, undefined, { 'Content-Range': contentRange });
  return send(res, 200, page, { 'Content-Range': contentRange });
}

async function body(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const text = Buffer.concat(chunks).toString();
  try { return text ? JSON.parse(text) : {}; } catch { return {}; }
}

// Every request that arrived and whether it was answered, for a page that never settles.
const trace = [];
const traceRequest = (req, res) => {
  const entry = { at: new Date().toISOString(), request: `${req.method} ${req.url}`, answered: false };
  trace.push(entry);
  if (trace.length > 2000) trace.shift();
  res.on('finish', () => { entry.answered = true; });
};

const server = http.createServer((req, res) => {
  traceRequest(req, res);
  // A handler that throws still answers, naming the request, instead of leaving the
  // browser waiting for ever.
  handle(req, res).catch((error) => {
    console.error(`[fake-supabase] ${req.method} ${req.url} failed:`, error);
    if (!res.headersSent) send(res, 500, { message: `The fake backend failed on ${req.method} ${req.url}: ${error?.message ?? error}` });
    else res.end();
  });
});

async function handle(req, res) {
  const url = new URL(req.url, `http://${req.headers.host}`);
  if (req.method === 'OPTIONS') return send(res, 204);

  // Test hooks: what went unhandled, and a way to start a test with a clean list.
  if (url.pathname === '/__fake/unhandled') {
    if (req.method === 'DELETE') unhandled.length = 0;
    return send(res, 200, unhandled);
  }
  if (url.pathname === '/__fake/health') return send(res, 200, { ok: true });
  if (url.pathname === '/__fake/trace') return send(res, 200, trace.filter((t) => !t.answered || url.searchParams.has('all')));

  // Auth
  if (url.pathname === '/auth/v1/token' && req.method === 'POST') {
    const grant = url.searchParams.get('grant_type');
    const b = await body(req);
    if (grant === 'password') {
      if (ROLES[b.email] && b.password === PASSWORD) return send(res, 200, sessionFor(b.email));
      return send(res, 400, { code: 400, error_code: 'invalid_credentials', msg: 'Invalid login credentials' });
    }
    if (grant === 'refresh_token') {
      const role = String(b.refresh_token ?? '').replace('fake-refresh-', '');
      const email = Object.keys(ROLES).find((e) => ROLES[e] === role);
      if (email) return send(res, 200, sessionFor(email));
      return send(res, 400, { code: 400, error_code: 'refresh_token_not_found', msg: 'Invalid Refresh Token' });
    }
    return refuse(req, res, url, `grant_type ${grant} is not supported`);
  }
  if (url.pathname === '/auth/v1/user' && req.method === 'GET') {
    const email = emailFromToken(req.headers.authorization);
    if (email) return send(res, 200, userFor(email));
    return send(res, 401, { code: 401, error_code: 'bad_jwt', msg: 'Not signed in to the fake' });
  }
  if (url.pathname === '/auth/v1/logout' && req.method === 'POST') return send(res, 204);

  // Database
  const rpc = /^\/rest\/v1\/rpc\/([a-z_]+)$/.exec(url.pathname);
  if (rpc) {
    if (rpc[1] === 'app_role') {
      const email = emailFromToken(req.headers.authorization);
      return send(res, 200, email ? ROLES[email] : null);
    }
    return refuse(req, res, url, `rpc ${rpc[1]} is not handled (the checks only read)`);
  }
  const table = /^\/rest\/v1\/([a-z_]+)$/.exec(url.pathname);
  if (table) {
    if (req.method === 'GET' || req.method === 'HEAD') return readTable(req, res, url, table[1]);
    return refuse(req, res, url, `writes are not handled (the checks only read)`);
  }

  return refuse(req, res, url, 'no route');
}

// Node closes an idle connection after 5 s by default; a browser that sends a request
// on it at that moment can wait for ever. Idle connections stay open longer than the
// browser keeps them, so the browser is always the one to close them.
server.keepAliveTimeout = 120_000;
server.headersTimeout = 121_000;

server.listen(PORT, '127.0.0.1', () => {
  console.log(`[fake-supabase] listening on http://127.0.0.1:${PORT}`);
});

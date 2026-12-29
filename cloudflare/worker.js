/* الفكر الصاعد — Cloudflare Worker entry (free plan).
 *
 * The business logic is the same `api` code as before (forgebase/functions/api/index.js, deployed here
 * as api.js). This file only adapts it to Cloudflare:
 *   - D1 (SQLite) instead of the ForgeBase REST database — a small translator for the query strings the
 *     code already uses (eq/neq/gt/gte/lt/lte/in/not.is.null, order, limit, select).
 *   - R2 instead of ForgeBase storage — files are served by this Worker through short-lived signed links.
 *   - CORS for the website; requests without an Origin (the Android/iPhone apps' location service) pass.
 *
 * Bindings / settings (see cloudflare/deploy.py): DB (D1), FILES (R2), PUBLIC_URL, ALLOWED_ORIGINS,
 * HASH_ITER, FORGEBASE_URL + EMAIL_API_KEY + EMAIL_FROM_ADDRESS (email still goes through ForgeBase's
 * email service), and the secrets PIN_KEY and FILE_KEY.
 */
import api, { Fail } from './api.js';

const IDENT = /^[a-z_][a-z0-9_]*$/;
const col = (c) => { if (!IDENT.test(c)) throw new Error('bad column ' + c); return c; };

const DbError = Fail; // errors the shared code already understands (e.g. 409 conflict)

// "a,b" / "\"x\",\"y\"" inside in.( … )
function inList(v) {
  const body = v.replace(/^\(/, '').replace(/\)$/, '');
  const out = []; let cur = '', quoted = false;
  for (const ch of body) {
    if (ch === '"') { quoted = !quoted; continue; }
    if (ch === ',' && !quoted) { out.push(cur); cur = ''; continue; }
    cur += ch;
  }
  if (cur !== '' || body.endsWith(',')) out.push(cur);
  return out;
}

// PostgREST-style query string → SQL pieces.
function parse(qs) {
  const p = new URLSearchParams(qs || '');
  const where = [], args = [];
  let select = '*', order = '', limit = '';
  for (const [k, v] of p) {
    if (k === 'select') { select = v === '*' ? '*' : v.split(',').map((c) => col(c.trim())).join(', '); continue; }
    if (k === 'order') { order = v.split(',').map((o) => { const [c, d] = o.split('.'); return `${col(c)} ${d === 'desc' ? 'DESC' : 'ASC'}`; }).join(', '); continue; }
    if (k === 'limit') { limit = String(Math.max(0, parseInt(v, 10) || 0)); continue; }
    const c = col(k);
    if (v === 'is.null') { where.push(`${c} IS NULL`); continue; }
    if (v === 'not.is.null') { where.push(`${c} IS NOT NULL`); continue; }
    const i = v.indexOf('.'); const op = v.slice(0, i), val = v.slice(i + 1);
    const ops = { eq: '=', neq: '!=', gt: '>', gte: '>=', lt: '<', lte: '<=' };
    if (ops[op]) { where.push(`${c} ${ops[op]} ?`); args.push(val); continue; }
    if (op === 'in') {
      const items = inList(val);
      if (!items.length) { where.push('0'); continue; }
      where.push(`${c} IN (${items.map(() => '?').join(',')})`); args.push(...items); continue;
    }
    throw new Error('unsupported filter ' + k + '=' + v);
  }
  return { select, where: where.length ? ' WHERE ' + where.join(' AND ') : '', args, order: order ? ' ORDER BY ' + order : '', limit: limit ? ' LIMIT ' + limit : '' };
}

const val = (v) => (v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v);

function d1Db(env) {
  const D = env.DB;
  async function run(sql, args) {
    try {
      const r = await D.prepare(sql).bind(...args).all();
      return r.results || [];
    } catch (e) {
      const msg = String(e && e.message || e);
      console.error('d1', msg, sql.slice(0, 200));
      if (/UNIQUE constraint/i.test(msg)) throw new DbError('conflict', 409);
      throw new DbError('server_error', 500);
    }
  }
  async function insertRows(t, rows) {
    if (!rows.length) return [];
    const cols = Array.from(new Set(rows.flatMap((r) => Object.keys(r)))).map(col);
    const per = Math.max(1, Math.floor(100 / cols.length)); // D1: at most 100 bound values per statement
    const out = [];
    for (let i = 0; i < rows.length; i += per) {
      const part = rows.slice(i, i + per);
      const sql = `INSERT INTO ${col(t)} (${cols.join(', ')}) VALUES ${part.map(() => `(${cols.map(() => '?').join(', ')})`).join(', ')} RETURNING *`;
      out.push(...await run(sql, part.flatMap((r) => cols.map((c) => val(r[c])))));
    }
    return out;
  }
  const self = {
    env,
    select: (t, qs = '') => { const x = parse(qs); return run(`SELECT ${x.select} FROM ${col(t)}${x.where}${x.order}${x.limit}`, x.args); },
    one: async (t, qs) => (await self.select(t, `${qs}&limit=1`))[0] || null,
    insert: async (t, row) => { const rows = await insertRows(t, Array.isArray(row) ? row : [row]); return Array.isArray(row) ? rows : rows[0]; },
    update: (t, qs, patch) => {
      const x = parse(qs); const keys = Object.keys(patch).map(col);
      if (!x.where) throw new DbError('server_error', 500);
      if (!keys.length) return self.select(t, qs);
      return run(`UPDATE ${col(t)} SET ${keys.map((k) => `${k} = ?`).join(', ')}${x.where} RETURNING *`, [...keys.map((k) => val(patch[k])), ...x.args]);
    },
    remove: (t, qs) => { const x = parse(qs); if (!x.where) throw new DbError('server_error', 500); return run(`DELETE FROM ${col(t)}${x.where}`, x.args); },
    sql: (sql, args = []) => run(sql, args),
    // R2 storage, keys "<bucket>/<path>"
    async upload(bucket, path, bytes, type) {
      try { await env.FILES.put(`${bucket}/${path}`, bytes, { httpMetadata: { contentType: type } }); }
      catch (e) { console.error('r2 put', e && e.message); throw new DbError('photo_upload_failed', 500); }
    },
    async signed(bucket, path, expiresIn = 3600) {
      if (!path) return null;
      const exp = Math.floor(Date.now() / 1000) + expiresIn;
      const sig = await hmac(env.FILE_KEY, `${bucket}/${path}|${exp}`);
      return `${env.PUBLIC_URL}/files/${bucket}/${path.split('/').map(encodeURIComponent).join('/')}?exp=${exp}&sig=${sig}`;
    },
    removeFiles(bucket, paths) {
      if (!paths.length) return Promise.resolve();
      return env.FILES.delete(paths.map((p) => `${bucket}/${p}`)).catch(() => {});
    },
  };
  return self;
}

async function hmac(secret, text) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(String(secret)), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(text)));
  return Array.from(sig, (b) => b.toString(16).padStart(2, '0')).join('');
}

// GET /files/<bucket>/<path>?exp=…&sig=… — a short-lived link made by db.signed().
async function serveFile(req, env, url) {
  const rest = url.pathname.slice('/files/'.length);
  const key = rest.split('/').map(decodeURIComponent).join('/');
  const exp = Number(url.searchParams.get('exp'));
  const sig = url.searchParams.get('sig') || '';
  if (!exp || exp < Date.now() / 1000) return new Response('Link expired', { status: 403 });
  if (sig !== await hmac(env.FILE_KEY, `${key}|${exp}`)) return new Response('Forbidden', { status: 403 });
  const obj = await env.FILES.get(key);
  if (!obj) return new Response('Not found', { status: 404 });
  const h = new Headers();
  obj.writeHttpMetadata(h);
  h.set('cache-control', 'private, max-age=600');
  h.set('x-content-type-options', 'nosniff');
  return new Response(obj.body, { headers: h });
}

function cors(req, env, res) {
  const origin = req.headers.get('origin');
  const allowed = String(env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
  const h = new Headers(res.headers);
  h.set('vary', 'Origin');
  if (origin && allowed.includes(origin)) h.set('access-control-allow-origin', origin);
  return new Response(res.body, { status: res.status, headers: h });
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    // the dashboard also reads selfies with fetch() for the in-car check, so files carry the CORS header too
    if (url.pathname.startsWith('/files/') && req.method === 'GET') return cors(req, env, await serveFile(req, env, url));
    if (url.pathname === '/functions/v1/api' || url.pathname === '/api') {
      if (req.method === 'OPTIONS') {
        return cors(req, env, new Response(null, { status: 204, headers: {
          'access-control-allow-methods': 'POST, OPTIONS',
          'access-control-allow-headers': 'content-type, apikey, authorization, x-client-info',
          'access-control-max-age': '86400',
        } }));
      }
      let res;
      try {
        res = await api(req, { env, makeDb: () => d1Db(env) });
      } catch (e) {
        console.error('unhandled', e && e.stack);
        res = Response.json({ message: e instanceof DbError ? e.message : 'server_error' }, { status: e instanceof DbError ? e.status : 500 });
      }
      return cors(req, env, res);
    }
    if (url.pathname === '/' || url.pathname === '/health') return Response.json({ ok: true, service: 'alfikr-api' });
    return new Response('Not found', { status: 404 });
  },
};

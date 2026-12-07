// الفكر الصاعد — ForgeBase `api` relay (after the move to Cloudflare).
//
// The live backend is the Cloudflare Worker (cloudflare/worker.js). This function replaces the old
// ForgeBase `api` function so that copies of the website cached in browsers and the Android/iPhone
// apps already installed on phones — which still call the ForgeBase address — keep working: every
// request is passed on to Cloudflare unchanged and the answer is passed back.
// The full original backend is kept in forgebase/functions/api/index.js.
const TARGET = 'https://api.alfikr.workers.dev/functions/v1/api';

export default async function handler(req) {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204 });
  if (req.method !== 'POST') return Response.json({ message: 'method_not_allowed' }, { status: 405 });
  const headers = {
    'content-type': 'application/json',
    'user-agent': req.headers.get('user-agent') || 'AlfikrRelay/1.0',
  };
  const origin = req.headers.get('origin');
  if (origin) headers.origin = origin;
  try {
    const res = await fetch(TARGET, { method: 'POST', headers, body: await req.text() });
    return new Response(await res.arrayBuffer(), {
      status: res.status,
      headers: { 'content-type': res.headers.get('content-type') || 'application/json' },
    });
  } catch (err) {
    console.error('relay failed', err && err.message);
    return Response.json({ message: 'server_error' }, { status: 502 });
  }
}

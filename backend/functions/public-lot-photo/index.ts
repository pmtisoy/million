// Public, read-only image gateway. Only publication snapshots are eligible.
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, OPTIONS', 'Cache-Control': 'no-store' };
const unavailable = () => new Response('Not found', { status: 404, headers: cors });

Deno.serve(async (request: Request) => {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (request.method !== 'GET') return new Response('Method not allowed', { status: 405, headers: cors });
  const id = new URL(request.url).searchParams.get('id');
  if (!id || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return unavailable();
  const base = Deno.env.get('SUPABASE_URL');
  const secret = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || (() => {
    try { return JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}').default; } catch { return ''; }
  })();
  if (!base || !secret) return unavailable();
  const headers = { apikey: secret, Authorization: `Bearer ${secret}` };
  try {
    const approved = await fetch(`${base}/rest/v1/public_listing_media?file_id=eq.${id}&select=file_id&limit=1`, { headers });
    if (!approved.ok || (await approved.json()).length !== 1) return unavailable();
    const query = await fetch(`${base}/rest/v1/lot_files?id=eq.${id}&select=object_path,content_type,category&limit=1`, { headers });
    if (!query.ok) return unavailable();
    const rows = await query.json();
    if (rows.length !== 1 || !['scenic', 'other'].includes(rows[0].category)) return unavailable();
    const { object_path: path, content_type: type } = rows[0];
    if (typeof path !== 'string' || !/^[0-9a-f-]{36}\/[0-9a-f-]{36}\/[0-9a-f-]{36}$/i.test(path) || !path.toLowerCase().endsWith('/' + id.toLowerCase())) return unavailable();
    const object = await fetch(`${base}/storage/v1/object/authenticated/lot-private/${path.split('/').map(encodeURIComponent).join('/')}`, { headers });
    if (!object.ok || Number(object.headers.get('content-length') || 0) > 10485760) return unavailable();
    const bytes = new Uint8Array(await object.arrayBuffer());
    if (bytes.length > 10485760) return unavailable();
    const jpeg = bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    const png = bytes.length > 8 && [137,80,78,71,13,10,26,10].every((b, i) => bytes[i] === b);
    const webp = bytes.length > 12 && String.fromCharCode(...bytes.slice(0,4)) === 'RIFF' && String.fromCharCode(...bytes.slice(8,12)) === 'WEBP';
    if (!((type === 'image/jpeg' && jpeg) || (type === 'image/png' && png) || (type === 'image/webp' && webp))) return unavailable();
    return new Response(bytes, { headers: { ...cors, 'Content-Type': type, 'Content-Disposition': 'inline', 'X-Content-Type-Options': 'nosniff' } });
  } catch { return unavailable(); }
});

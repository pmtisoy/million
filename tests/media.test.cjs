const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

function uploader(client) {
  const window = {};
  const context = { window, crypto: { randomUUID: () => 'file-id' }, URL };
  vm.runInNewContext(read('lot-media.js'), context);
  return window.MillionMedia;
}

test('one upload accepts photos and documents, scoped to the owner and lot', async () => {
  const uploads = [], records = [];
  const client = {
    storage: { from: bucket => { assert.equal(bucket, 'lot-private'); return { upload: async (name, file) => { uploads.push({ name, file }); return { error: null }; } }; } },
    from: name => { assert.equal(name, 'lot_files'); return { insert: async row => { records.push(row); return { error: null }; } }; }
  };
  const files = [{ name: 'view.jpg', type: 'image/jpeg', size: 50 }, { name: 'title.pdf', type: 'application/pdf', size: 100 }];
  const media = uploader(client);
  // Use distinct IDs as a browser would generate for each file.
  let i = 0;
  const window = {};
  vm.runInNewContext(read('lot-media.js'), { window, crypto: { randomUUID: () => `file-${++i}` }, URL });
  const results = await window.MillionMedia.upload(client, 'owner-id', 'lot-id', files);
  assert.equal(results.length, 2);
  assert.equal(uploads[0].name, 'owner-id/lot-id/file-1');
  assert.equal(uploads[1].name, 'owner-id/lot-id/file-2');
  assert.equal(records[0].content_type, 'image/jpeg');
  assert.equal(records[1].content_type, 'application/pdf');
  assert.equal(records[0].owner_id, undefined);
  assert.ok(media.allowedTypes.has('image/webp'));
});

test('unsupported files are rejected and failed registrations clean up the upload', async () => {
  const removed = [];
  const client = {
    storage: { from: () => ({ upload: async () => ({ error: null }), remove: async paths => { removed.push(...paths); } }) },
    from: () => ({ insert: async () => ({ error: { message: 'Could not register file' } }) })
  };
  const results = await uploader(client).upload(client, 'owner', 'lot', [
    { name: 'script.svg', type: 'image/svg+xml', size: 10 },
    { name: 'photo.jpg', type: 'image/jpeg', size: 10 }
  ]);
  assert.match(results[0].error, /JPG, PNG, WebP, or PDF/);
  assert.equal(results[1].error, 'Could not register file');
  assert.deepEqual(removed, ['owner/lot/file-id']);
});

function edge(fetchImpl) {
  let handler;
  const env = { SUPABASE_URL: 'https://example.invalid', SUPABASE_SERVICE_ROLE_KEY: 'server-only-key' };
  const context = { Deno: { env: { get: key => env[key] }, serve: fn => { handler = fn; } }, fetch: fetchImpl, URL, Response, Uint8Array, String, Number, JSON, encodeURIComponent };
  vm.runInNewContext(read('backend/functions/public-lot-photo/index.ts').replace('request: Request', 'request'), context);
  return handler;
}

test('public photo gateway refuses unknown or unpublished files', async () => {
  let calls = 0;
  const handler = edge(async () => { calls++; return new Response('[]', { status: 200 }); });
  const response = await handler(new Request('https://example.invalid/?id=11111111-1111-4111-8111-111111111111'));
  assert.equal(response.status, 404);
  assert.equal(calls, 1);
  assert.equal(response.headers.get('cache-control'), 'no-store');
});

test('public photo gateway returns only a selected image and rejects document bytes', async () => {
  const id = '11111111-1111-4111-8111-111111111111';
  const objectPath = `22222222-2222-4222-8222-222222222222/33333333-3333-4333-8333-333333333333/${id}`;
  async function run(bytes) {
    const handler = edge(async url => {
      if (url.includes('public_listing_media')) return new Response(JSON.stringify([{ file_id: id }]));
      if (url.includes('lot_files')) return new Response(JSON.stringify([{ object_path: objectPath, content_type: 'image/jpeg', category: 'scenic' }]));
      return new Response(Uint8Array.from(bytes));
    });
    return handler(new Request(`https://example.invalid/?id=${id}`));
  }
  const image = await run([0xff, 0xd8, 0xff, 0x00]);
  assert.equal(image.status, 200);
  assert.equal(image.headers.get('content-type'), 'image/jpeg');
  assert.equal(image.headers.get('x-content-type-options'), 'nosniff');
  assert.equal((await run([0x25, 0x50, 0x44, 0x46])).status, 404);
});

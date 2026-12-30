(() => {
  const allowedTypes = new Set(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']);
  const maxBytes = 10 * 1024 * 1024;
  const labels = { unclassified: 'Awaiting classification', document: 'Documents', scenic: 'Scenic views', other: 'Others' };
  async function upload(client, ownerId, listingId, files, onProgress = () => {}) {
    if (!crypto.randomUUID) throw new Error('A secure browser connection is required to upload files.');
    const results = [];
    for (const file of files) {
      if (!allowedTypes.has(file.type) || !file.size || file.size > maxBytes) {
        results.push({ name: file.name, error: 'Use a JPG, PNG, WebP, or PDF up to 10 MB.' });
        continue;
      }
      const id = crypto.randomUUID();
      const objectPath = `${ownerId}/${listingId}/${id}`;
      onProgress(`Uploading ${file.name}...`);
      try {
        const uploaded = await client.storage.from('lot-private').upload(objectPath, file, { contentType: file.type, upsert: false, cacheControl: '60' });
        if (uploaded.error) throw uploaded.error;
        const saved = await client.from('lot_files').insert({ id, listing_id: listingId, object_path: objectPath,
          original_name: file.name.slice(0, 255) || 'Upload', content_type: file.type, size_bytes: file.size });
        if (saved.error) {
          // Cleanup is allowed only if the metadata row was not created.
          await client.storage.from('lot-private').remove([objectPath]);
          throw saved.error;
        }
        results.push({ name: file.name });
      } catch (error) { results.push({ name: file.name, error: error.message || 'Upload failed.' }); }
    }
    return results;
  }
  async function objectUrl(client, file) {
    const { data, error } = await client.storage.from('lot-private').download(file.object_path);
    if (error || !data) throw error || new Error('File is unavailable.');
    return URL.createObjectURL(data);
  }
  window.MillionMedia = Object.freeze({ allowedTypes, maxBytes, labels, upload, objectUrl });
})();

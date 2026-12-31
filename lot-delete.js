(() => {
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  async function removeLot(client, ownerId, lotId, onProgress = () => {}) {
    if (!uuid.test(ownerId) || !uuid.test(lotId)) throw new Error('Invalid account or lot.');
    onProgress('Preparing deletion...');
    const started = await client.rpc('begin_lot_deletion', { p_listing_id: lotId });
    if (started.error) throw started.error;
    const folder = `${ownerId}/${lotId}`;
    for (const bucketName of ['lot-private', 'verification-private']) {
      const bucket = client.storage.from(bucketName);
      let cleared = false;
      for (let page = 0; page < 100; page++) {
        onProgress('Removing uploaded files...');
        const { data: objects, error: listError } = await bucket.list(folder, { limit: 100, offset: 0 });
        if (listError || !Array.isArray(objects)) throw listError || new Error('Could not list uploaded files.');
        if (!objects.length) { cleared = true; break; }
        if (objects.some(object => !object.id || typeof object.name !== 'string' || !object.name || object.name.includes('/'))) {
          throw new Error('An unexpected folder was found. Contact support to complete deletion.');
        }
        const removed = await bucket.remove(objects.map(object => `${folder}/${object.name}`));
        if (removed.error) throw removed.error;
      }
      if (!cleared) throw new Error('Too many files to remove in one attempt. Please retry.');
    }
    onProgress('Removing listing information...');
    const finished = await client.rpc('finish_lot_deletion', { p_listing_id: lotId });
    if (finished.error) throw finished.error;
  }
  window.MillionLotDeletion = Object.freeze({ removeLot });
})();

(() => {
  const id = new URLSearchParams(window.location.search).get('id');
  const config = window.MILLION_SUPABASE;
  if (!id || !window.supabase || !config?.url || !config?.publishableKey) return;
  const client = window.MillionOwnerClient || window.supabase.createClient(config.url, config.publishableKey);
  (async () => {
    const { data: { user }, error } = await client.auth.getUser();
    if (error || !user) return;
    const result = await client.from('lot_registrations').select('id').eq('id', id).eq('owner_id', user.id).maybeSingle();
    if (!result.error && result.data) document.getElementById('preview-complete').hidden = false;
  })().catch(() => {});
})();

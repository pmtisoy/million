(() => {
  const id = new URLSearchParams(window.location.search).get('id');
  const config = window.MILLION_SUPABASE;
  const status = document.getElementById('verification-status');
  if (!id || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    status.textContent = 'Choose a lot from My lots to upload verification documents.'; return;
  }
  if (!window.supabase || !config?.url || !config?.publishableKey || !window.MillionVerification) {
    status.textContent = 'Verification is unavailable. Please reload and try again.'; return;
  }
  const client = window.MillionOwnerClient || window.supabase.createClient(config.url, config.publishableKey);
  const allowed = new Set(['image/jpeg','image/png','image/webp','application/pdf']);
  let revision = 0;
  async function load() {
    const current = ++revision;
    const { data: { user }, error } = await client.auth.getUser();
    if (current !== revision) return;
    if (error || !user) { status.textContent = 'Sign in as the lot owner to upload verification documents.'; return; }
    const [lot, documents] = await Promise.all([
      client.from('lot_registrations').select('id,claim_type,verification_status,verification_note,deletion_started_at').eq('id', id).eq('owner_id', user.id).maybeSingle(),
      client.from('verification_documents').select('listing_id,kind,id,object_path,original_name').eq('listing_id', id)
    ]);
    if (current !== revision) return;
    if (lot.error || documents.error || !lot.data) { status.textContent = 'This lot is unavailable or you do not have access.'; return; }
    if (lot.data.deletion_started_at) {
      status.textContent = 'This lot is being deleted. Return to My lots to finish deletion.';
      document.getElementById('verification-actions').replaceChildren();
      for (const article of document.querySelectorAll('[data-verification-kind]')) { const upload = article.querySelector('.verification-upload'); if (upload) upload.remove(); }
      return;
    }
    document.getElementById('preview-complete').hidden = false;
    const state = lot.data.verification_status;
    const labels = { not_started: 'Not started', in_progress: 'In progress', pending: 'Ready for admin review', needs_info: 'Information requested', verified: 'Verified' };
    status.textContent = `Verification: ${labels[state] || state}.${lot.data.verification_note ? ` Admin note: ${lot.data.verification_note}` : ''}`;
    const docs = new Map(documents.data.map(doc => [doc.kind, doc]));
    const actions = document.getElementById('verification-actions'); actions.replaceChildren();
    if (state === 'needs_info') {
      const resubmit = document.createElement('button'); resubmit.type='button'; resubmit.className='button primary'; resubmit.textContent='Send for verification review';
      resubmit.addEventListener('click', async () => {
        resubmit.disabled=true;
        try { const result=await client.rpc('submit_verification',{p_listing_id:id}); if (result.error) throw result.error; await load(); }
        catch (error) { status.textContent=error.message || 'Could not submit for review.'; resubmit.disabled=false; }
      }); actions.append(resubmit);
    }
    for (const [kind] of window.MillionVerification) {
      const article = document.querySelector(`[data-verification-kind="${kind}"]`);
      if (!article) continue;
      const content = article.querySelector('div');
      const old = content.querySelector('.verification-upload'); if (old) old.remove();
      const wrapper = document.createElement('div'); wrapper.className = 'verification-upload';
      const description = document.createElement('p'); description.className = 'verification-file-status';
      const existing = docs.get(kind);
      description.textContent = existing ? `Uploaded: ${existing.original_name}` : kind === 'title' && lot.data.claim_type !== 'title' ? 'Optional for this lot.' : 'Required document not uploaded.';
      wrapper.append(description);
      if (state === 'verified') {
        const locked = document.createElement('small'); locked.textContent = 'Verified documents are locked. Contact an admin to request changes.'; wrapper.append(locked);
      } else {
        const form = document.createElement('form'); form.className = 'verification-upload-form';
        const input = document.createElement('input'); input.type = 'file'; input.required = true; input.accept = 'image/jpeg,image/png,image/webp,application/pdf';
        input.setAttribute('aria-label', `Choose ${window.MillionVerification.find(item => item[0] === kind)[1]}`);
        const button = document.createElement('button'); button.type = 'submit'; button.className = 'button outline'; button.textContent = existing ? 'Replace file' : 'Upload file';
        const feedback = document.createElement('p'); feedback.className = 'verification-file-status'; feedback.setAttribute('role','status');
        form.append(input, button, feedback);
        form.addEventListener('submit', async event => {
          event.preventDefault(); const file = input.files?.[0];
          if (!file || !allowed.has(file.type) || !file.size || file.size > 10485760) { feedback.textContent = 'Choose a JPG, PNG, WebP or PDF up to 10 MB.'; return; }
          if (!crypto.randomUUID) { feedback.textContent = 'A secure browser connection is required.'; return; }
          button.disabled = true; feedback.textContent = 'Uploading privately...';
          const fileId = crypto.randomUUID(); const path = `${user.id}/${id}/${fileId}`;
          let uploadedFile = false, linkedFile = false;
          try {
            const uploaded = await client.storage.from('verification-private').upload(path, file, { contentType: file.type, upsert: false });
            if (uploaded.error) throw uploaded.error;
            uploadedFile = true;
            const saved = await client.rpc('save_verification_document', { p_listing_id: id, p_kind: kind, p_id: fileId,
              p_original_name: file.name.slice(0,255) || 'Document', p_content_type: file.type, p_size_bytes: file.size });
            if (saved.error) throw saved.error;
            linkedFile = true;
            if (existing) await client.storage.from('verification-private').remove([existing.object_path]);
            await load();
          } catch (error) {
            if (uploadedFile && !linkedFile) { try { await client.storage.from('verification-private').remove([path]); } catch {} }
            feedback.textContent = error.message || 'Upload failed. Please try again.'; button.disabled = false;
          }
        });
        wrapper.append(form);
      }
      content.append(wrapper);
    }
  }
  if (client.auth.onAuthStateChange) client.auth.onAuthStateChange(event => {
    if (event !== 'SIGNED_OUT') return;
    revision += 1;
    for (const article of document.querySelectorAll('[data-verification-kind]')) {
      const upload = article.querySelector('.verification-upload'); if (upload) upload.remove();
    }
    document.getElementById('preview-complete').hidden = true;
    document.getElementById('verification-actions').replaceChildren();
    status.textContent = 'Sign in as the lot owner to upload verification documents.';
  });
  load().catch(() => { status.textContent = 'Could not load verification. Please try again.'; });
})();

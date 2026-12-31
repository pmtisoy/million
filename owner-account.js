(() => {
  const config = window.MILLION_SUPABASE;
  const authMessage = document.querySelector('#auth-message');
  const profileMessage = document.querySelector('#profile-message');
  const message = (element, text, error = false) => {
    if (!element) return;
    element.textContent = text;
    element.classList.toggle('error', error);
  };
  if (!window.supabase || !config?.url || !config?.publishableKey) {
    message(authMessage || profileMessage, 'The account service is unavailable. Check your connection and try again.', true);
    return;
  }
  const client = window.MillionOwnerClient || window.supabase.createClient(config.url, config.publishableKey);
  const signup = document.querySelector('#signup-form');
  const login = document.querySelector('#login-form');
  const profile = document.querySelector('#profile-form');

  if (signup && login) {
    // An existing owner session opens the dashboard instead of showing the sign-in form again.
    client.auth.getUser().then(({ data, error }) => {
      if (!error && data?.user) location.assign('owner-profile.html');
    }).catch(() => {});
    function choose(showSignup) {
      signup.hidden = !showSignup;
      login.hidden = showSignup;
      document.querySelector('#show-signup').setAttribute('aria-pressed', String(showSignup));
      document.querySelector('#show-login').setAttribute('aria-pressed', String(!showSignup));
      message(authMessage, '');
    }
    document.querySelector('#show-signup').addEventListener('click', () => choose(true));
    document.querySelector('#show-login').addEventListener('click', () => choose(false));
    signup.addEventListener('submit', async event => {
      event.preventDefault();
      const values = new FormData(signup);
      const button = signup.querySelector('button[type=submit]');
      button.disabled = true;
      message(authMessage, 'Creating your account…');
      try {
        const { data, error } = await client.auth.signUp({
          email: String(values.get('email')).trim(),
          password: String(values.get('password')),
          options: { data: { username: String(values.get('username')).trim() }, emailRedirectTo: new URL('owner-profile.html', location.href).href }
        });
        if (error) throw error;
        if (data.session) location.assign('owner-profile.html');
        else message(authMessage, 'Your account could not be signed in automatically. Try signing in, or check for a confirmation email if you registered earlier.');
      } catch (error) { message(authMessage, error.message || 'Could not create your account. Please try again.', true); }
      finally { button.disabled = false; }
    });
    login.addEventListener('submit', async event => {
      event.preventDefault();
      const values = new FormData(login);
      const button = login.querySelector('button[type=submit]');
      button.disabled = true;
      message(authMessage, 'Signing in…');
      try {
        const { error } = await client.auth.signInWithPassword({ email: String(values.get('email')).trim(), password: String(values.get('password')) });
        if (error) throw error;
        location.assign('owner-profile.html');
      } catch (error) { message(authMessage, error.message || 'Could not sign in. Please try again.', true); }
      finally { button.disabled = false; }
    });
  }
  if (profile) {
    const loginLink = document.querySelector('#profile-login');
    const signout = document.querySelector('#signout');
    let currentUser;
    let authRevision = 0;
    let previewUrls = [];
    let lotsRevision = 0;
    const uploadMessages = new Map();
    const deleteMessages = new Map();
    window.addEventListener('pagehide', () => previewUrls.forEach(url => URL.revokeObjectURL(url)));
    async function loadLots(user) {
      const currentRevision = ++lotsRevision;
      const section = document.querySelector('#owner-lots');
      const status = document.querySelector('#owner-lots-status');
      const list = document.querySelector('#owner-lots-list');
      if (!section || !status || !list) return;
      section.hidden = false;
      const [lots, reviews, files, selections] = await Promise.all([
        client.from('lot_registrations').select('id,town,barangay,area_sqm,use_occupants,road,water,power,offers,stage,verification_status,verification_note,deletion_started_at,created_at').eq('owner_id', user.id).order('created_at', { ascending: false }),
        client.from('lot_reviews').select('listing_id,review_status,feedback,owner_reply,public_title,public_description,selected_fields,revision'),
        client.from('lot_files').select('id,listing_id,object_path,original_name,content_type,size_bytes,category').eq('owner_id', user.id),
        client.from('lot_review_media').select('listing_id,file_id,is_cover')
      ]);
      if (currentRevision !== lotsRevision) return;
      if (lots.error || reviews.error || files.error || selections.error) { status.textContent = 'Could not load your lots. Please refresh and try again.'; return; }
      const byId = new Map(reviews.data.map(review => [review.listing_id, review]));
      const { element: el, fields, format } = window.MillionWorkflow;
      previewUrls.forEach(url => URL.revokeObjectURL(url)); previewUrls = [];
      list.replaceChildren();
      status.textContent = lots.data.length ? `${lots.data.length} ${lots.data.length === 1 ? 'registration' : 'registrations'}` : 'You have not registered a lot yet.';
      for (const lot of lots.data) {
        const review = byId.get(lot.id);
        const card = el('article', undefined, 'owner-lot-card');
        card.append(el('h3', `${lot.barangay}, ${lot.town}`), el('p', `Approx. ${format('area_sqm', lot.area_sqm)}`));
        const deletionMessage = el('p', deleteMessages.get(lot.id) || '', 'workflow-message'); deletionMessage.setAttribute('role', 'status');
        function deleteButton() {
          const button = el('button', lot.deletion_started_at ? 'Retry deletion' : 'Delete lot', 'button danger-outline'); button.type = 'button';
          button.addEventListener('click', async () => {
            const confirmed = window.confirm('Permanently delete this lot?\n\nAll listing information, uploaded photos and documents, review and verification progress, and any Verified badge will be deleted. If the listing is public, it will be removed from public view.\n\nThis cannot be undone.');
            if (!confirmed) return;
            if (!window.MillionLotDeletion) { deletionMessage.textContent = 'Deletion is unavailable. Please refresh and try again.'; return; }
            button.disabled = true;
            try {
              await window.MillionLotDeletion.removeLot(client, user.id, lot.id, text => { deletionMessage.textContent = text; });
              deleteMessages.delete(lot.id); await loadLots(user);
              const status = document.querySelector('#owner-lots-status');
              if (status) status.textContent = 'The lot and its uploaded files have been deleted.';
            } catch (error) {
              deleteMessages.set(lot.id, `${error.message || 'Could not delete this lot.'} If deletion started, the listing is hidden; retry to finish removing its files.`);
              deletionMessage.textContent = deleteMessages.get(lot.id); button.disabled = false;
              try { await loadLots(user); } catch { /* Keep the retry button available. */ }
            }
          });
          return button;
        }
        if (lot.deletion_started_at) {
          card.append(el('p', 'Deletion is in progress. This lot is hidden from public listings. Retry to finish removing all files.', 'owner-lot-status'), deleteButton(), deletionMessage);
          list.append(card); continue;
        }
        const stage = lot.stage === 'public' ? 'Public' : lot.stage === 'pending_review' ? 'Pending moderator review' : 'Registration';
        const detail = review?.review_status === 'ready' && lot.stage === 'pending_review' ? 'Ready for you to publish' : review?.review_status === 'needs_info' ? 'Information requested' : '';
        const verificationLabels = { not_started: 'Verification not started', in_progress: 'Verification in progress', pending: 'Verification ready for review', needs_info: 'Verification information requested', verified: 'Verified' };
        card.append(el('p', [stage, detail, verificationLabels[lot.verification_status] || 'Verification not started'].filter(Boolean).join(' · '), 'owner-lot-status'));
        if (lot.verification_note) { const note = el('div', undefined, 'workflow-note'); note.append(el('strong', 'Verification note'), el('p', lot.verification_note)); card.append(note); }
        const lotFiles = files.data.filter(file => file.listing_id === lot.id);
        const media = el('div', undefined, 'lot-media');
        media.append(el('strong', 'Photos and documents'));
        if (lot.stage !== 'public') {
          const uploadForm = document.createElement('form'); uploadForm.className = 'lot-upload';
          const label = el('label', 'Choose photos or documents');
          const input = document.createElement('input'); input.type = 'file'; input.multiple = true;
          input.accept = 'image/jpeg,image/png,image/webp,application/pdf'; input.required = true; label.append(input);
          const upload = el('button', 'Upload files', 'button outline'); upload.type = 'submit';
          const result = el('p', uploadMessages.get(lot.id) || 'JPG, PNG, WebP or PDF; up to 10 MB each and 100 files per lot.', 'media-status');
          result.setAttribute('role', 'status'); uploadForm.append(label, upload, result);
          uploadForm.addEventListener('submit', async event => {
            event.preventDefault(); if (!input.files?.length) return;
            if (lotFiles.length + input.files.length > 100) { result.textContent = 'A lot can have up to 100 files.'; return; }
            upload.disabled = true;
            try {
              const results = await window.MillionMedia.upload(client, user.id, lot.id, Array.from(input.files), text => { result.textContent = text; });
              const succeeded = results.filter(item => !item.error).length;
              const failed = results.filter(item => item.error).map(item => `${item.name}: ${item.error}`);
              uploadMessages.set(lot.id, [`${succeeded} ${succeeded === 1 ? 'file' : 'files'} uploaded.`, ...failed].join(' '));
              await loadLots(user);
            } catch (error) { result.textContent = error.message || 'Could not upload the files.'; upload.disabled = false; }
          });
          media.append(uploadForm);
        } else media.append(el('p', 'Unpublish before adding more files.'));
        if (!lotFiles.length) media.append(el('p', 'No files uploaded yet.'));
        for (const category of ['unclassified', 'document', 'scenic', 'other']) {
          const group = lotFiles.filter(file => file.category === category);
          if (!group.length) continue;
          media.append(el('h4', window.MillionMedia.labels[category]));
          for (const file of group) {
            const row = el('div', undefined, 'lot-file-row');
            row.append(el('span', file.original_name));
            if (file.content_type.startsWith('image/')) {
              const view = el('button', 'View photo', 'text-link'); view.type = 'button';
              view.addEventListener('click', async () => {
                view.disabled = true;
                let url;
                try {
                  url = await window.MillionMedia.objectUrl(client, file);
                  if (currentRevision !== lotsRevision) { URL.revokeObjectURL(url); return; }
                  const image = document.createElement('img'); image.src = url; image.alt = file.original_name; image.className = 'lot-file-thumb';
                  await image.decode();
                  if (currentRevision !== lotsRevision) { URL.revokeObjectURL(url); return; }
                  previewUrls.push(url); row.append(image); view.hidden = true;
                } catch {
                  if (url) URL.revokeObjectURL(url);
                  view.textContent = 'Preview unavailable'; view.disabled = false;
                }
              });
              row.append(view);
            }
            const download = el('button', 'Download', 'text-link'); download.type = 'button';
            download.addEventListener('click', async () => {
              download.disabled = true;
              try {
                const url = await window.MillionMedia.objectUrl(client, file);
                const link = document.createElement('a'); link.href = url; link.download = file.original_name; link.click();
                setTimeout(() => URL.revokeObjectURL(url), 60000);
              } catch { download.textContent = 'Download unavailable'; }
              finally { download.disabled = false; }
            });
            row.append(download); media.append(row);
          }
        }
        card.append(media);
        const cardMessage = el('p', '', 'workflow-message'); cardMessage.setAttribute('role', 'status');
        async function action(button, rpc, args) {
          button.disabled = true; cardMessage.textContent = 'Saving...';
          try {
            const { error } = await client.rpc(rpc, args);
            if (error) throw error;
            await loadLots(user);
          } catch (error) { cardMessage.textContent = error.message || 'Could not complete this action.'; button.disabled = false; }
        }
        if (review?.feedback) {
          const box = el('div', undefined, 'workflow-note');
          box.append(el('strong', review.review_status === 'needs_info' ? 'Information requested' : 'Moderator note'), el('p', review.feedback));
          if (review.owner_reply) box.append(el('small', `Your last response: ${review.owner_reply}`));
          card.append(box);
        }
        if (review?.review_status === 'needs_info' && lot.stage !== 'public') {
          const replyForm = document.createElement('form'); replyForm.className = 'workflow-reply';
          const label = el('label', 'Your response');
          const input = document.createElement('textarea'); input.required = true; input.maxLength = 4000; input.rows = 3;
          label.append(input);
          const send = el('button', 'Send response', 'button outline'); send.type = 'submit';
          replyForm.append(label, send);
          replyForm.addEventListener('submit', event => { event.preventDefault(); if (input.value.trim()) action(send, 'reply_to_review', { p_listing_id: lot.id, p_reply: input.value.trim() }); });
          card.append(replyForm);
        }
        if (review?.review_status === 'ready' && lot.stage === 'pending_review') {
          const preview = el('div', undefined, 'workflow-preview');
          preview.append(el('strong', 'Approved public preview'), el('h4', review.public_title));
          if (review.public_description) preview.append(el('p', review.public_description));
          for (const [key, label] of fields) if (review.selected_fields.includes(key)) preview.append(el('p', `${label}: ${format(key, lot[key])}`));
          preview.append(el('small', 'Only the details above will be displayed. This listing will not have a Verified badge.'));
          const publish = el('button', 'Publish listing', 'button primary'); publish.type = 'button';
          publish.addEventListener('click', () => action(publish, 'publish_lot', { p_listing_id: lot.id, p_revision: review.revision }));
          const lotSelections = selections.data.filter(item => item.listing_id === lot.id).sort ( (a, b) => Number(!!b.is_cover) - Number(!!a.is_cover));
          const selectedIds = lotSelections.map(item => item.file_id);
          if (selectedIds.length) {
            const photos = el('div', undefined, 'media-preview-grid');
            preview.append(el('strong', 'Photos selected for publication'), photos,
              el('small', 'Published photos may contain embedded location or other metadata. Review them before publishing.'));
            publish.disabled = true;
            const selected = selectedIds.map(id => lotFiles.find(file => file.id === id));
            if (selected.some(file => !file)) {
              photos.append(el('p', 'A selected photo is unavailable. Ask the moderator to review the selection.'));
            } else {
              Promise.allSettled(selected.map(file => window.MillionMedia.objectUrl(client, file))).then(async results => {
                const urls = results.filter(result => result.status === 'fulfilled').map(result => result.value);
                if (currentRevision !== lotsRevision || results.some(result => result.status === 'rejected')) {
                  urls.forEach(url => URL.revokeObjectURL(url));
                  if (currentRevision === lotsRevision) photos.append(el('p', 'The selected photos could not be loaded. Refresh to review them before publishing.'));
                  return;
                }
                const images = urls.map((url, index) => { const image = document.createElement('img'); image.src = url; image.alt = selected[index].original_name; return image; });
                try {
                  await Promise.all(images.map(image => image.decode()));
                  if (currentRevision !== lotsRevision) { urls.forEach(url => URL.revokeObjectURL(url)); return; }
                  previewUrls.push(...urls); images.forEach((image, index) => { const item = el('div'); if (lotSelections[index].is_cover) item.append(el('strong', 'Cover photo')); item.append(image); photos.append(item); }); publish.disabled = false;
                } catch {
                  urls.forEach(url => URL.revokeObjectURL(url));
                  if (currentRevision === lotsRevision) photos.append(el('p', 'A selected photo could not be displayed. Ask the moderator to review it.'));
                }
              });
            }
          }
          preview.append(publish); card.append(preview);
        }
        const actions = el('div', undefined, 'workflow-actions');
        if (lot.stage === 'registration') {
          const submit = el('button', 'Send for review', 'button primary'); submit.type = 'button';
          submit.addEventListener('click', () => action(submit, 'submit_lot_for_review', { p_listing_id: lot.id }));
          actions.append(submit);
        }
        if (lot.stage === 'public') {
          const view = el('a', 'View public listing', 'text-link'); view.href = `showcase.html?id=${encodeURIComponent(lot.id)}`;
          const unpublish = el('button', 'Unpublish listing', 'button outline'); unpublish.type = 'button';
          unpublish.addEventListener('click', () => action(unpublish, 'unpublish_lot', { p_listing_id: lot.id }));
          actions.append(view, unpublish);
          card.append(el('p', 'Unpublishing will require another moderator approval before publishing again.'));
        }
        const checklist = el('a', 'Verification checklist →', 'text-link'); checklist.href = `get-verified.html?id=${encodeURIComponent(lot.id)}`;
        actions.append(checklist, deleteButton()); card.append(actions, cardMessage, deletionMessage); list.append(card);
      }
    }
    async function load() {
      const currentAuthRevision = authRevision;
      try {
        const { data: { user }, error } = await client.auth.getUser();
        if (currentAuthRevision !== authRevision) return;
        if (error || !user) {
          message(profileMessage, 'Please sign in to view your profile.');
          loginLink.hidden = false;
          return;
        }
        currentUser = user;
        document.querySelector('#profile-email').textContent = user.email || '';
        loadLots(user).catch(() => {
          const status = document.querySelector('#owner-lots-status');
          if (status) status.textContent = 'Could not load your lots. Please refresh and try again.';
        });
        const result = await client.from('owner_profiles').select('username,full_name,mobile_number').eq('user_id', user.id).maybeSingle();
        if (result.error) throw result.error;
        if (currentUser?.id !== user.id) return;
        const data = result.data || {};
        profile.elements.username.value = data.username || user.user_metadata?.username || '';
        profile.elements.fullName.value = data.full_name || '';
        profile.elements.mobile.value = data.mobile_number || '';
        profile.hidden = false;
        signout.hidden = false;
        message(profileMessage, result.data ? 'Your profile is private.' : 'Complete and save your profile.');
      } catch (error) { message(profileMessage, error.message || 'Could not load your profile.', true); }
    }
    profile.addEventListener('submit', async event => {
      event.preventDefault();
      if (!currentUser) return;
      const button = profile.querySelector('button[type=submit]');
      button.disabled = true;
      message(profileMessage, 'Saving your profile…');
      try {
        const { error } = await client.from('owner_profiles').upsert({ user_id: currentUser.id, username: profile.elements.username.value.trim(), full_name: profile.elements.fullName.value.trim() || null, mobile_number: profile.elements.mobile.value.trim() || null, updated_at: new Date().toISOString() }, { onConflict: 'user_id' });
        if (error) throw error;
        message(profileMessage, 'Your profile has been saved.');
      } catch (error) { message(profileMessage, error.code === '23505' ? 'That username is already in use. Please choose another.' : (error.message || 'Could not save your profile.'), true); }
      finally { button.disabled = false; }
    });
    signout.addEventListener('click', async () => {
      const { error } = await client.auth.signOut({ scope: 'local' });
      if (error) { message(profileMessage, 'Could not sign out. Please try again.', true); return; }
      location.assign('owner-auth.html');
    });
    if (client.auth.onAuthStateChange) client.auth.onAuthStateChange((event) => {
      if (event !== 'SIGNED_OUT') return;
      currentUser = undefined; authRevision += 1; lotsRevision += 1;
      previewUrls.forEach(url => URL.revokeObjectURL(url)); previewUrls = [];
      profile.hidden = true; signout.hidden = true; loginLink.hidden = false;
      document.querySelector('#profile-email').textContent = '';
      const lots = document.querySelector('#owner-lots');
      const list = document.querySelector('#owner-lots-list');
      if (lots) lots.hidden = true;
      if (list) list.replaceChildren();
      message(profileMessage, 'Please sign in to view your profile.');
    });
    load();
  }
})();

(() => {
  const status = document.querySelector('#admin-status');
  const login = document.querySelector('#admin-login');
  const form = document.querySelector('#admin-login-form');
  const dashboard = document.querySelector('#admin-dashboard');
  const signout = document.querySelector('#admin-signout');
  const email = document.querySelector('#admin-email');
  const registrationStatus = document.querySelector('#registration-status');
  const registrationList = document.querySelector('#registration-list');
  const config = window.MILLION_SUPABASE;
  let sessionRevision = 0;
  let listRevision = 0;
  let mediaUrls = [];
  function clearMediaUrls() { mediaUrls.forEach(url => URL.revokeObjectURL(url)); mediaUrls = []; }
  window.addEventListener('pagehide', clearMediaUrls);

  function message(text, isError = false) {
    status.textContent = text;
    status.classList.toggle('error', isError);
  }

  function showLogin() {
    sessionRevision += 1;
    listRevision += 1;
    clearMediaUrls();
    dashboard.hidden = true;
    signout.hidden = true;
    login.hidden = false;
    email.textContent = '';
    registrationList.replaceChildren();
  }

  if (!window.supabase || !config?.url || !config?.publishableKey) {
    message('The account service is unavailable. Check your connection and try again.', true);
    return;
  }

  // Admin and owner sessions are separate; signing out here does not sign out an owner session.
  const client = window.supabase.createClient(config.url, config.publishableKey, {
    auth: { storageKey: 'million-admin-auth' }
  });

  async function loadRegistrations() {
    const revision = sessionRevision;
    const currentList = ++listRevision;
    registrationStatus.textContent = 'Loading registrations...';
    clearMediaUrls();
    registrationList.replaceChildren();
    const [registrations, reviews, files, selections] = await Promise.all([
      client.from('lot_registrations')
        .select('id,full_name,mobile,relationship,town,barangay,area_sqm,claim_type,use_occupants,road,water,power,offers,map_pin,known_issues,consent_given_at,stage,verification_status,created_at')
        .order('created_at', { ascending: false }),
      client.from('lot_reviews').select('listing_id,review_status,feedback,owner_reply,public_title,public_description,selected_fields,revision'),
      client.from('lot_files').select('id,listing_id,object_path,original_name,content_type,size_bytes,category'),
      client.from('lot_review_media').select('listing_id,file_id,is_cover')
    ]);
    if (revision !== sessionRevision || currentList !== listRevision) return;
    if (registrations.error || reviews.error || files.error || selections.error) throw registrations.error || reviews.error || files.error || selections.error;
    const data = registrations.data;
    const byId = new Map(reviews.data.map(review => [review.listing_id, review]));
    const { element: el, fields: publicFields, format } = window.MillionWorkflow;
    registrationStatus.textContent = data.length ? `${data.length} private ${data.length === 1 ? 'registration' : 'registrations'}` : 'No registrations have been submitted yet.';
    for (const lot of data) {
      const details = document.createElement('details');
      details.className = 'admin-registration';
      const summary = document.createElement('summary');
      const review = byId.get(lot.id);
      const stage = lot.stage === 'public' ? 'Public' : lot.stage === 'pending_review' ? 'Pending moderator review' : 'Registration';
      const reviewLabel = review?.review_status === 'ready' ? 'Ready for owner' : review?.review_status === 'needs_info' ? 'Information requested' : 'Draft';
      summary.textContent = `${lot.barangay}, ${lot.town} — ${stage} · ${reviewLabel}`;
      const fields = [
        ['Owner contact', lot.full_name], ['Mobile', lot.mobile], ['Relationship to lot', lot.relationship],
        ['Town', lot.town], ['Barangay', lot.barangay], ['Approximate area', `${Number(lot.area_sqm).toLocaleString()} m²`],
        ['Proof of claim', lot.claim_type], ['Current use and occupants', lot.use_occupants],
        ['Road access', lot.road], ['Water', lot.water], ['Power', lot.power],
        ['Open to', lot.offers.join(', ')], ['Map pin', lot.map_pin || 'Not provided'],
        ['Known disputes or debts', lot.known_issues || 'Not provided'],
        ['Consent recorded', new Date(lot.consent_given_at).toLocaleString()],
        ['Submitted', new Date(lot.created_at).toLocaleString()]
      ];
      const list = document.createElement('dl');
      list.className = 'admin-registration-fields';
      for (const [label, value] of fields) {
        const term = document.createElement('dt'); term.textContent = label;
        const description = document.createElement('dd'); description.textContent = value;
        list.append(term, description);
      }
      details.append(summary, list);
      let mediaDirty = false;
      const lotFiles = files.data.filter(file => file.listing_id === lot.id);
      const lotSelections = selections.data.filter(item => item.listing_id === lot.id);
      const selectedIds = new Set(lotSelections.map(item => item.file_id));
      const coverId = lotSelections.find(item => item.is_cover)?.file_id;
      const mediaPanel = el('section', undefined, 'admin-media-panel');
      mediaPanel.append(el('h3', 'Photos and documents'));
      mediaPanel.append(el('p', 'Tag each file. Only images tagged Scenic views or Others can be selected for the public listing. Select one public photo as the cover for Explore Lots. Photo metadata may include location information.'));
      const mediaControls = [];
      const mediaGroups = new Map();
      if (!lotFiles.length) mediaPanel.append(el('p', 'No files uploaded yet.'));
      for (const category of ['unclassified', 'document', 'scenic', 'other']) {
        const group = lotFiles.filter(file => file.category === category);
        const groupElement = el('div', undefined, 'admin-media-group');
        groupElement.append(el('h4', window.MillionMedia.labels[category]));
        groupElement.hidden = group.length === 0;
        mediaGroups.set(category, groupElement); mediaPanel.append(groupElement);
        for (const file of group) {
          const row = el('div', undefined, 'admin-media-row');
          row.append(el('strong', file.original_name));
          if (file.content_type.startsWith('image/')) {
            const image = document.createElement('img'); image.alt = file.original_name; image.className = 'admin-media-thumb';
            const view = el('button', 'View photo', 'text-link'); view.type = 'button';
            view.addEventListener('click', async () => {
              view.disabled = true;
              try {
                const url = await window.MillionMedia.objectUrl(client, file);
                if (revision !== sessionRevision || currentList !== listRevision) { URL.revokeObjectURL(url); return; }
                mediaUrls.push(url); image.src = url; row.append(image); view.hidden = true;
              } catch { view.textContent = 'Preview unavailable'; view.disabled = false; }
            });
            row.append(view);
          }
          const download = el('button', 'Download file', 'text-link'); download.type = 'button';
          download.addEventListener('click', async () => {
            download.disabled = true;
            try {
              const url = await window.MillionMedia.objectUrl(client, file);
              const link = document.createElement('a'); link.href = url; link.download = file.original_name; link.click();
              setTimeout(() => URL.revokeObjectURL(url), 60000);
            } catch { download.textContent = 'Download unavailable'; }
            finally { download.disabled = false; }
          });
          row.append(download);
          const tagLabel = el('label', 'Category');
          const tag = document.createElement('select');
          for (const value of ['unclassified', 'document', 'scenic', 'other']) {
            const option = el('option', window.MillionMedia.labels[value]); option.value = value; tag.append(option);
          }
          tag.value = file.category; tag.disabled = lot.stage === 'public'; tagLabel.append(tag); row.append(tagLabel);
          const publicLabel = el('label', undefined, 'admin-field-choice');
          const chosen = document.createElement('input'); chosen.type = 'checkbox'; chosen.checked = selectedIds.has(file.id);
          const canSelect = () => file.content_type.startsWith('image/') && ['scenic','other'].includes(tag.value) && lot.stage !== 'public';
          chosen.disabled = !canSelect();
          publicLabel.append(chosen, el('span', 'Include this photo in the public preview')); row.append(publicLabel);
          const coverLabel = el('label', undefined, 'admin-field-choice');
          const cover = document.createElement('input'); cover.type = 'radio'; cover.name = `cover-${lot.id}`; cover.checked = coverId === file.id;
          cover.disabled = !chosen.checked || lot.stage === 'public';
          coverLabel.append(cover, el('span', 'Use as cover photo')); row.append(coverLabel);
          tag.addEventListener('change', () => { if (!canSelect()) { chosen.checked = false; cover.checked = false; } chosen.disabled = !canSelect(); cover.disabled = !chosen.checked || lot.stage === 'public'; mediaDirty = true; });
          chosen.addEventListener('change', () => { if (!chosen.checked) cover.checked = false; cover.disabled = !chosen.checked || lot.stage === 'public'; mediaDirty = true; });
          cover.addEventListener('change', () => { mediaDirty = true; });
          mediaControls.push({ file, tag, chosen, cover, row }); groupElement.append(row);
        }
      }
      if (lotFiles.length && lot.stage !== 'public') {
        const mediaMessage = el('p', '', 'workflow-message'); mediaMessage.setAttribute('role', 'status');
        const saveMedia = el('button', 'Save file tags and photo selection', 'button outline'); saveMedia.type = 'button';
        saveMedia.addEventListener('click', async () => {
          saveMedia.disabled = true; mediaMessage.textContent = 'Saving files...';
          try {
            const { error } = await client.rpc('update_lot_media', { p_listing_id: lot.id,
              p_items: mediaControls.map(({ file, tag, chosen, cover }) => ({ id: file.id, category: tag.value, selected: chosen.checked, is_cover: cover.checked })) });
            if (error) throw error;
            for (const [category, groupElement] of mediaGroups) {
              const matching = mediaControls.filter(control => control.tag.value === category);
              groupElement.hidden = matching.length === 0;
              matching.forEach(control => groupElement.append(control.row));
            }
            mediaDirty = false; mediaMessage.textContent = 'Saved. Mark the listing ready again when the review is complete.';
          } catch (error) { mediaMessage.textContent = error.message || 'Could not save file tags.'; }
          finally { saveMedia.disabled = false; }
        });
        mediaPanel.append(saveMedia, mediaMessage);
      }
      details.append(mediaPanel);
      if (review?.owner_reply) {
        const response = el('div', undefined, 'workflow-note');
        response.append(el('strong', 'Owner response'), el('p', review.owner_reply));
        details.append(response);
      }
      if (lot.stage === 'public') {
        details.append(el('p', 'This listing is public. The owner must unpublish it before the preview can be changed.', 'workflow-message'));
      } else {
        const editor = el('form', undefined, 'admin-review-editor');
        editor.append(el('h3', 'Prepare the public version'));
        editor.append(el('p', 'Only selected fields and the title and description below will be visible after the owner publishes. Contact details, map pin, and disputes remain private.'));
        const titleLabel = el('label', 'Public title', 'field');
        const title = document.createElement('input'); title.maxLength = 160; title.value = review?.public_title || ''; titleLabel.append(title);
        const descriptionLabel = el('label', 'Public description', 'field');
        const description = document.createElement('textarea'); description.rows = 3; description.maxLength = 4000; description.value = review?.public_description || ''; descriptionLabel.append(description);
        const fieldset = document.createElement('fieldset'); fieldset.className = 'admin-public-fields';
        fieldset.append(el('legend', 'Owner-provided details to show publicly'));
        const inputs = [];
        for (const [key, label] of publicFields) {
          const item = el('label', undefined, 'admin-field-choice');
          const checkbox = document.createElement('input'); checkbox.type = 'checkbox'; checkbox.value = key;
          checkbox.checked = review?.selected_fields?.includes(key) || false;
          const text = el('span', `${label}: ${format(key, lot[key])}`);
          item.append(checkbox, text); fieldset.append(item); inputs.push(checkbox);
        }
        const feedbackLabel = el('label', 'Needs information / suggestions for the owner', 'field');
        const feedback = document.createElement('textarea'); feedback.rows = 3; feedback.maxLength = 4000;
        feedback.value = review?.feedback || ''; feedbackLabel.append(feedback);
        const editorMessage = el('p', '', 'workflow-message'); editorMessage.setAttribute('role', 'status');
        const buttons = el('div', undefined, 'workflow-actions');
        for (const [targetStatus, label] of [['draft', 'Save draft'], ['needs_info', 'Request information'], ['ready', 'Mark ready for owner']]) {
          const button = el('button', label, targetStatus === 'ready' ? 'button primary' : 'button outline'); button.type = 'button';
          button.disabled = targetStatus === 'ready' && lot.stage !== 'pending_review';
          button.addEventListener('click', async () => {
            if (mediaDirty) { editorMessage.textContent = 'Save file tags and photo selection first.'; return; }
            for (const b of buttons.querySelectorAll('button')) b.disabled = true;
            editorMessage.textContent = 'Saving review...';
            try {
              const { error } = await client.rpc('moderate_lot', {
                p_listing_id: lot.id, p_status: targetStatus, p_feedback: feedback.value.trim(),
                p_title: title.value.trim(), p_description: description.value.trim(),
                p_fields: inputs.filter(input => input.checked).map(input => input.value)
              });
              if (error) throw error;
              await loadRegistrations();
            } catch (error) {
              editorMessage.textContent = error.message || 'Could not save the review.';
              for (const b of buttons.querySelectorAll('button')) b.disabled = b.textContent === 'Mark ready for owner' && lot.stage !== 'pending_review';
            }
          });
          buttons.append(button);
        }
        editor.addEventListener('submit', event => event.preventDefault());
        editor.append(titleLabel, descriptionLabel, fieldset, feedbackLabel, buttons, editorMessage);
        if (lot.stage !== 'pending_review') editor.append(el('small', 'The owner must send this lot for review before it can be marked ready.'));
        details.append(editor);
      }
      registrationList.append(details);
    }
  }

  async function verifyAccess() {
    const { data: { user }, error: userError } = await client.auth.getUser();
    if (userError || !user) {
      showLogin();
      message('');
      return;
    }
    const { data: membership, error } = await client.from('admin_memberships')
      .select('user_id').eq('user_id', user.id).maybeSingle();
    if (error) throw error;
    if (!membership) {
      await client.auth.signOut({ scope: 'local' });
      showLogin();
      message('This account does not have admin access.', true);
      return;
    }
    email.textContent = user.email || '';
    login.hidden = true;
    dashboard.hidden = false;
    signout.hidden = false;
    message('');
    loadRegistrations().catch(() => { registrationStatus.textContent = 'Could not load registrations. Please refresh and try again.'; });
  }

  form.addEventListener('submit', async event => {
    event.preventDefault();
    const values = new FormData(form);
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    message('Signing in…');
    try {
      const { error } = await client.auth.signInWithPassword({
        email: String(values.get('email')).trim(),
        password: String(values.get('password'))
      });
      if (error) throw error;
      form.elements.password.value = '';
      await verifyAccess();
    } catch (error) {
      showLogin();
      message(error.message || 'Could not sign in. Please try again.', true);
    } finally {
      button.disabled = false;
    }
  });

  signout.addEventListener('click', async () => {
    const { error } = await client.auth.signOut({ scope: 'local' });
    if (error) {
      message('Could not sign out. Please try again.', true);
      return;
    }
    form.reset();
    showLogin();
    message('You have signed out.');
  });

  verifyAccess().catch(() => {
    showLogin();
    message('Could not check admin access. Please try again.', true);
  });
})();

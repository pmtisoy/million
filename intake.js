(() => {
  const form = document.querySelector('#intake-form');
  const button = document.querySelector('#continue-preview');
  const status = document.querySelector('#intake-status');
  const login = document.querySelector('#intake-login');
  const config = window.MILLION_SUPABASE;
  if (!form || !button || !status) return;
  if (!window.supabase || !config?.url || !config?.publishableKey || !crypto.randomUUID) {
    status.textContent = 'The registration service is unavailable. Please check your connection and reload.';
    return;
  }
  const client = window.MillionOwnerClient || window.supabase.createClient(config.url, config.publishableKey);
  const registrationId = crypto.randomUUID();
  const offers = [...form.querySelectorAll('input[name="offer"]')];
  const offerError = document.querySelector('#offer-error');
  let signedIn = false;
  function validateOffers() {
    const valid = offers.some(input => input.checked);
    offers[0].setCustomValidity(valid ? '' : 'Please select at least one option.');
    offerError.hidden = valid;
    return valid;
  }
  offers.forEach(input => input.addEventListener('change', validateOffers));
  async function checkSession() {
    const { data: { user }, error } = await client.auth.getUser();
    signedIn = !error && !!user;
    button.disabled = !signedIn;
    login.hidden = signedIn;
    status.textContent = signedIn ? 'Signed in. Your registration will remain private.' : 'Please sign in before registering your land.';
  }
  form.addEventListener('submit', async event => {
    event.preventDefault();
    validateOffers();
    if (!signedIn || !form.reportValidity()) return;
    const data = new FormData(form);
    const value = key => String(data.get(key) || '').trim();
    const entry = {
      id: registrationId,
      full_name: value('fullName'), mobile: value('mobile'), relationship: value('relationship'),
      town: value('town'), barangay: value('barangay'), area_sqm: Number(value('area')),
      claim_type: value('claim'), use_occupants: value('useAndOccupants'),
      road: value('road'), water: value('water'), power: value('power'),
      offers: data.getAll('offer'), map_pin: value('mapPin') || null,
      known_issues: value('issues') || null, consent_accepted: data.get('consent') === 'on'
    };
    button.disabled = true;
    status.textContent = 'Saving your registration...';
    try {
      const { error } = await client.from('lot_registrations').insert(entry);
      if (error && error.code === '23505') {
        const existing = await client.from('lot_registrations').select('id').eq('id', registrationId).maybeSingle();
        if (existing.error || !existing.data) throw error;
      } else if (error) throw error;
      window.location.assign(`get-verified.html?id=${encodeURIComponent(registrationId)}`);
    } catch (error) {
      status.textContent = error.message || 'Could not save your registration. Please try again.';
      button.disabled = false;
    }
  });
  checkSession().catch(() => { status.textContent = 'Could not check your account. Please reload and try again.'; });
})();

(() => {
  const form = document.querySelector('#intake-form');
  const button = document.querySelector('#continue-preview');
  if (!form || !button) return;
  const offers = [...form.querySelectorAll('input[name="offer"]')];
  const offerError = document.querySelector('#offer-error');

  // This prototype never submits the form or persists entered information.
  form.addEventListener('submit', event => event.preventDefault());
  function validateOffers() {
    const valid = offers.some(input => input.checked);
    offers[0].setCustomValidity(valid ? '' : 'Please select at least one option.');
    offerError.hidden = valid;
    return valid;
  }
  offers.forEach(input => input.addEventListener('change', () => {
    if (offers.some(option => option.checked)) {
      offers[0].setCustomValidity('');
      offerError.hidden = true;
    }
  }));
  button.addEventListener('click', () => {
    validateOffers();
    if (!form.reportValidity()) return;
    form.reset();
    window.location.assign('get-verified.html?preview=1');
  });
  button.disabled = false;
})();

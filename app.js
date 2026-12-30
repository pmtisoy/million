const grid = document.querySelector('#listing-grid');
const showcase = document.querySelector('#showcase');
// These values are fictional demo data. Real badges require server-side review and publication rules.
const infoBadge = (code, kind, label, explanation) => `<span class="verification-info"><button type="button" class="badge-trigger ${kind === 'verified' ? 'verified-badge' : 'agreement-badge ' + kind + '-badge'}" aria-expanded="false" aria-describedby="${kind}-${code}" aria-label="${kind === 'verified' ? 'Verified, demo' : label + ', demo'}. More information">${label} <span class="verified-info-icon" aria-hidden="true">i</span></button><span id="${kind}-${code}" class="verification-tooltip" role="tooltip">${explanation}</span></span>`;
const badges = listing => {
  if (listing.isVerified !== true) return '';
  const result = [infoBadge(listing.code, 'verified', '✓ Verified · demo', 'For a real listing, verified means required reviews passed, such as checks on identity, land documents and site conditions. Demo only: no checks were performed.')];
  if (listing.saleAvailable === true) result.push(infoBadge(listing.code, 'sale', 'For sale', 'In this example, the owner is open to a sale and transfer of ownership, subject to agreement and due diligence.'));
  if (listing.landClassification === 'agricultural') result.push(infoBadge(listing.code, 'land', 'Agricultural', 'Example classification only. Permitted uses and tax assessment depend on the applicable rules and local authorities.'));
  if (listing.landClassification === 'non-agricultural') result.push(infoBadge(listing.code, 'land', 'Non-agricultural', 'Example classification only. Commercial use depends on zoning, permits and other applicable approvals.'));
  return `<span class="badge-group">${result.join('')}</span>`;
};
const formatDate = date => new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US',{month:'long',year:'numeric',timeZone:'UTC'});

if (grid) {
  const controls = ['province','town','concept','size','offer','sort'].map(id => document.getElementById(id));
  function render() {
    const [province,town,concept,size,offer,sort] = controls.map(el => el.value);
    const filtered = listings.filter(l => (!province || l.province===province) && (!town || l.town===town) && (!concept || l.concept===concept) && (!size || l.sizeKey===size) && (!offer || l.offer===offer));
    filtered.sort((a,b) => b[sort==='reviewed'?'reviewed':'published'].localeCompare(a[sort==='reviewed'?'reviewed':'published']));
    document.getElementById('results-count').textContent = `${filtered.length} example ${filtered.length===1?'listing':'listings'}`;
    document.getElementById('empty').hidden = filtered.length > 0;
    grid.innerHTML = filtered.map(l => `<article class="listing-card"><a class="card-image card-image-link" href="showcase.html?id=${encodeURIComponent(l.code)}" style="background-image:url('${l.photo}'),url('${l.art}.svg')" aria-label="View ${l.title}"><span class="card-tag">FICTIONAL EXAMPLE</span><span class="card-index">${l.code}</span></a><div class="card-body"><div class="card-meta"><span>${l.town.toUpperCase()}${l.island ? ` · ${l.island.toUpperCase()}` : ""} · ${l.province.toUpperCase()}</span><span>${l.size}</span></div><div class="badge-row">${badges(l)}${l.isVerified === true ? `<span>Sample review · ${formatDate(l.reviewed)}</span>` : ""}</div><h2 class="card-title">${l.title}</h2><p class="card-description">${l.description}</p><div class="card-facts">${l.facts.map(f=>`<span>${f}</span>`).join('')}</div><div class="card-bottom"><span>Capital: to be assessed</span><a href="showcase.html?id=${encodeURIComponent(l.code)}">View lot &nbsp; ↗</a></div></div></article>`).join('');
  }
  function clearFilters() { controls.forEach(el => el.selectedIndex=0); render(); }
  controls.forEach(el=>el.addEventListener('change',render));
  document.getElementById('clear').addEventListener('click',clearFilters);
  document.getElementById('empty-clear').addEventListener('click',clearFilters);
  render();
}

if (showcase) {
  const code = new URLSearchParams(window.location.search).get('id');
  const l = listings.find(item=>item.code===code);
  if (!l) {
    showcase.innerHTML = '<div class="showcase-missing"><span class="section-number">LISTING NOT FOUND</span><h1>Let’s find another possibility.</h1><p>This example is unavailable or the link is incomplete.</p><a class="button primary" href="listings.html">Browse example lots ↗</a></div>';
  } else {
    document.title = `${l.title} — Million`;
    showcase.innerHTML = `<a class="breadcrumb" href="listings.html">← All example lots</a><div class="showcase-heading"><div><div class="showcase-meta"><span>${l.code} &nbsp; / &nbsp; ${l.town.toUpperCase()}${l.island ? `, ${l.island.toUpperCase()}` : ""}, ${l.province.toUpperCase()}</span>${badges(l)}</div><h1>${l.title}</h1><p>${l.description}</p></div><div class="showcase-size"><span>APPROXIMATE SIZE</span><strong>${l.size}</strong></div></div>
      <div class="showcase-image" style="background-image:url('${l.photo}'),url('${l.art}.svg')" role="img" aria-label="Example property image; listing location and details are fictional"><span class="card-tag">FICTIONAL EXAMPLE · SAMPLE IMAGE</span></div>
      <div class="showcase-layout"><div class="showcase-main"><div class="showcase-notice"><strong>Verified badge shown for demonstration</strong><p>This is a made-up lot. Its features, review date and checks are fictional; no real verification has been performed.</p></div>
      <section class="showcase-section"><span class="section-number">THE OPPORTUNITY</span><h2>A place with <em>possibility.</em></h2><p>${l.description} The concept below illustrates how a listing could communicate its potential and limitations.</p><div class="card-facts">${l.facts.map(f=>`<span>${f}</span>`).join('')}</div></section>
      <section class="showcase-section"><span class="section-number">LOT FEATURES</span><h2>Getting to know <em>the land.</em></h2><dl class="feature-list"><div><dt>Terrain</dt><dd>${l.terrain}</dd></div><div><dt>Road access</dt><dd>${l.road}</dd></div><div><dt>Water</dt><dd>${l.water}</dd></div><div><dt>Power</dt><dd>${l.power}</dd></div><div><dt>Flood exposure</dt><dd>${l.flood}</dd></div></dl></section>
      <section class="showcase-section"><span class="section-number">A POSSIBLE DIRECTION</span><h2>${l.concept} <em>potential.</em></h2><p>${l.conceptReason}</p><p><strong>Things to consider:</strong> ${l.risks}</p><p><strong>Capital:</strong> To be assessed.</p></section>
      <section class="showcase-section"><span class="section-number">A CLEARER PICTURE</span><h2>Limitations & <em>next steps.</em></h2><p>${l.limitations}</p><p>Verification would cover only the checks actually stated and would not guarantee investment results.</p></section></div>
      <aside class="showcase-aside"><div class="aside-card"><span class="section-number">EXAMPLE OFFER</span><h3>${l.offer}</h3><p>${l.term}</p>${l.isVerified === true && l.saleAvailable === true ? "<p>Also available for sale, subject to agreement.</p>" : ""}<p><strong>Excluded uses</strong><br>${l.excluded}</p><hr><span class="section-number">ILLUSTRATIVE REVIEW</span><p>Example review date: ${formatDate(l.reviewed)}.</p><p>No identity, ownership, legal or site checks were actually performed for this fictional lot.</p><a class="button primary" href="index.html#partners">Discuss the concept <span>↗</span></a><small>Requests for actual property details are not active in this preview.</small></div></aside></div>`;
  }
}

// Keep the explanation available to touch and keyboard users as well as on hover.
document.addEventListener('click', event => {
  const button = event.target.closest('.badge-trigger');
  document.querySelectorAll('.badge-trigger[aria-expanded="true"]').forEach(openButton => {
    if (openButton !== button) openButton.setAttribute('aria-expanded', 'false');
  });
  if (button) {
    const wrapper = button.closest('.verification-info');
    wrapper.classList.remove('dismissed');
    button.setAttribute('aria-expanded', button.getAttribute('aria-expanded') === 'true' ? 'false' : 'true');
  }
});
document.addEventListener('keydown', event => {
  if (event.key !== 'Escape') return;
  document.querySelectorAll('.verification-info').forEach(wrapper => {
    const button = wrapper.querySelector('.badge-trigger');
    if (button.getAttribute('aria-expanded') === 'true' || wrapper.contains(document.activeElement)) {
      button.setAttribute('aria-expanded', 'false');
      wrapper.classList.add('dismissed');
    }
  });
});
document.addEventListener('focusout', event => {
  const wrapper = event.target.closest('.verification-info');
  if (wrapper && !wrapper.contains(event.relatedTarget)) wrapper.classList.remove('dismissed');
});
document.addEventListener('mouseout', event => {
  const wrapper = event.target.closest('.verification-info');
  if (wrapper && !wrapper.contains(event.relatedTarget)) wrapper.classList.remove('dismissed');
});

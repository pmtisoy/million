(() => {
  const grid = document.querySelector('#public-grid');
  const showcase = document.querySelector('#public-showcase');
  if (!grid && !showcase) return;
  const status = document.querySelector(grid ? '#public-status' : '#showcase-status');
  const config = window.MILLION_SUPABASE;
  if (!window.supabase || !window.MillionWorkflow || !config?.url || !config?.publishableKey) {
    status.textContent = 'Listings are unavailable. Please try again later.'; return;
  }
  const client = window.MillionOwnerClient || window.supabase.createClient(config.url, config.publishableKey);
  const { element: el, fields, format } = window.MillionWorkflow;
  const example = { province: 'Cebu', concept: 'Retreat', area: 1500, offer: 'lease', photo: 'photos/lot-001.webp' };
  const has = (object, key) => Object.prototype.hasOwnProperty.call(object || {}, key) && object[key] !== null && object[key] !== '';
  const titleCase = value => String(value).replace(/^./, letter => letter.toUpperCase());
  const valueFor = listing => {
    const f = listing.fields || {};
    const area = has(f, 'area_sqm') && Number.isFinite(Number(f.area_sqm)) ? Number(f.area_sqm) : null;
    const offers = Array.isArray(f.offers) && f.offers.length ? f.offers : null;
    return { town: has(f, 'town') ? String(f.town) : '', area: area ?? example.area,
      areaExample: area === null, offers: offers || [example.offer], offerExample: !offers };
  };
  function photo(id, alt) {
    const image = document.createElement('img');
    image.src = id ? `${config.url}/functions/v1/public-lot-photo?id=${encodeURIComponent(id)}` : example.photo;
    image.alt = id ? alt : 'Example image, not a photo of this lot'; image.loading = 'lazy'; return image;
  }
  function photoLink(listing, media) {
    const pictures = media.filter(item => item.listing_id === listing.listing_id);
    const cover = pictures.find(item => item.is_cover) || pictures[0];
    const link = el('a', undefined, 'card-image card-image-link');
    link.href = `showcase.html?id=${encodeURIComponent(listing.listing_id)}`;
    link.setAttribute('aria-label', `View ${listing.title}`);
    link.append(photo(cover?.file_id, listing.title));
    if (!cover) link.append(el('span', 'EXAMPLE IMAGE', 'card-tag'));
    link.append(el('span', listing.listing_id.slice(0, 8).toUpperCase(), 'card-index'));
    return link;
  }
  let badgeSequence = 0;
  function badge(label, explanation, css) {
    const wrapper = el('span', undefined, 'verification-info');
    const button = el('button', label + ' ⓘ', `badge-trigger ${css}`); button.type = 'button';
    button.setAttribute('aria-expanded','false');
    const tooltip = el('span', explanation, 'verification-tooltip'); tooltip.setAttribute('role','tooltip');
    tooltip.id = `badge-info-${++badgeSequence}`; button.setAttribute('aria-describedby', tooltip.id);
    let open = false;
    button.addEventListener('click', () => { open = !open; button.setAttribute('aria-expanded',String(open)); });
    wrapper.append(button, tooltip); return wrapper;
  }
  function renderBadges(listing, container) {
    if (!listing.is_verified) return;
    const group = el('span', undefined, 'badge-group');
    group.append(badge('✓ Verified', 'An admin reviewed the submitted checklist documents. This does not guarantee ownership, title, permitted use, or investment outcomes.', 'verified-badge'));
    if (listing.land_classification === 'agricultural' || listing.land_classification === 'commercial') {
      group.append(badge(titleCase(listing.land_classification), 'Classification recorded during admin review. Confirm allowed uses with the relevant authorities.', 'agreement-badge'));
    }
    if (Array.isArray(listing.fields?.offers) && listing.fields.offers.includes('sale')) {
      group.append(badge('For sale', 'The owner is open to sale, subject to agreement and due diligence.', 'agreement-badge'));
    }
    container.append(group);
  }
  function selectedDetails(listing, container) {
    for (const [key, label] of fields) {
      if (!has(listing.fields, key)) continue;
      const item = el('div'); item.append(el('dt', label), el('dd', format(key, listing.fields[key]))); container.append(item);
    }
  }
  function addFact(container, text) { container.append(el('span', text)); }
  function addSection(container, eyebrow, heading, text) {
    const section = el('section', undefined, 'showcase-section');
    section.append(el('span', eyebrow, 'section-number'), el('h2', heading));
    if (text) section.append(el('p', text)); container.append(section); return section;
  }
  async function loadGrid() {
    const [listings, media] = await Promise.all([
      client.from('public_listings').select('listing_id,title,description,fields,published_at,is_verified,land_classification').order('published_at', { ascending: false }),
      client.from('public_listing_media').select('listing_id,file_id,is_cover')
    ]);
    if (listings.error || media.error) throw listings.error || media.error;
    const data = listings.data;
    const empty = document.querySelector('#public-empty');
    const noResults = document.querySelector('#public-no-results');
    const province = document.querySelector('#filter-province');
    const town = document.querySelector('#filter-town');
    const concept = document.querySelector('#filter-concept');
    const size = document.querySelector('#filter-size');
    const offer = document.querySelector('#filter-offer');
    const clear = document.querySelector('#clear-filters');
    const emptyClear = document.querySelector('#empty-clear');
    if (town) {
      const towns = [...new Set(data.map(item => valueFor(item).town).filter(Boolean))].sort((a, b) => a.localeCompare(b));
      for (const value of towns) { const option = el('option', value); option.value = value; town.append(option); }
    }
    function render() {
      const filtered = data.filter(item => {
        const display = valueFor(item);
        if (province?.value && province.value !== example.province) return false;
        if (town?.value && display.town !== town.value) return false;
        if (concept?.value && concept.value !== example.concept) return false;
        if (size?.value && (size.value === 'small' ? display.area >= 2000 : display.area < 2000)) return false;
        if (offer?.value && !display.offers.some(value => String(value).toLowerCase() === offer.value)) return false;
        return true;
      });
      empty.hidden = data.length > 0;
      if (noResults) noResults.hidden = data.length === 0 || filtered.length > 0;
      status.textContent = data.length ? `${filtered.length} ${filtered.length === 1 ? 'listing' : 'listings'}` : '';
      grid.replaceChildren();
      for (const listing of filtered) {
        const display = valueFor(listing); const f = listing.fields || {};
        const card = el('article', undefined, 'listing-card'); const image = photoLink(listing, media.data);
        const body = el('div', undefined, 'card-body');
        const meta = el('div', undefined, 'card-meta');
        meta.append(el('span', `${display.town ? display.town.toUpperCase() + ' · ' : ''}${example.province.toUpperCase()} (EXAMPLE)`),
          el('span', `${display.area.toLocaleString()} m²${display.areaExample ? ' · example' : ''}`));
        const badgeRow = el('div', undefined, 'badge-row'); if (listing.is_verified) renderBadges(listing, badgeRow); else badgeRow.append(el('span', 'Not verified'));
        body.append(meta, badgeRow, el('h2', listing.title, 'card-title'));
        body.append(el('p', listing.description || 'Example description: A place to explore new possibilities.', 'card-description'));
        const facts = el('div', undefined, 'card-facts');
        if (has(f, 'road')) addFact(facts, `Road: ${format('road', f.road)}`);
        if (has(f, 'power')) addFact(facts, `Power: ${format('power', f.power)}`);
        addFact(facts, `${example.concept} · example concept`);
        addFact(facts, `${display.offers.map(titleCase).join(' / ')}${display.offerExample ? ' · example' : ''}`);
        const bottom = el('div', undefined, 'card-bottom'); bottom.append(el('span', 'Capital: to be assessed'));
        const link = el('a', 'View lot ↗'); link.href = image.href; bottom.append(link);
        body.append(facts, bottom); card.append(image, body); grid.append(card);
      }
    }
    const controls = [province, town, concept, size, offer].filter(Boolean);
    const clearFilters = () => { controls.forEach(control => { control.value = ''; }); render(); };
    controls.forEach(control => control.addEventListener('change', render));
    if (clear) clear.addEventListener('click', clearFilters);
    if (emptyClear) emptyClear.addEventListener('click', clearFilters);
    render();
  }
  async function loadShowcase() {
    const id = new URLSearchParams(location.search).get('id');
    if (!id || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) { status.textContent = 'This listing is unavailable.'; return; }
    const { data, error } = await client.from('public_listings').select('listing_id,title,description,fields,published_at,is_verified,land_classification').eq('listing_id', id).maybeSingle();
    if (error) throw error;
    if (!data) { status.textContent = 'This listing is unavailable.'; return; }
    const media = await client.from('public_listing_media').select('file_id,is_cover').eq('listing_id', id);
    if (media.error) throw media.error;
    const pictures = [...media.data].sort((a, b) => Number(!!b.is_cover) - Number(!!a.is_cover));
    const display = valueFor(data); const f = data.fields || {};
    status.textContent = ''; document.title = `${data.title} - Million`; showcase.replaceChildren();
    const heading = el('div', undefined, 'showcase-heading'); const intro = el('div');
    const meta = el('div', undefined, 'showcase-meta'); meta.append(el('span', `${display.town || 'Location not shared'} · ${example.province} (example)`));
    renderBadges(data, meta);
    intro.append(meta, el('h1', data.title), el('p', data.description || 'Example description: A place to explore new possibilities.'));
    const size = el('div', undefined, 'showcase-size'); size.append(el('span', 'APPROXIMATE SIZE'), el('strong', `${display.area.toLocaleString()} m²${display.areaExample ? ' · example' : ''}`));
    heading.append(intro, size); showcase.append(heading);
    const hero = el('div', undefined, 'showcase-image'); hero.append(photo(pictures[0]?.file_id, data.title));
    if (!pictures.length) hero.append(el('span', 'EXAMPLE IMAGE', 'card-tag')); showcase.append(hero);
    if (pictures.length > 1) { const gallery = el('div', undefined, 'showcase-gallery'); pictures.slice(1).forEach((item, index) => gallery.append(photo(item.file_id, `${data.title} - photo ${index + 2}`))); showcase.append(gallery); }
    const layout = el('div', undefined, 'showcase-layout'); const main = el('div', undefined, 'showcase-main');
    const notice = el('div', undefined, 'showcase-notice'); notice.append(el('strong', 'Some details are examples'), el('p', 'Example information and images are placeholders and have not been confirmed for this listing. Only published listing details are actual owner-provided information.'));
    main.append(notice);
    const opportunity = addSection(main, 'THE OPPORTUNITY', 'A place with possibility.', data.description || 'Example description: A place to explore new possibilities.');
    const facts = el('div', undefined, 'card-facts');
    if (has(f, 'road')) addFact(facts, `Road: ${format('road', f.road)}`);
    if (has(f, 'power')) addFact(facts, `Power: ${format('power', f.power)}`);
    addFact(facts, `${display.offers.map(titleCase).join(' / ')}${display.offerExample ? ' · example' : ''}`); opportunity.append(facts);
    const about = addSection(main, 'LOT FEATURES', 'Getting to know the land.'); const details = el('dl', undefined, 'feature-list'); selectedDetails(data, details);
    if (details.childNodes.length) about.append(details); else about.append(el('p', 'No additional lot details have been shared.'));
    addSection(main, 'A POSSIBLE DIRECTION', 'Retreat potential · example.', 'Example concept only. Suitability, costs and permitted uses still need assessment.');
    addSection(main, 'A CLEARER PICTURE', 'Limitations & next steps.', 'Example note: Access, utilities, permits and site conditions need review.');
    const aside = el('aside', undefined, 'showcase-aside'); const asideCard = el('div', undefined, 'aside-card');
    asideCard.append(el('span', display.offerExample ? 'EXAMPLE OFFER' : 'OPEN TO', 'section-number'), el('h3', display.offers.map(titleCase).join(' / ')),
      el('p', display.offerExample ? 'Example only; the owner’s available arrangements have not been shared.' : 'Terms are subject to discussion.'));
    asideCard.append(el('span', 'ILLUSTRATIVE REVIEW', 'section-number'), el('p', 'Review and verification details have not been published.'));
    const cta = el('a', 'Discuss the concept ↗', 'button primary'); cta.href = 'index.html#partners'; asideCard.append(cta); aside.append(asideCard);
    layout.append(main, aside); showcase.append(layout);
  }
  (grid ? loadGrid() : loadShowcase()).catch(() => { status.textContent = 'Could not load listings. Please try again later.'; });
})();

const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

class Element {
  constructor(tag = 'div') { this.tagName = tag; this.children = []; this.listeners = {}; this.hidden = false; this.value = ''; this.textContent = ''; this.classList = { toggle() {} }; }
  append(...items) { this.children.push(...items); }
  replaceChildren(...items) { this.children = items; }
  setAttribute() {}
  addEventListener(type, fn) { this.listeners[type] = fn; }
  querySelector() { return new Element('button'); }
  querySelectorAll(selector) { return all(this).filter(el => el.tagName === selector); }
  decode() { return Promise.resolve(); }
  get childNodes() { return this.children; }
}
function all(el) { return [el, ...el.children.flatMap(all)]; }
function setupWindow(elements, client, extra = {}) {
  const window = { MILLION_SUPABASE: { url: 'test', publishableKey: 'test' }, supabase: { createClient: () => client }, location: { assign() {} }, addEventListener() {}, MillionMedia: { labels: { unclassified: 'Awaiting classification', document: 'Documents', scenic: 'Scenic views', other: 'Others' } } };
  const document = { querySelector: selector => elements[selector] || null, createElement: tag => new Element(tag), title: '' };
  const context = { window, document, console, URL, URLSearchParams, encodeURIComponent, setTimeout, ...extra };
  vm.runInNewContext(read('listing-workflow.js'), context);
  vm.runInNewContext(read('verification-checklist.js'), context);
  return { window, document, context };
}
const tick = () => new Promise(resolve => setImmediate(resolve));

test('owner sees moderator feedback and the publish action uses the preview revision', async () => {
  const ids = ['profile-form','profile-message','profile-login','signout','profile-email','owner-lots','owner-lots-status','owner-lots-list'];
  const elements = Object.fromEntries(ids.map(id => ['#' + id, new Element()]));
  const form = elements['#profile-form'];
  form.elements = { username: new Element('input'), fullName: new Element('input'), mobile: new Element('input') };
  const lot = { id: 'lot-1', owner_id: 'owner-1', town: 'Town', barangay: 'Barangay', area_sqm: 500, road: 'Yes', offers: ['lease'], stage: 'pending_review', verification_status: 'not_started' };
  const review = { listing_id: 'lot-1', review_status: 'ready', feedback: 'Please check the access.', owner_reply: '', public_title: 'A lot', public_description: 'A description', selected_fields: ['town', 'area_sqm'], revision: 7 };
  const calls = [];
  const client = {
    auth: { getUser: async () => ({ data: { user: { id: 'owner-1', email: 'test@example.invalid', user_metadata: {} } }, error: null }) },
    from(name) {
      if (name === 'lot_registrations') return { select: () => ({ eq: () => ({ order: async () => ({ data: [lot], error: null }) }) }) };
      if (name === 'lot_reviews') return { select: async () => ({ data: [review], error: null }) };
      if (name === 'lot_files') return { select: () => ({ eq: async () => ({ data: [], error: null }) }) };
      if (name === 'lot_review_media') return { select: async () => ({ data: [], error: null }) };
      if (name === 'owner_profiles') return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: {}, error: null }) }) }) };
      throw new Error(name);
    },
    rpc: async (name, args) => { if (name === 'list_lot_admins') return { data: [], error: null }; calls.push({ name, args }); return { error: null }; }
  };
  const { context } = setupWindow(elements, client);
  vm.runInNewContext(read('owner-account.js'), context);
  await tick(); await tick();
  const rendered = all(elements['#owner-lots-list']);
  assert.ok(rendered.some(item => item.textContent === 'Please check the access.'));
  assert.ok(rendered.some(item => item.textContent === 'Town or city: Town'));
  const publish = rendered.find(item => item.textContent === 'Publish listing');
  assert.ok(publish);
  await publish.listeners.click(); await tick();
  assert.equal(calls[0].name, 'publish_lot');
  assert.equal(calls[0].args.p_listing_id, 'lot-1');
  assert.equal(calls[0].args.p_revision, 7);
});

test('public listings render only fields returned by the public projection', async () => {
  const grid = new Element(); const status = new Element(); const empty = new Element();
  const elements = { '#public-grid': grid, '#public-status': status, '#public-empty': empty };
  const client = { from: name => {
    if (name === 'public_listing_media') return { select: async () => ({ data: [], error: null }) };
    assert.equal(name, 'public_listings');
    return { select: () => ({ order: async () => ({ data: [{ listing_id: 'id', title: 'A public lot', description: 'Preview', fields: { town: 'Town' } }], error: null }) }) };
  } };
  const { context } = setupWindow(elements, client);
  vm.runInNewContext(read('public-listings.js'), context);
  await tick();
  const rendered = all(grid);
  assert.ok(rendered.some(item => item.textContent === 'A public lot'));
  assert.ok(rendered.some(item => item.textContent.includes('TOWN')));
  assert.ok(!rendered.some(item => item.textContent === 'Barangay'));
  assert.equal(empty.hidden, true);
});

test('owner sees selected photos before publishing and a failed preview blocks publication', async () => {
  const ids = ['profile-form','profile-message','profile-login','signout','profile-email','owner-lots','owner-lots-status','owner-lots-list'];
  const elements = Object.fromEntries(ids.map(id => ['#' + id, new Element()]));
  elements['#profile-form'].elements = { username: new Element('input'), fullName: new Element('input'), mobile: new Element('input') };
  const lot = { id: 'lot-1', owner_id: 'owner-1', town: 'Town', barangay: 'Barangay', area_sqm: 500, stage: 'pending_review', verification_status: 'not_started' };
  const review = { listing_id: 'lot-1', review_status: 'ready', feedback: '', public_title: 'A lot', public_description: '', selected_fields: [], revision: 8 };
  const selected = { id: 'photo-1', listing_id: 'lot-1', original_name: 'view.jpg', content_type: 'image/jpeg', category: 'scenic' };
  async function run(fails) {
    const client = {
      auth: { getUser: async () => ({ data: { user: { id: 'owner-1', email: 'test@example.invalid', user_metadata: {} } }, error: null }) },
      from(name) {
        if (name === 'lot_registrations') return { select: () => ({ eq: () => ({ order: async () => ({ data: [lot], error: null }) }) }) };
        if (name === 'lot_reviews') return { select: async () => ({ data: [review], error: null }) };
        if (name === 'lot_files') return { select: () => ({ eq: async () => ({ data: [selected], error: null }) }) };
        if (name === 'lot_review_media') return { select: async () => ({ data: [{ listing_id: 'lot-1', file_id: 'photo-1' }], error: null }) };
        if (name === 'owner_profiles') return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: {}, error: null }) }) }) };
        throw new Error(name);
      }
    };
    const { window, context } = setupWindow(elements, client);
    window.MillionMedia.objectUrl = async () => { if (fails) throw new Error('unavailable'); return 'blob:test'; };
    context.URL = { revokeObjectURL() {} };
    vm.runInNewContext(read('owner-account.js'), context);
    await tick(); await tick(); await tick();
    const rendered = all(elements['#owner-lots-list']);
    const publish = rendered.find(item => item.textContent === 'Publish listing');
    assert.ok(publish);
    assert.equal(publish.disabled, fails);
    if (!fails) assert.ok(rendered.some(item => item.tagName === 'img' && item.alt === 'view.jpg'));
  }
  await run(false);
  await run(true);
});

test('admin submits selected public fields and feedback to the review function', async () => {
  const ids = ['admin-status','admin-login','admin-login-form','admin-dashboard','admin-signout','admin-email','registration-status','registration-list'];
  const elements = Object.fromEntries(ids.map(id => ['#' + id, new Element()]));
  elements['#admin-login-form'].elements = { password: new Element('input') };
  const lot = { id: 'lot-1', town: 'Town', barangay: 'Barangay', area_sqm: 500, full_name: 'Owner', mobile: '0900', relationship: 'owner', claim_type: 'title', use_occupants: 'None', road: 'Yes', water: 'Available', power: 'Available', offers: ['lease'], consent_given_at: '2026-01-01T00:00:00Z', created_at: '2026-01-01T00:00:00Z', stage: 'registration' };
  const calls = [];
  const client = {
    auth: { getUser: async () => ({ data: { user: { id: 'admin-1', email: 'admin@example.invalid' } }, error: null }) },
    from(name) {
      if (name === 'admin_memberships') return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { user_id: 'admin-1' }, error: null }) }) }) };
      if (name === 'lot_registrations') return { select: () => ({ order: async () => ({ data: [lot], error: null }) }) };
      if (name === 'lot_reviews') return { select: async () => ({ data: [], error: null }) };
      if (name === 'lot_files' || name === 'lot_review_media' || name === 'verification_documents') return { select: async () => ({ data: [], error: null }) };
      throw new Error(name);
    },
    rpc: async (name, args) => { if (name === 'list_lot_admins') return { data: [], error: null }; calls.push({ name, args }); return { error: null }; }
  };
  const { context } = setupWindow(elements, client);
  vm.runInNewContext(read('sdfjkl/admin.js'), context);
  await tick(); await tick();
  const rendered = all(elements['#registration-list']);
  assert.equal(elements['#admin-dashboard'].hidden, false);
  rendered.find(item => item.tagName === 'input' && item.value === 'town').checked = true;
  rendered.find(item => item.textContent === 'Public title').children[0].value = 'A sample lot';
  rendered.find(item => item.textContent === 'Needs information / suggestions for the owner').children[0].value = 'Please clarify access.';
  const request = rendered.find(item => item.textContent === 'Request information');
  await request.listeners.click();
  assert.equal(calls[0].name, 'moderate_lot');
  assert.equal(calls[0].args.p_status, 'needs_info');
  assert.equal(calls[0].args.p_feedback, 'Please clarify access.');
  assert.deepEqual(Array.from(calls[0].args.p_fields), ['town']);
  assert.equal(rendered.find(item => item.textContent === 'Mark ready for owner').disabled, true);
});

test('admin must save photo categories before approving a listing', async () => {
  const ids = ['admin-status','admin-login','admin-login-form','admin-dashboard','admin-signout','admin-email','registration-status','registration-list'];
  const elements = Object.fromEntries(ids.map(id => ['#' + id, new Element()]));
  elements['#admin-login-form'].elements = { password: new Element('input') };
  const lot = { id: 'lot-1', town: 'Town', barangay: 'Barangay', area_sqm: 500, full_name: 'Owner', mobile: '0900', relationship: 'owner', claim_type: 'title', use_occupants: 'None', road: 'Yes', water: 'Available', power: 'Available', offers: ['lease'], consent_given_at: '2026-01-01T00:00:00Z', created_at: '2026-01-01T00:00:00Z', stage: 'pending_review' };
  const files = [
    { id: 'photo-1', listing_id: 'lot-1', original_name: 'view.jpg', content_type: 'image/jpeg', category: 'unclassified' },
    { id: 'doc-1', listing_id: 'lot-1', original_name: 'title.pdf', content_type: 'application/pdf', category: 'unclassified' }
  ];
  const calls = [];
  const client = {
    auth: { getUser: async () => ({ data: { user: { id: 'admin-1', email: 'admin@example.invalid' } }, error: null }) },
    from(name) {
      if (name === 'admin_memberships') return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { user_id: 'admin-1' }, error: null }) }) }) };
      if (name === 'lot_registrations') return { select: () => ({ order: async () => ({ data: [lot], error: null }) }) };
      if (name === 'lot_reviews' || name === 'lot_review_media' || name === 'verification_documents') return { select: async () => ({ data: [], error: null }) };
      if (name === 'lot_files') return { select: async () => ({ data: files, error: null }) };
      throw new Error(name);
    },
    rpc: async (name, args) => { if (name === 'list_lot_admins') return { data: [], error: null }; calls.push({ name, args }); return { error: null }; }
  };
  const { window, context } = setupWindow(elements, client);
  window.MillionMedia.objectUrl = async () => 'blob:test';
  context.URL = { revokeObjectURL() {} };
  vm.runInNewContext(read('sdfjkl/admin.js'), context);
  await tick(); await tick();
  const rendered = all(elements['#registration-list']);
  const photoRow = rendered.find(item => item.tagName === 'div' && item.children.some(child => child.textContent === 'view.jpg'));
  const photoSelect = all(photoRow).find(item => item.tagName === 'select');
  const photoCheckbox = all(photoRow).find(item => item.tagName === 'input' && item.type === 'checkbox');
  photoSelect.value = 'scenic'; photoSelect.listeners.change(); photoCheckbox.checked = true; photoCheckbox.listeners.change();
  const coverRadio = all(photoRow).find(item => item.tagName === 'input' && item.type === 'radio');
  assert.equal(coverRadio.disabled, false); coverRadio.checked = true; coverRadio.listeners.change();
  const ready = rendered.find(item => item.textContent === 'Mark ready for owner');
  await ready.listeners.click(); assert.equal(calls.length, 0);
  const save = rendered.find(item => item.textContent === 'Save file tags and photo selection');
  await save.listeners.click();
  assert.equal(calls[0].name, 'update_lot_media');
  assert.equal(calls[0].args.p_items[0].category, 'scenic');
  assert.equal(calls[0].args.p_items[0].selected, true);
  assert.equal(calls[0].args.p_items[0].is_cover, true);
  assert.equal(calls[0].args.p_items[1].selected, false);
});


test('public filters include clearly identified examples and the chosen cover appears on the card', async () => {
  const grid = new Element(), status = new Element(), empty = new Element(), noResults = new Element();
  const town = new Element('select'), size = new Element('select'), offer = new Element('select'), clear = new Element('button');
  const elements = { '#public-grid': grid, '#public-status': status, '#public-empty': empty, '#public-no-results': noResults, '#filter-town': town, '#filter-size': size, '#filter-offer': offer, '#clear-filters': clear };
  const data = [
    { listing_id: 'one', title: 'One', fields: { town: 'Madridejos', area_sqm: 1000, offers: ['sale'] } },
    { listing_id: 'two', title: 'Two', fields: { town: 'Cebu' } }
  ];
  const media = [{ listing_id: 'one', file_id: 'first', is_cover: false }, { listing_id: 'one', file_id: 'cover', is_cover: true }];
  const client = { from: name => name === 'public_listing_media'
    ? { select: async () => ({ data: media, error: null }) }
    : { select: () => ({ order: async () => ({ data, error: null }) }) } };
  const { context } = setupWindow(elements, client);
  vm.runInNewContext(read('public-listings.js'), context); await tick();
  assert.ok(all(grid).some(item => item.tagName === 'img' && item.src.endsWith('id=cover')));
  offer.value = 'sale'; offer.listeners.change();
  assert.equal(grid.children.length, 1); assert.ok(all(grid).some(item => item.textContent === 'One'));
  town.value = 'Cebu'; town.listeners.change();
  assert.equal(grid.children.length, 0); assert.equal(noResults.hidden, false);
  clear.listeners.click(); assert.equal(grid.children.length, 2);
  size.value = 'small'; size.listeners.change(); assert.equal(grid.children.length, 2);
  assert.ok(all(grid).some(item => item.textContent.includes('example')));
});


test('showcase uses published fields and cover with clearly labeled example details', async () => {
  const listingId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const showcase = new Element(), status = new Element();
  const elements = { '#public-showcase': showcase, '#showcase-status': status };
  const data = { listing_id: listingId, title: 'Public lot', description: 'Real description', fields: { town: 'Madridejos', offers: ['sale'], road: 'Gravel' } };
  const client = { from: name => name === 'public_listing_media'
    ? { select: () => ({ eq: async () => ({ data: [{ file_id: 'other', is_cover: false }, { file_id: 'cover', is_cover: true }], error: null }) }) }
    : { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data, error: null }) }) }) } };
  const { context } = setupWindow(elements, client, { location: { search: `?id=${listingId}` } });
  vm.runInNewContext(read('public-listings.js'), context); await tick();
  const rendered = all(showcase);
  assert.ok(rendered.some(item => item.textContent === 'Gravel'));
  assert.ok(rendered.some(item => item.textContent === 'Sale'));
  assert.ok(rendered.some(item => item.textContent === 'Retreat potential · example.'));
  const images = rendered.filter(item => item.tagName === 'img');
  assert.ok(images[0].src.endsWith('id=cover'));
  assert.ok(!rendered.some(item => item.textContent === 'Barangay'));
});

test('owner dashboard clears private information when the session signs out in another tab', async () => {
  const ids = ['profile-form','profile-message','profile-login','signout','profile-email','owner-lots','owner-lots-status','owner-lots-list'];
  const elements = Object.fromEntries(ids.map(id => ['#' + id, new Element()]));
  elements['#profile-form'].elements = { username: new Element('input'), fullName: new Element('input'), mobile: new Element('input') };
  const lot = { id: 'lot-1', owner_id: 'owner-1', town: 'Town', barangay: 'Private Barangay', area_sqm: 500, stage: 'registration', verification_status: 'not_started' };
  let listener;
  const client = {
    auth: { getUser: async () => ({ data: { user: { id: 'owner-1', email: 'test@example.invalid', user_metadata: {} } }, error: null }), onAuthStateChange(fn) { listener = fn; } },
    from(name) {
      if (name === 'lot_registrations') return { select: () => ({ eq: () => ({ order: async () => ({ data: [lot], error: null }) }) }) };
      if (name === 'lot_reviews' || name === 'lot_review_media' || name === 'verification_documents') return { select: async () => ({ data: [], error: null }) };
      if (name === 'lot_files') return { select: () => ({ eq: async () => ({ data: [], error: null }) }) };
      if (name === 'owner_profiles') return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: {}, error: null }) }) }) };
      throw new Error(name);
    }
  };
  const { context } = setupWindow(elements, client);
  vm.runInNewContext(read('owner-account.js'), context); await tick(); await tick();
  assert.equal(elements['#owner-lots-list'].children.length, 1);
  listener('SIGNED_OUT', null);
  assert.equal(elements['#owner-lots'].hidden, true);
  assert.equal(elements['#profile-form'].hidden, true);
  assert.equal(elements['#owner-lots-list'].children.length, 0);
  assert.equal(elements['#profile-email'].textContent, '');
});

test('admin can filter public and assigned listings and approve a specific verification revision', async () => {
  const ids=['admin-status','admin-login','admin-login-form','admin-dashboard','admin-signout','admin-email','registration-status','registration-list','admin-filter-stage','admin-filter-verification','admin-filter-classification','admin-filter-assignment'];
  const elements=Object.fromEntries(ids.map(id=>['#'+id,new Element()]));
  elements['#admin-login-form'].elements={password:new Element('input')};
  const base={town:'Town',barangay:'Village',area_sqm:500,full_name:'Owner',mobile:'0900',relationship:'owner',claim_type:'title',use_occupants:'None',road:'Yes',water:'Available',power:'Available',offers:['sale'],consent_given_at:'2026-01-01',created_at:'2026-01-01'};
  const lots=[{...base,id:'lot-1',stage:'public',verification_status:'pending',verification_revision:12,assigned_admin_id:'admin-1'}, {...base,id:'lot-2',stage:'pending_review',verification_status:'verified',land_classification:'agricultural',assigned_admin_id:null,verification_revision:20}];
  const calls=[];
  const client={auth:{getUser:async()=>({data:{user:{id:'admin-1',email:'admin@example.invalid'}},error:null})},from(name){
    if(name==='admin_memberships') return {select:()=>({eq:()=>({maybeSingle:async()=>({data:{user_id:'admin-1'},error:null})})})};
    if(name==='lot_registrations') return {select:()=>({order:async()=>({data:lots,error:null})})};
    if(['lot_reviews','lot_review_media','lot_files','verification_documents'].includes(name)) return {select:async()=>({data:[],error:null})};
    throw Error(name);
  },rpc:async(name,args)=>{if(name==='list_lot_admins')return {data:[{user_id:'admin-1',email:'admin@example.invalid'}],error:null}; calls.push({name,args});return {error:null};}};
  const {context}=setupWindow(elements,client); vm.runInNewContext(read('sdfjkl/admin.js'),context); await tick();await tick();
  const cards=elements['#registration-list'].children; assert.equal(cards.length,2);
  const stage=elements['#admin-filter-stage']; stage.value='public'; stage.onchange(); assert.equal(cards[0].hidden,false);assert.equal(cards[1].hidden,true);
  const assigned=elements['#admin-filter-assignment']; assigned.value='mine';assigned.onchange(); assert.equal(cards[0].hidden,false);
  const status=elements['#admin-filter-verification']; status.value='verified';status.onchange();assert.equal(cards[0].hidden,true);
  status.value='';status.onchange();
  const button=all(cards[0]).find(item=>item.textContent==='Approve verification'); assert.equal(button.disabled,false);
  await button.listeners.click(); assert.equal(calls[0].name,'review_verification');assert.equal(calls[0].args.p_action,'approve');assert.equal(calls[0].args.p_revision,12);
});

test('verified badges appear only on listings with real verification', async () => {
  const grid=new Element(),status=new Element(),empty=new Element();
  const data=[{listing_id:'one',title:'Verified lot',is_verified:true,land_classification:'agricultural',fields:{offers:['sale']}},{listing_id:'two',title:'Unverified lot',is_verified:false,land_classification:'commercial',fields:{offers:['sale']}}];
  const client={from:name=>name==='public_listing_media'?{select:async()=>({data:[],error:null})}:{select:()=>({order:async()=>({data,error:null})})}};
  const {context}=setupWindow({'#public-grid':grid,'#public-status':status,'#public-empty':empty},client);
  vm.runInNewContext(read('public-listings.js'),context);await tick();
  const first=all(grid.children[0]), second=all(grid.children[1]);
  assert.ok(first.some(item=>item.textContent.includes('Verified') && item.tagName==='button'));
  assert.ok(first.some(item=>item.textContent.includes('Agricultural') && item.tagName==='button'));
  assert.ok(first.some(item=>item.textContent.includes('For sale') && item.tagName==='button'));
  assert.ok(!second.some(item=>item.tagName==='button' && item.textContent.includes('Verified')));
});

test('owner must confirm deletion and can retry if cleanup fails', async () => {
  const ids=['profile-form','profile-message','profile-login','signout','profile-email','owner-lots','owner-lots-status','owner-lots-list'];
  const elements=Object.fromEntries(ids.map(id=>['#'+id,new Element()]));
  elements['#profile-form'].elements={username:new Element('input'),fullName:new Element('input'),mobile:new Element('input')};
  const lot={id:'lot-1',owner_id:'owner-1',town:'Town',barangay:'Village',area_sqm:500,stage:'public',verification_status:'verified'};
  const client={auth:{getUser:async()=>({data:{user:{id:'owner-1',email:'test@example.invalid',user_metadata:{}}},error:null})},from(name){
    if(name==='lot_registrations')return {select:()=>({eq:()=>({order:async()=>({data:[lot],error:null})})})};
    if(name==='lot_reviews'||name==='lot_review_media')return {select:async()=>({data:[],error:null})};
    if(name==='lot_files')return {select:()=>({eq:async()=>({data:[],error:null})})};
    if(name==='owner_profiles')return {select:()=>({eq:()=>({maybeSingle:async()=>({data:{},error:null})})})};
    throw Error(name);
  }};
  const {window,context}=setupWindow(elements,client);let confirmResult=false,warning='',calls=0;
  window.confirm=text=>{warning=text;return confirmResult;};
  window.MillionLotDeletion={removeLot:async()=>{calls++;lot.deletion_started_at='now';throw new Error('Storage unavailable');}};
  vm.runInNewContext(read('owner-account.js'),context);await tick();await tick();
  let button=all(elements['#owner-lots-list']).find(item=>item.textContent==='Delete lot');assert.ok(button);
  await button.listeners.click();assert.equal(calls,0);assert.match(warning,/photos and documents/);assert.match(warning,/public/);assert.match(warning,/cannot be undone/i);
  confirmResult=true;await button.listeners.click();await tick();assert.equal(calls,1);
  const rendered=all(elements['#owner-lots-list']);assert.ok(rendered.some(item=>item.textContent==='Retry deletion'));
  assert.ok(rendered.some(item=>item.textContent.includes('Storage unavailable')));
  assert.ok(!rendered.some(item=>item.textContent==='Unpublish listing'));
});

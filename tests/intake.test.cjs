const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '..', 'intake.js'), 'utf8');

async function setup({ user = { id: 'owner-1' }, insertResults = [] } = {}) {
  const handlers = {};
  const offer = { checked: true, addEventListener() {}, setCustomValidity() {} };
  const form = {
    querySelectorAll: () => [offer],
    addEventListener: (type, handler) => { handlers[type] = handler; },
    reportValidity: () => true
  };
  const button = { disabled: true };
  const status = { textContent: '' };
  const login = { hidden: true };
  const error = { hidden: true };
  const elements = { '#intake-form': form, '#continue-preview': button, '#intake-status': status, '#intake-login': login, '#offer-error': error };
  const sent = [];
  let destination;
  const client = {
    auth: { getUser: async () => ({ data: { user }, error: null }) },
    from: name => {
      assert.equal(name, 'lot_registrations');
      return { insert: async entry => { sent.push(entry); return insertResults.shift() || { error: null }; } };
    }
  };
  const values = {
    fullName: 'Test Owner', mobile: '09000000000', relationship: 'owner', town: 'Test Town',
    barangay: 'Test Barangay', area: '500', claim: 'unsure', useAndOccupants: 'None',
    road: 'Not sure', water: 'Not sure', power: 'Not sure', consent: 'on'
  };
  const context = {
    window: { MILLION_SUPABASE: { url: 'test', publishableKey: 'test' }, supabase: { createClient: () => client }, location: { assign: value => { destination = value; } } },
    document: { querySelector: selector => elements[selector] },
    crypto: { randomUUID: () => 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' },
    FormData: class { get(key) { return values[key] || null; } getAll(key) { return key === 'offer' ? ['lease'] : []; } },
    encodeURIComponent
  };
  vm.runInNewContext(source, context);
  await new Promise(resolve => setImmediate(resolve));
  return { handlers, button, status, login, sent, destination: () => destination };
}

test('signed-in owner saves a private registration and continues', async () => {
  const state = await setup();
  assert.equal(state.button.disabled, false);
  await state.handlers.submit({ preventDefault() {} });
  assert.equal(state.sent.length, 1);
  assert.equal(state.sent[0].town, 'Test Town');
  assert.equal(state.sent[0].consent_accepted, true);
  assert.equal(state.sent[0].owner_id, undefined);
  assert.match(state.destination(), /^get-verified\.html\?id=/);
});

test('signed-out visitors cannot submit', async () => {
  const state = await setup({ user: null });
  assert.equal(state.button.disabled, true);
  assert.equal(state.login.hidden, false);
  await state.handlers.submit({ preventDefault() {} });
  assert.equal(state.sent.length, 0);
});

test('a failed save preserves the form and retries with the same id', async () => {
  const state = await setup({ insertResults: [{ error: { message: 'Connection failed' } }, { error: null }] });
  await state.handlers.submit({ preventDefault() {} });
  assert.equal(state.status.textContent, 'Connection failed');
  assert.equal(state.button.disabled, false);
  await state.handlers.submit({ preventDefault() {} });
  assert.equal(state.sent[0].id, state.sent[1].id);
  assert.match(state.destination(), /^get-verified\.html\?id=/);
});

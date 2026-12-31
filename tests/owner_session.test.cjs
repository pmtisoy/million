const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const read = name => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');

function setup() {
  const elements = {};
  for (const key of ['login', 'menu', 'email', 'signout', 'status']) {
    elements[key] = { hidden: false, textContent: '', disabled: false, open: false, listeners: {}, addEventListener(event, fn) { this.listeners[event] = fn; } };
  }
  elements.menu.querySelector = () => ({ focus() {} });
  const navigation = { querySelector(selector) { return elements[selector.match(/data-owner-(\w+)/)[1]]; }, contains: () => false };
  const handlers = {};
  const document = { querySelector: () => navigation, addEventListener(event, fn) { handlers[event] = fn; } };
  let listener, failure = false, redirect;
  const client = { auth: {
    onAuthStateChange(callback) { listener = callback; },
    async signOut(options) { assert.equal(options.scope, 'local'); return { error: failure ? new Error('failed') : null }; }
  } };
  const window = { MILLION_SUPABASE: { url: 'test', publishableKey: 'test' }, supabase: { createClient: () => client }, location: { assign(path) { redirect = path; } } };
  vm.runInNewContext(read('owner-session.js'), { window, document });
  return { elements, handlers, client, window, change: (...args) => listener(...args), fail: () => { failure = true; }, redirect: () => redirect };
}

test('owner navigation follows sign-in and sign-out and reuses the owner client', () => {
  const state = setup();
  assert.equal(state.window.MillionOwnerClient, state.client);
  state.change('INITIAL_SESSION', null);
  assert.equal(state.elements.login.hidden, false); assert.equal(state.elements.menu.hidden, true);
  state.change('SIGNED_IN', { user: { email: 'owner@example.invalid' } });
  assert.equal(state.elements.login.hidden, true); assert.equal(state.elements.menu.hidden, false);
  assert.equal(state.elements.email.textContent, 'owner@example.invalid');
  state.elements.menu.open = true;
  state.change('SIGNED_OUT', null);
  assert.equal(state.elements.menu.hidden, true); assert.equal(state.elements.menu.open, false);
  assert.equal(state.elements.email.textContent, '');
});

test('owner navigation handles sign-out success and failure', async () => {
  const state = setup(); state.change('SIGNED_IN', { user: { email: 'owner@example.invalid' } });
  state.fail(); await state.elements.signout.listeners.click();
  assert.equal(state.redirect(), undefined); assert.equal(state.elements.signout.disabled, false);
  assert.match(state.elements.status.textContent, /Could not sign out/);
  const success = setup(); await success.elements.signout.listeners.click();
  assert.equal(success.redirect(), 'index.html');
});

test('owner navigation is available on all owner-facing pages', () => {
  for (const name of ['index.html','listings.html','showcase.html','create-listing.html','get-verified.html','owner-auth.html','owner-profile.html']) {
    const html = read(name);
    assert.match(html, /data-owner-navigation/); assert.match(html, /owner-session\.js/);
    assert.match(html, /owner-profile\.html/);
  }
});

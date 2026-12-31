(() => {
  const config = window.MILLION_SUPABASE;
  if (!window.supabase || !config?.url || !config?.publishableKey) return;
  const client = window.MillionOwnerClient = window.supabase.createClient(config.url, config.publishableKey);
  const navigation = document.querySelector('[data-owner-navigation]');
  if (!navigation) return;
  const login = navigation.querySelector('[data-owner-login]');
  const menu = navigation.querySelector('[data-owner-menu]');
  const email = navigation.querySelector('[data-owner-email]');
  const signout = navigation.querySelector('[data-owner-signout]');
  const status = navigation.querySelector('[data-owner-status]');
  client.auth.onAuthStateChange((_event, session) => {
    const user = session?.user || null;
    login.hidden = !!user;
    menu.hidden = !user;
    if (!user) menu.open = false;
    email.textContent = user?.email || '';
    status.textContent = '';
  });
  signout.addEventListener('click', async () => {
    signout.disabled = true;
    status.textContent = 'Signing out...';
    try {
      const { error } = await client.auth.signOut({ scope: 'local' });
      if (error) throw error;
      window.location.assign('index.html');
    } catch {
      status.textContent = 'Could not sign out. Please try again.';
      signout.disabled = false;
    }
  });
  document.addEventListener('click', event => {
    if (menu.open && !navigation.contains(event.target)) menu.open = false;
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && menu.open) { menu.open = false; menu.querySelector('summary').focus(); }
  });
})();

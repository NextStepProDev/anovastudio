import type { Core } from '@strapi/strapi';

/**
 * Public sign-up of the users-permissions plugin is forced OFF on every start.
 *
 * The site has no visitor accounts: the owner and the developer log in to /admin, which is a
 * separate account system that only grows by invitation. But the plugin ships with
 * `allow_register: true`, so `POST /api/auth/local/register` handed an account (role
 * "Authenticated") to anyone who knew Strapi's standard path — production answered it until
 * 2026-12-03. Such an account is harmless only while nobody ever grants that role a permission.
 *
 * The switch lives in the database (plugin store, key `advanced`), not in config, so a click in
 * Settings → Users & Permissions → Advanced settings, a restore of an old backup or a fresh database
 * would all silently turn it back on. Hence code, not a one-off click. Visitor sign-up ever needed
 * → delete this, do not toggle it in the panel (it would be reverted at the next restart).
 *
 * Runs after the plugin's own bootstrap, which creates the defaults on an empty database.
 */
async function disablePublicRegistration(strapi: Core.Strapi): Promise<void> {
  const store = strapi.store({ type: 'plugin', name: 'users-permissions' });
  const advanced = (await store.get({ key: 'advanced' })) as Record<string, unknown> | null;
  if (!advanced) {
    // The plugin's bootstrap always creates them first. Writing a bare `{ allow_register: false }`
    // here would make the plugin treat the settings as existing and never add its other defaults.
    strapi.log.warn('users-permissions: advanced settings missing, public registration NOT verified');
    return;
  }
  if (advanced.allow_register === false) return;

  await store.set({ key: 'advanced', value: { ...advanced, allow_register: false } });
  strapi.log.info('users-permissions: public registration disabled');
}

export default {
  register() {},

  async bootstrap({ strapi }: { strapi: Core.Strapi }) {
    await disablePublicRegistration(strapi);
  },
};

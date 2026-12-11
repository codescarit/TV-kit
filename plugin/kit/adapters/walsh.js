// Walsh QA app (:4000) + QUBE admin (:3000) helpers for steps.js. Every click goes through the
// drawn cursor (L.click) so it shows in the video.
// const W = require(T.kit + '/adapters/walsh')(T)
module.exports = function walsh(T) {
  const { click, pause, visible, log, sleep } = T.L;
  const QA = T.env.QA_URL || 'http://localhost:4000';
  const QUBE = T.env.QUBE_URL || 'http://localhost:3000';

  // Signs in; handles the select-account and select-role pages. creds: { email, password, account?, role? }
  async function login(page, base, creds) {
    await page.goto(base + '/', { waitUntil: 'domcontentloaded' });
    const email = page.locator('input[type=email], input[name=email]').first();
    const ready = await Promise.race([
      email.waitFor({ state: 'visible', timeout: 60000 }).then(() => 'login'),
      page.waitForURL(/dashboard|accounts|inspection|select-/, { timeout: 60000 }).then(() => 'in'),
    ]).catch(() => 'timeout');
    if (ready === 'login') {
      await email.fill(creds.email);
      await page.locator('input[type=password]').first().fill(creds.password);
      await page.locator('button[type=submit]').first().click();
      await page.waitForURL((u) => !/login/.test(u.toString()), { timeout: 60000 });
    }
    await page.waitForTimeout(2500);
    if (/select-account/.test(page.url()) && creds.account) {
      const opt = page.getByText(creds.account, { exact: true }).first();
      if (!(await opt.isVisible())) await page.getByText('Select Account').first().click();
      await opt.click();
      await page.getByRole('button', { name: 'Continue' }).click();
      await page.waitForURL(/select-role|dashboard/, { timeout: 30000 });
    }
    if (/select-role/.test(page.url()) && creds.role) {
      await page.getByRole('button', { name: creds.role }).click();
      await page.waitForURL(/dashboard/, { timeout: 30000 });
    }
    log(`  ${base}: signed in -> ${page.url()}`);
  }

  // Switch to <role> in <account> from the avatar menu (falls back to Profile > Linked Accounts).
  async function switchRole(page, accountName, role, userName = T.env.QA_USER_NAME) {
    const txt = await page.locator('header').innerText().catch(() => '');
    if (txt.includes(accountName) && new RegExp(`\\n${role}\\s*$|${role}$`, 'm').test(txt.trim())) {
      log(`  already ${role} @ ${accountName}`);
      return;
    }
    await click(page, page.getByText(userName, { exact: true }).first());
    const swItem = page.getByText('Switch Role/ Account');
    if (await visible(swItem, 1500)) await click(page, swItem, { after: 1500 });
    else {
      await click(page, page.getByText('Profile', { exact: true }).last(), { after: 1500 });
      await click(page, page.getByText('Linked Accounts', { exact: true }).first(), { after: 1000 });
    }
    const card = page.locator('div').filter({ has: page.getByText(accountName, { exact: true }) })
      .filter({ hasText: 'Account Administrator' }).last();
    await card.waitFor();
    await click(page, card.getByText(role, { exact: true }));
    const sw = page.getByRole('button', { name: 'Switch', exact: true });
    if (await visible(sw, 3000)) await click(page, sw, { after: 1000 });
    await page.waitForURL(/dashboard/, { timeout: 20000 }).catch(() => {});
    await page.waitForLoadState('networkidle').catch(() => {});
    await sleep(1500);
    await page.waitForLoadState('networkidle').catch(() => {});
    log(`  switched to ${role} @ ${accountName}`);
  }

  // Visible side-menu item (the app renders hidden duplicates for mobile).
  const navItem = (page, name) => page.locator('aside').getByText(name, { exact: true }).filter({ visible: true }).first();
  const inNav = async (page, name) => (await page.locator('aside').getByText(name, { exact: true }).filter({ visible: true }).count()) > 0;
  async function menu(page, name) { await page.bringToFront(); await click(page, navItem(page, name), { after: 2000 }); }

  // ---------- QUBE ----------
  async function qubeAccount(page, accountId, tabName) {
    if (!page.url().includes(`/accounts/${accountId}`)) {
      await page.goto(`${QUBE}/accounts/${accountId}`);
      await page.getByText(tabName || 'Account Info', { exact: false }).first().waitFor({ timeout: 60000 }).catch(() => {});
      await pause(1200);
    }
    if (tabName) {
      const tab = page.getByText(tabName, { exact: true }).first();
      await click(page, tab, { after: 1500 });
    }
  }
  const sw = (page, label) => page.getByRole('switch', { name: label, exact: true });
  async function setSwitch(page, label, on) {
    const s = sw(page, label);
    await s.waitFor();
    if ((await s.isChecked()) !== on) await click(page, s.locator('xpath=..'), { after: 500 });
  }
  async function setRadio(page, group, value) {
    await click(page, page.getByRole('radiogroup', { name: group }).getByText(value, { exact: true }), { after: 500 });
  }
  async function save(page, name = 'Save') {
    const btn = page.getByRole('button', { name, exact: true });
    if (await btn.isDisabled()) { log('  (nothing changed, already saved)'); await T.L.point(page, btn); await pause(800); return true; }
    await click(page, btn, { after: 400 });
    const ok = await visible(page.getByText(/saved|updated/i), 8000);
    await pause(1500);
    return ok;
  }

  // Sign in to QA and QUBE in two tabs of the one recorded window; returns { qa, qube }.
  async function openBoth({ qaCreds, qubeCreds }) {
    const qube = T.browser.pages()[0];
    await login(qube, QUBE, qubeCreds);
    const qa = await T.browser.newPage();
    await login(qa, QA, qaCreds);
    T.pages.qa = qa; T.pages.qube = qube;
    return { qa, qube };
  }

  const creds = {
    qa: () => ({ email: T.env.QA_EMAIL, password: T.env.QA_PASSWORD, account: T.env.QA_ACCOUNT, role: T.env.QA_ROLE }),
    qube: () => ({ email: T.env.QUBE_EMAIL, password: T.env.QUBE_PASSWORD }),
  };

  return { QA, QUBE, login, switchRole, navItem, inNav, menu, qubeAccount, setSwitch, setRadio, save, openBoth, creds };
};

// Role Permissions (Manager) — 17 cases. Example feature for the test video kit.
// Needs: local Walsh backend + QA (:4000) + QUBE (:3000), BACKEND_DIR in .env, flag.sh next to this file.
const path = require('path');
const { execFileSync } = require('child_process');

let T, W, qa, qube;
let check, click, hover, pause, visible, gone, log;
let QA, QUBE;

const A = { name: '1 Sandbox 2', id: 62 };   // Hospital A (saved)
const B = { name: 'Bay Pines VAMC', id: 17 }; // Hospital B (never saved)

// psql with the default table output (the checks below parse it)
function sql(prefix, q) {
  const db = T.sh.walshDb(T.env.BACKEND_DIR, prefix);
  return execFileSync('psql', ['-h', db.host, '-p', String(db.port), '-U', db.user, '-d', db.database, '-P', 'pager=off', '-c', q],
    { encoding: 'utf8', env: { ...process.env, PGPASSWORD: db.password } });
}

// Sets ROLE_PERMISSIONS_ENABLED and waits until the API answers with it.
function flag(state) {
  log(`  flag.sh ${state}`);
  const out = T.sh.run(path.join(__dirname, 'flag.sh'), [state], { env: { ...process.env, BACKEND_DIR: T.env.BACKEND_DIR, QUBE_EMAIL: T.env.QUBE_EMAIL, QUBE_PASSWORD: T.env.QUBE_PASSWORD } });
  log('  ' + out.trim().split('\n').slice(-1)[0]);
}

// Inspections used on camera
const INS = {
  nm: 396,          // A, submitted, Dev Walsh is Notify Manager
  edit: 397,        // A, submitted, NM, edited in case 12
  notNm: 380,       // A, submitted, not NM
  inProg: 375,      // A, in progress (opens in Edit in case 12)
  del: 376,         // A, in progress, deleted in case 11 (restored after the run)
  b: 1,             // B, submitted
};
const FU_B = 1;     // B follow-up id


// ---------------- helpers ----------------
async function toQube() { await qube.bringToFront(); await pause(700); }
async function toQa() { await qa.bringToFront(); await pause(700); }

async function qubeTab(acct) {
  await toQube();
  if (!qube.url().includes(`/accounts/${acct.id}`)) {
    await qube.goto(`${QUBE}/accounts/${acct.id}`);
    await qube.getByText('Account UI/UX Settings', { exact: true }).waitFor({ timeout: 60000 });
    await pause(1200);
  }
  const tab = qube.getByText('Account UI/UX Settings', { exact: true });
  if (!(await qube.getByText('Role Access').isVisible().catch(() => false))) await click(qube, tab, { after: 1500 });
  await qube.getByText('Role Access').waitFor({ timeout: 30000 });
  await pause(800);
}

async function qubeReload() { await qube.reload(); await qube.getByText('Role Access').waitFor({ timeout: 30000 }).catch(() => {}); await pause(1200); }

async function save(expectAcct) {
  const ok = await W.save(qube);
  check(`QUBE: saved (toast)`, ok);
}

async function qaSwitch(acct, role) { await toQa(); await W.switchRole(qa, acct.name, role); }

const navItem = (name) => qa.locator('aside').getByText(name, { exact: true }).filter({ visible: true }).first();
const inNav = async (name) => (await qa.locator('aside').getByText(name, { exact: true }).filter({ visible: true }).count()) > 0;

async function qaMenu(name) {
  await toQa();
  await click(qa, navItem(name), { after: 2000 });
}

async function openInspection(id, viaCard = false) {
  if (!viaCard) {
    await toQa();
    for (let i = 0; i < 2; i++) {
      await qa.goto(`${QA}/view-inspection/${id}`);
      if (await visible(qa.getByRole('button', { name: 'Score options' }), 20000)) break;
    }
    await pause(1500);
    return;
  }
  await qaMenu('Inspections');
  await qa.reload(); await qa.getByPlaceholder('Search Inspection').waitFor({ timeout: 30000 }); await pause(2500);
  const card = qa.getByText(`Inspection#${id}`, { exact: true }).first();
  for (let i = 0; i < 8 && !(await card.count()); i++) { await qa.mouse.wheel(0, 2500); await pause(800); }
  await click(qa, card, { after: 3000 });
  await qa.waitForLoadState('networkidle').catch(() => {});
}

async function openFirstCard(status) {
  await qaMenu('Inspections');
  await qa.reload(); await qa.getByPlaceholder('Search Inspection').waitFor({ timeout: 30000 }); await pause(2500);
  const badge = qa.getByText(status, { exact: true }).first();
  const card = badge.locator('xpath=ancestor::*[.//*[starts-with(normalize-space(.),"Inspection#")]][1]').getByText(/^Inspection#\d+$/).first();
  const label = await card.innerText();
  await click(qa, card, { after: 3000 });
  return label;
}

async function leaveEdit() {
  if (!/edit-inspection/.test(qa.url())) return;
  await click(qa, qa.getByRole('button', { name: 'Cancel', exact: true }).filter({ visible: true }).last(), { after: 1000 });
  const yes = qa.getByRole('dialog').last().getByRole('button', { name: 'Yes', exact: true });
  if (await visible(yes, 2000)) await click(qa, yes, { after: 2000 });
}

async function openDrawer() {
  await click(qa, qa.getByRole('button', { name: 'Score options' }), { after: 1500 });
  return qa.getByRole('dialog').last();
}
async function closeDrawer() {
  const d = qa.getByRole('dialog').last();
  if (await d.isVisible().catch(() => false)) {
    try { await click(qa, d.getByRole('button', { name: /close/i }).first(), { after: 800 }); }
    catch { await qa.keyboard.press('Escape'); await pause(600); }
  }
}

async function deleteState() {
  const btn = qa.getByRole('button', { name: 'Delete Inspection' });
  await btn.waitFor({ timeout: 10000 });
  await T.point(qa, btn);
  await pause(1500);
  return (await btn.isDisabled()) || (await btn.getAttribute('data-disabled')) === 'true' || (await btn.getAttribute('aria-disabled')) === 'true' ? 'disabled' : 'enabled';
}

async function showingCount() {
  const t = await qa.getByText(/Showing-/).first().locator('xpath=..').innerText().catch(() => '');
  const m = t.match(/(\d+)\s*\/\s*(\d+)/);
  return m ? { shown: +m[1], total: +m[2] } : null;
}

async function reportsMenu() {
  await toQa();
  const reports = navItem('Reports');
  const items = ['Inspection Performance', 'Follow Up Performance', 'Response Performance', 'ATP Performance', 'Follow Up Activity Log', 'Inspection Count', 'Inspected Not By Location & Operator'];
  const vis = async (t) => (await qa.getByText(t, { exact: true }).filter({ visible: true }).count()) > 0;
  if (!(await vis('Follow Up Activity Log'))) await click(qa, reports, { after: 1200 });
  await pause(1500);
  const shown = [];
  for (const i of items) if (await vis(i)) shown.push(i);
  return shown;
}

async function openFollowUp(id) {
  await qaMenu('Follow-ups');
  await qa.reload(); await pause(3000);
  const search = qa.getByPlaceholder('Search Follow-up');
  if (id) { await T.type(qa, search, String(id)); await pause(2000); }
  const card = id ? qa.getByText(`Follow-up #${id}`, { exact: true }).first() : qa.getByText(/^Follow-up #\d+$/).first();
  await click(qa, card, { after: 2500 });
  return qa.getByRole('dialog').last();
}

async function moreMenu(dlg) {
  await click(qa, dlg.getByRole('button', { name: 'More options' }), { after: 1000 });
  const items = await qa.getByRole('menu').getByRole('button').allInnerTexts().catch(() => []);
  await pause(1500);
  await qa.keyboard.press('Escape');
  await pause(500);
  return items.map((s) => s.trim());
}


function resetDb() {
  sql('ACCOUNT', `delete from account_role_permissions where account_id in (${A.id},${B.id})`);
  sql('INSPECTION', `update inspections set deleted_at = null, deleted_by = null, is_deleted = false where id = ${INS.del}`);
}

module.exports = {
  async prepare(t) {
    T = t;
    ({ check, click, hover, pause, visible, gone, log } = T);
    W = require(T.kit + '/adapters/walsh')(T);
    QA = W.QA; QUBE = W.QUBE;
    resetDb();
  },

  async open() {
    ({ qa, qube } = await W.openBoth({ qaCreds: W.creds.qa(), qubeCreds: W.creds.qube() }));
    await W.switchRole(qa, A.name, 'Manager');
    await qa.goto(QA + '/dashboard');
    await qube.goto(QUBE + '/accounts');
    await qube.getByText('Accounts').first().waitFor();
  },

  async setup() {
  await qubeTab(A);
  await W.setRadio(qube, 'Inspections view', 'All');
  await W.setSwitch(qube, 'Inspections delete', false);
  await W.setSwitch(qube, 'Inspection Count', false);
  await save();
  },

  async cases() {
  await T.case(1, 'Flag off', async () => {
    flag('off');
    await toQube(); await qubeReload();
    const tabs = await qube.getByRole('radio').filter({ hasText: /./ }).count().catch(() => 0);
    const hasTab = await qube.getByText('Account UI/UX Settings', { exact: true }).isVisible().catch(() => false);
    check('QUBE: no Account UI/UX Settings tab', !hasTab);
    await toQa(); await qa.reload(); await pause(2500);
    await openInspection(INS.nm);
    await openDrawer();
    check('QA Manager: Delete enabled (saved Delete off ignored)', (await deleteState()) === 'enabled');
    await closeDrawer();
    flag('on');
    await toQube(); await qube.goto(`${QUBE}/accounts/${A.id}?tab=ui-ux`); await qube.getByText('Role Access').waitFor({ timeout: 60000 }).catch(() => {});
    await toQa(); await qa.reload(); await pause(2000);
  });

  await T.case(2, 'Flag on, never-saved account', async () => {
    await qaSwitch(B, 'Manager');
    await qaMenu('Inspections');
    check('no "Showing only…" note on inspection list', !(await qa.getByText('Showing only inspections you are notified on.').isVisible().catch(() => false)));
    await openInspection(INS.b);
    check('no Edit button on submitted inspection', !(await qa.getByRole('button', { name: 'Edit', exact: true }).isVisible().catch(() => false)));
    await openDrawer();
    check('Delete enabled', (await deleteState()) === 'enabled');
    await closeDrawer();
    const dlg = await openFollowUp(FU_B);
    check('follow-up drawer opens, status editable', await visible(dlg.getByText('Status')) && !(await dlg.getByRole('combobox').first().isDisabled()));
    await click(qa, dlg.getByRole('button', { name: 'Cancel' }), { after: 800 });
    const reps = await reportsMenu();
    check('Reports menu lists reports', reps.length >= 5, reps.join(', '));
  });

  await T.case(3, 'Other roles unaffected', async () => {
    await qaSwitch(A, 'Account Administrator');
    await openInspection(INS.nm, true);
    await openDrawer();
    check('Admin: Delete enabled', (await deleteState()) === 'enabled');
    await closeDrawer();
    await leaveEdit();
    const reps = await reportsMenu();
    check('Admin: Inspection Count in Reports menu', reps.includes('Inspection Count'), reps.join(', '));
    await qaSwitch(A, 'Evaluator');
    await click(qa, qa.getByText('Inspect Now', { exact: true }).last(), { after: 2500 });
    check('Evaluator: Inspect Now opens', /inspect-now/.test(qa.url()), qa.url());
    await qaSwitch(A, 'Operator');
    await click(qa, qa.getByText('Follow-up', { exact: true }).last(), { after: 2500 });
    check('Operator: follow-ups list opens', await visible(qa.getByText(/^Follow-up #\d+$/), 15000));
  });

  await T.case(4, 'Never-saved defaults', async () => {
    await qubeTab(B);
    check('banner "Not saved · today\'s access applies"', await visible(qube.getByText("Not saved · today's access applies")));
    check('Based on Manager — Default', (await qube.getByRole('combobox', { name: 'Based on permission group' }).inputValue()).includes('Manager — Default'));
    const r = async (g, v) => qube.getByRole('radiogroup', { name: g }).getByRole('radio', { name: v }).isChecked();
    const s = async (n) => qube.getByRole('switch', { name: n, exact: true }).isChecked();
    check('Inspections: Only assigned, Edit off, Delete on', (await r('Inspections view', 'Only assigned')) && !(await s('Inspections edit')) && (await s('Inspections delete')));
    check('Follow-ups: Only assigned, Edit on, Delete on', (await r('Follow-ups view', 'Only assigned')) && (await s('Follow-ups edit')) && (await s('Follow-ups delete')));
    await T.point(qube, qube.getByText('Reports', { exact: true }).last()); await pause(1500);
    await click(qube, qube.getByRole('button', { name: 'Accounts' }).first(), { after: 1500 });
    await qube.goBack(); await qube.getByText('Role Access').waitFor({ timeout: 30000 }); await pause(1200);
    check('banner still there after leaving', await visible(qube.getByText("Not saved · today's access applies")));
  });

  await T.case(5, 'Save and Cancel', async () => {
    await qubeTab(B);
    await W.setRadio(qube, 'Inspections view', 'All');
    await save();
    await qubeReload();
    check('reload keeps View = All', await qube.getByRole('radiogroup', { name: 'Inspections view' }).getByRole('radio', { name: 'All' }).isChecked());
    check('banner "Saved · account copy"', await visible(qube.getByText('Saved · account copy')));
    await W.setSwitch(qube, 'Inspections delete', false);
    await save();
    await qubeReload();
    check('second save kept Delete off', !(await qube.getByRole('switch', { name: 'Inspections delete', exact: true }).isChecked()));
    const rows = sql('ACCOUNT', `select count(*) from account_role_permissions where account_id=${B.id}`).match(/\n\s*(\d+)\n/);
    check('one saved row, no duplicate', rows && rows[1] === '1', rows && rows[1]);
    await W.setSwitch(qube, 'Inspections edit', true);
    await W.setSwitch(qube, 'Follow-ups delete', false);
    await click(qube, qube.getByRole('button', { name: 'Cancel', exact: true }), { after: 1200 });
    check('Cancel restores saved values', !(await qube.getByRole('switch', { name: 'Inspections edit', exact: true }).isChecked()) && (await qube.getByRole('switch', { name: 'Follow-ups delete', exact: true }).isChecked()));
  });

  await T.case(6, 'Module off', async () => {
    await qubeTab(B);
    await W.setSwitch(qube, 'Show Follow-ups module', false);
    const fe = qube.getByRole('switch', { name: 'Follow-ups edit', exact: true });
    const fd = qube.getByRole('switch', { name: 'Follow-ups delete', exact: true });
    check('Follow-ups controls off and greyed', !(await fe.isChecked()) && (await fe.isDisabled()) && !(await fd.isChecked()) && (await fd.isDisabled()));
    await save();
    await qubeReload();
    check('reload: module still off', !(await qube.getByRole('switch', { name: 'Show Follow-ups module', exact: true }).isChecked()));
    await click(qube, qube.getByRole('combobox', { name: 'Role' }), { after: 1000 });
    const opts = (await qube.getByRole('option').allInnerTexts()).map((s) => s.trim());
    await pause(1200);
    await qube.keyboard.press('Escape');
    check('Role dropdown lists Manager only', opts.length === 1 && opts[0] === 'Manager', opts.join(', '));
  });

  await T.case(7, 'Reset to global', async () => {
    await qubeTab(B);
    const btn = qube.getByRole('button', { name: 'Reset to global' });
    await click(qube, btn);
    await click(qube, qube.getByRole('dialog').getByRole('button', { name: 'Reset', exact: true }), { after: 600 });
    check('toast "back on today\'s Manager access"', await visible(qube.getByText(/is back on today's Manager access/)));
    check('banner back', await visible(qube.getByText("Not saved · today's access applies")));
    await qaSwitch(B, 'Manager');
    await qa.reload(); await pause(2500);
    check('QA: Follow-ups back in the menu', await inNav('Follow-ups'));
    await qaMenu('Inspections');
    check('QA: no "Showing only…" note', !(await qa.getByText('Showing only inspections you are notified on.').isVisible().catch(() => false)));
  });

  await T.case(8, 'Account isolation', async () => {
    await qubeTab(A);
    check('Hospital A still has Delete off', !(await qube.getByRole('switch', { name: 'Inspections delete', exact: true }).isChecked()));
    await qaSwitch(B, 'Manager');
    await openInspection(INS.b);
    await openDrawer();
    check('Hospital B: Delete enabled', (await deleteState()) === 'enabled');
    await closeDrawer();
  });

  await T.case(9, 'Account switch', async () => {
    const seq = [[A, INS.nm, 'disabled'], [B, INS.b, 'enabled'], [A, INS.nm, 'disabled']];
    for (const [acct, id, want] of seq) {
      await qaSwitch(acct, 'Manager');
      await openInspection(id);
      await openDrawer();
      const st = await deleteState();
      check(`${acct.name}: Delete ${want}`, st === want, st);
      await closeDrawer();
    }
  });

  await T.case(10, 'Inspection View', async () => {
    await qubeTab(A);
    await W.setRadio(qube, 'Inspections view', 'Only assigned');
    await save();
    await qaSwitch(A, 'Manager');
    await qaMenu('Inspections'); await qa.reload(); await pause(3000);
    check('note "Showing only inspections you are notified on."', await visible(qa.getByText('Showing only inspections you are notified on.'), 10000));
    const c1 = await showingCount();
    await qubeTab(A);
    await W.setRadio(qube, 'Inspections view', 'All');
    await save();
    await qaMenu('Inspections'); await qa.reload(); await pause(3000);
    check('View = All: no note', !(await qa.getByText('Showing only inspections you are notified on.').isVisible().catch(() => false)));
    const c2 = await showingCount();
    await T.point(qa, qa.getByText(/Showing-/).first()); await pause(1500);
    await qaSwitch(A, 'Account Administrator');
    await qaMenu('Inspections');
    const c3 = await showingCount();
    await T.point(qa, qa.getByText(/Showing-/).first()); await pause(1500);
    check('Manager count = Account Administrator count', c2 && c3 && c2.total === c3.total, `${c1 && c1.total} assigned / ${c2 && c2.total} all / admin ${c3 && c3.total}`);
    await qaSwitch(A, 'Manager');
    await openInspection(INS.notNm);
    check('non-assigned inspection opens', /view-inspection|edit-inspection/.test(qa.url()));
    const dlg = await openDrawer();
    const dl = qa.waitForEvent('download', { timeout: 20000 }).catch(() => null);
    await click(qa, dlg.getByRole('button', { name: 'Export' }), { after: 1500 });
    const pick = qa.getByRole('menu').getByText(/word/i).first();
    if (await pick.isVisible().catch(() => false)) await click(qa, pick);
    const d = await dl;
    check('Export Word downloads', !!d, d ? d.suggestedFilename() : 'no download');
    const log1 = dlg.getByText('Activity Log');
    await T.point(qa, log1); await pause(1500);
    check('activity log shows', await visible(log1));
    await closeDrawer();
  });

  await T.case(11, 'Delete', async () => {
    await qaSwitch(A, 'Manager');
    await openInspection(INS.del);
    await openDrawer();
    const btn = qa.getByRole('button', { name: 'Delete Inspection' });
    await hover(qa, btn, 2000);
    check('Delete greyed with tooltip', (await deleteState()) === 'disabled' && (await visible(qa.getByText("You don't have permission to delete inspections."), 3000)));
    await closeDrawer();
    // stale page
    await qubeTab(A);
    await W.setSwitch(qube, 'Inspections delete', true); await save();
    await toQa(); await qa.reload(); await pause(3000);
    await openDrawer();
    await qubeTab(A);
    await W.setSwitch(qube, 'Inspections delete', false); await save();
    await toQa();
    await click(qa, qa.getByRole('button', { name: 'Delete Inspection' }));
    const confirm = qa.getByRole('dialog').last().getByRole('button', { name: /^(Delete|Yes|Confirm)/ }).last();
    await click(qa, confirm, { after: 1500 });
    const err = await visible(qa.getByText(/permission|not allowed|forbidden|administrator/i), 6000);
    check('stale page: plain error, not deleted', err);
    const still = sql('INSPECTION', `select is_deleted from inspections where id=${INS.del}`).includes(' f');
    check('inspection still there', still);
    await pause(1500);
    await closeDrawer();
    await qubeTab(A);
    await W.setSwitch(qube, 'Inspections delete', true); await save();
    await toQa(); await qa.reload(); await pause(3000);
    await openDrawer();
    await click(qa, qa.getByRole('button', { name: 'Delete Inspection' }));
    await qa.screenshot({ path: path.join(__dirname, 'dbg-11a.png') });
    await click(qa, qa.getByRole('dialog').last().getByRole('button', { name: /^(Delete|Yes|Confirm)/ }).last(), { after: 2500 });
    await qa.screenshot({ path: path.join(__dirname, 'dbg-11b.png') });
    const gone1 = sql('INSPECTION', `select is_deleted from inspections where id=${INS.del}`).includes(' t');
    check('Delete on: inspection deleted', gone1);
    await pause(1500);
  });

  await T.case(12, 'Edit on', async () => {
    await qubeTab(A);
    await W.setSwitch(qube, 'Inspections edit', true); await save();
    await qaSwitch(A, 'Manager');
    await openInspection(INS.edit, true);
    check('submitted card opens in Edit', /edit-inspection/.test(qa.url()), qa.url());
    const btns = qa.getByRole('button', { name: /^(Item Marked|Pass test|Fail)$/ });
    const pressed = [];
    for (let i = 0; i < 3; i++) pressed.push(await btns.nth(i).getAttribute('aria-pressed'));
    const cur = ['Item Marked', 'Pass test', 'Fail'][pressed.indexOf('true')];
    const next = cur === 'Pass test' ? 0 : 1; // never pick Fail
    log(`  Q1 was "${cur}", picking "${['Item Marked', 'Pass test'][next]}"`);
    await click(qa, btns.nth(next), { after: 1500 });
    for (let i = 0; i < 3; i++) { // response action drawer (follow-up details)
      const nx = qa.getByRole('button', { name: 'Next', exact: true }).filter({ visible: true }).first();
      if (!(await nx.count())) break;
      await click(qa, nx, { after: 1500 });
    }
    await click(qa, qa.getByRole('button', { name: 'Complete', exact: true }), { after: 500 });
    check('Complete: inspection updated with score', await visible(qa.getByText('Inspection successfully updated.'), 10000));
    await pause(2500);
    const ip = await openFirstCard('In Progress');
    check('in-progress card opens in Edit', /edit-inspection/.test(qa.url()), ip + ' ' + qa.url());
    await click(qa, qa.getByRole('button', { name: 'Cancel', exact: true }), { after: 1000 });
    const yes = qa.getByRole('dialog').last().getByRole('button', { name: /^(Yes|Discard|Leave)/ }).last();
    if (await yes.isVisible().catch(() => false)) await click(qa, yes, { after: 2000 });
    check('Cancel leaves edit', !/edit-inspection/.test(qa.url()), qa.url());
  });

  await T.case(13, 'Edit off', async () => {
    await qubeTab(A);
    await W.setSwitch(qube, 'Inspections edit', false); await save();
    await qaSwitch(A, 'Manager');
    await openInspection(INS.edit, true);
    check('opens in View', /view-inspection/.test(qa.url()), qa.url());
    check('no Edit button', !(await qa.getByRole('button', { name: 'Edit', exact: true }).isVisible().catch(() => false)));
    const comp = qa.getByRole('button', { name: 'Complete', exact: true });
    await T.point(qa, comp); await pause(1500);
    check('footer: Cancel and greyed Complete', (await comp.isDisabled()) && (await qa.getByRole('button', { name: 'Cancel', exact: true }).isVisible()));
    await qa.goto(`${QA}/edit-inspection/${INS.edit}`); await pause(3500);
    check('edit URL goes back to View', /view-inspection/.test(qa.url()), qa.url());
    await qubeTab(A);
    await W.setSwitch(qube, 'Inspections edit', true);
    await W.setRadio(qube, 'Inspections view', 'Only assigned');
    await save();
    await toQa();
    await qa.goto(`${QA}/edit-inspection/${INS.notNm}`); await pause(3500);
    check('not Notify Manager: not found', await visible(qa.getByText(/not found|doesn't exist|does not exist|no access|not available/i), 6000));
    await pause(1500);
    await qubeTab(A);
    await W.setRadio(qube, 'Inspections view', 'All'); await save();
  });

  await T.case(14, 'Follow-up View', async () => {
    await qubeTab(A);
    await W.setRadio(qube, 'Follow-ups view', 'Only assigned'); await save();
    await qaSwitch(A, 'Manager');
    await qaMenu('Follow-ups'); await qa.reload(); await pause(3000);
    check('note "Showing only follow-ups you are notified on."', await visible(qa.getByText('Showing only follow-ups you are notified on.'), 10000));
    const c1 = await showingCount();
    await qubeTab(A);
    await W.setRadio(qube, 'Follow-ups view', 'All'); await save();
    await toQa(); await qa.reload(); await pause(3000);
    const c2 = await showingCount();
    await T.point(qa, qa.getByText(/Showing-/).first()); await pause(1500);
    await qaMenu('Dashboard'); await pause(2500);
    const cards = async () => {
      const out = {};
      for (const n of ['Open Follow-ups', 'Overdue Follow-ups', 'Resolved Follow-ups']) {
        const el = qa.getByText(n, { exact: true }).first().locator('xpath=ancestor::*[.//p or .//span][2]');
        const t = await el.innerText().catch(() => '');
        out[n] = (t.match(/\b\d+\b/) || [''])[0];
      }
      return out;
    };
    const m = await cards();
    await qaSwitch(A, 'Account Administrator');
    await qaMenu('Follow-ups');
    const c3 = await showingCount();
    await T.point(qa, qa.getByText(/Showing-/).first()); await pause(1500);
    check('Manager list count = Account Administrator', c2 && c3 && c2.total === c3.total, `${c1 && c1.total} assigned / ${c2 && c2.total} all / admin ${c3 && c3.total}`);
    await qaMenu('Dashboard'); await pause(2500);
    const a = await cards();
    check('dashboard follow-up cards equal Account Administrator', JSON.stringify(m) === JSON.stringify(a), JSON.stringify(m) + ' vs ' + JSON.stringify(a));
    await qaSwitch(A, 'Manager');
  });

  await T.case(15, 'Follow-up Edit / Delete', async () => {
    await qubeTab(A);
    await W.setSwitch(qube, 'Follow-ups edit', false);
    await W.setSwitch(qube, 'Follow-ups delete', true);
    await save();
    await qaSwitch(A, 'Manager');
    let dlg = await openFollowUp();
    check('Edit off: reason line', await visible(qa.getByText("You don't have permission to edit follow-ups."), 5000));
    check('Edit off: status disabled', await dlg.getByRole('combobox').first().isDisabled());
    let items = await moreMenu(dlg);
    check('Edit off: menu Word + Delete, no Resend', items.includes('Word') && items.includes('Delete') && !items.includes('Resend'), items.join(', '));
    await click(qa, dlg.getByRole('button', { name: 'Close' }).first(), { after: 800 });
    await qubeTab(A);
    await W.setSwitch(qube, 'Follow-ups edit', true);
    await W.setSwitch(qube, 'Follow-ups delete', false);
    await save();
    await toQa(); await qa.reload(); await pause(3000);
    dlg = await openFollowUp();
    const due = dlg.locator('button').filter({ hasText: /^\d{2}-\d{2}-\d{4}$/ }).first();
    await T.point(qa, due); await pause(1200);
    check('Edit on: status, notes and due date can be changed', !(await dlg.getByRole('combobox').first().isDisabled()) && !(await due.isDisabled()));
    items = await moreMenu(dlg);
    check('Edit on, Delete off: menu Word + Resend, no Delete', items.includes('Word') && items.includes('Resend') && !items.includes('Delete'), items.join(', '));
    await click(qa, dlg.getByRole('button', { name: 'Close' }).first(), { after: 800 });
    await qubeTab(A);
    await W.setSwitch(qube, 'Follow-ups delete', true); await save();
  });

  await T.case(16, 'Module off', async () => {
    await qubeTab(A);
    await W.setSwitch(qube, 'Show Follow-ups module', false); await save();
    await qaSwitch(A, 'Manager');
    await qa.reload(); await pause(3000);
    await T.point(qa, navItem('Dashboard')); await pause(1500);
    check('Follow-ups gone from the side menu', !(await inNav('Follow-ups')) && (await inNav('Inspections')));
    await qa.goto(`${QA}/follow-ups`); await pause(3000);
    check('No access page', await visible(qa.getByText("You don't have access to Follow-ups. Contact your administrator."), 8000));
    const go = qa.getByRole('button', { name: /Go to Dashboard/ }).or(qa.getByRole('link', { name: /Go to Dashboard/ })).first();
    await click(qa, go, { after: 2500 });
    check('Go to Dashboard works', /dashboard/.test(qa.url()));
    await qubeTab(A);
    await W.setSwitch(qube, 'Show Follow-ups module', true);
    await W.setRadio(qube, 'Follow-ups view', 'All');
    await W.setSwitch(qube, 'Follow-ups edit', true);
    await W.setSwitch(qube, 'Follow-ups delete', true);
    await save();
  });

  await T.case(17, 'Multiple roles', async () => {
    await qubeTab(A);
    await W.setSwitch(qube, 'Inspections delete', false); await save();
    await qaSwitch(A, 'Evaluator');
    await click(qa, qa.getByText('Inspect Now', { exact: true }).last(), { after: 2500 });
    check('Evaluator: works as today (Inspect Now opens)', /inspect-now/.test(qa.url()), qa.url());
    await qaSwitch(A, 'Manager');
    await openInspection(INS.nm);
    await openDrawer();
    check('Manager: Delete greyed on own Evaluator inspection', (await deleteState()) === 'disabled');
    await closeDrawer();
  });
  },

  async cleanup() { resetDb(); },
};

// Test steps for this feature. The runner (tv dry / tv record) calls, in order:
//   prepare(T)  reset data, not recorded
//   open(T)     sign in / open first pages, not recorded
//   setup(T)    on camera, before case 1 (optional)
//   cases(T)    every case: await T.case(n, 'Title', async () => { ...; T.check('what', ok) })
//   cleanup(T)  put data back, not recorded
// A case passes when every T.check in it is true and nothing throws. The runner clicks the
// case row in Excel before the case and Pass/Fail after it.
//
// T: click(page, locator, {after}), hover, type(page, locator, text), point, pause(ms),
//    visible(locator, ms), gone(locator, ms), check(name, ok, detail), log, env (.env),
//    browser (Playwright context), pages {name: page} (screenshots on failure), sh.psql/sh.walshDb/sh.run,
//    kit (kit path: require(T.kit + '/adapters/walsh')(T))
// Rules for a good video: click through T.click (drawn cursor), never page.click; pause(1500)
// after something worth seeing; waits of 2.5 s or more stay in dry runs, shorter ones shrink.

let W, qa, qube;

module.exports = {
  async prepare(T) {
    // const db = T.sh.walshDb(T.env.BACKEND_DIR, 'INSPECTION');
    // T.sh.psql(db, 'update ... ');
  },

  async open(T) {
    W = require(T.kit + '/adapters/walsh')(T);
    ({ qa, qube } = await W.openBoth({ qaCreds: W.creds.qa(), qubeCreds: W.creds.qube() }));
    await qa.goto(W.QA + '/dashboard');
  },

  async setup(T) {
    T.check('signed in', /dashboard/.test(qa.url()));
  },

  async cases(T) {
    await T.case(1, 'Example', async () => {
      await qa.bringToFront();
      await W.menu(qa, 'Inspections');
      T.check('Inspections page opens', await T.visible(qa.getByPlaceholder('Search Inspection'), 15000));
    });
  },

  async cleanup(T) {},
};

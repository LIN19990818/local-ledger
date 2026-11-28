const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
require.extensions['.ts'] = (m, n) =>
  m._compile(
    ts.transpileModule(fs.readFileSync(n, 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText,
    n
  );
const filename = '../src/utils/startupPresentation.ts';
const implementation = fs.existsSync(require('node:path').join(__dirname, filename))
  ? require(filename)
  : {};

test('retrying optional startup tasks keeps the ledger ready and never reopens its database', async () => {
  const p = new implementation.StartupPresentation();
  p.begin(0); p.complete(); p.addIssue('同步', 'offline');
  assert.equal(typeof p.clearIssues, 'function');
  p.clearIssues();
  assert.equal(p.snapshot(1000).status, 'ready');
  assert.deepEqual(p.snapshot(1000).issues, []);
  let coreRuns = 0, optionalRuns = 0;
  await implementation.runStartupSequence([
    { label: '打开数据库', critical: true, run: async () => { coreRuns++; } },
    { label: '读取账本', critical: true, run: async () => { coreRuns++; } },
    { label: '同步', critical: false, run: async () => { optionalRuns++; } },
  ], { optionalOnly: true, onReady() {} });
  assert.equal(coreRuns, 0);
  assert.equal(optionalRuns, 1);
});

test('quick startup stays branded and completing never adds a minimum wait', () => {
  assert.equal(
    typeof implementation.StartupPresentation,
    'function',
    'startup presentation is implemented'
  );
  const p = new implementation.StartupPresentation();
  p.begin(100);
  assert.deepEqual(p.snapshot(699), {
    status: 'loading',
    showPreparing: false,
    error: null,
    issues: [],
  });
  p.complete();
  assert.equal(p.snapshot(700).status, 'ready');
  assert.equal(p.snapshot(700).showPreparing, false);
});

test('slow startup reveals one generic preparation state at 600ms', () => {
  assert.equal(typeof implementation.StartupPresentation, 'function');
  const p = new implementation.StartupPresentation();
  p.begin(100);
  assert.equal(p.snapshot(699).showPreparing, false);
  assert.equal(p.snapshot(700).showPreparing, true);
});

test('core failure appears immediately and retry clears old failure and delay', () => {
  assert.equal(typeof implementation.StartupPresentation, 'function');
  const p = new implementation.StartupPresentation();
  p.begin(100);
  p.fail('读取账本', new Error('read failed'));
  assert.equal(p.snapshot(101).status, 'error');
  assert.equal(p.snapshot(101).error.message, 'read failed');
  p.begin(1000);
  assert.equal(p.snapshot(1001).status, 'loading');
  assert.equal(p.snapshot(1001).error, null);
  assert.equal(p.snapshot(1001).showPreparing, false);
});

test('optional failures remain visible after the ledger is ready', () => {
  assert.equal(typeof implementation.StartupPresentation, 'function');
  const p = new implementation.StartupPresentation();
  p.begin(0);
  p.complete();
  p.addIssue('电脑同步', new Error('sync failed'));
  assert.equal(p.snapshot(10).status, 'ready');
  assert.equal(p.snapshot(10).issues[0].message, 'sync failed');
  p.begin(20);
  assert.equal(p.snapshot(21).issues.length, 0);
});

test('startup reports measured stages, opens after core, and continues optional tasks after failure', async () => {
  assert.equal(typeof implementation.runStartupSequence, 'function');
  let time = 0;
  const events = [];
  const issues = [];
  const timings = [];
  await implementation.runStartupSequence(
    [
      {
        label: 'database',
        critical: true,
        run: async () => {
          time += 15;
          events.push('database');
        },
      },
      {
        label: 'ledger',
        critical: true,
        run: async () => {
          time += 25;
          events.push('ledger');
        },
      },
      {
        label: 'sync',
        critical: false,
        run: async () => {
          time += 5;
          throw new Error('sync failed');
        },
      },
      {
        label: 'categories',
        critical: false,
        run: async () => {
          time += 8;
          events.push('categories');
        },
      },
    ],
    {
      now: () => time,
      onReady: () => events.push('ready'),
      onIssue: (i) => issues.push(i),
      onTiming: (t) => timings.push(t),
    }
  );
  assert.deepEqual(events, ['database', 'ledger', 'ready', 'categories']);
  assert.deepEqual(
    timings.map((t) => [t.stage, t.durationMs, t.ok]),
    [
      ['database', 15, true],
      ['ledger', 25, true],
      ['sync', 5, false],
      ['categories', 8, true],
    ]
  );
  assert.deepEqual(issues, [{ stage: 'sync', message: 'sync failed' }]);
});

test('core failure prevents ready and optional work and exposes the failing stage', async () => {
  assert.equal(typeof implementation.runStartupSequence, 'function');
  let ready = false;
  let optional = false;
  let failure;
  try {
    await implementation.runStartupSequence(
      [
        {
          label: 'database',
          critical: true,
          run: async () => {
            throw new Error('broken db');
          },
        },
        {
          label: 'sync',
          critical: false,
          run: async () => {
            optional = true;
          },
        },
      ],
      {
        onReady: () => {
          ready = true;
        },
      }
    );
  } catch (e) {
    failure = e;
  }
  assert.equal(ready, false);
  assert.equal(optional, false);
  assert.equal(failure.stage, 'database');
  assert.equal(failure.message, 'broken db');
});
test('an unmounted startup does not start sync or publish ready after a pending ledger read', async () => {
  let active = true;
  let ready = false;
  let sync = false;
  await implementation.runStartupSequence(
    [
      {
        label: 'ledger',
        critical: true,
        run: async () => {
          active = false;
        },
      },
      {
        label: 'sync',
        critical: false,
        run: async () => {
          sync = true;
        },
      },
    ],
    {
      isActive: () => active,
      onReady: () => {
        ready = true;
      },
    }
  );
  assert.equal(ready, false);
  assert.equal(sync, false);
});
test('the very first render remains branded before the startup effect runs', () => {
  const p = new implementation.StartupPresentation();
  assert.equal(p.snapshot(Date.now()).showPreparing, false);
});

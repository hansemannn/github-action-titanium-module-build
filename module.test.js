const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { detect, archivePath, build } = require('./module');
const { render, report } = require('./report');

function fixture(t, platforms) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ti-module-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const [folder, platform] of Object.entries(platforms)) {
    const dir = path.join(root, folder);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'manifest'),
      'moduleid: ti.sample\r\nversion: 1.0.0\r\nplatform: ' + platform + '\r\n');
  }
  return root;
}

test('detects both platforms and prefers ios over iphone', t => {
  const root = fixture(t, { ios: 'iphone', iphone: 'iphone', android: 'android' });
  assert.deepEqual(detect(root), { ios: path.join(root, 'ios'), android: path.join(root, 'android') });
  assert.equal(archivePath(detect(root).android, 'android'), path.join(root, 'android/dist/ti.sample-android-1.0.0.zip'));
});

test('accepts iphone/ and ignores empty android/', t => {
  const root = fixture(t, { iphone: 'ios' });
  fs.mkdirSync(path.join(root, 'android'));
  assert.deepEqual(detect(root), { ios: path.join(root, 'iphone') });
});

test('supports standalone root modules', t => {
  const root = fixture(t, { '.': 'iphone' });
  assert.deepEqual(detect(root), { ios: root });
  assert.equal(archivePath(root, 'ios'), path.join(root, 'dist/ti.sample-iphone-1.0.0.zip'));
  const android = fixture(t, { '.': 'android' });
  assert.deepEqual(detect(android), { android });
});

test('fails clearly for missing or inconsistent platforms', t => {
  assert.throws(() => detect(fixture(t, {})), /Expected/);
  assert.throws(() => detect(fixture(t, { ios: 'android' })), /Unexpected/);
});

const artifacts = [
  { id: 1, name: 'ti.sample-iphone-1.0.0.zip' },
  { id: 2, name: 'ti.sample-android-2.0.0.zip' },
  { id: 3, name: 'ti.sample-android-1.0.0.zip', expired: true },
  { id: 4, name: 'bad](url)-android-1.zip' }
];

test('replaces only the managed section and clears outdated downloads', () => {
  const first = render('PR notes', '12345678', 'run1', artifacts);
  assert.match(first, /run1\/artifacts\/1/);
  assert.match(first, /run1\/artifacts\/2/);
  assert.doesNotMatch(first, /artifacts\/[34]/);
  assert.equal(render(first, '12345678', 'run1', artifacts), first);
  const next = render(first + '\nMore notes', 'abcdefg', 'run2', []);
  assert.match(next, /^PR notes/);
  assert.match(next, /More notes$/);
  assert.doesNotMatch(next, /run1|\.zip/);
  assert.match(next, /No module ZIP/);
  assert.throws(() => render('<!-- titanium-modules:start -->', 'abc', 'url', []), /Ambiguous/);
});

test('uses current PR text and skips stale commits and closed PRs', async () => {
  const updates = [];
  const pr = { head: { sha: 'new', repo: { id: 5 } }, number: 42, state: 'open', body: 'edited' };
  const github = { rest: {
    actions: { listWorkflowRunArtifacts: async () => ({ data: { artifacts } }) },
    pulls: {
      get: async () => ({ data: pr }),
      list: async () => ({ data: [pr] }),
      update: async params => updates.push(params)
    }
  } };
  const context = {
    repo: { owner: 'example', repo: 'module' }, runId: 123,
    payload: { pull_request: { number: 42, head: { sha: 'old' } } }
  };
  await report(github, context);
  assert.equal(updates.length, 0);
  context.payload.pull_request.head.sha = 'new';
  await report(github, context);
  assert.match(updates[0].body, /^edited/);
  assert.match(updates[0].body, /runs\/123/);
  context.payload = { workflow_run: {
    id: 456, event: 'pull_request', head_sha: 'new', head_branch: 'fix',
    head_repository: { id: 5, owner: { login: 'user' } }
  } };
  await report(github, context);
  assert.equal(updates[1].pull_number, 42);
  assert.match(updates[1].body, /runs\/456/);
  pr.state = 'closed';
  await report(github, context);
  assert.equal(updates.length, 2);
});

test('uses platform-specific Titanium headers and respects custom search paths', () => {
  const { iosConfig } = require('./module');
  const template = 'TITANIUM_SDK_VERSION = 12.0.0.GA\nFRAMEWORK_SEARCH_PATHS = $(inherited) "$(TITANIUM_SDK)/iphone/Frameworks/**"';
  const config = iosConfig(template, '14.0.1.GA');
  assert.ok(config.includes('TITANIUM_SDK_VERSION = 14.0.1.GA'));
  assert.ok(config.includes('TI_MODULE_SLICE[sdk=iphonesimulator*] = ios-arm64_x86_64-simulator'));
  assert.ok(config.includes('TitaniumKit.xcframework/$(TI_MODULE_SLICE)'));
  assert.ok(!config.includes('Frameworks/**'));
  const custom = template + '\nFRAMEWORK_SEARCH_PATHS[sdk=iphonesimulator*] = custom';
  assert.equal(iosConfig(custom, '12.0.0.GA'), custom);
});

test('applies the Xcode settings to Swift packages unless the workflow sets its own', t => {
  const root = fixture(t, { ios: 'iphone', bin: 'ios' });
  const dir = path.join(root, 'ios');
  fs.mkdirSync(path.join(dir, 'dist'));
  fs.writeFileSync(path.join(root, 'bin/ti'),
    '#!/bin/sh\ncat "$XCODE_XCCONFIG_FILE" > dist/ti.sample-iphone-1.0.0.zip\n', { mode: 0o755 });
  const { PATH } = process.env;
  t.after(() => { process.env.PATH = PATH; delete process.env.XCODE_XCCONFIG_FILE; });
  process.env.PATH = path.join(root, 'bin') + path.delimiter + PATH;
  const settings = () => {
    fs.rmSync(archivePath(dir, 'ios'), { force: true });
    return fs.readFileSync(build(dir, 'ios', '14.0.1.GA'), 'utf8');
  };

  delete process.env.XCODE_XCCONFIG_FILE;
  assert.match(settings(), /-no-verify-emitted-module-interface/);
  process.env.XCODE_XCCONFIG_FILE = path.join(root, 'own.xcconfig');
  fs.writeFileSync(process.env.XCODE_XCCONFIG_FILE, 'OWN = 1');
  assert.equal(settings(), 'OWN = 1');
});

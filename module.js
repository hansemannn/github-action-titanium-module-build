const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

function detect(root) {
  const targets = {};
  for (const folder of ['ios', 'iphone', 'android', '.']) {
    const dir = path.resolve(root, folder);
    const file = path.join(dir, 'manifest');
    if (!fs.existsSync(file)) continue;

    const text = fs.readFileSync(file, 'utf8');
    const platform = /^platform:\s*(iphone|ios|android)\s*$/mi.exec(text)?.[1].toLowerCase();
    if (!platform) continue;
    const target = platform === 'android' ? 'android' : 'ios';
    if (folder !== '.' && (folder === 'android') !== (target === 'android')) {
      throw new Error('Unexpected platform in ' + file);
    }
    targets[target] ??= dir;
  }
  if (!Object.keys(targets).length) {
    throw new Error('Expected a Titanium manifest in ios/, iphone/, android/ or the repository root.');
  }
  return targets;
}

function build(dir, target, sdk) {
  if (!dir) throw new Error('No module for platform ' + target);
  if (!/^[\w.-]+$/.test(sdk)) throw new Error('Invalid SDK version');
  const config = path.join(dir, 'titanium.xcconfig');
  const original = target === 'ios' && fs.existsSync(config) && fs.readFileSync(config, 'utf8');
  try {
    if (original) {
      fs.writeFileSync(config, original.replace(/^([ \t]*TITANIUM_SDK_VERSION\s*=).*$/m, '$1 ' + sdk));
    }
    execFileSync('ti', ['build', '-p', target, '--sdk', sdk, '--build-only', '--no-prompt'], {
      cwd: dir, stdio: 'inherit'
    });
  } finally {
    if (original) fs.writeFileSync(config, original);
  }

  const dist = path.join(dir, 'dist');
  const suffix = target === 'ios' ? '-iphone-' : '-android-';
  const archives = fs.readdirSync(dist).filter(name => name.includes(suffix) && name.endsWith('.zip'));
  if (archives.length !== 1 || !/^[\w.+-]+\.zip$/.test(archives[0])) {
    throw new Error('Expected exactly one module ZIP in ' + dist);
  }
  return path.join(dist, archives[0]);
}

if (require.main === module) {
  const { GITHUB_OUTPUT, TARGET, SDK } = process.env;
  const targets = detect('.');
  if (process.argv[2] === 'build') {
    fs.appendFileSync(GITHUB_OUTPUT, 'zip=' + build(targets[TARGET], TARGET, SDK) + '\n');
  } else {
    fs.appendFileSync(GITHUB_OUTPUT, 'platforms=' + JSON.stringify(Object.keys(targets)) + '\n');
  }
}

module.exports = { detect, build };

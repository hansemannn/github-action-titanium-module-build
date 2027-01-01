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

function archivePath(dir, target) {
  const manifest = fs.readFileSync(path.join(dir, 'manifest'), 'utf8');
  const id = /^moduleid:[ \t]*([\w.-]+)\s*$/mi.exec(manifest)?.[1];
  const version = /^version:[ \t]*([\w.+-]+)\s*$/mi.exec(manifest)?.[1];
  if (!id || !version) throw new Error('Missing or invalid moduleid or version in ' + dir);
  const platform = target === 'ios' ? 'iphone' : 'android';
  return path.join(dir, 'dist', [id, platform, version].join('-') + '.zip');
}

function iosConfig(original, sdk) {
  // Recursive framework searches can pick device-only Swift headers for a simulator build.
  const frameworks = '$(TITANIUM_SDK)/iphone/Frameworks';
  const config = original.replace(/^([ \t]*TITANIUM_SDK_VERSION\s*=).*$/m, '$1 ' + sdk);
  if (config.includes('FRAMEWORK_SEARCH_PATHS[sdk=')) return config;
  return config.replace(/^FRAMEWORK_SEARCH_PATHS[ \t]*=.*$/m, line => {
    const recursive = '"' + frameworks + '/**"';
    if (!line.includes(recursive)) return line;
    const paths = ['TitaniumKit', 'tiverify'].map(name =>
      '"' + frameworks + '/' + name + '.xcframework/$(TI_MODULE_SLICE)"'
    );
    return [
      'TI_MODULE_SLICE[sdk=iphoneos*] = ios-arm64',
      'TI_MODULE_SLICE[sdk=iphonesimulator*] = ios-arm64_x86_64-simulator',
      'TI_MODULE_SLICE[sdk=macosx*] = ios-arm64_x86_64-maccatalyst',
      line.replace(recursive, paths.join(' '))
    ].join('\n');
  });
}

function build(dir, target, sdk) {
  if (!dir) throw new Error('No module for platform ' + target);
  if (!/^[\w.-]+$/.test(sdk)) throw new Error('Invalid SDK version');
  const zip = archivePath(dir, target);
  const previous = fs.statSync(zip, { throwIfNoEntry: false });
  const config = path.join(dir, 'titanium.xcconfig');
  const original = target === 'ios' && fs.existsSync(config) && fs.readFileSync(config, 'utf8');
  try {
    if (original) {
      fs.writeFileSync(config, iosConfig(original, sdk));
    }
    execFileSync('ti', ['build', '-p', target, '--sdk', sdk, '--build-only', '--no-prompt'], {
      cwd: dir, stdio: 'inherit',
      // Unlike titanium.xcconfig, this also applies to Swift packages
      env: { XCODE_XCCONFIG_FILE: path.join(__dirname, 'ios.xcconfig'), ...process.env }
    });
  } finally {
    if (original) fs.writeFileSync(config, original);
  }

  const current = fs.lstatSync(zip, { throwIfNoEntry: false });
  if (!current?.isFile() || !current.size || current.mtimeMs === previous?.mtimeMs) {
    throw new Error('Titanium did not produce a new archive at ' + zip);
  }
  return zip;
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

module.exports = { detect, archivePath, iosConfig, build };

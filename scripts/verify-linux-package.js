'use strict';

// Verifies the Linux x64 release artifacts produced by `npm run build-linux`:
// the unpacked directory, AppImage header and .deb metadata/payload.
// Run from a checkout that has already been packaged: node scripts/verify-linux-package.js

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist2');
const VERSION = require('../package.json').version;
const ARCH = process.arch;

const failures = [];
function check(condition, message) {
  if (!condition) failures.push(message);
}

function findArtifact(extension) {
  const prefix = `Cueaxis-${VERSION}-linux-`;
  const matches = fs.existsSync(DIST)
    ? fs.readdirSync(DIST).filter((name) => name.startsWith(prefix) && name.endsWith(extension))
    : [];
  check(matches.length === 1, `expected exactly one ${prefix}*${extension} in dist2/, found ${matches.length}`);
  return matches.length === 1 ? path.join(DIST, matches[0]) : null;
}

function readMagic(file, bytes = 4) {
  const buffer = Buffer.alloc(bytes);
  const fd = fs.openSync(file, 'r');
  try {
    fs.readSync(fd, buffer, 0, bytes, 0);
  } finally {
    fs.closeSync(fd);
  }
  return buffer;
}

function isExecutable(file) {
  try {
    fs.accessSync(file, fs.constants.X_OK);
    return true;
  } catch (_error) {
    return false;
  }
}

function findFiles(directory, predicate) {
  if (!fs.existsSync(directory)) return [];
  const result = [];
  const stack = [directory];
  while (stack.length) {
    const current = stack.pop();
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) stack.push(full);
      else if (predicate(full)) result.push(full);
    }
  }
  return result;
}

function verifyUnpacked() {
  const unpacked = path.join(DIST, 'linux-unpacked');
  check(fs.existsSync(unpacked), 'dist2/linux-unpacked is missing');
  if (!fs.existsSync(unpacked)) return;

  check(isExecutable(path.join(unpacked, 'cueaxis')), 'dist2/linux-unpacked/cueaxis is missing or not executable');

  const resources = path.join(unpacked, 'resources');
  check(fs.existsSync(path.join(resources, 'app.asar')), 'resources/app.asar is missing');

  const whisper = path.join(resources, 'whisper-cpp');
  check(
    isExecutable(path.join(whisper, 'whisper-cli')),
    'resources/whisper-cpp/whisper-cli is missing or not executable'
  );
  check(
    isExecutable(path.join(whisper, 'whisper-vad-speech-segments')),
    'resources/whisper-cpp/whisper-vad-speech-segments is missing or not executable'
  );
  check(fs.existsSync(path.join(whisper, 'libwhisper.so.1')), 'resources/whisper-cpp/libwhisper.so.1 is missing');
  check(fs.existsSync(path.join(whisper, 'libggml.so.1')), 'resources/whisper-cpp/libggml.so.1 is missing');
  for (const model of ['ggml-silero-v5.1.2.bin', 'ggml-silero-v6.2.0.bin']) {
    check(fs.existsSync(path.join(whisper, model)), `resources/whisper-cpp/${model} is missing`);
  }

  const modules = path.join(resources, 'app.asar.unpacked', 'node_modules');
  check(
    isExecutable(path.join(modules, 'ffmpeg-static', 'ffmpeg')),
    'bundled ffmpeg-static/ffmpeg is missing or not executable'
  );
  check(
    isExecutable(path.join(modules, 'ffprobe-static', 'bin', 'linux', 'x64', 'ffprobe')),
    'bundled ffprobe-static/bin/linux/x64/ffprobe is missing or not executable'
  );
  check(
    !fs.existsSync(path.join(modules, 'ffprobe-static', 'bin', 'win32')),
    'ffprobe-static/bin/win32 must not be shipped on Linux'
  );

  const llamaScope = path.join(modules, '@node-llama-cpp');
  for (const name of ['linux-x64', 'linux-x64-vulkan']) {
    const addons = findFiles(path.join(llamaScope, name), (file) => file.endsWith('.node'));
    check(addons.length > 0, `@node-llama-cpp/${name} native binary is missing`);
  }
  if (fs.existsSync(llamaScope)) {
    for (const entry of fs.readdirSync(llamaScope)) {
      check(
        entry === 'linux-x64' || entry === 'linux-x64-vulkan',
        `unexpected @node-llama-cpp package in the Linux build: ${entry}`
      );
    }
  }
}

function verifyAppImage(appImage) {
  if (!appImage) return;
  check(isExecutable(appImage), `${path.basename(appImage)} is not executable`);
  const magic = readMagic(appImage, 4);
  check(
    magic[0] === 0x7f && magic[1] === 0x45 && magic[2] === 0x4c && magic[3] === 0x46,
    `${path.basename(appImage)} is not an ELF executable`
  );
  check(fs.statSync(appImage).size > 50 * 1024 * 1024, `${path.basename(appImage)} is suspiciously small`);
}

function verifyDeb(deb) {
  if (!deb) return;
  const magic = readMagic(deb, 8).toString('latin1');
  check(magic === '!<arch>\n', `${path.basename(deb)} is not an ar (Debian) package`);

  const fields = execFileSync('dpkg-deb', ['-f', deb, 'Package', 'Version', 'Architecture', 'Depends'], {
    encoding: 'utf8',
  });
  const values = {};
  for (const line of fields.split('\n')) {
    const index = line.indexOf(':');
    if (index > 0) values[line.slice(0, index).trim()] = line.slice(index + 1).trim();
  }
  check(values.Package === 'cueaxis', `deb Package is ${values.Package || '(missing)'}`);
  check(values.Version === VERSION, `deb Version is ${values.Version || '(missing)'}`);
  check(values.Architecture === 'amd64', `deb Architecture is ${values.Architecture || '(missing)'}`);
  for (const dependency of ['libgtk-3-0', 'libnss3', 'libsecret-1-0', 'libgbm1', 'libasound2']) {
    check(
      (values.Depends || '').split(',').some((item) => item.trim().split(/\s/)[0] === dependency),
      `deb Depends is missing ${dependency}`
    );
  }

  const extracted = fs.mkdtempSync(path.join(os.tmpdir(), 'cueaxis-deb-'));
  try {
    execFileSync('dpkg-deb', ['-x', deb, extracted]);
    const desktopPath = path.join(extracted, 'usr', 'share', 'applications', 'cueaxis.desktop');
    check(fs.existsSync(desktopPath), 'deb is missing usr/share/applications/cueaxis.desktop');
    if (fs.existsSync(desktopPath)) {
      const desktop = fs.readFileSync(desktopPath, 'utf8');
      check(/^Name=Cueaxis$/m.test(desktop), 'desktop entry Name is not Cueaxis');
      check(
        /^Exec=\/opt\/Cueaxis\/cueaxis\b/m.test(desktop),
        'desktop entry Exec does not point at /opt/Cueaxis/cueaxis'
      );
      check(/^Icon=cueaxis$/m.test(desktop), 'desktop entry Icon is not cueaxis');
      check(/^StartupWMClass=cueaxis$/m.test(desktop), 'desktop entry StartupWMClass is not cueaxis');
      check(/^Categories=AudioVideo;$/m.test(desktop), 'desktop entry Categories is not AudioVideo');
    }
    check(
      fs.existsSync(path.join(extracted, 'usr', 'share', 'icons', 'hicolor', '512x512', 'apps', 'cueaxis.png')),
      'deb is missing the 512x512 application icon'
    );
    check(isExecutable(path.join(extracted, 'opt', 'Cueaxis', 'cueaxis')), 'deb is missing /opt/Cueaxis/cueaxis');
    check(
      fs.existsSync(path.join(extracted, 'opt', 'Cueaxis', 'resources', 'whisper-cpp', 'whisper-cli')),
      'deb is missing the bundled whisper.cpp engine'
    );
  } finally {
    fs.rmSync(extracted, { recursive: true, force: true });
  }
}

if (ARCH !== 'x64') {
  console.error(`[verify-linux-package] only the x64 Linux build is verified (current arch: ${ARCH})`);
  process.exit(1);
}

verifyUnpacked();
verifyAppImage(findArtifact('.AppImage'));
verifyDeb(findArtifact('.deb'));

if (failures.length) {
  console.error('[verify-linux-package] FAILED:');
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}
console.log('[verify-linux-package] passed: unpacked app, AppImage and .deb all look complete.');

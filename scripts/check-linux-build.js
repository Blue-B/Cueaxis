'use strict';

/**
 * Checks what `npm run build-linux` made: the unpacked app, the AppImage and the Debian package. Lists every problem
 * and exits with 1 when there is one.
 *
 * Usage: node scripts/check-linux-build.js [output folder]   (default: dist2)
 * Needs ldd and dpkg-deb (Debian/Ubuntu).
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');

const { build, version, homepage } = require('../package.json');
const { readAsarHeader } = require('./afterPack');
const { FFMPEG_STATIC_MANIFEST, WHISPER_CPP_VERSION, sha256File } = require('./postinstall');

const MODULES = 'resources/app.asar.unpacked/node_modules';
const VAD_MODELS = ['ggml-silero-v5.1.2.bin', 'ggml-silero-v6.2.0.bin'];
const LLAMA_PACKAGES = ['linux-x64', 'linux-x64-vulkan'];
const PROGRAMS = [
  'cueaxis',
  'resources/whisper-cpp/whisper-cli',
  'resources/whisper-cpp/whisper-vad-speech-segments',
  `${MODULES}/ffmpeg-static/ffmpeg`,
];
const REQUIRED_FILES = [
  ...PROGRAMS,
  'resources/app.asar',
  'resources/LICENSE',
  'resources/THIRD_PARTY_NOTICES.md',
  'resources/nya.wav',
  ...VAD_MODELS.map((name) => `resources/whisper-cpp/${name}`),
  ...LLAMA_PACKAGES.map((name) => `${MODULES}/@node-llama-cpp/${name}/bins/${name}/llama-addon.node`),
];
// Without these the app starts but a feature is missing, so they are checked by name and not only against package.json.
const REQUIRED_DEPENDS = ['libasound2t64 | libasound2', 'libgomp1', 'libsecret-1-0'];
// A package or folder name that ends in, or is, another system or processor (reflink-darwin-x64, 7zip-bin/win).
const OTHER_PLATFORM =
  /(?:^|[-_])(?:win|win32|windows|mac|macos|darwin|android|freebsd|arm|arm64|armv7l|ia32|musl)(?:[-_]|$)/;

const problems = [];

// Relative paths of all files below a folder; links are not followed.
function listFiles(folder, prefix = '') {
  return fs.readdirSync(path.join(folder, prefix), { withFileTypes: true }).flatMap((entry) => {
    const name = path.posix.join(prefix, entry.name);
    return entry.isDirectory() ? listFiles(folder, name) : [name];
  });
}

function listAsarFiles(node, prefix = '') {
  return Object.entries(node.files).flatMap(([name, entry]) =>
    entry.files ? listAsarFiles(entry, `${prefix}${name}/`) : [`${prefix}${name}`]
  );
}

// 'x64' for a Linux x64 binary, 'other' for a binary of another system or processor, '' for any other file.
function binaryKind(file) {
  const head = Buffer.alloc(20);
  const fd = fs.openSync(file, 'r');
  try {
    fs.readSync(fd, head, 0, head.length, 0);
  } finally {
    fs.closeSync(fd);
  }
  if (head.readUInt32BE(0) === 0x7f454c46) return head[4] === 2 && head.readUInt16LE(18) === 62 ? 'x64' : 'other';
  const machO = [0xcffaedfe, 0xcefaedfe, 0xcafebabe].includes(head.readUInt32BE(0));
  return machO || head.toString('latin1', 0, 2) === 'MZ' ? 'other' : '';
}

function checkPlatformPackages(files, report) {
  const packages = new Set();
  for (const file of files) {
    if (/(?:^|\/)ffprobe[^/]*$/.test(file)) report(`ffprobe must not ship: ${file}`);
    if (/(?:^|\/)libparakeet\./.test(file)) report(`libparakeet must not ship: ${file}`);
    const match = file.match(/node_modules\/((?:@node-llama-cpp|7zip-bin|@[^/]+)\/[^/]+|[^/]+)\//);
    if (match) packages.add(match[1]);
  }
  for (const name of packages) {
    const [scope, base = scope] = name.split('/');
    if (scope === '@node-llama-cpp' ? !LLAMA_PACKAGES.includes(base) : OTHER_PLATFORM.test(base))
      report(`package of another platform or variant: ${name}`);
  }
}

function checkLibraries(dir, file, report) {
  const engineDir = path.join(dir, 'resources', 'whisper-cpp');
  const isEngine = file.startsWith('resources/whisper-cpp/');
  // The app starts the engine with this path too.
  const env = isEngine ? { ...process.env, LD_LIBRARY_PATH: engineDir } : process.env;
  const output = spawnSync('ldd', [path.join(dir, file)], { encoding: 'utf8', env }).stdout;
  for (const [, name, target] of output.matchAll(/^\s*(\S+) => (not found|\S+)/gm)) {
    // The Vulkan loader comes with the graphics driver; without it the app translates on the CPU.
    if (target === 'not found' && name !== 'libvulkan.so.1') report(`${file} needs ${name}, which is not found`);
    else if (isEngine && /^lib(?:whisper|ggml)/.test(name) && path.dirname(target) !== engineDir)
      report(`${file} takes ${name} from outside the package: ${target}`);
  }
}

function checkEngineRuns(dir, report) {
  const cwd = path.join(dir, 'resources', 'whisper-cpp');
  const run = (tool, args) => {
    const result = spawnSync(path.join(cwd, tool), args, {
      cwd,
      encoding: 'utf8',
      timeout: 60_000,
      env: { ...process.env, LD_LIBRARY_PATH: cwd },
    });
    const output = `${result.stdout}${result.stderr}`;
    if (result.status !== 0) report(`${tool} ${args.join(' ')} failed (${result.signal || result.status}): ${output}`);
    return output;
  };
  if (!run('whisper-cli', ['--version']).includes(`whisper.cpp version: ${WHISPER_CPP_VERSION.slice(1)}`))
    report(`whisper-cli is not ${WHISPER_CPP_VERSION}`);
  for (const model of VAD_MODELS)
    if (!/Detected \d+ speech segments/.test(run('whisper-vad-speech-segments', ['-vm', model, '-f', '../nya.wav'])))
      report(`whisper-vad-speech-segments does not work with ${model}`);
}

async function checkApp(dir, report) {
  const missing = REQUIRED_FILES.filter((file) => !fs.statSync(path.join(dir, file), { throwIfNoEntry: false })?.size);
  for (const file of missing) report(`missing or empty: ${file}`);
  for (const file of PROGRAMS.filter((name) => !missing.includes(name)))
    if (!(fs.statSync(path.join(dir, file)).mode & 0o001)) report(`not executable for every user: ${file}`);

  const files = listFiles(dir);
  for (const file of files) {
    // A link must end inside the package; a broken one is missing content.
    const target = path.join(dir, file);
    if (!fs.existsSync(target)) {
      report(`broken link: ${file}`);
      continue;
    }
    if (!fs.realpathSync(target).startsWith(`${dir}/`)) report(`link to outside the package: ${file}`);
    const kind = binaryKind(target);
    if (kind === 'other') report(`binary of another platform: ${file}`);
    // electron-builder adds old optional tray libraries to an AppImage in usr/lib; the app does not use them.
    if (kind === 'x64' && !file.startsWith('usr/lib/')) checkLibraries(dir, file, report);
  }

  const asar = path.join(dir, 'resources', 'app.asar');
  const packed = missing.includes('resources/app.asar') ? [] : listAsarFiles(readAsarHeader(asar));
  checkPlatformPackages([...files, ...packed], report);

  const ffmpeg = `${MODULES}/ffmpeg-static/ffmpeg`;
  if (
    !missing.includes(ffmpeg) &&
    (await sha256File(path.join(dir, ffmpeg))) !== FFMPEG_STATIC_MANIFEST['linux-x64'].sha256
  )
    report('ffmpeg is not the pinned build');
  if (!missing.some((file) => file.startsWith('resources/whisper-cpp/') || file.endsWith('.wav')))
    checkEngineRuns(dir, report);
}

function checkDesktopEntry(file, command, report) {
  if (!fs.existsSync(file)) return report(`missing desktop entry: ${path.basename(file)}`);
  const lines = fs.readFileSync(file, 'utf8').split('\n');
  for (const wanted of ['Name=Cueaxis', 'Icon=cueaxis', 'StartupWMClass=cueaxis', 'Categories=AudioVideo;'])
    if (!lines.includes(wanted)) report(`the desktop entry lacks ${wanted}`);
  if (!lines.some((line) => line.split(' ')[0] === `Exec=${command}`))
    report(`the desktop entry does not start ${command}`);
}

function checkIcon(root, report) {
  const icons = path.join(root, 'usr', 'share', 'icons', 'hicolor');
  const found = fs.existsSync(icons) && listFiles(icons).some((file) => /^\d+x\d+\/apps\/cueaxis\.png$/.test(file));
  if (!found) report('missing icon: usr/share/icons/hicolor/<size>/apps/cueaxis.png');
}

async function checkAppImage(file, temp, report) {
  if (!(fs.statSync(file).mode & 0o100)) return report('not executable');
  execFileSync(file, ['--appimage-extract'], { cwd: temp, stdio: ['ignore', 'ignore', 'pipe'] });
  const root = path.join(temp, 'squashfs-root');
  checkDesktopEntry(path.join(root, 'cueaxis.desktop'), 'AppRun', report);
  checkIcon(root, report);
  await checkApp(root, report);
}

async function checkDeb(file, temp, report) {
  const field = (name) => execFileSync('dpkg-deb', ['--field', file, name], { encoding: 'utf8' }).trim();
  const expected = {
    Package: 'cueaxis',
    Version: version.replace(/-/g, '~'),
    Architecture: 'amd64',
    Homepage: homepage,
    Maintainer: build.linux.maintainer,
  };
  for (const [name, value] of Object.entries(expected))
    if (field(name) !== value) report(`${name} is "${field(name)}", not "${value}"`);
  const depends = field('Depends').split(/,\s*/);
  for (const name of new Set([...build.deb.depends, ...REQUIRED_DEPENDS]))
    if (!depends.includes(name)) report(`Depends lacks ${name}`);

  const root = path.join(temp, 'deb');
  execFileSync('dpkg-deb', ['--extract', file, root]);
  checkDesktopEntry(path.join(root, 'usr/share/applications/cueaxis.desktop'), '/opt/Cueaxis/cueaxis', report);
  checkIcon(root, report);
  await checkApp(path.join(root, 'opt', 'Cueaxis'), report);
}

async function main() {
  const output = path.resolve(process.argv[2] || path.join(__dirname, '..', 'dist2'));
  const temp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'cueaxis-check-')));
  try {
    for (const [name, check] of [
      ['linux-unpacked', checkApp],
      [`Cueaxis-${version}-linux-x86_64.AppImage`, checkAppImage],
      [`Cueaxis-${version}-linux-amd64.deb`, checkDeb],
    ]) {
      const before = problems.length;
      const report = (message) => problems.push(`${name}: ${message}`);
      const target = path.join(output, name);
      // One broken package does not hide the problems of the next.
      try {
        if (fs.existsSync(target)) await check(target, name === 'linux-unpacked' ? report : temp, report);
        else report('not found');
      } catch (error) {
        report(`could not be checked: ${error.message}`);
      }
      if (problems.length === before) console.log(`[check-linux] ${name}: ok`);
    }
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
  for (const problem of problems) console.error(`[check-linux] ${problem}`);
  if (problems.length) process.exitCode = 1;
}

main();

'use strict';

// Speaker detection next to a GPU transcription (transcription.js startSpeakerRun / endSpeakerRun): the whole job of the
// real service with fake child processes. The test decides when each engine ends and records which were killed.

const assert = require('assert');
const childProcess = require('child_process');
const fs = require('fs');
const Module = require('module');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');
const { PassThrough } = require('stream');

const SERVICE = path.join(__dirname, '../src/main/services/transcription.js');
const DIARIZATION = path.join(__dirname, '../src/main/services/speaker-diarization.js');
const TRANSCRIPT =
  '1\n00:00:00,000 --> 00:00:01,000\nfirst\n\n2\n00:00:01,000 --> 00:00:02,000\nsecond\n\n' +
  '3\n00:00:02,000 --> 00:00:03,000\nthird\n';
const TURNS = '0.000 -- 1.000 speaker_00\n1.000 -- 2.000 speaker_01\n2.000 -- 3.000 speaker_01\n';
const tick = () => new Promise((resolve) => setTimeout(resolve, 5));

async function until(check, what) {
  const deadline = Date.now() + 5000;
  while (!check()) {
    if (Date.now() > deadline) assert.fail(`timed out waiting for ${what}`);
    await tick();
  }
}

async function runSpeakerParallelTests() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wst-speaker-parallel-'));
  const temp = path.join(root, 'temp');
  fs.mkdirSync(temp);
  const input = path.join(root, 'movie.mp4');
  fs.writeFileSync(input, 'video');
  const electronPath = require.resolve('electron');
  require(electronPath);
  const originals = {
    electron: require.cache[electronPath].exports,
    diarization: require.cache[DIARIZATION],
    spawn: childProcess.spawn,
    execFileSync: childProcess.execFileSync,
    kill: process.kill,
    log: console.log,
    warn: console.warn,
    error: console.error,
  };
  const unhandled = [];
  const onUnhandled = (error) => unhandled.push(error);
  process.on('unhandledRejection', onUnhandled);

  let children = [];
  let nextPid = 900000001; // never a real process
  const kindOf = (file) =>
    /diarization/.test(file) ? 'speaker' : /whisper-cli/.test(file) ? 'whisper' : path.basename(file, '.exe');
  const spawn = (file, args) => {
    const proc = Object.assign(new EventEmitter(), {
      pid: nextPid++,
      killed: false,
      stdout: new PassThrough(),
      stderr: new PassThrough(),
      kill() {
        child.end(null);
        return (proc.killed = true);
      },
    });
    const child = {
      kind: kindOf(file),
      args,
      proc,
      alive: true,
      // The engine exits: the output it wrote first, then its close event.
      end(code, output = '') {
        if (!child.alive) return;
        child.alive = false;
        if (output) proc.stdout.write(output);
        setImmediate(() => proc.emit('close', code, code === null ? 'SIGKILL' : null));
      },
    };
    children.push(child);
    return proc;
  };
  const killPid = (pid) => {
    const child = children.find((c) => c.proc.pid === Number(pid));
    assert.ok(child, `only the app's own processes are killed (${pid})`);
    child.proc.kill();
  };

  try {
    childProcess.spawn = spawn;
    childProcess.execFileSync = (_file, args) => killPid(args[args.indexOf('/PID') + 1]);
    process.kill = (pid, signal) => (pid >= 900000001 ? killPid(pid) : originals.kill.call(process, pid, signal));
    console.log = console.warn = console.error = () => {};
    require.cache[electronPath].exports = { app: { getPath: () => root, isPackaged: false } };
    delete require.cache[DIARIZATION];
    const speaker = require(DIARIZATION);
    speaker.isSpeakerDiarizationSupported = () => true;

    const service = new Module(SERVICE, module);
    service.filename = SERVICE;
    service.paths = module.paths;
    service._compile(
      `${fs.readFileSync(SERVICE, 'utf8').replace(/^const (\{[^}]+\} = require\('\.\/(gpu-devices|native-paths)'\))/gm, 'let $1')}\nmodule.exports.testEval = (code, value) => eval(code);`,
      SERVICE
    );
    const app = service.exports;
    const set = (name, value) => app.testEval(`${name} = value`, value);

    const sent = [];
    set('sendToRenderer', (channel, text) => channel === 'output-update' && sent.push(text));
    set('prepareAsciiUserDataDir', async () => {});
    set('getSpeakerDiarizationDirs', () => ({ engineDir: root, modelDir: root }));
    set('getSafeTempDir', () => temp);
    set('getGgmlModelPath', () => input);
    set('getGpuInfo', () => ({ available: false }));
    set('isVulkanAvailable', () => true);
    set('resolveDevice', (device) => device);
    set('awaitJobDownload', async () => path.join(root, 'engine.exe'));
    set('isCudaAvailable', () => true);
    set('physicalCoreCount', async () => 4);
    let wavs = 0;
    set('convertToWav', async () => {
      const wavPath = path.join(temp, `whisper_${++wavs}.wav`);
      fs.writeFileSync(wavPath, 'wav');
      return { wavPath, usingSafeTemp: true, reused: false };
    });
    let durationSec = 60;
    set('getMediaDuration', async () => durationSec);
    let splits = 0;
    set('splitAudioToSegments', async () => {
      splits++;
      return [0, 1800].map((startTime, i) => {
        const segmentPath = path.join(temp, `segment_${splits}_${i}.wav`);
        fs.writeFileSync(segmentPath, 'wav');
        return { path: segmentPath, startTime, isOriginal: false };
      });
    });

    const of = (kind) => children.filter((c) => c.kind === kind);
    const alive = () => children.filter((c) => c.alive).map((c) => c.kind);
    const wavFiles = () => fs.readdirSync(temp).filter((name) => name.endsWith('.wav'));
    const out = path.join(root, 'out.srt');
    let installed = async () => true;
    speaker.isSpeakerDiarizationInstalled = () => installed();
    const start = (device, model = 'tiny') => {
      children = [];
      sent.length = 0;
      durationSec = 60;
      installed = async () => true;
      fs.rmSync(out, { force: true });
      app.resetStop();
      app.configureExtraction({ speakerDashes: true, device });
      let timer;
      const late = new Promise((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error('the job did not end')), 10000);
      });
      const job = Promise.race([app.extractSingleFile(input, model, 'en', device, out), late]).finally(() =>
        clearTimeout(timer)
      );
      job.catch(() => {}); // each case asserts the result itself
      return job;
    };
    const both = () => until(() => of('whisper').length === 1 && of('speaker').length === 1, 'both engines');
    // The fake whisper-cli writes its SRT where -of says and exits.
    const finishWhisper = (child, code = 0) => {
      if (code === 0) fs.writeFileSync(`${child.args[child.args.indexOf('-of') + 1]}.srt`, TRANSCRIPT);
      child.end(code);
    };
    const assertClean = (what) => {
      assert.deepStrictEqual(alive(), [], `${what}: no process is left`);
      assert.deepStrictEqual(wavFiles(), [], `${what}: no WAV is left`);
      assert.strictEqual(app.testEval('speakerRun'), null, `${what}: nothing carries over to the next file`);
      assert.strictEqual(app.testEval('speakerProcessIds.size + childProcessIds.size'), 0, `${what}: nothing tracked`);
    };
    const settled = async (job) => {
      let done = false;
      job.then(
        () => (done = true),
        () => (done = true)
      );
      for (let i = 0; i < 6; i++) await tick();
      return done;
    };

    // CPU: the order of before. Its result is what the parallel runs must equal.
    let job = start('cpu');
    await until(() => of('whisper').length === 1, 'whisper');
    assert.strictEqual(await settled(job), false);
    assert.strictEqual(of('speaker').length, 0, 'on the CPU detection waits for the transcription');
    finishWhisper(of('whisper')[0]);
    await until(() => of('speaker').length === 1, 'the detection');
    of('speaker')[0].end(0, TURNS);
    await job;
    const sequential = fs.readFileSync(out, 'utf8');
    assert.match(sequential, /\n-second\n/, 'the fixture has a speaker change');
    assertClean('CPU');

    // GPU, the transcription ends first: its clean-up leaves the detection and the WAV alone.
    for (const device of ['cuda', 'vulkan']) {
      job = start(device);
      await both();
      assert.deepStrictEqual(alive().sort(), ['speaker', 'whisper'], 'both run at the same time');
      finishWhisper(of('whisper')[0]);
      assert.strictEqual(await settled(job), false, 'the job waits for the detection');
      assert.deepStrictEqual(alive(), ['speaker'], 'a normal end of the transcription leaves the detection running');
      assert.ok(fs.existsSync(of('speaker')[0].args.at(-1)), 'the WAV stays while the detection reads it');
      of('speaker')[0].end(0, TURNS);
      await job;
      assert.strictEqual(fs.readFileSync(out, 'utf8'), sequential, `${device}: same marks as one after the other`);
      assertClean(device);
    }

    // The detection ends first. The transcriber stays the current process all along (Stop, clean-up).
    job = start('cuda');
    await both();
    assert.strictEqual(app.testEval('currentProcess'), of('whisper')[0].proc);
    of('speaker')[0].end(0, TURNS);
    await until(() => sent.some((line) => /detection finished/.test(line)), 'the detection result');
    assert.strictEqual(app.testEval('currentProcess'), of('whisper')[0].proc);
    finishWhisper(of('whisper')[0]);
    await job;
    assert.strictEqual(fs.readFileSync(out, 'utf8'), sequential);
    assertClean('detection first');

    // Stop during the overlap ends both; the next file starts its own detection.
    job = start('cuda');
    await both();
    app.stop();
    await assert.rejects(job, /Stopped by user/);
    assertClean('Stop');
    assert.ok(!sent.some((line) => line.includes('[Warning]')), 'Stop is not reported as a failure');
    // Stop while only the detection still runs.
    job = start('cuda');
    await both();
    finishWhisper(of('whisper')[0]);
    assert.strictEqual(await settled(job), false);
    app.stop();
    await assert.rejects(job, /Stopped by user/);
    assert.ok(!fs.existsSync(out), 'a stopped job writes no subtitles');
    assertClean('Stop during the rest of the detection');

    // Stop during the hash check before the detection starts: the job does not end before the check has seen the Stop,
    // so a new Start (which clears the flag) can never let the old detection run.
    let finishCheck;
    job = start('cuda');
    installed = () => new Promise((resolve) => (finishCheck = resolve));
    await until(() => finishCheck && of('whisper').length === 1, 'the hash check');
    app.stop();
    assert.strictEqual(await settled(job), false, 'the job waits for the check');
    finishCheck(true);
    await assert.rejects(job, /Stopped by user/);
    assert.strictEqual(of('speaker').length, 0, 'the detection never starts');
    assertClean('Stop during the hash check');

    // The transcription fails for good (exit 1: the file itself): the detection ends with it, without a word.
    job = start('cuda');
    await both();
    finishWhisper(of('whisper')[0], 1);
    await assert.rejects(job, /Whisper processing failed/);
    assert.ok(of('speaker')[0].proc.killed, 'the detection of a failed file is killed');
    assert.ok(!sent.some((line) => /Speaker change.*(failed|skipped)/.test(line)), sent.join(''));
    assertClean('failed transcription');

    // CUDA fails, Vulkan fails, the CPU finishes: one detection for all, and its WAV stays until the end.
    job = start('cuda');
    await both();
    finishWhisper(of('whisper')[0], 3221226505);
    await until(() => of('whisper').length === 2, 'the Vulkan run');
    assert.deepStrictEqual(alive().sort(), ['speaker', 'whisper'], 'the detection runs on through the fallback');
    assert.ok(fs.existsSync(of('speaker')[0].args.at(-1)), 'the first WAV stays while the detection reads it');
    finishWhisper(of('whisper')[1], 3221226505);
    await until(() => of('whisper').length === 3, 'the CPU run');
    of('speaker')[0].end(0, TURNS);
    finishWhisper(of('whisper')[2]);
    await job;
    assert.strictEqual(of('speaker').length, 1, 'the same audio is not searched twice');
    assert.strictEqual(fs.readFileSync(out, 'utf8'), sequential);
    assertClean('device fallback');

    // The detection fails, before and after the end of the transcription, or cannot even start: only the marks are lost.
    for (const [what, fail] of [
      ['fails early', () => of('speaker')[0].end(3)],
      ['fails late', () => finishWhisper(of('whisper')[0])],
    ]) {
      job = start('cuda');
      await both();
      fail();
      await settled(job);
      if (what === 'fails early') finishWhisper(of('whisper')[0]);
      else of('speaker')[0].end(3);
      await job;
      assert.strictEqual(fs.readFileSync(out, 'utf8'), TRANSCRIPT, `${what}: subtitles without marks`);
      assert.strictEqual(sent.filter((line) => /saving subtitles without '-' marks/.test(line)).length, 1);
      assertClean(what);
    }
    job = start('cuda');
    installed = async () => Promise.reject(new Error('EPERM'));
    await until(() => sent.some((line) => /without '-' marks \(EPERM\)/.test(line)), 'the warning');
    finishWhisper(of('whisper')[0]);
    await job;
    assert.strictEqual(fs.readFileSync(out, 'utf8'), TRANSCRIPT);
    assertClean('detection that cannot start');

    // Over 31 minutes: the parts are searched one after the other while the parts are transcribed.
    const long = async (device) => {
      const started = start(device);
      durationSec = 3600;
      await until(() => of('whisper').length === 1, 'part 1');
      return started;
    };
    const longCpu = long('cpu');
    await tick();
    for (const i of [0, 1]) {
      await until(() => of('whisper').length === i + 1, `part ${i + 1}`);
      finishWhisper(of('whisper')[i]);
      await until(() => of('speaker').length === i + 1, `detection ${i + 1}`);
      assert.strictEqual(of('whisper').length, i + 1, 'on the CPU the next part waits for the detection');
      of('speaker')[i].end(0, TURNS);
    }
    await longCpu;
    const longSequential = fs.readFileSync(out, 'utf8');
    assert.strictEqual((longSequential.match(/\n-/g) || []).length, 3, longSequential);
    assertClean('long, CPU');

    let done = long('vulkan');
    await both();
    finishWhisper(of('whisper')[0]);
    await until(() => of('whisper').length === 2, 'part 2');
    assert.deepStrictEqual(alive().sort(), ['speaker', 'whisper'], 'part 2 does not wait for the detection of part 1');
    of('speaker')[0].end(0, TURNS);
    await until(() => of('speaker').length === 2, 'detection 2');
    finishWhisper(of('whisper')[1]);
    assert.strictEqual(await settled(done), false);
    assert.ok(fs.existsSync(of('speaker')[1].args.at(-1)), 'part 2 stays while the detection reads it');
    of('speaker')[1].end(0, TURNS);
    await done;
    assert.strictEqual(fs.readFileSync(out, 'utf8'), longSequential);
    assertClean('long, GPU');

    done = long('vulkan');
    await both();
    app.stop();
    await assert.rejects(done, /Stopped by user/);
    assert.strictEqual(of('speaker').length, 1, 'no detection of the next part after Stop');
    assertClean('long, Stop');

    // A part fails once: only that part is transcribed again, next to the detection that is already running.
    done = long('vulkan');
    await both();
    finishWhisper(of('whisper')[0], 1);
    await until(() => of('whisper').length === 2, 'the second try of part 1');
    finishWhisper(of('whisper')[1]);
    of('speaker')[0].end(0, TURNS);
    await until(() => of('whisper').length === 3 && of('speaker').length === 2, 'part 2');
    finishWhisper(of('whisper')[2]);
    of('speaker')[1].end(0, TURNS);
    await done;
    assert.strictEqual(of('speaker').length, 2, 'each part is searched once');
    assert.strictEqual(fs.readFileSync(out, 'utf8'), longSequential);
    assertClean('long, part failed once');

    // Part 2 fails twice on the GPU: the CPU transcribes part 2 only, and the detection runs on.
    done = long('vulkan');
    await both();
    finishWhisper(of('whisper')[0]);
    for (const n of [2, 3]) {
      await until(() => of('whisper').length === n, `whisper ${n}`);
      finishWhisper(of('whisper')[n - 1], 3221226505);
    }
    await until(() => of('whisper').length === 4, 'part 2 on the CPU');
    of('speaker')[0].end(0, TURNS);
    await until(() => of('speaker').length === 2, 'detection 2');
    of('speaker')[1].end(0, TURNS);
    finishWhisper(of('whisper')[3]);
    await done;
    assert.strictEqual(of('whisper').length, 4, 'part 1 is not transcribed again');
    assert.strictEqual(of('speaker').length, 2, 'each part is searched once');
    assert.strictEqual(fs.readFileSync(out, 'utf8'), longSequential);
    assertClean('long, part 2 on the next device');

    // The other two engines: next to a GPU run, after a CPU run, once over a GPU -> CPU fallback.
    const engines = {
      'cohere-2': (child) => {
        const words = [
          ['first', 0],
          ['second', 1000],
          ['third', 2000],
        ].map(([text, from]) => ({ text, offsets: { from, to: from + 1000 } }));
        fs.writeFileSync(`${child.args[child.args.indexOf('-of') + 1]}.json`, JSON.stringify({ transcription: words }));
        child.end(0);
      },
      'large-v2-sync': (child) => {
        const dir = child.args[child.args.findIndex((arg) => /^(--output_dir|-o)$/.test(arg)) + 1];
        const wav = child.args.find((arg) => arg.endsWith('.wav'));
        fs.writeFileSync(path.join(dir, `${path.basename(wav, '.wav')}.srt`), TRANSCRIPT);
        child.end(0);
      },
    };
    for (const [model, finish] of Object.entries(engines)) {
      const engine = () => of('engine').at(-1);
      job = start('cpu', model);
      await until(engine, model);
      assert.strictEqual(await settled(job), false);
      assert.strictEqual(of('speaker').length, 0, `${model}: on the CPU detection waits`);
      finish(engine());
      await until(() => of('speaker').length === 1, 'the detection');
      of('speaker')[0].end(0, TURNS);
      await job;
      const expected = fs.readFileSync(out, 'utf8');
      assertClean(`${model}, CPU`);

      job = start('auto', model);
      await until(() => engine() && of('speaker').length === 1, 'both engines');
      while (of('engine').length < (model === 'cohere-2' ? 2 : 3)) {
        const count = of('engine').length;
        engine().end(1);
        await until(() => of('engine').length > count, 'the next attempt');
      }
      assert.deepStrictEqual(alive().sort(), ['engine', 'speaker']);
      finish(engine());
      assert.strictEqual(await settled(job), false);
      of('speaker')[0].end(0, TURNS);
      await job;
      assert.strictEqual(of('speaker').length, 1, `${model}: searched once`);
      assert.strictEqual(fs.readFileSync(out, 'utf8'), expected);
      assertClean(`${model}, GPU to CPU`);

      job = start('auto', model);
      await until(() => engine() && of('speaker').length === 1, 'both engines');
      app.stop();
      await assert.rejects(job, /Stopped by user/);
      assertClean(`${model}, Stop`);
    }

    await tick();
    assert.deepStrictEqual(unhandled, [], 'no unhandled rejection');
  } finally {
    process.off('unhandledRejection', onUnhandled);
    childProcess.spawn = originals.spawn;
    childProcess.execFileSync = originals.execFileSync;
    process.kill = originals.kill;
    Object.assign(console, { log: originals.log, warn: originals.warn, error: originals.error });
    require.cache[electronPath].exports = originals.electron;
    if (originals.diarization) require.cache[DIARIZATION] = originals.diarization;
    else delete require.cache[DIARIZATION];
    fs.rmSync(root, { recursive: true, force: true });
  }
  console.log(
    '[SpeakerParallel] detection next to a GPU run: end, Stop, failure, fallback, long files, same marks (ok)'
  );
}

module.exports = runSpeakerParallelTests;

if (require.main === module) {
  runSpeakerParallelTests().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}

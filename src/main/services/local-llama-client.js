'use strict';

// Main-process side of local-llama-host.js. Every node-llama-cpp call runs in an Electron utility process: a GPU
// backend loaded into the main process made its later child process starts (ffmpeg, whisper) block the whole window
// for seconds, and model loading itself paused the window for up to a second.

const path = require('path');

function forkLlamaHost() {
  const { app, utilityProcess } = require('electron');
  // The current environment, so the GPU picked in the settings (CUDA_VISIBLE_DEVICES) applies; start() restarts the
  // host when that choice changes.
  const child = utilityProcess.fork(path.join(__dirname, 'local-llama-host.js'), [], {
    serviceName: 'Cueaxis local translation',
    env: { ...process.env, WST_USER_DATA: app.getPath('userData') },
    stdio: 'pipe',
  });
  // The host's [Local] lines join main's console; the default stdio shows nothing on Windows.
  for (const [stream, write] of [
    [child.stdout, console.log],
    [child.stderr, console.error],
  ]) {
    stream.setEncoding('utf8');
    stream.on('data', (text) => write(text.trimEnd()));
  }
  return child;
}

// node-llama-cpp tests a GPU binary in a child process before loading it. A utility process cannot start one, so the
// host asks main to (local-llama-host.js), the way node-llama-cpp itself does when it runs in main.
function forkBindingTest(modulePath, env) {
  const resolved = path.resolve(modulePath);
  if (path.basename(resolved) !== 'testBindingBinary.js' || !resolved.includes(`${path.sep}node-llama-cpp${path.sep}`))
    throw new Error(`Refused to start ${modulePath} for the local translation process`);
  return require('electron').utilityProcess.fork(modulePath, [], { env });
}

// Errors cross the process boundary as plain objects; own fields such as cueTimeout are kept.
function serializeError(error) {
  return { ...error, message: String(error?.message ?? error) };
}

function reviveError(data) {
  return Object.assign(new Error(data.message), data);
}

// One host process at a time, started on first use. When it dies, its open requests fail with LOCAL_MODEL_LOAD
// (shown as "the model could not be loaded"), or LOCAL_MODEL_CRASH when it crashed after the model ran, and the next
// request starts a new one.
// abortKillMs: a prompt stalled in the GPU driver does not see Stop, so a host whose batch has not settled this long
// after Stop is ended; otherwise the stopped job, and every job queued behind it, would wait for that prompt.
function createLlamaHostClient({
  fork = forkLlamaHost,
  forkTest = forkBindingTest,
  onNotify,
  packActive,
  verifiedFiles = () => [],
  abortKillMs = 10000,
}) {
  let host = null;
  let nextId = 0;
  // Models whose host crashed while translating on the GPU: they run on the CPU from then on, as the host does itself
  // after a failed GPU load, instead of crashing again at every retry. The value says whether the user was told.
  const gpuCrashedModels = new Map();
  // Models whose host crashed while several sequences were open: one at a time on the GPU is tried before the CPU.
  const parallelCrashedModels = new Set();
  let parallelCount = 1; // the last parallel run since takeParallelCount(); 1 if it had to step down
  const gpuEnv = () => `${process.env.CUDA_VISIBLE_DEVICES}|${process.env.CUDA_DEVICE_ORDER}`;

  function start() {
    // The host keeps the environment it started with: after a different GPU is picked, the next request gets a new
    // host, once nothing runs in the old one.
    if (host && host.gpuEnv !== gpuEnv() && !host.pending.size && !host.openBatches) {
      host.process.kill();
      host = null;
    }
    if (host) return host;
    const current = {
      process: fork(),
      pending: new Map(),
      exitError: null,
      bindingTests: new Map(),
      gpuEnv: gpuEnv(),
      openBatches: 0,
      gpuBatchModels: [], // the model of each open batch that runs on the GPU
      abortTimer: null,
      endedAfterStop: false,
    };
    current.process.on('message', (message) => {
      if (message.type === 'notify') {
        // The run-info line (local-translator.js translateLocalBatch) comes once the model is loaded and translating.
        if (/\bmodel=\S+, backend=/.test(message.message)) current.modelRan = true;
        return onNotify(message.message);
      }
      if (message.type === 'sequences') {
        current.sequences = message.count;
        parallelCount = message.count;
        return;
      }
      if (message.value?.item) current.modelRan = true;
      if (message.type === 'binding-test') return relayBindingTest(current, message);
      const request = current.pending.get(message.id);
      if (!request) return;
      current.pending.delete(message.id);
      if (message.error) request.reject(reviveError(message.error));
      else request.resolve(message.value);
    });
    current.process.on('exit', (code) => {
      // A crash exit code (an NTSTATUS such as 0xC0000409, or negative) after the model ran: the model file loaded fine,
      // it is the run on this PC that failed, so downloading it again would not help.
      const crashed = current.modelRan && !current.endedAfterStop && (code >= 0x80000000 || code < 0);
      current.exitError = new Error(
        crashed
          ? `LOCAL_MODEL_CRASH: the local translation process stopped while translating (exit code ${code})`
          : `LOCAL_MODEL_LOAD: the local translation process stopped unexpectedly (exit code ${code})`
      );
      if (host === current) host = null;
      clearTimeout(current.abortTimer);
      if (!current.endedAfterStop) {
        for (const modelId of current.gpuBatchModels) {
          if (gpuCrashedModels.has(modelId)) continue;
          if (current.sequences > 1 && !parallelCrashedModels.has(modelId)) {
            parallelCrashedModels.add(modelId);
            parallelCount = 1;
            console.warn(
              `[Local] the translation process stopped with ${current.sequences} sequences (exit code ${code}): ${modelId} runs one at a time`
            );
            continue;
          }
          gpuCrashedModels.set(modelId, false);
          console.warn(
            `[Local] the translation process stopped on the GPU (exit code ${code}): ${modelId} uses the CPU`
          );
        }
      }
      for (const request of current.pending.values()) request.reject(current.exitError);
      current.pending.clear();
      for (const test of current.bindingTests.values()) test.kill();
    });
    host = current;
    return current;
  }

  function relayBindingTest(current, { key, op, modulePath, env, message }) {
    if (op === 'send') return current.bindingTests.get(key)?.postMessage(message);
    if (op === 'kill') return current.bindingTests.get(key)?.kill();
    const test = forkTest(modulePath, env);
    current.bindingTests.set(key, test);
    const reply = (fields) =>
      current.exitError || current.process.postMessage({ type: 'binding-test', key, ...fields });
    test.on('message', (testMessage) => reply({ message: testMessage }));
    test.on('exit', (code) => {
      current.bindingTests.delete(key);
      reply({ exitCode: code });
    });
  }

  function send(target, op, fields = {}) {
    if (target.exitError) return Promise.reject(target.exitError);
    const id = ++nextId;
    return new Promise((resolve, reject) => {
      target.pending.set(id, { resolve, reject });
      // The CUDA pack state and the model files main already hashed (downloads) live in main; every request carries them.
      target.process.postMessage({ id, op, packActive: packActive(), verified: verifiedFiles(), ...fields });
    });
  }

  // A crash with several sequences open does not end the job: a new host goes on from the first line without a result,
  // one at a time on the same GPU. A crash there ends it, and the next job runs on the CPU.
  async function* translateLocalBatch(args, signal = null) {
    const [texts, , , modelId] = args;
    const mayStepDown = !parallelCrashedModels.has(modelId);
    let done = 0;
    try {
      for await (const item of runBatch(args, signal)) {
        done = item.index + 1;
        yield item;
      }
    } catch (error) {
      if (!mayStepDown || !parallelCrashedModels.has(modelId) || signal?.aborted || done >= texts.length) throw error;
      onNotify('로컬 번역: 병렬 실행 준비에 실패해 같은 GPU에서 하나씩 번역으로 다시 시도합니다');
      for await (const item of runBatch([texts.slice(done), ...args.slice(1)], signal))
        yield { ...item, index: item.index + done };
    }
  }

  // Pull-based like the in-process generator: the host translates the next window only when asked, so an early
  // return() leaves no work running and releases the translate lock before the next job or unload.
  async function* runBatch(args, signal) {
    const target = start();
    const [texts, targetLang, device, modelId, ...rest] = args;
    if (device !== 'cpu' && gpuCrashedModels.has(modelId)) {
      args = [texts, targetLang, 'cpu', modelId, ...rest];
      if (!gpuCrashedModels.get(modelId)) {
        gpuCrashedModels.set(modelId, true);
        onNotify('로컬 번역: GPU를 사용할 수 없어 CPU로 진행합니다 (the GPU run of this model stopped unexpectedly)');
      }
    }
    if (parallelCrashedModels.has(modelId)) args = [...args.slice(0, 4), 1, ...args.slice(5)];
    const gpuModel = args[2] !== 'cpu' && typeof modelId === 'string' ? modelId : null;
    target.openBatches++;
    target.modelRan = false; // this batch may load another model first
    target.sequences = 1;
    if (gpuModel) target.gpuBatchModels.push(gpuModel);
    let batch = null;
    let done = false;
    try {
      batch = await send(target, 'batch', { args });
      for (;;) {
        // The host only stops a batch that is running, so a cancel before the next pull is checked here.
        signal?.throwIfAborted();
        done = true; // When next fails or ends, the host has already dropped the batch.
        const result = await send(target, 'next', { batch });
        if (result.done) return;
        done = false;
        yield result.item.error ? { ...result.item, error: reviveError(result.item.error) } : result.item;
      }
    } finally {
      target.openBatches--;
      if (gpuModel) target.gpuBatchModels.splice(target.gpuBatchModels.indexOf(gpuModel), 1);
      if (!target.openBatches) {
        clearTimeout(target.abortTimer);
        target.abortTimer = null;
      }
      if (!done && batch !== null) await send(target, 'return', { batch }).catch(() => {});
    }
  }

  function abortTranslation() {
    if (!host) return null;
    const target = host;
    if (target.openBatches && !target.abortTimer) {
      target.abortTimer = setTimeout(() => {
        if (!target.openBatches || target.exitError) return;
        console.warn(`[Local] the translation did not stop within ${abortKillMs} ms: ending the translation process`);
        target.endedAfterStop = true;
        target.process.kill();
      }, abortKillMs);
      target.abortTimer.unref?.();
    }
    return send(target, 'abort').catch(() => {});
  }

  return {
    translateLocalBatch,
    call: (name, ...args) => send(start(), 'call', { name, args }),
    // Nothing to unload or abort while no host runs; these never start one. An explicit unload (the model was deleted)
    // also lets a model that crashed on the GPU try it again, as the host's own unload does.
    unloadModel: () => {
      gpuCrashedModels.clear();
      parallelCrashedModels.clear();
      return host ? send(host, 'call', { name: 'unloadModel', args: [] }) : Promise.resolve();
    },
    abortTranslation,
    takeParallelCount: () => {
      const count = parallelCount;
      parallelCount = 1;
      return count;
    },
  };
}

module.exports = { createLlamaHostClient, forkBindingTest, serializeError, reviveError };

'use strict';

const fs = require('fs');
const path = require('path');
const { randomUUID } = require('crypto');

// Gives a new file the permissions of the file it is about to replace. Windows has no such modes (its files take the
// folder's rights), and some drives refuse the change: the new file is then saved with the usual permissions.
function keepFileMode(existing, replacement) {
  if (process.platform === 'win32') return;
  try {
    fs.chmodSync(replacement, fs.statSync(existing).mode & 0o777);
  } catch (_error) {
    /* nothing to replace, or a drive without permissions */
  }
}

// A failed write never truncates the previous file. Temporary files stay on the same volume.
// Settings and keys are readable by their owner only. A subtitle gets the user's normal permissions, so a media server
// running as another user can read it, and replacing one keeps the permissions it had.
function writeFileAtomic(destination, data, policy = 'overwrite', { subtitle = false } = {}) {
  if (!['overwrite', 'rename', 'skip'].includes(policy)) throw new Error('Invalid output policy');
  const temporary = path.join(path.dirname(destination), `.wst-${randomUUID()}.tmp`);
  try {
    fs.writeFileSync(temporary, data, { flag: 'wx', mode: subtitle ? 0o666 : 0o600 });
    if (policy === 'overwrite') {
      if (subtitle) keepFileMode(destination, temporary);
      fs.renameSync(temporary, destination);
      return destination;
    }
    const extension = path.extname(destination);
    const base = destination.slice(0, destination.length - extension.length);
    // COPYFILE_EXCL also protects against another app creating the destination after the check.
    for (let index = 0; ; index++) {
      const candidate = index ? `${base} (${index})${extension}` : destination;
      try {
        fs.copyFileSync(temporary, candidate, fs.constants.COPYFILE_EXCL);
        return candidate;
      } catch (error) {
        if (error.code !== 'EEXIST') throw error;
        if (policy === 'skip') return null;
      }
    }
  } finally {
    fs.rmSync(temporary, { force: true });
  }
}

function outputDestination(input, options = {}, suffix = '') {
  const directory = options.directory || path.dirname(input);
  // A chosen output folder that is gone is its own error; without one, a missing folder means the input is gone too.
  if (options.directory && !fs.existsSync(options.directory)) throw new Error('Output directory not found');
  if (typeof directory !== 'string' || !path.isAbsolute(directory) || !fs.statSync(directory).isDirectory()) {
    throw new Error('Invalid output directory');
  }
  const policy = options.policy || 'rename';
  if (!['rename', 'skip', 'overwrite'].includes(policy)) throw new Error('Invalid output policy');
  const name = path.basename(input, path.extname(input));
  return { path: path.join(directory, `${name}${suffix}.srt`), policy };
}

// Outputs written in the current batch (the renderer's queue, its batchId, which Stop, Retry and Start keep) and the
// input each belongs to. Two inputs with one name (clip.mp4 and clip.mp3, or S01/E01.mkv and S02/E01.mkv into one
// output folder) never write the same file: the later input gets the rename treatment (name (1).srt) whatever the
// policy; the first keeps the policy.
const batchOutputs = { id: undefined, owners: new Map() };
const batchOutputKey = (filePath) => path.resolve(filePath).toLowerCase();

function batchOutputOwners(batchId) {
  if (batchId !== batchOutputs.id) {
    batchOutputs.id = batchId;
    batchOutputs.owners.clear();
  }
  return batchOutputs.owners;
}

// The input that claimed filePath in this batch; undefined when none did or there is no batch id.
function batchOutputOwner(batchId, filePath) {
  return batchId == null ? undefined : batchOutputOwners(batchId).get(batchOutputKey(filePath));
}

// The policy owner writes filePath with: 'rename' when another input of the batch already claimed that path.
function batchPolicy(batchId, owner, filePath, policy) {
  const claimedBy = batchOutputOwner(batchId, filePath);
  return claimedBy !== undefined && claimedBy !== owner ? 'rename' : policy;
}

function claimBatchOutput(batchId, owner, filePath) {
  if (batchId != null && filePath) batchOutputOwners(batchId).set(batchOutputKey(filePath), owner);
}

// A claim lasts while its input is in the queue (inputs, the paths of the queue's rows): removing a row or clearing
// the queue frees the names it claimed.
function releaseBatchOutputs(batchId, inputs) {
  if (batchId == null || !Array.isArray(inputs)) return;
  const queued = new Set(inputs.filter((input) => typeof input === 'string').map(batchOutputKey));
  const owners = batchOutputOwners(batchId);
  for (const [key, owner] of owners) if (!queued.has(batchOutputKey(owner))) owners.delete(key);
}

function isCompleteWavFile(wavPath, fileSize) {
  if (fileSize < 44) return false;
  const header = Buffer.alloc(64);
  const fd = fs.openSync(wavPath, 'r');
  let bytesRead;
  try {
    bytesRead = fs.readSync(fd, header, 0, header.length, 0);
  } finally {
    fs.closeSync(fd);
  }
  if (bytesRead < 12 || header.toString('latin1', 8, 12) !== 'WAVE') return false;

  const container = header.toString('latin1', 0, 4);
  if (container === 'RIFF') {
    return header.readUInt32LE(4) === fileSize - 8;
  }
  if (container === 'RF64') {
    return (
      bytesRead >= 48 &&
      header.toString('latin1', 12, 16) === 'ds64' &&
      header.readUInt32LE(16) >= 28 &&
      header.readBigUInt64LE(20) === BigInt(fileSize - 8)
    );
  }
  return false;
}

module.exports = {
  batchOutputOwner,
  batchPolicy,
  claimBatchOutput,
  isCompleteWavFile,
  keepFileMode,
  writeFileAtomic,
  outputDestination,
  releaseBatchOutputs,
};

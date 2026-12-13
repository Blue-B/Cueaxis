'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { writeFileAtomic } = require('./file-safety');

let electronApp = null;
let electronSafeStorage = null;
try {
  const electronModule = require('electron');
  electronApp = electronModule.app || null;
  electronSafeStorage = electronModule.safeStorage || null;
} catch (error) {
  console.log('[Translator] Running without Electron app context:', error.message);
}

// Compatibility fallback used by previous releases when safeStorage is unavailable.
// Do not change this key or byte format: existing translation-config-encrypted.json files depend on it.
const ENCRYPTION_KEY = 'whisper-sub-translate-secure-key-2024-32bytes!!';
const ENCRYPTION_ALGORITHM = 'aes-256-cbc';

function safeStorageAvailable() {
  try {
    return !!(
      electronSafeStorage &&
      typeof electronSafeStorage.isEncryptionAvailable === 'function' &&
      electronSafeStorage.isEncryptionAvailable()
    );
  } catch (_error) {
    return false;
  }
}

// Linux without a keyring: safeStorage still "encrypts", but with a built-in password (the basic_text backend), which
// is no better than the hardcoded fallback key. Saved keys then get the same insecure warning.
function safeStorageIsPlainText() {
  try {
    return (
      typeof electronSafeStorage?.getSelectedStorageBackend === 'function' &&
      electronSafeStorage.getSelectedStorageBackend() === 'basic_text'
    );
  } catch (_error) {
    return false;
  }
}

function resolveConfigPath(filename, failureMessage) {
  try {
    if (electronApp && electronApp.getPath) {
      return path.join(electronApp.getPath('userData'), filename);
    }
  } catch (error) {
    console.log(failureMessage, error.message);
  }
  return path.resolve(__dirname, '../../..', filename);
}

function getSafeStorageConfigPath() {
  return resolveConfigPath('translation-config-safe.json', '[Config] Failed to get safeStorage config path:');
}

function getConfigPath() {
  return resolveConfigPath('translation-config.json', '[Config] Failed to get user data path:');
}

function getEncryptedConfigPath() {
  return resolveConfigPath('translation-config-encrypted.json', '[Config] Failed to get encrypted config path:');
}

function safeStorageEncryptJson(jsonText) {
  if (!safeStorageAvailable()) return null;
  try {
    return electronSafeStorage.encryptString(jsonText).toString('base64');
  } catch (error) {
    console.error('[safeStorage] encrypt failed:', error.message);
    return null;
  }
}

function safeStorageDecryptJson(base64Text) {
  if (!safeStorageAvailable()) return null;
  try {
    return electronSafeStorage.decryptString(Buffer.from(base64Text, 'base64'));
  } catch (error) {
    console.error('[safeStorage] decrypt failed:', error.message);
    return null;
  }
}

function encryptData(text) {
  try {
    const key = crypto.createHash('sha256').update(ENCRYPTION_KEY).digest();
    const iv = crypto.randomBytes(16);
    const cipher = crypto.createCipheriv(ENCRYPTION_ALGORITHM, key, iv);
    let encrypted = cipher.update(text, 'utf8', 'hex');
    encrypted += cipher.final('hex');
    return iv.toString('hex') + ':' + encrypted;
  } catch (error) {
    console.error('[Encryption] Failed:', error.message);
    return null;
  }
}

function decryptData(encryptedText) {
  try {
    const key = crypto.createHash('sha256').update(ENCRYPTION_KEY).digest();
    const parts = encryptedText.split(':');
    const decipher = crypto.createDecipheriv(ENCRYPTION_ALGORITHM, key, Buffer.from(parts[0], 'hex'));
    let decrypted = decipher.update(parts[1], 'hex', 'utf8');
    decrypted += decipher.final('utf8');
    return decrypted;
  } catch (error) {
    console.error('[Decryption] Failed:', error.message);
    return null;
  }
}

function migratePlaintextConfig() {
  const configPath = getConfigPath();
  const encryptedConfigPath = getEncryptedConfigPath();

  if (fs.existsSync(configPath) && !fs.existsSync(encryptedConfigPath)) {
    try {
      console.log('[Migration] Found plaintext config, migrating to encrypted storage...');
      const plainConfig = JSON.parse(fs.readFileSync(configPath, 'utf8'));
      const encryptedData = encryptData(JSON.stringify(plainConfig));
      if (encryptedData) {
        writeFileAtomic(encryptedConfigPath, JSON.stringify({ data: encryptedData }));
        console.log('[Migration] Removing plaintext config after successful migration');
        try {
          fs.rmSync(configPath, { force: true });
        } catch (cleanupError) {
          console.warn('[Migration] Failed to remove plaintext config:', cleanupError.message);
        }
        console.log('[Migration] Success! API keys are now stored securely with encryption');
        return true;
      }
    } catch (error) {
      console.error('[Migration] Failed to migrate plaintext config:', error.message);
      return false;
    }
  }
  return false;
}

// Set once saved settings could not be read and were reset on this start (Settings shows a notice).
let settingsReset = false;

// A settings file is judged unreadable only once safeStorage works and the app is ready: before Electron's ready event
// safeStorage is not available on Windows and Linux, and on macOS it answers early but the read is not trusted yet.
function canJudgeUnreadable() {
  return safeStorageAvailable() && electronApp?.isReady?.() !== false;
}

// The unreadable file is kept under a backup name in the same folder, never overwritten.
function keepUnreadableFile(file, stamp = new Date().toISOString().replace(/[:.]/g, '-')) {
  const backup = `${file}.unreadable-${stamp}.bak`;
  fs.renameSync(file, backup);
  console.warn(`[Config] Saved settings could not be read; kept as ${backup}.`);
}

// A settings file that exists but cannot be read once safeStorage works (copied from another PC or Windows account,
// or damaged) is kept under a backup name instead of being overwritten, and the app starts from the defaults with
// anonymous statistics off: the user may have turned them off in the file that could not be read.
function resetUnreadableConfig(files, getDefault) {
  settingsReset = true;
  const reset = { ...getDefault(), usageStats: false };
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  try {
    for (const file of files) keepUnreadableFile(file, stamp);
    console.warn('[Config] Starting from the defaults.');
    const encrypted = safeStorageEncryptJson(JSON.stringify(reset));
    if (encrypted) writeFileAtomic(getSafeStorageConfigPath(), JSON.stringify({ data: encrypted }));
  } catch (error) {
    console.error('[Config] Could not set the unreadable settings aside:', error.message);
  }
  return reset;
}

// Settings in the stored file that hydrate() does not return: written by a newer version. They are kept in the file
// through this version's saves (so going back to an older version and saving once does not erase them), but never
// returned by loadConfig, so they do not reach the renderer.
function unknownKeys(stored, hydrated) {
  if (!stored || typeof stored !== 'object' || Array.isArray(stored)) return {};
  return Object.fromEntries(Object.entries(stored).filter(([key]) => !Object.hasOwn(hydrated, key)));
}

// loadConfig, plus the unknown keys of the file it read (none for the defaults or a reset).
function loadStoredConfig(hydrate, getDefault) {
  let unknown = {};
  const config = loadConfig((stored) => {
    const hydrated = hydrate(stored);
    unknown = unknownKeys(stored, hydrated);
    return hydrated;
  }, getDefault);
  return { config, unknown };
}

function loadConfig(hydrate, getDefault) {
  migratePlaintextConfig();
  const unreadable = [];

  const safePath = getSafeStorageConfigPath();
  let safeUnreadable = false;
  if (safeStorageAvailable() && fs.existsSync(safePath)) {
    try {
      const payload = JSON.parse(fs.readFileSync(safePath, 'utf8'));
      const decrypted = safeStorageDecryptJson(payload.data);
      if (decrypted) return hydrate(JSON.parse(decrypted));
    } catch (error) {
      console.error('[Config] Failed to load safeStorage config:', error.message);
    }
    safeUnreadable = true;
    if (canJudgeUnreadable()) unreadable.push(safePath);
  }

  const encryptedConfigPath = getEncryptedConfigPath();
  try {
    if (fs.existsSync(encryptedConfigPath)) {
      const encryptedFile = JSON.parse(fs.readFileSync(encryptedConfigPath, 'utf8'));
      const decrypted = decryptData(encryptedFile.data);
      if (decrypted) {
        const stored = JSON.parse(decrypted);
        const hydrated = hydrate(stored);
        // A safeStorage file that could not be read is moved aside before the migration writes its name, and left
        // alone while it cannot be judged yet.
        if (safeStorageAvailable() && (!safeUnreadable || canJudgeUnreadable())) {
          try {
            if (safeUnreadable) keepUnreadableFile(safePath);
            const reencrypted = safeStorageEncryptJson(
              JSON.stringify({ ...unknownKeys(stored, hydrated), ...hydrated })
            );
            if (reencrypted) {
              writeFileAtomic(safePath, JSON.stringify({ data: reencrypted }));
              try {
                fs.rmSync(encryptedConfigPath, { force: true });
              } catch (_error) {
                /* noop */
              }
              console.log('[Config] Migrated legacy AES config to safeStorage:', safePath);
            }
          } catch (error) {
            console.warn('[Config] safeStorage migration failed:', error.message);
          }
        }
        return hydrated;
      }
      throw new Error('the file cannot be decrypted');
    }
  } catch (error) {
    console.error('[Config] Failed to load encrypted config:', error.message);
    // Before Electron's ready event nothing is judged unreadable.
    if (canJudgeUnreadable()) unreadable.push(encryptedConfigPath);
  }

  if (unreadable.length) return resetUnreadableConfig(unreadable, getDefault);
  // The reset could not be saved: later reads in this run keep statistics off too.
  return settingsReset ? { ...getDefault(), usageStats: false } : getDefault();
}

function saveConfig(keys, hydrate, getDefault) {
  try {
    const { config: existingConfig, unknown } = loadStoredConfig(hydrate, getDefault);
    // Only settings this version knows are taken from the caller (the renderer); unknown ones stay as in the file.
    const known = hydrate({ ...existingConfig, ...keys });
    const changes = Object.fromEntries(Object.entries(keys || {}).filter(([key]) => Object.hasOwn(known, key)));
    const newConfig = { ...unknown, ...existingConfig, ...changes };
    const json = JSON.stringify(newConfig);

    if (safeStorageAvailable()) {
      const encryptedSafe = safeStorageEncryptJson(json);
      if (encryptedSafe) {
        writeFileAtomic(getSafeStorageConfigPath(), JSON.stringify({ data: encryptedSafe }));
        if (safeStorageIsPlainText()) {
          console.warn('[Security] API keys saved via safeStorage basic_text (no OS keyring): NOT secure');
          return { result: { success: true, insecure: true }, config: loadConfig(hydrate, getDefault) };
        }
        console.log('[Config] API keys saved via Electron safeStorage');
        return { result: true, config: loadConfig(hydrate, getDefault) };
      }
      console.warn('[Config] safeStorage save failed, falling back to legacy AES');
    }

    console.warn(
      '[Security] API keys stored with legacy AES fallback using a HARDCODED key ' +
        '(safeStorage/OS keyring unavailable). Keys are recoverable by anyone with the ' +
        'app source - NOT secure. Use a desktop session with a keyring (e.g. gnome-keyring).'
    );
    const encryptedData = encryptData(json);
    if (!encryptedData) throw new Error('Encryption failed');
    writeFileAtomic(getEncryptedConfigPath(), JSON.stringify({ data: encryptedData }));
    console.warn('[Config] API keys saved via legacy AES fallback (INSECURE - hardcoded key)');
    return { result: { success: true, insecure: true }, config: loadConfig(hydrate, getDefault) };
  } catch (error) {
    console.error('[Config] Failed to save API keys:', error.message);
    return { result: false, config: null };
  }
}

module.exports = { loadConfig, saveConfig, settingsWereReset: () => settingsReset };

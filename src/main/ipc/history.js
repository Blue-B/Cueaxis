const path = require('path');
const fs = require('fs');
const C = require('../../shared/ipc-channels');

function historyFilePath(app) {
  return path.join(app.getPath('userData'), 'history.json');
}

// history.json and the unreadable ones renamed aside.
function historyFiles(app) {
  const file = historyFilePath(app);
  const directory = path.dirname(file);
  const copies = fs.existsSync(directory)
    ? fs.readdirSync(directory).filter((name) => /^history\.json\.unreadable-.+\.bak$/.test(name))
    : [];
  return [file, ...copies.map((name) => path.join(directory, name))].filter((name) => fs.existsSync(name));
}

function registerHistoryHandlers(ipcMain, app) {
  // The file could not be read (damaged, or locked by another program): the window starts with an empty list, so the
  // next save would replace every entry in it.
  let unread = false;

  ipcMain.handle(C.HISTORY_LOAD, () => {
    try {
      unread = false;
      const file = historyFilePath(app);
      if (!fs.existsSync(file)) return { success: true, list: [] };
      const list = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (!Array.isArray(list)) throw new Error('history.json does not hold a list');
      return { success: true, list };
    } catch (error) {
      unread = true;
      return { success: false, error: error.message, list: [] };
    }
  });

  ipcMain.handle(C.HISTORY_SAVE, (_event, list) => {
    try {
      const file = historyFilePath(app);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      if (unread && fs.existsSync(file)) {
        const backup = `${file}.unreadable-${new Date().toISOString().replace(/[:.]/g, '-')}.bak`;
        fs.renameSync(file, backup); // when this fails, so does the save: the file is not overwritten
        console.warn(`[History] The saved history could not be read; kept as ${backup}.`);
      }
      unread = false;
      const temporary = file + '.tmp';
      fs.writeFileSync(temporary, JSON.stringify(Array.isArray(list) ? list.slice(0, 200) : []), 'utf8');
      fs.renameSync(temporary, file);
      return { success: true };
    } catch (error) {
      return { success: false, error: error.message };
    }
  });

  ipcMain.handle(C.SECURE_CLEAR_HISTORY, async (event) => {
    try {
      try {
        await event.sender.executeJavaScript(
          '(function(){try{localStorage.removeItem("wst_history_v1");localStorage.removeItem("wst_history");}catch(_){}' +
            'try{var pad=new Array(65536).join("0");for(var i=0;i<16;i++){localStorage.setItem("__wst_pad_"+i,pad);}for(var j=0;j<16;j++){localStorage.removeItem("__wst_pad_"+j);}}catch(_){}})();'
        );
        await event.sender.session.flushStorageData();
      } catch (_error) {}
      for (const file of historyFiles(app)) {
        try {
          const size = fs.statSync(file).size;
          fs.writeFileSync(file, Buffer.alloc(Math.min(size, 4 * 1024 * 1024), 0));
        } catch (_error) {}
        try {
          fs.unlinkSync(file);
        } catch (error) {
          return { success: false, error: `Failed to clear history file: ${error.message}` };
        }
      }
      return { success: true };
    } catch (error) {
      return { success: false, error: error.message };
    }
  });
}

module.exports = { registerHistoryHandlers };

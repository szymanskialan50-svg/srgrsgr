const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('api', {
  getState: () => ipcRenderer.invoke('state'),
  addDialog: () => ipcRenderer.invoke('add-dialog'),
  addPaths: (paths) => ipcRenderer.invoke('add-paths', paths),
  pasteExe: () => ipcRenderer.invoke('paste-exe'),
  launch: (id) => ipcRenderer.invoke('launch', id),
  remove: (id) => ipcRenderer.invoke('remove', id),
  rename: (id, name) => ipcRenderer.invoke('rename', id, name),
  openFolder: (id) => ipcRenderer.invoke('open-folder', id),
  refreshIcons: () => ipcRenderer.invoke('refresh-icons'),
  setSetting: (k, v) => ipcRenderer.invoke('set-setting', k, v),
  win: (cmd) => ipcRenderer.invoke('win', cmd),
  pathFor: (file) => {
    try { return webUtils.getPathForFile(file); } catch { return ''; }
  },
  onEvent: (cb) => ipcRenderer.on('evt', (e, d) => cb(d)),
});

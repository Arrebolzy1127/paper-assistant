const { contextBridge, ipcRenderer } = require('electron');

// 安全地注册监听器（避免重复绑定）
function safeOn(channel) {
  return (callback) => {
    ipcRenderer.removeAllListeners(channel);
    ipcRenderer.on(channel, callback);
  };
}

contextBridge.exposeInMainWorld('electronAPI', {
  // OpenClaw
  openOpenClaw: () => ipcRenderer.invoke('open-openclaw'),
  checkOpenClaw: () => ipcRenderer.invoke('check-openclaw'),

  // 配置
  getConfig: () => ipcRenderer.invoke('get-config'),
  saveConfig: (config) => ipcRenderer.invoke('save-config', config),

  // 外部链接
  openExternal: (url) => ipcRenderer.invoke('open-external', url),

  // 窗口控制
  minimizeToTray: () => ipcRenderer.invoke('minimize-to-tray'),
  openSettings: () => ipcRenderer.invoke('open-settings'),

  // 版本
  getVersion: () => ipcRenderer.invoke('get-version'),

  // WebSocket / 聊天
  wsSendMessage: (message) => ipcRenderer.invoke('ws-send-message', message),
  wsGetHistory: () => ipcRenderer.invoke('ws-get-history'),
  wsClearHistory: () => ipcRenderer.invoke('ws-clear-history'),
  wsReconnect: () => ipcRenderer.invoke('ws-reconnect'),
  wsGetStatus: () => ipcRenderer.invoke('ws-get-status'),
  wsRawRequest: (method, params) => ipcRenderer.invoke('ws-raw-request', method, params),

  // 会话 (未在 main.js 实现，注释掉以使用 app.js 本地存储 fallback)
  // sessionList: () => ipcRenderer.invoke('session-list'),
  // sessionCreate: (title) => ipcRenderer.invoke('session-create', title),
  // sessionSwitch: (sessionId) => ipcRenderer.invoke('session-switch', sessionId),
  // sessionRename: (payload) => ipcRenderer.invoke('session-rename', payload),
  // sessionDelete: (sessionId) => ipcRenderer.invoke('session-delete', sessionId),
  // sessionClear: (sessionId) => ipcRenderer.invoke('session-clear', sessionId),
  // sessionMessageUpdate: (payload) => ipcRenderer.invoke('session-message-update', payload),
  // sessionMessageDelete: (payload) => ipcRenderer.invoke('session-message-delete', payload),

  // 笔记 / 导出
  notesList: () => ipcRenderer.invoke('notes-list'),
  notesSave: (payload) => ipcRenderer.invoke('notes-save', payload),
  notesDelete: (id) => ipcRenderer.invoke('notes-delete', id),
  exportMarkdown: (payload) => ipcRenderer.invoke('export-markdown', payload),

  // 事件监听
  onWakeDahuang: safeOn('wake-dahuang'),
  onOpenclawOpened: safeOn('openclaw-opened'),

  // WebSocket 事件
  onWsConnected: safeOn('ws-connected'),
  onWsDisconnected: safeOn('ws-disconnected'),
  onWsMessage: safeOn('ws-message'),
  onWsThinking: safeOn('ws-thinking'),
  onWsError: safeOn('ws-error'),
  onWsDone: safeOn('ws-done'),
  onWsEvent: safeOn('ws-event'),

  // 移除监听
  removeAllListeners: (channel) => ipcRenderer.removeAllListeners(channel)
});

contextBridge.exposeInMainWorld('platform', {
  isElectron: true,
  platform: process.platform,
  versions: process.versions
});

const { app, BrowserWindow, Tray, Menu, globalShortcut, ipcMain, shell, nativeImage, dialog } = require('electron');
const path = require('path');
const { exec } = require('child_process');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const http = require('http');
const https = require('https');
const WebSocket = require('ws');

app.disableHardwareAcceleration();
app.commandLine.appendSwitch('disable-gpu');
app.commandLine.appendSwitch('disable-gpu-compositing');

let mainWindow = null;
let tray = null;
let settingsWindow = null;

let ws = null;
let wsReconnectTimer = null;
let messageHistory = [];
let isThinking = false;
let authenticated = false;
let pendingRequests = new Map();
let currentRunId = null;
let streamFullText = '';
let instanceId = null;
let lastConnectionError = null;
let lastOpenClawStatus = { running: false, statusCode: null, error: null, url: null };

let gatewayToken = '';

const userDataPath = app.getPath('userData');
const configPath = path.join(userDataPath, 'config.json');
const logPath = path.join(userDataPath, 'paper-assistant.log');
const notesPath = path.join(userDataPath, 'notes.json');
const defaultConfig = {
  openclawUrl: 'http://127.0.0.1:18789',
  openclawCommand: 'openclaw',
  globalShortcut: 'CommandOrControl+Shift+D',
  autoStart: false,
  minimizeToTray: true,
  windowBounds: { width: 1200, height: 800 },
  sessionKey: 'agent:main:main'
};

function generateUUID() {
  return crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
    const r = Math.random() * 16 | 0;
    const v = c === 'x' ? r : (r & 0x3 | 0x8);
    return v.toString(16);
  });
}

function loadConfig() {
  try {
    if (!fs.existsSync(configPath)) return { ...defaultConfig };
    const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    return { ...defaultConfig, ...parsed };
  } catch (error) {
    console.error('读取配置失败:', error);
    return { ...defaultConfig };
  }
}

function saveConfig(cfg) {
  try {
    ensureUserDataPath();
    fs.writeFileSync(configPath, JSON.stringify(cfg, null, 2));
  } catch (error) {
    console.error('保存配置失败:', error);
  }
}

let config = loadConfig();

function ensureUserDataPath() {
  try {
    fs.mkdirSync(userDataPath, { recursive: true });
  } catch {}
}

function appendLogLine(level, message) {
  try {
    ensureUserDataPath();
    fs.appendFileSync(logPath, `[${new Date().toISOString()}] [${level}] ${message}\n`, 'utf8');
  } catch {}
}

function loadNotes() {
  try {
    ensureUserDataPath();
    if (!fs.existsSync(notesPath)) return [];
    const parsed = JSON.parse(fs.readFileSync(notesPath, 'utf8'));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveNotes(notes) {
  try {
    ensureUserDataPath();
    fs.writeFileSync(notesPath, JSON.stringify(notes, null, 2), 'utf8');
    return true;
  } catch {
    return false;
  }
}

function getWsUrl() {
  const baseUrl = (config.openclawUrl || defaultConfig.openclawUrl).trim();
  try {
    const url = new URL(baseUrl);
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
    url.pathname = '/';
    url.search = '';
    url.hash = '';
    return url.toString();
  } catch {
    return 'ws://127.0.0.1:18789/';
  }
}

function getBaseOrigin() {
  const baseUrl = (config.openclawUrl || defaultConfig.openclawUrl).trim();
  try {
    const url = new URL(baseUrl);
    return `${url.protocol}//${url.host}`;
  } catch {
    return defaultConfig.openclawUrl;
  }
}

function maskToken(token) {
  if (!token) return '';
  if (token.length <= 8) return '*'.repeat(token.length);
  return `${token.slice(0, 6)}...${token.slice(-4)}`;
}

function loadGatewayToken() {
  try {
    const p = path.join(os.homedir(), '.openclaw', 'openclaw.json');
    console.log('尝试读取 OpenClaw 配置:', p);
    if (fs.existsSync(p)) {
      const data = JSON.parse(fs.readFileSync(p, 'utf8'));
      const token = (data.gateway && data.gateway.auth && data.gateway.auth.token) ||
        (data.gateway && data.gateway.token) ||
        (data.auth && data.auth.token) ||
        data.token;
      if (typeof token === 'string' && token.trim()) {
        gatewayToken = token.trim();
        console.log('已从 openclaw.json 读取 token:', maskToken(gatewayToken));
        return true;
      }
    }
  } catch (error) {
    console.error('读取 OpenClaw token 失败:', error);
  }
  console.log('未读取到 token');
  return false;
}

function notifyRenderer(channel, data) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, data || {});
  }
}

function clearPendingRequests(reason) {
  for (const [id, pending] of pendingRequests) {
    clearTimeout(pending.timeout);
    pending.reject(new Error(reason));
    pendingRequests.delete(id);
  }
}

function wsSendRequest(method, params, timeoutMs = 30000) {
  return new Promise((resolve, reject) => {
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      return reject(new Error('WebSocket 未连接'));
    }

    const id = generateUUID();
    const timeout = setTimeout(() => {
      pendingRequests.delete(id);
      reject(new Error(`超时: ${method}`));
    }, timeoutMs);

    pendingRequests.set(id, { resolve, reject, timeout });
    const frame = { type: 'req', id, method, params };
    ws.send(JSON.stringify(frame));
    console.log('WS ->', method);
  });
}

function setConnectionError(message) {
  lastConnectionError = message || null;
  notifyRenderer('ws-status', getWsStatus());
}

function getWsStatus() {
  return {
    connected: authenticated,
    thinking: isThinking,
    wsState: ws ? ws.readyState : -1,
    hasToken: !!gatewayToken,
    currentRunId,
    sessionKey: config.sessionKey,
    wsUrl: getWsUrl(),
    lastError: lastConnectionError
  };
}

async function performHandshake(challengeNonce) {
  if (!instanceId) instanceId = generateUUID();

  const token = (gatewayToken || '').trim();
  if (!token) {
    const error = '未找到 OpenClaw gateway token，请检查 ~/.openclaw/openclaw.json';
    setConnectionError(error);
    notifyRenderer('ws-error', { error });
    return;
  }

  try {
    const payload = {
      minProtocol: 3,
      maxProtocol: 3,
      client: {
        id: 'gateway-client',
        version: app.getVersion(),
        platform: process.platform,
        mode: 'backend',
        instanceId
      },
      role: 'operator',
      scopes: ['operator.admin', 'operator.approvals', 'operator.pairing'],
      caps: ['tool-events'],
      auth: { token }
    };

    console.log('使用 gateway token 发起认证, nonce=', String(challengeNonce || '').slice(0, 16));
    await wsSendRequest('connect', payload, 10000);
  } catch (error) {
    const message = `连接 OpenClaw 失败: ${error.message}`;
    setConnectionError(message);
    notifyRenderer('ws-error', { error: message });
  }
}

async function onAuthenticated() {
  authenticated = true;
  lastConnectionError = null;
  notifyRenderer('ws-connected');
  notifyRenderer('ws-status', getWsStatus());

  try {
    const identity = await wsSendRequest('agent.identity.get', { sessionKey: config.sessionKey }, 10000);
    console.log('Agent:', JSON.stringify(identity).slice(0, 200));
  } catch (error) {
    console.log('agent.identity.get 失败:', error.message);
  }

  try {
    await wsSendRequest('node.list', {}, 10000);
  } catch (error) {
    console.log('node.list 失败:', error.message);
  }
}

function handleAgentEvent(payload) {
  const stream = payload.stream || '';
  const data = payload.data || {};
  const runId = payload.runId || '';
  const seq = payload.seq || 0;

  switch (stream) {
    case 'assistant': {
      const delta = data.delta || '';
      const fullText = data.text || '';
      streamFullText = fullText || streamFullText;
      currentRunId = runId;
      isThinking = false;
      notifyRenderer('ws-message', { text: delta, full: fullText, delta: true, runId, seq });
      notifyRenderer('ws-status', getWsStatus());
      break;
    }
    case 'thinking': {
      isThinking = true;
      notifyRenderer('ws-thinking', { text: data.delta || '', full: data.text || '', delta: true, runId });
      notifyRenderer('ws-status', getWsStatus());
      break;
    }
    case 'tool_use':
    case 'tool': {
      notifyRenderer('ws-event', { type: 'tool-use', data, runId });
      break;
    }
    case 'tool_result': {
      notifyRenderer('ws-event', { type: 'tool-result', data, runId });
      break;
    }
    case 'result':
    case 'end':
    case 'done':
    case 'complete': {
      const finalText = data.text || streamFullText || '';
      isThinking = false;
      if (finalText) {
        messageHistory.push({ role: 'assistant', content: finalText, timestamp: Date.now() });
      }
      notifyRenderer('ws-done', { text: finalText, runId });
      notifyRenderer('ws-status', getWsStatus());
      streamFullText = '';
      currentRunId = null;
      break;
    }
    default: {
      if (data.delta || data.text) {
        notifyRenderer('ws-message', { text: data.delta || '', full: data.text || '', delta: true, runId, seq, stream });
      }
      notifyRenderer('ws-event', { type: 'agent-stream', stream, data, runId });
    }
  }
}

function cleanupSocket() {
  if (!ws) return;
  ws.removeAllListeners();
  ws = null;
}

function scheduleReconnect() {
  if (wsReconnectTimer) return;
  wsReconnectTimer = setTimeout(() => {
    wsReconnectTimer = null;
    connectWebSocket();
  }, 5000);
}

function connectWebSocket() {
  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return;

  if (!gatewayToken) loadGatewayToken();

  authenticated = false;
  isThinking = false;
  streamFullText = '';
  currentRunId = null;
  instanceId = generateUUID();
  setConnectionError(null);

  const wsUrl = getWsUrl();
  const origin = getBaseOrigin();
  console.log('连接 WebSocket:', wsUrl);
  appendLogLine('INFO', `connect websocket ${wsUrl}`);

  try {
    ws = new WebSocket(wsUrl, {
      headers: {
        Origin: origin,
        'User-Agent': 'PaperAssistant/1.0 Electron'
      }
    });
  } catch (error) {
    setConnectionError(error.message);
    notifyRenderer('ws-error', { error: error.message });
    scheduleReconnect();
    return;
  }

  ws.on('open', () => {
    if (wsReconnectTimer) {
      clearTimeout(wsReconnectTimer);
      wsReconnectTimer = null;
    }
    notifyRenderer('ws-status', getWsStatus());
  });

  ws.on('message', async (rawData) => {
    let msg;
    try {
      msg = JSON.parse(typeof rawData === 'string' ? rawData : rawData.toString('utf8'));
    } catch {
      return;
    }

    const eventName = msg.event || '';
    if (msg.type === 'event') {
      if (eventName === 'connect.challenge' && msg.payload) {
        await performHandshake(msg.payload.nonce);
        return;
      }
      if (eventName === 'agent' && msg.payload) {
        handleAgentEvent(msg.payload);
        return;
      }
      if (eventName === 'health' || eventName === 'tick') return;
      notifyRenderer('ws-event', msg);
      return;
    }

    if (msg.type === 'res') {
      const pending = pendingRequests.get(msg.id);
      if (pending) {
        clearTimeout(pending.timeout);
        pendingRequests.delete(msg.id);
        if (msg.ok !== false && !msg.error) {
          pending.resolve(msg.payload || msg);
        } else {
          const message = (msg.payload && (msg.payload.message || msg.payload.error)) ||
            (msg.error && (msg.error.message || msg.error)) ||
            'Unknown error';
          pending.reject(new Error(typeof message === 'string' ? message : JSON.stringify(message)));
        }
      }

      if (msg.payload && msg.payload.type === 'hello-ok') {
        console.log('认证成功, protocol=', msg.payload.protocol);
        await onAuthenticated();
      }
    }
  });

  ws.on('close', (code, reason) => {
    authenticated = false;
    isThinking = false;
    const reasonText = reason ? reason.toString() : '';
    if (code !== 1000) setConnectionError(`连接关闭 (${code}${reasonText ? `: ${reasonText}` : ''})`);
    clearPendingRequests('连接已关闭');
    notifyRenderer('ws-disconnected', { code, reason: reasonText });
    notifyRenderer('ws-status', getWsStatus());
    cleanupSocket();
    scheduleReconnect();
  });

  ws.on('error', (error) => {
    setConnectionError(error.message);
    appendLogLine('ERROR', `websocket error: ${error.message}`);
    notifyRenderer('ws-error', { error: error.message });
  });
}

function disconnectWebSocket(manual = true) {
  if (wsReconnectTimer) {
    clearTimeout(wsReconnectTimer);
    wsReconnectTimer = null;
  }
  authenticated = false;
  isThinking = false;
  if (manual) setConnectionError(null);
  clearPendingRequests(manual ? '主动断开' : '连接已关闭');
  if (ws) {
    try {
      ws.close(1000);
    } catch {}
  }
  cleanupSocket();
  notifyRenderer('ws-status', getWsStatus());
}

async function sendChatMessage(text) {
  if (!ws || ws.readyState !== WebSocket.OPEN || !authenticated) {
    return { success: false, error: '未连接到 OpenClaw' };
  }

  messageHistory.push({ role: 'user', content: text, timestamp: Date.now() });
  streamFullText = '';
  currentRunId = null;
  isThinking = true;
  notifyRenderer('ws-status', getWsStatus());

  try {
    const result = await wsSendRequest('chat.send', {
      sessionKey: config.sessionKey,
      message: text,
      deliver: false,
      idempotencyKey: generateUUID()
    }, 120000);

    currentRunId = result.runId || null;
    notifyRenderer('ws-status', getWsStatus());
    return { success: true, runId: currentRunId };
  } catch (error) {
    isThinking = false;
    notifyRenderer('ws-status', getWsStatus());
    return { success: false, error: error.message };
  }
}

function createWindow() {
  if (mainWindow) {
    mainWindow.show();
    mainWindow.focus();
    if (!authenticated) connectWebSocket();
    return;
  }

  const bounds = config.windowBounds || defaultConfig.windowBounds;
  const iconFile = path.join(__dirname, 'assets', 'icon.png');
  const icon = fs.existsSync(iconFile) ? iconFile : undefined;

  mainWindow = new BrowserWindow({
    width: bounds.width,
    height: bounds.height,
    minWidth: 900,
    minHeight: 680,
    title: 'zy论文助手',
    icon,
    show: false,
    backgroundColor: '#0f0f23',
    autoHideMenuBar: true,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.js')
    }
  });

  mainWindow.loadFile('index.html');

  mainWindow.webContents.on('did-finish-load', () => {
    appendLogLine('INFO', 'renderer did-finish-load');
  });

  mainWindow.webContents.on('render-process-gone', (event, details) => {
    appendLogLine('ERROR', `render-process-gone: ${JSON.stringify(details)}`);
  });

  mainWindow.webContents.on('did-fail-load', (event, errorCode, errorDescription) => {
    appendLogLine('ERROR', `did-fail-load: ${errorCode} ${errorDescription}`);
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
    mainWindow.focus();
    connectWebSocket();
  });

  mainWindow.on('close', (event) => {
    if (config.minimizeToTray && !app.isQuiting) {
      event.preventDefault();
      mainWindow.hide();
      return;
    }

    const nextBounds = mainWindow.getBounds();
    config.windowBounds = { width: nextBounds.width, height: nextBounds.height };
    saveConfig(config);
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function loadTrayImage() {
  const candidates = [
    path.join(__dirname, 'assets', 'tray-icon.png'),
    path.join(__dirname, 'assets', 'icon.png')
  ];

  for (const candidate of candidates) {
    try {
      if (!fs.existsSync(candidate)) continue;
      const image = nativeImage.createFromPath(candidate);
      if (!image.isEmpty()) return image;
    } catch {}
  }
  return null;
}

function createTray() {
  const trayImage = loadTrayImage();
  if (!trayImage) {
    console.log('托盘图标不可用，跳过托盘创建');
    return;
  }

  try {
    tray = new Tray(trayImage);
    tray.setToolTip('zy论文助手');
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: '显示主窗口', click: () => createWindow() },
      { label: '唤醒大黄', click: () => { createWindow(); notifyRenderer('wake-dahuang'); } },
      { type: 'separator' },
      { label: '打开 OpenClaw', click: () => openOpenClaw() },
      { label: '重新连接', click: () => { disconnectWebSocket(); loadGatewayToken(); connectWebSocket(); } },
      { type: 'separator' },
      { label: '退出', click: () => { app.isQuiting = true; app.quit(); } }
    ]));
    tray.on('click', () => {
      if (mainWindow && mainWindow.isVisible()) mainWindow.hide();
      else createWindow();
    });
  } catch (error) {
    console.log('创建托盘失败:', error.message);
  }
}

function runCommand(command, callback) {
  exec(command, { windowsHide: true }, callback);
}

function openOpenClaw() {
  const openclawCommand = (config.openclawCommand || defaultConfig.openclawCommand).trim() || defaultConfig.openclawCommand;
  const startCommand = `${openclawCommand} gateway start`;

  runCommand(startCommand, (error, stdout, stderr) => {
    if (error) {
      console.log('启动 OpenClaw gateway 失败:', error.message);
      if (stderr) console.log(stderr.toString());
    } else if (stdout) {
      console.log(stdout.toString());
    }
  });

  setTimeout(() => {
    shell.openExternal(config.openclawUrl);
    loadGatewayToken();
    connectWebSocket();
    notifyRenderer('openclaw-opened');
  }, 1200);
}

function openSettings() {
  if (settingsWindow) {
    settingsWindow.focus();
    return;
  }

  settingsWindow = new BrowserWindow({
    width: 560,
    height: 760,
    parent: mainWindow || undefined,
    modal: !!mainWindow,
    title: '设置',
    resizable: false,
    minimizable: false,
    maximizable: false,
    backgroundColor: '#0f0f23',
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.js')
    }
  });

  settingsWindow.loadFile('settings.html');
  settingsWindow.on('closed', () => {
    settingsWindow = null;
  });
}

function registerGlobalShortcuts() {
  globalShortcut.unregisterAll();
  const success = globalShortcut.register(config.globalShortcut, () => {
    createWindow();
    notifyRenderer('wake-dahuang');
  });
  console.log('全局快捷键', config.globalShortcut, success ? '注册成功' : '注册失败');
}

function setAutoStart(enable) {
  app.setLoginItemSettings({
    openAtLogin: enable,
    path: app.getPath('exe')
  });
  config.autoStart = enable;
  saveConfig(config);
}

function probeOpenClaw() {
  return new Promise((resolve) => {
    let url;
    try {
      url = new URL(config.openclawUrl);
    } catch {
      const result = { running: false, statusCode: null, error: '无效的 OpenClaw 地址', url: config.openclawUrl };
      lastOpenClawStatus = result;
      return resolve(result);
    }

    const client = url.protocol === 'https:' ? https : http;
    const req = client.get({
      hostname: url.hostname,
      port: url.port || (url.protocol === 'https:' ? 443 : 80),
      path: '/',
      timeout: 3000
    }, (res) => {
      const result = {
        running: true,
        statusCode: res.statusCode || 200,
        error: null,
        url: url.toString()
      };
      res.resume();
      lastOpenClawStatus = result;
      resolve(result);
    });

    req.on('error', (error) => {
      const result = {
        running: false,
        statusCode: null,
        error: error.message,
        url: url.toString()
      };
      lastOpenClawStatus = result;
      resolve(result);
    });

    req.on('timeout', () => {
      req.destroy();
      const result = {
        running: false,
        statusCode: null,
        error: '连接超时',
        url: url.toString()
      };
      lastOpenClawStatus = result;
      resolve(result);
    });
  });
}

app.whenReady().then(() => {
  ensureUserDataPath();
  appendLogLine('INFO', `app ready | userData=${userDataPath}`);
  loadGatewayToken();
  appendLogLine('INFO', `token loaded=${gatewayToken ? 'yes' : 'no'}`);
  createWindow();
  createTray();
  registerGlobalShortcuts();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
  if (config.autoStart) setAutoStart(true);
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin' && !config.minimizeToTray) {
    app.quit();
  }
});

app.on('before-quit', () => {
  app.isQuiting = true;
  appendLogLine('INFO', 'app quit');
  globalShortcut.unregisterAll();
  disconnectWebSocket();
});

process.on('uncaughtException', (error) => {
  appendLogLine('ERROR', `uncaughtException: ${error && (error.stack || error.message) || error}`);
  try {
    dialog.showErrorBox('Paper Assistant 崩溃', String(error && (error.stack || error.message) || error));
  } catch {}
});

process.on('unhandledRejection', (reason) => {
  appendLogLine('ERROR', `unhandledRejection: ${reason && (reason.stack || reason.message) || reason}`);
});

ipcMain.handle('open-openclaw', () => {
  openOpenClaw();
  return { success: true };
});

ipcMain.handle('get-config', () => {
  if (!gatewayToken) loadGatewayToken();
  return {
    ...config,
    gatewayTokenMasked: maskToken(gatewayToken),
    hasGatewayToken: !!gatewayToken,
    wsUrl: getWsUrl()
  };
});

ipcMain.handle('save-config', (event, newConfig) => {
  if (typeof newConfig.gatewayToken === 'string' && newConfig.gatewayToken.trim()) {
    gatewayToken = newConfig.gatewayToken.trim();
  }

  const sanitized = { ...newConfig };
  delete sanitized.gatewayTokenMasked;
  delete sanitized.hasGatewayToken;
  delete sanitized.wsUrl;

  config = {
    ...config,
    ...sanitized
  };

  saveConfig(config);

  if (newConfig.autoStart !== undefined) setAutoStart(newConfig.autoStart);
  if (newConfig.globalShortcut) registerGlobalShortcuts();
  if (newConfig.openclawUrl || newConfig.gatewayToken || newConfig.sessionKey) {
    disconnectWebSocket();
    setTimeout(connectWebSocket, 300);
  }

  return { success: true };
});

ipcMain.handle('open-external', (event, url) => {
  shell.openExternal(url);
  return { success: true };
});

ipcMain.handle('minimize-to-tray', () => {
  if (mainWindow) mainWindow.hide();
  return { success: true };
});

ipcMain.handle('open-settings', () => {
  openSettings();
  return { success: true };
});

ipcMain.handle('get-version', () => app.getVersion());

ipcMain.handle('check-openclaw', async () => probeOpenClaw());

ipcMain.handle('ws-send-message', async (event, message) => sendChatMessage(message));
ipcMain.handle('ws-get-history', () => messageHistory);
ipcMain.handle('ws-clear-history', () => {
  messageHistory = [];
  return { success: true };
});
ipcMain.handle('ws-reconnect', () => {
  disconnectWebSocket();
  loadGatewayToken();
  connectWebSocket();
  return { success: true };
});
ipcMain.handle('ws-get-status', () => getWsStatus());
ipcMain.handle('ws-raw-request', async (event, method, params) => {
  if (!authenticated) return { success: false, error: '未认证' };
  try {
    const result = await wsSendRequest(method, params || {});
    return { success: true, result };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

ipcMain.handle('notes-list', () => {
  const notes = loadNotes().sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  return { success: true, notes };
});

ipcMain.handle('notes-save', (event, payload) => {
  const notes = loadNotes();
  const now = Date.now();
  const note = {
    id: payload.id || generateUUID(),
    title: payload.title || '未命名笔记',
    content: payload.content || '',
    updatedAt: now,
    createdAt: payload.createdAt || now
  };

  const index = notes.findIndex((item) => item.id === note.id);
  if (index >= 0) notes[index] = { ...notes[index], ...note };
  else notes.push(note);

  const ok = saveNotes(notes);
  return { success: ok, note };
});

ipcMain.handle('notes-delete', (event, id) => {
  const notes = loadNotes().filter((item) => item.id !== id);
  const ok = saveNotes(notes);
  return { success: ok };
});

ipcMain.handle('export-markdown', async (event, payload) => {
  const defaultName = `${(payload.title || 'paper-assistant-note').replace(/[\\/:*?"<>|]/g, '-').slice(0, 80)}.md`;
  const result = await dialog.showSaveDialog(mainWindow || undefined, {
    title: '导出 Markdown',
    defaultPath: path.join(app.getPath('documents'), defaultName),
    filters: [{ name: 'Markdown', extensions: ['md'] }]
  });

  if (result.canceled || !result.filePath) return { success: false, canceled: true };

  try {
    fs.writeFileSync(result.filePath, payload.content || '', 'utf8');
    return { success: true, filePath: result.filePath };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

console.log('🎓 Paper Assistant 桌面论文助手已启动 (OpenClaw 原生协议 v3)');

;(function() {
'use strict';

let isElectron = false;
let electronAPI = null;
let config = {};
let wsConnected = false;
let currentAssistantBubble = null;
let currentRunId = null;
let savedNotes = [];
let digestCardsCache = [];
let deepDiveSectionsCache = [];
let studySectionsCache = [];
let sessions = [];
let currentSessionId = null;
let messagesBySession = {};
const webSessionStoreKey = 'paper-assistant-web-sessions-v1';
const MAX_RENDER_MESSAGES = 200;

const TEMPLATE_BUILDERS = {
  digest() {
    const topic = valueOf('digest-topic') || '人工智能';
    const timeframe = valueOf('digest-timeframe') || '最近48小时';
    const count = valueOf('digest-count') || '5';
    return `请作为专业桌面论文助手，帮我查询${timeframe}内与“${topic}”最相关、最值得关注的最新论文，筛选 ${count} 篇。

请严格按下面框架输出：
1. 先给一个总览：这一波论文的共同趋势是什么。
2. 然后逐篇输出：
   - 标题（附在线链接或 DOI）
   - 一句话总结
   - 推荐理由
   - 适合谁读
3. 最后补一个“今日最值得优先读”的排序建议。

要求：中文输出，结构化清晰，忠于原始论文信息，不确定处请明确说明。`;
  },
  deepdive() {
    const query = valueOf('paper-query') || '请根据我接下来提供的论文信息进行分析';
    const focus = valueOf('paper-focus') || '请覆盖研究背景、核心创新、方法细节、实验结论、局限性与启发';
    return `请按专业论文精读框架帮我分析这篇论文：${query}

重点要求：${focus}

请严格按照以下结构输出：
### 📄 论文标题
**链接/DOI：**
- 1. 研究背景与动机
- 2. 核心创新点
- 3. 方法论（必要时解释关键公式或模块）
- 4. 实验与结果
- 5. 局限性与启发
- 6. 给我的阅读建议（先看哪里、哪些部分最关键）

要求：中文输出；引用论文时必须附可点击链接或 DOI；若原文未明确说明，请直接写“原文未明确说明”。`;
  },
  study() {
    const topic = valueOf('study-topic') || '请基于我的学习内容做系统总结';
    const notes = valueOf('study-notes') || '暂无额外笔记';
    return `请帮我把这部分学习内容整理成专业的学习总结。

学习主题/已读内容：${topic}
我的原始笔记：${notes}

请按以下框架输出：
1. 学习主题概览
2. 核心知识点拆解
3. 容易混淆或最难理解的点
4. 与相关方法/论文的对比
5. 我目前已经掌握了什么
6. 我还缺什么
7. 下一步建议（阅读顺序 / 复现建议 / 深入方向）

要求：中文、结构化、适合直接作为学习笔记保存。`;
  }
};

const DEMO_RESPONSES = {
  digest: `下面给你一个演示版“每日论文速递”：

1. Omni-R1: Reinforcement Learning for Multimodal Reasoning
链接：https://arxiv.org/abs/2503.00001
一句话总结：把强化学习引入多模态推理，提高复杂视觉问答与链式推理能力。
推荐理由：适合关注多模态推理、RLHF 替代路线和推理增强的人。
适合谁读：多模态 / 推理方向研究者

2. Efficient Agent Memory via Structured Retrieval
链接：https://arxiv.org/abs/2503.00002
一句话总结：提出结构化记忆检索机制，降低 Agent 长时上下文负担。
推荐理由：对 Agent 系统设计和长期任务规划很有参考价值。
适合谁读：Agent / RAG / 系统方向研究者

3. Sparse Diffusion Priors for Fast Video Generation
链接：https://arxiv.org/abs/2503.00003
一句话总结：通过稀疏先验减少视频扩散采样成本，同时保持质量。
推荐理由：兼顾速度与质量，对视频生成落地很关键。
适合谁读：生成模型 / 视频生成研究者

今日最值得优先读：如果你更偏系统和实用落地，优先看第 2 篇；如果偏模型创新，优先看第 1 篇。`,
  deepdive: `### 📄 Omni-R1: Reinforcement Learning for Multimodal Reasoning
**链接/DOI：** https://arxiv.org/abs/2503.00001

1. 研究背景与动机
当前多模态模型在复杂推理任务上仍存在“看得见但推不深”的问题，作者希望把强化学习引入视觉-语言联合推理。

2. 核心创新点
- 设计了面向多模态推理的奖励机制
- 让模型在长链路推理任务上学会更稳定的中间步骤选择
- 提高了复杂视觉问答与推理一致性

3. 方法论
整体思路是先进行监督微调，再通过强化学习优化链式推理轨迹质量；关键在于把视觉证据与文本推理步骤一起纳入奖励信号。

4. 实验与结果
在多项多模态基准上优于强基线，尤其在需要多步推理的任务上提升更明显。

5. 局限性与启发
原文未明确说明大规模训练成本的细节；但对“多模态模型如何学会更长程推理”提供了很强启发。

6. 给我的阅读建议
先看引言和方法总览图，再重点看奖励设计与实验表格。`,
  study: `1. 学习主题概览
你最近的阅读重点集中在多模态推理、Agent 记忆与结构化检索。

2. 核心知识点拆解
- 多模态推理增强：让模型不只看图，还能做多步决策
- Agent 记忆：如何把长期信息组织成可检索结构
- 生成效率优化：在质量与延迟之间做系统平衡

3. 容易混淆或最难理解的点
- 监督微调与强化学习在推理任务中的分工
- 结构化记忆与普通向量检索的差异

4. 与相关方法/论文的对比
相比单纯堆上下文的方法，这类工作更强调“检索结构”和“中间推理过程”的可控性。

5. 我目前已经掌握了什么
你已经建立了“模型能力 + 系统设计 + 评测方式”三者联动的理解框架。

6. 我还缺什么
还需要补更细的实验设置理解，以及不同工作之间的因果对比。

7. 下一步建议
优先继续读 2-3 篇同主题论文，整理对比表，并尝试写一个自己的问题定义。`
};

document.addEventListener('DOMContentLoaded', async () => {
  setupInput();
  bindUiActions();
  bindNavigation();
  bindResultTabs();

  if (!window.electronAPI) {
    setBanner('当前为网页预览模式，仅提供界面展示与演示对话。');
    setModeText('网页预览模式 / 下载桌面端可获得完整体验');
    setOpenClawStatus(false, '网页模式');
    setWsStatus(false, '网页模式');
    bootstrapWebSessions();
    renderNotes();
    rebuildAllStructuredViews();
    return;
  }

  try {
    isElectron = true;
    electronAPI = window.electronAPI;
    bindElectronEvents();
    config = await electronAPI.getConfig();
    await refreshStatus();
    await bootstrapElectronSessions();
    await loadNotes();
    setModeText('已连接 Electron 桌面客户端，支持完整 zy论文助手功能。');
    setBanner('zy论文助手工作台就绪，可以开始使用了。');
  } catch (error) {
    setBanner(`初始化失败：${error?.message || error}`);
    setModeText('初始化出错，请检查日志。');
    appendMessageToView({ role: 'assistant', content: `初始化失败：${error?.message || String(error)}` });
  }
});

function bindElectronEvents() {
  electronAPI.onWsConnected(() => {
    wsConnected = true;
    setWsStatus(true, '已连接');
    setBanner('已连接 OpenClaw，可以开始对话了。');
  });

  electronAPI.onWsDisconnected((event, info) => {
    wsConnected = false;
    setWsStatus(false, info?.reason ? `断开：${info.reason}` : '未连接');
    setBanner('与 OpenClaw 的连接已断开，请尝试重新连接或启动 OpenClaw。');
    setTyping(false);
  });

  electronAPI.onWsThinking(() => setTyping(true));

  electronAPI.onWsMessage((event, data) => {
    if (data?.sessionId && currentSessionId && data.sessionId !== currentSessionId) return;
    setTyping(false);
    if (data.delta) {
      if (data.runId !== currentRunId || !currentAssistantBubble) {
        currentRunId = data.runId;
        currentAssistantBubble = appendMessageToView({ role: 'assistant', content: '' });
      }
      const content = data.full || ((currentAssistantBubble.dataset.text || '') + (data.text || ''));
      currentAssistantBubble.dataset.text = content;
      const bubble = currentAssistantBubble.querySelector('.bubble');
      if (bubble) bubble.textContent = content;
      scrollBottom();
      return;
    }
    const text = data.text || data.full || data.content || '';
    if (text) appendMessageToView({ role: 'assistant', content: text });
  });

  electronAPI.onWsDone((event, data) => {
    if (data?.sessionId && currentSessionId && data.sessionId !== currentSessionId) return;
    setTyping(false);
    const text = data?.text || '';
    if (currentAssistantBubble && text) {
      currentAssistantBubble.dataset.text = text;
      const bubble = currentAssistantBubble.querySelector('.bubble');
      if (bubble) bubble.textContent = text;
    } else if (text) {
      appendMessageToView({ role: 'assistant', content: text });
    }
    rebuildAllStructuredViews();
    currentAssistantBubble = null;
    currentRunId = null;
    loadSessionList();
    loadSessionMessages();
  });

  electronAPI.onWsError((event, error) => {
    setTyping(false);
    const msg = error?.error || error?.message || '未知错误';
    setWsStatus(false, `错误：${msg}`);
    appendMessageToView({ role: 'assistant', content: `连接出错：${msg}` });
  });
}

function bindNavigation() {
  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.nav-item').forEach((item) => item.classList.remove('active'));
      document.querySelectorAll('.view').forEach((view) => view.classList.remove('active'));
      btn.classList.add('active');
      document.getElementById(`view-${btn.dataset.view}`)?.classList.add('active');
    });
  });
}

function bindResultTabs() {
  document.querySelectorAll('.result-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.result-tab').forEach((item) => item.classList.remove('active'));
      document.querySelectorAll('.result-view').forEach((view) => view.classList.remove('active'));
      btn.classList.add('active');
      document.getElementById(`result-${btn.dataset.resultView}`)?.classList.add('active');
    });
  });
}

function bindUiActions() {
  byId('send-btn')?.addEventListener('click', sendMessage);
  byId('btn-openclaw')?.addEventListener('click', openOpenClaw);
  byId('btn-reconnect')?.addEventListener('click', forceReconnect);
  byId('btn-settings')?.addEventListener('click', openSettings);
  byId('btn-clear-draft')?.addEventListener('click', () => setPrompt(''));
  byId('btn-save-note')?.addEventListener('click', saveCurrentNote);
  byId('btn-export-md')?.addEventListener('click', exportCurrentMarkdown);
  byId('btn-refresh-digest-cards')?.addEventListener('click', rebuildAllStructuredViews);
  byId('build-digest')?.addEventListener('click', () => { setPrompt(TEMPLATE_BUILDERS.digest()); autoFillTitle('digest'); });
  byId('build-deepdive')?.addEventListener('click', () => { setPrompt(TEMPLATE_BUILDERS.deepdive()); autoFillTitle('deepdive'); });
  byId('build-study')?.addEventListener('click', () => { setPrompt(TEMPLATE_BUILDERS.study()); autoFillTitle('study'); });
  byId('btn-demo-digest')?.addEventListener('click', () => injectDemoConversation('digest'));
  byId('btn-demo-deepdive')?.addEventListener('click', () => injectDemoConversation('deepdive'));
  byId('btn-demo-study')?.addEventListener('click', () => injectDemoConversation('study'));
  byId('btn-new-session')?.addEventListener('click', createNewSession);
  byId('btn-clear-session')?.addEventListener('click', clearCurrentSession);

  document.querySelectorAll('.template-trigger').forEach((btn) => {
    btn.addEventListener('click', () => {
      const type = btn.dataset.template;
      const builder = TEMPLATE_BUILDERS[type];
      if (builder) {
        setPrompt(builder());
        autoFillTitle(type);
        focusChat();
      }
      const targetNav = document.querySelector(`.nav-item[data-view="${type}"]`);
      targetNav?.click();
    });
  });

  byId('chat-messages')?.addEventListener('click', async (event) => {
    const btn = event.target.closest('button[data-msg-action]');
    if (!btn) return;
    const msgEl = btn.closest('.msg');
    if (!msgEl) return;
    const action = btn.dataset.msgAction;
    const messageId = msgEl.dataset.messageId || '';
    const text = msgEl.querySelector('.bubble')?.textContent || '';

    if (action === 'copy') {
      await copyText(text);
      setBanner('已复制到剪贴板');
      return;
    }

    if (action === 'edit') {
      const next = window.prompt('编辑消息内容', text);
      if (next == null) return;
      msgEl.querySelector('.bubble').textContent = next;
      await updateMessage(messageId, next);
      rebuildAllStructuredViews();
      return;
    }

    if (action === 'resend') {
      setPrompt(text);
      await sendMessage();
      return;
    }

    if (action === 'delete') {
      await deleteMessage(messageId, msgEl);
      rebuildAllStructuredViews();
    }
  });
}

function setupInput() {
  byId('chat-input')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  });
}

async function refreshStatus() {
  if (!electronAPI) return;
  try {
    const openclaw = await electronAPI.checkOpenClaw();
    setOpenClawStatus(!!openclaw.running, openclaw.running ? 'OpenClaw 在线' : (openclaw.error || 'OpenClaw 未运行'));
  } catch (error) {
    setOpenClawStatus(false, error?.message || 'OpenClaw 状态检测失败');
  }
  try {
    const ws = await electronAPI.wsGetStatus();
    wsConnected = !!ws.connected;
    textOf('session-key', ws.sessionKey || config.sessionKey || 'agent:main:main');
    setWsStatus(wsConnected, wsConnected ? '已连接' : (ws.lastError || '未连接'));
  } catch (error) {
    setWsStatus(false, error?.message || '状态获取失败');
  }
}

async function sendMessage() {
  const input = byId('chat-input');
  const sendBtn = byId('send-btn');
  const text = input?.value.trim();
  if (!text) return;

  if (!isElectron || !electronAPI) {
    appendMessageToView({ role: 'user', content: text });
    await persistUserMessage(text);
    input.value = '';
    await runDemoChat(text);
    return;
  }

  sendBtn.disabled = true;
  try {
    let status = await electronAPI.wsGetStatus();
    if (!status.connected) {
      setBanner('正在连接 OpenClaw...');
      await electronAPI.wsReconnect();
      await delay(1800);
      status = await electronAPI.wsGetStatus();
    }
    if (!status.connected) {
      appendMessageToView({ role: 'assistant', content: `无法连接到 OpenClaw：${status.lastError || '未知错误'}` });
      setWsStatus(false, status.lastError || '未连接');
      return;
    }

    appendMessageToView({ role: 'user', content: text });
    input.value = '';
    setTyping(true);
    const result = await electronAPI.wsSendMessage(text);
    if (!result.success) {
      setTyping(false);
      appendMessageToView({ role: 'assistant', content: `发送失败：${result.error || '未知错误'}` });
    } else if (result.sessionId) {
      currentSessionId = result.sessionId;
    }
  } catch (error) {
    setTyping(false);
    appendMessageToView({ role: 'assistant', content: `发送失败：${error?.message || String(error)}` });
  } finally {
    sendBtn.disabled = false;
    loadSessionList();
  }
}

async function runDemoChat(text) {
  setTyping(true);
  await delay(450);
  let response = '你好！我是大黄，zy论文助手已就绪。你可以输入关键词来查询论文、精读或生成学习总结。';
  const normalized = text.toLowerCase();
  if (/today|digest|paper|arxiv/.test(normalized)) response = DEMO_RESPONSES.digest;
  if (/deep|motivation|method|analysis/.test(normalized)) response = DEMO_RESPONSES.deepdive;
  if (/study|summary|notes|learn/.test(normalized)) response = DEMO_RESPONSES.study;
  appendMessageToView({ role: 'assistant', content: response });
  await persistAssistantMessage(response);
  setTyping(false);
  rebuildAllStructuredViews();
  saveWebSessionStore();
}

function injectDemoConversation(type) {
  const promptMap = {
    digest: '请给我一份今天的论文速递',
    deepdive: '请帮我精读一篇论文',
    study: '请帮我整理学习总结'
  };
  const prompt = promptMap[type] || '请生成演示内容';
  const response = DEMO_RESPONSES[type] || DEMO_RESPONSES.digest;
  appendMessageToView({ role: 'user', content: prompt });
  appendMessageToView({ role: 'assistant', content: response });
  persistUserMessage(prompt);
  persistAssistantMessage(response);
  autoFillTitle(type);
  rebuildAllStructuredViews();
  saveWebSessionStore();

  // Auto-switch to the corresponding result panel tab
  const tabMap = { digest: 'digest', deepdive: 'deepdive', study: 'study' };
  const targetTab = tabMap[type];
  if (targetTab) {
    const tabBtn = document.querySelector(`.result-tab[data-result-view="${targetTab}"]`);
    if (tabBtn) tabBtn.click();
  }
}

async function bootstrapElectronSessions() {
  await loadSessionList();
  if (!currentSessionId && sessions.length) currentSessionId = sessions[0].id;
  await loadSessionMessages();
}

function bootstrapWebSessions() {
  const store = loadWebSessionStore();
  sessions = store.sessions;
  currentSessionId = store.currentSessionId;
  messagesBySession = store.messagesBySession || {};
  renderSessionList();
  renderSessionMessages(getWebMessages(currentSessionId));
  if (!getWebMessages(currentSessionId).length) {
    const hello = '你好，我是大黄。欢迎使用 zy论文助手，支持会话管理和消息操作。';
    appendMessageToView({ role: 'assistant', content: hello });
    persistAssistantMessage(hello);
  }
}

async function loadSessionList() {
  if (isElectron && electronAPI?.sessionList) {
    const result = await electronAPI.sessionList();
    sessions = result?.sessions || [];
    currentSessionId = result?.currentSessionId || sessions[0]?.id || null;
  } else {
    const store = loadWebSessionStore();
    sessions = store.sessions;
    currentSessionId = store.currentSessionId;
    messagesBySession = store.messagesBySession || {};
  }
  renderSessionList();
}

async function loadSessionMessages() {
  if (!currentSessionId) return;
  currentAssistantBubble = null;
  currentRunId = null;
  if (isElectron && electronAPI?.wsGetHistory) {
    const messages = await electronAPI.wsGetHistory(currentSessionId);
    renderSessionMessages(Array.isArray(messages) ? messages : []);
    return;
  }
  renderSessionMessages(getWebMessages(currentSessionId));
}

function renderSessionList() {
  const container = byId('session-list');
  if (!container) return;
  if (!sessions.length) {
    container.innerHTML = '<p class="empty-text">暂无会话</p>';
    return;
  }
  container.innerHTML = sessions.map((session) => `
    <div class="session-item ${session.id === currentSessionId ? 'active' : ''}" data-session-id="${session.id}">
      <div class="session-main">
        <button class="small-btn" data-session-action="switch" data-session-id="${session.id}">${escapeHtml(session.title || '未命名会话')}</button>
        <span class="session-meta">${session.messageCount || 0} 条</span>
      </div>
      <div class="session-actions">
        <button class="small-btn" data-session-action="rename" data-session-id="${session.id}">重命名</button>
        <button class="small-btn" data-session-action="delete" data-session-id="${session.id}">删除</button>
      </div>
    </div>
  `).join('');

  container.querySelectorAll('button[data-session-action]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const action = btn.dataset.sessionAction;
      const sessionId = btn.dataset.sessionId;
      if (action === 'switch') await switchSession(sessionId);
      if (action === 'rename') await renameSession(sessionId);
      if (action === 'delete') await removeSession(sessionId);
    });
  });
}

async function switchSession(sessionId) {
  if (!sessionId || sessionId === currentSessionId) return;
  if (isElectron && electronAPI?.sessionSwitch) {
    const result = await electronAPI.sessionSwitch(sessionId);
    if (!result?.success) return;
    currentSessionId = result.currentSessionId;
    renderSessionMessages(result.messages || []);
    await loadSessionList();
    await refreshStatus();
    return;
  }
  currentSessionId = sessionId;
  saveWebSessionStore();
  renderSessionList();
  renderSessionMessages(getWebMessages(sessionId));
}

async function createNewSession() {
  if (isElectron && electronAPI?.sessionCreate) {
    const result = await electronAPI.sessionCreate('');
    if (!result?.success) return;
    currentSessionId = result.currentSessionId;
    await loadSessionList();
    await loadSessionMessages();
    await refreshStatus();
    return;
  }
  const store = loadWebSessionStore();
  const session = {
    id: `web-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    title: `新会话 ${formatDate(Date.now())}`,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    messageCount: 0
  };
  store.sessions.unshift(session);
  store.messagesBySession[session.id] = [];
  store.currentSessionId = session.id;
  sessions = store.sessions;
  currentSessionId = session.id;
  saveWebSessionStore(store);
  renderSessionList();
  renderSessionMessages([]);
}

async function renameSession(sessionId) {
  const session = sessions.find((item) => item.id === sessionId);
  if (!session) return;
  const nextTitle = window.prompt('输入新的会话名称', session.title || '');
  if (!nextTitle || !nextTitle.trim()) return;
  if (isElectron && electronAPI?.sessionRename) {
    await electronAPI.sessionRename({ id: sessionId, title: nextTitle.trim() });
    await loadSessionList();
    return;
  }
  session.title = nextTitle.trim();
  saveWebSessionStore();
  renderSessionList();
}

async function removeSession(sessionId) {
  if (!window.confirm('确认删除该会话吗？该操作不可恢复。')) return;
  if (isElectron && electronAPI?.sessionDelete) {
    const result = await electronAPI.sessionDelete(sessionId);
    if (!result?.success) return setBanner('至少保留一个会话。');
    currentSessionId = result.currentSessionId;
    await loadSessionList();
    await loadSessionMessages();
    await refreshStatus();
    rebuildAllStructuredViews();
    return;
  }
  const store = loadWebSessionStore();
  if (store.sessions.length <= 1) return setBanner('至少保留一个会话。');
  store.sessions = store.sessions.filter((item) => item.id !== sessionId);
  delete store.messagesBySession[sessionId];
  if (store.currentSessionId === sessionId) store.currentSessionId = store.sessions[0].id;
  sessions = store.sessions;
  currentSessionId = store.currentSessionId;
  saveWebSessionStore(store);
  renderSessionList();
  renderSessionMessages(getWebMessages(currentSessionId));
  rebuildAllStructuredViews();
}

async function clearCurrentSession() {
  if (!currentSessionId) return;
  if (!window.confirm('确认清空当前会话消息吗？')) return;
  if (isElectron && electronAPI?.sessionClear) {
    await electronAPI.sessionClear(currentSessionId);
  } else {
    const store = loadWebSessionStore();
    store.messagesBySession[currentSessionId] = [];
    saveWebSessionStore(store);
  }
  renderSessionMessages([]);
  rebuildAllStructuredViews();
  loadSessionList();
}

function renderSessionMessages(messages) {
  const container = byId('chat-messages');
  if (!container) return;
  container.innerHTML = '';
  const list = Array.isArray(messages) ? messages : [];
  const visible = list.length > MAX_RENDER_MESSAGES ? list.slice(-MAX_RENDER_MESSAGES) : list;
  visible.forEach((msg) => appendMessageToView(msg, { skipScroll: true }));
  rebuildAllStructuredViews();
  if (list.length > visible.length) {
    setBanner(`当前会话消息较多，仅渲染最近 ${visible.length} 条以保证交互流畅。`);
  }
  scrollBottom();
}

function appendMessageToView(msg, options = {}) {
  const role = msg.role === 'user' ? 'user' : 'assistant';
  const text = String(msg.content || '');
  const messageId = msg.id || `local-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const container = byId('chat-messages');
  const item = document.createElement('div');
  item.className = `msg ${role}`;
  item.dataset.messageId = messageId;
  item.innerHTML = `
    <div class="avatar">${role === 'user' ? '👤' : '🐕'}</div>
    <div class="msg-wrap">
      <div class="bubble"></div>
      <div class="msg-actions">
        <button class="small-btn" data-msg-action="copy">复制</button>
        <button class="small-btn" data-msg-action="edit">编辑</button>
        <button class="small-btn" data-msg-action="resend">重发</button>
        <button class="small-btn" data-msg-action="delete">删除</button>
      </div>
    </div>
  `;
  item.querySelector('.bubble').textContent = text;
  container.appendChild(item);
  if (!options.skipScroll) scrollBottom();
  return item;
}

async function persistUserMessage(text) {
  if (isElectron) return;
  const store = loadWebSessionStore();
  const messages = store.messagesBySession[currentSessionId] || [];
  messages.push({ id: `web-msg-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, role: 'user', content: text, timestamp: Date.now() });
  store.messagesBySession[currentSessionId] = messages;
  saveWebSessionStore(store);
}

async function persistAssistantMessage(text) {
  if (isElectron) return;
  const store = loadWebSessionStore();
  const messages = store.messagesBySession[currentSessionId] || [];
  messages.push({ id: `web-msg-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, role: 'assistant', content: text, timestamp: Date.now() });
  store.messagesBySession[currentSessionId] = messages;
  saveWebSessionStore(store);
}

async function deleteMessage(messageId, messageEl) {
  if (!messageId) return;
  if (isElectron && electronAPI?.sessionMessageDelete) {
    await electronAPI.sessionMessageDelete({ sessionId: currentSessionId, messageId });
  } else {
    const store = loadWebSessionStore();
    const messages = store.messagesBySession[currentSessionId] || [];
    store.messagesBySession[currentSessionId] = messages.filter((item) => item.id !== messageId);
    saveWebSessionStore(store);
  }
  messageEl?.remove();
  loadSessionList();
}

async function updateMessage(messageId, content) {
  if (!messageId) return;
  if (isElectron && electronAPI?.sessionMessageUpdate) {
    await electronAPI.sessionMessageUpdate({ sessionId: currentSessionId, messageId, content });
    return;
  }
  const store = loadWebSessionStore();
  const messages = store.messagesBySession[currentSessionId] || [];
  const target = messages.find((item) => item.id === messageId);
  if (!target) return;
  target.content = content;
  target.timestamp = Date.now();
  saveWebSessionStore(store);
}

function loadWebSessionStore() {
  try {
    const raw = localStorage.getItem(webSessionStoreKey);
    if (!raw) throw new Error('empty');
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed.sessions) || !parsed.sessions.length) throw new Error('invalid');
    if (!parsed.messagesBySession || typeof parsed.messagesBySession !== 'object') throw new Error('invalid');
    if (!parsed.currentSessionId || !parsed.sessions.some((s) => s.id === parsed.currentSessionId)) parsed.currentSessionId = parsed.sessions[0].id;
    return parsed;
  } catch {
    const sessionId = `web-${Date.now()}`;
    return {
      sessions: [{ id: sessionId, title: '默认会话', createdAt: Date.now(), updatedAt: Date.now(), messageCount: 0 }],
      currentSessionId: sessionId,
      messagesBySession: { [sessionId]: [] }
    };
  }
}

function saveWebSessionStore(input) {
  const store = input || (() => {
    const existing = loadWebSessionStore();
    existing.sessions = sessions;
    existing.currentSessionId = currentSessionId;
    existing.messagesBySession[currentSessionId] = buildMessagesBySessionFromDom();
    return existing;
  })();
  store.sessions = (store.sessions || []).map((session) => ({
    ...session,
    messageCount: (store.messagesBySession?.[session.id] || []).length
  }));
  localStorage.setItem(webSessionStoreKey, JSON.stringify(store));
  sessions = store.sessions;
  currentSessionId = store.currentSessionId;
  messagesBySession = store.messagesBySession || {};
}

function getWebMessages(sessionId) {
  const store = loadWebSessionStore();
  return Array.isArray(store.messagesBySession[sessionId]) ? store.messagesBySession[sessionId] : [];
}

function buildMessagesBySessionFromDom() {
  return Array.from(document.querySelectorAll('#chat-messages .msg')).map((el) => ({
    id: el.dataset.messageId || `web-msg-${Date.now()}`,
    role: el.classList.contains('user') ? 'user' : 'assistant',
    content: el.querySelector('.bubble')?.textContent || '',
    timestamp: Date.now()
  }));
}

async function copyText(text) {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text || '');
    return;
  }
  const input = document.createElement('textarea');
  input.value = text || '';
  document.body.appendChild(input);
  input.select();
  document.execCommand('copy');
  input.remove();
}

async function saveCurrentNote() {
  const content = collectMarkdown();
  if (!content.trim()) return setBanner('当前没有可保存的内容。');
  if (!electronAPI) return setBanner('网页预览模式下不能真正保存笔记。');
  const payload = { title: valueOf('note-title') || `zy论文助手笔记 ${formatDate(Date.now())}`, content };
  const result = await electronAPI.notesSave(payload);
  if (result?.success) {
    setBanner('已保存到本地笔记。');
    await loadNotes();
  } else setBanner(`保存失败：${result?.error || '未知错误'}`);
}

async function exportCurrentMarkdown() {
  const content = collectMarkdown();
  if (!content.trim()) return setBanner('当前没有可导出的内容。');
  if (!electronAPI) return setBanner('网页预览模式下不能真正导出 Markdown。');
  const result = await electronAPI.exportMarkdown({ title: valueOf('note-title') || `论文助手笔记 ${formatDate(Date.now())}`, content });
  if (result?.success) setBanner(`Markdown 已导出：${result.filePath}`);
  else if (!result?.canceled) setBanner(`导出失败：${result?.error || '未知错误'}`);
}

async function loadNotes() {
  if (!electronAPI) return renderNotes();
  const result = await electronAPI.notesList();
  savedNotes = result?.notes || [];
  renderNotes();
}

function rebuildAllStructuredViews() {
  rebuildDigestCardsFromChat();
  rebuildDeepDivePanelFromChat();
  rebuildStudyPanelFromChat();
}

function assistantMergedText() {
  return Array.from(document.querySelectorAll('#chat-messages .msg.assistant .bubble')).map((el) => el.textContent || '').filter(Boolean).slice().reverse().join('\n\n');
}

function rebuildDigestCardsFromChat() {
  digestCardsCache = parseDigestCards(assistantMergedText());
  renderDigestCards();
}

function rebuildDeepDivePanelFromChat() {
  deepDiveSectionsCache = parseStructuredSections(assistantMergedText(), [
    ['研究背景与动机', '动机'],
    ['核心创新点', '创新'],
    ['方法论', '方法'],
    ['实验与结果', '实验'],
    ['局限性与启发', '局限'],
    ['给我的阅读建议', '阅读建议']
  ]);
  renderStructuredPanel('deepdive-panel', deepDiveSectionsCache, '还没有检测到精读结构化结果');
}

function rebuildStudyPanelFromChat() {
  studySectionsCache = parseStructuredSections(assistantMergedText(), [
    ['学习主题概览', '主题概览'],
    ['核心知识点拆解', '知识点'],
    ['容易混淆或最难理解的点', '难点'],
    ['与相关方法/论文的对比', '对比'],
    ['我目前已经掌握了什么', '已掌握'],
    ['我还缺什么', '未掌握'],
    ['下一步建议', '下一步']
  ]);
  renderStructuredPanel('study-panel', studySectionsCache, '还没有检测到学习总结结构化结果');
}

function parseDigestCards(text) {
  if (!text) return [];
  const normalized = text.replace(/\r/g, '');
  const blocks = normalized.split(/\n(?=(?:\d+[\.、]|[-*]\s*标题|###|##)\s*)/).map((item) => item.trim()).filter((item) => item.length > 30);
  const cards = [];
  for (const block of blocks) {
    const lines = block.split('\n').map((line) => line.trim()).filter(Boolean);
    const titleLine = lines.find((line) => /标题|^\d+[\.、]|^#+\s*/.test(line)) || lines[0] || '';
    const linkMatch = block.match(/https?:\/\/[^\s)]+/);
    const summaryLine = lines.find((line) => /一句话总结|摘要|总结/.test(line));
    const recommendLine = lines.find((line) => /推荐理由|为什么值得看|亮点/.test(line));
    const audienceLine = lines.find((line) => /适合谁读|适合人群|推荐给/.test(line));
    const title = titleLine.replace(/^#+\s*/, '').replace(/^\d+[\.、]\s*/, '').replace(/^[-*]\s*/, '').replace(/^标题[:：]?\s*/, '').trim();
    if (!title || title.length < 6) continue;
    cards.push({
      title,
      link: linkMatch ? linkMatch[0] : '',
      summary: cleanField(summaryLine, ['一句话总结', '摘要', '总结']) || extractFallback(lines, titleLine),
      recommendation: cleanField(recommendLine, ['推荐理由', '为什么值得看', '亮点']),
      audience: cleanField(audienceLine, ['适合谁读', '适合人群', '推荐给'])
    });
  }
  return dedupeCards(cards).slice(0, 8);
}

function parseStructuredSections(text, labels) {
  if (!text) return [];
  const result = [];
  
  const allHeaders = labels.flatMap(([title, alias]) => [title, alias].filter(Boolean));
  const headerPattern = allHeaders.map(h => escapeRegExp(h)).join('|');
  const stopCondition = `(?=\\n(?:\\s*(?:#{1,6}\\s+|[-*]\\s+|\\d+[\\.、]\\s*)?(?:\\*\\*)?(?:${headerPattern})(?:\\*\\*)?[:：]?\\s*)|$)`;

  for (const [title, alias] of labels) {
    for (const key of [title, alias]) {
      if (!key) continue;
      const regex = new RegExp(`(?:^|\\n)\\s*(?:#{1,6}\\s+|[-*]\\s+|\\d+[\\.、]\\s*)?(?:\\*\\*)?${escapeRegExp(key)}(?:\\*\\*)?[:：]?\\s*([\\s\\S]*?)${stopCondition}`, 'i');
      const match = text.match(regex);
      if (match && match[1]?.trim()) {
        result.push({ title, content: match[1].trim() });
        break; // Stop looking for alias if title matched
      }
    }
  }
  return result;
}

function renderDigestCards() {
  const container = byId('digest-cards');
  if (!container) return;
  if (!digestCardsCache.length) {
    container.innerHTML = '<div class="digest-empty">还没有检测到可渲染的论文速递内容</div>';
    return;
  }
  container.innerHTML = digestCardsCache.map((card, index) => `
    <article class="digest-card">
      <div class="digest-tags">
        <span class="digest-tag">TOP ${index + 1}</span>
        ${card.audience ? `<span class="digest-tag">${escapeHtml(card.audience)}</span>` : ''}
      </div>
      <h4>${escapeHtml(card.title)}</h4>
      ${card.link ? `<p><a class="digest-link" href="#" data-link="${escapeHtml(card.link)}">${escapeHtml(card.link)}</a></p>` : ''}
      ${card.summary ? `<p><strong>一句话总结：</strong>${escapeHtml(card.summary)}</p>` : ''}
      ${card.recommendation ? `<p><strong>推荐理由：</strong>${escapeHtml(card.recommendation)}</p>` : ''}
    </article>
  `).join('');
  container.querySelectorAll('[data-link]').forEach((el) => el.addEventListener('click', async (event) => {
    event.preventDefault();
    const url = el.getAttribute('data-link');
    if (url && electronAPI?.openExternal) await electronAPI.openExternal(url);
  }));
}

function renderStructuredPanel(id, sections, emptyText) {
  const container = byId(id);
  if (!container) return;
  if (!sections.length) {
    container.innerHTML = `<div class="structured-empty">${emptyText}</div>`;
    return;
  }
  container.innerHTML = sections.map((item) => `
    <section class="structured-item">
      <h4>${escapeHtml(item.title)}</h4>
      <p>${escapeHtml(item.content)}</p>
    </section>
  `).join('');
}

function renderNotes() {
  const container = byId('notes-list');
  if (!container) return;
  if (!savedNotes.length) {
    container.innerHTML = '<p class="empty-text">还没有保存的笔记</p>';
    return;
  }
  container.innerHTML = savedNotes.slice(0, 12).map((note) => `
    <div class="note-item">
      <div class="note-item-title">${escapeHtml(note.title || '未命名笔记')}</div>
      <div class="note-item-meta">更新于 ${formatDate(note.updatedAt)}</div>
      <div class="note-item-actions">
        <button class="small-btn" data-action="load" data-id="${note.id}">载入</button>
        <button class="small-btn" data-action="export" data-id="${note.id}">导出</button>
        <button class="small-btn" data-action="delete" data-id="${note.id}">删除</button>
      </div>
    </div>
  `).join('');
  container.querySelectorAll('button[data-action]').forEach((btn) => btn.addEventListener('click', async () => {
    const action = btn.dataset.action;
    const note = savedNotes.find((item) => item.id === btn.dataset.id);
    if (!note) return;
    if (action === 'load') loadNoteIntoEditor(note);
    if (action === 'export') {
      if (!electronAPI) return;
      const result = await electronAPI.exportMarkdown({ title: note.title, content: note.content || '' });
      if (result?.success) setBanner(`Markdown 已导出：${result.filePath}`);
    }
    if (action === 'delete') {
      if (!electronAPI) return;
      await electronAPI.notesDelete(note.id);
      await loadNotes();
      setBanner('笔记已删除。');
    }
  }));
}

function loadNoteIntoEditor(note) {
  byId('note-title').value = note.title || '';
  byId('chat-input').value = note.content || '';
  focusChat();
  setBanner('已把笔记内容载入编辑区。');
}

async function openOpenClaw() {
  if (!electronAPI) return setBanner('网页预览模式下不能直接启动 OpenClaw。');
  setBanner('正在启动 OpenClaw…');
  await electronAPI.openOpenClaw();
  await delay(1500);
  await refreshStatus();
}

async function forceReconnect() {
  if (!electronAPI) return setBanner('网页预览模式下无法重连。');
  setBanner('正在重新连接…');
  await electronAPI.wsReconnect();
  await delay(1200);
  await refreshStatus();
}

function openSettings() {
  if (!electronAPI) return setBanner('网页预览模式下设置不可用。');
  electronAPI.openSettings();
}

function setPrompt(text) { byId('chat-input').value = text || ''; focusChat(); }

function autoFillTitle(type) {
  const titleInput = byId('note-title');
  if (!titleInput || titleInput.value.trim()) return;
  const map = {
    digest: `每日论文速递 ${formatDate(Date.now())}`,
    deepdive: `论文精读 ${formatDate(Date.now())}`,
    study: `学习总结 ${formatDate(Date.now())}`
  };
  titleInput.value = map[type] || '';
}

function collectMarkdown() {
  const title = valueOf('note-title') || `zy论文助手笔记 ${formatDate(Date.now())}`;
  const messages = Array.from(document.querySelectorAll('#chat-messages .msg')).map((msg) => {
    const role = msg.classList.contains('user') ? '用户' : '大黄';
    const text = msg.querySelector('.bubble')?.textContent || '';
    return `## ${role}\n\n${text}`;
  }).join('\n\n');
  const draft = valueOf('chat-input');
  return `# ${title}\n\n${messages}${draft ? `\n\n## 当前草稿\n\n${draft}` : ''}\n`;
}

function focusChat() { byId('chat-input')?.focus(); }
function setBanner(text) { textOf('banner', text); }
function setModeText(text) { textOf('mode-text', text); }
function setOpenClawStatus(ok, text) { byId('openclaw-dot').className = `dot ${ok ? 'online' : 'offline'}`; textOf('openclaw-text', text); }
function setWsStatus(ok, text) { byId('ws-dot').className = `dot ${ok ? 'online' : 'offline'}`; textOf('ws-text', text); }
function setTyping(show) { const el = byId('typing-text'); if (el) el.style.display = show ? 'block' : 'none'; }

function addMessage(role, text) {
  return appendMessageToView({ role, content: text });
}

function scrollBottom() { const container = byId('chat-messages'); if (container) container.scrollTop = container.scrollHeight; }
function byId(id) { return document.getElementById(id); }
function valueOf(id) { return byId(id)?.value?.trim() || ''; }
function textOf(id, text) { const el = byId(id); if (el) el.textContent = text; }
function formatDate(ts) { const d = new Date(ts || Date.now()); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')} ${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`; }
function escapeHtml(text) { return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'); }
function escapeRegExp(text) { return String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
function cleanField(line, prefixes) { if (!line) return ''; let result = line; prefixes.forEach((p) => { result = result.replace(new RegExp(`^[-*]?\\s*${p}[:：]?\\s*`), ''); }); return result.trim(); }
function extractFallback(lines, titleLine) { return lines.find((line) => line !== titleLine && !/推荐理由|适合谁读|标题|链接/.test(line)) || ''; }
function dedupeCards(cards) { const seen = new Set(); return cards.filter((card) => { const key = (card.title || '').toLowerCase(); if (!key || seen.has(key)) return false; seen.add(key); return true; }); }
function delay(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }

window.sendMessage = sendMessage;

})();

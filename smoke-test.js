const WebSocket = require('ws');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

function uuid() {
  return crypto.randomUUID();
}

function readGatewayToken() {
  const p = path.join(os.homedir(), '.openclaw', 'openclaw.json');
  const raw = JSON.parse(fs.readFileSync(p, 'utf8'));
  return (raw.gateway && raw.gateway.auth && raw.gateway.auth.token) ||
         (raw.gateway && raw.gateway.token) ||
         (raw.auth && raw.auth.token) ||
         raw.token || '';
}

async function main() {
  const token = readGatewayToken();
  if (!token) throw new Error('未找到 gateway token');

  const ws = new WebSocket('ws://127.0.0.1:18789/', {
    headers: {
      Origin: 'http://127.0.0.1:18789',
      'User-Agent': 'PaperAssistantSmokeTest/1.0'
    }
  });

  const pending = new Map();
  let gotHello = false;
  let gotSend = false;

  const req = (method, params, timeoutMs = 15000) => new Promise((resolve, reject) => {
    const id = uuid();
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`timeout: ${method}`));
    }, timeoutMs);
    pending.set(id, { resolve, reject, timer });
    ws.send(JSON.stringify({ type: 'req', id, method, params }));
  });

  ws.on('message', async (buf) => {
    const msg = JSON.parse(buf.toString());

    if (msg.type === 'event' && msg.event === 'connect.challenge') {
      try {
        const hello = await req('connect', {
          minProtocol: 3,
          maxProtocol: 3,
          client: {
            id: 'gateway-client',
            version: '1.0.0-smoke',
            platform: process.platform,
            mode: 'backend',
            instanceId: uuid()
          },
          role: 'operator',
          scopes: ['operator.admin', 'operator.approvals', 'operator.pairing'],
          caps: ['tool-events'],
          auth: { token }
        });
        gotHello = true;
        console.log('hello-ok', hello.protocol || hello.type || 'ok');

        const sent = await req('chat.send', {
          sessionKey: 'agent:main:main',
          message: '请只回复：SMOKE_TEST_OK',
          deliver: false,
          idempotencyKey: uuid()
        }, 30000);
        gotSend = true;
        console.log('chat.send ok', sent.runId || sent.status || 'ok');
        setTimeout(() => ws.close(), 1000);
      } catch (err) {
        console.error('smoke test failed:', err.message);
        process.exit(1);
      }
      return;
    }

    if (msg.type === 'res' && pending.has(msg.id)) {
      const item = pending.get(msg.id);
      pending.delete(msg.id);
      clearTimeout(item.timer);
      if (msg.ok === false || msg.error) {
        item.reject(new Error((msg.error && (msg.error.message || msg.error)) || 'request failed'));
      } else {
        item.resolve(msg.payload || msg);
      }
    }
  });

  ws.on('open', () => console.log('ws open'));
  ws.on('close', () => {
    if (gotHello && gotSend) {
      console.log('smoke test passed');
      process.exit(0);
    }
    process.exit(1);
  });
  ws.on('error', (err) => {
    console.error('ws error:', err.message);
    process.exit(1);
  });
}

main().catch((err) => {
  console.error(err.message || String(err));
  process.exit(1);
});

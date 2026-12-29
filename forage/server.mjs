// Serves forage's page to Home Assistant's sidebar and keeps it in step with one Home Assistant to-do list.
// No packages: Node has the web server, WebSocket client and fetch built in.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { extname, join, basename } from 'node:path';
import { fileURLToPath } from 'node:url';

const env = process.env;
const WWW = join(fileURLToPath(new URL('.', import.meta.url)), 'www');
const HA_WS = env.HA_WS ?? 'ws://supervisor/core/websocket';
const HA_API = env.HA_API ?? 'http://supervisor/core/api';
const TOKEN = env.SUPERVISOR_TOKEN ?? '';
// Home Assistant's proxy, which has already checked that the person is signed in
const ALLOWED = env.ALLOWED_IP ?? '172.30.32.2';
const LIST = (() => {
  try { return JSON.parse(readFileSync(env.OPTIONS ?? '/data/options.json', 'utf8')).list || 'todo.shopping_list'; } catch { return 'todo.shopping_list'; }
})();

/* ---------- what the pages see ---------- */
let state = { rev: Date.now(), items: null, problem: 'connecting' };
let waiting = [];
function set(next) {
  state = { ...state, ...next, rev: state.rev + 1 };
  const all = waiting;
  waiting = [];
  all.forEach((go) => go());
}

/* ---------- Home Assistant ---------- */
let ws = null;
let ready = false;
let nextId = 1;
let retry;
const calls = new Map();
let feed = 0;

function send(msg) {
  return new Promise((resolve, reject) => {
    if (!ready) return reject(new Error('Home Assistant is not connected yet. Try again in a moment.'));
    const id = nextId++;
    const timer = setTimeout(() => { calls.delete(id); reject(new Error('Home Assistant did not answer.')); }, 10_000);
    calls.set(id, { resolve, reject, timer });
    ws.send(JSON.stringify({ id, ...msg }));
  });
}

async function follow() {
  clearTimeout(retry);
  feed = nextId;
  try {
    await send({ type: 'todo/item/subscribe', entity_id: LIST });
  } catch (e) {
    if (!ready) return;
    set({ items: null, problem: e.code === 'invalid_entity_id' || /not found/i.test(e.message) ? 'missing' : e.message });
    // the list may be added later, or its integration may still be starting
    retry = setTimeout(follow, 5000);
  }
}

function connect() {
  const sock = new WebSocket(HA_WS);
  ws = sock;
  sock.onmessage = ({ data }) => {
    const got = JSON.parse(data);
    for (const m of Array.isArray(got) ? got : [got]) {
      if (m.type === 'auth_required') sock.send(JSON.stringify({ type: 'auth', access_token: TOKEN }));
      else if (m.type === 'auth_ok') { ready = true; nextId = 1; follow(); }
      else if (m.type === 'auth_invalid') console.error('Home Assistant refused the sign-in');
      else if (m.type === 'event' && m.id === feed) set({ items: m.event.items, problem: '' });
      else if (m.type === 'result' && calls.has(m.id)) {
        const c = calls.get(m.id);
        calls.delete(m.id);
        clearTimeout(c.timer);
        if (m.success) c.resolve(m.result);
        else c.reject(Object.assign(new Error(m.error?.message ?? 'Home Assistant refused.'), { code: m.error?.code }));
      }
    }
  };
  sock.onclose = () => {
    if (ws !== sock) return;
    ready = false;
    clearTimeout(retry);
    for (const c of calls.values()) { clearTimeout(c.timer); c.reject(new Error('Home Assistant disconnected.')); }
    calls.clear();
    if (state.problem !== 'connecting') set({ problem: 'connecting' });
    setTimeout(connect, 3000);
  };
  sock.onerror = () => {};
}
connect();

const service = (name, data) => send({ type: 'call_service', domain: 'todo', service: name, service_data: data, target: { entity_id: LIST } });
const text = (v) => (typeof v === 'string' ? v.trim().slice(0, 255) : '');

/** Adds Home Assistant's own Shopping list integration, the way its settings page does. */
async function setup() {
  const post = async (path, body) => {
    const r = await fetch(`${HA_API}/config/config_entries/flow${path}`, { method: 'POST', headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' }, body: JSON.stringify(body) });
    if (!r.ok) throw new Error(`Home Assistant answered ${r.status}.`);
    return r.json();
  };
  let step = await post('', { handler: 'shopping_list' });
  if (step.type === 'form') step = await post(`/${step.flow_id}`, {});
  if (step.type !== 'create_entry' && step.reason !== 'single_instance_allowed' && step.reason !== 'already_configured') throw new Error('Home Assistant did not add the list.');
  follow();
}

const actions = {
  add: async ({ items }) => {
    const names = (Array.isArray(items) ? items : []).map(text).filter(Boolean).slice(0, 200);
    for (let i = 0; i < names.length; i++) {
      try { await service('add_item', { item: names[i] }); } catch (e) { throw Object.assign(e, { left: names.slice(i) }); }
    }
  },
  status: ({ uid, status }) => service('update_item', { item: text(uid), status: status === 'completed' ? 'completed' : 'needs_action' }),
  remove: ({ uid }) => service('remove_item', { item: [text(uid)] }),
  clear: () => service('remove_completed_items', {}),
  setup,
};

/* ---------- web server ---------- */
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };
const json = (res, code, body) => res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(body));

const server = createServer(async (req, res) => {
  try {
    if (req.socket.remoteAddress?.replace('::ffff:', '') !== ALLOWED) return json(res, 403, { error: 'Open forage from Home Assistant.' });
    const url = new URL(req.url, 'http://x');
    if (url.pathname === '/api/list' && req.method === 'GET') {
      // answers when something changes, or after 25 seconds, so every screen stays live through any proxy
      if (Number(url.searchParams.get('rev')) === state.rev) {
        await new Promise((go) => {
          const done = () => { clearTimeout(t); waiting = waiting.filter((w) => w !== done); go(); };
          const t = setTimeout(done, 25_000);
          waiting.push(done);
          res.on('close', done);
        });
      }
      return json(res, 200, { ...state, list: LIST });
    }
    if (url.pathname === '/api/list' && req.method === 'POST') {
      if (!req.headers['content-type']?.startsWith('application/json')) return json(res, 415, { error: 'Send JSON.' });
      let body = '';
      for await (const chunk of req) { body += chunk; if (body.length > 200_000) return json(res, 413, { error: 'That is too long.' }); }
      let msg;
      try { msg = JSON.parse(body); } catch { return json(res, 400, { error: 'Send JSON.' }); }
      if (!Object.hasOwn(actions, msg?.action)) return json(res, 400, { error: 'Unknown action.' });
      try { await actions[msg.action](msg); return json(res, 200, { ok: true }); }
      catch (e) { return json(res, 502, { error: e.message, left: e.left }); }
    }
    const file = url.pathname === '/' ? 'index.html' : basename(url.pathname);
    const type = TYPES[extname(file)];
    if (req.method !== 'GET' || !type || url.pathname !== (file === 'index.html' && url.pathname === '/' ? '/' : `/${file}`)) return json(res, 404, { error: 'Not found' });
    const data = await readFile(join(WWW, file)).catch(() => null);
    if (!data) return json(res, 404, { error: 'Not found' });
    res.writeHead(200, { 'content-type': type, 'cache-control': 'no-cache' }).end(data);
  } catch (e) {
    console.error(e);
    if (!res.headersSent) json(res, 500, { error: 'Something went wrong.' });
  }
});
server.listen(Number(env.PORT ?? 8099), () => console.log(`forage is following ${LIST}`));
for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => process.exit(0));

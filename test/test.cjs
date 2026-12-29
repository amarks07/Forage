// Runs the real server and page against a stand-in for Home Assistant.
const { chromium } = require('playwright');
const { WebSocketServer } = require('ws');
const http = require('http'), fs = require('fs'), os = require('os'), path = require('path');
const { spawn } = require('child_process');
const app = path.join(__dirname, '..', 'forage');
let bad = 0;
const ok = (name, pass, x = '') => { if (!pass) bad++; console.log(pass ? 'ok  ' : 'FAIL', name, pass ? '' : x); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/* Home Assistant */
let exists = false, items = [{ uid: 'a', summary: 'Milk', status: 'needs_action' }, { uid: 'b', summary: 'Eggs', status: 'needs_action' }], n = 0, flows = [], calls = [];
const subs = new Set();
const push = () => subs.forEach((s) => s.ws.send(JSON.stringify({ id: s.id, type: 'event', event: { items } })));
const ha = http.createServer(async (q, r) => {
  let b = ''; for await (const c of q) b += c;
  flows.push([q.url, q.headers.authorization, b]);
  const first = q.url.endsWith('/flow');
  if (!first) exists = true;
  r.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(first ? { type: 'form', flow_id: 'f1' } : { type: 'create_entry' }));
});
new WebSocketServer({ server: ha }).on('connection', (ws) => {
  ws.send(JSON.stringify({ type: 'auth_required' }));
  ws.on('close', () => subs.forEach((s) => s.ws === ws && subs.delete(s)));
  ws.on('message', (d) => {
    const m = JSON.parse(d), done = (error) => ws.send(JSON.stringify({ id: m.id, type: 'result', success: !error, error }));
    if (m.type === 'auth') return ws.send(JSON.stringify({ type: m.access_token === 'secret' ? 'auth_ok' : 'auth_invalid' }));
    if (m.type === 'todo/item/subscribe') {
      if (!exists) return done({ code: 'invalid_entity_id', message: 'To-do list entity not found' });
      subs.add({ ws, id: m.id }); done(); return push();
    }
    calls.push([m.service, m.service_data, m.target.entity_id]);
    const v = m.service_data.item;
    if (v === 'Refuse me') return done({ code: 'x', message: 'Home Assistant said no' });
    if (m.service === 'add_item') items = [...items, { uid: 'n' + n++, summary: v, status: 'needs_action' }];
    if (m.service === 'update_item') items = items.map((i) => (i.uid === v ? { ...i, status: m.service_data.status } : i));
    if (m.service === 'remove_item') items = items.filter((i) => !v.includes(i.uid));
    if (m.service === 'remove_completed_items') items = items.filter((i) => i.status !== 'completed');
    done(); push();
  });
});

(async () => {
  const lib = path.join(__dirname, 'shots'); fs.mkdirSync(lib, { recursive: true });
  await new Promise((r) => ha.listen(0, '127.0.0.1', r));
  const at = ha.address().port, options = path.join(os.tmpdir(), 'forage-options.json');
  fs.writeFileSync(options, JSON.stringify({ list: 'todo.shopping_list' }));
  const start = (port, more = {}) => spawn(process.execPath, [path.join(app, 'server.mjs')], { stdio: 'inherit', env: { ...process.env, PORT: port, HA_WS: `ws://127.0.0.1:${at}`, HA_API: `http://127.0.0.1:${at}/api`, SUPERVISOR_TOKEN: 'secret', ALLOWED_IP: '127.0.0.1', OPTIONS: options, ...more } });
  const server = start(8471), shut = start(8472, { ALLOWED_IP: '172.30.32.2' });
  await wait(900);
  ok('other addresses are refused', (await fetch('http://127.0.0.1:8472/')).status === 403);
  shut.kill();
  ok('nothing outside the page folder', (await fetch('http://127.0.0.1:8471/..%2fserver.mjs')).status === 404 && (await fetch('http://127.0.0.1:8471/server.mjs')).status === 404);

  // served under a long prefix, the way Home Assistant does it
  const proxy = http.createServer((q, r) => {
    const p = '/api/hassio_ingress/token';
    if (!q.url.startsWith(p)) return r.writeHead(404).end();
    q.pipe(http.request({ port: 8471, host: '127.0.0.1', path: q.url.slice(p.length), method: q.method, headers: q.headers }, (a) => { r.writeHead(a.statusCode, a.headers); a.pipe(r); }));
  }).listen(8473);
  const url = 'http://127.0.0.1:8473/api/hassio_ingress/token/';
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH });
  const page = await browser.newPage({ viewport: { width: 412, height: 800 } });
  page.setDefaultTimeout(9000);
  page.on('pageerror', (e) => ok('page error: ' + e.message, false));
  const names = (l) => page.getByRole('list', { name: l }).getByRole('checkbox').allInnerTexts();
  await page.goto(url);
  await page.getByRole('button', { name: 'Set it up for me' }).click();
  await page.getByText('2 things to buy').waitFor();
  ok('turns the list on', flows.length === 2 && flows[0][1] === 'Bearer secret' && flows[0][2].includes('shopping_list') && flows[1][0].endsWith('/flow/f1'), JSON.stringify(flows));

  const box = page.getByRole('textbox', { name: 'Add to the list' });
  await box.fill('- 2 onions\n\n• 1 1/2 cups rice');
  await page.getByRole('button', { name: 'Add' }).click();
  await page.getByText('4 things to buy').waitFor();
  ok('pasted lines become items', (await names('To buy')).join('|') === 'Milk|Eggs|2 onions|1 1/2 cups rice');
  await page.getByRole('checkbox', { name: 'Milk' }).click();
  await page.getByText('3 things to buy').waitFor();
  ok('ticked item moves to the cart', (await names('In the cart')).includes('Milk'));
  await page.screenshot({ path: lib + '/phone.png' });

  const two = await browser.newPage({ viewport: { width: 1100, height: 700 }, colorScheme: 'dark' });
  await two.goto(url);
  await two.getByText('3 things to buy').waitFor();
  await two.screenshot({ path: lib + '/wall-dark.png' });
  await page.getByRole('button', { name: 'Remove Eggs' }).click();
  await two.getByText('2 things to buy').waitFor();
  ok('another screen updates by itself', true);
  await page.getByRole('button', { name: 'Clear these' }).click();
  await page.getByRole('list', { name: 'In the cart' }).waitFor({ state: 'hidden' });
  ok('cart cleared', (await names('To buy')).join('|') === '2 onions|1 1/2 cups rice');

  await box.fill('Tea\nRefuse me\nJam');
  await page.getByRole('button', { name: 'Add' }).click();
  await page.getByRole('alert').waitFor();
  ok('what was not added is kept', (await box.inputValue()) === 'Refuse me\nJam', await box.inputValue());
  ok('only the chosen list is touched', calls.every((c) => c[2] === 'todo.shopping_list'));

  subs.forEach((s) => s.ws.close());
  await page.getByText('Connecting…').waitFor();
  items = [...items, { uid: 'z', summary: 'Added by voice', status: 'needs_action' }];
  await page.getByText('Added by voice').waitFor();
  ok('comes back after Home Assistant restarts', true);
  items = []; push();
  await page.getByText('Nothing to buy.').waitFor();
  await page.screenshot({ path: lib + '/empty.png' });
  ok('fits a small phone', await page.setViewportSize({ width: 340, height: 700 }).then(() => page.evaluate(() => document.documentElement.scrollWidth <= 340)));

  await browser.close(); server.kill();
  console.log(bad ? bad + ' failed' : 'all passed');
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

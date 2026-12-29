// Runs the app in a page that plays the part of Haus Marks and Home Assistant.
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..', 'forage');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json' };
const host = `<body style="margin:0;background:#dde"><script>
const items=[['Milk'],['Eggs'],['Coffee','completed']].map(([summary,status='needs_action'],i)=>({uid:'u'+i,summary,status}));let list=items,n=9;window.calls=[];
const page=new URLSearchParams(location.search);
const f=document.createElement('iframe');f.src='/app/'+(page.get('p')||'index.html');f.style='border:0;width:100vw;height:98vh';document.body.append(f);
const send=x=>f.contentWindow.postMessage({gh:1,...x},'*');const push=()=>send({event:'todo',payload:{entity_id:'todo.shopping_list',items:list}});
addEventListener('message',({data:m})=>{const ok=(result=true)=>send({id:m.id,ok:true,result}),no=error=>send({id:m.id,ok:false,error});
if(m.type==='ready')return ok({demo:false,theme:{scheme:'light',colors:{}}});
if(m.type==='subscribeTodo'){if(page.get('fail'))return no(page.get('fail'));ok();return push()}
if(m.type!=='callService')return ok();
const {service,data}=m.payload;calls.push([service,data]);
if(data.item==='Refuse me')return no('Home Assistant said no');
if(service==='add_item')list=[...list,{uid:'u'+n++,summary:data.item,status:'needs_action'}];
if(service==='update_item')list=list.map(i=>i.uid===data.item?{...i,status:data.status}:i);
if(service==='remove_item')list=list.filter(i=>i.uid!==data.item);
if(service==='remove_completed_items')list=list.filter(i=>i.status!=='completed');
ok();push()})</script>`;
const server = http.createServer((q, r) => {
  const p = q.url.split('?')[0];
  if (!p.startsWith('/app/')) return r.writeHead(200, { 'content-type': 'text/html' }).end(host);
  const file = path.join(root, path.basename(p));
  if (!fs.existsSync(file)) return r.writeHead(404).end();
  r.writeHead(200, { 'content-type': types[path.extname(file)] }).end(fs.readFileSync(file));
});
let bad = 0;
const ok = (name, pass) => { if (!pass) bad++; console.log(pass ? 'ok  ' : 'FAIL', name); };
(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}/`;
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH });
  const page = await browser.newPage({ viewport: { width: 412, height: 800 } });
  page.setDefaultTimeout(8000);
  page.on('pageerror', (e) => ok('page error: ' + e.message, false));
  const app = page.frameLocator('iframe');
  const names = (l) => app.getByRole('list', { name: l }).getByRole('checkbox').allInnerTexts();

  await page.goto(url);
  await app.getByText('2 things to buy').waitFor();
  const box = app.getByRole('textbox', { name: 'Add to the list' });
  await box.fill('- 2 onions\n\n• 1 1/2 cups rice');
  await app.getByRole('button', { name: 'Add' }).click();
  await app.getByText('4 things to buy').waitFor();
  ok('pasted lines become items', (await names('To buy')).join('|') === 'Milk|Eggs|2 onions|1 1/2 cups rice');
  await app.getByRole('checkbox', { name: 'Milk' }).click();
  await app.getByText('3 things to buy').waitFor();
  ok('ticked item moves to the cart', (await names('In the cart')).includes('Milk'));
  await app.getByRole('button', { name: 'Remove Eggs' }).click();
  await app.getByText('2 things to buy').waitFor();
  await app.getByRole('button', { name: 'Clear these' }).click();
  await app.getByRole('list', { name: 'In the cart' }).waitFor({ state: 'hidden' });
  ok('cart cleared', (await names('To buy')).join('|') === '2 onions|1 1/2 cups rice');
  await box.fill('Tea\nRefuse me\nJam');
  await app.getByRole('button', { name: 'Add' }).click();
  await app.getByRole('alert').waitFor();
  ok('what was not added is kept', (await box.inputValue()) === 'Refuse me\nJam');

  await page.goto(url + '?p=widget.html');
  await app.getByRole('checkbox', { name: 'Milk' }).click();
  await app.getByRole('checkbox', { name: 'Eggs' }).waitFor();
  ok('tile ticks an item', (await page.evaluate(() => JSON.stringify(calls))).includes('"status":"completed"'));

  for (const [fail, text] of [['To-do list entity not found: x', 'There is no shopping list'], ['unknown request', 'newer version of Haus Marks']]) {
    await page.goto(url + '?fail=' + encodeURIComponent(fail));
    await app.getByText(text).waitFor();
    ok('explains: ' + fail, true);
  }
  await browser.close();
  server.close();
  console.log(bad ? bad + ' failed' : 'all passed');
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

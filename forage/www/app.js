(() => {
  const $ = (id) => document.getElementById(id);
  const box = $('new');
  $('brand').innerHTML = [...'forage'].map((c, i) => `<i style="--r:${[-8, 6, -6, 8, -5, 7][i]}deg;--y:${[1, -1, 2, -2, 1, -1][i]}px">${c}</i>`).join('');

  let state = { rev: 0, items: null, problem: 'connecting' };
  const wanted = {}; // uid → status shown until Home Assistant confirms it
  const say = (t) => { $('msg').textContent = t; $('msg').hidden = !t; };
  const failed = (e) => say("That didn't work: " + e.message);

  async function send(action, more) {
    const r = await fetch('api/list', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action, ...more }) })
      .catch(() => { throw new Error('No connection to Home Assistant.'); });
    const got = await r.json().catch(() => ({ error: 'Home Assistant did not answer.' }));
    if (!r.ok) throw Object.assign(new Error(got.error), { left: got.left });
  }

  /* one item per line, without bullets, numbering or empty lines */
  const parse = (t) => t.split(/\r?\n/).map((l) => l.replace(/^\s*(?:[-*•▢☐]\s+|\d+[.)]\s+)/, '').trim().slice(0, 255)).filter(Boolean);

  function row(it) {
    const li = document.createElement('li');
    li.innerHTML = '<button type="button" class="item" role="checkbox"><span class="tick" aria-hidden="true"></span><span class="name"></span></button><button type="button" class="x">×</button>';
    const [b, x] = li.children;
    b.onclick = async () => {
      const { uid, status } = li.item, next = status === 'completed' ? 'needs_action' : 'completed';
      wanted[uid] = next;
      draw();
      try { await send('status', { uid, status: next }); say(''); } catch (e) { delete wanted[uid]; draw(); failed(e); }
    };
    x.onclick = () => send('remove', { uid: li.item.uid }).then(() => say(''), failed);
    li.update = (i) => {
      li.item = i;
      li.querySelector('.name').textContent = i.summary;
      b.setAttribute('aria-checked', String(i.status === 'completed'));
      x.setAttribute('aria-label', 'Remove ' + i.summary);
    };
    li.update(it);
    return li;
  }
  /* keeps the rows already there, so a tap or keyboard focus survives updates */
  function fill(ul, list) {
    const have = new Map([...ul.children].map((li) => [li.item.uid, li]));
    list.forEach((it, i) => {
      const li = have.get(it.uid) ?? row(it);
      if (have.delete(it.uid)) li.update(it);
      if (ul.children[i] !== li) ul.insertBefore(li, ul.children[i] ?? null);
    });
    have.forEach((li) => li.remove());
  }

  function draw() {
    const missing = state.problem === 'missing', items = (state.items ?? []).map((i) => ({ ...i, status: wanted[i.uid] ?? i.status }));
    const open = items.filter((i) => i.status !== 'completed'), bought = items.filter((i) => i.status === 'completed');
    const known = !!state.items && !missing;
    $('form').hidden = missing;
    $('missing').hidden = !missing;
    if (missing) {
      const usual = state.list === 'todo.shopping_list';
      $('setup').hidden = !usual;
      $('missing-text').textContent = usual ? 'forage uses the Shopping list that comes with Home Assistant. It only needs to be turned on once.'
        : `forage is set to use ${state.list}, which Home Assistant can't find. Check the name under Configuration in forage's settings.`;
    }
    $('count').textContent = missing ? '' : state.problem === 'connecting' ? 'Connecting…' : state.problem ? "The list couldn't be opened" : open.length === 1 ? '1 thing to buy' : `${open.length} things to buy`;
    $('empty').hidden = !known || open.length > 0;
    $('done').hidden = !bought.length;
    fill($('open'), open);
    fill($('bought'), bought);
  }

  async function follow() {
    for (;;) {
      try {
        const r = await fetch('api/list?rev=' + state.rev);
        if (!r.ok) throw 0;
        const next = await r.json();
        if (next.rev !== state.rev) {
          for (const i of next.items ?? []) if (wanted[i.uid] === i.status) delete wanted[i.uid];
          state = next;
          draw();
        }
      } catch {
        if (state.problem !== 'connecting') { state = { ...state, rev: 0, problem: 'connecting' }; draw(); }
        await new Promise((go) => setTimeout(go, 3000));
      }
    }
  }

  const grow = () => { box.style.height = 'auto'; box.style.height = box.scrollHeight + 4 + 'px'; };
  let busy = false;
  $('form').onsubmit = async (e) => {
    e.preventDefault();
    const items = parse(box.value);
    if (!items.length || busy) return;
    busy = true;
    box.value = '';
    grow();
    try { await send('add', { items }); say(''); } catch (err) {
      // put back what wasn't added, ahead of anything typed since
      box.value = (err.left ?? items).concat(box.value || []).join('\n');
      grow();
      failed(err);
    }
    busy = false;
    box.focus();
  };
  box.oninput = grow;
  box.onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $('form').requestSubmit(); } };
  $('clear').onclick = () => send('clear').then(() => say(''), failed);
  $('setup').onclick = async () => {
    $('setup').disabled = true;
    try { await send('setup'); say(''); } catch (e) {
      say(`${e.message} You can add it yourself in Home Assistant: Settings, Devices & services, Add integration, Shopping list.`);
    }
    $('setup').disabled = false;
  };
  draw();
  follow();
})();

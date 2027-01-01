(() => {
  const C = window.DIARY, gate = document.getElementById('gate'), box = document.getElementById('gbox');
  const say = (html) => { box.innerHTML = html; };
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
  if (!C.url || !C.key) return say('<p>האתר עוד לא מוגדר.</p>');
  // pkce: the sign-in comes back in the query string, so it never collides with the #trip-... addresses
  const sb = window.supabase.createClient(C.url, C.key, {auth: {flowType: 'pkce'}});
  const lower = s => (s || '').toLowerCase();

  const signIn = async () => {
    try { sessionStorage.setItem('back', location.hash); } catch (e) {}
    const {error} = await sb.auth.signInWithOAuth({provider: 'google', options: {redirectTo: location.origin + location.pathname, queryParams: {prompt: 'select_account'}}});
    if (error) say('<p>ההתחברות לא הצליחה. נסו שוב.</p>');
  };
  const signOut = async () => { await sb.auth.signOut(); location.reload(); };
  const out = '<button class="glink" id="gout" type="button">להתחבר עם חשבון אחר</button>';
  const on = (id, f) => { const b = document.getElementById(id); if (b) b.onclick = f; };

  // home-screen shortcut: Android installs from one tap; iPhone has no API for it, so there we show the steps
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1), droid = /Android/.test(navigator.userAgent);
  const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  let ask = null, added = false;
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); ask = e; });
  const hideInst = () => document.querySelectorAll('.instb,#inst').forEach(x => x.remove());
  window.addEventListener('appinstalled', () => { added = true; hideInst(); });
  const canInst = () => (ios || droid) && !standalone() && !added;
  const seen = () => { try { localStorage.setItem('inst', '1'); } catch (e) {} };
  async function install() {
    seen(); document.getElementById('inst')?.remove();
    if (ask) { const q = ask; ask = null; q.prompt(); await q.userChoice; return; }
    const d = document.createElement('dialog'); d.id = 'idlg';
    d.innerHTML = '<h2>היומן במסך הבית</h2><ol>' + (ios
      ? '<li>לוחצים על כפתור השיתוף של הדפדפן <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 15V3M8 7l4-4 4 4M7 11H5v10h14V11h-2"/></svg><small>לא רואים אותו? קודם לוחצים על ⋯</small></li><li>בוחרים "הוסף למסך הבית"</li><li>לוחצים "הוסף"</li>'
      : '<li>פותחים את תפריט הדפדפן ⋮</li><li>בוחרים "הוספה למסך הבית"</li><li>מאשרים</li>') + '</ol><p>בפתיחה הראשונה מהמסך אולי תצטרכו להתחבר שוב.</p><button class="gbtn" type="button">הבנתי</button>';
    d.onclick = e => { if (e.target === d || e.target.closest('button')) d.close(); };
    d.onclose = () => d.remove(); document.body.append(d); d.showModal();
  }
  document.addEventListener('click', e => { if (e.target.closest('.instb,#inst .gbtn')) install(); else if (e.target.closest('#inst .x')) { seen(); document.getElementById('inst').remove(); } });
  const instBtn = () => canInst() ? '<button type="button" class="instb">📱 להוסיף למסך הבית</button>' : '';
  function instBar() {
    let was; try { was = localStorage.getItem('inst'); } catch (e) {}
    if (was || !canInst()) return;
    const b = document.createElement('div'); b.id = 'inst'; b.setAttribute('role', 'region'); b.setAttribute('aria-label', 'הוספה למסך הבית');
    b.innerHTML = '<img src="icon-180.png" alt="" width="48" height="48"><div><b>היומן כמו אפליקציה</b><small>קיצור דרך במסך הבית</small></div><button class="gbtn" type="button">להוסיף</button><button class="x" type="button" aria-label="סגירה">✕</button>';
    document.body.append(b);
  }

  async function start() {
    const {data: {session}} = await sb.auth.getSession();
    if (location.search) history.replaceState(null, '', location.pathname + location.hash);
    if (!session) {
      say('<p>תתחברו עם Google, תבקשו הרשאה ותשלחו לי הודעה.<br>אני אוסיף אתכם, ואפשר להתחיל לקרוא.</p><button class="gbtn" id="gin" type="button">התחברות עם Google</button><a class="glink" href="privacy.html">פרטיות</a>');
      return on('gin', signIn);
    }
    const me = lower(session.user.email), {data: owner} = await sb.rpc('is_owner'); let row = null;
    if (!owner) {
      const {data, error} = await sb.from('people').select('*').eq('email', me).maybeSingle(); row = data;
      if (error) { say('<p>משהו השתבש. נסו לרענן.</p>' + out); return on('gout', signOut); }
      if (!data) {
        say(`<p>התחברת כ-<bdi>${esc(me)}</bdi>.<br>עוד אין לכם הרשאה ליומן.</p><button class="gbtn" id="gask" type="button">לבקש הרשאה</button>${out}`);
        on('gout', signOut);
        return on('gask', async () => {
          const {error: e} = await sb.from('people').insert({email: me, name: (session.user.user_metadata?.full_name || '').slice(0, 120), status: 'pending'});
          if (e) return say('<p>הבקשה לא נשלחה. נסו לרענן.</p>');
          sb.functions.invoke('notify', {body: {action: 'asked'}}).catch(() => {});  // mails Yariv; the request is saved either way
          start();
        });
      }
      if (data.status !== 'approved') {
        say(`<p>הבקשה נשלחה!<br>עכשיו תשלחו לי הודעה. כשאאשר אתכם יגיע אליכם מייל עם קישור.</p>${out}`);
        return on('gout', signOut);
      }
    }
    await open(owner, session, row);
  }

  async function open(owner, session, row) {
    say('<p>טוען…</p>');
    const get = async p => { const {data, error} = await sb.storage.from('diary').download(p); if (error) throw error; return data; };
    const real = window.fetch.bind(window), ours = /^(trips\.json|people\.json|world\.json|trips\/[\w-]+\.json|p\/\w+\.jpg)$/;
    // the viewer asks for its files by relative path; they come from the private bucket instead
    // days Yariv has not released yet are only in _owner/, which the server gives to him alone
    let mine = owner ? ['trips.json'] : [];
    window.fetch = async (u, o) => {
      if (typeof u !== 'string' || !ours.test(u)) return real(u, o);
      const blob = await get(mine.includes(u) ? '_owner/' + u : u);
      if (u !== 'trips.json') return new Response(blob);
      const idx = JSON.parse(await blob.text());
      if (owner) mine = ['trips.json', ...idx.filter(t => t.live).map(t => `trips/${t.id}.json`)];
      await Promise.all(idx.map(async t => { if (t.cover) try { t.cover = URL.createObjectURL(await get(t.cover.split('?')[0])); } catch (e) { delete t.cover; } }));
      return new Response(JSON.stringify(idx));
    };
    let app; try { app = await get('app.js'); } catch (e) { say('<p>היומן לא נטען. נסו לרענן.</p>' + out); return on('gout', signOut); }
    try { const h = sessionStorage.getItem('back'); sessionStorage.removeItem('back'); if (h && !location.hash) history.replaceState(null, '', h); } catch (e) {}
    // a mail about a comment links to it: #trip-<id>/<day>/c<number>. The viewer gets the day, comments() the rest
    const cl = location.hash.match(/^#trip-([\w-]+)\/([\w-]+)\/c(\d+)$/), want = cl && cl.slice(1); if (want) history.replaceState(null, '', `#trip-${want[0]}/${want[1]}`);
    // the viewer's "updates" line becomes a mail switch here
    let mail = false; { const {data} = await sb.rpc('my_notify'); mail = !!data; }
    // config.js: mail stays "soon" until the sender's app password is set
    const soon = !window.DIARY.mail;
    window.DIARY_FOLLOW = () => soon ? '<p class="follow mailf"><button type="button" class="mailb soon" disabled>🔔 עדכונים במייל: בקרוב</button>' + instBtn() + '</p>' : `<p class="follow mailf"><button type="button" class="mailb" aria-pressed="${mail}">${mail ? '🔔 תקבלו מייל על כל יום חדש · לביטול' : '🔔 לקבל מייל כשיש יום חדש'}</button>${instBtn()}</p>`;
    // who has not signed up yet also gets it in the bottom bar on every page, and after the last day of the live trip
    const bell = document.createElement('button'); bell.type = 'button'; bell.id = 'belbtn'; bell.className = 'mailb'; bell.innerHTML = '<i aria-hidden="true">🔔</i><span></span>'; bell.title = 'לקבל מייל כשיש יום חדש'; document.getElementById('dock').append(bell);
    const paint = msg => { bell.querySelector('span').textContent = msg || 'עדכונים'; bell.setAttribute('aria-label', msg || bell.title); bell.hidden = soon || (mail && !msg); };
    const end = () => {
      if (document.querySelector('.mailend.done')) return; const last = !soon && !mail && document.querySelector('#hero .mailf') && [...document.querySelectorAll('#main .dday')].at(-1), old = document.querySelector('.mailend');
      if (!last) return old?.remove(); if (old?.previousElementSibling === last) return; old?.remove();
      const c = document.createElement('div'); c.className = 'mailend'; c.innerHTML = '<p><b>זהו, בינתיים.</b> רוצים לדעת כשעולה יום חדש?</p><button type="button" class="mailb">🔔 לקבל מייל</button>'; last.after(c);
    };
    paint(); new MutationObserver(end).observe(document.getElementById('main'), {childList: true, subtree: true});
    document.addEventListener('click', async e => {
      const b = e.target.closest('.mailb'); if (!b || b.disabled) return; b.disabled = true;
      const {error} = await sb.rpc('set_notify', {want: !mail}); b.disabled = false;
      if (error) { (b.querySelector('span') || b).textContent = 'לא נשמר, נסו שוב'; return; }
      mail = !mail; document.querySelectorAll('.mailf').forEach(x => x.outerHTML = window.DIARY_FOLLOW());
      const q = b.closest('#ask'); if (q) { q.innerHTML = '<div aria-hidden="true">🔔</div><h2 role="status">נרשמתם ✓</h2>'; setTimeout(() => q.close(), 1300); }
      const card = b.closest('.mailend'); if (card && mail) { card.innerHTML = '<p role="status">נרשמתם ✓ נשלח לכם מייל כשיעלה יום חדש.</p>'; card.className = 'mailend done'; }
      paint(b === bell && mail ? 'נרשמתם ✓' : ''); if (!bell.hidden && mail) setTimeout(() => paint(), 2500); if (!card) end();
    });
    // asked once per browser, on the first visit: a button alone is easy to miss
    const ask = then => {
      let was; try { was = localStorage.getItem('ask'); } catch (e) {}
      if (owner || soon || mail || want || was) return then();
      const d = document.createElement('dialog'); d.id = 'ask'; d.setAttribute('aria-labelledby', 'askh');
      d.innerHTML = '<div aria-hidden="true">🔔</div><h2 id="askh">לקבל מייל כשיש יום חדש?</h2><p>רק כותרת וקישור. אפשר לבטל מתי שרוצים.</p><button type="button" class="mailb gbtn">כן, תשלח לי</button><button type="button" class="no">לא עכשיו</button>';
      d.querySelector('.no').onclick = () => d.close();
      d.addEventListener('close', () => { try { localStorage.setItem('ask', '1'); } catch (e) {} d.remove(); then(); });
      document.body.append(d); d.showModal();
    };
    // the viewer shows Yariv search and the random day, and a friend the days he was in (linked in "חברים", or by his Google name: tools/people.json, "as")
    window.DIARY_OWNER = !!owner; if (!owner) { window.DIARY_ME = session.user.user_metadata?.full_name || session.user.email; window.DIARY_NAME = row?.diary; }
    const s = document.createElement('script'); s.src = URL.createObjectURL(app);
    s.onload = () => { gate.remove(); document.body.classList.remove('locked'); ask(instBar); };
    document.body.append(s);
    if (owner || window.DIARY.comments) comments(owner, want);  // config.js: until it is on, only the owner sees comments
    if (owner) { updates(); people(); }
  }

  const waiting = new Set();  // days not released yet: nobody else can read them, so no comments on them
  // comments on a passage: select words in a story, a small button offers to comment. Commented words are marked, a tap opens the thread
  function comments(owner, want) {
    const ST = {}, RE = {}, EMO = {'👍': 'לייק', '❤️': 'לב', '😂': 'צוחק', '😮': 'מופתע', '😢': 'עצוב', '🙏': 'תודה'}, MAX = 600, LEN = 1000, $$ = (s, r = document) => [...r.querySelectorAll(s)], fine = matchMedia('(pointer:fine)');
    let off = false; try { off = localStorage.getItem('cmoff') === '1'; } catch (e) {}
    const setOff = v => { off = v; try { localStorage.setItem('cmoff', v ? '1' : ''); } catch (e) {} };
    const tripNow = () => (location.hash.match(/^#trip-([\w-]+)/) || [])[1];
    const when = s => { const d = new Date(s); return d.toLocaleString('he-IL', {day: 'numeric', month: 'numeric', ...(d.getFullYear() !== new Date().getFullYear() && {year: 'numeric'}), hour: '2-digit', minute: '2-digit'}); };
    // any Hebrew makes a line right-to-left, also when it opens with a name or a word in English
    const dir = s => /[\u0590-\u05ff]/.test(s) || !/[a-zà-ÿ]/i.test(s) ? 'rtl' : 'ltr';
    const call = async (n, a) => { try { return await sb.rpc(n, a); } catch (e) { return {error: e}; } };

    // --- the words: a story's text as one string, whatever tags it is split into
    const nodes = md => { const w = document.createTreeWalker(md, 4, n => n.parentElement.closest('.qnav,button') ? 2 : 1), a = []; let at = 0; while (w.nextNode()) { a.push([w.currentNode, at]); at += w.currentNode.length; } return a; };
    const text = md => nodes(md).map(x => x[0].data).join('');
    const offset = (md, node, o) => { const r = document.createRange(); r.setStart(md, 0); r.setEnd(node, o); let n = 0; for (const [x, at] of nodes(md)) { if (x === node) return at + o; if (r.comparePoint(x, 0) > 0) return at; n = at + x.length; } return n; };
    // Yariv may edit a story after it was commented: take the same words nearest to where they were
    const locate = (s, q, pos) => { let best = -1; for (let i = s.indexOf(q); i >= 0; i = s.indexOf(q, i + 1)) if (best < 0 || Math.abs(i - pos) < Math.abs(best - pos)) best = i; return best; };
    const stories = () => $$('#main [data-sid]>.md,#rd article[data-sid]>.md').filter(m => m.textContent.trim());
    const roots = (t, day) => (ST[t] || []).filter(c => !c.parent && (!day || c.day === day)), kids = (t, id) => ST[t].filter(c => c.parent === id);
    const count = (t, c) => (c.gone ? 0 : 1) + kids(t, c.id).filter(k => !k.gone).length;
    const mark = md => {
      const t = tripNow(), day = md.parentElement.dataset.sid;
      $$('mark.cmk', md).forEach(m => { const p = m.parentNode; m.replaceWith(...m.childNodes); p.normalize(); });
      md.parentElement.querySelector(':scope>.cmlost')?.remove(); md.dataset.cm = t; if (off || !ST[t]) return;
      const s = text(md), lost = [];
      for (const c of roots(t, day)) {
        const from = locate(s, c.quote, c.pos), to = from + c.quote.length; if (from < 0) { lost.push(c.id); continue; }
        let last;
        for (const [n, at] of nodes(md)) {
          const a = Math.max(from, at) - at, b = Math.min(to, at + n.length) - at; if (a >= b || !n.data.slice(a, b).trim()) continue;
          const m = document.createElement('mark'), x = a ? n.splitText(a) : n; if (b - a < x.length) x.splitText(b - a);
          m.className = 'cmk'; m.dataset.id = c.id; x.replaceWith(m); m.append(x); last = m;
        }
        if (last) { last.dataset.n = count(t, c); last.tabIndex = 0; last.setAttribute('role', 'button'); last.setAttribute('aria-label', `${last.textContent}, ${last.dataset.n} תגובות`); }
      }
      if (lost.length) { const b = document.createElement('button'); b.type = 'button'; b.className = 'cmlost'; b.dataset.ids = lost; b.textContent = `💬 ${lost.length === 1 ? 'תגובה' : lost.length + ' תגובות'} על קטע שהשתנה מאז`; md.after(b); }
    };
    const paint = () => stories().forEach(mark);
    const load = async t => { const [{data, error}, re] = await Promise.all([call('get_comments', {t}), call('get_reacts', {t})]); if (error) return false; ST[t] = data; RE[t] = Array.isArray(re.data) ? re.data : null; if (t === tripNow()) paint(); return true; };
    const busy = {}, tried = {};
    const mount = () => {
      const t = tripNow(); if (!t) return;
      if (!ST[t]) { if (!tried[t]) busy[t] ||= load(t).then(ok => { tried[t] = !ok; }).finally(() => { delete busy[t]; }); return; }
      stories().forEach(m => { if (m.dataset.cm !== t) mark(m); });
    };
    const ob = new MutationObserver(mount); ['main', 'rd'].forEach(i => ob.observe(document.getElementById(i), {childList: true, subtree: true}));

    // --- select words: a button above them with a mouse, at the bottom on a phone, where the phone's own menu sits on the words
    const tip = document.createElement('button'); tip.type = 'button'; tip.id = 'cmtip'; tip.innerHTML = '💬 להגיב'; tip.hidden = true; document.body.append(tip);
    let SEL = null, tm;
    const pick = () => {
      const g = getSelection(); if (!g.rangeCount || g.isCollapsed) return null;
      const r = g.getRangeAt(0), el = n => n.nodeType === 1 ? n : n.parentElement;
      let md = el(r.startContainer).closest('.md'); if (!md) md = stories().find(m => r.intersectsNode(m)); if (!md || !stories().includes(md)) return null;
      const day = md.parentElement.dataset.sid; if (waiting.has(day)) return null;
      const s = text(md); let a = md.contains(r.startContainer) ? offset(md, r.startContainer, r.startOffset) : 0, b = md.contains(r.endContainer) ? offset(md, r.endContainer, r.endOffset) : s.length;
      b = Math.min(b, a + MAX); while (a < b && /\s/.test(s[a])) a++; while (b > a && /\s/.test(s[b - 1])) b--;
      return b > a ? {t: tripNow(), day, quote: s.slice(a, b), pos: a, box: r.getBoundingClientRect()} : null;
    };
    const hint = () => {
      const p = dlg.open ? null : pick(); if (!p) { tip.hidden = true; SEL = null; return; }
      SEL = p; tip.hidden = false; tip.classList.toggle('low', !fine.matches); tip.style.cssText = '';
      if (fine.matches) { const w = tip.offsetWidth, h = tip.offsetHeight, up = p.box.top - h - 10; tip.style.left = Math.max(8, Math.min(innerWidth - w - 8, p.box.left + p.box.width / 2 - w / 2)) + 'px'; tip.style.top = Math.min(innerHeight - h - 80, up > 64 ? up : p.box.bottom + 10) + 'px'; }
    };
    document.addEventListener('selectionchange', () => { clearTimeout(tm); tm = setTimeout(hint, fine.matches ? 200 : 350); });
    addEventListener('scroll', () => { if (fine.matches && !tip.hidden) { clearTimeout(tm); tm = setTimeout(hint, 80); } }, {passive: true, capture: true});
    tip.addEventListener('pointerdown', e => { e.preventDefault(); clearTimeout(tm); });
    tip.onclick = () => { const p = SEL; if (!p) return; clearTimeout(tm); tip.hidden = true; getSelection().removeAllRanges(); show({t: p.t, day: p.day, ids: [], fresh: p}); };

    // --- one panel for reading and writing: a sheet from the bottom on phones
    const dlg = document.createElement('dialog'); dlg.id = 'cmdlg'; dlg.setAttribute('aria-label', 'תגובות'); document.body.append(dlg);
    let P = null, back = null;
    const X = '<button class="cmx" type="button" aria-label="סגירה">✕</button>';
    const FORM = (p, ph) => `<form class="cmf" data-p="${p}"><textarea rows="2" maxlength="${LEN}" dir="rtl" placeholder="${ph}" aria-label="${ph}"></textarea><div><button class="gbtn">לשלוח</button><button type="button" class="cmc">ביטול</button><span class="cmleft" role="status"></span></div><p class="cmst" role="status"></p></form>`;
    // emoji on a comment: a tap on 👍 likes, a long press or ＋ opens the choice. One per person, as in WhatsApp. No row at all if the database has no reactions
    const row = id => {
      const a = RE[P.t]; if (!a) return ''; const r = a.filter(x => +x.comment === id), my = r.find(x => x.mine)?.emoji, by = [...new Set(r.map(x => x.emoji))];
      const pill = e => { const w = r.filter(x => x.emoji === e), n = w.map(x => x.mine ? 'את/ה' : x.name).join(', '); return `<button type="button" class="cmp1${my === e ? ' on' : ''}" data-e="${e}" aria-pressed="${my === e}" aria-label="${EMO[e]}, ${esc(n)}"><span>${e}</span>${w.length}</button>`; };
      return `<div class="cmre" data-id="${id}">${by.map(pill).join('')}${by.includes('👍') ? '' : '<button type="button" class="cmp1 cmadd" data-e="👍" aria-pressed="false" aria-label="לייק"><span>👍</span></button>'}<button type="button" class="cmplus" aria-expanded="false" aria-label="לבחור אמוג׳י">＋</button></div>`;
    };
    const choose = (r, on) => {
      const was = r.nextElementSibling?.matches('.cmpick') && r.nextElementSibling; $$('.cmpick', dlg).forEach(x => x.remove()); $$('.cmplus', dlg).forEach(x => x.setAttribute('aria-expanded', 'false')); if (was && !on) return;
      const a = RE[P.t].filter(x => +x.comment === +r.dataset.id), my = a.find(x => x.mine)?.emoji, who = a.filter(x => !x.mine).map(x => `<bdi>${esc(x.name)}</bdi> ${x.emoji}`).join(' · ');
      r.insertAdjacentHTML('afterend', `<div class="cmpick" role="group" aria-label="לבחור אמוג׳י">${Object.keys(EMO).map(e => `<button type="button" data-e="${e}" class="${my === e ? 'on' : ''}" aria-pressed="${my === e}" aria-label="${EMO[e]}">${e}</button>`).join('')}${who ? `<p>${who}</p>` : ''}</div>`);
      r.querySelector('.cmplus').setAttribute('aria-expanded', 'true'); r.nextElementSibling.scrollIntoView({block: 'nearest'});
    };
    // shown at once, put back if it was not saved
    const react = async (id, e) => {
      const {t} = P, a = RE[t], old = a.find(x => +x.comment === id && x.mine), to = old?.emoji === e ? '' : e, put = v => { RE[t] = v; const r = dlg.querySelector(`.cmre[data-id="${id}"]`); if (r && P?.t === t) { if (r.nextElementSibling?.matches('.cmpick')) r.nextElementSibling.remove(); r.outerHTML = row(id); } };
      const rest = a.filter(x => x !== old); put(to ? [...rest, {comment: id, emoji: to, name: '', mine: true}] : rest); dlg.querySelector(`.cmre[data-id="${id}"] [data-e="${e}"],.cmre[data-id="${id}"] .cmplus`)?.focus({preventScroll: true});
      if ((await call('react', {i: id, e: to})).error) { put([...RE[t].filter(x => !(+x.comment === id && x.mine)), ...(old ? [old] : [])]); dlg.querySelector(`.cmre[data-id="${id}"]`)?.insertAdjacentHTML('beforeend', '<small role="status">לא נשמר. נסו שוב</small>'); }
    };
    const one = c => c.gone ? '<div class="cm"><p class="cmg">התגובה נמחקה</p></div>'
      : `<div class="cm" data-id="${c.id}"><p class="cmw"><b dir="auto">${esc(c.name)}</b>${c.host ? '<i>כותב היומן</i>' : ''}<time datetime="${esc(c.created_at)}">${when(c.created_at)}</time></p><p class="cmb" dir="${dir(c.body)}">${esc(c.body)}</p>${row(c.id)}${c.mine || owner ? `<button type="button" class="cmd" aria-label="למחוק את התגובה של ${esc(c.name)}">למחוק</button>` : ''}</div>`;
    const draw = () => {
      const list = roots(P.t, P.day).filter(c => P.ids.includes(c.id));
      dlg.className = 'cmp'; dlg.innerHTML = `<div class="cmh"><h2>${P.fresh ? 'תגובה חדשה' : 'תגובות'}</h2>${X}</div>` + list.map(c => `<div class="cmt" data-id="${c.id}"><blockquote dir="${dir(c.quote)}">${esc(c.quote)}</blockquote>${[c, ...kids(P.t, c.id)].map(one).join('')}<button type="button" class="cmr">לענות</button></div>`).join('')
        + (P.fresh ? `<div class="cmt"><blockquote dir="${dir(P.fresh.quote)}">${esc(P.fresh.quote)}</blockquote>${FORM('', 'מה רצית להגיד?')}</div>` : '');
      if (dlg.open) trim();
    };
    // a long comment opens folded, so it does not push the others away
    const trim = () => $$('.cmb', dlg).forEach(x => { if (x.dataset.t) return; x.dataset.t = 1; x.classList.add('long'); if (x.scrollHeight <= x.clientHeight + 30) x.classList.remove('long'); else x.insertAdjacentHTML('afterend', '<button type="button" class="cmm" aria-expanded="false">לקרוא הכול</button>'); });
    const dirty = () => $$('.cmf textarea', dlg).some(x => x.value.trim());
    const show = ctx => { back = document.activeElement; P = ctx; draw(); if (!dlg.open) dlg.showModal(); trim(); (dlg.querySelector('textarea') || dlg.querySelector('.cmx')).focus(); };
    const close = () => { if (dirty() && !dlg.dataset.sure) { dlg.dataset.sure = 1; let w = dlg.querySelector('.cmwarn'); if (!w) { w = document.createElement('p'); w.className = 'cmwarn'; w.setAttribute('role', 'alert'); w.innerHTML = 'התגובה עוד לא נשלחה. <button type="button" class="cmgo">לסגור בלי לשלוח</button>'; dlg.querySelector('.cmh').after(w); } w.scrollIntoView({block: 'nearest'}); return; } dlg.close(); };
    dlg.addEventListener('cancel', e => { if (dirty()) { e.preventDefault(); close(); } });
    dlg.addEventListener('close', () => { P = null; delete dlg.dataset.sure; dlg.innerHTML = ''; if (back?.isConnected) back.focus({preventScroll: true}); });
    dlg.addEventListener('input', e => { if (e.target.matches('textarea')) { const x = e.target, left = LEN - x.value.length; x.dir = dir(x.value); x.form.querySelector('.cmleft').textContent = left > 200 ? '' : left ? `נשארו ${left} תווים` : 'הגעתם לאורך המקסימלי'; x.form.scrollIntoView({block: 'nearest'}); } delete dlg.dataset.sure; dlg.querySelector('.cmwarn')?.remove(); });
    dlg.addEventListener('keydown', e => { const f = e.target.closest('.cmf'); if (f && e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); f.requestSubmit(); } e.stopPropagation(); });
    let down = null; dlg.addEventListener('pointerdown', e => { down = e.target; });
    let hold = 0, held = false; const stop = () => clearTimeout(hold);
    dlg.addEventListener('pointerdown', e => { const b = e.target.closest('.cmp1'); held = false; stop(); if (b) hold = setTimeout(() => { held = true; navigator.vibrate?.(10); choose(b.parentElement, true); }, 450); });
    ['pointerup', 'pointercancel', 'pointerleave'].forEach(n => dlg.addEventListener(n, stop)); dlg.addEventListener('scroll', stop, {passive: true});
    dlg.addEventListener('contextmenu', e => { if (e.target.closest('.cmp1')) e.preventDefault(); });
    dlg.addEventListener('click', async e => {
      if (e.target === dlg && down === dlg) return close();
      const b = e.target.closest('button'); if (!b) return;
      if (b.matches('.cmplus')) return choose(b.parentElement);
      if (b.dataset.e) { if (held && b.matches('.cmp1')) { held = false; return; } return react(+b.closest('.cm').dataset.id, b.dataset.e); }
      const is = c => b.classList.contains(c), th = b.closest('.cmt');
      if (is('cmm')) { const x = b.previousElementSibling, on = x.classList.toggle('long'); b.textContent = on ? 'לקרוא הכול' : 'לקצר'; b.setAttribute('aria-expanded', !on); if (on) x.scrollIntoView({block: 'nearest'}); }
      else if (is('cmx')) close(); else if (is('cmgo')) dlg.close();
      else if (is('cmi')) { dlg.close(); jump(b.dataset.t, b.dataset.day, b.dataset.id); }
      else if (is('cmr')) { b.hidden = true; b.insertAdjacentHTML('afterend', FORM(th.dataset.id, 'מה לענות?')); const x = th.querySelector('textarea'); x.focus(); x.closest('form').scrollIntoView({block: 'nearest'}); }
      else if (is('cmc')) { const f = b.closest('form'); if (!f.dataset.p) { f.querySelector('textarea').value = ''; return dlg.close(); } const r = f.previousElementSibling; f.remove(); r.hidden = false; r.focus(); }
      else if (is('cmd')) {
        const id = +b.closest('.cm').dataset.id, {t} = P, under = kids(t, id).filter(c => !c.gone).length;
        if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = owner && under ? `בטוח? גם ${under === 1 ? 'התשובה תימחק' : under + ' התשובות יימחקו'}` : 'בטוח? ללחוץ שוב'; setTimeout(() => { if (b.isConnected && !b.disabled) { delete b.dataset.sure; b.textContent = 'למחוק'; } }, 4000); return; }
        b.disabled = true; b.textContent = 'מוחק…';
        if ((await call('del_comment', {i: id})).error || !await load(t)) { b.disabled = false; delete b.dataset.sure; b.textContent = 'לא נמחק. לנסות שוב'; return; }
        if (!P) return; if (!roots(t, P.day).some(c => P.ids.includes(c.id))) return dlg.close(); draw(); dlg.querySelector('.cmx').focus();
      }
    });
    dlg.addEventListener('submit', async e => {
      e.preventDefault(); const f = e.target, st = f.querySelector('.cmst'), go = f.querySelector('.gbtn'), x = f.querySelector('textarea'), b = x.value.trim(), {t, day, fresh} = P;
      if (go.disabled) return; if (!b) { st.textContent = 'עוד לא כתבת כלום.'; x.focus(); return; }
      go.disabled = x.readOnly = true; st.textContent = 'שולח…';
      const {data: id, error} = await call('add_comment', {t, d: day, p: +f.dataset.p || null, b, q: f.dataset.p ? '' : fresh.quote, o: f.dataset.p ? 0 : fresh.pos});
      if (error) { const m = error.message || ''; go.disabled = x.readOnly = false; st.textContent = /slow/.test(m) ? 'הרבה תגובות בזמן קצר. נסו שוב בעוד שעה.' : /gone/.test(m) ? 'התגובה שעניתם לה כבר נמחקה.' : 'התגובה לא נשלחה. הטקסט נשאר פה, נסו שוב.'; return; }
      x.value = ''; if (off) setOff(false);
      if (!await load(t)) { st.textContent = 'נשלח ✓ רעננו כדי לראות.'; return; }
      if (!P) return; if (!f.dataset.p) { P.ids = [id]; P.fresh = null; } draw();
      const c = dlg.querySelector(`.cm[data-id="${id}"]`); if (c) { c.tabIndex = -1; c.focus({preventScroll: true}); c.scrollIntoView({block: 'nearest'}); c.classList.add('new'); }
    });
    // a tap on marked words. A link inside them still opens as a link, unless the whole comment is on it
    const tap = m => { const ids = []; for (let x = m; x; x = x.parentElement.closest('mark.cmk')) ids.push(+x.dataset.id); show({t: tripNow(), day: m.closest('[data-sid]').dataset.sid, ids}); };
    document.addEventListener('click', e => {
      const l = e.target.closest?.('.cmlost'); if (l) return show({t: tripNow(), day: l.closest('[data-sid]').dataset.sid, ids: l.dataset.ids.split(',').map(Number)});
      const m = e.target.closest?.('mark.cmk'); if (!m || !getSelection().isCollapsed) return;
      const a = m.closest('a'); if (a) { const c = ST[tripNow()].find(c => c.id === +m.dataset.id); if (c.quote.length > a.textContent.length) return; e.preventDefault(); }
      e.stopPropagation(); tap(m);
    }, true);
    document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches?.('mark.cmk')) { e.preventDefault(); tap(e.target); } });

    // --- go to one comment, from the mail or from the list
    const wait = ms => new Promise(r => setTimeout(r, ms));
    async function jump(t, day, id) {
      if (off) { setOff(false); paint(); }
      const host = () => document.querySelector(`#main [data-sid="${CSS.escape(day)}"]`), t0 = Date.now(), rd = document.querySelector('#rd.on .rx'); if (rd) rd.click();
      if (tripNow() !== t || !host()) location.hash = `trip-${t}` + (/^in|^ou/.test(day) ? '' : `/${day}`); else await load(t);
      while (!(host() && ST[t] && tripNow() === t) && Date.now() - t0 < 15000) await wait(120);
      const h = host(), c = ST[t]?.find(c => c.id === +id); if (!h || !c) return; const top = c.parent || c.id;
      h.closest('.ch.fold')?.querySelector('.hd').click(); if (h.classList.contains('shut')) h.querySelector('.dtg').click(); const iw = h.closest('.introwrap:not(.open)'); if (iw) iw.querySelector('.introbar').click();
      // the viewer holds the day's title at the top for a moment after a jump; a wheel event is how it lets go
      await wait(60); window.dispatchEvent(new Event('wheel'));
      const find = () => document.querySelector(`#main mark.cmk[data-id="${top}"]`) || host()?.querySelector('.cmlost'), end = Date.now() + 2200;
      const hold = () => { const m = find(); if (!m) return; const dy = m.getBoundingClientRect().top - innerHeight * .22; if (Math.abs(dy) > 2) scrollBy(0, dy); if (Date.now() < end) requestAnimationFrame(hold); }; hold();
      show({t, day, ids: [top]}); const el = dlg.querySelector(`.cm[data-id="${id}"]`); if (el) { el.classList.add('new'); el.scrollIntoView({block: 'nearest'}); }
    }
    addEventListener('hashchange', () => { const m = location.hash.match(/^#trip-([\w-]+)\/([\w-]+)\/c(\d+)$/); if (m) { history.replaceState(null, '', `#trip-${m[1]}/${m[2]}`); jump(m[1], m[2], m[3]); } });

    // --- the list: the latest from all the diaries, new ones marked, and the switch that hides the marks
    const btn = document.createElement('button'), TT = {}; btn.id = 'cmbtn'; btn.type = 'button'; btn.innerHTML = '<i aria-hidden="true">💬</i><span>תגובות</span>'; document.getElementById('dock').append(btn);
    const seenTo = () => { try { return +localStorage.getItem('cmseen') || 0; } catch (e) { return 0; } };
    async function news() {
      const {data, error} = await call('recent_comments'); if (error) return null;
      if (!owner) data.forEach(c => { c.fresh = !c.mine && c.id > seenTo(); });
      const n = data.filter(c => c.fresh).length; btn.querySelector('span').textContent = 'תגובות' + (n ? ` (${n})` : ''); btn.classList.toggle('new', !!n); btn.setAttribute('aria-label', n ? `תגובות, ${n} חדשות` : 'תגובות'); return data;
    }
    btn.onclick = async () => {
      back = btn; P = null; const top = `<div class="cmh"><h2>תגובות</h2>${X}</div>`; dlg.className = 'cml'; dlg.innerHTML = top + '<p>טוען…</p>'; if (!dlg.open) dlg.showModal();
      const list = await news(); if (dlg.className !== 'cml' || !dlg.open) return; if (!list) { dlg.innerHTML = top + '<p>לא נטען. נסו שוב.</p>'; return; }
      await Promise.all([...new Set(list.map(c => c.trip))].map(async t => { if (!TT[t]) try { const T = await fetch(`trips/${t}.json`).then(r => r.json()); TT[t] = Object.fromEntries([...T.intro, ...T.outro, ...T.chapters, ...T.chapters.flatMap(c => c.days)].map(x => [x.id, x.title || x.name])); } catch (e) {} }));
      if (dlg.className !== 'cml' || !dlg.open) return;
      dlg.innerHTML = top + `<label class="cms"><input type="checkbox"${off ? '' : ' checked'}><span>להציג תגובות בתוך הסיפור</span></label><p class="cmhow">כדי להגיב, מסמנים מילה או משפט בסיפור ולוחצים "להגיב".${fine.matches ? '' : ' בטלפון: לחיצה ארוכה על מילה.'}</p>`
        + (list.length ? `<ul>${list.map(c => `<li><button type="button" class="cmi" data-t="${esc(c.trip)}" data-day="${esc(c.day)}" data-id="${c.id}"><span class="cmw"><b dir="auto">${esc(c.name)}</b>${c.fresh ? '<i>חדש</i>' : ''}<time>${when(c.created_at)}</time></span><span class="cml3" dir="${dir(c.body)}">${esc(c.body)}</span><small><q dir="${dir(c.quote)}">${esc(c.quote.length > 60 ? c.quote.slice(0, 60) + '…' : c.quote)}</q> · ${esc(TT[c.trip]?.[c.day] || '')}</small></button></li>`).join('')}</ul>` : '<p>עוד אין תגובות.</p>');
      dlg.querySelector('.cms input').onchange = e => { setOff(!e.target.checked); paint(); };
      if (list.some(c => c.fresh)) { if (owner) await call('seen_comments', {upto: list[0].id}); else try { localStorage.setItem('cmseen', list[0].id); } catch (e) {} news(); }
    };

    if (want) jump(...want); mount(); news();
    document.addEventListener('visibilitychange', () => { if (document.hidden) return; const t = tripNow(); if (t && !dlg.open) load(t); if (!dlg.open) news(); });
    // told once, when a story is open: how to comment
    let told; try { told = localStorage.getItem('cmtold'); } catch (e) {}
    if (!told) { const h = document.createElement('div'); h.id = 'cmhint'; h.setAttribute('role', 'note'); h.innerHTML = `<span>💬 <b>אפשר להגיב על הסיפור.</b> ${fine.matches ? 'מסמנים מילה או משפט' : 'לחיצה ארוכה על מילה'}, ולוחצים "להגיב".</span><button type="button">הבנתי</button>`;
      const put = () => { const c = document.querySelector('#main .tcol .tools'); if (c && !h.isConnected && !told) c.after(h); }; h.querySelector('button').onclick = () => { told = 1; try { localStorage.setItem('cmtold', '1'); } catch (e) {} h.remove(); }; new MutationObserver(put).observe(document.getElementById('main'), {childList: true}); put(); }
  }

  // the owner decides when a new day opens to friends, and whether a mail goes out with it
  function updates() {
    const b = document.createElement('button'), d = document.createElement('dialog'); b.id = 'ubtn'; b.type = 'button'; b.innerHTML = '<i aria-hidden="true">📣</i><span>עדכון</span>'; b.setAttribute('aria-label', 'לשחרר ימים ולשלוח עדכון לחברים'); d.id = 'udlg';
    document.getElementById('dock').append(b); document.body.append(d);
    const call = async body => { const {data, error} = await sb.functions.invoke('notify', {body}); if (!error) return data; let m = ''; try { m = (await error.context.json()).error; } catch (e) {} throw new Error(m); };
    const WHY = {'no password': 'חסרה סיסמת האפליקציה של Gmail.', 'gmail refused the password': 'Gmail לא קיבל את הסיסמה. צריך ליצור חדשה.', 'no readers': 'עוד אף אחד לא נרשם לעדכונים.'};
    const draft = y => y.title.includes('(טיוטה)');  // never offered for release, so a half-written day cannot slip out with the others
    const paint = n => { b.querySelector('span').textContent = 'עדכון' + (n ? ` (${n})` : ''); };
    // a style rule, not a class: the viewer redraws the days and would drop the class
    const tag = document.createElement('style'); document.head.append(tag);
    const mark = days => {
      waiting.clear(); days.forEach(y => waiting.add(y.key.split('/')[1]));
      const ids = days.map(y => CSS.escape(y.key.split('/')[1])), pill = 'display:block;width:fit-content;border-radius:999px;background:#c2410c;color:#fff;';
      tag.textContent = ids.length ? ids.map(i => `#d-${i} .dtt h3::after`).join() + `{content:'עוד לא שוחרר · רק אתה רואה';${pill}margin-top:8px;padding:3px 12px;font:700 13px/1.6 Heebo,sans-serif}`
        + ids.map(i => `.toc [data-d=${i}]::after`).join() + `{content:'לא שוחרר';${pill}margin-top:3px;padding:1px 9px;font:700 11.5px/1.6 Heebo,sans-serif}` : '';
    };
    const state = async () => { const x = await call({action: 'status'}), wait = x.days.filter(y => !y.released); paint(x.days.filter(y => !y.sent && !draft(y)).length); mark(wait); return x; };
    const draw = async () => {
      d.innerHTML = '<h2>עדכון לחברים</h2><p>טוען…</p>'; if (!d.open) d.showModal();
      let x; try { x = await state(); } catch (e) { d.innerHTML = '<h2>עדכון לחברים</h2><p>לא נטען. נסה שוב.</p><button class="ucl" type="button">סגירה</button>'; return; }
      const who = x.readers === 1 ? 'לחבר אחד' : `ל-${x.readers} חברים`, days = x.days.slice(-14).reverse();
      d.innerHTML = `<h2>לשחרר ימים לחברים</h2><p>יום חדש מופיע רק אצלך עד שאתה משחרר אותו. מייל יוצא רק אם אתה שולח, ורק למי שנרשם: כותרת וקישור, בלי הסיפור.</p><form><fieldset><legend>על אילו ימים?</legend>${days.map(y => `<label><input type="checkbox" value="${esc(y.key)}"${draft(y) ? ' disabled' : y.sent ? '' : ' checked'}><span>${esc(y.title)}<small>${draft(y) ? 'טיוטה, לא נשלחת' : !y.released ? 'עוד לא שוחרר' : y.sent ? 'שוחרר, נשלח מייל' : 'שוחרר, בלי מייל'}</small></span></label>`).join('')}</fieldset><label class="unote">כמה מילים ממך (לא חובה)<textarea rows="3" maxlength="600"></textarea></label><p class="ust" role="status">${x.readers ? '' : 'עוד אף אחד לא נרשם לעדכונים.'}</p><div class="uact"><button class="ut" type="button">מייל ניסיון אליי</button><button class="ur" type="button">לשחרר בלי מייל</button><button class="gbtn" type="submit"${x.readers ? '' : ' disabled'}>לשחרר ולשלוח ${who}</button></div></form><button class="ucl" type="button">סגירה</button>`;
      const f = d.querySelector('form'), st = d.querySelector('.ust'), go = f.querySelector('.gbtn'), rel = f.querySelector('.ur'), label = go.textContent, rlabel = rel.textContent; let sure = '';
      const calm = () => { sure = ''; go.textContent = label; rel.textContent = rlabel; };
      const send = async action => {
        const keys = [...f.querySelectorAll('input:checked')].map(i => i.value); if (!keys.length) { st.textContent = 'צריך לבחור לפחות יום אחד.'; return calm(); }
        // the second tap is the confirmation: neither a mail nor an opened day can be taken back
        if (action !== 'test' && sure !== action) { calm(); sure = action; (action === 'send' ? go : rel).textContent = 'בטוח? ללחוץ שוב'; return; }
        const bs = f.querySelectorAll('button'); bs.forEach(z => z.disabled = true); st.textContent = 'שולח…';
        try {
          const o = await call({action, keys, note: f.querySelector('textarea').value});
          if (action === 'release') { await draw(); d.querySelector('.ust').textContent = 'שוחרר ✓ החברים רואים את זה עכשיו.'; return; }
          st.textContent = action === 'test' ? 'נשלח אליך. תבדוק את המייל.' : `נשלח ${o.mailed === 1 ? 'לחבר אחד' : `ל-${o.mailed} חברים`} ✓${o.failed ? ` (${o.failed} לא נשלחו)` : ''}`;
          if (action === 'send') { state().catch(() => {}); go.textContent = label; f.querySelector('.ut').disabled = false; return; }
        } catch (e) { st.textContent = WHY[e.message] || 'השליחה לא הצליחה. נסה שוב.'; }
        calm(); f.querySelector('.ut').disabled = rel.disabled = false; go.disabled = !x.readers;
      };
      f.onsubmit = e => { e.preventDefault(); send('send'); }; rel.onclick = () => send('release'); f.querySelector('.ut').onclick = () => { calm(); send('test'); }; f.addEventListener('change', calm);
    };
    d.addEventListener('click', e => { if (e.target === d || e.target.closest('.ucl')) d.close(); });
    b.onclick = draw; state().catch(() => {});
  }

  // the owner's list: approve, remove, or add an address in advance
  function people() {
    const b = document.createElement('button'), d = document.createElement('dialog'); b.id = 'pbtn'; b.type = 'button'; d.id = 'pdlg';
    document.getElementById('dock').append(b); document.body.append(d);
    const LAB = {pending: 'מחכה לאישור', approved: 'יש גישה', declined: 'נדחה'}, ORD = {pending: 0, approved: 1, declined: 2};
    let all = [], ppl = null;
    const same = s => (s || '').trim().toLowerCase().replace(/\s+/g, ' '), total = p => Object.values(p.c).reduce((a, n) => a + n, 0), dd = n => n === 1 ? 'יום אחד' : n + ' ימים';
    // who he is in the diary and how many days they were together; "not linked" is how Yariv sees whom to link
    const link = x => {
      if (!ppl || x.status !== 'approved' || x.email === 'yarivgavriel2@gmail.com') return '';
      const now = x.diary ?? (ppl.find(p => p.as?.some(a => same(a) === same(x.name)))?.n || ''), p = ppl.find(p => p.n === now);
      return `<label class="plk${p || x.diary === '' ? '' : ' off'}"><span>${p ? dd(total(p)) : x.diary === '' ? 'לא ביומן' : 'לקשר'}</span><select data-lk="${esc(x.email)}" title="מי זה ביומן" aria-label="מי זה ביומן: ${esc(x.name || x.email)}"${'diary' in x ? '' : ' disabled'}>${p || x.diary === '' ? '' : '<option value="" disabled selected>לבחור מי זה…</option>'}<option value=""${x.diary === '' ? ' selected' : ''}>לא מופיע ביומן</option>${ppl.map(q => `<option value="${esc(q.n)}"${q.n === now ? ' selected' : ''}>${esc(q.n)} (${total(q)})</option>`).join('')}</select></label>`;
    };
    const draw = async () => {
      const [{data, error}] = await Promise.all([sb.from('people').select('*').order('asked_at', {ascending: false}), ppl || window.fetch('people.json').then(r => r.json()).then(j => { ppl = j.people.sort((a, b) => a.n.localeCompare(b.n, 'he')); }).catch(() => {})]);
      if (error) { b.innerHTML = '<i aria-hidden="true">👥</i><span>שגיאה</span>'; return; }
      all = data; const n = data.filter(x => x.status === 'pending').length;
      b.innerHTML = `<i aria-hidden="true">👥</i><span>חברים${n ? ` (${n})` : ''}</span>`; b.setAttribute('aria-label', 'חברים' + (n ? `, ${n} מחכים לאישור` : '')); b.classList.toggle('new', !!n);
      data.sort((x, y) => ORD[x.status] - ORD[y.status]);
      d.innerHTML = `<h2>מי קורא את היומן</h2><p>מי שתאשר או תוסיף יקבל מייל עם קישור.</p><p class="pst" role="status"></p><form id="padd"><input type="email" required placeholder="מייל Google של חבר" dir="ltr" aria-label="מייל"><button class="gbtn">להוסיף</button></form><ul>${data.map(x => `<li><div><b>${esc(x.name || x.email)}</b><small>${x.notify ? '🔔 ' : ''}${x.status === 'approved' ? '' : LAB[x.status] + ' · '}<bdi>${esc(x.email)}</bdi></small></div>${link(x)}${x.status !== 'approved' ? `<button class="gbtn" data-ok="${esc(x.email)}">לאשר</button>` : ''}${x.status === 'pending' ? `<button data-no="${esc(x.email)}">לדחות</button>` : `<button class="prm" data-rm="${esc(x.email)}" title="להסיר" aria-label="להסיר את ${esc(x.name || x.email)}">✕</button>`}</li>`).join('') || '<li>עוד אין אף אחד.</li>'}</ul><button id="pcl" type="button">סגירה</button>`;
    };
    const tell = m => { const s = d.querySelector('.pst'); if (s) s.textContent = m; };
    const run = async q => { const {error} = await q; await draw(); if (error) tell('השינוי לא נשמר. נסה שוב.'); return !error; };
    // the access is saved first: a mail that fails must not undo it
    const letIn = async (email, q) => {
      if (all.some(x => x.email === email && x.status === 'approved')) return tell('כבר יש לו גישה.');
      if (!await run(q)) return; tell('אושר ✓ שולח מייל…');
      const {error} = await sb.functions.invoke('notify', {body: {action: 'welcome', email}});
      tell(error ? 'אושר ✓ אבל המייל לא נשלח. שלח לו את הקישור בעצמך.' : `אושר ✓ נשלח מייל ל-${email}`);
    };
    d.onclick = e => {
      const x = e.target.dataset || {};
      if (e.target.id === 'pcl' || e.target === d) return d.close();
      if (x.ok) letIn(x.ok, sb.from('people').update({status: 'approved'}).eq('email', x.ok));
      if (x.no) run(sb.from('people').update({status: 'declined'}).eq('email', x.no));
      if (x.rm && !x.sure) { const t = e.target; t.dataset.sure = 1; t.textContent = 'להסיר?'; setTimeout(() => { delete t.dataset.sure; t.textContent = '✕'; }, 4000); return; }
      if (x.rm) run(sb.from('people').delete().eq('email', x.rm));
    };
    d.addEventListener('change', async e => { const s = e.target; if (!s.dataset.lk) return; if (await run(sb.from('people').update({diary: s.value}).eq('email', s.dataset.lk))) tell(s.value ? `קושר ל${s.value} ✓` : 'הקישור הוסר ✓'); });
    d.addEventListener('submit', e => { e.preventDefault(); const v = lower(d.querySelector('input').value.trim()); if (v) letIn(v, sb.from('people').upsert({email: v, status: 'approved'})); });
    b.onclick = async () => { await draw(); d.showModal(); };
    draw();
  }
  start().catch(() => say('<p>אין חיבור כרגע. נסו לרענן.</p>'));
})();

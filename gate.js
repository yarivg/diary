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
    const me = lower(session.user.email), {data: owner} = await sb.rpc('is_owner');
    if (!owner) {
      const {data, error} = await sb.from('people').select('status').eq('email', me).maybeSingle();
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
        say(`<p>הבקשה נשלחה!<br>עכשיו תשלחו לי הודעה, אני אוסיף אתכם, ואז תרעננו את הדף.</p>${out}`);
        return on('gout', signOut);
      }
    }
    await open(owner);
  }

  async function open(owner) {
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
    // the viewer's "updates" line becomes a mail switch here
    let mail = false; { const {data} = await sb.rpc('my_notify'); mail = !!data; }
    // config.js: mail stays "soon" until the sender's app password is set
    const soon = !window.DIARY.mail;
    window.DIARY_FOLLOW = () => soon ? '<p class="follow mailf"><button type="button" class="mailb soon" disabled>🔔 עדכונים במייל: בקרוב</button>' + instBtn() + '</p>' : `<p class="follow mailf"><button type="button" class="mailb" aria-pressed="${mail}">${mail ? '🔔 תקבלו מייל על כל יום חדש · לביטול' : '🔔 לקבל מייל כשיש יום חדש'}</button>${instBtn()}</p>`;
    // the same switch as a small bell in the trips bar, which stays on top while scrolling the home page
    const bell = document.createElement('button'); bell.type = 'button'; bell.className = 'mailb bell';
    const paint = msg => { if (soon) { bell.textContent = '🔔 בקרוב'; bell.disabled = true; bell.classList.add('soon'); bell.title = 'עדכונים במייל על ימים חדשים: בקרוב'; bell.setAttribute('aria-label', bell.title); return; } bell.textContent = msg || (mail ? '🔔 ✓' : '🔔 עדכונים'); bell.setAttribute('aria-pressed', mail); bell.title = mail ? 'תקבלו מייל על כל יום חדש. לחיצה מבטלת' : 'לקבל מייל כשיש יום חדש'; bell.setAttribute('aria-label', bell.title); };
    paint(); document.getElementById('nav').append(bell);
    document.addEventListener('click', async e => {
      const b = e.target.closest('.mailb'); if (!b || b.disabled) return; b.disabled = true;
      const {error} = await sb.rpc('set_notify', {want: !mail}); b.disabled = false;
      if (error) { b.textContent = 'לא נשמר, נסו שוב'; return; }
      mail = !mail; document.querySelectorAll('.mailf').forEach(x => x.outerHTML = window.DIARY_FOLLOW());
      paint(b === bell ? (mail ? 'נרשמתם ✓' : 'בוטל') : ''); if (b === bell) setTimeout(() => paint(), 2200);
    });
    const s = document.createElement('script'); s.src = URL.createObjectURL(app);
    s.onload = () => { gate.remove(); document.body.classList.remove('locked'); instBar(); };
    document.body.append(s);
    if (owner || window.DIARY.comments) comments(owner);  // config.js: until it is on, only the owner sees comments
    if (owner) { updates(); people(); }
  }

  // comments under each day, for everyone who can read. One switch hides or shows them all, remembered in this browser
  function comments(owner) {
    const ST = {}; let off = false; try { off = localStorage.getItem('cmoff') === '1'; } catch (e) {}
    const tripNow = () => (location.hash.match(/^#trip-([\w-]+)/) || [])[1];
    const when = s => new Date(s).toLocaleString('he-IL', {day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit'});
    const FORM = (p, ph) => `<form class="cmf" data-p="${p || ''}"><textarea rows="3" maxlength="2000" dir="auto" required placeholder="${ph}" aria-label="${ph}"></textarea><div><button class="gbtn">לשלוח</button><button type="button" class="cmc">ביטול</button></div><p class="cmst" role="status"></p></form>`;
    const one = c => `<div class="cm" data-id="${c.id}"><p class="cmw"><b dir="auto">${esc(c.name)}</b>${c.host ? '<i>כותב היומן</i>' : ''}<time>${when(c.created_at)}</time></p><p class="cmb" dir="auto">${esc(c.body)}</p><p class="cma"><button type="button" class="cmr">להגיב</button>${c.mine || owner ? '<button type="button" class="cmd">למחוק</button>' : ''}</p></div>`;
    const draw = el => {
      const all = (ST[el.dataset.t] || []).filter(c => c.day === el.dataset.day), n = all.length ? ` (${all.length})` : '';
      el.classList.toggle('off', off);
      el.innerHTML = off ? `<button type="button" class="cmx">💬 להציג תגובות${n}</button>`
        : `<div class="cmh"><h4>💬 תגובות${n}</h4><button type="button" class="cmx">להסתיר תגובות</button></div>${all.filter(c => !c.parent).map(c => `<div class="cmt">${one(c)}<div class="cmrs">${all.filter(r => r.parent === c.id).map(one).join('')}</div></div>`).join('')}<button type="button" class="cmn">${all.length ? 'לכתוב תגובה' : 'לכתוב תגובה ראשונה'}</button>`;
    };
    const each = f => document.querySelectorAll('.cms').forEach(f);
    const load = async t => { const {data, error} = await sb.rpc('get_comments', {t}); if (!error) { ST[t] = data; each(el => { if (el.dataset.t === t) draw(el); }); } return !error; };
    const mount = () => {
      const t = tripNow(); if (!t) return;
      let fresh = false;
      document.querySelectorAll('#main .dday[data-sid],#rd article[data-sid]').forEach(h => {
        if (h.querySelector(':scope > .cms')) return;
        const el = document.createElement('section'); el.className = 'cms'; el.dataset.t = t; el.dataset.day = h.dataset.sid; el.setAttribute('aria-label', 'תגובות');
        h.insertBefore(el, h.querySelector(':scope > .dnext')); draw(el); fresh = true;
      });
      if (fresh && !ST[t]) { ST[t] = []; load(t); }
    };
    const ob = new MutationObserver(mount); ['main', 'rd'].forEach(i => ob.observe(document.getElementById(i), {childList: true, subtree: true})); mount();
    // back to the tab: bring new comments, unless something is being written
    document.addEventListener('visibilitychange', () => { const t = tripNow(); if (!document.hidden && t && ST[t] && ![...document.querySelectorAll('.cmf textarea')].some(x => x.value.trim())) load(t); });
    document.addEventListener('click', async e => {
      const b = e.target.closest('.cms button'); if (!b) return;
      const el = b.closest('.cms'), t = el.dataset.t;
      if (b.classList.contains('cmx')) {
        const y = b.getBoundingClientRect().top; off = !off; try { localStorage.setItem('cmoff', off ? '1' : ''); } catch (x) {}
        each(draw); const nb = el.querySelector('.cmx'); (el.closest('.rdsc') || window).scrollBy(0, nb.getBoundingClientRect().top - y); nb.focus({preventScroll: true});
      } else if (b.classList.contains('cmn')) { b.insertAdjacentHTML('afterend', FORM('', 'מה רצית להגיד?')); b.hidden = true; el.querySelector('.cmn + .cmf textarea').focus(); }
      else if (b.classList.contains('cmr')) { const th = b.closest('.cmt'); th.querySelector('.cmf')?.remove(); th.insertAdjacentHTML('beforeend', FORM(b.closest('.cm').dataset.id, 'תגובה ל' + esc(b.closest('.cm').querySelector('b').textContent))); th.querySelector('.cmf textarea').focus(); }
      else if (b.classList.contains('cmc')) { const f = b.closest('form'); if (f.previousElementSibling?.classList.contains('cmn')) f.previousElementSibling.hidden = false; f.remove(); }
      else if (b.classList.contains('cmd')) {
        if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'בטוח? ללחוץ שוב'; setTimeout(() => { if (b.isConnected) { delete b.dataset.sure; b.textContent = 'למחוק'; } }, 4000); return; }
        b.disabled = true; const {error} = await sb.rpc('del_comment', {i: +b.closest('.cm').dataset.id}); if (error || !await load(t)) { b.disabled = false; b.textContent = 'לא נמחק, נסו שוב'; }
      }
    });
    document.addEventListener('submit', async e => {
      const f = e.target.closest?.('.cmf'); if (!f) return; e.preventDefault();
      const el = f.closest('.cms'), st = f.querySelector('.cmst'), go = f.querySelector('.gbtn'), b = f.querySelector('textarea').value.trim(); if (!b) return;
      go.disabled = true; st.textContent = 'שולח…';
      const {error} = await sb.rpc('add_comment', {t: el.dataset.t, d: el.dataset.day, p: +f.dataset.p || null, b});
      if (error) { go.disabled = false; st.textContent = /slow/.test(error.message) ? 'הרבה תגובות בזמן קצר. נסו שוב בעוד שעה.' : 'התגובה לא נשלחה. נסו שוב.'; return; }
      if (!await load(el.dataset.t)) st.textContent = 'נשלח ✓ רעננו כדי לראות.';
    });
  }

  // the owner decides when a new day opens to friends, and whether a mail goes out with it
  function updates() {
    const b = document.createElement('button'), d = document.createElement('dialog'); b.id = 'ubtn'; b.type = 'button'; b.innerHTML = '<i aria-hidden="true">📣</i><span>עדכון</span>'; b.setAttribute('aria-label', 'לשחרר ימים ולשלוח עדכון לחברים'); d.id = 'udlg';
    document.getElementById('dock').append(b); document.body.append(d);
    const call = async body => { const {data, error} = await sb.functions.invoke('notify', {body}); if (!error) return data; let m = ''; try { m = (await error.context.json()).error; } catch (e) {} throw new Error(m); };
    const WHY = {'no password': 'חסרה סיסמת האפליקציה של Gmail.', 'gmail refused the password': 'Gmail לא קיבל את הסיסמה. צריך ליצור חדשה.', 'no readers': 'עוד אף אחד לא נרשם לעדכונים.'};
    const paint = n => { b.querySelector('span').textContent = 'עדכון' + (n ? ` (${n})` : ''); };
    // a style rule, not a class: the viewer redraws the days and would drop the class
    const tag = document.createElement('style'); document.head.append(tag);
    const mark = days => {
      const ids = days.map(y => CSS.escape(y.key.split('/')[1])), pill = 'display:block;width:fit-content;border-radius:999px;background:#c2410c;color:#fff;';
      tag.textContent = ids.length ? ids.map(i => `#d-${i} .dtt h3::after`).join() + `{content:'עוד לא שוחרר · רק אתה רואה';${pill}margin-top:8px;padding:3px 12px;font:700 13px/1.6 Heebo,sans-serif}`
        + ids.map(i => `.toc [data-d=${i}]::after`).join() + `{content:'לא שוחרר';${pill}margin-top:3px;padding:1px 9px;font:700 11.5px/1.6 Heebo,sans-serif}` : '';
    };
    const state = async () => { const x = await call({action: 'status'}), wait = x.days.filter(y => !y.released); paint(x.days.filter(y => !y.sent).length); mark(wait); return x; };
    const draw = async () => {
      d.innerHTML = '<h2>עדכון לחברים</h2><p>טוען…</p>'; if (!d.open) d.showModal();
      let x; try { x = await state(); } catch (e) { d.innerHTML = '<h2>עדכון לחברים</h2><p>לא נטען. נסה שוב.</p><button class="ucl" type="button">סגירה</button>'; return; }
      const who = x.readers === 1 ? 'לחבר אחד' : `ל-${x.readers} חברים`, days = x.days.slice(-14).reverse();
      d.innerHTML = `<h2>לשחרר ימים לחברים</h2><p>יום חדש מופיע רק אצלך עד שאתה משחרר אותו. מייל יוצא רק אם אתה שולח, ורק למי שנרשם: כותרת וקישור, בלי הסיפור.</p><form><fieldset><legend>על אילו ימים?</legend>${days.map(y => `<label><input type="checkbox" value="${esc(y.key)}"${y.sent ? '' : ' checked'}><span>${esc(y.title)}<small>${!y.released ? 'עוד לא שוחרר' : y.sent ? 'שוחרר, נשלח מייל' : 'שוחרר, בלי מייל'}</small></span></label>`).join('')}</fieldset><label class="unote">כמה מילים ממך (לא חובה)<textarea rows="3" maxlength="600"></textarea></label><p class="ust" role="status">${x.readers ? '' : 'עוד אף אחד לא נרשם לעדכונים.'}</p><div class="uact"><button class="ut" type="button">מייל ניסיון אליי</button><button class="ur" type="button">לשחרר בלי מייל</button><button class="gbtn" type="submit"${x.readers ? '' : ' disabled'}>לשחרר ולשלוח ${who}</button></div></form><button class="ucl" type="button">סגירה</button>`;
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
    const draw = async () => {
      const {data, error} = await sb.from('people').select('*').order('asked_at', {ascending: false});
      if (error) { b.innerHTML = '<i aria-hidden="true">👥</i><span>שגיאה</span>'; return; }
      const n = data.filter(x => x.status === 'pending').length;
      b.innerHTML = `<i aria-hidden="true">👥</i><span>חברים${n ? ` (${n})` : ''}</span>`; b.setAttribute('aria-label', 'חברים' + (n ? `, ${n} מחכים לאישור` : '')); b.classList.toggle('new', !!n);
      data.sort((x, y) => ORD[x.status] - ORD[y.status]);
      d.innerHTML = `<h2>מי קורא את היומן</h2><form id="padd"><input type="email" required placeholder="מייל Google של חבר" dir="ltr" aria-label="מייל"><button class="gbtn">להוסיף</button></form><ul>${data.map(x => `<li><div><b>${esc(x.name || x.email)}</b><small><bdi>${esc(x.email)}</bdi> · ${LAB[x.status]}${x.notify ? ' · 🔔' : ''}</small></div>${x.status !== 'approved' ? `<button class="gbtn" data-ok="${esc(x.email)}">לאשר</button>` : ''}${x.status === 'pending' ? `<button data-no="${esc(x.email)}">לדחות</button>` : `<button data-rm="${esc(x.email)}">להסיר</button>`}</li>`).join('') || '<li>עוד אין אף אחד.</li>'}</ul><button id="pcl" type="button">סגירה</button>`;
    };
    const run = async q => { const {error} = await q; await draw(); if (error) d.insertAdjacentHTML('afterbegin', '<p>השינוי לא נשמר. נסה שוב.</p>'); };
    d.onclick = e => {
      const x = e.target.dataset || {};
      if (e.target.id === 'pcl' || e.target === d) return d.close();
      if (x.ok) run(sb.from('people').update({status: 'approved'}).eq('email', x.ok));
      if (x.no) run(sb.from('people').update({status: 'declined'}).eq('email', x.no));
      if (x.rm) run(sb.from('people').delete().eq('email', x.rm));
    };
    d.addEventListener('submit', e => { e.preventDefault(); const v = lower(d.querySelector('input').value.trim()); if (v) run(sb.from('people').upsert({email: v, status: 'approved'})); });
    b.onclick = async () => { await draw(); d.showModal(); };
    draw();
  }
  start().catch(() => say('<p>אין חיבור כרגע. נסו לרענן.</p>'));
})();

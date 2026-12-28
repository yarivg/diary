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
    const real = window.fetch.bind(window), ours = /^(trips\.json|world\.json|trips\/[\w-]+\.json|p\/\w+\.jpg)$/;
    // the viewer asks for its files by relative path; they come from the private bucket instead
    window.fetch = async (u, o) => {
      if (typeof u !== 'string' || !ours.test(u)) return real(u, o);
      const blob = await get(u);
      if (u !== 'trips.json') return new Response(blob);
      const idx = JSON.parse(await blob.text());
      await Promise.all(idx.map(async t => { if (t.cover) try { t.cover = URL.createObjectURL(await get(t.cover.split('?')[0])); } catch (e) { delete t.cover; } }));
      return new Response(JSON.stringify(idx));
    };
    let app; try { app = await get('app.js'); } catch (e) { say('<p>היומן לא נטען. נסו לרענן.</p>' + out); return on('gout', signOut); }
    try { const h = sessionStorage.getItem('back'); sessionStorage.removeItem('back'); if (h && !location.hash) history.replaceState(null, '', h); } catch (e) {}
    // the viewer's "updates" line becomes a mail switch here
    let mail = false; { const {data} = await sb.rpc('my_notify'); mail = !!data; }
    // config.js: mail stays "soon" until the sender's app password is set
    const soon = !window.DIARY.mail;
    window.DIARY_FOLLOW = () => soon ? '<p class="follow mailf"><button type="button" class="mailb soon" disabled>🔔 עדכונים במייל: בקרוב</button></p>' : `<p class="follow mailf"><button type="button" class="mailb" aria-pressed="${mail}">${mail ? '🔔 תקבלו מייל על כל יום חדש · לביטול' : '🔔 לקבל מייל כשיש יום חדש'}</button></p>`;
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
    s.onload = () => { gate.remove(); document.body.classList.remove('locked'); };
    document.body.append(s);
    if (owner) people();
  }

  // the owner's list: approve, remove, or add an address in advance
  function people() {
    const b = document.createElement('button'), d = document.createElement('dialog'); b.id = 'pbtn'; b.type = 'button'; d.id = 'pdlg';
    document.body.append(b, d);
    const LAB = {pending: 'מחכה לאישור', approved: 'יש גישה', declined: 'נדחה'}, ORD = {pending: 0, approved: 1, declined: 2};
    const draw = async () => {
      const {data, error} = await sb.from('people').select('*').order('asked_at', {ascending: false});
      if (error) { b.textContent = '👥 שגיאה'; return; }
      const n = data.filter(x => x.status === 'pending').length;
      b.textContent = '👥 חברים' + (n ? ` (${n} מחכים)` : ''); b.classList.toggle('new', !!n);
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

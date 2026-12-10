/* AMIT AI - Civil Engineering Expert. Self-contained module for CEMA (loads after index.html's main script).
   Needs: SB_URL/SB_KEY set, window.cemaToken (Supabase session token), supabase-amitai-v9.sql run, edge function amit-ai deployed. */
(function () {
  'use strict';
  var MODES = { beginner: 'Beginner', btech: 'BTech Student', diploma: 'Diploma', exam: 'Competitive Exam', pro: 'Professional Engineer', site: 'Site Engineer' };
  var SUBJ = ['general', 'Engineering Mechanics', 'Engineering Mathematics', 'Surveying and Geomatics', 'Fluid Mechanics', 'Strength of Materials', 'Structural Analysis', 'RCC Design', 'Steel Structure Design', 'Geotechnical Engineering', 'Transportation Engineering', 'Environmental Engineering', 'Building Materials and Construction', 'Estimation and Costing', 'Construction Management', 'CAD and BIM'];
  var QUICK = [
    ['🧮 Numerical', 'Solve a numerical step by step: a simply supported beam of 5 m span carries a UDL of 20 kN/m. Find reactions, maximum bending moment and maximum shear force.'],
    ['📝 10 MCQs', 'Create 10 MCQs with answers and short explanations on the selected subject.'],
    ['🎤 Viva', 'Ask me 10 likely viva questions on the selected subject with crisp model answers.'],
    ['🎯 AKTU CO1-CO5', 'Make an AKTU-style practice paper on the selected subject with questions tagged CO1, CO2, CO3, CO4 and CO5 (practice questions, not verified previous-year papers).'],
    ['📐 AutoCAD', 'Explain the 15 most useful AutoCAD commands for civil drawings with examples.'],
    ['🏗️ BBS / BOQ', 'Explain how to prepare a Bar Bending Schedule and BOQ for a RCC beam, with a worked example.'],
    ['🧱 Site procedure', 'Explain the site procedure and quality checks for casting an RCC slab.']
  ];
  var S = { chats: [], cur: null, msgs: [], busy: false, ctl: null, tab: 'chat', st: null, att: null, rec: null, mode: 'btech', subject: 'general', lang: 'hinglish', menu: false };
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  try { var pr = JSON.parse(localStorage.cema_amit_pref || '{}'); ['mode', 'subject', 'lang'].forEach(function (k) { if (pr[k]) S[k] = pr[k]; }); } catch (e) {}

  /* ---------- tiny safe Markdown ---------- */
  function md(src) {
    var blocks = [];
    src = esc(src).replace(/```[\w-]*\n([\s\S]*?)(```|$)/g, function (_, c) { blocks.push('<pre class="amt-code"><code>' + c.replace(/\n$/, '') + '</code></pre>'); return '\u0000' + (blocks.length - 1) + '\u0000'; });
    var inl = function (t) { return t.replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<i>$2</i>'); };
    var out = [], lines = src.split('\n'), i = 0;
    while (i < lines.length) {
      var l = lines[i], m;
      if (/^\u0000\d+\u0000$/.test(l.trim())) { out.push(l.trim()); i++; }
      else if ((m = l.match(/^(#{1,4})\s+(.*)/))) { out.push('<h' + (m[1].length + 2) + '>' + inl(m[2]) + '</h' + (m[1].length + 2) + '>'); i++; }
      else if (/^\s*\|.*\|\s*$/.test(l) && /^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1] || '')) {
        var rows = []; while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) { rows.push(lines[i]); i++; }
        var cells = function (r) { return r.trim().replace(/^\||\|$/g, '').split('|').map(function (c) { return inl(c.trim()); }); };
        var h = cells(rows[0]), body = rows.slice(2).map(cells);
        out.push('<div class="amt-tw"><table><tr>' + h.map(function (c) { return '<th>' + c + '</th>'; }).join('') + '</tr>' + body.map(function (r) { return '<tr>' + r.map(function (c) { return '<td>' + c + '</td>'; }).join('') + '</tr>'; }).join('') + '</table></div>');
      }
      else if (/^\s*([-*]|\d+[.)])\s+/.test(l)) {
        var ord = /^\s*\d/.test(l), it = []; while (i < lines.length && /^\s*([-*]|\d+[.)])\s+/.test(lines[i])) { it.push('<li>' + inl(lines[i].replace(/^\s*([-*]|\d+[.)])\s+/, '')) + '</li>'); i++; }
        out.push((ord ? '<ol>' : '<ul>') + it.join('') + (ord ? '</ol>' : '</ul>'));
      }
      else if (!l.trim()) i++;
      else { var p = []; while (i < lines.length && lines[i].trim() && !/^(#{1,4}\s|\s*\||\s*([-*]|\d+[.)])\s|\u0000)/.test(lines[i])) { p.push(inl(lines[i])); i++; } if (!p.length) { p.push(inl(lines[i])); i++; } out.push('<p>' + p.join('<br>') + '</p>'); }
    }
    return out.join('').replace(/\u0000(\d+)\u0000/g, function (_, n) { return blocks[+n]; });
  }

  /* ---------- Supabase helpers (user token; RLS enforces ownership) ---------- */
  var ready = function () { return typeof sbReady === 'function' && sbReady() && typeof window.cemaToken === 'function'; };
  async function tk() { return window.cemaToken ? await window.cemaToken() : null; }
  function uidOf(t) { try { return JSON.parse(atob(t.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).sub; } catch (e) { return null; } }
  async function rest(path, o) {
    o = o || {}; var t = await tk(); if (!t) throw new Error('Please log in first.');
    var r = await fetch(SB_URL.replace(/\/$/, '') + '/rest/v1/' + path, { method: o.m || 'GET', headers: Object.assign({ apikey: SB_KEY, Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' }, o.h || {}), body: o.b ? JSON.stringify(o.b) : undefined });
    var x = await r.text(), j = null; try { j = x ? JSON.parse(x) : null; } catch (e) {}
    if (!r.ok) throw new Error((j && (j.message || j.error)) || 'Request failed (' + r.status + ')');
    return j;
  }
  var rpc = function (fn, b) { return rest('rpc/' + fn, { m: 'POST', b: b || {} }); };

  /* ---------- styles ---------- */
  function css() {
    if ($('amt-css')) return;
    var s = document.createElement('style'); s.id = 'amt-css';
    s.textContent = '.amt{--bg:#f4f8fb;--card:rgba(255,255,255,.72);--bd:rgba(15,40,80,.14);--tx:#0b1b33;--mu:#51647f;--cy:#0891b2;--em:#059669;--inp:#fff;display:flex;gap:12px;height:calc(100vh - 120px);min-height:520px;color:var(--tx)}' +
      'html.dark .amt{--bg:#06122a;--card:rgba(17,40,79,.55);--bd:rgba(103,232,249,.18);--tx:#e6f0ff;--mu:#93a9c9;--cy:#22d3ee;--em:#34d399;--inp:rgba(6,18,42,.7)}' +
      '.amt *{box-sizing:border-box}.amt-side,.amt-main{background:var(--card);border:1px solid var(--bd);border-radius:18px;backdrop-filter:blur(16px);-webkit-backdrop-filter:blur(16px)}' +
      '.amt-side{width:260px;flex:none;display:flex;flex-direction:column;padding:10px;gap:8px;overflow:hidden}.amt-main{flex:1;min-width:0;display:flex;flex-direction:column;overflow:hidden}' +
      '.amt-hd{padding:10px 14px;border-bottom:1px solid var(--bd);display:flex;flex-wrap:wrap;gap:8px;align-items:center}.amt-hd b{font-size:15px;background:linear-gradient(90deg,var(--cy),var(--em));-webkit-background-clip:text;background-clip:text;color:transparent;font-weight:900}' +
      '.amt select,.amt textarea{background:var(--inp);color:var(--tx);border:1px solid var(--bd);border-radius:10px;padding:7px 8px;font:inherit;font-size:13px;max-width:100%}' +
      '.amt-b{border:1px solid var(--bd);background:transparent;color:var(--tx);border-radius:10px;padding:7px 11px;font-size:13px;font-weight:700;cursor:pointer}.amt-b:hover{border-color:var(--cy)}.amt-b:disabled{opacity:.5;cursor:default}' +
      '.amt-p{background:linear-gradient(135deg,var(--cy),var(--em));color:#032;border:0}' +
      '.amt-list{overflow:auto;flex:1;display:flex;flex-direction:column;gap:4px}.amt-it{display:flex;align-items:center;gap:6px;padding:8px 10px;border-radius:10px;font-size:13px;cursor:pointer;border:1px solid transparent}.amt-it:hover,.amt-it.on{border-color:var(--cy);background:rgba(34,211,238,.08)}.amt-it span{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
      '.amt-msgs{flex:1;overflow:auto;padding:14px;display:flex;flex-direction:column;gap:12px}.amt-m{max-width:min(860px,94%);padding:11px 14px;border-radius:16px;font-size:14.5px;line-height:1.65;border:1px solid var(--bd);overflow-wrap:anywhere}' +
      '.amt-m.u{align-self:flex-end;background:linear-gradient(135deg,rgba(34,211,238,.22),rgba(52,211,153,.2))}.amt-m.a{align-self:flex-start;background:var(--card)}' +
      '.amt-m p{margin:6px 0}.amt-m h3,.amt-m h4,.amt-m h5{margin:12px 0 4px;color:var(--cy)}.amt-m ul,.amt-m ol{margin:6px 0 6px 20px}.amt-m code{background:rgba(34,211,238,.14);padding:1px 5px;border-radius:5px;font-size:13px}' +
      '.amt-code{background:#061226;color:#a7f3d0;padding:10px;border-radius:10px;overflow:auto;font-size:12.5px;line-height:1.5}.amt-code code{background:none;padding:0;color:inherit}.amt-tw{overflow:auto;margin:8px 0}.amt-m table{border-collapse:collapse;font-size:13px}.amt-m th,.amt-m td{border:1px solid var(--bd);padding:5px 9px}.amt-m th{background:rgba(34,211,238,.14)}' +
      '.amt-act{display:flex;gap:6px;margin-top:8px;flex-wrap:wrap}.amt-act button{font-size:12px;padding:4px 9px}' +
      '.amt-dot{display:inline-flex;gap:4px}.amt-dot i{width:7px;height:7px;border-radius:50%;background:var(--cy);animation:amtb 1s infinite}.amt-dot i:nth-child(2){animation-delay:.15s}.amt-dot i:nth-child(3){animation-delay:.3s}@keyframes amtb{0%,80%,100%{opacity:.25;transform:translateY(0)}40%{opacity:1;transform:translateY(-4px)}}' +
      '.amt-warn{font-size:11.5px;color:var(--mu);padding:6px 14px;border-top:1px solid var(--bd)}.amt-err{border-color:#ef4444;color:#ef4444}' +
      '.amt-q{display:flex;gap:6px;flex-wrap:wrap;padding:0 14px 8px}.amt-q button{font-size:12px;padding:5px 9px;border-radius:99px}' +
      '.amt-cp{padding:10px 14px;border-top:1px solid var(--bd);display:flex;gap:8px;align-items:flex-end}.amt-cp textarea{flex:1;resize:none;min-height:44px;max-height:140px}' +
      '.amt-ad{padding:14px;overflow:auto}.amt-ad table{width:100%;border-collapse:collapse;font-size:13px}.amt-ad th,.amt-ad td{border-bottom:1px solid var(--bd);padding:6px;text-align:left}.amt-kp{display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:8px;margin:10px 0}.amt-kp div{border:1px solid var(--bd);border-radius:12px;padding:10px;font-size:12px;color:var(--mu)}.amt-kp b{display:block;font-size:22px;color:var(--cy)}' +
      '@media(max-width:820px){.amt{height:calc(100vh - 100px)}.amt-side{position:fixed;z-index:60;left:8px;top:70px;bottom:8px;width:min(86vw,300px);display:none;background:var(--bg)}.amt-side.show{display:flex}}';
    document.head.appendChild(s);
  }

  /* ---------- view ---------- */
  window.viewAmitAI = function () {
    css();
    if (!ready()) return '<div class="card" style="max-width:720px"><h2 style="font-weight:900">🤖 AMIT AI – Civil Engineering Expert</h2><p style="font-size:14px;line-height:1.7;margin-top:8px">AMIT AI needs the secure backend. One-time setup: run <b>supabase-amitai-v9.sql</b>, deploy the <b>amit-ai</b> Edge Function, fill <b>SB_URL / SB_KEY</b> in index.html, then log in with your account. See <b>AMIT-AI-SETUP.md</b>.</p></div>';
    var o = function (obj, cur) { return Object.keys(obj).map(function (k) { return '<option value="' + k + '"' + (k === cur ? ' selected' : '') + '>' + obj[k] + '</option>'; }).join(''); };
    return '<div class="amt" id="amt"><aside class="amt-side" id="amtSide"><button class="amt-b amt-p" data-a="new">＋ New Chat</button><div class="amt-list" id="amtList"></div><div style="font-size:11px;color:var(--mu)" id="amtUse"></div></aside>' +
      '<section class="amt-main"><div class="amt-hd"><button class="amt-b" data-a="menu" id="amtMenuBtn" style="display:none">☰</button><b>🤖 AMIT AI</b>' +
      '<select id="amtMode" title="Learning mode">' + o(MODES, S.mode) + '</select>' +
      '<select id="amtSubj" title="Subject">' + SUBJ.map(function (x) { return '<option value="' + x + '"' + (x === S.subject ? ' selected' : '') + '>' + (x === 'general' ? 'All subjects' : x) + '</option>'; }).join('') + '</select>' +
      '<select id="amtLang" title="Language">' + o({ hinglish: 'Hinglish', hi: 'हिन्दी', en: 'English' }, S.lang) + '</select>' +
      '<span style="flex:1"></span><button class="amt-b" data-a="tab" data-t="admin" id="amtAdminBtn" style="display:none">🛡️ Admin</button><button class="amt-b" data-a="tab" data-t="chat" id="amtChatBtn" style="display:none">💬 Chat</button></div>' +
      '<div id="amtBody" style="flex:1;display:flex;flex-direction:column;min-height:0"></div></section></div>';
  };

  function chatBody() {
    $('amtBody').innerHTML = '<div class="amt-msgs" id="amtMsgs"></div><div class="amt-q" id="amtQ"></div>' +
      '<div id="amtAtt" style="padding:0 14px;font-size:12px;color:var(--mu)"></div>' +
      '<div class="amt-cp"><label class="amt-b" title="Attach image or PDF">📎<input type="file" id="amtFile" accept="image/*,application/pdf" hidden></label><button class="amt-b" data-a="mic" id="amtMic" title="Voice input">🎤</button>' +
      '<textarea id="amtIn" rows="1" placeholder="Ask any Civil Engineering question…"></textarea><button class="amt-b amt-p" data-a="send" id="amtSend">Send ➤</button></div>' +
      '<div class="amt-warn">⚠️ AI can make mistakes. Design outputs are preliminary and not an approved structural design — verify with current IS codes and a qualified engineer.</div>';
    $('amtQ').innerHTML = QUICK.map(function (q, i) { return '<button class="amt-b" data-a="q" data-i="' + i + '">' + q[0] + '</button>'; }).join('');
    drawMsgs();
  }

  function drawMsgs() {
    var box = $('amtMsgs'); if (!box) return;
    if (!S.msgs.length) { box.innerHTML = '<div style="margin:auto;text-align:center;max-width:460px"><div style="font-size:42px">🏗️</div><h3 style="font-weight:900">AMIT AI – Civil Engineering Expert</h3><p style="font-size:13.5px;color:var(--mu);line-height:1.6">LEARN | DESIGN | BUILD | MASTER<br>Ask a doubt, solve a numerical, prepare for viva or an exam. Attach a photo or PDF of a question too.</p></div>'; return; }
    box.innerHTML = S.msgs.map(function (m, i) {
      if (m.role === 'user') return '<div class="amt-m u">' + esc(m.content).replace(/\n/g, '<br>') + '</div>';
      var last = i === S.msgs.length - 1;
      return '<div class="amt-m a' + (m.err ? ' amt-err' : '') + '" data-i="' + i + '">' + (m.content ? (m.err ? esc(m.content) : md(m.content)) : '<span class="amt-dot"><i></i><i></i><i></i></span>') +
        (m.content && !(S.busy && last) ? '<div class="amt-act"><button class="amt-b" data-a="copy" data-i="' + i + '">📋 Copy</button><button class="amt-b" data-a="speak" data-i="' + i + '">🔊 Listen</button><button class="amt-b" data-a="pdf" data-i="' + i + '">📄 PDF</button>' + (last ? '<button class="amt-b" data-a="retry">🔄 Retry</button>' : '') + '</div>' : '') + '</div>';
    }).join('');
    box.scrollTop = box.scrollHeight;
  }

  function drawList() {
    var l = $('amtList'); if (!l) return;
    l.innerHTML = S.chats.length ? S.chats.map(function (c) { return '<div class="amt-it' + (c.id === S.cur ? ' on' : '') + '" data-a="open" data-id="' + c.id + '"><span>' + esc(c.title) + '</span><b data-a="del" data-id="' + c.id + '" title="Delete" style="opacity:.6">🗑</b></div>'; }).join('') : '<div style="font-size:12px;color:var(--mu);padding:8px">No chats yet.</div>';
    if (S.st) $('amtUse').textContent = 'Today: ' + S.st.used + '/' + S.st.limit + ' questions • ' + (S.st.plan === 'premium' ? '⭐ Premium' : 'Free');
  }

  /* ---------- init ---------- */
  window.amitInit = async function () {
    if (!ready() || !$('amt')) return;
    chatBody(); drawList();
    var mq = window.matchMedia('(max-width:820px)'); $('amtMenuBtn').style.display = mq.matches ? '' : 'none';
    try { S.st = await rpc('ai_my_status'); if (S.st && S.st.is_admin) $('amtAdminBtn').style.display = ''; drawList(); } catch (e) {}
    try { S.chats = await rest('ai_chats?select=id,title,mode,subject,lang&order=updated_at.desc&limit=60'); drawList(); } catch (e) { toast('Could not load history: ' + e.message); }
  };
  var toast = function (t) { var m = $('amtMsgs'); if (m) { var d = document.createElement('div'); d.className = 'amt-m a amt-err'; d.textContent = t; m.appendChild(d); m.scrollTop = m.scrollHeight; } };

  async function openChat(id) {
    S.cur = id; S.msgs = []; S.tab = 'chat'; if (!$('amtMsgs')) chatBody(); S.menu = false; $('amtSide').classList.remove('show'); drawList(); drawMsgs();
    try { var r = await rest('ai_messages?chat_id=eq.' + id + '&select=id,role,content&order=id.asc&limit=200'); S.msgs = r; drawMsgs(); } catch (e) { toast(e.message); }
  }
  function newChat() { S.cur = null; S.msgs = []; S.tab = 'chat'; chatBody(); drawList(); $('amtSide').classList.remove('show'); }

  /* ---------- sending / streaming ---------- */
  async function send(text, retry) {
    if (S.busy) return;
    text = (text || '').trim(); if (!text && !retry) return;
    var t = await tk(); if (!t) return toast('Session expired. Please log in again.');
    var pt = null; S.busy = true; $('amtSend').textContent = '■ Stop'; $('amtSend').dataset.a = 'stop';
    try {
      if (!retry) {
        S.msgs.push({ role: 'user', content: text });
        if (!S.cur) { var c = await rest('ai_chats', { m: 'POST', h: { Prefer: 'return=representation' }, b: { user_id: uidOf(t), title: text.slice(0, 60), mode: S.mode, subject: S.subject === 'general' ? 'general' : S.subject.slice(0, 60), lang: S.lang } }); S.cur = c[0].id; S.chats.unshift(c[0]); drawList(); }
        var um = await rest('ai_messages', { m: 'POST', h: { Prefer: 'return=representation' }, b: { chat_id: S.cur, user_id: uidOf(t), role: 'user', content: text.slice(0, 12000) } }); S.msgs[S.msgs.length - 1].id = um[0].id;
      } else { var li = S.msgs.length - 1; if (S.msgs[li] && S.msgs[li].role === 'assistant') { var old = S.msgs.pop(); if (old.id) rest('ai_messages?id=eq.' + old.id, { m: 'DELETE' }).catch(function () {}); } text = S.msgs[S.msgs.length - 1].content; }
      var am = { role: 'assistant', content: '' }; S.msgs.push(am); drawMsgs();
      S.ctl = new AbortController();
      var body = { mode: S.mode, subject: S.subject, lang: S.lang, messages: S.msgs.filter(function (m) { return m !== am && !m.err; }).map(function (m) { return { role: m.role, content: m.content }; }) };
      if (S.att) { body.attachment = S.att.payload; }
      var r = await fetch(SB_URL.replace(/\/$/, '') + '/functions/v1/amit-ai', { method: 'POST', signal: S.ctl.signal, headers: { 'Content-Type': 'application/json', apikey: SB_KEY, Authorization: 'Bearer ' + t }, body: JSON.stringify(body) });
      if (!r.ok) { var ej = {}; try { ej = await r.json(); } catch (e) {} throw new Error(ej.error || 'AI request failed (' + r.status + ')'); }
      S.att = null; $('amtAtt').textContent = '';
      var rd = r.body.getReader(), dec = new TextDecoder(), buf = '', raf = 0;
      for (;;) {
        var x = await rd.read(); if (x.done) break;
        buf += dec.decode(x.value, { stream: true }); var ls = buf.split('\n'); buf = ls.pop();
        ls.forEach(function (l) { if (l.indexOf('data:') === 0) { try { var e = JSON.parse(l.slice(5)); if (e.type === 'content_block_delta' && e.delta && e.delta.text) am.content += e.delta.text; if (e.type === 'error') throw new Error((e.error && e.error.message) || 'Stream error'); } catch (er) { if (er.message && er.message !== 'Unexpected end of JSON input' && !(er instanceof SyntaxError)) throw er; } } });
        if (!raf) raf = requestAnimationFrame(function () { raf = 0; drawMsgs(); });
      }
      if (S.st) { S.st.used++; drawList(); }
    } catch (e) {
      var a = S.msgs[S.msgs.length - 1];
      if (e.name === 'AbortError') { if (a && a.role === 'assistant' && !a.content) S.msgs.pop(); }
      else if (a && a.role === 'assistant') { if (a.content) pt = '⚠️ ' + e.message; else { a.content = '⚠️ ' + e.message + ' — tap Retry.'; a.err = true; } }
      else { if (a && a.role === 'user' && !a.id) S.msgs.pop(); var ib = $('amtIn'); if (ib && !ib.value) ib.value = text; pt = '⚠️ ' + e.message; }
    }
    S.busy = false; S.ctl = null;
    var fin = S.msgs[S.msgs.length - 1];
    if (fin && fin.role === 'assistant' && fin.content && !fin.err) { try { var sv = await rest('ai_messages', { m: 'POST', h: { Prefer: 'return=representation' }, b: { chat_id: S.cur, user_id: uidOf(await tk()), role: 'assistant', content: fin.content.slice(0, 60000) } }); fin.id = sv[0].id; rest('ai_chats?id=eq.' + S.cur, { m: 'PATCH', b: { updated_at: new Date().toISOString() } }).catch(function () {}); } catch (e) {} }
    if ($('amtSend')) { $('amtSend').textContent = 'Send ➤'; $('amtSend').dataset.a = 'send'; } drawMsgs(); if (pt) toast(pt);
  }

  /* ---------- attachments, voice, speech, pdf ---------- */
  function attach(f) {
    if (!f) return; if (f.size > 5 * 1024 * 1024) return toast('File too large (max 5 MB).');
    var fr = new FileReader(); fr.onload = function () {
      var isPdf = f.type === 'application/pdf';
      S.att = { name: f.name, payload: { type: isPdf ? 'document' : 'image', media_type: f.type || 'image/jpeg', data: String(fr.result).split(',')[1] } };
      $('amtAtt').innerHTML = '📎 ' + esc(f.name) + ' <a href="#" data-a="rmatt">remove</a>';
    }; fr.readAsDataURL(f);
  }
  function mic() {
    var SR = window.SpeechRecognition || window.webkitSpeechRecognition; if (!SR) return toast('Voice input is not supported in this browser.');
    if (S.rec) { S.rec.stop(); return; }
    var r = new SR(); r.lang = S.lang === 'en' ? 'en-IN' : 'hi-IN'; r.interimResults = false;
    r.onresult = function (e) { var i = $('amtIn'); i.value = (i.value + ' ' + e.results[0][0].transcript).trim(); };
    r.onend = function () { S.rec = null; if ($('amtMic')) $('amtMic').textContent = '🎤'; }; r.onerror = r.onend;
    S.rec = r; $('amtMic').textContent = '⏺'; r.start();
  }
  function speak(i) {
    if (!('speechSynthesis' in window)) return toast('Text-to-speech not supported.');
    if (speechSynthesis.speaking) { speechSynthesis.cancel(); return; }
    var u = new SpeechSynthesisUtterance(S.msgs[i].content.replace(/[#*`|_>-]/g, ' ').slice(0, 3500)); u.lang = S.lang === 'en' ? 'en-IN' : 'hi-IN'; speechSynthesis.speak(u);
  }
  function pdf(i) {
    var w = window.open('', '_blank'); if (!w) return toast('Allow pop-ups to save the PDF.');
    w.document.write('<!doctype html><title>AMIT AI Answer</title><style>body{font:14px/1.6 Arial;max-width:780px;margin:20px auto;padding:0 14px}h3,h4{color:#0369a1}table{border-collapse:collapse}td,th{border:1px solid #999;padding:4px 8px}pre{background:#eef;padding:8px;white-space:pre-wrap}.f{margin-top:24px;font-size:11px;color:#555;border-top:1px solid #aaa;padding-top:6px}</style><h2>CIVIL ENGINEERING MASTER ACADEMY — AMIT AI</h2>' + md(S.msgs[i].content) + '<div class="f">Preliminary AI-generated answer, not an approved design. Verify with current codes and a qualified engineer. Generated ' + new Date().toLocaleString() + '</div>');
    w.document.close(); setTimeout(function () { w.focus(); w.print(); }, 400);
  }

  /* ---------- admin tab ---------- */
  async function admin() {
    S.tab = 'admin'; var b = $('amtBody'); b.innerHTML = '<div class="amt-ad">Loading…</div>'; $('amtChatBtn').style.display = ''; $('amtAdminBtn').style.display = 'none';
    try {
      var d = await rpc('ai_admin_stats'), s = d.settings;
      b.innerHTML = '<div class="amt-ad"><h3 style="font-weight:900">🛡️ AMIT AI Admin</h3><div class="amt-kp"><div><b>' + d.today + '</b>Questions today</div><div><b>' + d.week + '</b>Last 7 days</div><div><b>' + d.active_week + '</b>Active students (7d)</div><div><b>' + Number(d.tokens_week).toLocaleString() + '</b>Tokens (7d)</div></div>' +
        '<div style="display:flex;gap:10px;flex-wrap:wrap;align-items:end;margin:10px 0"><label style="font-size:12px"><input type="checkbox" id="adOn"' + (s.enabled ? ' checked' : '') + '> AI enabled</label><label style="font-size:12px">Free / day<br><input id="adF" type="number" min="0" value="' + s.free_daily_limit + '" style="width:90px"></label><label style="font-size:12px">Premium / day<br><input id="adP" type="number" min="0" value="' + s.premium_daily_limit + '" style="width:90px"></label><button class="amt-b amt-p" data-a="adsave">Save limits</button></div>' +
        '<input id="adQ" placeholder="Search student…" style="width:100%;margin:6px 0;padding:8px;border-radius:10px;border:1px solid var(--bd);background:var(--inp);color:var(--tx)"><div style="overflow:auto"><table id="adT"><tr><th>Student</th><th>Today</th><th>Total</th><th>Plan</th><th>Access</th></tr>' +
        d.students.map(function (u) { return '<tr data-q="' + esc((u.email + ' ' + u.name).toLowerCase()) + '"><td>' + esc(u.name || '') + '<br><small>' + esc(u.email) + '</small></td><td>' + u.today + '</td><td>' + u.total + '</td><td><button class="amt-b" data-a="plan" data-e="' + esc(u.email) + '" data-p="' + u.plan + '" data-bl="' + u.blocked + '">' + (u.plan === 'premium' ? '⭐ Premium' : 'Free') + '</button></td><td><button class="amt-b" data-a="block" data-e="' + esc(u.email) + '" data-p="' + u.plan + '" data-bl="' + u.blocked + '">' + (u.blocked ? '🚫 Blocked' : '✅ Allowed') + '</button></td></tr>'; }).join('') + '</table></div>' +
        '<p style="font-size:12px;color:var(--mu);margin-top:10px">API key is stored only as an Edge Function secret (Supabase → Edge Functions → Secrets). Subjects/content: edit the lists in the function.</p></div>';
    } catch (e) { b.innerHTML = '<div class="amt-ad">Admin access denied or backend not set up (' + esc(e.message) + ').</div>'; }
  }

  /* ---------- events ---------- */
  document.addEventListener('click', async function (e) {
    var el = e.target.closest && e.target.closest('#amt [data-a]'); if (!el) return; var a = el.dataset.a, i = +el.dataset.i;
    if (a === 'del') { e.stopPropagation(); if (!confirm('Delete this chat?')) return; try { await rest('ai_chats?id=eq.' + el.dataset.id, { m: 'DELETE' }); S.chats = S.chats.filter(function (c) { return c.id !== el.dataset.id; }); if (S.cur === el.dataset.id) newChat(); else drawList(); } catch (er) { toast(er.message); } return; }
    if (a === 'open') return openChat(el.dataset.id);
    if (a === 'new') return newChat();
    if (a === 'menu') return $('amtSide').classList.toggle('show');
    if (a === 'tab') { if (el.dataset.t === 'admin') return admin(); S.tab = 'chat'; $('amtChatBtn').style.display = 'none'; if (S.st && S.st.is_admin) $('amtAdminBtn').style.display = ''; chatBody(); return; }
    if (a === 'send') { var inp = $('amtIn'), v = inp.value; inp.value = ''; return send(v); }
    if (a === 'stop') { if (S.ctl) S.ctl.abort(); return; }
    if (a === 'q') { var q = QUICK[i][1]; $('amtIn').value = q; $('amtIn').focus(); return; }
    if (a === 'retry') return send('', true);
    if (a === 'copy') { try { await navigator.clipboard.writeText(S.msgs[i].content); el.textContent = '✅ Copied'; } catch (er) { toast('Copy failed.'); } return; }
    if (a === 'speak') return speak(i);
    if (a === 'pdf') return pdf(i);
    if (a === 'mic') return mic();
    if (a === 'rmatt') { e.preventDefault(); S.att = null; $('amtAtt').textContent = ''; return; }
    if (a === 'adsave') { try { await rpc('ai_admin_settings', { p_enabled: $('adOn').checked, p_free: +$('adF').value || 0, p_premium: +$('adP').value || 0 }); el.textContent = '✅ Saved'; } catch (er) { alert(er.message); } return; }
    if (a === 'plan' || a === 'block') { var plan = el.dataset.p, bl = el.dataset.bl === 'true'; if (a === 'plan') plan = plan === 'premium' ? 'free' : 'premium'; else bl = !bl; try { await rpc('ai_admin_student', { p_email: el.dataset.e, p_plan: plan, p_blocked: bl }); admin(); } catch (er) { alert(er.message); } }
  });
  document.addEventListener('change', function (e) {
    var t = e.target; if (!t.closest || !t.closest('#amt')) return;
    if (t.id === 'amtFile') { attach(t.files[0]); t.value = ''; return; }
    var k = { amtMode: 'mode', amtSubj: 'subject', amtLang: 'lang' }[t.id]; if (k) { S[k] = t.value; try { localStorage.cema_amit_pref = JSON.stringify({ mode: S.mode, subject: S.subject, lang: S.lang }); } catch (x) {} }
  });
  document.addEventListener('input', function (e) {
    var t = e.target; if (t.id === 'adQ') { var q = t.value.toLowerCase(); document.querySelectorAll('#adT tr[data-q]').forEach(function (r) { r.style.display = r.dataset.q.indexOf(q) > -1 ? '' : 'none'; }); }
    if (t.id === 'amtIn') { t.style.height = 'auto'; t.style.height = Math.min(t.scrollHeight, 140) + 'px'; }
  });
  document.addEventListener('keydown', function (e) { if (e.target.id === 'amtIn' && e.key === 'Enter' && !e.shiftKey && !('ontouchstart' in window)) { e.preventDefault(); if (S.busy) return; var v = e.target.value; e.target.value = ''; send(v); } });
})();

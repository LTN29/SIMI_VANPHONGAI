/* Tab Chat: thay cho ChatGPT Work / Codex Desktop – chạy Codex ngầm qua SIMI Gateway.
   Dự án (thư mục) · đoạn chat · chọn model trong Combo · đính kèm ảnh/file · gõ / để gọi skill · xem các bước công cụ. */
(function () {
  let U; // tiện ích dùng chung từ app.js (window.VP)
  const C = {
    view: 'office', threads: [], cur: null, models: [], modelsAt: 0, modelsErr: '', skills: [], status: null,
    running: new Set(), atts: [], open: {}, more: {}, skillIdx: 0, pop: null, imgCache: new Map(),
    external: [], extAt: 0, extLoading: false, extErr: '', importing: null, // đoạn chat của ChatGPT Work chưa mở trong app
    codexProjects: [], searchOpen: false, // dự án bên ChatGPT Work (đọc từ máy) · ô tìm kiếm đang mở
  };
  const ls = { get: (k, d) => U.store.get(k, d), set: (k, v) => U.store.set(k, v) }; // lưu tùy chọn nhỏ trên máy
  const EFFORTS = [['', 'Mặc định'], ['low', 'Nhanh'], ['medium', 'Vừa'], ['high', 'Kỹ'], ['xhigh', 'Rất kỹ']];
  // ⚡ Tự động: việc chỉ cần chữ trả lời thẳng (nhanh như chat thường), cần công cụ thì tự chuyển sang Codex
  const SANDBOX = [['read-only', 'Chỉ đọc', 'Chỉ đọc file, không sửa gì trên máy'], ['workspace-write', 'Sửa trong dự án', 'Được tạo/sửa file trong thư mục dự án (khuyên dùng)'], ['danger-full-access', 'Cho phép mọi lệnh', 'Chạy lệnh và sửa file ở bất kỳ đâu, không hỏi lại – chỉ dùng khi tin tưởng']];
  const SKILL_UI = {
    'simi-tao-anh': ['🎨', 'Tạo ảnh'], 'muse-tao-anh': ['🖼️', 'Tạo ảnh Muse'], 'simi-tao-video': ['🎬', 'Tạo video'], 'simi-doc-pdf': ['📄', 'Đọc PDF'],
    'simi-tim-kiem-web': ['🔎', 'Tìm trên web'], 'simi-doc-trang-web': ['🌐', 'Đọc trang web'], 'simi-trinh-duyet': ['🧭', 'Dùng trình duyệt'],
    'simi-chep-loi': ['🎙️', 'Chép lời ghi âm'], 'simi-doc-van-ban': ['🔊', 'Đọc văn bản thành giọng'], 'simi-tai-lieu': ['📑', 'Soạn tài liệu'],
    'simi-vector': ['🧮', 'Tìm theo ý nghĩa'], 'simi-tro-chuyen': ['💬', 'Trò chuyện'], 'simi-cai-dat': ['🛠️', 'Cài đặt SIMI'], simi: ['✨', 'SIMI'], updatesimi: ['🔄', 'Cập nhật SIMI'],
    'computer-use': ['🖥️', 'Computer Use (ChatGPT)'], documents: ['📑', 'Tài liệu'], pdf: ['📄', 'PDF'], spreadsheets: ['📗', 'Bảng tính'], presentations: ['📙', 'Trình chiếu'], visualize: ['📊', 'Biểu đồ'],
  };
  const QUICK = ['simi-tao-anh', 'simi-tao-video', 'computer-use', 'simi-trinh-duyet', 'simi-tim-kiem-web', 'simi-doc-pdf', 'simi-tai-lieu', 'simi-chep-loi', 'simi-doc-trang-web'];
  const skillUi = (s) => ['', (SKILL_UI[s.name] || [])[1] || s.name.replace(/^simi-/, '').replace(/-/g, ' ')];

  const $ = (s, r = document) => r.querySelector(s);
  const ago = (t) => {
    const s = (Date.now() - t) / 1000;
    if (s < 60) return 'vừa xong'; if (s < 3600) return Math.floor(s / 60) + ' phút';
    if (s < 86400) return Math.floor(s / 3600) + ' giờ'; if (s < 86400 * 7) return Math.floor(s / 86400) + ' ngày';
    return new Date(t).toLocaleDateString('vi-VN');
  };
  const projects = () => U.S.cfg.chatProjects || [];
  const projName = (dir) => (!dir ? 'Chung' : (projects().find((p) => p.dir === dir) || {}).name || dir.split(/[\\/]/).filter(Boolean).pop() || dir);
  // nhân sự phụ trách đoạn chat: của đoạn đang mở → lần chọn trước → Trưởng phòng
  const agents = () => U.S.cfg.agents;
  const agentOf = (t) => (t && t.agentId && U.agentById(t.agentId)) || U.agentById(ls.get('vp.chatPrefs', {}).agentId) || agents().find((a) => a.isManager) || agents()[0];
  const curAgent = () => agentOf(C.cur);
  const agentModel = (a) => (a && a.source === 'simi' ? a.model || '' : null); // chỉ nguồn SIMI mới chạy được trong Chat
  const modelLabel = (id) => (C.models.find((m) => m.id === id) || {}).label || id || 'Mặc định';

  // ================= dựng khung =================
  function build() {
    const { el, icon } = U;
    const tabs = el('div', { class: 'viewtabs', role: 'tablist' },
      el('button', { 'data-v': 'office', class: 'active', onclick: () => setView('office') }, icon('building'), el('span', { text: 'Văn phòng' })),
      el('button', { 'data-v': 'chat', onclick: () => setView('chat') }, icon('message'), el('span', { text: 'Chat' }), el('em', { class: 'vt-dot hidden', id: 'chatRunDot' })));
    $('.topbar .brands') ? $('.topbar .brands').after(tabs) : $('.topbar .brand').after(tabs);

    const side = el('aside', { class: 'ch-side' },
      el('div', { class: 'ch-side-top' },
        el('button', { class: 'ch-new', title: 'Đoạn chat mới (Ctrl+N)', onclick: () => newThread() }, icon('compose'), el('span', { class: 'ch-new-t', text: 'Đoạn chat mới' })),
        el('button', { class: 'ch-ib ch-findbtn', id: 'chFindBtn', title: 'Tìm đoạn chat (Ctrl+K)', 'aria-label': 'Tìm đoạn chat', onclick: () => toggleSearch() }, icon('search')),
        el('button', { class: 'ch-ib ch-fold', id: 'chFold', title: 'Thu gọn danh sách đoạn chat', 'aria-label': 'Thu gọn danh sách đoạn chat', onclick: () => foldSide() }, '«')),
      el('div', { class: 'ch-findrow hidden', id: 'chFindRow' },
        el('input', { class: 'ch-search', id: 'chSearch', placeholder: 'Tìm đoạn chat…', 'aria-label': 'Tìm đoạn chat', oninput: renderSide, onkeydown: (e) => { if (e.key === 'Escape') { e.target.value = ''; toggleSearch(false); } } })),
      el('button', { class: 'ch-sched', id: 'chSchedBtn', title: 'Tự gửi yêu cầu cho AI theo giờ: mỗi sáng, mỗi tuần…', onclick: () => openSchedules() }, icon('clock'), el('span', { class: 'ch-sched-t', text: 'Tác vụ đã lên lịch' }), el('em', { id: 'chSchedN', class: 'hidden' })),
      el('div', { class: 'ch-list', id: 'chList' }),
      el('div', { class: 'ch-ext', id: 'chExt' }),
      el('button', { class: 'ch-status', id: 'chStatus', onclick: () => U.openAccounts() }));
    const main = el('section', { class: 'ch-main' },
      el('header', { class: 'ch-head', id: 'chHead' }),
      el('div', { class: 'ch-msgs', id: 'chMsgs', onclick: onMsgsClick }),
      el('div', { class: 'ch-composer', id: 'chComposer' },
        el('div', { class: 'ch-drop', text: 'Thả ảnh hoặc file vào đây' }),
        el('div', { class: 'ch-atts', id: 'chAtts' }),
        el('textarea', { id: 'chInput', rows: 1, placeholder: 'Nhắn cho SIMI…  Gõ / để chọn skill, @ để gọi plugin' }),
        el('div', { class: 'ch-skillpop hidden', id: 'chSkillPop' }),
        el('div', { class: 'ch-bar' },
          el('button', { class: 'cb who', id: 'chWho', title: 'Nhân sự phụ trách đoạn chat này', onclick: (e) => openWhoMenu(e.currentTarget) }),
          el('button', { class: 'cb', title: 'Đính kèm ảnh / file', 'aria-label': 'Đính kèm ảnh / file', onclick: pickFiles }, icon('plus')),
          el('button', { class: 'cb skill', title: 'Gọi skill', onclick: () => { const ta = $('#chInput'); if (!/(^|\s)\/\S*$/.test(ta.value)) ta.value += (ta.value && !/\s$/.test(ta.value) ? ' ' : '') + '/'; ta.focus(); onInput(); } }, '/ Skill'),
          el('button', { class: 'cb web', id: 'chBrowserBtn', 'aria-label': 'Trình duyệt', title: 'Mở / đóng trình duyệt cạnh khung chat (AI thao tác ngay tại đây)', onclick: () => window.VPBrowser && window.VPBrowser.toggle() }, icon('globe'), el('span', { class: 'cbl', text: 'Trình duyệt' })),
          el('button', { class: 'cb tools', id: 'chTools', 'aria-label': 'Công cụ', title: 'Computer Use, trình duyệt SIMI, plugin', onclick: (e) => openTools(e.currentTarget) }, icon('sliders'), el('span', { class: 'cbl', text: 'Công cụ' })),
          el('select', { class: 'cs', id: 'chModel', title: 'Model (theo Combo của bạn)', onchange: (e) => {
            const v = e.target.value;
            if (v.startsWith(CUSTOM)) return askCustomModel(v.slice(CUSTOM.length));
            if (v.startsWith(PREFS)) { renderBar(); return U.openModelPrefs(v.slice(PREFS.length), groupName(v.slice(PREFS.length))); }
            return setThreadOpt('model', v);
          } }),
          el('select', { class: 'cs small', id: 'chEffort', title: 'Mức suy nghĩ', onchange: (e) => setThreadOpt('effort', e.target.value) }, EFFORTS.map(([v, l]) => el('option', { value: v, text: 'Suy nghĩ ' + l.toLowerCase() }))),
          el('select', { class: 'cs small', id: 'chSandbox', title: 'Quyền trên máy', onchange: (e) => setThreadOpt('sandbox', e.target.value) }, SANDBOX.map(([v, l, d]) => el('option', { value: v, text: l, title: d }))),
          el('span', { class: 'grow' }),
          el('button', { class: 'ch-send', id: 'chSend', title: 'Gửi (Enter)', onclick: sendOrStop }, icon('send')))));
    const view = el('main', { class: 'chatview hidden', id: 'chatView' }, side, main);
    $('main.layout').after(view);
    try { if (localStorage.getItem('vp.chatSideMini') === '1') foldSide(true); } catch { /* bỏ qua */ }

    document.addEventListener('keydown', (e) => {
      if (C.view !== 'chat' || !(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey) return;
      if (e.key === 'k' || e.key === 'K') { e.preventDefault(); toggleSearch(true); }
      else if (e.key === 'n' || e.key === 'N') { e.preventDefault(); newThread(); }
    });
    const ta = $('#chInput');
    ta.addEventListener('input', onInput);
    // bắt đầu gõ → khởi động sẵn Codex ở nền (bản app cũ chưa có hàm này thì thôi)
    let warmAt = 0;
    const warm = () => {
      if (Date.now() - warmAt < 20000) return; // gõ liên tục không gọi sang tiến trình chính mỗi phím
      warmAt = Date.now();
      try { const p = window.vp.chat.warm && window.vp.chat.warm(); if (p && p.catch) p.catch(() => {}); } catch { /* bỏ */ }
    };
    ta.addEventListener('focus', warm);
    ta.addEventListener('input', warm);
    ta.addEventListener('keydown', onKey);
    ta.addEventListener('paste', onPaste);
    const comp = $('#chComposer');
    ['dragenter', 'dragover'].forEach((k) => view.addEventListener(k, (e) => { if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) { e.preventDefault(); comp.classList.add('dragging'); } }));
    view.addEventListener('dragleave', (e) => { if (!view.contains(e.relatedTarget)) comp.classList.remove('dragging'); });
    view.addEventListener('drop', (e) => { e.preventDefault(); comp.classList.remove('dragging'); addFiles([...(e.dataTransfer.files || [])]); });
  }

  function setView(v) {
    C.view = v; ls.set('vp.mainView', v);
    document.querySelectorAll('.viewtabs button').forEach((b) => b.classList.toggle('active', b.dataset.v === v));
    $('main.layout').classList.toggle('hidden', v !== 'office');
    $('#chatView').classList.toggle('hidden', v !== 'chat');
    const lobbyView = $('#lobbyView'); if (lobbyView) lobbyView.classList.toggle('hidden', v !== 'lobby');
    if (window.VPAdmin && $('#adminView')) window.VPAdmin.visible(v === 'admin');
    document.body.classList.toggle('in-chat', v !== 'office');
    if (window.__office) window.__office.paused = v !== 'office';
    if (window.VPLobby) window.VPLobby.visible(v === 'lobby');
    if (v === 'chat') {
      loadMeta(); loadExternal();
      if (!C.cur) { const last = ls.get('vp.chatCur', ''); if (last && C.threads.some((t) => t.id === last)) openThread(last); else renderMain(); }
      setTimeout(() => $('#chInput').focus(), 50);
    }
    if (window.VPBrowser) window.VPBrowser.sync();
  }

  // ================= dữ liệu =================
  async function loadThreads() {
    C.threads = await window.vp.chat.list(); renderSide();
    if (C.nRecover == null) { C.nRecover = 0; window.vp.chat.recoverables().then((l) => { C.nRecover = l.filter((x) => x.reason !== 'deleted').length; renderSide(); }).catch(() => {}); }
  }

  async function loadMeta(force) {
    if (!force && Date.now() - C.modelsAt < 5 * 60 * 1000 && C.models.length) return;
    C.modelsAt = Date.now();
    const [st, sk, md] = await Promise.all([
      window.vp.simi.status().catch(() => null),
      window.vp.chat.skills().catch(() => window.vp.simi.skills().catch(() => [])),
      window.vp.listModels('simi', !!force).catch((e) => ({ models: [], error: U.cleanErr(e) })),
    ]);
    // model của mọi tài khoản đã kết nối (SIMI + ChatGPT, Claude, Gemini, Ollama, API key) – xếp theo nhóm trong ô chọn model
    const simiModels = (md.models || []).map((m) => ({ ...m, group: 'SIMI Gateway' }));
    const extra = await accountModels(!!force);
    C.engine = simiModels.length ? 'simi' : extra.length ? 'accounts' : 'none';
    C.status = st; C.skills = sk || []; C.models = [...simiModels, ...extra]; C.modelsErr = simiModels.length ? md.error || '' : '';
    C.defaultModel = simiModels.length ? (md.defaultModel || (st && st.defaultModel) || '') : '';
    renderStatus(); renderBar();
    if (!C.cur) renderMain();
  }

  // tài khoản riêng đã đăng nhập (bảng Kết nối tài khoản AI) → model dùng được trong tab Chat, giá trị "nguồn::model"
  const ACC_SOURCES = [
    ['codex-cli', 'ChatGPT', (a) => a.codex && a.codex.loggedIn],
    ['claude-cli', 'Claude', (a) => a.claude && a.claude.loggedIn],
    ['antigravity-cli', 'Gemini (Antigravity)', (a) => a.antigravity && a.antigravity.loggedIn],
    ['gemini-cli', 'Gemini CLI', (a) => a.gemini && a.gemini.loggedIn && !a.gemini.ineligible],
    ['ollama', 'Ollama (trên máy)', (a) => a.ollama && a.ollama.loggedIn],
    ['anthropic-api', 'Claude API', (a) => a.keys && a.keys.anthropic],
    ['openai-api', 'OpenAI API', (a) => a.keys && a.keys.openai],
    ['gemini-api', 'Gemini API', (a) => a.keys && a.keys.gemini],
  ];
  async function accountModels(force) {
    const acc = U.S && U.S.acc;
    if (!acc) return [];
    const lists = await Promise.all(ACC_SOURCES.filter(([, , on]) => on(acc)).map(async ([src, name]) => {
      const r = await window.vp.listModels(src, force).catch(() => null);
      // ChatGPT: "mặc định" đã có ở dòng đầu khi máy không dùng SIMI → bỏ dòng trùng
      const list = ((r && r.models) || []).filter((m) => m.id || src !== 'codex-cli')
        .map((m) => ({ id: `${src}::${m.id}`, label: m.id ? m.label : `${name} – mặc định`, note: m.note || '', group: name, source: src }));
      list.push({ id: `${CUSTOM}${src}`, label: '✏️ Nhập tên model khác…', note: 'gõ đúng tên model (vd claude-opus-4-1)', group: name, source: src, pick: true });
      list.push({ id: `${PREFS}${src}`, label: '⚙️ Chọn model hiển thị (kể cả bản cũ)…', note: 'tick model muốn hiện trong danh sách này', group: name, source: src, pick: true });
      return list;
    }));
    return lists.flat();
  }
  const CUSTOM = '__custom__::';
  const PREFS = '__prefs__::';
  const groupName = (src) => (ACC_SOURCES.find((x) => x[0] === src) || [])[1] || src;
  const CUSTOM_HINT = { 'claude-cli': 'claude-opus-4-1, claude-sonnet-4-5…', 'codex-cli': 'gpt-5.6-sol…', 'antigravity-cli': 'gemini-3.8-flash-high…', 'gemini-cli': 'gemini-2.5-pro…', ollama: 'llama3.3:70b…', 'anthropic-api': 'claude-opus-5-5…', 'openai-api': 'gpt-5.6-sol…', 'gemini-api': 'gemini-3-pro…' };
  // chọn "✏️ Nhập tên model khác…" → hộp nhập tên model, lưu lại để lần sau chọn thẳng
  function askCustomModel(src) {
    const { el } = U;
    const group = (C.models.find((m) => m.source === src) || {}).group || src;
    const inp = el('input', { class: 'ss-key', placeholder: 'Tên model, vd ' + (CUSTOM_HINT[src] || ''), spellcheck: 'false', autocomplete: 'off' });
    const err = el('p', { class: 'ss-err', hidden: true });
    const save = async () => {
      const id = inp.value.trim();
      if (!/^[\w.:/@[\]+-]{2,120}$/.test(id)) { err.textContent = '⚠️ Tên model chỉ gồm chữ, số và - . : / [ ] (vd claude-opus-4-1)'; err.hidden = false; return; }
      // thêm vào "model hiển thị" của tài khoản (lưu trong cấu hình app → hiện ở cả tab Chat lẫn gán model cho nhân viên)
      const shown = C.models.filter((m) => m.source === src && !m.pick && m.id !== `${src}::`).map((m) => m.id.slice(src.length + 2));
      const prev = (U.S.cfg.modelPrefs || {})[src];
      try {
        const saved = await window.vp.setModelPrefs(src, { show: [...new Set([...shown, id])], labels: (prev && prev.labels) || {} });
        U.S.cfg.modelPrefs = { ...(U.S.cfg.modelPrefs || {}), [src]: saved };
      } catch (e) { err.textContent = '⚠️ ' + U.cleanErr(e); err.hidden = false; return; }
      U.closeModal();
      await loadMeta(true); // nạp danh sách mới trước, kẻo model vừa thêm bị coi là "không còn dùng được"
      await setThreadOpt('model', `${src}::${id}`);
    };
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') save(); });
    U.openModal(`✏️ Model khác của ${group}`, el('div', { class: 'ss-form' },
      el('p', { class: 'dim', text: 'Gõ đúng tên model mà tài khoản của bạn dùng được (bản cũ hoặc bản mới ra chưa có trong danh sách). Gõ sai tên thì lúc gửi tin AI sẽ báo lỗi – chọn lại model khác là được.' }),
      inp, err), [el('button', { class: 'btn', text: 'Huỷ', onclick: () => { U.closeModal(); renderBar(); } }), el('button', { class: 'btn primary', text: 'Dùng model này', onclick: save })]);
    setTimeout(() => inp.focus(), 50);
  }

  function renderStatus() {
    const st = C.status; const b = $('#chStatus'); if (!b) return;
    if (C.engine === 'accounts') {
      const groups = [...new Set(C.models.map((m) => m.group))];
      b.className = 'ch-status ok';
      b.title = `Tab Chat đang dùng tài khoản riêng: ${groups.join(', ')}. Bấm để cài SIMI (thêm skill tạo ảnh, video, PDF…)`;
      b.replaceChildren(U.el('span', { class: 'ch-gpt', text: '✓' }), U.el('span', {},
        U.el('b', { text: 'Tài khoản riêng' }), U.el('small', { text: `${C.models.length} model · ${groups.length} tài khoản` })), U.el('i', { class: 'dot' }));
      return;
    }
    const ok = st && st.loggedIn;
    b.className = 'ch-status ' + (ok ? 'ok' : 'bad');
    b.title = '';
    b.replaceChildren(U.el('img', { src: 'brand/simi.png', alt: '' }), U.el('span', {},
      U.el('b', { text: ok ? 'SIMI Gateway' : 'Chưa kết nối SIMI' }),
      U.el('small', { text: ok ? `${C.models.length} model · ${C.skills.filter((s) => s.simi).length} skill SIMI` : 'Bấm để cài đặt' })), U.el('i', { class: 'dot' }));
  }

  // ================= thanh bên (giống ChatGPT Work / Codex) =================
  // Đã ghim → Dự án (thư mục, đoạn chat thụt vào dưới) → Đoạn chat (không thuộc dự án). Dự án lấy từ app + ChatGPT Work.
  const pinnedProjects = () => ls.get('vp.pinProj', []);
  const secOpen = (k) => ls.get('vp.chatSecs', {})[k] !== false;
  function setSec(k, on) { const v = ls.get('vp.chatSecs', {}); v[k] = on; ls.set('vp.chatSecs', v); renderSide(); }
  function knownProjects() {
    const out = new Map();
    projects().forEach((p) => out.set(p.dir, { name: p.name, dir: p.dir, saved: true }));
    C.codexProjects.forEach((p) => { if (!out.has(p.dir)) out.set(p.dir, { name: p.name, dir: p.dir, codex: true }); });
    return out;
  }
  function sideGroups(items) {
    const known = knownProjects();
    const groups = new Map([...known.values()].map((p) => [p.dir, { ...p, items: [] }]));
    const chats = [];
    for (const t of items) {
      const dir = t.project || '';
      if (!dir) { chats.push(t); continue; }
      if (!groups.has(dir)) groups.set(dir, { name: dir.split(/[\\/]/).filter(Boolean).pop() || dir, dir, items: [] });
      groups.get(dir).items.push(t);
    }
    const recent = (g) => (g.items[0] ? g.items[0].updatedAt : 0);
    return { projects: [...groups.values()].sort((a, b) => recent(b) - recent(a)), chats };
  }

  function toggleSearch(on) {
    C.searchOpen = on === undefined ? !C.searchOpen : !!on;
    const inp = $('#chSearch');
    if (!C.searchOpen) inp.value = '';
    $('#chFindRow').classList.toggle('hidden', !C.searchOpen);
    $('#chFindBtn').classList.toggle('on', C.searchOpen);
    if (C.searchOpen) setTimeout(() => inp.focus(), 0);
    renderSide();
  }

  // thu gọn / mở rộng cột danh sách đoạn chat (nhớ cho lần sau) – chừa chỗ cho khung chat / trình duyệt
  function foldSide(on) {
    const view = $('#chatView'); if (!view) return;
    const mini = on === undefined ? !view.classList.contains('side-mini') : !!on;
    view.classList.toggle('side-mini', mini);
    const b = $('#chFold'); if (b) { b.textContent = mini ? '»' : '«'; b.title = mini ? 'Mở rộng danh sách đoạn chat' : 'Thu gọn danh sách đoạn chat'; b.setAttribute('aria-label', b.title); }
    try { localStorage.setItem('vp.chatSideMini', mini ? '1' : '0'); } catch { /* bỏ qua */ }
    if (window.VPBrowser) window.VPBrowser.sync();
  }

  function renderSide() {
    const { el, icon } = U;
    const q = ($('#chSearch').value || '').trim().toLowerCase();
    const all = [...C.threads.filter((t) => !t.archived), ...C.external]
      .filter((t) => !q || (t.title || '').toLowerCase().includes(q))
      .sort((a, b) => b.updatedAt - a.updatedAt);
    const list = $('#chList'); list.replaceChildren();
    const sec = (key, label, extra) => {
      const open = q || secOpen(key);
      list.append(el('div', { class: 'ch-sec' + (open ? ' open' : '') },
        el('button', { class: 'sname', 'aria-expanded': String(!!open), onclick: () => setSec(key, !open) }, el('span', { text: label }), el('span', { class: 'caret', text: '›' })),
        extra || null));
      return open;
    };
    const more = (key, n, total, indent) => {
      if (total <= n && !C.more[key]) return;
      list.append(el('button', { class: 'ch-more' + (indent ? ' in' : ''), onclick: () => { C.more[key] = !C.more[key]; renderSide(); } }, C.more[key] ? 'Thu gọn' : `Hiện thêm (${total - n})`));
    };
    const projBlock = (g, pinned) => {
      const key = g.dir;
      const isOpen = q ? true : C.open[key] !== false;
      list.append(el('div', { class: 'ch-proj' + (isOpen ? ' open' : '') },
        el('button', { class: 'pname', title: g.dir, 'aria-expanded': String(isOpen), onclick: () => { C.open[key] = !isOpen; renderSide(); } }, icon('folder'), el('span', { class: 'pn', text: g.name }), pinned ? icon('pin', 'pinned') : null),
        el('button', { class: 'pact more', title: 'Tuỳ chọn dự án', 'aria-label': 'Tuỳ chọn dự án ' + g.name, onclick: (e) => groupMenu(e.currentTarget, g) }, '⋯'),
        el('button', { class: 'pact', title: 'Đoạn chat mới trong ' + g.name, 'aria-label': 'Đoạn chat mới trong ' + g.name, onclick: () => newThread({ project: g.dir }) }, icon('compose'))));
      if (!isOpen) return;
      if (!g.items.length) { list.append(el('div', { class: 'ch-empty in', text: 'Chưa có đoạn chat' })); return; }
      const n = C.more['p:' + key] || q ? g.items.length : 5;
      g.items.slice(0, n).forEach((t) => list.append(sideItem(t, true)));
      if (!q) more('p:' + key, 5, g.items.length, true);
    };
    const { projects: groups, chats } = sideGroups(all);
    if (q) { // tìm kiếm: 1 danh sách phẳng, có tên dự án nhỏ bên cạnh
      if (!all.length) list.append(el('div', { class: 'ch-empty', text: `Không thấy đoạn chat nào có "${q}"` }));
      all.slice(0, 80).forEach((t) => list.append(sideItem(t, false, true)));
    } else {
      const pinProj = new Set(pinnedProjects());
      const pinGroups = groups.filter((g) => pinProj.has(g.dir));
      const pinChats = all.filter((t) => t.pinned && !(t.project && pinProj.has(t.project)));
      if (pinGroups.length || pinChats.length) {
        if (sec('pin', 'Đã ghim')) { pinGroups.forEach((g) => projBlock(g, true)); pinChats.forEach((t) => list.append(sideItem(t, false))); }
      }
      // đoạn chat từ SIMI cho Chrome (chưa chọn dự án): khối riêng, nổi rõ, đặt trên cùng để không bị lẫn cuối danh sách
      const fromChrome = chats.filter((t) => !t.pinned && t.origin === 'chrome');
      if (fromChrome.length) {
        const unread = fromChrome.filter(chromeUnread).length;
        const open = q || secOpen('chrome');
        const box = el('div', { class: 'ch-chrome' + (open ? ' open' : '') });
        box.append(el('button', { class: 'chh', 'aria-expanded': String(!!open), title: 'Đoạn chat trên SIMI cho Chrome – tự về đây mỗi lần SIMI trả lời xong', onclick: () => setSec('chrome', !open) },
          el('span', { class: 'chi' }, icon('globe')), el('span', { class: 'chn', text: 'Từ SIMI cho Chrome' }),
          unread ? el('em', { class: 'chnew', text: unread + ' mới' }) : el('em', { class: 'chcount', text: String(fromChrome.length) }),
          el('span', { class: 'caret', text: '›' })));
        list.append(box);
        if (open) {
          const n = C.more.chrome ? fromChrome.length : 6;
          fromChrome.slice(0, n).forEach((t) => box.append(sideItem(t, false)));
          if (fromChrome.length > n || C.more.chrome) box.append(el('button', { class: 'ch-more', onclick: () => { C.more.chrome = !C.more.chrome; renderSide(); } }, C.more.chrome ? 'Thu gọn' : `Hiện thêm (${fromChrome.length - n})`));
        }
      }
      const restGroups = groups.filter((g) => !pinProj.has(g.dir) && (g.items.length || g.saved || g.codex));
      const pAdd = el('button', { class: 'sact', title: 'Thêm dự án (chọn thư mục)', 'aria-label': 'Thêm dự án', onclick: addProject }, '+');
      if (sec('proj', 'Dự án', pAdd)) {
        restGroups.forEach((g) => projBlock({ ...g, items: g.items.filter((t) => !t.pinned) }, false));
        if (!restGroups.length) list.append(el('button', { class: 'ch-addproj', onclick: addProject }, '＋ Thêm dự án (thư mục)'));
      }
      const plain = chats.filter((t) => !t.pinned && t.origin !== 'chrome');
      if (sec('chats', 'Đoạn chat', el('button', { class: 'sact', title: 'Đoạn chat mới', 'aria-label': 'Đoạn chat mới', onclick: () => newThread() }, '+'))) {
        if (!plain.length) list.append(el('div', { class: 'ch-empty', text: 'Chưa có đoạn chat' }));
        const n = C.more.chats ? plain.length : 20;
        plain.slice(0, n).forEach((t) => list.append(sideItem(t, false)));
        more('chats', 20, plain.length, false);
      }
    }
    const nArch = C.threads.filter((t) => t.archived).length;
    list.append(el('button', { class: 'ch-archived', onclick: openArchived, title: 'Đoạn chat đã lưu trữ (của app và ChatGPT Work)' }, icon('archive'), 'Đã lưu trữ', nArch ? el('em', { text: String(nArch) }) : null));
    list.append(el('button', { class: 'ch-archived ch-recover', onclick: openRecover, title: 'Lấy lại đoạn chat đã xoá hoặc bị mất tin (từ bản sao lưu tự động trên máy)' }, U.icon('refresh'), 'Khôi phục đoạn chat', C.nRecover ? el('em', { text: String(C.nRecover) }) : null));
    const ext = $('#chExt');
    ext.replaceChildren(el('span', { text: C.extErr ? C.extErr : C.extLoading || C.extWait ? 'Đang đọc lịch sử ChatGPT Work…' : `ChatGPT Work · ${C.external.length} đoạn chưa mở` }),
      el('button', { class: 'linkbtn small', title: 'Đọc lại lịch sử từ ChatGPT Work / Codex', disabled: C.extLoading, onclick: () => { C.extTries = 0; loadExternal(true); } }, U.icon('refresh')));
    ext.classList.toggle('bad', !!C.extErr);
    const dot = $('#chatRunDot'); if (dot) dot.classList.toggle('hidden', !C.running.size);
  }

  // đoạn chat từ Chrome có tin mới chưa mở xem (nhớ trên máy: mã đoạn chat → giờ đã xem)
  function chromeUnread(t) {
    if (t.origin !== 'chrome' || (C.cur && C.cur.id === t.id)) return false;
    return (ls.get('vp.chromeSeen', {})[t.id] || 0) < (t.updatedAt || 0);
  }
  function markChromeSeen(t) {
    if (!t || t.origin !== 'chrome') return;
    const seen = ls.get('vp.chromeSeen', {}); seen[t.id] = Date.now();
    const keys = Object.keys(seen); if (keys.length > 300) keys.sort((a, b) => seen[a] - seen[b]).slice(0, keys.length - 300).forEach((k) => delete seen[k]);
    ls.set('vp.chromeSeen', seen);
  }

  function sideItem(t, indent, showProj) {
    const { el } = U;
    const busy = C.running.has(t.id) || C.importing === t.codexId;
    const proj = showProj && t.project ? projName(t.project) : '';
    return el('div', {
      class: 'ch-item' + (indent ? ' in' : '') + (C.cur && C.cur.id === t.id ? ' active' : '') + (busy ? ' running' : '') + (t.external ? ' ext' : '') + (chromeUnread(t) ? ' unread' : ''),
      title: `${t.title || 'Đoạn chat'}\n${t.external ? 'Từ ChatGPT Work – bấm để mở và chat tiếp · ' : t.origin === 'chrome' ? 'Từ SIMI cho Chrome – bấm để xem và chat tiếp · ' : ''}${ago(t.updatedAt)}${proj ? ' · ' + proj : ''}`,
      role: 'button', tabindex: '0',
      onclick: () => (t.external ? openExternal(t) : openThread(t.id)),
      onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.click(); } },
    },
    t.origin === 'chrome' ? el('span', { class: 'chmark' + (chromeUnread(t) ? ' new' : ''), title: chromeUnread(t) ? 'Mới từ SIMI cho Chrome' : 'Từ SIMI cho Chrome' }, U.icon('globe')) : null,
    el('span', { class: 'tt', text: t.title || 'Đoạn chat' }),
    proj ? el('span', { class: 'tp', text: proj }) : null,
    busy ? el('span', { class: 'spin' }) : el('small', { class: 'tm', text: ago(t.updatedAt) }),
    el('button', { class: 'del', title: 'Ghim, lưu trữ, xóa', 'aria-label': 'Tuỳ chọn', onclick: (e) => { e.stopPropagation(); itemMenu(e.currentTarget, t); } }, '⋯'));
  }

  // ---------- menu nhỏ: lưu trữ / xóa (đoạn chat, dự án) ----------
  function popMenu(anchor, items) {
    const { el } = U;
    document.querySelectorAll('.ctx-menu').forEach((n) => n.remove());
    const menu = el('div', { class: 'ctx-menu' }, items.filter(Boolean).map((it) => (it === '-' ? el('hr') : el('button', { class: it.danger ? 'danger' : '', disabled: !!it.disabled, title: it.title || '', onclick: () => { menu.remove(); it.run(); } }, el('span', { class: 'mi', text: it.icon }), it.label))));
    document.body.append(menu);
    const r = anchor.getBoundingClientRect();
    menu.style.left = Math.min(r.left, innerWidth - menu.offsetWidth - 8) + 'px';
    menu.style.top = (r.bottom + menu.offsetHeight + 6 > innerHeight ? r.top - menu.offsetHeight - 4 : r.bottom + 4) + 'px';
    const off = (e) => { if (!menu.contains(e.target)) { menu.remove(); document.removeEventListener('mousedown', off, true); } };
    setTimeout(() => document.addEventListener('mousedown', off, true), 0);
  }

  function itemMenu(anchor, t) {
    if (t.external) {
      return popMenu(anchor, [
        { icon: '↗', label: 'Mở trong app', run: () => openExternal(t) },
        { icon: '📌', label: 'Ghim lên đầu', title: 'Mở trong app rồi ghim', run: () => pinExternal(t) },
        { icon: '📦', label: 'Lưu trữ', run: () => archiveExt(t, true) },
        '-',
        { icon: '🗑', label: 'Xóa…', danger: true, run: () => askDelete([t]) },
      ]);
    }
    popMenu(anchor, [
      { icon: t.pinned ? '📌' : '📍', label: t.pinned ? 'Bỏ ghim' : 'Ghim lên đầu', run: async () => { await window.vp.chat.update(t.id, { pinned: !t.pinned }); if (C.cur && C.cur.id === t.id) C.cur.pinned = !t.pinned; loadThreads(); renderHead(); } },
      { icon: '📦', label: 'Lưu trữ', disabled: C.running.has(t.id), run: () => archiveThreads([t], true) },
      { icon: '⏰', label: 'Lên lịch chạy tự động…', title: 'Tạo tác vụ đã lên lịch từ yêu cầu đầu tiên của đoạn chat', run: async () => scheduleFrom(C.cur && C.cur.id === t.id ? C.cur : await window.vp.chat.get(t.id).catch(() => t)) },
      '-',
      { icon: '🗑', label: 'Xóa…', danger: true, disabled: C.running.has(t.id), run: () => askDelete([t]) },
    ]);
  }

  async function pinExternal(t) {
    if (C.importing) return;
    C.importing = t.codexId; renderSide();
    try { const nt = await window.vp.chat.importExternal(t.codexId); await window.vp.chat.update(nt.id, { pinned: true }); }
    catch (e) { U.toast('Không ghim được: ' + U.cleanErr(e), true); }
    C.importing = null; await loadThreads(); loadExternal(true);
  }

  function groupMenu(anchor, g) {
    const items = g.items.filter((t) => !C.running.has(t.id));
    const pinned = pinnedProjects().includes(g.dir);
    popMenu(anchor, [
      { icon: '➕', label: 'Đoạn chat mới trong dự án', run: () => newThread({ project: g.dir }) },
      { icon: '📌', label: pinned ? 'Bỏ ghim dự án' : 'Ghim dự án lên đầu', run: () => { ls.set('vp.pinProj', pinned ? pinnedProjects().filter((d) => d !== g.dir) : [...pinnedProjects(), g.dir]); renderSide(); } },
      g.dir ? { icon: '📂', label: 'Mở thư mục', run: () => window.vp.chat.openDir(g.dir) } : null,
      '-',
      { icon: '📦', label: `Lưu trữ cả dự án (${items.length} đoạn chat)`, disabled: !items.length, run: () => archiveThreads(items, true, g.name) },
      { icon: '🗑', label: `Xóa cả dự án (${items.length} đoạn chat)…`, danger: true, disabled: !items.length, run: () => askDelete(items, g) },
      g.saved ? { icon: '✕', label: 'Bỏ dự án khỏi danh sách', title: 'Không xóa thư mục trên máy', run: () => removeProject(g.dir) } : null,
    ]);
  }

  async function archiveExt(t, on) {
    try { await window.vp.chat.archiveExternal(t.codexId, on); C.external = C.external.filter((x) => x.codexId !== t.codexId); renderSide(); U.toast(on ? `📦 Đã lưu trữ "${t.title.slice(0, 40)}"` : 'Đã bỏ lưu trữ'); loadExternal(true); }
    catch (e) { U.toast('Không lưu trữ được: ' + U.cleanErr(e), true); }
  }

  // lưu trữ nhiều đoạn chat (1 đoạn hoặc cả dự án)
  async function archiveThreads(list, on, groupName) {
    let ok = 0; const errs = [];
    for (const t of list) {
      try { if (t.external) await window.vp.chat.archiveExternal(t.codexId, on); else await window.vp.chat.archive(t.id, on); ok++; } catch (e) { errs.push(U.cleanErr(e)); }
    }
    if (C.cur && on && list.some((t) => t.id === C.cur.id)) { C.cur = null; ls.set('vp.chatCur', ''); renderMain(); }
    await loadThreads(); loadExternal(true);
    const what = groupName ? `dự án "${groupName}" (${ok} đoạn chat)` : list.length === 1 ? `"${(list[0].title || '').slice(0, 40)}"` : `${ok} đoạn chat`;
    if (errs.length) U.toast(`Lỗi ${errs.length} đoạn: ${errs[0]}`, true);
    else U.toast(on ? `📦 Đã lưu trữ ${what} – xem lại ở "Đã lưu trữ"` : `Đã bỏ lưu trữ ${what}`);
  }

  // hỏi trước khi xóa: chọn xóa khỏi app hay xóa luôn trong ChatGPT Work
  function askDelete(list, g) {
    const { el } = U;
    const linked = list.filter((t) => t.external || t.codexThread);
    const onlyExt = list.every((t) => t.external);
    const all = el('input', { type: 'checkbox', id: 'delAll', checked: onlyExt, disabled: onlyExt });
    const name = g ? `cả dự án "${g.name}" (${list.length} đoạn chat)` : `"${(list[0].title || 'Đoạn chat').slice(0, 60)}"`;
    const body = el('div', { class: 'del-box' },
      el('p', {}, 'Xóa ', el('b', { text: name }), '?'),
      linked.length ? el('label', { class: 'del-opt', for: 'delAll' }, all, el('span', {}, el('b', { text: 'Xóa luôn trong ChatGPT Work' }), el('small', { text: onlyExt ? 'Đoạn chat này chỉ có bên ChatGPT Work nên sẽ bị xóa ở đó. Không khôi phục được.' : 'Mất cả lịch sử bên ChatGPT Work / Codex, không khôi phục được. Không chọn thì chỉ xóa khỏi app.' }))) : null,
      g && g.dir ? el('small', { class: 'dim', text: 'Thư mục dự án và các file trên máy vẫn giữ nguyên.' }) : null,
      el('small', { class: 'dim', text: 'Muốn giữ lại để xem sau? Dùng "📦 Lưu trữ" thay vì xóa.' }));
    const go = el('button', { class: 'btn danger', text: 'Xóa' });
    go.addEventListener('click', async () => {
      go.disabled = true; go.textContent = 'Đang xóa…';
      let ok = 0; const errs = [];
      for (const t of list) {
        try { if (t.external) await window.vp.chat.deleteExternal(t.codexId); else await window.vp.chat.remove(t.id, all.checked); ok++; } catch (e) { errs.push(U.cleanErr(e)); }
      }
      U.closeModal();
      if (C.cur && list.some((t) => t.id === C.cur.id)) { C.cur = null; ls.set('vp.chatCur', ''); renderMain(); }
      if (g && g.saved) U.S.cfg.chatProjects = await window.vp.saveProjects(projects().filter((p) => p.dir !== g.dir));
      await loadThreads(); loadExternal(true);
      if (C.archivedOpen) openArchived();
      U.toast(errs.length ? `Đã xóa ${ok}, lỗi ${errs.length}: ${errs[0]}` : `🗑 Đã xóa ${ok > 1 ? ok + ' đoạn chat' : ''}`.trim(), !!errs.length);
    });
    U.openModal('🗑 Xóa đoạn chat', body, [el('button', { class: 'btn', text: 'Hủy', onclick: U.closeModal }), go]);
  }

  // xem lại / bỏ lưu trữ / xóa hẳn đoạn chat đã lưu trữ
  async function openArchived() {
    const { el } = U;
    C.archivedOpen = true;
    const box = el('div', { class: 'arch-box' }, el('div', { class: 'tp-load' }, el('span', { class: 'spin' }), ' Đang tải…'));
    U.openModal('📦 Đoạn chat đã lưu trữ', box, [el('button', { class: 'btn primary', text: 'Đóng', onclick: () => { C.archivedOpen = false; U.closeModal(); } })], 'wide');
    const r = await window.vp.chat.archived().catch((e) => ({ threads: [], error: U.cleanErr(e) }));
    const rows = r.threads.map((t) => el('div', { class: 'arch-row' },
      el('span', { class: 'ti', text: t.external ? '↗' : '💬' }),
      el('div', { class: 'grow' }, el('b', { text: t.title || 'Đoạn chat' }), el('small', { text: `${projName(t.project)} · ${ago(t.updatedAt)}${t.external ? ' · ChatGPT Work' : ''}` })),
      el('button', { class: 'btn mini', onclick: async () => { if (t.external) await archiveExt(t, false); else await archiveThreads([t], false); openArchived(); } }, '↩ Bỏ lưu trữ'),
      el('button', { class: 'btn mini ghost danger', onclick: () => askDelete([t]) }, '🗑')));
    box.replaceChildren(...(rows.length ? rows : [el('div', { class: 'ch-empty', text: 'Chưa có đoạn chat nào được lưu trữ.' })]),
      r.error ? el('small', { class: 'dim', text: '⚠️ Không đọc được mục lưu trữ của ChatGPT Work: ' + r.error }) : null);
  }

  // 🧠 ghi nhớ gọn của đoạn chat: xem / sửa / tóm lại ngay
  async function openMemo(t) {
    const { el } = U;
    const m = await window.vp.chat.memo(t.id);
    const ta = el('textarea', { class: 'memo-ta', rows: 16, placeholder: 'Chưa có ghi nhớ. Đoạn chat dài ra, app tự tóm phần cũ vào đây.' }); ta.value = m.text || '';
    const info = el('small', { class: 'dim', text: m.upTo ? `Tóm gọn ${m.upTo}/${m.total} tin đầu · AI đọc ghi nhớ này + các tin gần nhất thay cho cả đoạn chat, nên trả lời nhanh hơn mà vẫn nhớ. Sửa / thêm ý quan trọng (thông tin sản phẩm, giọng văn…) ngay tại đây.` : 'Đoạn chat còn ngắn nên AI đọc nguyên văn. Bạn vẫn có thể ghi sẵn thông tin sản phẩm, giọng văn… ở đây để AI luôn nhớ.' });
    const refresh = el('button', { class: 'btn ghost', onclick: async () => {
      refresh.disabled = true; refresh.textContent = 'Đang tóm…';
      const r = await window.vp.chat.memoRefresh(t.id).catch((e) => ({ error: U.cleanErr(e) }));
      if (r && r.ok) { const n = await window.vp.chat.memo(t.id); ta.value = n.text; U.toast(`🧠 Đã tóm gọn ${n.upTo} tin`); } else U.toast(r && r.error ? r.error : 'Chưa có phần nào cần tóm', !!(r && r.error));
      refresh.disabled = false; refresh.textContent = '🧹 Tóm gọn ngay';
    } }, '🧹 Tóm gọn ngay');
    U.openModal('🧠 Ghi nhớ của đoạn chat', el('div', { class: 'memo-box' }, info, ta), [
      refresh, el('span', { class: 'grow' }),
      el('button', { class: 'btn ghost', text: 'Đóng', onclick: () => U.closeModal() }),
      el('button', { class: 'btn primary', text: 'Lưu', onclick: async () => { try { await window.vp.chat.memoSave(t.id, ta.value); U.toast('Đã lưu ghi nhớ'); U.closeModal(); if (C.cur && C.cur.id === t.id) { C.cur = await window.vp.chat.get(t.id); renderMain(); } } catch (e) { U.toast(U.cleanErr(e), true); } } }),
    ], 'wide');
  }

  // 🛟 khôi phục: đoạn chat đã xoá / bị mất, hoặc bản sao lưu có nhiều tin hơn bản đang thấy (lịch sử bị rút ngắn)
  async function openRecover() {
    const { el } = U;
    const box = el('div', { class: 'arch-box' }, el('div', { class: 'tp-load' }, el('span', { class: 'spin' }), ' Đang tìm bản sao lưu…'));
    U.openModal('🛟 Khôi phục đoạn chat', box, [el('button', { class: 'btn primary', text: 'Đóng', onclick: () => U.closeModal() })], 'wide');
    const list = await window.vp.chat.recoverables().catch((e) => { U.toast(U.cleanErr(e), true); return []; });
    C.nRecover = list.filter((x) => x.reason !== 'deleted').length; renderSide();
    const why = (x) => x.reason === 'more' ? `Bản sao lưu có ${x.n} tin – hiện chỉ còn ${x.current} tin` : x.reason === 'deleted' ? `Đã xoá · ${x.n} tin` : `Không còn trong danh sách · ${x.n} tin`;
    const rows = list.map((x) => el('div', { class: 'arch-row' },
      el('span', { class: 'ti', text: x.reason === 'more' ? '⚠️' : x.reason === 'deleted' ? '🗑' : '❓' }),
      el('div', { class: 'grow' }, el('b', { text: x.title }), el('small', { text: `${why(x)} · lưu ${ago(x.updatedAt)}` })),
      el('button', { class: 'btn mini primary', onclick: async () => {
        try { await window.vp.chat.restore(x.id, x.file); U.toast(`🛟 Đã khôi phục "${x.title.slice(0, 40)}" (${x.n} tin)`); U.closeModal(); await loadThreads(); openThread(x.id); } catch (e) { U.toast(U.cleanErr(e), true); }
      } }, '↩ Khôi phục')));
    box.replaceChildren(el('small', { class: 'dim', text: 'App tự giữ bản sao mỗi khi lịch sử đoạn chat bị rút ngắn, khi đồng bộ với ChatGPT Work và khi bạn xoá đoạn chat. Khôi phục sẽ giữ lại bản hiện tại thành 1 bản sao lưu khác.' }),
      ...(rows.length ? rows : [el('div', { class: 'ch-empty', text: 'Không có đoạn chat nào cần khôi phục – mọi đoạn chat đang đầy đủ.' })]));
  }

  // đọc danh sách đoạn chat của ChatGPT Work / Codex (chưa mở trong app)
  async function loadExternal(force) {
    if (C.extLoading) { if (force) C.extAgain = true; return; } // đang đọc → đọc lại ngay sau khi xong (vừa lưu trữ / xóa)
    if (!force && Date.now() - C.extAt < 30000) return;
    C.extLoading = true; C.extAt = Date.now(); renderSide();
    const r = await window.vp.chat.external().catch((e) => ({ threads: [], error: U.cleanErr(e) }));
    C.extLoading = false; C.codexProjects = r.projects || C.codexProjects;
    clearTimeout(C.extRetryT);
    if (r.error) {
      // Codex bận / đang khởi động: giữ danh sách đang có, tự đọc lại (tối đa 3 lần) thay vì báo lỗi đỏ ngay
      C.extTries = (C.extTries || 0) + 1;
      if (C.extTries <= 3) { C.extErr = ''; C.extWait = true; C.extRetryT = setTimeout(() => loadExternal(true), 15000 * C.extTries); }
      else { C.extWait = false; C.extErr = /không phản hồi/i.test(r.error) ? 'Codex đang bận, chưa đọc được lịch sử – bấm ⟳ để thử lại' : r.error; }
    } else { C.external = r.threads || []; C.extErr = ''; C.extWait = false; C.extTries = 0; }
    renderSide();
    if (C.extAgain) { C.extAgain = false; loadExternal(true); }
  }

  async function openExternal(t) {
    if (C.importing) return;
    C.importing = t.codexId; renderSide();
    try {
      const nt = await window.vp.chat.importExternal(t.codexId);
      C.external = C.external.filter((x) => x.codexId !== t.codexId);
      await loadThreads(); await openThread(nt.id);
    } catch (e) { U.toast('Không mở được đoạn chat: ' + U.cleanErr(e), true); }
    C.importing = null; renderSide();
  }

  async function addProject() {
    const dir = await window.vp.chooseDir(); if (!dir) return;
    if (projects().some((p) => p.dir === dir)) return U.toast('Dự án này đã có');
    const name = dir.split(/[\\/]/).filter(Boolean).pop() || dir;
    U.S.cfg.chatProjects = await window.vp.saveProjects([...projects(), { name, dir }]);
    renderSide(); newThread({ project: dir });
  }
  async function removeProject(dir) {
    U.S.cfg.chatProjects = await window.vp.saveProjects(projects().filter((p) => p.dir !== dir));
    U.toast('Đã bỏ dự án khỏi danh sách (thư mục vẫn còn nguyên)'); renderSide();
  }

  async function newThread(o = {}) {
    const last = ls.get('vp.chatPrefs', {});
    const t = await window.vp.chat.create({
      project: o.project !== undefined ? o.project : (C.cur ? C.cur.project : ''),
      model: o.model !== undefined ? o.model : (last.model || C.defaultModel || ''), effort: last.effort || '', sandbox: last.sandbox || 'workspace-write',
      agentId: o.agentId || curAgent()?.id || null, title: o.title,
    });
    C.atts = [];
    await loadThreads(); await openThread(t.id);
    return t;
  }

  async function openThread(id) {
    const t = await window.vp.chat.get(id); if (!t) { C.cur = null; ls.set('vp.chatCur', ''); renderMain(); return; }
    // sang đoạn chat khác → lại chỉ vẽ 40 tin cuối; mở lại chính đoạn đang xem (vd quay lại app) thì giữ phần đã nạp
    if (!C.cur || C.cur.id !== id) C.winFor = null;
    C.cur = t; ls.set('vp.chatCur', id); markChromeSeen(t);
    renderSide(); renderMain();
    $('#chInput').focus();
    // đoạn chat liên kết Codex: nếu bên ChatGPT Work vừa chat thêm thì nạp lại
    if (t.codexThread && !C.running.has(id)) {
      window.vp.chat.sync(id).then((nt) => {
        if (nt && C.cur && C.cur.id === id && nt.updatedAt !== t.updatedAt) { C.cur = nt; renderMain(); loadThreads(); }
      }).catch((e) => { // Codex chưa sẵn sàng – giữ bản đang có; đoạn chat còn rỗng thì báo lý do
        if (!(t.messages || []).some((m) => m.role === 'user') && C.cur && C.cur.id === id) U.toast('Chưa đọc được lịch sử từ ChatGPT Work: ' + U.cleanErr(e), true);
      });
    }
  }


  function openWhoMenu(anchor) {
    const { el } = U;
    document.querySelectorAll('.who-menu').forEach((n) => n.remove());
    const cur = curAgent();
    const menu = el('div', { class: 'who-menu' }, el('div', { class: 'sph', text: 'Ai phụ trách đoạn chat này?' }),
      ...agents().map((a) => el('button', { class: 'wm' + (cur && cur.id === a.id ? ' on' : ''), onclick: () => { menu.remove(); setAgent(a.id); } },
        U.avatar(a, 30), el('div', {}, el('b', { text: a.name }), el('small', { text: `${a.title} · ${a.source === 'simi' ? (a.model ? modelLabel(a.model) : 'SIMI mặc định') : 'dùng model SIMI đang chọn'}` })))));
    document.body.append(menu);
    const r = anchor.getBoundingClientRect();
    menu.style.left = r.left + 'px'; menu.style.top = (r.top - menu.offsetHeight - 8) + 'px';
    const off = (e) => { if (!menu.contains(e.target)) { menu.remove(); document.removeEventListener('mousedown', off, true); } };
    setTimeout(() => document.addEventListener('mousedown', off, true), 0);
  }

  async function setAgent(id) {
    const a = U.agentById(id); if (!a) return;
    const prefs = ls.get('vp.chatPrefs', {}); prefs.agentId = id; ls.set('vp.chatPrefs', prefs);
    const m = agentModel(a);
    if (C.cur) C.cur = await window.vp.chat.update(C.cur.id, m === null ? { agentId: id } : { agentId: id, model: m });
    if (U.sfx) U.sfx('pop');
    U.toast(`${a.name} sẽ phụ trách đoạn chat này`);
    renderHead(); renderBar(); renderSide();
    if (!C.cur || !C.cur.messages.length) renderMain();
  }

  async function setThreadOpt(k, v) {
    const prefs = ls.get('vp.chatPrefs', {}); prefs[k] = v; ls.set('vp.chatPrefs', prefs);
    if (k === 'model') renderBar();
    if (!C.cur) return;
    C.cur = await window.vp.chat.update(C.cur.id, { [k]: v });
  }

  // ================= khung chính =================
  function renderHead() {
    const { el, icon } = U; const h = $('#chHead'); const t = C.cur;
    if (!t) { h.replaceChildren(el('div', { class: 'ch-title' }, el('b', { text: 'Chat với SIMI' }), el('small', { text: 'Mỗi đoạn chat nhớ toàn bộ cuộc trò chuyện · dùng được mọi skill SIMI' }))); return; }
    const a = agentOf(t);
    const title = el('input', { class: 'ch-tin', value: t.title, maxlength: 80, title: 'Bấm để đổi tên', onchange: async (e) => { C.cur = await window.vp.chat.update(t.id, { title: e.target.value.trim() || 'Đoạn chat' }); loadThreads(); } });
    h.replaceChildren(
      a ? U.avatar(a, 34) : el('img', { class: 'ch-hicon', src: 'icon.png', alt: '' }),
      el('div', { class: 'ch-title' }, title, el('small', {}, a ? `${a.name} · ${a.title} · ` : '', `${t.messages.filter((m) => m.role === 'user').length} lượt hỏi`,
        el('button', { class: 'ch-memo', title: 'Ghi nhớ của đoạn chat: phần cũ được tóm gọn để AI trả lời nhanh hơn mà vẫn nhớ; bạn cũng ghi sẵn thông tin sản phẩm, giọng văn… ở đây. Bấm để xem / sửa.', onclick: () => openMemo(t) }, t.memo && t.memo.text ? (t.memo.upTo ? ` · Nhớ gọn ${t.memo.upTo} tin` : ' · Có ghi nhớ') : ' · Ghi nhớ'))),
      el('span', { class: 'grow' }),
      el('button', { class: 'ch-hchip', title: t.project || 'Thư mục chat mặc định', onclick: () => window.vp.chat.openDir(t.project || '') }, icon('folder'), projName(t.project)),
      el('button', { class: 'ch-hb' + (t.pinned ? ' on' : ''), title: t.pinned ? 'Bỏ ghim' : 'Ghim lên đầu', 'aria-label': t.pinned ? 'Bỏ ghim' : 'Ghim lên đầu', 'aria-pressed': String(!!t.pinned), onclick: async () => { C.cur = await window.vp.chat.update(t.id, { pinned: !t.pinned }); loadThreads(); renderHead(); } }, icon('pin')),
      el('button', { class: 'ch-hb', title: 'Lên lịch: tự chạy lại yêu cầu của đoạn chat này theo giờ', 'aria-label': 'Lên lịch', disabled: !t.messages.some((m) => m.role === 'user'), onclick: () => scheduleFrom(t) }, icon('clock')),
      el('button', { class: 'ch-hb', title: 'Lưu trữ đoạn chat', 'aria-label': 'Lưu trữ đoạn chat', disabled: C.running.has(t.id), onclick: () => archiveThreads([t], true) }, icon('archive')),
      el('button', { class: 'ch-hb danger', title: 'Xóa đoạn chat', 'aria-label': 'Xóa đoạn chat', disabled: C.running.has(t.id), onclick: () => askDelete([t]) }, icon('trash')));
  }

  function renderBar() {
    const { el } = U;
    const sel = $('#chModel'); if (!sel) return;
    const who = curAgent();
    if (who) $('#chWho').replaceChildren(U.avatar(who, 22), el('span', { text: who.name }), el('i', { class: 'caret', text: '▾' }));
    let cur = C.cur ? C.cur.model : (ls.get('vp.chatPrefs', {}).model || C.defaultModel || '');
    // model cũ không còn dùng được (đã gỡ SIMI, đăng xuất tài khoản…) → về "Mặc định" thay vì gửi model hỏng
    if (cur && C.models.length && !C.models.some((m) => m.id === cur) && (C.engine !== 'simi' || cur.includes('::'))) {
      cur = '';
      if (C.cur) { C.cur.model = ''; window.vp.chat.update(C.cur.id, { model: '' }).catch(() => {}); }
      else { const p = ls.get('vp.chatPrefs', {}); if (p.model) ls.set('vp.chatPrefs', { ...p, model: '' }); }
    }
    // không có SIMI lẫn ChatGPT thì "Mặc định của Codex" không chạy được → chọn sẵn model đầu tiên của tài khoản đang có
    if (!cur && C.engine === 'accounts' && !C.models.some((m) => m.source === 'codex-cli')) cur = C.models[0].id;
    const opt = (m) => el('option', { value: m.id, text: m.label + (m.speedTag ? '  ' + m.speedTag : ''), title: (m.note || m.id) + (m.speedTag ? ' · tốc độ đo thật trên Gateway 6 giờ qua (thời gian tới chữ đầu tiên)' : '') });
    const groups = [...new Set(C.models.map((m) => m.group || ''))];
    const hasGpt = C.models.some((m) => m.source === 'codex-cli');
    sel.replaceChildren(el('option', { value: '', text: (C.defaultModel ? `Mặc định (${modelLabel(C.defaultModel)})` : C.engine !== 'simi' && hasGpt ? 'Mặc định (tài khoản ChatGPT)' : 'Mặc định của Codex') }),
      ...(groups.length > 1 ? groups.map((g) => el('optgroup', { label: g }, C.models.filter((m) => (m.group || '') === g).map(opt))) : C.models.map(opt)));
    if (cur && !C.models.some((m) => m.id === cur)) sel.append(el('option', { value: cur, text: cur }));
    sel.value = cur;
    const m = C.models.find((x) => x.id === (cur || C.defaultModel));
    const eff = $('#chEffort');
    [...eff.options].forEach((o) => { o.hidden = !!(o.value && m && m.efforts && m.efforts.length && !m.efforts.includes(o.value)); });
    eff.value = C.cur ? (C.cur.effort || '') : (ls.get('vp.chatPrefs', {}).effort || '');
    $('#chSandbox').value = C.cur ? (C.cur.sandbox || 'workspace-write') : (ls.get('vp.chatPrefs', {}).sandbox || 'workspace-write');
    const busy = C.cur && C.running.has(C.cur.id);
    const send = $('#chSend'); send.classList.toggle('stop', !!busy); send.title = busy ? 'Dừng' : 'Gửi (Enter)';
    if (!busy) delete send.dataset.stopping;
    send.replaceChildren(U.icon(busy ? 'stop' : 'send'));
  }

  // Đoạn chat dài (hàng trăm tin) chỉ vẽ WIN tin cuối – mở nhanh, gõ / stream mượt; cuộn lên đầu thì tự nạp thêm từng đợt.
  const WIN = 40;
  // cuộn ngay (không trượt): .ch-msgs có scroll-behavior: smooth – cuộn bằng code mà trượt thì mỗi khung hình stream đều phải vẽ lại cả quãng
  const toBottom = (box) => box.scrollTo({ top: box.scrollHeight, behavior: 'instant' });
  let olderIO = null;

  // animateLast: số tin nhắn cuối có hiệu ứng xuất hiện (chỉ tin mới; vẽ lại khi đang stream thì không nháy)
  function renderMain(animateLast = 0) {
    renderHead(); renderBar(); renderAtts();
    const box = $('#chMsgs');
    if (olderIO) { olderIO.disconnect(); olderIO = null; }
    if (!C.cur || !C.cur.messages.length) { box.replaceChildren(emptyState()); return; }
    if (C.winFor !== C.cur.id) { C.winFor = C.cur.id; C.win = WIN; }
    const msgs = C.cur.messages;
    const start = Math.max(0, msgs.length - C.win);
    const frag = document.createDocumentFragment();
    if (start > 0) frag.append(olderBtn(start));
    for (let i = start; i < msgs.length; i++) {
      const m = msgs[i];
      const node = m.role === 'user' ? userMsg(m) : botMsg(m);
      if (i >= msgs.length - animateLast) node.classList.add('enter');
      frag.append(node);
    }
    box.replaceChildren(frag);
    toBottom(box);
    const btn = box.querySelector('.ch-older');
    if (btn && 'IntersectionObserver' in window) {
      olderIO = new IntersectionObserver((es) => { if (es.some((x) => x.isIntersecting)) showOlder(); }, { root: box, rootMargin: '400px 0px 0px 0px' });
      olderIO.observe(btn);
    }
  }

  function olderBtn(n) {
    return U.el('button', { class: 'ch-older linkbtn', onclick: () => showOlder() }, `⬆ Xem ${n} tin cũ hơn`);
  }

  // nạp thêm tin cũ phía trên mà giữ nguyên chỗ đang đọc
  function showOlder() {
    const box = $('#chMsgs'); const btn = box.querySelector('.ch-older');
    if (!btn || !C.cur) return;
    if (olderIO) { olderIO.disconnect(); olderIO = null; }
    const msgs = C.cur.messages;
    const end = Math.max(0, msgs.length - C.win);
    C.win += WIN;
    const start = Math.max(0, msgs.length - C.win);
    const h = box.scrollHeight; const top = box.scrollTop;
    const frag = document.createDocumentFragment();
    if (start > 0) frag.append(olderBtn(start));
    for (let i = start; i < end; i++) frag.append(msgs[i].role === 'user' ? userMsg(msgs[i]) : botMsg(msgs[i]));
    btn.replaceWith(frag);
    box.scrollTo({ top: top + box.scrollHeight - h, behavior: 'instant' });
    const nb = box.querySelector('.ch-older');
    if (nb && 'IntersectionObserver' in window) {
      // chờ 1 khung hình rồi mới theo dõi tiếp – tránh nạp dồn liên tục khi vừa đổi vị trí cuộn
      requestAnimationFrame(() => {
        if (!nb.isConnected) return;
        olderIO = new IntersectionObserver((es) => { if (es.some((x) => x.isIntersecting)) showOlder(); }, { root: box, rootMargin: '400px 0px 0px 0px' });
        olderIO.observe(nb);
      });
    }
  }

  function emptyState() {
    const { el, icon } = U; const st = C.status;
    const a = curAgent();
    if (st && !st.loggedIn && C.engine !== 'accounts') {
      return el('div', { class: 'ch-hello setup' },
        el('img', { src: 'brand/simi.png', class: 'simi-big', alt: 'SIMI' }),
        el('h2', { text: 'Kết nối SIMI Gateway để bắt đầu' }),
        el('p', { text: 'Một key team là dùng được mọi model trong Combo, kèm toàn bộ skill SIMI (tạo ảnh, video, đọc PDF, trình duyệt…).' }),
        el('ol', { class: 'setup-steps' },
          el('li', {}, el('b', { text: 'Sao chép key team ' }), 'mà IT đã gửi cho bạn.'),
          el('li', {}, 'Bấm ', el('b', { text: 'Cài đặt SIMI' }), ', dán key vào ô rồi bấm ', el('b', { text: 'Cài đặt' }), ' – app tự cài, không cần mở PowerShell.'),
          el('li', {}, 'Thấy ', el('b', { text: 'Xong' }), ' là bắt đầu chat được.')),
        el('div', { class: 'row' }, ...[
          el('button', { class: 'btn primary', onclick: () => window.VPSimiSetup.open({ mode: 'install', status: st }) }, icon('bolt'), 'Cài đặt SIMI'),
          !st.desktop ? el('button', { class: 'btn', title: 'App Codex chính thức của OpenAI (Microsoft Store)', onclick: () => window.vp.simi.getCodex().then(() => U.toast('Đã mở trang tải Codex')).catch(() => {}) }, icon('download'), 'Tải Codex') : null,
          el('button', { class: 'btn', onclick: () => loadMeta(true).then(() => { renderMain(); U.refreshAccounts(); }) }, icon('refresh'), 'Kiểm tra lại')].filter(Boolean)),
        el('small', { class: 'dim', text: st.codex && !st.codex.installed ? 'Máy chưa có Codex – SIMI sẽ tự cài khi bạn bấm Cài đặt.' : st.configured && !st.hasKey ? 'Đã có cấu hình nhưng thiếu key team – bấm Cài đặt SIMI và dán lại key.' : '' }));
    }
    const sk = QUICK.map((n) => C.skills.find((s) => s.name === n)).filter(Boolean).slice(0, 8);
    return el('div', { class: 'ch-hello' },
      a ? U.avatar(a, 56) : el('img', { src: 'icon.png', class: 'hello-icon', alt: '' }),
      el('h2', { text: a ? `Chào sếp, ${a.name} đây` : 'Hôm nay mình làm gì nhỉ?' }),
      el('p', { text: a ? `${a.title} · ${a.role}` : 'Hỏi gì cũng được, dán ảnh, kéo file vào, hoặc chọn một skill bên dưới.' }),
      sk.length ? el('div', { class: 'qskills' }, sk.map((s) => { const [e, l] = skillUi(s); return el('button', { class: 'qs', title: s.description, onclick: () => insertSkill(s.name) }, el('span', { class: 'qe', text: e }), el('b', { text: l }), el('small', { text: s.description.slice(0, 70) })); })) : null,
      el('button', { class: 'linkbtn qs-add', onclick: () => openSkillManager(C.skills.some((s) => s.mine) ? 'mine' : 'new') }, 'Thêm skill của riêng bạn / quản lý skill'),
      el('div', { class: 'qtips' },
        el('span', {}, el('b', { text: '/' }), ' chọn skill'), el('span', {}, el('b', { text: '@' }), ' gọi Máy tính, plugin'), el('span', {}, el('b', { text: 'Ctrl+V' }), ' dán ảnh'),
        el('span', {}, el('b', { text: projName(C.cur ? C.cur.project : '') }), ' là thư mục làm việc')));
  }

  // $skill và @plugin trong tin nhắn → nhãn màu
  const skillChips = (text, mentions = []) => {
    const { el } = U; const out = [];
    const names = mentions.map((x) => x.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    const re = new RegExp('\\$([a-z0-9][\\w-]*)' + (names.length ? '|@(' + names.join('|') + ')' : ''), 'gi');
    let last = 0; let m;
    while ((m = re.exec(text))) {
      if (m.index > last) out.push(text.slice(last, m.index));
      if (m[2]) {
        const x = mentions.find((y) => y.name.toLowerCase() === m[2].toLowerCase());
        out.push(el('span', { class: 'skchip mention', title: x.kind === 'plugin' ? 'Plugin ' + x.id : 'Công cụ của Văn Phòng AI' }, x.name));
      } else {
        const s = C.skills.find((x) => x.name === m[1]);
        out.push(s ? el('span', { class: 'skchip', title: s.description }, skillUi(s)[1]) : m[0]);
      }
      last = m.index + m[0].length;
    }
    out.push(text.slice(last));
    return out;
  };

  function thumb(path, name) {
    const { el } = U;
    const img = el('img', { alt: name || '', class: 'thumb' });
    img.decoding = 'async'; img.loading = 'lazy';
    const hit = C.imgCache.get(path);
    if (hit) img.src = hit;
    else {
      // ảnh nhỏ cho khung xem trước (≤720px, vài chục KB) thay vì cả ảnh gốc 3–8MB dạng base64; bấm vào vẫn mở ảnh gốc
      const get = window.vp.chat.thumb ? window.vp.chat.thumb(path).then((u) => u || window.vp.chat.fileData(path)) : window.vp.chat.fileData(path);
      get.then((u) => {
        if (!u) return;
        if (C.imgCache.size > 300) C.imgCache.delete(C.imgCache.keys().next().value);
        C.imgCache.set(path, u); img.src = u;
      }).catch(() => img.replaceWith(el('span', { class: 'fchip', text: name || 'ảnh' })));
    }
    return img;
  }

  // tin gửi từ ChatGPT Work kèm file ("# Files mentioned by the user: … ## My request: …") → hiện yêu cầu + tệp, không hiện khung kỹ thuật
  function codexFiles(m) {
    const k = String(m.text || '').match(/^# Files mentioned by the user:\s*\n([\s\S]*?)\n## My request(?: for Codex)?:\s*\n([\s\S]*)$/);
    if (!k) return m;
    const have = new Set((m.attachments || []).map((a) => a.path));
    const atts = [...k[1].matchAll(/^## (.+?):\s*(\S.*)$/gm)].map(([, name, p]) => ({ name: name.trim(), path: p.trim(), image: /\.(png|jpe?g|gif|webp|bmp)$/i.test(p.trim()) })).filter((a) => !have.has(a.path));
    return { ...m, text: k[2].trim(), attachments: [...(m.attachments || []), ...atts] };
  }

  function userMsg(m) {
    const { el } = U;
    m = codexFiles(m);
    return el('div', { class: 'cmsg me' },
      el('div', { class: 'ubub' },
        m.attachments && m.attachments.length ? el('div', { class: 'matts' }, m.attachments.map((a) => a.image
          ? el('button', { class: 'mimg', title: a.path, onclick: () => window.vp.chat.openFile(a.path) }, thumb(a.path, a.name))
          : el('button', { class: 'fchip', title: a.path, onclick: () => window.vp.chat.openFile(a.path) }, U.icon('file'), a.name))) : null,
        m.text ? el('div', { class: 'mtext' }, skillChips(m.text, m.mentions || [])) : null),
      m.text || (m.attachments && m.attachments.length) ? el('div', { class: 'uact' },
        el('button', { class: 'linkbtn small', title: 'Sửa tin nhắn rồi gửi lại (các câu trả lời phía sau sẽ được thay mới)', onclick: (e) => editMsg(e.currentTarget.closest('.cmsg'), m) }, 'Sửa'),
        m.text ? el('button', { class: 'linkbtn small', title: 'Chép yêu cầu', onclick: () => { navigator.clipboard.writeText(m.text); U.toast('Đã chép yêu cầu'); } }, U.icon('copy'), 'Chép') : null,
        el('button', { class: 'linkbtn small', title: 'Tạo tác vụ đã lên lịch với đúng yêu cầu này', onclick: () => scheduleFrom(C.cur, m.text) }, 'Lên lịch')) : null);
  }

  // ✏️ sửa tin đã gửi: hiện ô sửa ngay tại chỗ; Gửi lại = bỏ tin này và mọi câu trả lời phía sau, gửi bản mới
  function editMsg(node, m) {
    const { el } = U; const t = C.cur;
    if (!t || !node) return;
    if (C.running.has(t.id)) { U.toast('Đoạn chat đang trả lời – chờ xong hoặc bấm Dừng rồi sửa', true); return; }
    const idx = t.messages.indexOf(m); if (idx < 0) return;
    const later = t.messages.slice(idx + 1).filter((x) => x.role === 'user').length;
    const ta = el('textarea', { class: 'uedit-ta', rows: 3 }); ta.value = m.text || '';
    const fit = () => { ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight + 2, 320) + 'px'; };
    const cancel = () => renderMain();
    const go = async () => {
      const text = ta.value.trim();
      if (!text && !(m.attachments || []).length) { ta.focus(); return; }
      const a = agentOf(t);
      C.running.add(t.id); renderBar(); renderSide();
      try { await window.vp.chat.edit(t.id, idx, { text, model: $('#chModel').value, effort: $('#chEffort').value, agentId: a ? a.id : null, persona: a ? persona(a) : '' }); } catch (e) { U.toast(U.cleanErr(e), true); renderMain(); }
      C.running.delete(t.id); renderBar(); loadThreads();
    };
    const send = el('button', { class: 'btn primary mini', onclick: go }, '↻ Gửi lại');
    ta.onkeydown = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cancel(); }
      else if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); go(); }
    };
    ta.oninput = fit;
    node.replaceChildren(el('div', { class: 'uedit' }, ta,
      el('div', { class: 'uedit-foot' },
        el('small', { class: 'dim', text: later || t.messages[idx + 1] ? `Gửi lại sẽ thay câu trả lời${later ? ` và ${later} lượt hỏi phía sau` : ''} bằng câu trả lời mới.` : 'Enter để gửi · Esc để huỷ' }),
        el('span', { class: 'grow' }),
        el('button', { class: 'btn ghost mini', onclick: cancel }, 'Huỷ'), send)));
    requestAnimationFrame(() => { fit(); ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); });
  }

  const STEP_NAME = { cmd: 'Chạy lệnh', tool: 'Công cụ', web: 'Tìm web', file: 'Sửa file', think: 'Suy nghĩ', plan: 'Kế hoạch' };

  const secText = (ms) => (ms < 60000 ? Math.round(ms / 1000) + 's' : Math.floor(ms / 60000) + 'p' + String(Math.round((ms % 60000) / 1000)).padStart(2, '0'));
  // chia thời gian 1 lượt: công cụ (bước nào lâu nhất) / AI nghĩ + viết → thấy ngay chậm ở đâu
  function timeSplit(m, blocks) {
    const steps = blocks.filter((b) => b.kind === 'step' && b.ms >= 0);
    if (!m.ms || !steps.length) return null;
    const tool = Math.min(m.ms, steps.reduce((a, b) => a + b.ms, 0));
    const top = [...steps].sort((a, b) => b.ms - a.ms).slice(0, 3).map((b) => `${String(b.title || STEP_NAME[b.sk] || 'Bước').replace(/\s+/g, ' ').slice(0, 60)}: ${secText(b.ms)}`);
    return U.el('span', { class: 'mtime', text: `Công cụ ${secText(tool)} · AI ${secText(Math.max(0, m.ms - tool))}`, title: 'Bước lâu nhất:\n' + top.join('\n') });
  }
  function stepEl(s) {
    const { el } = U;
    const live = s.status === 'in_progress';
    const bad = s.status === 'failed' || (s.exit !== undefined && s.exit !== null && s.exit !== 0);
    const detail = s.sk === 'plan'
      ? el('ul', { class: 'plan' }, (s.items || []).map((x) => el('li', { class: x.done ? 'done' : '', text: x.text })))
      : s.output || s.shot ? el('div', { class: 'sdetail' }, s.output ? el('pre', { text: s.output }) : null,
        s.shot ? el('button', { class: 'sshot', title: 'Ảnh màn hình – bấm để mở', onclick: () => window.vp.chat.openFile(s.shot) }, thumb(s.shot, 'màn hình')) : null) : null;
    const row = el(detail ? 'details' : 'div', { class: 'step' + (live ? ' live' : '') + (bad ? ' bad' : '') },
      el(detail ? 'summary' : 'div', { class: 'srow' }, el('span', { class: 'sic' }), el('b', { text: STEP_NAME[s.sk] || 'Bước' }),
        el('code', { text: String(s.title || '').replace(/\s+/g, ' ').slice(0, 160) }), s.ms >= 1000 ? el('span', { class: 'sms' + (s.ms >= 30000 ? ' slow' : ''), text: secText(s.ms), title: 'Thời gian chạy bước này' }) : null,
        live ? el('span', { class: 'spin' }) : bad ? el('span', { class: 'sx', text: '✕' }) : el('span', { class: 'sok', text: '✓' })),
      detail);
    return row;
  }

  // Markdown → HTML có nhớ đệm: mở lại đoạn chat / stream không phải dịch lại những khối chữ đã có
  const MD = new Map();
  function mdHtml(text) {
    let h = MD.get(text);
    if (h === undefined) {
      h = window.renderMd(text);
      if (MD.size > 400) MD.delete(MD.keys().next().value);
      MD.set(text, h);
    }
    return h;
  }

  // nhóm bước làm: chỉ dựng khi đang mở (đóng thì dựng lúc bấm mở) – đoạn chat dài có hàng nghìn bước không làm app khựng.
  // Nhóm đang chạy chỉ vẽ 30 bước cuối.
  const LIVE_STEPS = 30;
  function fillSteps(g) {
    const items = g._items || [];
    if (!g.open) { g._lazy = items; return; }
    const show = g.classList.contains('live') && items.length > LIVE_STEPS ? items.slice(-LIVE_STEPS) : items;
    if (show.length < items.length) g.append(U.el('div', { class: 'csteps-more', text: `… ${items.length - show.length} bước trước (xem đủ khi xong)` }));
    g.append(...show.map(stepEl));
  }
  function fillLazySteps(g) {
    if (!g.open || !g._lazy) return;
    const items = g._lazy; g._lazy = null;
    g.append(...items.map(stepEl));
  }

  // số request gọi model của lượt (Codex báo token sau mỗi lần gọi) – bấm để mở nhật ký mọi lượt
  function reqLabel(m) {
    if (!m.requests) return null;
    const k = (n) => (n >= 1000 ? Math.round(n / 1000).toLocaleString('vi-VN') + 'k' : String(n || 0));
    const cache = m.tokensIn ? Math.round(((m.tokensCached || 0) / m.tokensIn) * 100) : 0;
    const tip = [`${m.requests} lần gọi model trong lượt này`,
      m.tokensIn ? `Gửi đi tổng ${k(m.tokensIn)} token${m.tokensCached ? ` (${cache}% dùng lại bộ nhớ đệm)` : ''}` : '',
      m.usage && m.usage.inputTokens ? `Lần gọi cuối: ${k(m.usage.inputTokens)} token` : '',
      'Bấm để mở nhật ký các lượt (_turns.log)'].filter(Boolean).join('\n');
    return U.el('button', { class: 'linkbtn small', title: tip, onclick: () => window.vp.chat.openTurnsLog().catch(() => {}) }, `${m.requests} request`);
  }

  // 🖼 ảnh công cụ tạo, lưu trên kho ảnh Gateway: bản xem trước tải có xác thực qua vpimg://media/<id> (không có file
  // trong outputs); bấm "Tải bản gốc" / "Tải bản nhẹ" mới lưu file vào thư mục outputs của đoạn chat.
  const sizeText = (n) => (!n ? '' : n >= 1048576 ? (n / 1048576).toFixed(1).replace('.', ',') + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB');
  // tải bản gốc / bản nhẹ (dùng chung cho thẻ ảnh, khung xem lớn và link trong câu trả lời)
  async function saveMediaFile(x, variant, label) {
    const tid = C.cur ? C.cur.id : '';
    const r = await window.vp.chat.mediaSave(tid, x.id, variant);
    x.saved = { ...(x.saved || {}), [variant]: r.path };
    U.toast(`Đã lưu ${label} vào thư mục outputs${r.verified ? ' (khớp mã kiểm tra)' : ''}`);
    return r;
  }
  function mediaById(id) {
    for (const m of (C.cur && C.cur.messages) || []) { const x = (m.media || []).find((y) => y.id === id); if (x) return x; }
    return { id };
  }
  // link "Tải bản gốc / Tải bản nhẹ" AI viết trong câu trả lời → bấm được
  function onMsgsClick(e) {
    const a = e.target.closest && e.target.closest('.md-media');
    if (!a) return;
    const x = mediaById(a.dataset.media); const v = a.dataset.v;
    if (v === 'preview') { openMediaViewer(x); return; }
    const label = v === 'light' ? 'bản nhẹ' : 'bản gốc';
    saveMediaFile(x, v, label).catch((err) => U.toast(U.cleanErr(err), true));
  }

  // 🔍 xem ảnh lớn: mở bản nhẹ (≤2048 px, vài trăm KB) vừa khung; lăn chuột / bấm đúp / nút +− để phóng to, kéo để di chuyển;
  // "Bản gốc" tải bản gốc đầy đủ để soi chi tiết. Esc hoặc bấm nền để đóng.
  function openMediaViewer(x) {
    const { el } = U;
    document.querySelectorAll('.mv-viewer').forEach((n) => n.remove());
    let scale = 1; let tx = 0; let ty = 0; let drag = null; let showing = 'light';
    const img = el('img', { alt: 'Ảnh', draggable: 'false' });
    img.src = 'vpimg://media/' + x.id; // bản xem trước đã đệm → hiện ngay
    const load = (variant) => {
      const hi = new Image(); hi.decoding = 'async';
      hi.onload = () => {
        if (showing !== variant) return;
        img.src = hi.src; status();
        if (variant === 'original') origBtn.textContent = 'Đang xem bản gốc';
      };
      hi.onerror = () => {
        if (variant !== 'original') return;
        U.toast('Chưa tải được bản gốc', true); showing = 'light'; origBtn.disabled = false; origBtn.textContent = 'Xem bản gốc';
      };
      hi.src = `vpimg://media/${x.id}?v=${variant}`;
    };
    const stage = el('div', { class: 'mv-stage' }, img);
    const pct = el('span', { class: 'mv-pct' });
    const full = () => x.width || img.naturalWidth || 1; // bề ngang ảnh gốc (px)
    // cỡ "vừa khung" tính theo kích thước ảnh gốc → đổi xem trước → bản nhẹ → bản gốc không bị nhảy cỡ
    const fit = () => {
      const r = stage.getBoundingClientRect(); const w = full(); const h = x.height || img.naturalHeight || w;
      const fw = Math.max(1, Math.min(r.width - 48, ((r.height - 24) * w) / h, w));
      img.style.width = `${fw}px`; img.style.height = `${(fw * h) / w}px`; status();
    };
    const ratio = () => (img.clientWidth ? full() / img.clientWidth : 1); // cỡ thật / cỡ vừa khung
    const status = () => { pct.textContent = `${Math.max(1, Math.round(((img.clientWidth || 1) * scale * 100) / full()))}%`; };
    const apply = (smooth = true) => {
      stage.classList.toggle('zoomed', scale > 1.001); stage.classList.toggle('instant', !smooth);
      if (scale <= 1.001) { scale = 1; tx = 0; ty = 0; }
      img.style.transform = `translate(${tx}px, ${ty}px) scale(${scale})`;
      status();
    };
    const maxScale = () => Math.max(4, ratio() * 3);
    const zoomAt = (next, cx = 0, cy = 0, smooth = true) => {
      const s2 = Math.min(maxScale(), Math.max(1, next));
      tx = cx - ((cx - tx) * s2) / scale; ty = cy - ((cy - ty) * s2) / scale; scale = s2; apply(smooth);
    };
    const center = (e) => { const r = stage.getBoundingClientRect(); return [e.clientX - (r.left + r.width / 2), e.clientY - (r.top + r.height / 2)]; };
    stage.addEventListener('wheel', (e) => { e.preventDefault(); const [cx, cy] = center(e); zoomAt(scale * Math.exp(-e.deltaY * 0.0015), cx, cy, false); }, { passive: false });
    // bấm ảnh: phóng to tại chỗ bấm / bấm lần nữa: về vừa khung; kéo: di chuyển; bấm nền tối (khi vừa khung): đóng
    stage.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY, tx, ty, moved: false, onImg: e.target === img }; stage.setPointerCapture(e.pointerId); });
    stage.addEventListener('pointermove', (e) => {
      if (!drag) return;
      if (Math.abs(e.clientX - drag.x) + Math.abs(e.clientY - drag.y) > 4) drag.moved = true;
      if (drag.moved && scale > 1.001) { stage.classList.add('dragging'); tx = drag.tx + e.clientX - drag.x; ty = drag.ty + e.clientY - drag.y; apply(false); }
    });
    stage.addEventListener('pointerup', (e) => {
      const d = drag; drag = null; stage.classList.remove('dragging');
      if (!d || d.moved) return;
      if (scale > 1.001) { zoomAt(1); return; }
      if (!d.onImg) { close(); return; }
      const [cx, cy] = center(e); zoomAt(ratio() > 1.2 ? ratio() : 2, cx, cy); // ảnh lớn: về cỡ thật; ảnh nhỏ: ×2
    });
    stage.addEventListener('pointercancel', () => { drag = null; stage.classList.remove('dragging'); });
    const dlBtn = (variant, label, size) => el('button', { class: 'btn small', text: `Tải ${label}${size ? ' (' + sizeText(size) + ')' : ''}`, onclick: async (e) => {
      const b = e.currentTarget; b.disabled = true;
      try { await saveMediaFile(x, variant, label); b.textContent = `Đã tải ${label}`; } catch (err) { b.disabled = false; U.toast(U.cleanErr(err), true); }
    } });
    const origBtn = el('button', { class: 'btn small', text: 'Xem bản gốc', title: 'Tải bản gốc đầy đủ chất lượng để soi chi tiết (không lưu file)', onclick: (e) => {
      showing = 'original'; e.currentTarget.disabled = true; e.currentTarget.textContent = 'Đang mở bản gốc…'; load('original');
    } });
    const close = () => { v.remove(); document.removeEventListener('keydown', key, true); window.removeEventListener('resize', fit); };
    const key = (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); close(); }
      else if (e.key === '+' || e.key === '=') zoomAt(scale * 1.25);
      else if (e.key === '-') zoomAt(scale / 1.25);
      else if (e.key === '0') zoomAt(1);
    };
    const v = el('div', { class: 'mv-viewer', role: 'dialog', 'aria-label': 'Xem ảnh' },
      stage,
      el('div', { class: 'mv-bar' },
        el('button', { class: 'btn small', text: '−', title: 'Thu nhỏ (phím -)', onclick: () => zoomAt(scale / 1.25) }),
        pct,
        el('button', { class: 'btn small', text: '+', title: 'Phóng to (phím +)', onclick: () => zoomAt(scale * 1.25) }),
        el('button', { class: 'btn small', text: 'Vừa khung', title: 'Phím 0', onclick: () => zoomAt(1) }),
        el('button', { class: 'btn small', text: '100%', title: 'Cỡ thật (bấm vào ảnh cũng được)', onclick: () => zoomAt(ratio()) }),
        el('span', { class: 'mv-meta', text: (x.width && x.height ? `${x.width}×${x.height}` : '') + (x.bytes ? ' · ' + sizeText(x.bytes) : '') }),
        origBtn, dlBtn('original', 'bản gốc', x.bytes), dlBtn('light', 'bản nhẹ', x.lightBytes),
        el('button', { class: 'btn small', text: 'Đóng', title: 'Esc', onclick: close })));
    img.addEventListener('load', () => { if (!x.width) fit(); else status(); });
    document.body.append(v);
    fit();
    document.addEventListener('keydown', key, true);
    window.addEventListener('resize', fit);
    load('light');
    apply();
  }

  function mediaCard(x) {
    const { el } = U;
    const tid = C.cur ? C.cur.id : '';
    const img = el('img', { class: 'thumb', alt: 'Ảnh đã tạo' });
    img.decoding = 'async';
    img.addEventListener('load', () => { if (!x._shown) { x._shown = true; window.vp.chat.mediaShown(tid, x.id).catch(() => {}); } }, { once: true });
    img.addEventListener('error', () => img.replaceWith(el('span', { class: 'fchip', text: 'Chưa tải được ảnh từ Gateway' })), { once: true });
    img.src = 'vpimg://media/' + x.id;
    const saved = x.saved || {};
    let card = null;
    const dl = (variant, label, size) => (saved[variant]
      ? el('span', {}, el('button', { class: 'linkbtn small', text: 'Mở ' + label, onclick: () => window.vp.chat.openFile(saved[variant]) }), ' · ',
        el('button', { class: 'linkbtn small', text: 'Mở thư mục', onclick: () => window.vp.chat.showFile(saved[variant]) }))
      : el('button', { class: 'btn mini', text: `Tải ${label}${size ? ' (' + sizeText(size) + ')' : ''}`, title: variant === 'original' ? 'Ảnh gốc đầy đủ chất lượng, lưu vào thư mục outputs của đoạn chat' : 'Bản JPEG / PNG nhẹ để gửi Zalo, Facebook…', onclick: async (e) => {
        const b = e.currentTarget; b.disabled = true; b.textContent = 'Đang tải…';
        try {
          await saveMediaFile(x, variant, label);
          if (card) card.replaceWith(mediaCard(x));
        } catch (err) { b.disabled = false; b.textContent = `Tải ${label}`; U.toast(U.cleanErr(err), true); }
      } }));
    const check = x.check && (x.check.ok === true || x.check.ok === false)
      ? el('span', { class: 'mcheck' + (x.check.ok ? '' : ' bad'), text: x.check.ok ? 'Tự kiểm tra: đạt' : 'Tự kiểm tra: chưa đạt', title: x.check.notes || '' }) : null;
    card = el('div', { class: 'mfile img mmedia' },
      el('button', { class: 'mprev', title: 'Bấm để phóng to', onclick: () => openMediaViewer(x) }, img),
      el('div', { class: 'fmeta' },
        el('b', { text: (x.width && x.height ? `${x.width}×${x.height}` : 'Ảnh') + (x.bytes ? ' · ' + sizeText(x.bytes) : '') }),
        check,
        el('span', { class: 'mdl' }, dl('original', 'bản gốc', x.bytes), ' ', dl('light', 'bản nhẹ', x.lightBytes))));
    return card;
  }

  function botMsg(m) {
    const { el, icon } = U;
    const a = (m.agentId && U.agentById(m.agentId)) || agentOf(C.cur);
    const body = el('div', { class: 'mbody' });
    const blocks = m.blocks || [];
    let group = null;
    blocks.forEach((b, i) => {
      if (b.kind === 'step') {
        if (!group) {
          const n = blocks.slice(i).findIndex((x) => x.kind !== 'step'); const cnt = n < 0 ? blocks.length - i : n;
          const steps = blocks.slice(i, i + cnt);
          const live = steps.some((s) => s.status === 'in_progress') || (m.status === 'running' && i + cnt === blocks.length);
          const kinds = [...new Set(steps.map((s) => STEP_NAME[s.sk]))].join(' · ');
          const key = (C.cur ? C.cur.id : '') + ':' + m.ts + ':' + i;
          group = el('details', { class: 'csteps' + (live ? ' live' : ''), ontoggle: (e) => { C.open['s' + key] = e.target.open; fillLazySteps(e.target); } }, el('summary', {}, live ? el('span', { class: 'spin' }) : el('span', { class: 'cchev' }), `${cnt} bước`, el('small', { text: ' · ' + kinds })));
          if (C.open['s' + key] || (live && C.open['s' + key] !== false)) group.open = true;
          if (!live) group._sig = 'S' + key + ':' + steps.map((s) => s.id + s.status + (s.exit ?? '') + '/' + (s.ms ?? '')).join(',');
          body.append(group); group._items = [];
        }
        group._items.push(b);
        if (i + 1 === blocks.length || blocks[i + 1].kind !== 'step') fillSteps(group);
      } else {
        group = null;
        if (b.kind === 'text') { const d = el('div', { class: 'md', html: mdHtml(b.text) }); d._sig = 'T' + b.text; body.append(d); }
        else if (b.kind === 'note') { const d = el('div', { class: 'mnote', text: b.text }); d._sig = 'N' + b.text; body.append(d); }
        else if (b.kind === 'ask') body.append(askEl(b, m));
      }
    });
    if (m.status === 'running' && !blocks.length) body.append(el('div', { class: 'typing' }, el('i'), el('i'), el('i'), el('span', { text: `${a ? a.name : 'SIMI'} đang suy nghĩ…` })));
    else if (m.status === 'running' && blocks.length && blocks[blocks.length - 1].kind === 'text') body.append(el('div', { class: 'typing small' }, el('i'), el('i'), el('i')));
    if (m.files && m.files.length) {
      body.append(el('div', { class: 'mfiles' }, m.files.map((f) => AUDIO_FILE.test(f.name) ? audioCard(f) : el('div', { class: 'mfile' + (f.image ? ' img' : '') },
        f.image ? el('button', { class: 'mprev', title: 'Mở ảnh', onclick: () => window.vp.chat.openFile(f.path) }, thumb(f.path, f.name)) : el('span', { class: 'fic', text: fileExt(f.name) }),
        el('div', { class: 'fmeta' }, el('b', { text: f.name, title: f.path }),
          el('span', {}, el('button', { class: 'linkbtn small', text: 'Mở', onclick: () => window.vp.chat.openFile(f.path) }), ' · ', el('button', { class: 'linkbtn small', text: 'Mở thư mục', onclick: () => window.vp.chat.showFile(f.path) })))))));
    }
    if (m.media && m.media.length) body.append(el('div', { class: 'mfiles' }, m.media.map((x) => mediaCard(x))));
    if (m.error) body.append(el('div', { class: 'merr' + (m.status === 'stopped' ? ' stopped' : '') }, el('span', { text: m.error }),
      m.status !== 'stopped' && /SIMI|Codex|key/i.test(m.error) ? el('button', { class: 'btn mini', text: 'Mở Kết nối', onclick: () => U.openAccounts() }) : null));
    const txt = blocks.filter((b) => b.kind === 'text').map((b) => b.text).join('\n\n');
    const foot = el('div', { class: 'mfoot' },
      el('span', { text: modelLabel(m.model) }),
      m.ms ? el('span', { text: (m.ms / 1000).toFixed(1).replace('.', ',') + ' giây', title: m.fast ? 'Trả lời nhanh: gửi thẳng tới model, không qua các bước công cụ' : '' }) : null,
      reqLabel(m),
      timeSplit(m, blocks),
      txt ? el('button', { class: 'linkbtn small', onclick: () => { navigator.clipboard.writeText(txt); U.toast('Đã chép câu trả lời'); } }, icon('copy'), 'Chép') : null);
    return el('div', { class: 'cmsg bot' + (m.status === 'running' ? ' running' : '') },
      a ? U.avatar(a, 32) : el('img', { class: 'bav', src: 'icon.png', alt: '' }),
      el('div', { class: 'bwrap' }, el('div', { class: 'bname' }, el('b', { text: a ? a.name : 'SIMI' }), a ? el('small', { text: ' · ' + a.title }) : null), body, m.status === 'running' ? null : foot));
  }
  // file tile shows the extension (PDF, DOCX…) instead of an emoji
  const fileExt = (n) => ((/\.([a-z0-9]{1,5})$/i.exec(n) || [])[1] || 'FILE').toUpperCase();

  // file âm thanh (vd mp3 đọc tài liệu): nghe ngay trong khung chat; file chỉ được nạp khi bấm Nghe (không làm chậm đoạn chat dài)
  const AUDIO_FILE = /\.(mp3|m4a|wav|ogg|oga|opus|aac|flac)$/i;
  const AUDIO_TYPE = { mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', wav: 'audio/wav', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', flac: 'audio/flac' };
  function audioCard(f) {
    const { el } = U;
    const card = el('div', { class: 'mfile audio' });
    const meta = el('div', { class: 'fmeta' }, el('b', { text: f.name, title: f.path }),
      el('span', {}, el('button', { class: 'linkbtn small', text: 'Mở', onclick: () => window.vp.chat.openFile(f.path) }), ' · ', el('button', { class: 'linkbtn small', text: 'Mở thư mục', onclick: () => window.vp.chat.showFile(f.path) })));
    const play = el('button', { class: 'btn mini aplay', text: '▶ Nghe', title: 'Nghe ngay trong app', onclick: async () => {
      play.disabled = true; play.textContent = 'Đang mở…';
      try {
        const bytes = await window.vp.chat.audioBytes(f.path);
        const ext = (/\.([a-z0-9]+)$/i.exec(f.name) || [])[1] || 'mp3';
        const url = URL.createObjectURL(new Blob([bytes], { type: AUDIO_TYPE[ext.toLowerCase()] || 'audio/mpeg' }));
        const audio = el('audio', { class: 'aplayer', controls: true, preload: 'auto' });
        audio.src = url;
        play.replaceWith(audio);
        audio.play().catch(() => {});
      } catch (err) { play.disabled = false; play.textContent = '▶ Nghe'; U.toast(U.cleanErr(err), true); }
    } });
    card.append(el('div', { class: 'arow' }, el('span', { class: 'fic', text: fileExt(f.name) }), meta), play);
    return card;
  }

  // ================= hỏi quyền (Codex xin phép) =================
  function askEl(b, m) {
    const { el } = U;
    const live = !b.answer && m.status === 'running';
    const vals = {};
    const fields = (b.fields || []).map((f) => {
      vals[f.name] = f.value ?? '';
      let input;
      if (f.type === 'choice') {
        input = el('div', { class: 'aopts' }, f.options.map((o) => el('button', {
          class: 'aopt', title: o.hint || '', disabled: !live,
          onclick: (e) => { vals[f.name] = o.value; e.currentTarget.parentNode.querySelectorAll('.aopt').forEach((n) => n.classList.toggle('on', n === e.currentTarget)); },
        }, o.label)), f.other ? el('input', { class: 'ain', placeholder: 'Ý khác…', disabled: !live, oninput: (e) => { vals[f.name] = e.target.value; } }) : null);
      } else if (f.type === 'bool') {
        input = el('label', { class: 'achk' }, el('input', { type: 'checkbox', disabled: !live, onchange: (e) => { vals[f.name] = e.target.checked; } }), f.hint || 'Đồng ý');
      } else {
        input = el('input', { class: 'ain', type: f.secret ? 'password' : f.type === 'number' ? 'number' : 'text', value: String(f.value || ''), placeholder: f.hint || '', disabled: !live, oninput: (e) => { vals[f.name] = e.target.value; } });
      }
      return el('div', { class: 'afield' }, el('b', { text: f.label }), f.hint && f.type !== 'bool' && f.type !== 'text' ? el('small', { text: f.hint }) : null, input);
    });
    const answer = async (o) => {
      if (o.open) window.vp.openUrl(o.open);
      try { await window.vp.chat.answer(C.cur.id, b.id, o.id, vals); } catch (e) { U.toast(U.cleanErr(e), true); }
    };
    return el('div', { class: 'cask' + (live ? ' live' : '') + (b.answer ? ' done' : '') },
      el('div', { class: 'ahead' }, el('span', { class: 'aic', text: b.icon || '🔐' }), el('div', {}, el('b', { text: b.title }), b.text ? el('small', { text: b.text }) : null)),
      b.detail ? el('pre', { class: 'adetail', text: String(b.detail).slice(0, 1200) }) : null,
      ...fields,
      b.answer ? el('div', { class: 'aans', text: b.answer })
        : live ? el('div', { class: 'abtns' }, b.options.map((o) => el('button', { class: 'btn ' + (o.style === 'primary' ? 'primary' : o.style === 'ghost' ? 'ghost' : ''), title: o.title || '', onclick: () => answer(o) }, o.label)))
          : el('div', { class: 'aans', text: 'Đã hết hạn' }));
  }

  // ================= 🧰 Công cụ: Computer Use, trình duyệt SIMI, plugin =================
  const ST_TEXT = { runtimeMissing: ['bad', 'Thiếu runtime'], unsupported: ['wait', 'Chưa hỗ trợ'], connected: ['ok', 'Sẵn sàng'], ready: ['ok', 'Sẵn sàng'], starting: ['wait', 'Đang khởi động…'], notStarted: ['ok', 'Đã cài – bật khi dùng'], failed: ['bad', 'Lỗi'], disabled: ['bad', 'Đang tắt'], authenticationRequired: ['wait', 'Cần đăng nhập'], notInstalled: ['bad', 'Chưa cài'], cancelled: ['bad', 'Đã hủy'] };
  async function openTools(anchor) {
    const { el } = U;
    document.querySelectorAll('.tools-pop').forEach((n) => n.remove());
    const pop = el('div', { class: 'tools-pop' }, el('div', { class: 'sph', text: 'Công cụ cho đoạn chat' }), el('div', { class: 'tp-load' }, el('span', { class: 'spin' }), ' Đang kiểm tra Computer Use, trình duyệt, plugin…'));
    document.body.append(pop);
    const place = () => { const r = anchor.getBoundingClientRect(); pop.style.left = Math.max(8, Math.min(r.left, innerWidth - pop.offsetWidth - 8)) + 'px'; pop.style.top = Math.max(8, r.top - pop.offsetHeight - 8) + 'px'; };
    place();
    const off = (e) => { if (!pop.contains(e.target) && e.target !== anchor) { pop.remove(); document.removeEventListener('mousedown', off, true); } };
    setTimeout(() => document.addEventListener('mousedown', off, true), 0);
    const [info, pc] = await Promise.all([
      window.vp.chat.tools().catch((e) => ({ error: U.cleanErr(e), plugins: [], mcp: [] })),
      window.vp.computer.check().catch(() => null),
    ]);
    C.tools = info;
    const badge = (st) => { const [k, t] = ST_TEXT[st] || ['wait', st || '—']; return el('span', { class: 'tp-st ' + k, text: t }); };
    const tryIt = (text) => { pop.remove(); const ta = $('#chInput'); ta.value = text; ta.focus(); onInput(); };
    // công cụ điều khiển máy của Văn Phòng AI – dùng được với mọi app, kể cả trình duyệt
    const pcRow = pc ? el('div', { class: 'tp-card main' },
      el('div', { class: 'tp-h' }, el('span', { class: 'tp-ic', text: '🖱️' }), el('div', {}, el('b', { text: 'Computer Use · Điều khiển máy tính' }),
        el('small', { text: 'AI nhìn màn hình rồi tự bấm, gõ, cuộn, kéo thả, mở app – mọi app kể cả Chrome. Lần đầu mỗi đoạn chat sẽ hỏi bạn cho phép; app tự thu nhỏ khi AI đang làm, xong hiện lại.' })),
        badge(!pc.enabled ? 'disabled' : pc.ok ? 'ready' : 'authenticationRequired')),
      pc.issues && pc.issues.length ? el('div', { class: 'tp-err', text: pc.issues.join(' · ') }) : null,
      el('div', { class: 'tp-act' },
        pc.enabled && !pc.ok && pc.platform === 'darwin' ? el('button', { class: 'btn primary mini', onclick: async () => { await window.vp.computer.grant(); U.toast('Bật VanPhongAI trong danh sách rồi mở lại app'); } }, '🔐 Cấp quyền cho Mac') : null,
        pc.enabled ? el('button', { class: 'btn mini', onclick: () => { C.mentions = [{ kind: 'tool', id: 'vp_computer', name: 'Máy tính', icon: '🖱️' }]; tryIt('@Máy tính mở Notepad (hoặc TextEdit trên Mac) rồi gõ "Xin chào từ Văn Phòng AI"'); } }, '▶ Dùng thử')
          : el('small', { class: 'dim', text: 'Đang tắt – bật lại trong Cài đặt.' }))) : null;
    const cu = info.computerUse;
    const setupResult = el('div', { class: 'dim small', role: 'status', 'aria-live': 'polite' });
    const cuRow = el('div', { class: 'tp-card' },
      el('div', { class: 'tp-h' }, el('span', { class: 'tp-ic', text: '🖥️' }), el('div', {}, el('b', { text: 'Computer Use của ChatGPT (plugin)' }), el('small', { text: 'Plugin OpenAI nguyên bản: chọn cửa sổ, đọc giao diện và thao tác bằng runtime @oai/sky trên Windows. App ưu tiên plugin khi runtime đã nạp; không cần gọi model trực tiếp ngoài Gateway.' })), badge(cu ? (cu.installed ? cu.status : 'notInstalled') : 'notInstalled')),
      cu && cu.note ? el('div', { class: 'tp-err', text: cu.note }) : null,
      cu && cu.error ? el('div', { class: 'tp-err', text: cu.error }) : null,
      el('div', { class: 'tp-act' },
        cu && cu.native ? el('button', { class: 'btn primary mini', onclick: async (e) => {
          const b = e.currentTarget; b.disabled = true; b.textContent = 'Đang kiểm tra…';
          try { const r = await window.vp.chat.checkComputerUse(); U.toast('Plugin OpenAI hoạt động · ' + r.appCount + ' ứng dụng (chỉ đọc, không thao tác)'); }
          catch (er) { U.toast('Kiểm tra chưa đạt: ' + U.cleanErr(er), true); }
          finally { b.disabled = false; b.textContent = 'Kiểm tra runtime OpenAI'; }
        } }, 'Kiểm tra runtime OpenAI') : null,
        !cu || !cu.native ? el('button', { class: 'btn primary mini', onclick: async (e) => {
          const b = e.currentTarget; b.disabled = true; b.textContent = 'Đang kiểm tra và cài bổ sung…';
          setupResult.textContent = 'Đang kiểm tra plugin. Có thể cần vài phút; không đóng app trong lúc cài.';
          try {
            const r = await window.vp.chat.setupComputerUse();
            setupResult.textContent = r.message + (r.detail ? ' Chi tiết: ' + r.detail : '');
            U.toast(r.ok ? 'Computer Use OpenAI đã kiểm tra thành công' : 'Cần hoàn tất thiết lập Computer Use', !r.ok);
            if (r.ok) { pop.remove(); await openTools(anchor); }
          } catch (er) { setupResult.textContent = 'Chưa hoàn tất: ' + U.cleanErr(er); }
          finally { b.disabled = false; b.textContent = 'Cài bổ sung Computer Use'; place(); }
        } }, 'Cài bổ sung Computer Use') : null,
        el('button', { class: 'btn mini', onclick: () => window.vp.openUrl('https://learn.chatgpt.com/docs/computer-use') }, 'Hướng dẫn cài OpenAI'),
        cu && cu.usable ? el('button', { class: 'btn mini', onclick: () => { C.mentions = [{ kind: 'plugin', id: cu.id, name: 'Computer Use (ChatGPT)', icon: '🖥️' }]; tryIt('@Computer Use (ChatGPT) '); } }, '▶ Dùng thử') : null,
        !cu ? el('small', { class: 'dim', text: 'Chưa phát hiện plugin OpenAI. Bấm Cài bổ sung để kiểm tra và thiết lập.' }) : null), setupResult);
    const br = info.browser || {};
    const brRow = el('div', { class: 'tp-card' },
      el('div', { class: 'tp-h' }, el('span', { class: 'tp-ic', text: '🧭' }), el('div', {}, el('b', { text: 'Trình duyệt SIMI' }), el('small', { text: 'Đọc trang cần đăng nhập (Shopee, Lazada, Facebook, SharePoint…) bằng Chrome riêng của SIMI – đăng nhập 1 lần, lần sau tự nhớ.' })), badge(br.status)),
      br.error ? el('div', { class: 'tp-err', text: br.error }) : null,
      el('div', { class: 'tp-act' },
        br.configured ? el('button', { class: 'btn mini', onclick: async (e) => {
          const b = e.currentTarget; b.disabled = true;
          try { await window.vp.chat.openBrowser(''); U.toast('Đã mở Chrome SIMI – đăng nhập các trang cần dùng rồi quay lại chat'); } catch (er) { U.toast('Không mở được: ' + U.cleanErr(er), true); }
          b.disabled = false;
        } }, '🔑 Mở để đăng nhập') : el('small', { class: 'dim', text: 'Chưa cài – bấm Cập nhật SIMI để cài trình duyệt SIMI.' }),
        br.configured ? el('button', { class: 'btn mini', onclick: () => tryIt(C.skills.some((s) => s.name === 'simi-trinh-duyet') ? '$simi-trinh-duyet Đọc trang ' : 'Dùng trình duyệt SIMI đọc trang ') }, '▶ Dùng thử') : null));
    const wbRow = window.VPBrowser ? el('div', { class: 'tp-card main' },
      el('div', { class: 'tp-h' }, el('span', { class: 'tp-ic', text: '🌐' }), el('div', {}, el('b', { text: info.builtin ? 'Trình duyệt SIMI (cạnh chat)' : 'Trình duyệt cạnh chat' }),
        el('small', { text: 'Trang web hiện ngay bên phải – AI dùng khung này cho mọi việc trên web: đọc link, Shopee, Facebook, SharePoint, điền form, đăng bài; không mở Chrome riêng nữa. Bạn xem trực tiếp, đăng nhập 1 lần trong khung, lần sau tự nhớ.' })), badge('ready')),
      el('div', { class: 'tp-act' },
        el('button', { class: 'btn mini', onclick: () => { pop.remove(); window.VPBrowser.toggle(true); } }, '🌐 Mở khung'),
        el('button', { class: 'btn mini', title: 'Mở Canva trong khung trình duyệt – đăng nhập 1 lần, AI thiết kế giúp', onclick: () => { pop.remove(); window.VPBrowser.go('https://www.canva.com/'); } }, '🎨 Canva'),
        el('button', { class: 'btn mini', onclick: () => { C.mentions = [{ kind: 'tool', id: 'vp_browser', name: 'Trình duyệt', icon: '🌐' }]; tryIt('@Trình duyệt mở google.com tìm "giá vàng hôm nay" rồi tóm tắt 3 dòng'); } }, '▶ Dùng thử')),
      aiModeRow()) : null;
    // AI làm việc trên web bằng khung cạnh chat hay Chrome SIMI. Google không cho đăng nhập tài khoản Google trong khung
    // (chặn mọi trình duyệt gắn trong app) → trang cần tài khoản Google (Canva đăng nhập bằng Google, Gemini, Drive…) dùng Chrome SIMI.
    function aiModeRow() {
      const chrome = info.aiBrowser === 'chrome';
      const set = async (mode) => {
        try { await window.vp.browser.aiMode(mode); U.toast(mode === 'chrome' ? 'AI dùng Chrome SIMI cho việc trên web (từ lượt chat sau)' : 'AI dùng lại khung cạnh chat (từ lượt chat sau)'); pop.remove(); openTools(anchor); } catch (er) { U.toast(U.cleanErr(er), true); }
      };
      return el('div', { class: 'tp-mode' },
        el('small', { class: 'dim', text: chrome ? 'Đang để AI dùng Chrome SIMI (đăng nhập Google được).' : 'Trang cần đăng nhập Google? Google chặn đăng nhập trong khung này – để AI dùng Chrome SIMI.' }),
        el('button', { class: 'btn mini' + (chrome ? ' primary' : ''), title: 'AI làm việc trên web bằng Chrome SIMI riêng – giữ đăng nhập Google', onclick: () => set(chrome ? 'pane' : 'chrome') }, chrome ? '🌐 Dùng lại khung cạnh chat' : '🧭 AI dùng Chrome SIMI'));
    }
    const others = (info.plugins || []).filter((p) => p.installed && p.name !== 'computer-use');
    const plRow = others.length ? el('div', { class: 'tp-list' }, el('small', { class: 'dim', text: 'Plugin đã cài: ' }), ...others.map((p) => el('span', { class: 'tp-chip', title: p.description, text: p.title }))) : null;
    const eng = info.engine || {};
    // 🔌 kết nối người dùng thêm (GitHub, MCP tuỳ chỉnh) – trạng thái lấy từ danh sách MCP của Codex
    const conns = await window.vp.conn.list().catch(() => []);
    const cnRow = el('div', { class: 'tp-card' },
      el('div', { class: 'tp-h' }, el('span', { class: 'tp-ic', text: '🔌' }), el('div', {}, el('b', { text: 'Kết nối' }),
        el('small', { text: conns.length ? 'AI dùng được trong mọi đoạn chat (gọi bằng tên, ví dụ "xem issue mới trên GitHub repo …").' : 'Nối AI với GitHub hoặc máy chủ MCP khác để AI đọc / tạo issue, pull request…' })),
        badge(conns.some((c) => c.enabled) ? 'ready' : 'notInstalled')),
      conns.length ? el('div', { class: 'tp-list' }, ...conns.map((c) => {
        const live = (info.mcp || []).find((m) => m.name === c.id);
        return el('span', { class: 'tp-chip' + (c.enabled ? '' : ' off'), title: live && live.error ? live.error : (c.url || c.command || ''), text: `${c.icon} ${c.name}${!c.enabled ? ' · tắt' : live && live.tools ? ' · ' + live.tools + ' công cụ' : ''}` });
      })) : null,
      el('div', { class: 'tp-act' }, el('button', { class: 'btn mini' + (conns.length ? '' : ' primary'), onclick: () => { pop.remove(); openConnectors(conns.length ? null : 'github'); } }, conns.length ? '⚙️ Quản lý kết nối' : '🐙 Kết nối GitHub')));
    pop.replaceChildren(...[el('div', { class: 'sph', text: 'Công cụ cho đoạn chat' }), wbRow, pcRow, cnRow, info.builtin && wbRow ? null : brRow, cuRow, plRow,
      info.error ? el('div', { class: 'tp-err', text: info.error }) : null,
      el('div', { class: 'tp-foot' },
        el('small', { class: 'dim', title: eng.cmd || '', text: eng.desktop ? '⚙️ Đang dùng Codex của ChatGPT Work' : '⚙️ Đang dùng Codex CLI' }),
        el('button', { class: 'linkbtn small', onclick: () => { pop.remove(); openConnectors(); } }, '🔌 Kết nối (GitHub, MCP)'),
        el('button', { class: 'linkbtn small', onclick: () => { pop.remove(); openSkillManager(); } }, '📚 Quản lý skill'),
        el('button', { class: 'linkbtn small', onclick: () => { pop.remove(); runSimiUpdate(); } }, '🔄 Cập nhật SIMI'))].filter(Boolean));
    place();
  }

  // ================= ⏰ Tác vụ đã lên lịch =================
  const S2 = { open: false, render: () => {} }; // trạng thái bảng đang mở (để sự kiện từ main vẽ lại)
  const KIND_OPTS = [['daily', 'Mỗi ngày'], ['weekdays', 'Thứ 2 – Thứ 6'], ['weekly', 'Mỗi tuần'], ['monthly', 'Mỗi tháng'], ['hourly', 'Mỗi N giờ'], ['once', 'Một lần']];
  const DOWS = [[1, 'T2'], [2, 'T3'], [3, 'T4'], [4, 'T5'], [5, 'T6'], [6, 'T7'], [0, 'CN']];
  const SCHED_IDEAS = [
    { name: 'Tin AI buổi sáng', prompt: 'Tìm 5 tin công nghệ & AI nổi bật nhất trong 24 giờ qua, mỗi tin 2 câu tóm tắt kèm link nguồn. Trả lời bằng tiếng Việt.', when: { kind: 'weekdays', time: '08:00' } },
    { name: 'Tổng kết GitHub tuần', prompt: 'Dùng kết nối GitHub: liệt kê issue và pull request mới / còn mở trong tuần qua ở các repo của tôi, nhóm theo repo, ghi việc cần xử lý trước.', when: { kind: 'weekly', time: '08:30', days: [1] } },
    { name: 'Nhắc báo cáo cuối tháng', prompt: 'Soạn khung báo cáo tháng này cho phòng: mục tiêu, kết quả chính, vấn đề, kế hoạch tháng sau. Lưu thành file Word.', when: { kind: 'monthly', time: '09:00', day: 28 } },
  ];
  const fmtTime = (ms) => { if (!ms) return '—'; const d = new Date(ms); const p = (n) => String(n).padStart(2, '0'); const today = new Date().toDateString() === d.toDateString(); return `${today ? 'Hôm nay' : `${p(d.getDate())}/${p(d.getMonth() + 1)}`} ${p(d.getHours())}:${p(d.getMinutes())}`; };
  async function refreshSchedBadge() {
    const n = $('#chSchedN'); if (!n) return;
    const r = await window.vp.sched.list().catch(() => null); if (!r) return;
    const on = r.tasks.filter((t) => t.enabled).length;
    n.textContent = String(on); n.classList.toggle('hidden', !on);
  }

  async function openSchedules(editId = null, prefill = null) {
    const { el } = U;
    const body = el('div', { class: 'sch' });
    const V = prefill ? { edit: 'new', form: prefill } : { edit: editId, form: null };
    const put = (...k) => body.replaceChildren(...k.filter(Boolean));

    function card(t) {
      const lr = t.lastRun;
      const sw = el('label', { class: 'sch-sw', title: t.enabled ? 'Đang bật – bấm để tạm dừng' : 'Đang tắt – bấm để bật' },
        el('input', { type: 'checkbox', checked: t.enabled, onchange: async (e) => { try { await window.vp.sched.toggle(t.id, e.target.checked); } catch (er) { e.target.checked = !e.target.checked; U.toast(U.cleanErr(er), true); } } }), el('i'));
      return el('div', { class: 'sch-card' + (t.enabled ? '' : ' off') + (t.running ? ' busy' : '') },
        el('div', { class: 'sch-top' }, el('b', { text: t.name }), sw),
        el('div', { class: 'sch-when' }, el('span', { text: '🕘 ' + t.label }), t.enabled && t.nextRun ? el('span', { class: 'dim', text: ' · lần tới ' + fmtTime(t.nextRun) }) : null),
        el('p', { class: 'sch-prompt', text: t.prompt }),
        el('div', { class: 'sch-foot' },
          t.running ? el('span', { class: 'sch-st run' }, el('span', { class: 'spin' }), ' Đang chạy…')
            : t.queued ? el('span', { class: 'sch-st run', text: '⏳ Đang chờ lượt' })
              : lr ? el('span', { class: 'sch-st ' + (lr.ok ? 'ok' : 'bad'), title: lr.error || '', text: `${lr.ok ? '✓' : '⚠'} ${fmtTime(lr.at)}${lr.catchUp ? ' (chạy bù)' : ''}${lr.ok ? '' : ' · ' + lr.error.slice(0, 60)}` })
                : el('span', { class: 'sch-st dim', text: 'Chưa chạy lần nào' }),
          el('span', { class: 'grow' }),
          lr && lr.threadId ? el('button', { class: 'btn mini', onclick: () => { U.closeModal(); openThread(lr.threadId); } }, '💬 Xem kết quả') : null,
          el('button', { class: 'btn mini', disabled: t.running || t.queued, onclick: async () => { try { await window.vp.sched.run(t.id); U.toast(`⏰ Đang chạy "${t.name}"`); } catch (er) { U.toast(U.cleanErr(er), true); } } }, '▶ Chạy ngay'),
          el('button', { class: 'btn mini', onclick: () => { V.edit = t.id; V.form = { ...t, when: { ...t.when } }; render(); } }, '✏️ Sửa'),
          el('button', { class: 'btn mini danger', title: 'Xoá tác vụ', onclick: async (ev) => {
            const b = ev.currentTarget;
            if (!b.classList.contains('armed')) { b.classList.add('armed'); b.textContent = 'Xoá thật?'; setTimeout(() => { b.classList.remove('armed'); b.textContent = '🗑'; }, 3000); return; }
            await window.vp.sched.remove(t.id); U.toast('Đã xoá tác vụ');
          } }, '🗑')));
    }

    function form() {
      const isNew = !V.edit || V.edit === 'new';
      const f = V.form || (V.form = { name: '', prompt: '', when: { kind: 'daily', time: '08:00', days: [1] }, model: '', agentId: null, thread: 'new', sandbox: 'workspace-write', notify: true });
      const w = f.when;
      const name = el('input', { value: f.name, placeholder: 'Ví dụ: Tin AI buổi sáng', oninput: (e) => { f.name = e.target.value; } });
      const prompt = el('textarea', { rows: 5, placeholder: 'Việc AI cần làm mỗi lần chạy – viết như nhắn trong ô chat. Có thể gọi skill ($tên-skill) hoặc kết nối (GitHub…).', oninput: (e) => { f.prompt = e.target.value; } });
      prompt.value = f.prompt;
      const kind = el('select', { onchange: (e) => { w.kind = e.target.value; if (w.kind === 'once' && !w.date) w.date = new Date(Date.now() + 864e5).toISOString().slice(0, 10); render(); } }, KIND_OPTS.map(([v, l]) => el('option', { value: v, text: l, selected: w.kind === v })));
      const time = el('input', { type: 'time', value: w.time || '08:00', onchange: (e) => { w.time = e.target.value; } });
      const extra = w.kind === 'weekly' ? el('div', { class: 'sch-days' }, DOWS.map(([d, l]) => el('button', { type: 'button', class: 'sch-day' + ((w.days || []).includes(d) ? ' on' : ''), onclick: (e) => { const set = new Set(w.days || []); if (set.has(d)) set.delete(d); else set.add(d); w.days = [...set]; e.currentTarget.classList.toggle('on'); } }, l)))
        : w.kind === 'monthly' ? el('label', { class: 'sch-inline' }, 'Ngày ', el('input', { type: 'number', min: 1, max: 31, value: w.day || 1, onchange: (e) => { w.day = +e.target.value; } }), ' hằng tháng')
          : w.kind === 'hourly' ? el('label', { class: 'sch-inline' }, 'Cứ ', el('input', { type: 'number', min: 1, max: 24, value: w.every || 1, onchange: (e) => { w.every = +e.target.value; } }), ' giờ một lần')
            : w.kind === 'once' ? el('input', { type: 'date', value: w.date || '', onchange: (e) => { w.date = e.target.value; } }) : null;
      const modelSel = $('#chModel').cloneNode(true); modelSel.removeAttribute('id'); modelSel.className = '';
      [...modelSel.options].forEach((o) => { if (o.value.startsWith(CUSTOM) || o.value.startsWith(PREFS)) o.remove(); });
      modelSel.value = f.model || ''; modelSel.onchange = (e) => { f.model = e.target.value; };
      const who = el('select', { onchange: (e) => { f.agentId = e.target.value || null; } }, el('option', { value: '', text: '— Không chỉ định —' }), ...agents().map((a) => el('option', { value: a.id, text: `${a.name} · ${a.title}`, selected: f.agentId === a.id })));
      const thread = el('select', { onchange: (e) => { f.thread = e.target.value; } }, el('option', { value: 'new', text: 'Mỗi lần một đoạn chat mới', selected: f.thread !== 'same' }), el('option', { value: 'same', text: 'Nối tiếp vào cùng 1 đoạn chat', selected: f.thread === 'same' }));
      const sandbox = el('select', { onchange: (e) => { f.sandbox = e.target.value; } }, SANDBOX.map(([v, l, d]) => el('option', { value: v, text: l, title: d, selected: (f.sandbox || 'workspace-write') === v })));
      // thư mục làm việc: tác vụ chạy trong dự án nào (đọc / sửa file ở đó)
      const projList = [...projects()]; if (f.project && !projList.some((p) => p.dir === f.project)) projList.push({ name: projName(f.project), dir: f.project });
      const proj = el('select', { onchange: (e) => { f.project = e.target.value; } }, el('option', { value: '', text: '— Thư mục chat mặc định —', selected: !f.project }), ...projList.map((p) => el('option', { value: p.dir, text: '📁 ' + p.name, title: p.dir, selected: f.project === p.dir })));
      const notifyCb = el('input', { type: 'checkbox', checked: f.notify !== false, onchange: (e) => { f.notify = e.target.checked; } });
      const err = el('div', { class: 'tp-err', hidden: true });
      const save = el('button', { class: 'btn primary', onclick: async () => {
        err.hidden = true; save.disabled = true;
        try { await window.vp.sched.save({ ...f, id: isNew ? undefined : V.edit }); U.toast(isNew ? '⏰ Đã lên lịch – app sẽ tự chạy đúng giờ' : 'Đã lưu tác vụ'); V.edit = null; V.form = null; render(); }
        catch (er) { err.textContent = U.cleanErr(er); err.hidden = false; } finally { save.disabled = false; }
      } }, isNew ? '⏰ Lên lịch' : '💾 Lưu thay đổi');
      return el('div', { class: 'sch-form' },
        isNew ? el('div', { class: 'sch-ideas' }, el('small', { class: 'dim', text: 'Gợi ý: ' }), ...SCHED_IDEAS.map((x) => el('button', { type: 'button', class: 'tp-chip', onclick: () => { V.form = { ...f, ...x, when: { ...x.when } }; render(); } }, x.name))) : null,
        el('div', { class: 'field' }, el('label', { text: 'Tên tác vụ' }), name),
        el('div', { class: 'field' }, el('label', { text: 'Việc cần làm' }), prompt),
        el('div', { class: 'field' }, el('label', { text: 'Lịch chạy' }), el('div', { class: 'sch-row' }, kind, w.kind !== 'hourly' ? time : el('label', { class: 'sch-inline' }, 'vào phút ', el('input', { type: 'number', min: 0, max: 59, value: +(w.time || '08:00').split(':')[1], onchange: (e) => { w.time = '00:' + String(Math.max(0, Math.min(59, +e.target.value))).padStart(2, '0'); } })), extra)),
        el('div', { class: 'sch-grid' },
          el('div', { class: 'field' }, el('label', { text: 'Model' }), modelSel),
          el('div', { class: 'field' }, el('label', { text: 'Nhân sự phụ trách' }), who),
          el('div', { class: 'field' }, el('label', { text: 'Kết quả' }), thread),
          el('div', { class: 'field' }, el('label', { text: 'Quyền trên máy' }), sandbox),
          el('div', { class: 'field' }, el('label', { text: 'Thư mục làm việc' }), proj)),
        el('label', { class: 'sch-check' }, notifyCb, ' Báo cho tôi khi xong (thông báo của hệ điều hành)'),
        el('small', { class: 'dim', text: 'Khi chạy theo lịch không có ai bấm "Cho phép": việc cần sửa file ngoài dự án hoặc gọi công cụ cần hỏi quyền có thể bị dừng – chọn quyền phù hợp hoặc bật "tự cho phép" cho kết nối.' }),
        err, el('div', { class: 'skm-cta' }, save, el('button', { class: 'btn ghost', onclick: () => { V.edit = null; V.form = null; render(); } }, 'Huỷ')));
    }

    async function render() {
      const r = await window.vp.sched.list().catch((e) => ({ tasks: [], runs: [], error: U.cleanErr(e) }));
      if (V.edit === 'new' || (V.edit && V.form)) { put(el('div', { class: 'skm-h' }, el('b', { text: V.edit === 'new' ? '＋ Tác vụ mới' : '✏️ Sửa tác vụ' })), form()); return; }
      const prefs = el('div', { class: 'sch-prefs' },
        el('label', { class: 'sch-check' }, el('input', { type: 'checkbox', checked: r.background, onchange: (e) => window.vp.sched.prefs({ background: e.target.checked }) }), ' Chạy nền khi đóng cửa sổ (ẩn xuống khay hệ thống) để tác vụ chạy đúng giờ'),
        el('label', { class: 'sch-check' }, el('input', { type: 'checkbox', checked: r.openAtLogin, onchange: (e) => window.vp.sched.prefs({ openAtLogin: e.target.checked }) }), ' Tự mở cùng máy (chạy nền, không bật cửa sổ)'));
      put(
        el('div', { class: 'skm-h' }, el('b', { text: `Tác vụ đã lên lịch (${r.tasks.length})` }), el('small', { text: 'App tự gửi yêu cầu cho AI theo giờ – kết quả nằm trong tab Chat. App cần đang mở hoặc chạy nền; lượt lỡ khi tắt máy được chạy bù khi mở lại (trong 12 giờ).' })),
        r.tasks.length ? el('div', { class: 'sch-list' }, r.tasks.map(card))
          : el('div', { class: 'skm-empty' }, el('p', { text: 'Chưa có tác vụ nào. Ví dụ: mỗi sáng 8 giờ tóm tắt tin AI, thứ Hai tổng kết issue GitHub, ngày 28 soạn khung báo cáo tháng.' })),
        el('div', { class: 'skm-cta' }, el('button', { class: 'btn primary', onclick: () => { V.edit = 'new'; V.form = null; render(); } }, '＋ Tạo tác vụ')),
        prefs,
        r.runs.length ? el('details', { class: 'skm-more' }, el('summary', { text: `Lịch sử chạy (${r.runs.length})` }),
          el('div', { class: 'sch-runs' }, r.runs.slice(0, 20).map((x) => el('div', { class: 'sch-run' },
            el('span', { class: x.ok ? 'ok' : 'bad', text: x.ok ? '✓' : '⚠' }), el('span', { text: fmtTime(x.at) }), el('b', { text: x.name }),
            el('span', { class: 'dim', text: `${Math.round(x.ms / 1000)}s${x.catchUp ? ' · chạy bù' : ''}${x.error ? ' · ' + x.error.slice(0, 80) : ''}` }),
            x.threadId ? el('button', { class: 'linkbtn small', onclick: () => { U.closeModal(); openThread(x.threadId); } }, 'Xem') : null)))) : null);
    }
    S2.open = true; S2.render = () => { if ($('#modal') && !$('#modal').classList.contains('hidden') && body.isConnected) { if (!V.form) render(); } else S2.open = false; };
    if (C.view !== 'chat') setView('chat');
    if (!C.models.length) await loadMeta();
    U.openModal('⏰ Tác vụ đã lên lịch', body, [el('button', { class: 'btn primary', text: 'Xong', onclick: U.closeModal })], 'wide');
    render();
  }

  // ⏰ lên lịch lại một yêu cầu đã gửi: mở sẵn form tác vụ với nội dung, model, nhân sự, thư mục của đoạn chat
  function scheduleFrom(t, text) {
    const firstUser = (t && t.messages || []).find((m) => m.role === 'user' && m.text);
    const prompt = String(text || (firstUser && firstUser.text) || '').trim();
    if (!prompt) { U.toast('Đoạn chat chưa có yêu cầu nào để lên lịch', true); return; }
    const name = String((t && t.title) || prompt.split('\n')[0]).replace(/^⏰\s*/, '').replace(/\s·\s\d\d\/\d\d.*$/, '').trim().slice(0, 60);
    openSchedules(null, {
      name, prompt, when: { kind: 'weekly', time: '08:00', days: [1] },
      model: (t && t.model && !String(t.model).startsWith(CUSTOM) && !String(t.model).startsWith(PREFS)) ? t.model : '',
      agentId: (t && t.agentId) || null, project: (t && t.project) || '',
      thread: 'new', sandbox: (t && t.sandbox) || 'workspace-write', notify: true,
    });
  }

  // ================= 🔌 Kết nối (MCP): GitHub + MCP tuỳ chỉnh =================
  async function openConnectors(start = null) {
    const { el } = U;
    const body = el('div', { class: 'sch' });
    const presets = await window.vp.conn.presets().catch(() => ({}));
    const V = { form: null };
    const put = (...k) => body.replaceChildren(...k.filter(Boolean));
    const newForm = (preset) => ({ preset: preset || '', name: preset ? presets[preset].name : '', kind: preset ? presets[preset].kind : 'http', url: '', command: '', args: '', extra: '', tokenEnv: '', enabled: true, autoApprove: false });

    function form() {
      const f = V.form; const p = presets[f.preset] || null;
      const token = el('input', { type: 'password', placeholder: f.id && f.hasToken ? '•••••••• (đã lưu – để trống nếu không đổi)' : (p ? 'Dán token vào đây' : 'Token / API key (nếu máy chủ cần)'), autocomplete: 'off' });
      const out = el('div', { class: 'cn-out' });
      const collect = () => ({ ...f, args: f.args });
      const test = el('button', { class: 'btn', onclick: async () => {
        test.disabled = true; out.replaceChildren(el('span', { class: 'spin' }), ' Đang thử kết nối…');
        try {
          const r = await window.vp.conn.test(collect(), token.value);
          out.replaceChildren(r.ok ? el('div', { class: 'skm-ok', text: `✓ Kết nối được · ${r.tools} công cụ${r.names && r.names.length ? ': ' + r.names.join(', ') + (r.tools > r.names.length ? '…' : '') : ''}` }) : el('div', { class: 'tp-err', text: r.error }));
        } catch (er) { out.replaceChildren(el('div', { class: 'tp-err', text: U.cleanErr(er) })); } finally { test.disabled = false; }
      } }, '🔎 Thử kết nối');
      const save = el('button', { class: 'btn primary', onclick: async () => {
        save.disabled = true;
        try {
          if (p && !p.noToken && !p.tokenOptional && !f.id && !token.value.trim()) throw new Error('Chưa dán token');
          await window.vp.conn.save(collect(), token.value); U.toast(`🔌 Đã lưu kết nối ${f.name || p.name} – dùng được ở đoạn chat mới`); V.form = null; render();
        } catch (er) { out.replaceChildren(el('div', { class: 'tp-err', text: U.cleanErr(er) })); } finally { save.disabled = false; }
      } }, '💾 Lưu kết nối');
      const fields = p && p.noToken ? [
        // MCP chạy trên máy, không cần token (Playwright): chỉ cho thêm cờ
        el('div', { class: 'cn-preset' }, el('span', { class: 'tp-ic', text: p.icon }), el('div', {}, el('b', { text: p.name }), el('small', { text: p.desc }))),
        el('div', { class: 'field' }, el('label', { text: 'Tham số thêm' }), el('input', { value: f.extra || '', placeholder: '--headless', oninput: (e) => { f.extra = e.target.value; } }),
          el('small', {}, p.extraHint + ' ', el('button', { class: 'linkbtn small', onclick: () => window.vp.openUrl(p.help) }, 'Tài liệu ↗'))),
        el('small', { class: 'dim', text: 'Lần đầu bấm «Thử kết nối» có thể mất 1–2 phút để tải gói về máy.' }),
      ] : p ? [
        el('div', { class: 'cn-preset' }, el('span', { class: 'tp-ic', text: p.icon }), el('div', {}, el('b', { text: p.name }), el('small', { text: p.desc }))),
        el('div', { class: 'field' }, el('label', { text: p.tokenLabel }), token, el('small', {}, p.tokenHint + ' ', el('button', { class: 'linkbtn small', onclick: () => window.vp.openUrl(p.tokenHelp) }, p.tokenHelpLabel || 'Tạo token trên GitHub ↗'))),
        p.tokenOptional ? el('small', { class: 'dim', text: 'Lần đầu bấm «Thử kết nối» có thể mất 1–2 phút để tải gói về máy. Chrome phải đang mở và đã cài extension.' }) : null,
      ] : [
        el('div', { class: 'field' }, el('label', { text: 'Tên hiển thị' }), el('input', { value: f.name, placeholder: 'Ví dụ: Notion nội bộ', oninput: (e) => { f.name = e.target.value; } })),
        el('div', { class: 'field' }, el('label', { text: 'Kiểu máy chủ MCP' }), el('select', { onchange: (e) => { f.kind = e.target.value; render(); } }, el('option', { value: 'http', text: '🌐 Qua địa chỉ web (HTTP)', selected: f.kind === 'http' }), el('option', { value: 'stdio', text: '💻 Chạy lệnh trên máy (stdio)', selected: f.kind === 'stdio' }))),
        f.kind === 'http'
          ? el('div', { class: 'field' }, el('label', { text: 'Địa chỉ MCP' }), el('input', { value: f.url || '', placeholder: 'https://…/mcp', oninput: (e) => { f.url = e.target.value; } }))
          : el('div', { class: 'sch-grid' },
            el('div', { class: 'field' }, el('label', { text: 'Lệnh' }), el('input', { value: f.command || '', placeholder: 'npx', oninput: (e) => { f.command = e.target.value; } })),
            el('div', { class: 'field' }, el('label', { text: 'Tham số' }), el('input', { value: Array.isArray(f.args) ? f.args.join(' ') : f.args || '', placeholder: '-y @scope/mcp-server', oninput: (e) => { f.args = e.target.value; } })),
            el('div', { class: 'field' }, el('label', { text: 'Tên biến chứa token' }), el('input', { value: f.tokenEnv || '', placeholder: 'API_TOKEN', oninput: (e) => { f.tokenEnv = e.target.value.toUpperCase(); } }))),
        el('div', { class: 'field' }, el('label', { text: f.kind === 'http' ? 'Token (gửi dạng Authorization: Bearer)' : 'Token' }), token),
      ];
      return el('div', { class: 'sch-form' }, ...fields,
        el('label', { class: 'sch-check' }, el('input', { type: 'checkbox', checked: f.autoApprove, onchange: (e) => { f.autoApprove = e.target.checked; } }), ' Tự cho phép công cụ của kết nối này (không hỏi từng lần – cần cho tác vụ đã lên lịch chạy một mình)'),
        out, el('div', { class: 'skm-cta' }, save, test, el('button', { class: 'btn ghost', onclick: () => { V.form = null; render(); } }, 'Huỷ')));
    }

    async function render() {
      if (V.form) { put(el('div', { class: 'skm-h' }, el('b', { text: V.form.id ? '✏️ Sửa kết nối' : '＋ Kết nối mới' })), form()); return; }
      const list = await window.vp.conn.list().catch(() => []);
      const row = (c) => el('div', { class: 'sch-card' + (c.enabled ? '' : ' off') },
        el('div', { class: 'sch-top' }, el('b', {}, `${c.icon} ${c.name} `, el('code', { class: 'dim', text: c.id })),
          el('label', { class: 'sch-sw' }, el('input', { type: 'checkbox', checked: c.enabled, onchange: async (e) => { await window.vp.conn.save({ ...c, enabled: e.target.checked }, ''); render(); } }), el('i'))),
        el('div', { class: 'sch-when' }, el('span', { class: 'dim', text: c.kind === 'http' ? c.url : `${c.command} ${(c.args || []).join(' ')}` }), (presets[c.preset] || {}).noToken ? null : el('span', { text: c.hasToken ? ' · 🔑 đã lưu token' : (presets[c.preset] || {}).tokenOptional ? ' · chưa có mã (mỗi lần kết nối Chrome hỏi duyệt)' : ' · chưa có token' })),
        el('div', { class: 'sch-foot' }, el('span', { class: 'grow' }),
          el('button', { class: 'btn mini', onclick: () => { V.form = { ...c }; render(); } }, '✏️ Sửa'),
          el('button', { class: 'btn mini danger', onclick: async (ev) => {
            const b = ev.currentTarget;
            if (!b.classList.contains('armed')) { b.classList.add('armed'); b.textContent = 'Gỡ thật?'; setTimeout(() => { b.classList.remove('armed'); b.textContent = '🗑'; }, 3000); return; }
            await window.vp.conn.remove(c.id); U.toast('Đã gỡ kết nối và xoá token'); render();
          } }, '🗑')));
      const hasGh = list.some((c) => c.preset === 'github');
      const hasPw = list.some((c) => c.preset === 'playwright');
      const hasCf = list.some((c) => c.preset === 'camofox');
      const hasPwc = list.some((c) => c.preset === 'playwright_chrome');
      put(
        el('div', { class: 'skm-h' }, el('b', { text: `Kết nối (${list.length})` }), el('small', { text: 'Máy chủ MCP cho AI dùng trong mọi đoạn chat – với model SIMI, ChatGPT, Claude, Gemini… Token mã hoá trên máy này, không gửi lên Gateway.' })),
        list.length ? el('div', { class: 'sch-list' }, list.map(row)) : null,
        el('div', { class: 'skm-cta' },
          !hasGh ? el('button', { class: 'btn primary', onclick: () => { V.form = newForm('github'); render(); } }, '🐙 Kết nối GitHub') : null,
          !hasPw && presets.playwright ? el('button', { class: 'btn', title: 'Microsoft Playwright MCP – trình duyệt tự động chạy trên máy', onclick: () => { V.form = newForm('playwright'); render(); } }, '🎭 Thêm Playwright') : null,
          !hasPwc && presets.playwright_chrome ? el('button', { class: 'btn', title: 'Playwright điều khiển các tab Chrome thật đang đăng nhập của anh (qua extension Playwright MCP Bridge)', onclick: () => { V.form = newForm('playwright_chrome'); render(); } }, '🎭 Playwright · Chrome thật') : null,
          !hasCf && presets.camofox ? el('button', { class: 'btn', title: 'Camofox MCP – trình duyệt chống phát hiện, dùng khi Playwright bị chặn', onclick: () => { V.form = newForm('camofox'); render(); } }, '🦊 Thêm Camofox') : null,
          el('button', { class: 'btn', onclick: () => { V.form = newForm(''); render(); } }, '＋ MCP tuỳ chỉnh')));
    }
    if (start) V.form = newForm(start === 'github' ? 'github' : '');
    U.openModal('🔌 Kết nối', body, [el('button', { class: 'btn primary', text: 'Xong', onclick: U.closeModal })], 'wide');
    render();
  }

  // ================= 📚 Quản lý skill: tạo mới, sửa, nhập từ file / thư mục / zip, xoá =================
  const SKILL_TEMPLATE = '## Mục tiêu\nSkill này giúp …\n\n## Các bước\n1. Hỏi lại người dùng nếu thiếu thông tin cần thiết (…)\n2. …\n3. …\n\n## Kết quả\n- Trả lời bằng tiếng Việt, ngắn gọn.\n- Nếu tạo file: lưu vào thư mục làm việc và báo tên file.\n';
  async function openSkillManager(tab = 'mine', edit = null) {
    const { el } = U;
    const S = { tab, edit };
    const put = (node, ...kids) => node.replaceChildren(...kids.filter(Boolean)); // bỏ các mục rỗng (null) thay vì hiện chữ "null"
    const body = el('div', { class: 'skm' });
    const tabs = el('div', { class: 'skm-tabs' });
    const pane = el('div', { class: 'skm-pane' });
    body.append(tabs, pane);
    // chỉ nạp lại danh sách skill (không gọi lại Gateway lấy model)
    const refresh = async () => { const fresh = await window.vp.chat.skills().catch(() => null); if (fresh) { C.skills = fresh; renderStatus(); if (!C.cur) renderMain(); } };
    const go = (t, e = null) => { S.tab = t; S.edit = e; render(); };
    const useSkill = (name) => { U.closeModal(); if (C.view !== 'chat') setView('chat'); insertSkill(name); $('#chInput').focus(); onInput(); };
    const row = (sk, actions) => { const [e, l] = skillUi(sk); return el('div', { class: 'skm-row' }, el('span', { class: 'qe', text: e }), el('div', { class: 'skm-info' }, el('b', {}, l, el('code', { text: ' $' + sk.name })), el('small', { text: sk.description || '' })), el('div', { class: 'skm-act' }, ...actions)); };

    function renderMine() {
      const mine = C.skills.filter((x) => x.mine);
      const others = C.skills.filter((x) => !x.mine);
      const del = (sk) => el('button', { class: 'btn danger mini', title: 'Chuyển vào Thùng rác', onclick: async (ev) => {
        const b = ev.currentTarget;
        if (!b.classList.contains('armed')) { b.classList.add('armed'); b.textContent = 'Xoá thật?'; setTimeout(() => { b.classList.remove('armed'); b.textContent = '🗑'; }, 3000); return; }
        try { await window.vp.skills.remove(sk.name); U.toast(`Đã xoá skill ${sk.name} (vào Thùng rác)`); await refresh(); render(); } catch (er) { U.toast(U.cleanErr(er), true); }
      } }, '🗑');
      put(pane, 
        el('div', { class: 'skm-h' }, el('b', { text: `Skill của bạn (${mine.length})` }), el('small', { text: 'Bạn tự tạo hoặc nhập – sửa, xoá được. Gõ / trong ô chat để gọi.' })),
        mine.length ? el('div', { class: 'skm-list' }, mine.map((sk) => row(sk, [
          el('button', { class: 'btn mini', onclick: () => useSkill(sk.name) }, '▶ Dùng'),
          el('button', { class: 'btn mini', onclick: async () => { try { go('new', await window.vp.skills.read(sk.name)); } catch (er) { U.toast(U.cleanErr(er), true); } } }, '✏️ Sửa'),
          del(sk)])))
          : el('div', { class: 'skm-empty' }, el('p', { text: 'Chưa có skill riêng. Skill là “bí kíp” bạn dạy AI một lần – ví dụ cách viết báo cáo tuần của phòng, mẫu báo giá, quy trình kiểm tra hợp đồng – rồi lần sau chỉ cần gọi tên.' }),
            el('div', { class: 'skm-cta' }, el('button', { class: 'btn primary', onclick: () => go('new') }, '＋ Tạo skill mới'), el('button', { class: 'btn', onclick: () => go('import') }, '📦 Nhập từ file'))),
        others.length ? el('details', { class: 'skm-more' }, el('summary', { text: `Skill SIMI & hệ thống (${others.length}) – có sẵn, cập nhật tự động` }),
          el('div', { class: 'skm-list' }, others.map((sk) => row(sk, [el('button', { class: 'btn mini', onclick: () => useSkill(sk.name) }, '▶ Dùng')])))) : null);
    }

    function renderNew() {
      const e = S.edit;
      const title = el('input', { placeholder: 'Ví dụ: Báo cáo tuần phòng Kinh doanh', value: e ? e.name : '', disabled: !!e });
      const slug = el('code', { class: 'skm-slug' });
      const desc = el('textarea', { rows: 2, placeholder: 'Ví dụ: Viết báo cáo tuần của phòng Kinh doanh theo mẫu công ty. Dùng khi người dùng nhờ làm báo cáo tuần, tổng kết tuần, báo cáo doanh số.' });
      desc.value = e ? e.description : '';
      const guide = el('textarea', { rows: 12, class: 'skm-guide' });
      guide.value = e ? e.body : SKILL_TEMPLATE;
      const nameOf = () => (e ? e.name : slugify(title.value));
      const sync = () => { const n = nameOf(); slug.textContent = n ? '$' + n : ''; slug.classList.toggle('bad', !!n && /^(simi|muse|updatesimi)/.test(n)); };
      title.addEventListener('input', sync); sync();
      const err = el('div', { class: 'tp-err', hidden: true });
      const save = el('button', { class: 'btn primary', onclick: async () => {
        err.hidden = true; save.disabled = true;
        try {
          const name = nameOf();
          if (!name) throw new Error('Chưa đặt tên skill');
          await window.vp.skills.save({ name, description: desc.value, body: guide.value, overwrite: !!e });
          U.toast(e ? `Đã lưu thay đổi skill ${name}` : `Đã tạo skill ${name} – gõ / trong ô chat để dùng`);
          await refresh(); go('mine');
        } catch (er) { err.textContent = U.cleanErr(er); err.hidden = false; } finally { save.disabled = false; }
      } }, e ? '💾 Lưu thay đổi' : '💾 Tạo skill');
      put(pane, 
        el('div', { class: 'field' }, el('label', { text: e ? 'Tên skill' : 'Tên skill' }), el('div', { class: 'skm-name' }, title, slug), el('small', { text: e ? 'Không đổi được tên – muốn đổi thì tạo skill mới.' : 'Tên gọi trong ô chat được tạo tự động (chữ không dấu).' })),
        el('div', { class: 'field' }, el('label', { text: 'Khi nào dùng skill này?' }), desc, el('small', { text: 'Quan trọng nhất: AI đọc dòng này để tự biết lúc nào nên dùng skill. Ghi rõ việc gì + các cách người dùng hay nói.' })),
        el('div', { class: 'field' }, el('label', { text: 'Hướng dẫn cho AI' }), guide, el('small', { text: 'Viết như dặn một nhân viên mới: mục tiêu, các bước, mẫu kết quả. Hỗ trợ Markdown.' + (e && e.files.length ? ` · Skill có thêm ${e.files.length} file đi kèm (giữ nguyên).` : '') })),
        err, el('div', { class: 'skm-cta' }, save, el('button', { class: 'btn ghost', onclick: () => go('mine') }, 'Huỷ')));
      (e ? desc : title).focus();
    }

    function renderImport() {
      const out = el('div', { class: 'skm-result' });
      const run = async (paths, overwrite = false) => {
        if (!paths.length) return;
        put(out, el('div', { class: 'tp-load' }, el('span', { class: 'spin' }), ' Đang nhập skill…'));
        let r; try { r = await window.vp.skills.import(paths, overwrite); } catch (er) { r = { imported: [], conflicts: [], errors: [{ error: U.cleanErr(er) }] }; }
        if (r.imported.length) await refresh();
        put(out, 
          ...r.imported.map((x) => el('div', { class: 'skm-ok' }, `✓ ${x.name}`, el('small', { text: ` · ${x.files} file` + (x.scripts ? ` · có ${x.scripts} script chạy trên máy – chỉ dùng nếu bạn tin nguồn này` : '') }))),
          r.conflicts.length ? el('div', { class: 'skm-warn' }, `Đã có skill trùng tên: ${r.conflicts.join(', ')}. `, el('button', { class: 'btn mini', onclick: () => run(paths, true) }, 'Ghi đè (bản cũ vào Thùng rác)')) : null,
          ...r.errors.map((x) => el('div', { class: 'tp-err', text: `${x.source || ''}${x.name ? ' (' + x.name + ')' : ''}: ${x.error}` })),
          r.imported.length ? el('div', { class: 'skm-cta' }, el('button', { class: 'btn primary', onclick: () => useSkill(r.imported[0].name) }, '▶ Dùng ngay'), el('button', { class: 'btn', onclick: () => go('mine') }, 'Xem danh sách')) : null);
      };
      const drop = el('div', { class: 'skm-drop' }, el('div', { class: 'skm-drop-ic', text: '📦' }), el('b', { text: 'Kéo thả skill vào đây' }),
        el('small', { text: 'Thư mục có SKILL.md, file .zip / .skill (gói skill của Claude, Codex…) hoặc một file SKILL.md' }),
        el('div', { class: 'skm-cta' }, el('button', { class: 'btn', onclick: async () => run(await window.vp.skills.pick('file')) }, '📄 Chọn file…'), el('button', { class: 'btn', onclick: async () => run(await window.vp.skills.pick('folder')) }, '📁 Chọn thư mục…')));
      drop.addEventListener('dragover', (ev) => { ev.preventDefault(); drop.classList.add('over'); });
      drop.addEventListener('dragleave', () => drop.classList.remove('over'));
      drop.addEventListener('drop', (ev) => { ev.preventDefault(); ev.stopPropagation(); drop.classList.remove('over'); run([...ev.dataTransfer.files].map((f) => window.vp.skills.pathOf(f)).filter(Boolean)); });
      put(pane, drop, el('small', { class: 'skm-note', text: '⚠️ Skill có thể kèm script chạy trên máy bạn – chỉ nhập skill từ nguồn tin cậy (đồng nghiệp, nhà cung cấp chính thức).' }), out);
    }

    function render() {
      const t = (id, label) => el('button', { class: 'skm-tab' + (S.tab === id ? ' on' : ''), onclick: () => go(id) }, label);
      tabs.replaceChildren(t('mine', '📚 Skill của bạn'), t('new', S.edit ? '✏️ Sửa skill' : '＋ Tạo mới'), t('import', '📦 Nhập từ file'));
      if (S.tab === 'new') renderNew(); else if (S.tab === 'import') renderImport(); else renderMine();
    }
    U.openModal('📚 Skill', body, [el('button', { class: 'btn ghost', title: 'Mở thư mục chứa skill trên máy', onclick: () => window.vp.skills.openDir() }, '📂 Mở thư mục skill'), el('button', { class: 'btn primary', text: 'Xong', onclick: U.closeModal })], 'wide');
    render();
    await refresh(); // có thể vừa chép skill vào thư mục bằng tay
    if (S.tab === 'mine') render();
  }
  const slugify = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'd').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64).replace(/-+$/, '');

  // cập nhật skill / công cụ / plugin SIMI ngay trong app – bảng các bước dễ hiểu (simi-setup.js), không hiện dòng lệnh
  function runSimiUpdate() { window.VPSimiSetup.open({ mode: 'update' }); }
  function onSimiUpdate(e) {
    window.VPSimiSetup.onEvent(e);
    if (e.ev === 'done') { loadMeta(true); U.refreshAccounts && U.refreshAccounts(); }
  }

  // ================= đính kèm =================
  function renderAtts() {
    const { el } = U; const box = $('#chAtts');
    box.replaceChildren(...C.atts.map((a, i) => el('div', { class: 'att' + (a.image ? ' img' : '') },
      a.image ? thumb(a.path, a.name) : el('span', { text: '📎 ' + a.name }),
      el('button', { title: 'Bỏ', onclick: () => { C.atts.splice(i, 1); renderAtts(); } }, '×'))));
    box.classList.toggle('hidden', !C.atts.length);
  }
  async function pickFiles() { const ps = await window.vp.chat.pickFiles(); ps.forEach((p) => C.atts.push({ path: p, name: p.split(/[\\/]/).pop(), image: /\.(png|jpe?g|gif|webp|bmp)$/i.test(p) })); renderAtts(); }
  async function addFiles(files) {
    for (const f of files) {
      let p = window.vp.chat.pathOf(f);
      if (!p) {
        if (f.size > 30 * 1024 * 1024) { U.toast('File quá lớn (tối đa 30MB)', true); continue; }
        p = await window.vp.chat.upload(C.cur ? C.cur.id : 'chung', f.name || 'anh.png', new Uint8Array(await f.arrayBuffer()));
      }
      C.atts.push({ path: p, name: f.name || p.split(/[\\/]/).pop(), image: /^image\//.test(f.type) || /\.(png|jpe?g|gif|webp|bmp)$/i.test(p) });
    }
    renderAtts();
  }
  function onPaste(e) {
    const files = [...(e.clipboardData && e.clipboardData.files || [])];
    if (files.length) { e.preventDefault(); addFiles(files.map((f, i) => (f.name ? f : new File([f], `anh-dan-${i + 1}.png`, { type: f.type })))); }
  }

  // ================= gõ / để chọn skill, gõ @ để gọi plugin / công cụ (giống ChatGPT Work) =================
  // mục @: công cụ của Văn Phòng AI + plugin Codex đã cài (Computer Use, Spreadsheets…)
  function mentionItems() {
    const M = C.mentionData || { tools: [], plugins: [] };
    const tools = (M.tools || []).filter((x) => x.enabled).map((x) => ({ kind: 'tool', id: x.id, name: x.name, icon: x.icon, desc: x.desc }));
    const plugins = (M.plugins || []).map((p) => ({ kind: 'plugin', id: p.id, name: p.title, icon: /computer/i.test(p.name) ? '🖥️' : '🧩', desc: p.description || p.name }));
    return [...tools, ...plugins];
  }
  async function loadMentions(force) {
    if (!force && C.mentionData && Date.now() - C.mentionAt < 5 * 60 * 1000) return;
    C.mentionAt = Date.now();
    C.mentionData = await window.vp.chat.mentions().catch(() => C.mentionData || { tools: [], plugins: [] });
    if (C.pop === 'mention') onInput();
  }
  function popQuery() {
    const ta = $('#chInput'); const before = ta.value.slice(0, ta.selectionStart);
    const sk = before.match(/(?:^|\s)[/$]([\w-]*)$/);
    if (sk) return { mode: 'skill', q: sk[1].toLowerCase() };
    const mn = before.match(/(?:^|\s)@([\p{L}\p{N}_ -]{0,24})$/u);
    if (mn && !/\s{2}/.test(mn[1])) return { mode: 'mention', q: mn[1].toLowerCase().trim() };
    return null;
  }
  const plain = (x) => x.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').toLowerCase();
  function popList(pq) {
    if (pq.mode === 'skill') return C.skills.filter((s) => !pq.q || s.name.toLowerCase().includes(pq.q) || skillUi(s)[1].toLowerCase().includes(pq.q) || s.description.toLowerCase().includes(pq.q)).slice(0, 40);
    const q = plain(pq.q);
    return mentionItems().filter((x) => !q || plain(x.name).includes(q) || plain(x.desc || '').includes(q) || plain(x.id).includes(q));
  }
  function closePop() { $('#chSkillPop').classList.add('hidden'); C.pop = null; }
  function onInput() {
    const ta = $('#chInput'); ta.style.height = 'auto'; ta.style.height = Math.min(220, ta.scrollHeight) + 'px';
    const pq = popQuery();
    const pop = $('#chSkillPop');
    if (!pq) { closePop(); return; }
    if (pq.mode === 'mention') loadMentions();
    const list = popList(pq);
    if (C.pop !== pq.mode) C.skillIdx = 0;
    C.pop = pq.mode; C.skillIdx = Math.min(C.skillIdx, Math.max(0, list.length - 1));
    const { el } = U;
    if (pq.mode === 'skill') {
      pop.replaceChildren(el('div', { class: 'sph' }, `Skill trên máy (${C.skills.length})`, el('small', { text: '↑↓ chọn · Enter chèn · Esc đóng' }),
        el('button', { class: 'linkbtn small sp-add', onmousedown: (ev) => { ev.preventDefault(); closePop(); openSkillManager('new'); } }, '＋ Thêm skill')),
        ...(list.length ? list.map((s, i) => { const [e, l] = skillUi(s); return el('button', { class: 'sp' + (i === C.skillIdx ? ' on' : ''), onmousedown: (ev) => { ev.preventDefault(); insertSkill(s.name); } }, el('span', { class: 'qe', text: e }), el('div', {}, el('b', {}, l, el('code', { text: ' $' + s.name })), el('small', { text: s.description || '' }))); })
          : [el('div', { class: 'ch-empty', text: C.skills.length ? 'Không tìm thấy skill' : 'Chưa có skill nào – cài SIMI để có bộ skill đầy đủ' })]));
    } else {
      const head = (t) => el('div', { class: 'sph' }, t, el('small', { text: '↑↓ chọn · Enter chèn · Esc đóng' }));
      const rows = []; let lastKind = null;
      list.forEach((x, i) => {
        if (x.kind !== lastKind) { rows.push(head(x.kind === 'tool' ? 'Công cụ của Văn Phòng AI' : 'Plugin')); lastKind = x.kind; }
        rows.push(el('button', { class: 'sp' + (i === C.skillIdx ? ' on' : ''), onmousedown: (ev) => { ev.preventDefault(); insertMention(x); } },
          el('span', { class: 'qe', text: x.icon }), el('div', {}, el('b', {}, x.name), el('small', { text: x.desc || '' }))));
      });
      pop.replaceChildren(...(rows.length ? rows : [head('Plugin'), el('div', { class: 'ch-empty', text: C.mentionData ? 'Không tìm thấy plugin / công cụ' : 'Đang tải danh sách…' })]));
    }
    pop.classList.remove('hidden');
    const on = pop.querySelector('.sp.on'); if (on) on.scrollIntoView({ block: 'nearest' });
  }
  function replaceToken(re, ins) {
    const ta = $('#chInput');
    const before = ta.value.slice(0, ta.selectionStart).replace(re, '$1');
    const after = ta.value.slice(ta.selectionStart);
    ta.value = before + ins + after;
    const pos = (before + ins).length; ta.setSelectionRange(pos, pos);
    closePop(); ta.focus(); onInput();
  }
  function insertSkill(name) { replaceToken(/(^|\s)[/$][\w-]*$/, `$${name} `); }
  function insertMention(x) {
    C.mentions = [...(C.mentions || []).filter((m) => m.id !== x.id), x];
    replaceToken(/(^|\s)@[\p{L}\p{N}_ -]{0,24}$/u, `@${x.name} `);
  }
  // các mục @ còn nằm trong ô chat lúc gửi
  function usedMentions(text) { return (C.mentions || []).filter((m) => text.includes('@' + m.name)).map(({ kind, id, name }) => ({ kind, id, name })); }
  function onKey(e) {
    if (C.pop) {
      const pq = popQuery(); const list = pq ? popList(pq) : [];
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); C.skillIdx = (C.skillIdx + (e.key === 'ArrowDown' ? 1 : -1) + list.length) % Math.max(1, list.length); onInput(); return; }
      if ((e.key === 'Enter' || e.key === 'Tab') && list.length) { e.preventDefault(); if (C.pop === 'skill') insertSkill(list[C.skillIdx].name); else insertMention(list[C.skillIdx]); return; }
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closePop(); return; }
    }
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); sendOrStop(); }
  }

  // ================= gửi =================
  function persona(a) {
    return `Bạn là ${a.name}, ${a.title} trong Văn Phòng AI. Vai trò: ${a.role} Hãy trò chuyện thân thiện, xưng "em" và gọi người dùng là "sếp".`;
  }
  async function sendOrStop() {
    if (C.cur && C.running.has(C.cur.id)) {
      // Codex có thể mất vài giây mới ngắt được (đang chờ công cụ / mạng) → báo rõ, bấm lần nữa là dừng ngay
      const btn = $('#chSend'); const again = btn.dataset.stopping === C.cur.id;
      btn.dataset.stopping = C.cur.id; btn.title = 'Đang dừng… bấm lần nữa để dừng ngay';
      if (!again) U.toast('⏹ Đang dừng… (bấm Dừng lần nữa để dừng ngay)');
      await window.vp.chat.stop(C.cur.id); return;
    }
    const ta = $('#chInput'); const text = ta.value.trim();
    if (!text && !C.atts.length) return;
    if (C.status && !C.status.loggedIn && C.engine !== 'accounts') { U.toast('Chưa kết nối SIMI Gateway – làm theo hướng dẫn trên màn hình', true); return; }
    if (!C.cur) await newThread();
    const t = C.cur; const atts = C.atts.slice();
    const mentions = usedMentions(text);
    ta.value = ''; C.atts = []; C.mentions = []; onInput(); renderAtts();
    const a = agentOf(t);
    C.running.add(t.id); renderBar(); renderSide();
    try {
      await window.vp.chat.send(t.id, { text, attachments: atts, mentions, model: $('#chModel').value, effort: $('#chEffort').value, agentId: a ? a.id : null, persona: a ? persona(a) : '' });
    } catch (e) { U.toast(U.cleanErr(e), true); }
    C.running.delete(t.id);
    renderBar(); loadThreads();
  }

  // sự kiện stream từ main
  let raf = 0;
  function onEvent(e) {
    if (e.type === 'chat-open') { setView('chat'); openThread(e.threadId); return; }
    if (e.type === 'sched') { loadThreads(); refreshSchedBadge(); if (S2.open) S2.render(); return; }
    if (e.type === 'sched-open') { setView('chat'); openSchedules(); return; }
    if (e.type === 'simi-update') { onSimiUpdate(e); return; }
    if (e.type === 'chat-sandbox') {
      // bấm "Luôn cho phép, không hỏi nữa" → đoạn chat này + các đoạn chat mới đều tự cho phép
      const prefs = ls.get('vp.chatPrefs', {}); prefs.sandbox = e.sandbox; ls.set('vp.chatPrefs', prefs);
      if (C.cur && C.cur.id === e.threadId) { C.cur.sandbox = e.sandbox; const s = $('#chSandbox'); if (s) s.value = e.sandbox; }
      return;
    }
    if (e.type === 'chat-ask') { if (U.sfx) U.sfx('pop'); if (!C.cur || C.cur.id !== e.threadId) U.toast(`🔐 "${e.title}" đang chờ bạn cho phép`); return; }
    if (e.type === 'chrome-chat') { // đoạn chat vừa xong trên SIMI cho Chrome (cùng máy)
      loadThreads();
      if (C.cur && C.cur.id === e.threadId && !C.running.has(e.threadId)) { openThread(e.threadId); return; }
      else if (e.created) U.toast(`🌐 Đã thêm đoạn chat từ SIMI cho Chrome: "${e.title}"`);
      return;
    }
    if (e.type !== 'chat') return;
    if (e.ev === 'start') C.running.add(e.threadId);
    if (e.ev === 'done') { C.running.delete(e.threadId); if (U.sfx) U.sfx(e.message && e.message.error ? 'pop' : 'chime'); }
    if (e.ev === 'done' && e.message && /chưa có Codex|Không tìm thấy Codex/.test(e.message.error || '') && window.VPSimiSetup && !window.VPSimiSetup.state.running) window.VPSimiSetup.open({ mode: 'install' });
    if (!C.cur || C.cur.id !== e.threadId) { if (e.ev !== 'blocks') renderSide(); return; }
    const msgs = C.cur.messages;
    if (e.ev === 'memo') { C.cur.memo = { ...(C.cur.memo || {}), ...e.memo }; renderMain(); return; }
    if (e.ev === 'truncate') { msgs.length = Math.min(msgs.length, e.length); renderMain(); return; }
    if (e.ev === 'start') { msgs.push(e.user, e.message); renderMain(2); renderSide(); return; }
    const m = msgs[msgs.length - 1]; if (!m || m.role !== 'assistant') return;
    if (e.ev === 'blocks') m.blocks = e.blocks;
    if (e.ev === 'media') m.media = e.media;
    if (e.ev === 'done') { Object.assign(m, e.message); if (e.title) C.cur.title = e.title; }
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => paintLast(m, e.ev === 'done'));
  }

  // vẽ lại tin trả lời đang chạy. Khối chữ đã xong giữ nguyên node cũ (không parse / dựng lại),
  // chỉ thay phần còn đang đổi → stream một câu trả lời dài vẫn nhẹ như câu ngắn.
  function paintLast(m, done) {
    const box = $('#chMsgs'); const nearBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 140;
    const last = box.querySelector('.cmsg.bot:last-child');
    const n = botMsg(m);
    if (last && !done && reuseBody(last, n)) { /* đã cập nhật tại chỗ */ } else if (last) last.replaceWith(n); else box.append(n);
    if (nearBottom || done) toBottom(box);
    if (done) { renderHead(); renderBar(); }
  }

  // giữ các con đầu tiên giống hệt nhau của .mbody (so bằng HTML), chỉ thay từ chỗ khác nhau trở đi
  function reuseBody(oldMsg, newMsg) {
    const ob = oldMsg.querySelector('.mbody'); const nb = newMsg.querySelector('.mbody');
    if (!ob || !nb || oldMsg.className !== newMsg.className) return false;
    const oc = [...ob.children]; const nc = [...nb.children];
    let k = 0;
    // chỉ khối có chữ ký (_sig: khối chữ, ghi chú, nhóm bước đã xong) mới giữ lại; khối hỏi quyền / ảnh luôn dùng node mới
    while (k < oc.length && k < nc.length && oc[k]._sig !== undefined && oc[k]._sig === nc[k]._sig) k++;
    if (!k) return false;
    for (let i = oc.length - 1; i >= k; i--) oc[i].remove();
    ob.append(...nc.slice(k));
    return true;
  }

  // ================= API cho app.js =================
  async function openAgent(id) {
    const a = U.agentById(id); if (!a) return;
    setView('chat');
    const existing = C.threads.find((t) => t.agentId === id);
    if (existing) return openThread(existing.id);
    const m = agentModel(a);
    await newThread({ agentId: id, title: `Chat với ${a.name}`, model: m === null ? undefined : m });
  }

  async function init(api) {
    U = api;
    build();
    window.vp.onEvent(onEvent);
    await loadThreads();
    C.running = new Set(await window.vp.chat.running());
    loadMeta();
    refreshSchedBadge();
    if (ls.get('vp.mainView', 'office') === 'chat') setView('chat');
    // quay lại app (ví dụ sau khi chat bên ChatGPT Work) → cập nhật danh sách + đoạn đang mở
    window.addEventListener('focus', () => {
      if (C.view !== 'chat') return;
      loadExternal();
      if (C.cur && C.cur.codexThread) openThread(C.cur.id);
    });
  }

  window.VPChat = { init, openAgent, setView, view: () => C.view, refresh: () => loadMeta(true), newThread, runSimiUpdate, openSchedules, openConnectors, scheduleFrom, openThread, _paintLast: paintLast };
})();

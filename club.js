'use strict';
/* 계정, 공지, 지시와 보고, 메시지. 화면 도구($, esc, say, route 등)는 app.js에 있습니다. */
const sb = supabase.createClient(CONFIG.url, CONFIG.key);
const DOCS = ['tasks', 'foods', 'links', 'manual', 'meta'], POSITIONS = ['회장', '부회장', '사무국장', '운영부장', '학술과장', '언어팀장'];
const S = { me: null, members: [], notices: [], myReads: new Set(), reads: [], recent: [], chat: [], chatMore: false, works: [], people: [], notes: [], invites: [] };
const ui = { view: '', notice: 0, work: 0, tab: 'todo', talk: '', limit: 100, drafts: {}, invite: '', temp: null };
const LOGIN_RE = /^[a-z0-9_]{4,20}$/, mail = id => id + '@gac.invalid';
const who = id => S.members.find(m => m.id === id), nameOf = id => who(id)?.name || '알 수 없음';
const label = m => esc(m.name) + (m.position ? ` <span class="mut" style="display:inline">${esc(m.position)}</span>` : '');
const others = () => S.members.filter(m => m.active && m.id !== S.me.id);
const time = t => new Date(t).toLocaleString('ko-KR', { month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const dayOf = t => new Date(t).toLocaleDateString('ko-KR', { year: 'numeric', month: 'long', day: 'numeric', weekday: 'short' });
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const dueText = d => { const [y, m, n] = d.split('-').map(Number); return `${m}월 ${n}일까지`; };
const linkify = s => esc(s).replace(/https?:\/\/[^\s<]+/g, u => `<a href="${u}" target="_blank" rel="noopener noreferrer">${u}</a>`);
const korean = e => /[가-힣]/.test(e?.message || '') ? e.message : '저장하지 못했습니다. 인터넷 연결을 확인하고 다시 해 주세요.';
async function must(q) { const { data, error } = await q; if (error) throw error; return data; }

/* 쓰던 글과 커서를 지키면서 다시 그린다 */
function paint(el, html) {
  if (el.dataset.html === String(html.length) && el._html === html) return;
  const a = document.activeElement, id = el.contains(a) ? a.id : '', at = id && 'selectionStart' in a ? [a.selectionStart, a.selectionEnd] : null;
  el.innerHTML = html; el._html = html; el.dataset.html = html.length;
  el.querySelectorAll('[data-draft]').forEach(x => { x.value = ui.drafts[x.dataset.draft] || ''; });
  if (id && $(id)) { $(id).focus({ preventScroll: true }); if (at) try { $(id).setSelectionRange(...at); } catch {} }
}
addEventListener('input', e => { const k = e.target.dataset?.draft; if (k) ui.drafts[k] = e.target.value; });
const once = (b, fn) => async e => { e?.preventDefault?.(); if (b.disabled) return; b.disabled = true; try { await fn(); } catch (x) { console.error(x); say(korean(x)); } b.disabled = false; };

/* ---------- 저장소 ---------- */
db = { doc(path) { const [c, i] = path.split('/'); return {
  set: async data => { await must(sb.from('docs').upsert({ col: c, id: i, data })); await pullDocs(c); },
  update: async patch => { await must(sb.rpc('doc_patch', { c, i, patch })); await pullDocs(c); },
  delete: async () => { await must(sb.from('docs').delete().eq('col', c).eq('id', i)); await pullDocs(c); } }; } };
downloads = { save: async ({ filename, data }) => { const a = document.createElement('a'), u = URL.createObjectURL(data); a.href = u; a.download = filename; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000); } };
async function schoolFile(path) {
  const n = path === 'log-tool.html' ? 'log-tool' : 'roster', d = (await must(sb.from('content').select('data').eq('name', n).single())).data;
  return new Blob([Uint8Array.from(atob(d.b64), c => c.charCodeAt(0))], { type: d.type });
}
const pullDocs = async c => { const l = await must(sb.from('docs').select('id, data').eq('col', c).limit(1000)); setDocs(c, l.map(x => ({ ...x.data, id: x.id }))); };
async function pullContent() {
  const l = await must(sb.from('content').select('name, data').in('name', ['rules', 'manual', 'guide'])); l.forEach(x => setContent(x.name, x.data));
  if (!l.length) for (const i of ['rbody', 'mbody', 'gbody']) $(i).textContent = '아직 넣지 않은 자료입니다. 관리자가 내 계정에서 자료 묶음을 넣으면 보입니다.';
}
const PULL = {
  docs: () => Promise.all(DOCS.map(pullDocs)),
  members: async () => {
    S.members = (await must(sb.from('members').select('*').order('created_at'))); const m = who(S.me.id);
    if (!m) return location.reload(); S.me = m; if (m.admin) S.invites = await must(sb.from('invites').select('id, position, admin, expires_at').is('used_at', null).gt('expires_at', new Date().toISOString()).order('created_at'));
  },
  notices: async () => {
    S.notices = await must(sb.from('notices').select('*').order('pinned', { ascending: false }).order('id', { ascending: false }).limit(200));
    S.myReads = new Set((await must(sb.from('notice_reads').select('notice_id').eq('member_id', S.me.id).order('notice_id', { ascending: false }).limit(1000))).map(x => x.notice_id));
    S.reads = ui.notice ? await must(sb.from('notice_reads').select('*').eq('notice_id', ui.notice)) : [];
  },
  messages: async () => {
    S.recent = await must(sb.from('messages').select('*').order('id', { ascending: false }).limit(1000));
    const t = ui.talk; if (!t) return;
    const l = await must(sb.from('messages').select('*').or(`and(from_id.eq.${S.me.id},to_id.eq.${t}),and(from_id.eq.${t},to_id.eq.${S.me.id})`).order('id', { ascending: false }).limit(ui.limit + 1));
    if (t !== ui.talk) return; S.chatMore = l.length > ui.limit; S.chat = l.slice(0, ui.limit).reverse();
    if (!document.hidden && ui.view === 'talk' && S.chat.some(m => m.from_id === t && !m.read_at)) { await must(sb.rpc('messages_read', { sender: t })); S.recent.forEach(m => { if (m.from_id === t) m.read_at ||= '1'; }); S.chat.forEach(m => { if (m.from_id === t) m.read_at ||= '1'; }); }
  },
  works: async () => {
    S.works = await must(sb.from('works').select('*').order('id', { ascending: false }).limit(300));
    S.people = S.works.length ? await must(sb.from('work_people').select('*').gte('work_id', S.works.at(-1).id).limit(1000)) : [];
    S.notes = ui.work ? await must(sb.from('work_notes').select('*').eq('work_id', ui.work).order('id')) : [];
  }
};
const TABLE = { notice_reads: 'notices', work_people: 'works', work_notes: 'works' }, busy = {};
/* 같은 것을 겹쳐 부르면 끝난 뒤 한 번만 더 부른다 */
function pull(k) {
  if (busy[k]) { busy[k].again = true; return busy[k].p; }
  const b = busy[k] = {}; b.p = (async () => { do { b.again = false; await PULL[k](); } while (b.again); offline(''); })().catch(e => { console.error(e); offline('최신 내용을 불러오지 못했습니다. 인터넷 연결을 확인하고 새로고침해 주세요.'); }).finally(() => { delete busy[k]; drawClub(); });
  return b.p;
}
const pullAll = () => Promise.all(Object.keys(PULL).map(pull));

/* ---------- 화면 ---------- */
function showClub(v, h) {
  const id = h.includes('-') ? h.slice(h.indexOf('-') + 1) : ''; const before = [ui.view, ui.notice, ui.work, ui.talk].join();
  ui.view = v; ui.notice = v === 'notice' ? +id || 0 : 0; ui.work = v === 'work' ? +id || 0 : 0; ui.talk = v === 'talk' && who(id) && id !== S.me.id ? id : '';
  if (before !== [ui.view, ui.notice, ui.work, ui.talk].join()) { S.reads = []; S.notes = []; S.chat = []; ui.limit = 100; ui.ready = false; if (v !== 'me') { ui.invite = ''; ui.temp = null; } }
  const k = { notice: 'notices', work: 'works', talk: 'messages', me: 'members' }[v]; if (k) pull(k).then(() => { ui.ready = true; drawClub(); }); drawClub();
}
function drawClub() {
  if (!S.me) return; const n = counts();
  for (const k of ['notice', 'work', 'talk']) { $('b-' + k).hidden = !n[k]; $('b-' + k).textContent = n[k]; }
  const sum = n.notice + n.work + n.talk; document.title = (sum ? `(${sum}) ` : '') + 'GAC 업무 사이트';
  $('todo').hidden = !sum; paint($('todo'), [n.notice && `<a href="#notice">확인할 공지 ${n.notice}개</a>`, n.work && `<a href="#work">처리할 지시와 보고 ${n.work}개</a>`, n.talk && `<a href="#talk">안 읽은 메시지 ${n.talk}개</a>`].filter(Boolean).join(''));
  ({ notice: drawNotice, work: drawWork, talk: drawTalk, me: drawMe })[ui.view]?.();
}
const counts = () => ({ notice: S.notices.filter(x => x.author !== S.me.id && !S.myReads.has(x.id)).length, work: S.works.filter(w => peopleOf(w).some(p => needs(w, p))).length, talk: S.recent.filter(m => m.to_id === S.me.id && !m.read_at).length });

/* 입력 창 */
let cdSave = null;
function openForm(title, html, ok, save) { $('ch').textContent = title; $('cb').innerHTML = html; $('cok').textContent = ok; $('ce').hidden = true; cdSave = save; $('cd').showModal(); }
$('cno').onclick = () => $('cd').close(); $('cd').onclose = () => { cdSave = null; $('cb').innerHTML = ''; };
$('cf').onsubmit = async e => { e.preventDefault(); if ($('cok').disabled) return; $('cok').disabled = true; $('ce').hidden = true; try { await cdSave(new FormData($('cf'))); $('cd').close(); } catch (x) { console.error(x); $('ce').textContent = korean(x); $('ce').hidden = false; } $('cok').disabled = false; };
/* 되돌릴 수 없는 버튼은 두 번 눌러야 한다 */
const sure = (b, t) => { if (b.dataset.sure) return true; b.dataset.sure = 1; const old = b.textContent; b.textContent = t; setTimeout(() => { if (b.isConnected) { delete b.dataset.sure; b.textContent = old; } }, 4000); return false; };
const pickPeople = () => `<fieldset class="ck" style="border:0;padding:0;margin:0"><legend style="font-weight:500">받는 사람</legend>${others().map(m => `<label><input type="checkbox" name="to" value="${m.id}"><span>${label(m)}</span></label>`).join('') || '<p class="mut">아직 다른 집부 계정이 없습니다.</p>'}</fieldset>`;

/* 공지 */
function noticeForm(x) {
  openForm(x ? '공지 고치기' : '공지 쓰기', `<label>제목<input name="title" required maxlength="100" value="${esc(x?.title)}"></label><label>내용<textarea name="body" required maxlength="5000" style="min-height:200px">${esc(x?.body)}</textarea></label><div class="ck"><label><input type="checkbox" name="pinned" ${x?.pinned ? 'checked' : ''}><span>맨 위에 고정</span></label></div>`, x ? '저장' : '올리기', async f => {
    const o = { title: f.get('title').trim(), body: f.get('body').trim(), pinned: !!f.get('pinned') }; if (!o.title || !o.body) throw Error('제목과 내용을 적어 주세요.');
    await must(x ? sb.from('notices').update(o).eq('id', x.id) : sb.from('notices').insert(o)); await pull('notices');
  });
}
function drawNotice() {
  const x = S.notices.find(n => n.id === ui.notice);
  if (ui.notice && !x) return paint($('v-notice'), `<a class="back" href="#notice">공지 목록</a><p>${ui.ready ? '지워졌거나 없는 공지입니다.' : '불러오는 중'}</p>`);
  if (!x) return paint($('v-notice'), `<div class="top"><h1>공지</h1><button class="p" data-do="nnew">공지 쓰기</button></div><div class="list">${S.notices.map(n => { const un = n.author !== S.me.id && !S.myReads.has(n.id); return `<a class="it${un ? ' un' : ''}" href="#notice-${n.id}"><span><b>${esc(n.title)}</b><span class="mut">${esc(nameOf(n.author))}, ${time(n.created_at)}</span></span><span class="row">${n.pinned ? '<span class="tag c">고정</span>' : ''}${un ? '<span class="tag r">확인 전</span>' : ''}</span></a>`; }).join('') || `<div style="padding:22px 0">${ui.ready ? '아직 올라온 공지가 없습니다.' : '불러오는 중'}</div>`}</div>`);
  const need = S.members.filter(m => m.active && m.id !== x.author), read = new Set(S.reads.map(r => r.member_id)), yes = need.filter(m => read.has(m.id)), not = need.filter(m => !read.has(m.id)), mine = x.author === S.me.id;
  paint($('v-notice'), `<a class="back" href="#notice">공지 목록</a><h1>${esc(x.title)}</h1><p class="mut">${esc(nameOf(x.author))}, ${time(x.created_at)}</p><div class="pre" style="margin:18px 0">${linkify(x.body)}</div>
    <div class="row">${mine ? '' : S.myReads.has(x.id) ? '<span class="tag c">확인했습니다</span>' : '<button class="p" data-do="nread">확인했습니다</button>'}${mine ? '<button data-do="nedit">고치기</button>' : ''}${mine || S.me.admin ? '<button class="t" data-do="ndel">삭제</button>' : ''}</div>
    <div class="sec"><h2>확인한 사람 ${yes.length}/${need.length}명</h2>${yes.length ? `<p>확인함: ${yes.map(m => esc(m.name)).join(', ')}</p>` : ''}${not.length ? `<p>아직: ${not.map(m => esc(m.name)).join(', ')}</p>` : ''}</div>`);
}

/* 지시와 보고 */
const peopleOf = w => S.people.filter(p => p.work_id === w.id), byId = id => S.works.find(w => w.id === id);
const needs = (w, p) => { const got = p.member_id === S.me.id, sent = w.author === S.me.id; return w.kind === 'order' ? (got && ['new', 'redo'].includes(p.status)) || (sent && p.status === 'reported') : (got && ['new', 'reported'].includes(p.status)) || (sent && p.status === 'redo'); };
const STATUS = { order: { new: '확인 전', seen: '진행 중', reported: '보고함, 확인 대기', redo: '보완 요청', done: '완료' }, report: { new: '확인 전', reported: '다시 보고함', redo: '보완 요청', done: '확인 완료' } };
const NOTE = { seen: '지시를 확인했습니다.', report: '보고', redo: '보완 요청', done: '확인하고 마쳤습니다.', comment: '댓글' };
const late = (w, p) => w.due && w.due < today() && ['new', 'seen', 'redo'].includes(p.status);
function workForm(kind) {
  const o = kind === 'order';
  openForm(o ? '업무 지시하기' : '보고하기', `${pickPeople()}<label>제목<input name="title" required maxlength="100" placeholder="${o ? '예: 3회차 활동 공지 올리기' : '예: 3회차 활동 결과'}"></label><label>내용<textarea name="body" maxlength="5000" ${o ? '' : 'required'} style="min-height:150px"></textarea></label>${o ? '<label>기한 (없으면 비워 두기)<input type="date" name="due"></label>' : ''}<p class="mut" style="margin:0">보낸 사람과 받는 사람만 볼 수 있습니다. 여러 명을 고르면 서로의 진행 상황과 보고도 보입니다.</p>`, '보내기', async f => {
    const people = f.getAll('to'); if (!people.length) throw Error('받는 사람을 골라 주세요.'); if (!f.get('title').trim()) throw Error('제목을 적어 주세요.');
    const id = await must(sb.rpc('work_create', { k: kind, t: f.get('title'), b: f.get('body'), d: f.get('due') || null, people })); ui.tab = 'sent'; location.hash = 'work-' + id;
  });
}
function workList() {
  const done = w => peopleOf(w).every(p => p.status === 'done'), L = { todo: w => peopleOf(w).some(p => needs(w, p)), got: w => w.author !== S.me.id && !done(w), sent: w => w.author === S.me.id && !done(w), done }, T = { todo: '내가 처리할 것', got: '받은 것', sent: '보낸 것', done: '끝난 것' };
  const row = w => { const ps = peopleOf(w), mine = ps.find(p => p.member_id === S.me.id), show = mine || ps.length === 1 ? (mine || ps[0]) : null, un = ps.some(p => needs(w, p)), over = ps.some(p => late(w, p) && (w.author === S.me.id || p === mine));
    return `<a class="it${un ? ' un' : ''}" href="#work-${w.id}"><span><b>${esc(w.title)}</b><span class="mut">${w.kind === 'order' ? '지시' : '보고'}, ${esc(nameOf(w.author))} → ${ps.map(p => esc(nameOf(p.member_id))).join(', ')}${w.due ? `, ${dueText(w.due)}` : ''}</span></span><span class="row">${over ? '<span class="tag r">기한 지남</span>' : ''}<span class="tag ${un ? 'r' : 'c'}">${show ? STATUS[w.kind][show.status] : `${ps.length}명 중 ${ps.filter(p => p.status === 'done').length}명 완료`}</span></span></a>`; };
  const l = S.works.filter(L[ui.tab]), none = { todo: '지금 처리할 것이 없습니다.', got: '받은 지시나 보고가 없습니다.', sent: '보낸 지시나 보고가 없습니다.', done: '끝난 것이 없습니다.' };
  return `<div class="top"><h1>지시와 보고</h1><div class="row"><button class="p" data-do="worder">업무 지시하기</button><button data-do="wreport">보고하기</button></div></div><div class="seg" role="group" aria-label="목록 고르기">${Object.keys(T).map(k => `<button id="wt-${k}" data-tab="${k}" aria-pressed="${ui.tab === k}">${T[k]} ${S.works.filter(L[k]).length}</button>`).join('')}</div><div class="list">${l.map(row).join('') || `<div style="padding:22px 0">${ui.ready ? none[ui.tab] : '불러오는 중'}</div>`}</div>`;
}
function drawWork() {
  const w = byId(ui.work); if (!ui.work) return paint($('v-work'), workList());
  if (!w) return paint($('v-work'), `<a class="back" href="#work">목록</a><p>${ui.ready ? '지워졌거나 볼 수 없는 업무입니다.' : '불러오는 중'}</p>`);
  const sent = w.author === S.me.id, order = w.kind === 'order';
  const one = p => { const got = p.member_id === S.me.id, s = p.status, k = `${w.id}.${p.member_id}`, boss = order ? sent : got, doer = order ? got : sent; let act = '';
    if (s !== 'done' && (boss || doer)) {
      const canReport = doer && (order || s === 'redo'), canJudge = boss && (s === 'reported' || (!order && s === 'new'));
      act = `<label for="wx-${k}">${canReport ? '보고 내용' : canJudge ? '보완할 내용이나 답글' : '댓글'}</label><textarea id="wx-${k}" data-draft="w${k}" maxlength="5000"></textarea><div class="row" style="margin-top:10px">${canReport ? `<button class="p" data-act="report" data-who="${p.member_id}">${order ? (s === 'reported' ? '추가 보고' : '완료 보고') : '다시 보고'}</button>` : ''}${canJudge ? `<button class="p" data-act="done" data-who="${p.member_id}">확인하고 마치기</button><button data-act="redo" data-who="${p.member_id}">보완 요청</button>` : ''}<button class="${canReport || canJudge ? 't' : ''}" data-act="comment" data-who="${p.member_id}">댓글 남기기</button></div>`;
      if (doer && order && s === 'new') act = `<div class="row" style="margin-bottom:14px"><button class="p" data-act="seen" data-who="${p.member_id}">지시 확인했습니다</button></div>` + act.replace('class="p" data-act="report"', 'data-act="report"');
    } else if (boss || doer) act = `<label for="wx-${k}">댓글</label><textarea id="wx-${k}" data-draft="w${k}" maxlength="5000"></textarea><div class="row" style="margin-top:10px"><button data-act="comment" data-who="${p.member_id}">댓글 남기기</button></div>`;
    return `<div class="sec"><div class="top"><h2 style="margin:0">${label(who(p.member_id) || { name: '알 수 없음' })}</h2><span class="row">${late(w, p) ? '<span class="tag r">기한 지남</span>' : ''}<span class="tag ${needs(w, p) ? 'r' : 'c'}">${STATUS[w.kind][s]}</span></span></div>${S.notes.filter(n => n.member_id === p.member_id).map(n => `<div class="log"><p class="mut">${esc(nameOf(n.author))}, ${time(n.created_at)}${n.body ? `, ${n.kind === 'done' ? '확인' : NOTE[n.kind]}` : ''}</p><p class="pre">${n.body ? linkify(n.body) : NOTE[n.kind]}</p></div>`).join('')}${act}</div>`; };
  paint($('v-work'), `<a class="back" href="#work">목록</a><h1>${esc(w.title)}</h1><p class="mut">${order ? '업무 지시' : '보고'}, ${esc(nameOf(w.author))}, ${time(w.created_at)}${w.due ? `, <b>${dueText(w.due)}</b>` : ''}</p>${w.body ? `<div class="pre" style="margin:18px 0">${linkify(w.body)}</div>` : ''}${sent ? '<button class="t" data-do="wdel" style="padding-left:0">삭제</button>' : ''}${peopleOf(w).map(one).join('')}`);
}

/* 메시지 */
$('v-talk').innerHTML = `<h1>메시지</h1><div class="talk" id="tk"><div class="list" id="tl"></div><div><div id="th"></div><div class="msgs" id="tm" tabindex="0" aria-label="주고받은 메시지"></div><form class="send" id="tf"><textarea id="tx" maxlength="3000" aria-label="메시지 쓰기" placeholder="메시지 쓰기"></textarea><button class="p" id="tb">보내기</button></form></div></div>`;
let shown = '', lastId = 0;
function drawTalk() {
  const last = m => S.recent.find(x => x.from_id === m.id || x.to_id === m.id), t = who(ui.talk);
  const l = S.members.filter(m => m.id !== S.me.id && (m.active || last(m))).sort((a, b) => (last(b)?.id || 0) - (last(a)?.id || 0));
  paint($('tl'), l.map(m => { const x = last(m), n = S.recent.filter(q => q.from_id === m.id && !q.read_at).length; return `<a class="it${n ? ' un' : ''}" href="#talk-${m.id}" ${m.id === ui.talk ? 'aria-current="page"' : ''}><span><b>${label(m)}</b><span class="mut">${x ? esc((x.from_id === S.me.id ? '나: ' : '') + x.body.slice(0, 40)) : '아직 주고받은 메시지가 없습니다.'}</span></span>${n ? `<span class="bd">${n}</span>` : ''}</a>`; }).join('') || '<div style="padding:22px 0">아직 다른 집부 계정이 없습니다.</div>');
  $('tk').classList.toggle('on', !!t); $('tf').hidden = $('tm').hidden = !t; paint($('th'), t ? `<div class="top"><h2>${label(t)}</h2><a href="#talk">사람 목록</a></div>` : '<p>왼쪽에서 사람을 고르세요.</p>'); if (!t) { shown = ''; return; }
  $('tx').disabled = $('tb').disabled = !t.active; $('tx').placeholder = t.active ? '메시지 쓰기' : '사용을 멈춘 계정입니다.';
  const fresh = shown !== t.id; if (fresh) { $('tx').value = ui.drafts['t' + t.id] || ''; $('tx').dataset.draft = 't' + t.id; }
  const box = $('tm'), end = fresh || box.scrollHeight - box.scrollTop - box.clientHeight < 80, from = box.scrollHeight - box.scrollTop, first = S.chat[0]?.id, grew = first && box.dataset.first && first < +box.dataset.first; let d = '';
  paint(box, (S.chatMore ? '<button class="t" data-do="tmore">이전 메시지 보기</button>' : '') + S.chat.map(m => { const me = m.from_id === S.me.id, dd = dayOf(m.created_at), h = dd === d ? '' : `<div class="day">${dd}</div>`; d = dd; return `${h}<div class="m1${me ? ' me' : ''}"><div class="b">${linkify(m.body)}</div><small>${new Date(m.created_at).toLocaleTimeString('ko-KR', { hour: 'numeric', minute: '2-digit' })}${me ? (m.read_at ? ', 읽음' : ', 안 읽음') : ''}</small>${me ? ` <button class="t" data-mdel="${m.id}">삭제</button>` : ''}</div>`; }).join('') || (ui.ready ? '<div class="day">첫 메시지를 보내 보세요.</div>' : ''));
  if (S.chat.length || ui.ready) shown = t.id; const now = S.chat.at(-1)?.id || 0;
  if (fresh || (end && now !== lastId)) box.scrollTop = box.scrollHeight; else if (grew) box.scrollTop = box.scrollHeight - from; lastId = now; box.dataset.first = first || '';
}
$('tf').onsubmit = once($('tb'), async () => {
  const to = ui.talk, body = $('tx').value.trim(); if (!to || !body) return; await must(sb.from('messages').insert({ to_id: to, body })); delete ui.drafts['t' + to]; if (ui.talk === to && $('tx').value.trim() === body) $('tx').value = ''; await pull('messages'); $('tm').scrollTop = $('tm').scrollHeight;
});
$('tx').onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && matchMedia('(pointer:fine)').matches) { e.preventDefault(); $('tf').requestSubmit(); } };

/* 내 계정과 집부 관리 */
const posInput = v => `<label>직책<input name="position" list="poss" maxlength="30" value="${esc(v)}" placeholder="예: 사무국장"></label><datalist id="poss">${POSITIONS.map(p => `<option value="${p}">`).join('')}</datalist>`;
function drawMe() {
  const me = S.me, off = S.members.filter(m => !m.active);
  paint($('v-me'), `<h1>내 계정</h1><p>${label(me)}<br><span class="mut">아이디 ${esc(me.login)}${me.admin ? ', 관리자' : ''}</span></p><div class="row"><button data-do="pw">비밀번호 바꾸기</button><button data-do="out">로그아웃</button></div>
    <div class="sec"><h2>집부</h2><div>${S.members.filter(m => m.active).map(m => `<div class="li"><span>${label(m)}${m.admin ? ' <span class="tag c">관리자</span>' : ''}</span>${me.admin ? `<span class="row"><button class="t" data-medit="${m.id}">고치기</button>${m.id === me.id ? '' : `<button class="t" data-mreset="${m.id}">비밀번호 새로 만들기</button>`}</span>` : ''}</div>`).join('')}</div>
    ${ui.temp ? `<div class="note" style="margin-top:14px"><b>${esc(ui.temp.name)}의 임시 비밀번호</b><p class="copy" id="tmp">${esc(ui.temp.password)}</p><p>본인에게만 전하세요. 이 화면을 나가면 다시 볼 수 없습니다.</p><button data-copy="tmp">복사</button></div>` : ''}</div>
    ${me.admin ? `<div class="sec"><h2>새 집부 초대</h2><p>초대 링크를 보내면 받은 사람이 직접 아이디와 비밀번호를 정합니다. 링크 하나로 한 명만, 7일 안에 가입할 수 있습니다.</p><button class="p" data-do="inv">초대 링크 만들기</button>
    ${ui.invite ? `<div class="note" style="margin-top:14px"><p class="copy" id="invl">${esc(ui.invite)}</p><p>가입할 사람에게만 보내세요. 이 화면을 나가면 다시 볼 수 없습니다.</p><button data-copy="invl">복사</button></div>` : ''}
    ${S.invites.map(i => `<div class="li"><span>${esc(i.position || '직책 없음')}${i.admin ? ', 관리자' : ''} <span class="mut">아직 가입 전, ${time(i.expires_at)}까지</span></span><button class="t" data-idel="${i.id}">취소</button></div>`).join('')}</div>
    ${off.length ? `<div class="sec"><h2>사용을 멈춘 계정</h2>${off.map(m => `<div class="li"><span>${label(m)}</span><button class="t" data-medit="${m.id}">고치기</button></div>`).join('')}</div>` : ''}
    <div class="sec"><h2>자료 묶음 넣기</h2><p>회칙, 매뉴얼, 설명서, 학교 양식이 든 자료 묶음 파일을 넣습니다. 이미 저장된 할 일, 장소, 링크, 빈칸의 답은 덮어쓰지 않습니다.</p><input type="file" id="bundle" accept=".json" aria-label="자료 묶음 파일"></div>` : ''}
    <div class="sec"><h2>누가 볼 수 있나요</h2><p>공지와 자료는 집부 모두가 봅니다. 지시와 보고, 메시지는 보낸 사람과 받은 사람의 화면에만 나옵니다. 다만 저장소(Supabase) 주인은 저장된 내용을 직접 열어 볼 수 있으니 비밀번호나 부원 개인정보는 적지 마세요.</p></div>`);
}
function pwForm(first) {
  openForm('비밀번호 바꾸기', `${first ? '<p style="margin:0">임시 비밀번호로 로그인했습니다. 나만 아는 비밀번호로 바꿔 주세요.</p>' : ''}<label>새 비밀번호 (8자 이상)<input type="password" name="a" required minlength="8" maxlength="72" autocomplete="new-password"></label><label>한 번 더<input type="password" name="b" required autocomplete="new-password"></label>`, '바꾸기', async f => {
    if (f.get('a') !== f.get('b')) throw Error('두 비밀번호가 다릅니다.');
    const { error } = await sb.auth.updateUser({ password: f.get('a') }); if (error) throw Error({ same_password: '지금과 다른 비밀번호를 써 주세요.', weak_password: '더 어려운 비밀번호를 써 주세요.', reauthentication_needed: '로그아웃하고 다시 로그인한 뒤 바꿔 주세요.' }[error.code] || '비밀번호를 바꾸지 못했습니다. 다시 해 주세요.');
    await must(sb.rpc('password_changed')); say('비밀번호를 바꿨습니다.'); await pull('members');
  });
}
async function account(body) {
  const { data: { session } } = await sb.auth.getSession(); let r, j;
  try { r = await fetch(CONFIG.url + '/functions/v1/account', { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: CONFIG.key, ...(session ? { Authorization: 'Bearer ' + session.access_token } : {}) }, body: JSON.stringify(body) }); j = await r.json(); } catch (e) { console.error(e); throw Error('연결하지 못했습니다. 잠시 뒤 다시 해 주세요.'); }
  if (!r.ok) throw Error(j.error || '처리하지 못했습니다. 잠시 뒤 다시 해 주세요.'); return j;
}
async function loadBundle(file) {
  let b; try { b = JSON.parse(await file.text()); } catch { throw Error('자료 묶음 파일이 아닙니다.'); }
  if (b.kind !== 'gac-bundle') throw Error('자료 묶음 파일이 아닙니다.');
  for (const [name, data] of Object.entries(b.content)) await must(sb.from('content').upsert({ name, data }));
  if (b.docs.length) await must(sb.from('docs').upsert(b.docs, { onConflict: 'col,id', ignoreDuplicates: true }));
  await pullContent(); await pull('docs'); say('자료를 넣었습니다.');
}

const DO = {
  nnew: () => noticeForm(), nedit: () => noticeForm(S.notices.find(n => n.id === ui.notice)),
  nread: async () => { await must(sb.from('notice_reads').insert({ notice_id: ui.notice })); await pull('notices'); },
  ndel: async b => { if (!sure(b, '한 번 더 누르면 삭제됩니다')) return; await must(sb.from('notices').delete().eq('id', ui.notice)); location.hash = 'notice'; },
  worder: () => workForm('order'), wreport: () => workForm('report'),
  wdel: async b => { if (!sure(b, '한 번 더 누르면 보고까지 모두 삭제됩니다')) return; await must(sb.from('works').delete().eq('id', ui.work)); location.hash = 'work'; },
  tmore: async () => { ui.limit += 100; await pull('messages'); },
  pw: () => pwForm(), out: async () => { await sb.auth.signOut({ scope: 'local' }); location.hash = ''; location.reload(); },
  inv: () => openForm('초대 링크 만들기', `${posInput('')}<div class="ck"><label><input type="checkbox" name="admin"><span>관리자로 초대 (집부 초대와 계정 관리를 할 수 있음)</span></label></div>`, '만들기', async f => { const c = await must(sb.rpc('invite_create', { pos: f.get('position'), make_admin: !!f.get('admin') })); ui.invite = location.origin + location.pathname + '#join-' + c; await pull('members'); })
};
$('app').addEventListener('click', async e => {
  const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
  if (d.tab) { ui.tab = d.tab; drawClub(); return; }
  if (d.copy) { try { await navigator.clipboard.writeText($(d.copy).textContent); say('복사했습니다.'); } catch { say('복사하지 못했습니다. 글을 길게 눌러 복사해 주세요.'); } return; }
  if (d.medit) { const m = who(d.medit); openForm('계정 고치기', `<label>이름<input name="name" required maxlength="30" value="${esc(m.name)}"></label>${posInput(m.position)}<div class="ck"><label><input type="checkbox" name="admin" ${m.admin ? 'checked' : ''}><span>관리자</span></label><label><input type="checkbox" name="active" ${m.active ? 'checked' : ''}><span>사용 중 (끄면 로그인해도 아무것도 볼 수 없음)</span></label></div>`, '저장', async f => { if (!f.get('name').trim()) throw Error('이름을 적어 주세요.'); await must(sb.rpc('member_set', { who: m.id, new_name: f.get('name'), pos: f.get('position'), make_admin: !!f.get('admin'), make_active: !!f.get('active') })); await pull('members'); }); return; }
  const run = d.do ? () => DO[d.do](b)
    : d.act ? async () => { const k = `w${ui.work}.${d.who}`, text = d.act === 'seen' ? '' : ui.drafts[k] || ''; await must(sb.rpc('work_act', { w: ui.work, who: d.who, act: d.act, b: text })); if (d.act !== 'seen') delete ui.drafts[k]; $('v-work')._html = ''; await pull('works'); }
    : d.mdel ? async () => { if (sure(b, '한 번 더 누르면 삭제')) { await must(sb.from('messages').delete().eq('id', +d.mdel)); await pull('messages'); } }
    : d.idel ? async () => { await must(sb.from('invites').delete().eq('id', d.idel)); await pull('members'); }
    : d.mreset ? async () => { if (!sure(b, '한 번 더 누르면 지금 비밀번호는 못 씁니다')) return; const m = who(d.mreset); ui.temp = { name: m.name, ...(await account({ action: 'reset', who: m.id })) }; drawClub(); } : null;
  if (run) once(b, run)();
});
$('app').addEventListener('change', async e => { if (e.target.id !== 'bundle' || !e.target.files[0]) return; try { await loadBundle(e.target.files[0]); } catch (x) { console.error(x); say(korean(x)); } e.target.value = ''; });

/* ---------- 로그인과 가입 ---------- */
function gate(code) {
  $('hd').hidden = $('app').hidden = true; $('gate').hidden = false;
  $('gate').innerHTML = code ? `<h1>집부 계정 만들기</h1><p>아이디와 비밀번호를 정하면 바로 시작합니다.</p><form id="gf"><label>이름<input name="name" required maxlength="30" autocomplete="name"></label><label>아이디 (영문 소문자와 숫자, 4자 이상)<input name="login" required minlength="4" maxlength="20" autocapitalize="none" spellcheck="false" autocomplete="username"></label><label>비밀번호 (8자 이상)<input type="password" name="password" required minlength="8" maxlength="72" autocomplete="new-password"></label><label>비밀번호 한 번 더<input type="password" name="again" required autocomplete="new-password"></label><p class="mut" style="margin:0">이름, 직책, 아이디가 저장되고 다른 집부에게 이름과 직책이 보입니다.</p><p class="err" id="ge" role="alert" hidden></p><button class="p">계정 만들기</button></form><p style="margin-top:14px"><a href="#">이미 계정이 있어요</a></p>`
    : `<h1>GAC 업무 사이트</h1><form id="gf"><label>아이디<input name="login" required autocapitalize="none" spellcheck="false" autocomplete="username"></label><label>비밀번호<input type="password" name="password" required autocomplete="current-password"></label><p class="err" id="ge" role="alert" hidden></p><button class="p">로그인</button></form><p class="mut" style="margin-top:14px">계정은 관리자가 보낸 초대 링크로 만듭니다. 비밀번호를 잊으면 관리자에게 새 비밀번호를 받으세요.</p>`;
  $('gf').onsubmit = async e => {
    e.preventDefault(); const b = $('gf').querySelector('button'), f = new FormData($('gf')), login = f.get('login').trim().toLowerCase(), password = f.get('password'); $('ge').hidden = true; b.disabled = true;
    try {
      if (code) { if (!LOGIN_RE.test(login)) throw Error('아이디는 영문 소문자, 숫자, 밑줄로 4~20자입니다.'); if (password !== f.get('again')) throw Error('두 비밀번호가 다릅니다.'); await account({ action: 'join', code, login, password, name: f.get('name') }); }
      const { error } = await sb.auth.signInWithPassword({ email: mail(login), password });
      if (error) throw Error(error.code === 'invalid_credentials' ? '아이디나 비밀번호가 맞지 않습니다.' : error.status === 429 ? '너무 여러 번 시도했습니다. 잠시 뒤 다시 해 주세요.' : '로그인하지 못했습니다. 인터넷 연결을 확인하고 다시 해 주세요.');
      if (code) history.replaceState(null, '', location.pathname); if (started) return location.reload(); await enter();
    } catch (x) { console.error(x); $('ge').textContent = korean(x); $('ge').hidden = false; b.disabled = false; }
  };
}
let started = false;
async function enter() {
  const { data: { session } } = await sb.auth.getSession(); const code = location.hash.match(/^#join-([0-9a-f]{64})$/)?.[1];
  if (!session || code) return gate(code);
  const { data: m, error } = await sb.from('members').select('*').eq('id', session.user.id).maybeSingle();
  if (error) { $('gate').textContent = '연결하지 못했습니다. 잠시 뒤 새로고침해 주세요.'; return console.error(error); }
  if (!m?.active) { await sb.auth.signOut({ scope: 'local' }); gate(); $('ge').textContent = '지금은 쓸 수 없는 계정입니다. 관리자에게 물어보세요.'; $('ge').hidden = false; return; }
  S.me = m; await pull('members'); started = true; $('gate').hidden = true; $('hd').hidden = $('app').hidden = false; if (/^#join/.test(location.hash)) history.replaceState(null, '', location.pathname);
  route(); pullAll(); pullContent().catch(e => { console.error(e); offline('자료를 불러오지 못했습니다. 새로고침해 주세요.'); }).then(() => { if (/^#(a\d|ch-|manual-|guide-)/.test(location.hash)) route(); });
  sb.channel('gac').on('postgres_changes', { event: '*', schema: 'public' }, e => pull(TABLE[e.table] || e.table)).subscribe(s => { if (s === 'SUBSCRIBED') pullAll(); });
  if (m.must_change) pwForm(true);
}
addEventListener('hashchange', () => { if (started && !/^#join-/.test(location.hash)) route(); else enter(); });
document.addEventListener('visibilitychange', () => { if (started && !document.hidden) pullAll(); });
setInterval(() => { if (started && !document.hidden) pullAll(); }, 60000); // 실시간 연결이 끊겨도 1분 안에 따라잡는다
sb.auth.onAuthStateChange(e => { if (e === 'SIGNED_OUT' && started) location.reload(); });
enter();

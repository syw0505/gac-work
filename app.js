'use strict';
const $ = i => document.getElementById(i);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ls = { get(k) { try { return localStorage.getItem('gac.' + k); } catch { return null; } }, set(k, v) { try { localStorage.setItem('gac.' + k, v); } catch {} } };
const ROLES = ['회장단', '사무국장 (총무)', '사무부장 (기획)', '대외과장 (홍보)', '사무과장 (서기)', '학술과장', '언어팀장', '집행부 전체'];
let db = null, canWrite = true, loaded = {}, tasks = [], foods = [], links = [], term = '';
let week = 1, picked = false, gu = '', cat = '', rules = null, busan = [], F = {}, D = null, downloads = null, msgT, manual = null, guide = null, answers = {}, mp = 'common';
const say = t => { $('msg').textContent = t; $('msg').hidden = false; clearTimeout(msgT); msgT = setTimeout(() => $('msg').hidden = true, 3500); };
const artId = n => { const m = n.match(/제(\d+)조(?:의(\d+))?/); return m ? 'a' + m[1] + (m[2] ? '-' + m[2] : '') : ''; };
const artName = id => { const [a, b] = id.split('-'); return `제${a}조${b ? '의' + b : ''}`; };

/* ---------- 주차별 업무 ---------- */
const day0 = () => { const [y, m, d] = term.split('-').map(Number), t = new Date(y, m - 1, d); t.setDate(t.getDate() - (t.getDay() + 6) % 7); return t; };
const span = n => { const a = day0(); a.setDate(a.getDate() + (n - 1) * 7); const b = new Date(a); b.setDate(b.getDate() + 6); const f = d => `${d.getMonth() + 1}월 ${d.getDate()}일`; return `${f(a)} ~ ${f(b)}`; };
const nowWeek = () => { if (!term) return 0; const t = new Date(); t.setHours(0, 0, 0, 0); const n = Math.floor(Math.round((t - day0()) / 864e5) / 7) + 1; return n >= 1 && n <= 16 ? n : 0; };
const isDone = t => t.done === (term || '-');
function drawWeek() {
  const now = nowWeek(), role = $('role').value;
  if (!picked && now) week = now;
  $('weeks').innerHTML = Array.from({ length: 16 }, (_, i) => { const n = i + 1, l = tasks.filter(t => t.week === n), d = l.length && l.every(isDone); return `<button data-w="${n}" aria-pressed="${n === week}" aria-label="${n}주차${n === now ? ', 이번 주' : ''}${d ? ', 모두 끝남' : ''}" class="${d ? 'done ' : ''}${n === now ? 'now' : ''}">${n}</button>`; }).join('');
  $('wn').textContent = week;
  $('wd').textContent = term ? span(week) + (week === now ? ' (이번 주)' : '') : '개강일을 넣으면 주차마다 날짜가 표시됩니다.';
  $('term').textContent = term ? '개강일 바꾸기' : '개강일 입력'; $('term').hidden = !canWrite; $('addT').hidden = !canWrite;
  const l = tasks.filter(t => t.week === week && (!role || t.role === role)).sort((a, b) => ROLES.indexOf(a.role) - ROLES.indexOf(b.role) || (a.order || 0) - (b.order || 0));
  $('tasks').innerHTML = l.map(t => `<div class="task${isDone(t) ? ' d' : ''}"><input type="checkbox" id="t-${esc(t.id)}" data-t="${esc(t.id)}" ${isDone(t) ? 'checked' : ''} ${canWrite ? '' : 'disabled'}><label for="t-${esc(t.id)}" class="x">${esc(t.text)}<div class="m">${esc(t.role)}${/^\d+(-\d+)?$/.test(t.art || '') ? ` · <a href="#a${t.art}">${artName(t.art)}</a>` : ''}</div></label>${canWrite ? `<button class="t e" data-et="${esc(t.id)}">고치기</button>` : ''}</div>`).join('')
    || `<div class="empty">${loaded.tasks ? '이 주에는 등록된 할 일이 없습니다.' : db === false ? '할 일을 불러올 수 없습니다.' : '불러오는 중'}</div>`;
}
$('role').innerHTML = '<option value="">모든 담당</option>' + ROLES.map(r => `<option>${r}</option>`).join('');
$('role').value = ls.get('role') || ''; if ($('role').selectedIndex < 0) $('role').value = '';
$('role').onchange = () => { ls.set('role', $('role').value); drawWeek(); };
$('weeks').onclick = e => { const b = e.target.closest('[data-w]'); if (b) { week = +b.dataset.w; picked = true; drawWeek(); $('weeks').querySelector(`[data-w="${week}"]`).focus(); } };
$('tasks').onchange = async e => { const id = e.target.dataset.t; if (!id) return; const on = e.target.checked; await write(() => db.doc('tasks/' + id).update({ done: on ? (term || '-') : '' })); drawWeek(); };
$('tasks').onclick = e => { const b = e.target.closest('[data-et]'); if (b) openD('task', b.dataset.et); };
$('addT').onclick = () => openD('task'); $('term').onclick = () => openD('term');

/* ---------- 입력 창 ---------- */
const BANDS = ['1만 원 미만', '1만 원대', '2만 원대', '3만 원 이상'], FOODK = ['한식', '중식', '일식', '양식', '아시아 음식', '분식', '치킨', '카페·디저트', '주점', '기타'];
/* 장소 분류. 칸 = [저장 이름, 이름, 종류, 필수, 빈 선택지 글] */
const OUT = '부산 밖', NOGU = '위치 모름', STATES = ['가 본 곳', '후보'];
const CATS = { 식당: FOODK, 공방: ['캘리그라피', '도자기', '요리', '공예', '향수·비누', '기타'], 체험: ['MT 숙소', '피크닉', '관광지', '축제', '전시', '액티비티', '기타'] };
const SIZE = ['size', '최대 인원 (명)', 'number'], BOOK = ['book', '예약 방법', 'text'], HOURS = ['hours', '운영시간과 쉬는 날', 'text'], PARK = ['park', '주차', 'text'], LANG = ['lang', '외국어 안내', 'text'], LONG = ['long', '소요 시간', 'text'];
const FIELDS = {
  식당: [['main', '메인 메뉴', 'text'], ['band', '1인 가격대', BANDS], SIZE, ['book', '예약과 단체석', 'text'], HOURS, ['diet', '채식, 할랄 등 가능한 식단', 'text'], PARK],
  공방: [['main', '만든 것 (만드는 것)', 'text'], ['fee', '1인 비용 (재료비 포함 여부)', 'text'], SIZE, LONG, LANG, ['take', '완성품 받는 날', 'text'], PARK, BOOK, HOURS],
  'MT 숙소': [SIZE, ['rooms', '방과 화장실 수', 'text'], ['fee', '총 숙박비', 'text'], PARK, ['cook', '바비큐와 취사', 'text'], ['refund', '환불 기준', 'text'], BOOK],
  피크닉: [['rule', '돗자리, 음식, 음주 가능 여부', 'text'], ['toilet', '화장실', 'text'], ['rain', '비 올 때 갈 곳', 'text'], ['hours', '이용 시간', 'text'], ['fee', '1인 비용', 'text'], SIZE, PARK],
  체험: [['fee', '1인 비용', 'text'], SIZE, LONG, LANG, PARK, BOOK, HOURS]
};
const VISIT = [['act', '언제, 어떤 활동으로 갔는지', 'text'], ['went', '간 인원 (명)', 'number'], ['good', '좋았던 점', 'text'], ['bad', '아쉬웠던 점', 'text'], ['again', '다시 가고 싶은지', ['또 가고 싶음', '고민됨', '안 감']]];
const fieldsOf = v => FIELDS[v.kind] || FIELDS[v.cat] || [];
const placeForm = v => [['cat', '분류', Object.keys(CATS), 1], ['kind', '종류', CATS[v.cat] || [], v.cat === '체험'], ['state', '가 본 곳인지', STATES, 1], ['name', '이름', 'text', 1], ['addr', '동네나 주소 (예: 남산동, 경주시)', 'text', v.state !== '후보'], ['gu', '구 (고르면 지도에 표시됩니다)', [...busan.map(b => b.n).sort(), OUT], 0, '아직 모름'],
  ...(v.state === '후보' ? [] : VISIT), ...fieldsOf(v), ['memo', v.state === '후보' ? '메모 (더 확인할 것)' : '메모', 'long'], ['url', '지도 링크 (없으면 이름으로 검색)', 'url']];
const KINDS = {
  term: { title: '개강일', help: '바꾸면 지난 학기 체크가 모두 풀리고 새 학기로 시작합니다.', f: () => [['start', '개강일', 'date', 1]] },
  task: { title: '할 일', col: 'tasks', list: () => tasks, f: () => [['text', '할 일', 'text', 1], ['week', '주차', Array.from({ length: 16 }, (_, i) => String(i + 1)), 1], ['role', '담당', ROLES, 1], ['art', '근거 조항 번호 (예: 28 또는 27-1)', 'text']], blank: () => ({ week: String(week), role: $('role').value || ROLES[7] }) },
  food: { title: '장소', col: 'foods', help: '별표(*)만 채워도 저장됩니다. 부원의 이름이나 연락처는 적지 마세요.', list: () => foods, f: placeForm, blank: () => ({ cat: cat || '식당', state: $('fs').value || STATES[0], gu: gu === NOGU ? '' : gu }) },
  ask: { title: '빈칸', col: 'manual', list: () => [], help: '이 사이트를 보는 집행부 모두에게 보입니다. 전화번호, 계좌번호, 비밀번호, 부원 이름은 적지 마세요.', f: () => [['text', askOf(D.id), 'long', 1]] },
  link: { title: '자료 링크', col: 'links', list: () => links, f: () => [['name', '자료 이름', 'text', 1], ['url', '주소 (https://)', 'url', 1], ['memo', '설명', 'text']], blank: () => ({}) }
};
function openD(kind, id, vals) {
  const K = KINDS[kind], old = id && K.list().find(x => x.id === id);
  if (id && !old && !vals) return;
  const v = vals || (kind === 'term' ? { start: term } : old ? { ...old } : K.blank());
  D = { kind, id: id || '', vals: { ...v } };
  $('dh').textContent = kind === 'term' ? K.title : kind === 'ask' ? '빈칸 채우기' : K.title + (id ? ' 고치기' : ' 추가');
  drawD(); $('ddel').hidden = !id || (kind === 'ask' && !answers[id]); $('ddel').textContent = '삭제'; if (!$('dlg').open) $('dlg').showModal();
}
function drawD() {
  const K = KINDS[D.kind], v = D.vals;
  $('dfs').innerHTML = (K.help ? `<p class="mut" style="margin:0">${K.help}</p>` : '') + K.f(v).map(([k, n, t, r, none]) => { const a = `id="d-${k}" data-k="${k}" ${r ? 'required' : ''}`, x = esc(v[k]); return `<label>${n}${r && D.kind === 'food' ? ' *' : ''}${Array.isArray(t) ? `<select ${a}><option value="">${none || '고르기'}</option>${t.map(o => `<option ${String(v[k]) === o ? 'selected' : ''}>${o}</option>`).join('')}</select>` : t === 'long' ? `<textarea ${a} maxlength="${D.kind === 'ask' ? 3000 : 500}">${x}</textarea>` : `<input ${a} type="${t}" ${t === 'number' ? 'min="0"' : t === 'url' ? 'pattern="https://.*" title="https:// 로 시작하는 주소"' : 'maxlength="200"'} value="${x}">`}</label>`; }).join('');
}
$('dfs').oninput = e => {
  const k = e.target.dataset.k; if (!D || !k) return; D.vals[k] = e.target.value;
  if (D.kind === 'food' && ['cat', 'kind', 'state'].includes(k)) { if (k === 'cat') D.vals.kind = ''; drawD(); $('d-' + k).focus(); }
};
$('dlg').onclose = () => D = null; $('dno').onclick = () => $('dlg').close();
$('ddel').onclick = async () => { if ($('ddel').textContent === '삭제') { $('ddel').textContent = '한 번 더 누르면 삭제됩니다'; return; } const { kind, id } = D; if (await write(() => db.doc(KINDS[kind].col + '/' + id).delete())) $('dlg').close(); };
$('df').onsubmit = async e => {
  e.preventDefault(); const { kind, id, vals } = D, K = KINDS[kind], o = {};
  if (kind === 'ask' && !String(vals.text || '').trim()) return; K.f(vals).forEach(([k, , t]) => { const s = String(vals[k] ?? '').trim(); o[k] = t === 'number' ? (s === '' ? null : +s) : s; });
  if (kind === 'task') { o.week = +o.week; o.art = o.art.replace(/제|\s/g, '').replace(/조의/, '-').replace(/조$/, ''); }
  $('dok').disabled = true;
  const ok = await write(() => kind === 'term' ? db.doc('meta/term').set({ start: o.start }) : kind === 'ask' ? db.doc('manual/' + id).set({ text: o.text, at: Date.now() }) : id ? db.doc(K.col + '/' + id).update(o) : db.doc(K.col + '/' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8)).set({ ...o, order: Date.now() }));
  $('dok').disabled = false; if (ok) { if (kind === 'term') picked = false; $('dlg').close(); say('저장했습니다.'); }
};
async function write(fn) { if (!db) { say('지금은 저장할 수 없습니다.'); return false; } try { await fn(); return true; } catch (e) { console.error(e); say('저장하지 못했습니다. 인터넷 연결을 확인하고 다시 해 주세요.'); return false; } }

/* ---------- 양식 ---------- */
let form = FORMS[0];
const val = (f, k) => (F[f.id] ||= {})[k];
const won = s => +String(s ?? '').replace(/[^\d.-]/g, '') || 0;
const total = (f, x) => x[3].includes('금액') ? (val(f, x[0]) || []).reduce((a, r) => a + won(r[x[3].indexOf('금액')]), 0) : null;
function drawForm() {
  const f = form; $('flist').innerHTML = FORMS.map(x => `<li><a href="#form-${x.id}" ${x === f ? 'aria-current="page"' : ''}>${x.name}</a></li>`).join('');
  $('fbody').innerHTML = `<h2 style="font-size:28px">${f.name}</h2>${f.head ? '<div class="meta"></div>' : `<div class="meta">${[['작성', f.who], ['기한', f.due], ['보존', f.keep], ['문서 등급', f.grade]].map(([a, b]) => `<div><span>${a}</span>${b}</div>`).join('')}</div>`}<p>${f.tip}${f.art ? ` <a href="#a${f.art}">${artName(f.art)} 보기</a>` : ''}</p>`
    + (f.blank ? f.note + `` : `<div class="fields">${f.fields.map(x => { const [k, n, t, ph] = x, v = val(f, k); if (t === 'rows') return `<div class="full" data-r="${k}"><b style="font-weight:500;font-size:15px">${n}</b>${rowsHtml(f, x)}</div>`; const a = `id="f-${f.id}-${k}" data-k="${k}" placeholder="${ph || ''}"`; return `<label class="${t === 'long' ? 'full' : ''}">${n}${t === 'long' ? `<textarea ${a}>${esc(v)}</textarea>` : `<input type="${t}" ${a} value="${esc(v)}">`}</label>`; }).join('')}</div>`)
    + `<div class="row">${f.notice || f.main ? '' : `<button class="p" id="fdoc" ${downloads ? '' : 'disabled'}>${f.blank ? '내부용 (워드)' : '워드 파일'} 받기</button>`}${f.file ? `<button id="ffile" class="${f.main ? 'p' : ''}" ${downloads ? '' : 'disabled'}>${f.file[2]} 받기</button>` : ''}${f.blank ? '' : `<button id="fcopy" class="${f.notice ? 'p' : ''}">글로 복사</button><button class="t" id="fclr">모두 지우기</button>`}</div>`
    + (f.notice ? `<pre id="fpre" style="white-space:pre-wrap;background:var(--soft);padding:18px;font:inherit;margin:20px 0 0">${esc(plain(f))}</pre>` : downloads ? '' : '<p class="mut" id="fnd" style="margin-top:10px">파일을 받을 수 없는 화면입니다.</p>');
}
function rowsHtml(f, x) { const [k, , , c] = x, r = val(f, k)?.length ? val(f, k) : (F[f.id][k] = [c.map(() => '')]), t = total(f, x); return r.map((q, i) => `<div class="rw">${c.map((n, j) => `<input id="f-${f.id}-${k}-${i}-${j}" data-i="${i}" data-j="${j}" aria-label="${n} ${i + 1}" placeholder="${n}" value="${esc(q[j])}">`).join('')}</div>`).join('') + `<div class="row"><button class="t" data-add="${k}">줄 추가</button>${t === null ? '' : `<span data-sum>합계 ${t.toLocaleString()}원</span>`}</div>`; }
$('fbody').oninput = e => {
  const f = form, el = e.target, R = el.closest('[data-r]');
  if (R) { const x = f.fields.find(q => q[0] === R.dataset.r), r = val(f, x[0])[+el.dataset.i], c = x[3]; r[+el.dataset.j] = el.value;
    const u = c.indexOf('단가'), n = c.indexOf('수량'), m = c.indexOf('금액');
    if (u >= 0 && (+el.dataset.j === u || +el.dataset.j === n) && r[u] && r[n]) { r[m] = String(won(r[u]) * won(r[n])); $(`f-${f.id}-${x[0]}-${el.dataset.i}-${m}`).value = r[m]; }
    const s = R.querySelector('[data-sum]'); if (s) s.textContent = `합계 ${total(f, x).toLocaleString()}원`;
  } else if (el.dataset.k) (F[f.id] ||= {})[el.dataset.k] = el.value;
  if (f.notice) $('fpre').textContent = plain(f);
};
$('fbody').onclick = async e => {
  const b = e.target.closest('button'); if (!b) return; const f = form;
  if (b.dataset.add) { const x = f.fields.find(q => q[0] === b.dataset.add), R = b.closest('[data-r]'); val(f, x[0]).push(x[3].map(() => '')); R.innerHTML = `<b style="font-weight:500;font-size:15px">${x[1]}</b>` + rowsHtml(f, x); $(`f-${f.id}-${x[0]}-${val(f, x[0]).length - 1}-0`).focus(); }
  if (b.id === 'fclr') { if (b.textContent !== '한 번 더 누르면 지웁니다') { b.textContent = '한 번 더 누르면 지웁니다'; return; } F[f.id] = {}; drawForm(); }
  if (b.id === 'fcopy') { try { await navigator.clipboard.writeText(plain(f)); say('복사했습니다.'); } catch { say('복사하지 못했습니다.'); } }
  if (b.id === 'ffile') { b.disabled = true; try { await downloads.save({ filename: f.file[1], data: await schoolFile(f.file[0]) }); } catch (err) { console.error(err); if (err.code !== 'declined') say('파일을 받지 못했습니다. 다시 눌러 주세요.'); } b.disabled = false; }
  if (b.id === 'fdoc') { b.disabled = true; try { const data = await makeDoc(f); await downloads.save({ filename: `GAC_${f.name}${val(f, 'name') ? '_' + val(f, 'name').replace(/[\\/:*?"<>|]/g, ' ') : ''}.docx`, data }); } catch (err) { console.error(err); if (err.code !== 'declined') say('파일을 받지 못했습니다. 다시 눌러 주세요.'); } b.disabled = false; }
};
const show = (t, v) => !v ? '' : t === 'datetime-local' ? v.replace(/^(\d+)-0?(\d+)-0?(\d+)T/, '$1. $2. $3. ') : v;
function plain(f) {
  const v = k => val(f, k) || '';
  if (f.head) return f.head + '\n' + f.fields.map(x => `${x[1]}: ${v(x[0])}`).join('\n');
  if (f.notice) return `📢 [GAC] 활동 안내 — ${v('name') || '활동명'}\n\n안녕하세요, GAC 부원 여러분!\n이번 활동에 대해 안내드립니다.\n\n📅 일시: ${v('when')}\n📍 장소: ${v('place')}\n🎯 활동: ${v('body')}\n💰 예상 참가비: ${v('fee') ? v('fee') + '원' : ''}\n🗳️ 참가 투표: ${v('link')}\n⏰ 투표 마감: ${v('until')}${v('etc') ? '\n📌 기타 안내: ' + v('etc') : ''}\n\n많은 관심과 참여 부탁드립니다!`;
  return `[GAC ${f.name}]\n` + f.fields.map(x => x[2] === 'rows' ? `\n${x[1]}\n` + (v(x[0]) || []).filter(r => r.some(Boolean)).map(r => '- ' + r.map((c, i) => c && `${x[3][i]} ${c}`).filter(Boolean).join(', ')).join('\n') + (total(f, x) ? `\n합계 ${total(f, x).toLocaleString()}원` : '') : `${x[1]}: ${show(x[2], v(x[0]))}`).join('\n');
}
const getDocx = () => window.docx ? Promise.resolve(window.docx) : new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'vendor/docx.js'; s.onload = () => ok(window.docx); s.onerror = no; document.head.append(s); });
async function makeDoc(f) {
  const X = await getDocx(), font = { ascii: 'Malgun Gothic', eastAsia: 'Malgun Gothic', hAnsi: 'Malgun Gothic' };
  const P = (s, o = {}) => String(s ?? '').split('\n').map(t => new X.Paragraph({ alignment: o.a, spacing: { before: o.b || 30, after: o.f || 30 }, children: [new X.TextRun({ text: t, bold: o.bold, size: o.size || 20, font })] }));
  const W = f.blank ? 14400 : 9640;
  const cell = (s, w, o = {}) => new X.TableCell({ width: { size: w, type: 'dxa' }, verticalAlign: 'center', shading: o.head ? { fill: 'EDEDED', type: 'clear', color: 'auto' } : undefined, margins: { left: 90, right: 90, top: 40, bottom: 40 }, children: P(s, { bold: o.head, a: o.a, size: o.size }) });
  const table = (rows, ws) => new X.Table({ width: { size: W, type: 'dxa' }, columnWidths: ws, layout: 'fixed', rows });
  const tr = (c, o = {}) => new X.TableRow({ children: c, tableHeader: o.h, cantSplit: true, height: o.ht ? { value: o.ht, rule: 'atLeast' } : undefined });
  const out = [...P(`GAC ${f.name}`, { bold: true, size: 34, a: 'center', f: 160 })];
  const a = W / 5; out.push(table([tr(APPROVAL.map(n => cell(n, a, { head: true, a: 'center' }))), tr(APPROVAL.map(() => cell('', a)), { ht: 700 })], APPROVAL.map(() => a)));
  out.push(...P(`문서 등급: ${f.grade}    보존 기간: ${f.keep}    작성일: `, { b: 140, f: 140, size: 18 }));
  if (f.blank) { const ws = [800, 1800, 2700, 900, 1500, 2100, 2700, 1900]; out.push(table([tr(f.blank.map((n, i) => cell(n, ws[i], { head: true, a: 'center' })), { h: true }), ...Array.from({ length: 55 }, (_, i) => tr(ws.map((w, j) => cell(j ? '' : i + 1, w, { a: 'center' }))))], ws)); }
  else {
    let buf = []; const flush = () => { if (buf.length) out.push(table(buf, [2200, W - 2200])); buf = []; };
    f.fields.forEach(x => { const [k, n, t, c] = x; if (t !== 'rows') { buf.push(tr([cell(n, 2200, { head: true }), cell(show(t, val(f, k)), W - 2200)], { ht: t === 'long' ? 1300 : 420 })); return; }
      flush(); out.push(...P(n, { bold: true, b: 180, f: 80 })); const w = c.map(() => Math.floor(W / c.length)), r = (val(f, k) || []).filter(q => q.some(Boolean)); while (r.length < 4) r.push(c.map(() => ''));
      out.push(table([tr(c.map((q, i) => cell(q, w[i], { head: true })), { h: true }), ...r.map(q => tr(q.map((s, i) => cell(s, w[i]))))], w)); const s = total(f, x); out.push(...P(s ? `합계 ${s.toLocaleString()}원` : '', { a: 'right', f: 160 })); });
    flush();
  }
  return X.Packer.toBlob(new X.Document({ sections: [{ properties: { page: { size: { width: 11906, height: 16838, orientation: f.blank ? 'landscape' : 'portrait' }, margin: { top: 1000, bottom: 1000, left: 1130, right: 1130 } } }, children: out }] }));
}
function drawLinks() {
  $('addL').hidden = !canWrite;
  $('links').innerHTML = links.map(l => `<div class="li"><span>${/^https:\/\//.test(l.url) ? `<a href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.name)}</a>` : esc(l.name)} <span class="mut">${esc(l.memo)}</span></span>${canWrite ? `<button class="t" data-el="${esc(l.id)}">고치기</button>` : ''}</div>`).join('') || '<div class="empty">아직 올린 링크가 없습니다.</div>';
}
$('links').onclick = e => { const b = e.target.closest('[data-el]'); if (b) openD('link', b.dataset.el); }; $('addL').onclick = () => openD('link');

/* ---------- 장소 지도 ---------- */
function drawMap(l) {
  if (!busan.length) return; const all = busan.flatMap(b => b.r.flat()), x0 = Math.min(...all.map(p => p[0])), x1 = Math.max(...all.map(p => p[0])), y0 = Math.min(...all.map(p => p[1])), y1 = Math.max(...all.map(p => p[1])), k = Math.cos(35.2 * Math.PI / 180), s = 640 / ((x1 - x0) * k), H = (y1 - y0) * s;
  const px = ([x, y]) => [(x - x0) * k * s + 5, (y1 - y) * s + 5]; $('map').setAttribute('viewBox', `0 0 650 ${Math.ceil(H + 10)}`);
  let txt = ''; const paths = busan.map(b => { const n = l.filter(f => f.gu === b.n).length, rs = b.r.map(r => r.map(px)), big = rs.reduce((a, r) => area(r) > area(a) ? r : a), [cx, cy] = mid(big), w = Math.max(...big.map(p => p[0])) - Math.min(...big.map(p => p[0]));
    if (n) txt += `<text class="c" x="${cx}" y="${cy + 6}">${w > 95 ? b.n + ' ' : ''}${n}</text>`; else if (w > 58) txt += `<text x="${cx}" y="${cy + 6}">${b.n}</text>`;
    return `<path tabindex="0" role="button" aria-pressed="${gu === b.n}" aria-label="${b.n}, 장소 ${n}곳" data-g="${b.n}" class="${n ? 'has ' : ''}${gu === b.n ? 'on' : ''}" d="${rs.map(r => 'M' + r.map(p => p.map(v => v.toFixed(1)).join(',')).join('L') + 'Z').join('')}"><title>${b.n}</title></path>`; }).join('');
  $('map').innerHTML = paths + txt;
}
const cross = (r, f) => r.reduce((a, p, i) => { const q = r[(i + 1) % r.length]; return a + f(p, q) * (p[0] * q[1] - q[0] * p[1]); }, 0);
const area = r => Math.abs(cross(r, () => 1)) / 2, mid = r => { const A = 3 * cross(r, () => 1); return [cross(r, (p, q) => p[0] + q[0]) / A, cross(r, (p, q) => p[1] + q[1]) / A]; };
const at = f => f.gu || NOGU;
function drawFood() {
  $('addF').hidden = !canWrite; const q = $('fq').value.trim().toLowerCase(), need = +$('fn').value || 0, st = $('fs').value, k = $('fk').value, band = cat === '식당' && $('fb').value;
  const inCat = c => foods.filter(f => !c || f.cat === c), info = f => fieldsOf(f).map(([x, n, t]) => [n.replace(/ \(.*/, ''), t === 'number' ? f[x] && `${f[x]}명` : f[x], x]);
  const some = inCat(cat).filter(f => (!st || f.state === st) && (!cat || !k || f.kind === k) && (!band || f.band === band) && (!need || !f.size || f.size >= need) && (!q || [f.name, f.kind, f.gu, f.addr, f.act, f.good, f.bad, f.memo, ...info(f).map(x => x[1])].join(' ').toLowerCase().includes(q)));
  const l = some.filter(f => !gu || at(f) === gu); drawMap(some);
  $('fc').innerHTML = ['', ...Object.keys(CATS)].map(c => `<button aria-pressed="${c === cat}" data-c="${c}">${c || '전체'} ${inCat(c).length}</button>`).join('');
  $('fk').hidden = !cat; $('fb').hidden = cat !== '식당';
  $('fo').innerHTML = [OUT, NOGU].map(g => `<button aria-pressed="${g === gu}" data-g="${g}">${g} ${some.filter(f => at(f) === g).length}곳</button>`).join('');
  $('fg').innerHTML = '<option value="">모든 지역</option>' + [...busan.map(b => b.n).sort(), OUT, NOGU].map(n => `<option ${n === gu ? 'selected' : ''}>${n}</option>`).join('');
  $('ftit').innerHTML = `${gu || '모든 지역'} ${l.length}곳${gu ? ' <button class="t" id="gall">전체 보기</button>' : ''}`;
  const item = f => { const where = [f.gu, f.addr].filter(Boolean).join(' ') || NOGU, look = [f.gu === OUT ? f.addr : '부산 ' + (f.gu || f.addr || ''), f.name].join(' ').replace(/\s+/g, ' ');
    return `<div class="food"><div class="row" style="justify-content:space-between"><h2>${esc(f.name)}</h2><span class="tag ${f.state === '후보' ? 'c' : ''}">${esc(f.state)}</span></div><div class="mut">${[f.cat, f.kind, where].filter(Boolean).map(esc).join(', ')}</div><dl>${info(f).map(([a, b, x]) => [a, b || (x === 'size' && need ? '확인 필요' : '')]).filter(x => x[1]).map(([a, b]) => `<div><dt>${a}</dt><dd>${esc(b)}</dd></div>`).join('')}</dl>${f.state === '후보' ? '' : [[f.act, f.went && `${f.went}명`].filter(Boolean).join(', '), f.good && '좋았던 점: ' + f.good, f.bad && '아쉬웠던 점: ' + f.bad, f.again].filter(Boolean).map(x => `<div class="mut">${esc(x)}</div>`).join('')}${f.memo ? `<p style="margin:6px 0 0;white-space:pre-line">${esc(f.memo)}</p>` : ''}<div class="row"><a href="${/^https:\/\//.test(f.url) ? esc(f.url) : 'https://map.naver.com/p/search/' + encodeURIComponent(look)}" target="_blank" rel="noopener">지도에서 열기</a>${canWrite ? `<button class="t" data-ef="${esc(f.id)}">고치기</button>` : ''}${canWrite && f.state === '후보' ? `<button class="t" data-go="${esc(f.id)}">다녀왔어요</button>` : ''}</div></div>`; };
  $('foods').innerHTML = STATES.map(x => [x, l.filter(f => f.state === x)]).filter(x => x[1].length).map(([x, a]) => `<h3 class="grp">${x} ${a.length}곳</h3>${a.map(item).join('')}`).join('')
    || `<div class="empty">${!loaded.foods && db !== false ? '불러오는 중' : foods.length ? '조건에 맞는 장소가 없습니다.' : '<h2>아직 등록된 장소가 없습니다</h2><p style="margin:8px 0 0">분류와 이름만 알면 추가할 수 있습니다. 인원과 비용까지 적어 두면 다음 활동 장소를 고를 때 도움이 됩니다.</p>'}</div>`;
}
const pick = e => { const p = e.target.closest?.('[data-g]'); if (!p) return; gu = gu === p.dataset.g ? '' : p.dataset.g; const g = p.dataset.g; drawFood(); $('map').querySelector(`[data-g="${g}"]`)?.focus({ preventScroll: true }); };
$('map').onclick = pick; $('map').onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(e); } };
$('fo').onclick = e => { const b = e.target.closest('[data-g]'); if (b) { gu = gu === b.dataset.g ? '' : b.dataset.g; drawFood(); $('fo').querySelector(`[data-g="${b.dataset.g}"]`).focus(); } };
$('fc').onclick = e => { const b = e.target.closest('[data-c]'); if (b) { cat = b.dataset.c; $('fb').value = ''; $('fk').innerHTML = '<option value="">모든 종류</option>' + (CATS[cat] || []).map(x => `<option>${x}</option>`).join(''); drawFood(); $('fc').querySelector(`[data-c="${cat}"]`).focus(); } };
$('fs').innerHTML = '<option value="">가 본 곳과 후보</option>' + STATES.map(x => `<option>${x}</option>`).join(''); $('fs').onchange = drawFood; $('fk').onchange = drawFood;
$('ftit').onclick = e => { if (e.target.id === 'gall') { gu = ''; drawFood(); } }; $('fg').onchange = () => { gu = $('fg').value; drawFood(); }; $('fq').oninput = drawFood; $('fn').oninput = drawFood; $('fb').innerHTML = '<option value="">모든 가격대</option>' + BANDS.map(b => `<option>${b}</option>`).join(''); $('fb').onchange = drawFood; $('addF').onclick = () => openD('food');
$('foods').onclick = e => { const b = e.target.closest('[data-ef]'); if (b) openD('food', b.dataset.ef); const g = e.target.closest('[data-go]'); if (g) { openD('food', g.dataset.go, { ...foods.find(f => f.id === g.dataset.go), state: STATES[0] }); $('d-act').focus(); } };

/* ---------- 회칙 ---------- */
function drawRules() {
  if (!rules) return; const q = $('rq').value.trim(), hl = s => q ? esc(s).split(esc(q)).join(`<mark>${esc(q)}</mark>`) : esc(s); let n = 0;
  $('rbody').innerHTML = rules.map((c, i) => { const l = c.a.filter(a => !q || (a.n + ' ' + a.t + ' ' + a.p.join(' ')).includes(q)); n += l.length; return l.length ? `<h2 class="ch" id="ch-${i}" style="${i ? '' : 'margin-top:0'}">${esc(c.t)}</h2>` + l.map(a => `<article id="${artId(a.n)}"><h3><span>${a.n}</span>${hl(a.t)}</h3>${a.p.map(p => `<p class="${/^[①-⑳㈀-㈎]/.test(p) ? 's' : ''}">${hl(p)}</p>`).join('')}</article>`).join('') : ''; }).join('') || '<div class="empty">찾는 말이 든 조항이 없습니다.</div>';
  $('rc').textContent = q ? `${n}개 조항` : ''; $('toc').innerHTML = rules.map((c, i) => `<a href="#ch-${i}">${esc(c.t)}</a>`).join('');
}
$('rq').oninput = drawRules;

/* ---------- 업무 매뉴얼과 사용 설명서 ----------
   내용은 manual.json, guide.json에 있고, 빈칸의 답은 저장소 manual/<빈칸 id>에 있습니다. */
const OLD = { president: ['회장단'], vice: ['회장단'], office: ['사무국장 (총무)', '사무과장 (서기)'], ops: ['사무부장 (기획)', '대외과장 (홍보)'], academic: ['학술과장'], team: ['언어팀장'] };
const asks = p => p.tasks.flatMap(t => t.ask), askOf = k => manual?.flatMap(asks).find(a => a.k === k)?.q || '내용';
const ol = l => `<ol class="st">${l.map(x => `<li>${esc(x)}</li>`).join('')}</ol>`;
function drawManual() {
  if (!manual) return; const p = manual.find(x => x.id === mp) || manual[0], hub = p.id === 'common';
  const left = x => asks(x).filter(a => !answers[a.k]).length;
  $('mlist').innerHTML = manual.map(x => `<li><a href="#manual-${x.id}" ${x === p ? 'aria-current="page"' : ''}>${x.name}</a></li>`).join('');
  const mine = tasks.filter(t => (OLD[p.id] || []).includes(t.role)).sort((a, b) => a.week - b.week || (a.order || 0) - (b.order || 0)), n = left(p);
  $('mbody').innerHTML = `<h2 style="font-size:28px">${p.name}</h2>${p.meta.length ? `<div class="meta">${p.meta.map(([a, b]) => `<div><span>${a}</span>${b}</div>`).join('')}</div>` : ''}<p${p.meta.length ? '' : ' style="margin-top:12px"'}>${p.intro}</p>`
    + (['office', 'ops'].includes(p.id) ? '<p class="note">두 직책으로 합치는 개정 초안을 기준으로 썼습니다. 의결 여부는 아직 확인되지 않았습니다. 의결 전에는 지금 규정의 두 직책이 일을 나눠 맡습니다.</p>' : '')
    + (asks(p).length ? `<p class="mut">${n ? `실제로 일해 본 사람이 채울 빈칸이 ${n}개 남았습니다.` : loaded.manual ? '빈칸을 모두 채웠습니다.' : ''}</p>` : '')
    + (p.first.length ? `<h3 class="mh">맡은 첫 주에 할 일</h3>${ol(p.first)}` : '')
    + `<h3 class="mh">${hub ? '차례' : '맡는 일과 기한'}</h3><div class="ix">${p.tasks.map(t => `<a href="#manual-${p.id}.${t.id}"><b>${t.t}</b><span>${t.when}</span></a>`).join('')}</div>`
    + (mine.length ? `<details class="sem"><summary>한 학기 일정 보기 (${mine.length}개)</summary>${mine.map(t => `<div><b>${+t.week}주차</b><span>${esc(t.text)}</span></div>`).join('')}<p class="mut">주차별 업무에 있는 할 일입니다. 거기에서 고치면 여기도 바뀝니다.</p></details>` : '')
    + p.tasks.map(t => `<article id="manual-${p.id}.${t.id}"><h3>${t.t}</h3><p class="mut mw">${t.when}</p>${ol(t.steps)}${t.note ? `<p class="nt">${esc(t.note)}</p>` : ''}`
      + (t.forms.length || t.arts.length ? `<p class="lk">${[...t.forms.map(f => `<a href="#form-${f}">${FORMS.find(x => x.id === f).name}</a>`), ...t.arts.map(a => `<a href="#a${a}">${artName(a)}</a>`)].join('')}</p>` : '')
      + t.ask.map(a => { const v = answers[a.k]; return `<div class="ask${v ? ' ok' : ''}"><div><b>${esc(a.q)}</b>${v ? `<p>${esc(v.text)}</p>` : `<span class="mut">${loaded.manual ? '아직 비어 있음' : db === false ? '저장된 답을 불러올 수 없습니다.' : '불러오는 중'}</span>`}</div>${canWrite && loaded.manual ? `<button class="${v ? 't' : ''}" data-ask="${a.k}" aria-label="${esc(a.q)} ${v ? '고치기' : '채우기'}">${v ? '고치기' : '채우기'}</button>` : ''}</div>`; }).join('') + '</article>').join('')
    + (p.hand.length ? `<h3 class="mh">다음 사람에게 넘길 것</h3><ul class="st">${p.hand.map(x => `<li>${esc(x)}</li>`).join('')}</ul><p><a href="#manual-common.handover">업무 넘겨주기 순서 보기</a></p>` : '');
}
$('mbody').onclick = e => { const b = e.target.closest('[data-ask]'); if (b) openD('ask', b.dataset.ask, { text: answers[b.dataset.ask]?.text || '' }); };
function drawGuide() {
  if (!guide) return;
  $('glist').innerHTML = guide.parts.map(x => `<li><a href="#guide-${x.id}">${x.t}</a></li>`).join('');
  $('gbody').innerHTML = `<h2>이럴 때는 여기로</h2><div class="ix" style="margin-top:12px">${guide.cases.map(([a, b, h]) => `<a href="#${h}"><b>${a}</b><span>${b}</span></a>`).join('')}</div>`
    + guide.parts.map(x => `<article id="guide-${x.id}"><h3>${x.t}</h3>${/^(trouble|never)$/.test(x.id) ? `<ul class="st">${x.steps.map(y => `<li>${esc(y)}</li>`).join('')}</ul>` : ol(x.steps)}${x.note ? `<p class="nt">${esc(x.note)}</p>` : ''}${x.go ? `<p class="lk"><a href="#${x.go}">${x.t} 열기</a></p>` : ''}</article>`).join('');
}

/* ---------- 화면 이동 ---------- */
function route() {
  let h = location.hash.slice(1) || 'week', v = h, m;
  if ((m = h.match(/^form-(.+)$/))) { v = 'forms'; form = FORMS.find(f => f.id === m[1]) || FORMS[0]; }
  else if ((m = h.match(/^manual-(\w+)/))) { v = 'manual'; mp = m[1]; } else if (/^guide-/.test(h)) v = 'guide';
  else if (/^(a\d|ch-)/.test(h)) v = 'rules'; if (h === 'manual') mp = 'common'; if (!$('v-' + v)) v = 'week';
  if (/^(notice|work|talk)-/.test(h)) v = h.split('-')[0]; showClub(v, h);
  for (const s of ['week', 'notice', 'work', 'talk', 'manual', 'forms', 'food', 'rules', 'guide', 'me']) { $('v-' + s).hidden = s !== v; document.querySelector(`nav a[href="#${s}"]`).toggleAttribute('aria-current', s === v); }
  if (v === 'forms') { drawForm(); drawLinks(); getDocx().catch(() => {}); } if (v === 'food') drawFood(); if (v === 'manual') drawManual();
  if (v === 'rules' && v !== h) { if (rules && $('rq').value && !document.getElementById(h)) { $('rq').value = ''; drawRules(); } document.querySelectorAll('.hit').forEach(x => x.classList.remove('hit')); const el = document.getElementById(h); if (el) { if (h[0] === 'a') el.classList.add('hit'); el.scrollIntoView(); } }
  else { const el = v !== h && /^(manual|guide)/.test(h) && document.getElementById(h); el ? el.scrollIntoView() : scrollTo(0, 0); }
}
const json = u => fetch(u).then(r => { if (!r.ok) throw Error(u); return r.json(); });
json('busan.json').then(r => { busan = r; drawFood(); }).catch(() => say('지도를 불러오지 못했습니다.'));

/* ---------- 저장소 ---------- */
const redraw = () => { drawWeek(); if (!$('v-food').hidden) drawFood(); if (!$('v-manual').hidden) drawManual(); drawLinks(); };
function offline(t) { $('off').textContent = t; $('off').hidden = !t; }
function setDocs(c, list) {
  loaded[c] = true; const by = (x, y) => (x.order || 0) - (y.order || 0);
  if (c === 'tasks') tasks = list;
  if (c === 'foods') foods = list.map(f => ({ ...f, cat: f.cat || '식당', state: f.state || STATES[0] })).sort((x, y) => by(y, x));
  if (c === 'links') links = list.sort(by);
  if (c === 'manual') answers = Object.fromEntries(list.map(x => [x.id, x]));
  if (c === 'meta') { const t = list.find(x => x.id === 'term')?.start || ''; term = /^\d{4}-\d\d-\d\d$/.test(t) ? t : ''; }
  redraw();
}
function setContent(name, data) {
  if (name === 'rules') { rules = data; drawRules(); } if (name === 'manual') { manual = data; drawManual(); } if (name === 'guide') { guide = data; drawGuide(); }
}

'use strict';
/* 손상사진 앱 — 화면
   주소(#) 구조
     #/                     교량 목록
     #/f/<교량>             도면 목록 · 검색 · 내보내기
     #/f/<교량>/d/<도면>    그 도면의 손상 목록
     #/f/<교량>/k/<번호>    손상 하나 — 촬영 · 사진 · 메모 */

const view = document.getElementById('view');
const titleEl = document.getElementById('title');
const backBtn = document.getElementById('back');
const toastEl = document.getElementById('toast');
const viewer = document.getElementById('viewer');
const viewerImg = document.getElementById('viewerImg');
const pickPkg = document.getElementById('pickPkg');
const pickCam = document.getElementById('pickCam');
const pickGal = document.getElementById('pickGal');

const enc = encodeURIComponent;
const go = hash => { location.hash = hash; };

/* ---------- 공통 ---------- */
let urls = [];
function objUrl(b) { const u = URL.createObjectURL(b); urls.push(u); return u; }
function clearUrls() { urls.forEach(u => URL.revokeObjectURL(u)); urls = []; }

let toastTimer = 0;
function toast(msg, ms = 2600) {
  toastEl.textContent = msg; toastEl.hidden = false;
  clearTimeout(toastTimer);
  if (ms) toastTimer = setTimeout(() => { toastEl.hidden = true; }, ms);
}

function setHeader(title, backHash) {
  titleEl.textContent = title;
  backBtn.hidden = !backHash;
  backBtn.onclick = backHash ? () => go(backHash) : null;
}

function pick(input) {
  return new Promise(res => {
    input.value = '';
    input.onchange = () => res([...input.files]);
    input.click();
  });
}

function readText(file) {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result); r.onerror = () => rej(r.error);
    r.readAsText(file, 'utf-8');
  });
}

function download(blob, name) {
  const u = URL.createObjectURL(blob);
  const a = h('a', { href: u, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(u), 120000);
}

const facPhotos = fid => dbIdx('photo', 'fac', fid);
const facExtras = fid => dbIdx('extra', 'fac', fid);
const facNotes = fid => dbIdx('note', 'fac', fid);

function countMap(photos) {
  const m = new Map();
  for (const p of photos) m.set(p.key, (m.get(p.key) || 0) + 1);
  return m;
}

/* 사진이 필요 없는 행(전차오기)은 진행률에서 뺀다 */
const needsPhoto = d => d.st !== '전차오기';

function sizeText(d) {
  const out = [];
  if (d.cw) out.push('폭 ' + d.cw + '㎜');
  if (d.l && d.b) out.push(d.l + '×' + d.b + 'm');
  else if (d.l) out.push('L ' + d.l + 'm');
  if (d.ea && d.ea !== '1') out.push(d.ea + '개');
  if (d.qty) out.push(d.qty + ' ' + d.unit);
  if (d.dep) out.push('깊이 ' + d.dep + '㎜');
  return out.join(' · ');
}

function stTag(st) {
  if (!st) return null;
  const cls = { '신규': 'tag new', '기존': 'tag old', '보수': 'tag fix', '전차오기': 'tag err', '현장추가': 'tag add' }[st] || 'tag';
  return h('span', { class: cls, text: st });
}

function badge(n) {
  return h('span', { class: n ? 'badge on' : 'badge', text: n ? '📷 ' + n : '미촬영' });
}

function damageRow(fac, d, n) {
  return h('a', { class: 'row', href: '#/f/' + enc(fac.id) + '/k/' + enc(d.key) },
    h('div', { class: 'row-main' },
      h('div', { class: 'row-top' }, h('b', { text: d.key }), stTag(d.st)),
      h('div', { class: 'row-txt', text: [d.loc, d.txt].filter(Boolean).join(' · ') }),
      h('div', { class: 'row-sub', text: d.size != null ? d.size : sizeText(d) })),
    badge(n));
}

/* 신규(현장추가) 손상을 망도 행과 같은 모양으로 */
function extraAsDamage(x) {
  return { key: x.key, d: x.d, n: x.n, loc: x.loc, txt: x.txt || '(손상내용 미입력)', size: x.size || '', st: '현장추가', extra: true };
}

/* ---------- 교량 목록 ---------- */
async function viewHome() {
  setHeader('손상사진', null);
  const facs = await dbAll('fac');
  const list = h('div', { class: 'list' });
  for (const f of facs.sort((a, b) => a.name.localeCompare(b.name, 'ko'))) {
    const photos = await facPhotos(f.id);
    const cm = countMap(photos);
    const need = f.damages.filter(needsPhoto);
    const done = need.filter(d => cm.get(d.key)).length;
    const unexp = photos.filter(p => p.id > (f.lastExportId || 0)).length;
    list.append(h('a', { class: 'card', href: '#/f/' + enc(f.id) },
      h('div', { class: 'card-title', text: f.name }),
      h('div', { class: 'card-sub', text: `촬영 ${done} / ${need.length}건 · 사진 ${photos.length}장` }),
      unexp ? h('div', { class: 'warn', text: `내보내지 않은 사진 ${unexp}장` }) : null));
  }
  if (!facs.length) list.append(h('p', { class: 'muted', text: '아직 불러온 망도 자료가 없습니다. 아래 버튼으로 망도 자료(JSON)를 불러오세요.' }));

  const est = navigator.storage && navigator.storage.estimate ? await navigator.storage.estimate() : null;
  view.replaceChildren(
    list,
    h('button', { class: 'btn primary', type: 'button', onclick: importPackage, text: '망도 자료 불러오기' }),
    h('p', { class: 'note', text: '사진은 이 휴대폰 안에만 저장되고 어디로도 보내지지 않습니다. 현장이 끝나면 꼭 「ZIP 내보내기」를 하세요. 크롬에서 사이트 데이터를 지우면 사진도 함께 지워집니다.' }),
    h('p', { class: 'muted small', text: `버전 ${APP_VER}` + (est ? ` · 사용 ${(est.usage / 1048576).toFixed(0)}MB / 여유 약 ${((est.quota - est.usage) / 1073741824).toFixed(1)}GB` : '') }));
}

async function importPackage() {
  const files = await pick(pickPkg);
  if (!files.length) return;
  try {
    if (files[0].size > 30 * 1048576) throw new Error('파일이 너무 큽니다');
    const fac = parsePackage(await readText(files[0]));
    const old = await dbGet('fac', fac.id);
    if (old) {
      if (!confirm(`「${fac.name}」 자료가 이미 있습니다.\n새 망도로 바꿀까요? (찍은 사진·메모는 그대로 남습니다)`)) return;
      fac.lastExportId = old.lastExportId || 0;
    }
    await dbPut('fac', fac);
    toast(`${fac.name} — 손상 ${fac.damages.length}건을 불러왔습니다`);
    go('#/f/' + enc(fac.id));
  } catch (e) {
    alert('불러오기 실패: ' + e.message);
  }
}

/* ---------- 교량: 도면 목록 · 검색 ---------- */
async function viewFacility(fac) {
  setHeader(fac.name, '#/');
  const photos = await facPhotos(fac.id);
  const extras = await facExtras(fac.id);
  const cm = countMap(photos);
  const need = fac.damages.filter(needsPhoto);
  const done = need.filter(d => cm.get(d.key)).length;
  const unexp = photos.filter(p => p.id > (fac.lastExportId || 0)).length;

  const all = fac.damages.concat(extras.map(extraAsDamage));
  const results = h('div', { class: 'list' });
  const dwgList = h('div', { class: 'list' });
  let onlyTodo = sessionStorage.getItem('todo') === '1';

  function renderDrawings() {
    dwgList.replaceChildren();
    for (const dw of fac.drawings) {
      const ds = all.filter(d => d.d === dw.no);
      const nd = ds.filter(needsPhoto);
      const dn = nd.filter(d => cm.get(d.key)).length;
      if (onlyTodo && dn === nd.length) continue;
      const pct = nd.length ? Math.round(dn / nd.length * 100) : 100;
      dwgList.append(h('a', { class: 'row', href: '#/f/' + enc(fac.id) + '/d/' + enc(dw.no) },
        h('div', { class: 'row-main' },
          h('div', { class: 'row-top' }, h('b', { text: dw.no }), h('span', { class: 'row-txt', text: dw.title })),
          h('div', { class: 'bar' }, h('i', { style: null }))),
        h('span', { class: dn === nd.length ? 'badge on' : 'badge', text: `${dn}/${nd.length}` })));
      dwgList.lastChild.querySelector('.bar i').style.width = pct + '%';
    }
    if (!dwgList.childElementCount) dwgList.append(h('p', { class: 'muted', text: '남은 도면이 없습니다' }));
  }

  const search = h('input', { type: 'search', class: 'search', placeholder: '번호·손상내용·위치 검색 (예: 055-4, 망상균열, P3)', value: sessionStorage.getItem('q:' + fac.id) || '' });
  function renderSearch() {
    const q = search.value.trim();
    sessionStorage.setItem('q:' + fac.id, q);
    results.replaceChildren();
    dwgList.hidden = !!q; filterBtn.hidden = !!q;
    if (!q) return;
    const words = q.split(/\s+/);
    const hit = all.filter(d => words.every(w => (d.key + ' ' + d.loc + ' ' + d.txt + ' ' + d.st).includes(w)));
    hit.slice(0, 200).forEach(d => results.append(damageRow(fac, d, cm.get(d.key) || 0)));
    if (!hit.length) results.append(h('p', { class: 'muted', text: '찾는 손상이 없습니다' }));
    else if (hit.length > 200) results.append(h('p', { class: 'muted', text: `${hit.length}건 중 200건만 보입니다` }));
  }
  search.addEventListener('input', renderSearch);

  const filterBtn = h('button', { class: 'btn small', type: 'button' });
  const setFilterText = () => { filterBtn.textContent = onlyTodo ? '전체 도면 보기' : '미촬영 남은 도면만 보기'; };
  filterBtn.addEventListener('click', () => {
    onlyTodo = !onlyTodo; sessionStorage.setItem('todo', onlyTodo ? '1' : '0');
    setFilterText(); renderDrawings();
  });
  setFilterText();

  view.replaceChildren(
    h('div', { class: 'summary' },
      h('div', { text: `촬영 ${done} / ${need.length}건` + (extras.length ? ` · 현장추가 ${extras.length}건` : '') }),
      h('div', { text: `사진 ${photos.length}장` }),
      unexp ? h('div', { class: 'warn', text: `내보내지 않은 사진 ${unexp}장` }) : h('div', { class: 'ok', text: '모두 내보냄' })),
    h('button', { class: 'btn primary', type: 'button', onclick: () => exportZip(fac), text: 'ZIP 내보내기 (사진 전체)' }),
    search, results, filterBtn, dwgList,
    h('p', { class: 'muted small', text: `망도: ${fac.source || '-'} · 만든 날 ${fac.made || '-'}` }),
    h('button', { class: 'btn danger', type: 'button', onclick: () => deleteFacility(fac), text: '이 교량 자료·사진 모두 지우기' }));
  renderDrawings();
  renderSearch();
}

async function deleteFacility(fac) {
  const photos = await facPhotos(fac.id);
  const unexp = photos.filter(p => p.id > (fac.lastExportId || 0)).length;
  const typed = prompt(`「${fac.name}」의 망도 자료와 사진 ${photos.length}장을 지웁니다.` +
    (unexp ? `\n⚠ 내보내지 않은 사진이 ${unexp}장 있습니다.` : '') +
    `\n되돌릴 수 없습니다. 지우려면 교량 이름을 그대로 적으세요.`);
  if (typed !== fac.name) { if (typed != null) alert('이름이 달라 지우지 않았습니다'); return; }
  for (const p of photos) await dbDel('photo', p.id);
  for (const x of await facExtras(fac.id)) await dbDel('extra', x.id);
  for (const n of await facNotes(fac.id)) await dbDel('note', n.id);
  await dbDel('fac', fac.id);
  toast('지웠습니다');
  go('#/');
}

/* ---------- 도면: 손상 목록 ---------- */
async function viewDrawing(fac, no) {
  const dw = fac.drawings.find(d => d.no === no);
  if (!dw) return go('#/f/' + enc(fac.id));
  setHeader(dw.no + ' ' + dw.title, '#/f/' + enc(fac.id));
  const photos = await facPhotos(fac.id);
  const extras = (await facExtras(fac.id)).filter(x => x.d === no);
  const cm = countMap(photos);
  const ds = fac.damages.filter(d => d.d === no).sort((a, b) => numOf(a.n) - numOf(b.n));
  const xs = extras.map(extraAsDamage).sort((a, b) => numOf(a.n) - numOf(b.n));

  const known = new Set(ds.concat(xs).map(d => d.key));
  const orphanKeys = [...new Set(photos.filter(p => p.d === no && !known.has(p.key)).map(p => p.key))];

  const list = h('div', { class: 'list' });
  ds.forEach(d => list.append(damageRow(fac, d, cm.get(d.key) || 0)));
  if (xs.length) {
    list.append(h('h2', { text: '현장에서 추가한 신규 손상' }));
    xs.forEach(d => list.append(damageRow(fac, d, cm.get(d.key) || 0)));
  }
  if (orphanKeys.length) {
    list.append(h('h2', { text: '⚠ 새 망도에 없는 번호의 사진' }));
    orphanKeys.forEach(k => list.append(damageRow(fac,
      { key: k, d: no, n: '', loc: '', txt: '망도가 바뀌어 이 번호가 없어졌습니다', size: '', st: '' }, cm.get(k))));
  }
  view.replaceChildren(list,
    h('button', { class: 'btn', type: 'button', onclick: () => addExtra(fac, no), text: '+ 망도에 없는 신규 손상 추가' }));
}

async function addExtra(fac, no) {
  const xs = (await facExtras(fac.id)).filter(x => x.d === no);
  let k = 1;
  while (xs.some(x => x.n === 'N' + k)) k++;
  const x = { id: fac.id + '|' + no + '-N' + k, fac: fac.id, d: no, n: 'N' + k, key: no + '-N' + k, loc: '', txt: '', size: '', t: Date.now() };
  await dbPut('extra', x);
  go('#/f/' + enc(fac.id) + '/k/' + enc(x.key));
}

/* ---------- 손상 하나: 촬영 · 사진 · 메모 ---------- */
async function viewDamage(fac, key) {
  let d = fac.damages.find(x => x.key === key);
  let extra = null;
  if (!d) {
    extra = await dbGet('extra', fac.id + '|' + key);
    if (extra) d = extraAsDamage(extra);
  }
  const photos = (await facPhotos(fac.id)).filter(p => p.key === key).sort((a, b) => a.t - b.t || a.id - b.id);
  if (!d && !photos.length) return go('#/f/' + enc(fac.id));
  const dwgNo = d ? d.d : photos[0].d;
  setHeader(key, '#/f/' + enc(fac.id) + '/d/' + enc(dwgNo));

  const parts = [];
  if (d && !extra) {
    parts.push(h('div', { class: 'info' },
      h('div', { class: 'info-top' }, h('b', { text: d.loc || '-' }), stTag(d.st)),
      h('div', { class: 'info-txt', text: d.txt }),
      h('div', { class: 'row-sub', text: sizeText(d) })));
  } else if (extra) {
    const fld = (label, prop, ph) => {
      const inp = h('input', { type: 'text', value: extra[prop] || '', placeholder: ph });
      inp.addEventListener('change', async () => { extra[prop] = inp.value.trim().slice(0, 80); await dbPut('extra', extra); toast('저장했습니다', 1200); });
      return h('label', { class: 'fld' }, h('span', { text: label }), inp);
    };
    parts.push(h('div', { class: 'info' },
      h('div', { class: 'info-top' }, h('b', { text: '현장에서 추가한 신규 손상' }), stTag('현장추가')),
      fld('위치', 'loc', '예: 교각, 바닥판하면'),
      fld('손상내용', 'txt', '예: 망상균열'),
      fld('규모', 'size', '예: 폭 0.2㎜, 1.2×0.5m')));
  } else {
    parts.push(h('div', { class: 'info warnbox', text: '새 망도에 이 번호가 없습니다. 사진을 다른 번호로 옮기려면 사진을 지우고 맞는 번호에서 다시 찍으세요.' }));
  }

  const camBtn = h('button', { class: 'btn primary big', type: 'button', text: '📷 촬영' });
  const galBtn = h('button', { class: 'btn', type: 'button', text: '갤러리에서 고르기' });
  camBtn.addEventListener('click', async () => addPhotos(fac, key, dwgNo, await pick(pickCam)));
  galBtn.addEventListener('click', async () => addPhotos(fac, key, dwgNo, await pick(pickGal)));
  parts.push(h('div', { class: 'btns' }, camBtn, galBtn));

  const grid = h('div', { class: 'grid' });
  photos.forEach((p, i) => {
    const img = h('img', { src: objUrl(p.blob), alt: '', loading: 'lazy' });
    img.addEventListener('click', () => { viewerImg.src = img.src; viewer.hidden = false; });
    const del = h('button', { class: 'del', type: 'button', text: '삭제' });
    del.addEventListener('click', async () => {
      if (!confirm(`${key} 사진 ${i + 1}을 지울까요?`)) return;
      await dbDel('photo', p.id); toast('지웠습니다', 1200); route();
    });
    grid.append(h('figure', null, img, h('figcaption', { text: `${i + 1}  ${timeText(p.t)}` }), del));
  });
  parts.push(h('h2', { text: `사진 ${photos.length}장` }), grid);

  const noteId = fac.id + '|' + key;
  const note = await dbGet('note', noteId);
  const ta = h('textarea', { rows: 3, placeholder: '현장 메모 (예: 균열 진전, 폭 0.3㎜로 커짐, 보수됨)' });
  ta.value = note ? note.text : '';
  ta.addEventListener('change', async () => {
    const text = ta.value.trim().slice(0, 500);
    if (text) await dbPut('note', { id: noteId, fac: fac.id, key, text, t: Date.now() });
    else await dbDel('note', noteId);
    toast('메모 저장', 1200);
  });
  parts.push(h('label', { class: 'fld' }, h('span', { text: '현장 메모' }), ta));

  // 같은 도면의 앞·뒤 손상으로
  const xs = (await facExtras(fac.id)).filter(x => x.d === dwgNo).map(extraAsDamage);
  const seq = fac.damages.filter(x => x.d === dwgNo).concat(xs).sort((a, b) => numOf(a.n) - numOf(b.n));
  const idx = seq.findIndex(x => x.key === key);
  const nav = h('div', { class: 'btns' });
  if (idx > 0) nav.append(h('a', { class: 'btn', href: '#/f/' + enc(fac.id) + '/k/' + enc(seq[idx - 1].key), text: '‹ ' + seq[idx - 1].key }));
  if (idx >= 0 && idx < seq.length - 1) nav.append(h('a', { class: 'btn', href: '#/f/' + enc(fac.id) + '/k/' + enc(seq[idx + 1].key), text: seq[idx + 1].key + ' ›' }));
  parts.push(nav);

  if (extra) {
    parts.push(h('button', {
      class: 'btn danger', type: 'button', text: '이 신규 손상 지우기', onclick: async () => {
        if (!confirm(`${key} 신규 손상과 사진 ${photos.length}장을 지울까요?`)) return;
        for (const p of photos) await dbDel('photo', p.id);
        await dbDel('extra', extra.id); await dbDel('note', noteId);
        go('#/f/' + enc(fac.id) + '/d/' + enc(dwgNo));
      },
    }));
  }
  view.replaceChildren(...parts);
}

async function addPhotos(fac, key, dwgNo, files) {
  if (!files.length) return;
  let ok = 0;
  for (const f of files) {
    try {
      toast(`사진 저장 중 ${ok + 1}/${files.length}`, 0);
      const { blob, w, h: hh } = await shrinkPhoto(f);
      await dbPut('photo', { fac: fac.id, key, d: dwgNo, blob, w, h: hh, t: f.lastModified && files.length > 1 ? f.lastModified : Date.now() });
      ok++;
    } catch (e) {
      alert('사진 저장 실패: ' + e.message);
    }
  }
  toast(`${key} 사진 ${ok}장 저장`);
  route();
}

/* ---------- ZIP 내보내기 ---------- */
async function exportZip(fac) {
  const photos = (await facPhotos(fac.id)).sort((a, b) => a.t - b.t || a.id - b.id);
  if (!photos.length) return toast('내보낼 사진이 없습니다');
  const extras = await facExtras(fac.id);
  const notes = await facNotes(fac.id);
  const dmap = new Map(fac.damages.map(d => [d.key, d]));
  const xmap = new Map(extras.map(x => [x.key, x]));
  const nmap = new Map(notes.map(n => [n.key, n.text]));

  const head = ['파일명', '사진번호', '도면번호', '손상번호', '구분', '위치', '손상내용', '규모', '망도물량', '단위', '망도비고', '촬영시각', '현장메모'];
  const rows = [head];
  const seq = new Map();
  const entries = [];
  for (const p of photos) {
    const i = (seq.get(p.key) || 0) + 1;
    seq.set(p.key, i);
    const fn = p.key + (i > 1 ? '_' + i : '') + '.jpg';
    entries.push({ name: '사진/' + fn, blob: p.blob, date: new Date(p.t) });
    const d = dmap.get(p.key), x = xmap.get(p.key);
    const kind = d ? '망도' : x ? '현장추가' : '망도에없음';
    const src = d || x || {};
    rows.push([fn, p.key, p.d, src.n || '', kind, src.loc || '', src.txt || '',
      d ? sizeText(d) : (x ? x.size : ''), d ? d.qty : '', d ? d.unit : '', d ? d.st : '',
      dtText(p.t), nmap.get(p.key) || '']);
  }
  const cm = countMap(photos);
  const todo = [['사진번호', '도면번호', '위치', '손상내용', '규모', '망도비고', '현장메모']];
  for (const d of fac.damages) if (needsPhoto(d) && !cm.get(d.key)) todo.push([d.key, d.d, d.loc, d.txt, sizeText(d), d.st, nmap.get(d.key) || '']);
  const extraRows = [['사진번호', '도면번호', '위치', '손상내용', '규모', '사진수', '현장메모']];
  for (const x of extras) extraRows.push([x.key, x.d, x.loc, x.txt, x.size, cm.get(x.key) || 0, nmap.get(x.key) || '']);
  const memoRows = [['사진번호', '현장메모']];
  for (const n of notes) memoRows.push([n.key, n.text]);

  const now = new Date();
  entries.push({ name: '사진목록.csv', blob: csvBlob(rows), date: now });
  entries.push({ name: '미촬영목록.csv', blob: csvBlob(todo), date: now });
  entries.push({ name: '신규손상.csv', blob: csvBlob(extraRows), date: now });
  entries.push({ name: '현장메모.csv', blob: csvBlob(memoRows), date: now });
  entries.push({
    name: '정보.json', date: now, blob: new Blob([JSON.stringify({
      format: 'dmgphoto-export', app: APP_VER, facility: fac.name, mangdo: fac.source,
      mangdo_md5: fac.md5, exported: now.toISOString(), photos: photos.length,
      damages: fac.damages.length, extras: extras.length,
    }, null, 1)], { type: 'application/json' }),
  });

  try {
    const zip = await makeZip(entries, (i, n) => toast(`ZIP 만드는 중 ${i}/${n}`, 0));
    const name = `${fac.name.replace(/[\\/:*?"<>|\s]+/g, '_')}_손상사진_${stamp(now)}.zip`;
    download(zip, name);
    fac.lastExportId = Math.max(...photos.map(p => p.id));
    fac.lastExport = Date.now();
    await dbPut('fac', fac);
    toast(`${name} 저장 (사진 ${photos.length}장) — 다운로드 폴더를 확인하세요`, 6000);
    route();
  } catch (e) {
    alert('ZIP 만들기 실패: ' + e.message);
  }
}

/* ---------- 주소 처리 ---------- */
const scrollPos = new Map();
async function route() {
  clearUrls();
  const parts = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
  try {
    if (parts[0] === 'f' && parts[1]) {
      const fac = await dbGet('fac', parts[1]);
      if (!fac) return go('#/');
      if (parts[2] === 'd' && parts[3]) await viewDrawing(fac, parts[3]);
      else if (parts[2] === 'k' && parts[3]) await viewDamage(fac, parts[3]);
      else await viewFacility(fac);
    } else {
      await viewHome();
    }
  } catch (e) {
    view.replaceChildren(h('p', { class: 'err', text: '오류: ' + e.message }));
  }
  window.scrollTo(0, scrollPos.get(location.hash) || 0);
}

window.addEventListener('hashchange', e => {
  try { scrollPos.set(new URL(e.oldURL).hash, window.scrollY); } catch (_) { /* 무시 */ }
  route();
});
viewer.addEventListener('click', () => { viewer.hidden = true; viewerImg.removeAttribute('src'); });
toastEl.addEventListener('click', () => { toastEl.hidden = true; });

(async () => {
  try {
    await openDB();
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
  } catch (e) {
    view.replaceChildren(h('p', { class: 'err', text: '저장소를 열 수 없습니다: ' + e.message }));
    return;
  }
  route();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});
})();

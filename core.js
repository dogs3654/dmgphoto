'use strict';
/* 손상사진 앱 — 기본 기능(저장소 · 망도 자료 읽기 · 사진 줄이기 · ZIP 만들기)
   외부 라이브러리 없음. 인터넷으로 아무것도 보내지 않는다. */

const APP_VER = '1.1.0';

/* ---------- 화면 요소 만들기 ----------
   글자는 항상 textContent 로 넣는다. 망도 파일 안의 글자가 코드로 실행될 수 없다. */
function h(tag, props, ...kids) {
  const e = document.createElement(tag);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v == null || v === false) continue;
      if (k === 'class') e.className = v;
      else if (k === 'text') e.textContent = v;
      else if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2), v);
      else if (k === 'value') e.value = v;
      else e.setAttribute(k, v === true ? '' : String(v));
    }
  }
  for (const c of kids.flat()) {
    if (c == null || c === false) continue;
    e.append(c instanceof Node ? c : String(c));
  }
  return e;
}

/* ---------- 휴대폰 안 저장소(IndexedDB) ---------- */
let DB = null;

function openDB() {
  return new Promise((res, rej) => {
    const r = indexedDB.open('dmgphoto', 2);
    r.onupgradeneeded = ev => {
      const d = r.result;
      if (ev.oldVersion < 1) {
        d.createObjectStore('fac', { keyPath: 'id' });                       // 교량별 망도 자료
        const p = d.createObjectStore('photo', { keyPath: 'id', autoIncrement: true });
        p.createIndex('fac', 'fac');                                          // 사진
        const x = d.createObjectStore('extra', { keyPath: 'id' });            // 망도에 없는 신규 손상
        x.createIndex('fac', 'fac');
        const n = d.createObjectStore('note', { keyPath: 'id' });             // 현장 메모
        n.createIndex('fac', 'fac');
      }
      if (ev.oldVersion < 2) {
        const g = d.createObjectStore('img', { keyPath: 'id' });              // 도면 그림
        g.createIndex('fac', 'fac');
      }
    };
    r.onblocked = () => alert('앱이 다른 창에서도 열려 있습니다. 다른 창을 닫으면 계속됩니다.');
    r.onsuccess = () => {
      DB = r.result;
      DB.onversionchange = () => { DB.close(); location.reload(); };   // 새 버전이 열리면 옛 창은 비켜줌
      res(DB);
    };
    r.onerror = () => rej(r.error);
  });
}

function dbReq(store, mode, fn) {
  return new Promise((res, rej) => {
    const t = DB.transaction(store, mode);
    const s = t.objectStore(store);
    let out;
    const r = fn(s);
    if (r) r.onsuccess = () => { out = r.result; };
    t.oncomplete = () => res(out);
    t.onerror = () => rej(t.error);
    t.onabort = () => rej(t.error || new Error('저장 실패(저장공간 부족일 수 있음)'));
  });
}
const dbGet = (st, k) => dbReq(st, 'readonly', s => s.get(k));
const dbPut = (st, v) => dbReq(st, 'readwrite', s => s.put(v));
const dbDel = (st, k) => dbReq(st, 'readwrite', s => s.delete(k));
const dbAll = st => dbReq(st, 'readonly', s => s.getAll());
const dbIdx = (st, idx, k) => dbReq(st, 'readonly', s => s.index(idx).getAll(k));

/* ---------- 망도 자료 읽기 ----------
   PC 의 make_package.py 가 만든 JSON 만 받는다. 모든 값을 글자로 바꾸고 길이를 자른다. */
const SAFE_NO = /^[0-9A-Za-z가-힣_-]{1,20}$/;

function parsePackage(text) {
  let o;
  try { o = JSON.parse(text); } catch (e) { throw new Error('JSON 파일이 아닙니다'); }
  if (!o || o.format !== 'dmgphoto-mangdo')
    throw new Error('손상사진 앱용 망도 자료가 아닙니다. make_package.py 로 만든 파일을 고르세요');
  if (!Array.isArray(o.drawings) || !Array.isArray(o.damages))
    throw new Error('망도 자료에 도면·손상 목록이 없습니다');
  const s = (v, n = 120) => (v == null ? '' : String(v)).slice(0, n);
  const name = s(o.facility, 40).trim();
  if (!name) throw new Error('시설물 이름이 없습니다');

  const SAFE_KEY = /^[0-9A-Za-z가-힣_-]{1,41}$/;
  const drawings = o.drawings.map(d => {
    const x = { no: s(d.no, 20), title: s(d.title), member: s(d.member, 40), span: s(d.span, 20), img: s(d.img, 20), marks: [] };
    if (!SAFE_NO.test(x.no)) throw new Error('도면번호 형식 이상: ' + x.no);
    if (x.img && !SAFE_NO.test(x.img)) throw new Error('그림 번호 형식 이상: ' + x.img);
    if (Array.isArray(d.marks)) {
      for (const m of d.marks.slice(0, 2000)) {
        const u = Number(m[0]), v = Number(m[1]), k = s(m[2], 41);
        if (u >= 0 && u <= 1 && v >= 0 && v <= 1 && SAFE_KEY.test(k)) x.marks.push([u, v, k]);
      }
    }
    return x;
  });

  // 도면 그림: JPEG 만 받는다(파일 머리 FF D8 확인)
  const images = {};
  if (o.images && typeof o.images === 'object') {
    for (const [id, im] of Object.entries(o.images)) {
      if (!SAFE_NO.test(id) || !im || typeof im.jpg !== 'string') throw new Error('도면 그림 형식 이상');
      let bin;
      try { bin = atob(im.jpg); } catch (e) { throw new Error('도면 그림 형식 이상: ' + id); }
      const u8 = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
      if (u8[0] !== 0xFF || u8[1] !== 0xD8) throw new Error('도면 그림이 JPEG 가 아닙니다: ' + id);
      images[id] = { w: Math.max(1, Number(im.w) || 1), h: Math.max(1, Number(im.h) || 1), blob: new Blob([u8], { type: 'image/jpeg' }) };
    }
  }
  for (const d of drawings) {
    if (d.img && !images[d.img]) { d.img = ''; d.marks = []; }
    if (d.img) { d.iw = images[d.img].w; d.ih = images[d.img].h; }
  }

  const seen = new Set();
  const damages = o.damages.map(d => {
    const x = {
      d: s(d.d, 20), n: s(d.n, 20), loc: s(d.loc, 40), txt: s(d.txt, 80),
      cw: s(d.cw, 20), l: s(d.l, 20), b: s(d.b, 20), dep: s(d.dep, 20),
      ea: s(d.ea, 20), qty: s(d.qty, 20), unit: s(d.unit, 10), st: s(d.st, 20),
    };
    if (!SAFE_NO.test(x.d) || !SAFE_NO.test(x.n)) throw new Error('번호 형식 이상: ' + x.d + '-' + x.n);
    x.key = x.d + '-' + x.n;
    if (seen.has(x.key)) throw new Error('같은 번호가 두 번 있습니다: ' + x.key);
    seen.add(x.key);
    return x;
  });
  if (damages.length > 20000) throw new Error('손상 행이 너무 많습니다');

  return {
    fac: {
      id: name, name, source: s(o.source), md5: s(o.source_md5, 40), made: s(o.made, 40),
      drawings, damages, loadedAt: Date.now(),
    },
    images,
  };
}

/* 번호 정렬: 도면 순서 → 손상번호(숫자) → 신규(N1, N2 …) */
function numOf(n) {
  const m = /^N?(\d+)/.exec(n);
  return (n.startsWith('N') ? 100000 : 0) + (m ? +m[1] : 99999);
}

/* ---------- 사진 줄이기 ----------
   긴 변 2560px · JPEG 88%. 휴대폰 방향(세로/가로)을 바로잡고, 위치정보(EXIF)는 남기지 않는다. */
async function shrinkPhoto(file) {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const MAX = 2560;
  const sc = Math.min(1, MAX / Math.max(bmp.width, bmp.height));
  const w = Math.round(bmp.width * sc), hgt = Math.round(bmp.height * sc);
  const c = document.createElement('canvas');
  c.width = w; c.height = hgt;
  c.getContext('2d').drawImage(bmp, 0, 0, w, hgt);
  bmp.close();
  const blob = await new Promise((res, rej) =>
    c.toBlob(b => (b ? res(b) : rej(new Error('사진 변환 실패'))), 'image/jpeg', 0.88));
  c.width = c.height = 0;
  return { blob, w, h: hgt };
}

/* ---------- CSV (엑셀에서 한글이 안 깨지게 BOM) ---------- */
function csvBlob(rows) {
  const cell = v => {
    let t = v == null ? '' : String(v);
    if (/^[=@]/.test(t)) t = "'" + t;                     // 엑셀 수식으로 읽히지 않게
    return /[",\r\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t;
  };
  return new Blob(['﻿' + rows.map(r => r.map(cell).join(',')).join('\r\n') + '\r\n'],
    { type: 'text/csv' });
}

/* ---------- ZIP 만들기(무압축 · 한글 파일명 UTF-8) ---------- */
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(u8) {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < u8.length; i++) c = CRC_TABLE[(c ^ u8[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}

function dosTime(d) {
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1),
    date: ((Math.max(1980, d.getFullYear()) - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}

/* entries: [{name, blob, date}] → Blob(zip). 사진 바이트는 한 장씩만 메모리에 올린다. */
async function makeZip(entries, onProgress) {
  const enc = new TextEncoder();
  const parts = [], central = [];
  let offset = 0, i = 0;
  for (const e of entries) {
    const data = new Uint8Array(await e.blob.arrayBuffer());
    const crc = crc32(data), size = data.length;
    const name = enc.encode(e.name);
    const { time, date } = dosTime(e.date || new Date());

    const lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true);
    lh.setUint16(8, 0, true); lh.setUint16(10, time, true); lh.setUint16(12, date, true);
    lh.setUint32(14, crc, true); lh.setUint32(18, size, true); lh.setUint32(22, size, true);
    lh.setUint16(26, name.length, true); lh.setUint16(28, 0, true);
    parts.push(lh.buffer, name, e.blob);

    const ch = new DataView(new ArrayBuffer(46));
    ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true);
    ch.setUint16(8, 0x0800, true); ch.setUint16(10, 0, true); ch.setUint16(12, time, true);
    ch.setUint16(14, date, true); ch.setUint32(16, crc, true); ch.setUint32(20, size, true);
    ch.setUint32(24, size, true); ch.setUint16(28, name.length, true);
    ch.setUint32(42, offset, true);
    central.push(ch.buffer, name);

    offset += 30 + name.length + size;
    if (onProgress) onProgress(++i, entries.length);
  }
  let cdSize = 0;
  for (const c of central) cdSize += c.byteLength;
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, entries.length, true); end.setUint16(10, entries.length, true);
  end.setUint32(12, cdSize, true); end.setUint32(16, offset, true);
  return new Blob([...parts, ...central, end.buffer], { type: 'application/zip' });
}

function stamp(d) {
  const p = n => String(n).padStart(2, '0');
  return `${String(d.getFullYear()).slice(2)}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}`;
}

function dtText(t) {
  const d = new Date(t), p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

function timeText(t) {
  const d = new Date(t), p = n => String(n).padStart(2, '0');
  return `${d.getMonth() + 1}/${d.getDate()} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

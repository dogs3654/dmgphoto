'use strict';
/* 오프라인 저장: 앱 자신의 파일만 휴대폰에 보관한다.
   다른 주소로 가는 요청은 건드리지 않고, 이 파일이 밖에서 무엇을 받아 오지도 않는다.
   앱을 고치면 아래 VER 숫자를 올린다 → 다음에 와이파이에서 열 때 새 판으로 바뀐다. */
const VER = 'dmgphoto-1.0.0';
const FILES = ['./', './index.html', './core.js', './app.js', './style.css',
  './manifest.webmanifest', './icon-192.png', './icon-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VER).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(ks => Promise.all(ks.filter(k => k !== VER).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== self.location.origin) return;
  e.respondWith(
    caches.match(e.request, { ignoreSearch: true }).then(r => {
      if (r) return r;
      if (e.request.mode === 'navigate') return caches.match('./index.html');
      return fetch(e.request);
    }));
});

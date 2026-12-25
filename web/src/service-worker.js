// 앱 파일만 캐시한다. 새 버전은 작성 중에 끼어들지 않고(skipWaiting 없음), 앱을 모두 닫은 뒤 적용된다.
// 저장한 데이터(IndexedDB)는 건드리지 않는다.
import { immutable, assets, prerendered } from '$app/manifest';
import { version } from '$app/env';

// 같은 github.io 주소를 다른 저장소의 앱과 나눠 쓰므로, 이 접두사가 붙은 캐시만 지운다.
const PREFIX = 'effective-spork-';
const CACHE = PREFIX + version;
const url = (path) => new URL(path.replace(/^\//, ''), self.registration.scope).href;
const SHELL = url('');
// GitHub Pages는 점(.)으로 시작하는 파일을 내주지 않을 수 있다.
const all = [...new Set([SHELL, ...[...immutable, ...assets, ...prerendered].filter((f) => !f.path.startsWith('.')).map((f) => url(f.path))])];
// 영수증 OCR 파일은 크고 안 쓰는 사람도 있어 설치할 때 받지 않는다. 처음 쓸 때 받아 따로 두고,
// 앱 버전이 바뀌어도 다시 받지 않는다. 캐시 이름은 ocr/engine.ts와 같아야 한다.
const OCR_CACHE = PREFIX + 'ocr';
const ocr = new Set(all.filter((f) => f.startsWith(url('ocr/'))));
const files = all.filter((f) => !ocr.has(f));

// 웹 푸시(server/app/push.py). 서버가 있는 빌드에만 들어간다.
// 푸시에는 종류와 ID만 오고 문구는 여기에 있다. 잠금 화면에 제목·내용·이름이 뜨지 않는다.
if (__SYNC__) {
  const kinds = {
    notice: ['새 공지가 있습니다', () => 'notices'],
    inquiry: ['문의에 새 글이 왔습니다', (id) => (/^[0-9a-f-]{36}$/.test(id) ? `inquiries/${id}` : 'inquiries')],
    // ID가 있으면 일반 설문, 없으면 지정된 평가 설문이라 처음 화면
    survey: ['새 설문이 있습니다', (id) => (/^[0-9a-f-]{36}$/.test(id) ? `surveys/${id}` : '')]
  };

  self.addEventListener('push', (event) => {
    let data;
    try {
      data = event.data.json();
    } catch {}
    const [title, hash] = kinds[data?.kind] ?? ['새 알림이 있습니다', () => ''];
    // 받은 푸시는 꼭 보여야 한다(아니면 브라우저가 구독을 끊는다)
    event.waitUntil(self.registration.showNotification(title, {
      body: '눌러서 확인해 주세요.', lang: 'ko', icon: url('icon-192.png'),
      tag: `${data?.kind}:${data?.id ?? ''}`, renotify: true, data: { hash: hash(data?.id) }
    }));
  });

  self.addEventListener('notificationclick', (event) => {
    event.notification.close();
    const { hash = '' } = event.notification.data ?? {};
    event.waitUntil((async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const open = windows.find((w) => w.url.startsWith(self.registration.scope));
      if (!open) return self.clients.openWindow(hash ? `${SHELL}#${hash}` : SHELL);
      open.postMessage({ type: 'open', hash });
      await open.focus().catch(() => {});
    })());
  });
}

self.addEventListener('install', (event) => {
  // HTTP 캐시(GitHub Pages는 10분)에 남은 이전 파일이 새 캐시에 섞이지 않게 다시 확인한다.
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(files.map((f) => new Request(f, { cache: 'no-cache' })))));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith(PREFIX) && k !== CACHE && k !== OCR_CACHE).map((k) => caches.delete(k))))
      // 이전 버전의 OCR 파일은 지운다
      .then(async () => {
        if (!(await caches.has(OCR_CACHE))) return;
        const cache = await caches.open(OCR_CACHE);
        await Promise.all((await cache.keys()).filter((r) => !ocr.has(r.url)).map((r) => cache.delete(r)));
      })
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || !request.url.startsWith(self.registration.scope)) return;
  if (ocr.has(request.url)) {
    event.respondWith((async () => {
      const cache = await caches.open(OCR_CACHE);
      const cached = await cache.match(request.url, { ignoreVary: true });
      if (cached) return cached;
      const response = await fetch(request);
      if (response.ok) event.waitUntil(cache.put(request.url, response.clone()).catch(() => {}));
      return response;
    })());
    return;
  }
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const { pathname } = new URL(request.url);
    const key = request.mode === 'navigate' && pathname.endsWith('/index.html') ? SHELL : request;
    return (await cache.match(key, { ignoreSearch: true, ignoreVary: true })) ?? fetch(request);
  })());
});

/**
 * Service Worker cho Kho Lưu Trữ Cá Nhân (PWA & Offline App Shell)
 * Chiến lược Network-First cho app shell để luôn nhận bản cập nhật mới nhất của config.js & app.js
 */
const CACHE_NAME = 'klv-shell-v8';
const SHELL_ASSETS = [
  './',
  './index.html',
  './style.css?v=8',
  './config.js',
  './app.js?v=8',
  './utilities.js',
  './entertainment.js',
  './games.js',
  './manifest.json',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(SHELL_ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);

  // Không cache API Google Apps Script hoặc dịch vụ ngoài
  if (
    url.hostname.includes('script.google.com') ||
    url.hostname.includes('script.googleusercontent.com') ||
    url.hostname.includes('google.com') ||
    url.origin !== self.location.origin
  ) {
    return;
  }

  // Luôn ưu tiên lấy từ mạng (Network-first) để config.js & app.js không bị cache cũ
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res && res.status === 200) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req).then((cached) => cached || (req.mode === 'navigate' ? caches.match('./index.html') : undefined)))
  );
});

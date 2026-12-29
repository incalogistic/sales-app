// เก็บไฟล์หน้าแอปไว้ในเครื่อง: เปิดแอปจากในเครื่องทันที ไม่ต้องรอเน็ต (ข้อมูลขายเก็บในเครื่องและส่งเมื่อมีสัญญาณ)
// ทุกครั้งที่แก้ไฟล์: เพิ่มเลข V ที่นี่ และเลข APPV ใน index.html, css/app.css, js/receipt.js, js/app.js ให้ตรงกัน แล้วอัปโหลด sw.js เป็นไฟล์สุดท้าย
const V = '26', CACHE = 'sales-app-v' + V, EXT = 'sales-app-ext';
const MARKED = ['index.html', 'css/app.css', 'js/receipt.js', 'js/app.js'];
const SHELL = ['config.js', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon.svg', 'icons/apple-touch-icon.png'];
const fresh = u => fetch(new Request(u, { cache: 'reload' })).then(r => { if (!r.ok) throw new Error(u + ' ' + r.status); return r; });
// ติดตั้งรุ่นใหม่ต่อเมื่อได้ไฟล์ครบและเป็นรุ่นเดียวกันทุกไฟล์ ไม่ครบ = ใช้รุ่นเดิมต่อ แล้วลองใหม่ตอนเปิดครั้งหน้า
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => Promise.all(
  MARKED.map(u => fresh(u).then(r => r.clone().text().then(t => { if (t.indexOf('APPV:' + V + '*/') < 0 && t.indexOf('APPV:' + V + '--') < 0) throw new Error('old ' + u); return c.put(u, r); })))
    .concat(SHELL.map(u => fresh(u).then(r => c.put(u, r))))))
  .then(() => self.skipWaiting(), err => caches.delete(CACHE).then(() => { throw err; }))); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => /^sales-app-/.test(k) && k !== CACHE && k !== EXT).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url), scope = new URL(self.registration.scope).pathname;
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;   // คำสั่งถึง DMS ไม่แคช
  if (u.pathname.indexOf(scope) !== 0) {                                     // รายชื่อแบรนด์ (อยู่นอกโฟลเดอร์แอป): ใช้ของในเครื่องก่อน แล้วอัปเดตไว้ใช้ครั้งหน้า
    e.respondWith(caches.open(EXT).then(c => c.match(e.request).then(hit => {
      const net = fetch(e.request).then(r => { if (r.ok) c.put(e.request, r.clone()); return r; });
      if (hit) { e.waitUntil(net.catch(() => { })); return hit; }
      return net;
    })));
    return;
  }
  const page = e.request.mode === 'navigate' && (u.pathname === scope || u.pathname === scope + 'index.html');
  e.respondWith(caches.open(CACHE).then(c => c.match(page ? 'index.html' : e.request, { ignoreSearch: page })).then(hit => hit || fetch(e.request)));
});

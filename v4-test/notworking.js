/* NINETY V5.5.1 — network-first application, no caching of tickets, credentials, API responses or game state. */
const PREFIX='ninety-pwa:'+self.registration.scope+':',CACHE=PREFIX+'v551';
self.addEventListener('install',event=>event.waitUntil(caches.open(CACHE).then(c=>c.addAll(['./offline.html','./icon-192.png','./icon-512.png','./manifest.webmanifest']))));
self.addEventListener('activate',event=>event.waitUntil((async()=>{for(const key of await caches.keys())if(key.startsWith(PREFIX)&&key!==CACHE)await caches.delete(key);await self.clients.claim();})()));
self.addEventListener('message',event=>{if(event.data?.type==='N55_ACTIVATE')self.skipWaiting();});
self.addEventListener('fetch',event=>{const req=event.request,url=new URL(req.url);if(req.method!=='GET'||url.origin!==self.location.origin)return;if(req.mode==='navigate'){event.respondWith(fetch(req,{cache:'no-cache'}).catch(()=>caches.match('./offline.html')));return;}if(['icon-192.png','icon-512.png','manifest.webmanifest'].some(f=>url.href===new URL('./'+f,self.location).href))event.respondWith(fetch(req).catch(()=>caches.match(req)));});


/* NotesFer — Service Worker offline v11
   Coloca este archivo como sw.js junto a index.html e icono.jpg en GitHub Pages.
   Nota: la IA de Groq y la búsqueda de imágenes necesitan internet.
*/
'use strict';
const VERSION='notesfer-offline-v11';
const CACHE_SHELL=VERSION+'-shell';
const CACHE_FONTS=VERSION+'-fonts';
const PREFIX='notesfer-offline-';
const ROOT=self.registration.scope;
const INDEX=new URL('index.html',ROOT).href;
const ICON=new URL('icono.jpg',ROOT).href;
const GOOGLE_FONT_CSS='https://fonts.googleapis.com/css2?family=Architects+Daughter&family=Caveat:wght@400;500;600;700&family=Comfortaa:wght@400;600&family=Dancing+Script:wght@400;600&family=Gloria+Hallelujah&family=Indie+Flower&family=Kalam:wght@400;700&family=Lora:wght@400;700&family=Montserrat:wght@400;600&family=Nunito:wght@400;700&family=Pacifico&family=Patrick+Hand&family=Playfair+Display:wght@400;700&family=Roboto+Slab:wght@400;700&family=Satisfy&family=Shadows+Into+Light&family=Shadows+Into+Light+Two&family=Handlee&family=Permanent+Marker&family=Quicksand:wght@400;600&display=swap';

async function remember(cacheName,request,response){
  if(response&&(response.ok||response.type==='opaque')){
    try{const cache=await caches.open(cacheName);await cache.put(request,response.clone())}catch(e){}
  }
  return response;
}

async function fetchWithTimeout(url,options={},timeout=6500){
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),timeout);
  try{return await fetch(url,{...options,signal:controller.signal})}
  finally{clearTimeout(timer)}
}

// Precargar la portada, el HTML y la fuente manuscrita para poder abrir offline.
async function preloadHandwritingFont(){
  const cache=await caches.open(CACHE_FONTS);
  try{
    const response=await fetchWithTimeout(GOOGLE_FONT_CSS,{mode:'cors'},6500);
    if(!response.ok)return;
    await cache.put(GOOGLE_FONT_CSS,response.clone());
    const css=await response.text();
    const blocks=css.match(/@font-face\s*\{[^}]*\}/g)||[];
    const urls=new Set();
    for(const block of blocks){
      if(!/font-family:\s*['"]?Caveat\b/i.test(block))continue;
      const match=block.match(/url\(['"]?(https:\/\/fonts\.gstatic\.com\/[^)'"\s]+)['"]?\)/);
      if(match)urls.add(match[1]);
    }
    // Solo la fuente Caveat: el resto se guarda a medida que se utiliza.
    await Promise.allSettled([...urls].map(async u=>{
      const cached=await cache.match(u);
      if(cached)return;
      const fontResponse=await fetchWithTimeout(u,{mode:'cors'},5000);
      if(fontResponse.ok)await cache.put(u,fontResponse);
    }));
  }catch(e){/* No impedir el uso de la app si Google Fonts no responde. */}
}

self.addEventListener('install',event=>{
  event.waitUntil((async()=>{
    const cache=await caches.open(CACHE_SHELL);
    // HTML imprescindible. El icono puede actualizarse o estar temporalmente inaccesible.
    await cache.add(new Request(INDEX,{cache:'reload'}));
    await cache.add(ICON).catch(()=>{});
    await preloadHandwritingFont();
    await self.skipWaiting();
  })());
});
self.addEventListener('activate',event=>{
  event.waitUntil((async()=>{
    const keys=await caches.keys();
    await Promise.all(keys.filter(k=>k.startsWith(PREFIX)&&k!==CACHE_SHELL&&k!==CACHE_FONTS).map(k=>caches.delete(k)));
    await self.clients.claim();
  })());
});
self.addEventListener('fetch',event=>{
  const req=event.request;
  if(req.method!=='GET')return;
  const url=new URL(req.url);
  // Las peticiones con API Key, Groq, ni otros servicios se almacenan nunca.
  if(url.hostname==='api.groq.com')return;

  if(req.mode==='navigate'&&url.origin===self.location.origin&&url.pathname.startsWith(new URL(ROOT).pathname)){
    event.respondWith((async()=>{
      try{
        const network=await fetch(req);
        if(network.ok){await remember(CACHE_SHELL,INDEX,network);return network}
        const cached=await caches.match(INDEX);
        return cached||network;
      }catch(e){
        const cached=await caches.match(INDEX);
        return cached||Response.error();
      }
    })());return;
  }
  if(url.origin===self.location.origin&&url.pathname.startsWith(new URL(ROOT).pathname)){
    // Iconos y recursos locales: caché prioritaria, red como respaldo.
    event.respondWith((async()=>{
      const cached=await caches.match(req,{ignoreSearch:true});
      if(cached)return cached;
      try{return await remember(CACHE_SHELL,req,await fetch(req))}catch(e){return Response.error()}
    })());return;
  }
  if(url.hostname==='fonts.googleapis.com'||url.hostname==='fonts.gstatic.com'){
    event.respondWith((async()=>{
      const cache=await caches.open(CACHE_FONTS);
      const saved=await cache.match(req);
      if(saved)return saved;
      try{return await remember(CACHE_FONTS,req,await fetch(req))}catch(e){return Response.error()}
    })());
  }
});

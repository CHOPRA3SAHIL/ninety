/* V8.4.1: single authentication entry, explicit role-bound return journeys.
   Ordinary navigation never reads or changes authentication intent. */
(function(root){
 'use strict';
 const loc=root.location,base=new URL('./',loc.href),entry=new URL(loc.href),roles=['host','member'];
 const pages={host:new Set(['home','my','calendar','history','clubs','club-view','club-edit','carrom','snakes','create','match','snake-create','snake-match','account','admin']),member:new Set(['home','my','calendar','history','clubs','carrom','snakes','match','snake-match','join','account'])};
 const UUID=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
 const safeRole=r=>roles.includes(r)?r:'member';
 const key=r=>'ninety-v841-auth-return:'+safeRole(r);
 function project(){return root.NINETY_SUPABASE?.url||'';}
 function landing(){return new URL('index.html',base).href;}
 function studio(role,page,extra={},hash=''){
  role=safeRole(role);const u=new URL('games.html',base);u.searchParams.set('role',role);u.searchParams.set('page',pages[role].has(page)?page:role==='host'?'home':'my');
  for(const [k,v] of Object.entries(extra))if(v!=null&&v!=='')u.searchParams.set(k,v);if(hash)u.hash=hash;return u.href;
 }
 function normalize(role,value){
  role=safeRole(role);
  try{
   const u=new URL(value,base),expected=new URL('games.html',base);
   if(u.origin!==expected.origin||u.pathname!==expected.pathname||u.username||u.password||u.searchParams.get('role')!==role)return null;
   const page=u.searchParams.get('page')||(role==='host'?'home':'my'),h=new URLSearchParams(u.hash.slice(1)),fragment=u.hash;
   if(fragment){
    if(role!=='member')return null;
    const inv=h.get('invite'),snake=h.get('snakeInvite'),code=h.get('joinCode'),token=h.get('joinToken');
    if(inv||snake){if((inv&&snake)||!UUID.test(inv||snake)||[...h.keys()].length!==1)return null;return studio('member','my',{},(inv?'invite=':'snakeInvite=')+encodeURIComponent(inv||snake));}
    if(!code||!(/^(?:\d{6}|[CS]-[A-F0-9]{12})$/i.test(code))||(token&&!UUID.test(token))||[...h.keys()].some(k=>!['joinCode','joinToken'].includes(k)))return null;
    return studio('member','join',{},'joinCode='+encodeURIComponent(code.toUpperCase())+(token?'&joinToken='+encodeURIComponent(token):''));
   }
   if(!pages[role].has(page))return null;
   const extra={};
   for(const k of ['match','club']){const v=u.searchParams.get(k);if(v&&UUID.test(v))extra[k]=v;}
   for(const k of ['game','schedule','view','section','from']){const v=u.searchParams.get(k);const values={game:['all','tambola','carrom','snakes'],schedule:['1'],view:['auto','matches','calendar','history'],section:['overview','hosts','invitations','games','records'],from:['home','my','calendar','carrom','snakes']}[k];if(values.includes(v))extra[k]=v;}
   if(['match','snake-match'].includes(page)&&!extra.match)return null;
   return studio(role,page,extra);
  }catch{return null;}
 }
 function clear(role){try{root.sessionStorage.removeItem(key(role));}catch{}}
 function remember(role,target){role=safeRole(role);const url=normalize(role,target);if(!url)return false;try{root.sessionStorage.setItem(key(role),JSON.stringify({url,project:project(),expires:Date.now()+24*3600000}));return true;}catch{return false;}}
 function pending(role){role=safeRole(role);try{const data=JSON.parse(root.sessionStorage.getItem(key(role))||'null');if(data&&data.expires>Date.now()&&data.project===project()){const u=normalize(role,data.url);if(u)return u;}}catch{}clear(role);return null;}
 function authURL(role,target,mode='signin'){
  role=safeRole(role);const u=new URL('index.html',base);u.searchParams.set(role==='host'?'hostLogin':'member','1');u.searchParams.set('n81','auth');
  const dest=normalize(role,target);if(dest){const d=new URL(dest); // Never expose private invitation tokens in an HTTP query.
   if(d.hash)u.hash='studioReturn='+encodeURIComponent(d.hash.slice(1));else{for(const k of ['page','match','club','game','schedule','view','section','from'])if(d.searchParams.has(k))u.searchParams.set('to_'+k,d.searchParams.get(k));}}
  if(role==='member'&&mode==='signup')u.searchParams.set('authMode','signup');return u.href;
 }
 function explicitFragment(role){if(role!=='member')return null;const h=new URLSearchParams(entry.hash.slice(1));const f=h.get('studioReturn');return f&&[...h.keys()].length===1?normalize(role,studio(role,'my',{},f)):null;}
 function capture(role){const target=explicitFragment(role);if(target)remember(role,target);}
 function fallback(role,params=entry.searchParams){
  const u=new URL(studio(role,params.get('to_page')));for(const k of ['match','club','game','schedule','view','section','from'])if(params.has('to_'+k))u.searchParams.set(k,params.get('to_'+k));
  return normalize(role,u.href)||studio(role);
 }
 function consume(role){const p=explicitFragment(role)||(entry.searchParams.has('to_page')?fallback(role):(pending(role)||fallback(role)));clear(role);return p;}
 function enter(role,target,mode='signin',replace=false){clear(role);remember(role,target);const u=authURL(role,target,mode);replace?loc.replace(u):loc.assign(u);}
 function isAuth(role){return entry.searchParams.get('n81')==='auth'&&entry.searchParams.get(role==='host'?'hostLogin':'member')==='1';}
 function cancel(role){clear(role);loc.replace(landing());}
 root.NinetyNav={studio,landing,normalize,remember,pending,consume,authURL,enter,isAuth,capture,cancel,clear,fallback,entry};
})(typeof window!=='undefined'?window:globalThis);

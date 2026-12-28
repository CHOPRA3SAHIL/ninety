/* Shared client for the isolated V8.1 pages. Uses exactly the existing auth namespaces. */
(()=>{'use strict';
 const scope=new URL(location.href).searchParams.get('role')==='host'?'host':'member';
 let c=null; const base=new URL(location.pathname.includes('/carrom/')?'../':'./',location.href);
 const cfg=window.NINETY_SUPABASE;
 function client(role=scope){
  if(c){if(c.role!==role)throw Error('Reopen the selected account workspace');return c.client;}
  if(!cfg?.url||!cfg?.key||!window.supabase)throw Error('Online services unavailable. Local Carrom still works.');
  const project=new URL(cfg.url).hostname,storageKey='ninety-prod-auth:'+project+':'+(role==='host'?'ninety-v60-host':'member');
  const x=window.supabase.createClient(cfg.url,cfg.key,{auth:{storageKey,flowType:'pkce',detectSessionInUrl:false,persistSession:true,autoRefreshToken:true}});c={role,client:x};return x;
 }
 async function session(role=scope){const {data,error}=await client(role).auth.getSession();if(error)throw Error(error.message);return data.session||null;}
 async function rpc(name,args={},role=scope){const {data,error}=await client(role).rpc(name,args);if(error)throw Error(error.message);return data;}
 async function action(body,role=scope){
  const s=await session(role);if(!s)throw Error('Sign in first');
  const response=await fetch(new URL('/functions/v1/ninety-carrom',cfg.url),{method:'POST',headers:{Authorization:'Bearer '+s.access_token,apikey:cfg.key,'Content-Type':'application/json'},body:JSON.stringify(body),cache:'no-store'});
  const json=await response.json().catch(()=>({}));
  if(!response.ok||!json.card)throw Error(json.error||'Simulator unavailable. Refresh the match before retrying.');
  return json.card;
 }
 async function health(role=scope){
  const s=await session(role);if(!s)throw Error('Sign in first');
  const res=await fetch(new URL('/functions/v1/ninety-carrom',cfg.url),{method:'POST',headers:{Authorization:'Bearer '+s.access_token,apikey:cfg.key,'Content-Type':'application/json'},body:'{"op":"health"}',cache:'no-store'});
  const data=await res.json().catch(()=>({}));if(!res.ok||data.engine!=='carrom-0.3.0')throw Error('Server simulator not reachable or wrong version. Connected Carrom was not enabled.');return data;
 }
 function url(file,params={},hash=''){const u=new URL(file,base);for(const [k,v] of Object.entries(params))if(v!==null&&v!==undefined)u.searchParams.set(k,v);if(hash)u.hash=hash;return u.href;}
 function rememberReturn(href){try{const u=new URL(href,location.href);if(u.origin===location.origin&&u.pathname===new URL('games.html',base).pathname)sessionStorage.setItem('n81-platform-return',JSON.stringify({url:u.href,expires:Date.now()+3600000,project:cfg?.url}));}catch{}}
 window.N81={client,session,rpc,action,health,url,scope,rememberReturn,role:scope};
})();
if('serviceWorker' in navigator&&window.isSecureContext&&!location.pathname.includes('/carrom/'))navigator.serviceWorker.register('./sw.js',{scope:'./',updateViaCache:'none'}).catch(()=>{});

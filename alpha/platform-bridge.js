/* NINETY V8.1: additive navigation only; no modifications to Tambola game state or auth. */
(()=>{'use strict';
 const $=id=>document.getElementById(id),q=new URLSearchParams(location.search),role=q.has('hostLogin')?'host':'member';
 const url=(page,role,extra={})=>{const u=new URL('games.html',location.href);u.searchParams.set('role',role);u.searchParams.set('page',page);for(const [k,v] of Object.entries(extra))if(v)u.searchParams.set(k,v);return u.href;};
 const pending=()=>{try{const raw=JSON.parse(sessionStorage.getItem('n81-platform-return')||'null');if(!raw||raw.expires<Date.now()||raw.project!==window.NINETY_SUPABASE?.url)return null;const u=new URL(raw.url);return u.origin===location.origin&&u.pathname===new URL('games.html',location.href).pathname?u.href:null;}catch{return null;}};
 function anchor(text,href,cls='btn btn-secondary'){const a=document.createElement('a');a.className=cls;a.textContent=text;a.href=href;a.style.textDecoration='none';a.style.display='inline-flex';a.style.alignItems='center';a.style.justifyContent='center';return a;}
 function mount(){
  const l=$('landingPage');if(l&&!$('n81LandingLink')){const a=anchor('Explore all NINETY games',pending()||url('home','member'));a.id='n81LandingLink';a.style.width='100%';const footer=l.querySelector('.n44-entry footer');if(footer)footer.before(a);else l.append(a);}
  const setup=$('adminSetup'),tools=setup?.querySelector('.n666-workspace-actions');if(tools&&!$('n81HostGames')){const a=anchor('All games',url('home','host'));a.id='n81HostGames';tools.prepend(a);}
  const club=$('n55Club');if(club&&!club.querySelector('[data-n81-club]')&&!setup?.classList.contains('hidden')){
   const a=anchor('Open club games',url('clubs','host'));a.dataset.n81Club='1';const heading=club.querySelector('header');if(heading)heading.after(a);else club.prepend(a);
  }
  for(const dialog of document.querySelectorAll('.n680-page[open]')){
   const header=dialog.querySelector('.n60-head'),title=header?.querySelector('h2')?.textContent;
   if(!header||header.querySelector('[data-n81-link]')||!['My NINETY','My game calendar','Club game calendar','Game calendar','Platform administration'].includes(title))continue;
   const host=['Club game calendar','Game calendar','Platform administration'].includes(title);
   const page=title.includes('calendar')?'calendar':title==='My NINETY'?'my':'home';const a=anchor(title==='Platform administration'?'Carrom administration':pending()?'Return to games':'All games',title==='Platform administration'?url('admin','host'):(!host&&pending())||url(page,host?'host':'member'));a.dataset.n81Link='1';a.style.fontSize='12px';a.style.minWidth='0';header.style.flexWrap='wrap';header.append(a);
  }
 }
 let handled=false;
 function route(){
  if(handled||!q.has('n81'))return;const where=q.get('n81'),setup=$('adminSetup');
  if(role==='host'&&!setup?.classList.contains('hidden')&&window.n66HostIdentity?.()){
   if(where==='calendar'&&window.n664OpenCalendar){handled=true;window.n664OpenCalendar();}
   else if(where==='clubs'&&$('n55Club')){handled=true;$('n55Club').scrollIntoView({block:'start'});}
   else if(where==='club'){
    const label=q.get('club'),clubs=window.n55Clubs?.planningClubs?.()||[];
    if(label&&clubs.some(c=>c.label===label)){handled=true;try{window.n55Clubs.selectForPlanning(label);}catch(e){window.n66Notify?.(e.message);} }
   }else if(where==='admin'&&$('n60HostTools')&&!$('n60HostTools').hidden){handled=true;$('n60HostTools').querySelector('button')?.click();}
   else if(where==='history'){const hist=[...setup.querySelectorAll('summary')].find(x=>x.textContent.includes('Game history & cleanup'));if(hist){handled=true;hist.parentElement.open=true;hist.scrollIntoView({block:'start'});}}
  }
  // Existing player account page is the authoritative source of full ticket records.
 }
 let queued=false;function run(){if(queued)return;queued=true;requestAnimationFrame(()=>{queued=false;mount();route();});}
 new MutationObserver(records=>{if(records.some(r=>r.target===document.body||r.target=== $('adminSetup')||r.target=== $('landingPage')||(r.target.closest?.('#adminSetup:not(.hidden),.n680-page[open]')&&[...r.addedNodes].some(n=>n.nodeType===1))))run();}).observe(document.body,{childList:true,subtree:true});
 for(const id of ['adminSetup','landingPage'])if($(id))new MutationObserver(run).observe($(id),{attributes:true,attributeFilter:['class']});
 run();
 // Bounded wait for asynchronous host library hydration only when explicitly requested.
 if(q.has('n81')){let n=0;const timer=setInterval(()=>{route();if(handled||++n>=20)clearInterval(timer);},700);}
})();

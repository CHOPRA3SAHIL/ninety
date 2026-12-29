/* NINETY V8.4.0: role-aware links and guided setup, preserving existing game state and handlers. */
(()=>{'use strict';
 const $=id=>document.getElementById(id),q=new URLSearchParams(location.search),role=q.has('hostLogin')?'host':'member';
 const url=(page,role,extra={})=>{const u=new URL('games.html',location.href);u.searchParams.set('role',role);u.searchParams.set('page',page);for(const [k,v] of Object.entries(extra))if(v)u.searchParams.set(k,v);return u.href;};
 const pending=()=>{try{const raw=JSON.parse(sessionStorage.getItem('n81-platform-return')||'null');if(!raw||raw.expires<Date.now()||raw.project!==window.NINETY_SUPABASE?.url)return null;const u=new URL(raw.url);return u.origin===location.origin&&u.pathname===new URL('games.html',location.href).pathname?u.href:null;}catch{return null;}};
 // Only resume a same-project, same-origin member invitation saved by the portal.
 window.n832ReturnInvitation=()=>{const href=pending();if(!href||q.get('n81')!=='return')return false;const u=new URL(href);if(u.searchParams.get('role')!=='member'||!/^#(?:invite|snakeInvite)=[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(u.hash))return false;try{sessionStorage.removeItem('n81-platform-return');}catch{}location.replace(u.href);return true;};
 function anchor(text,href,cls='btn btn-secondary'){const a=document.createElement('a');a.className=cls;a.textContent=text;a.href=href;a.style.textDecoration='none';a.style.display='inline-flex';a.style.alignItems='center';a.style.justifyContent='center';return a;}
 const sheet=document.createElement('link');sheet.rel='stylesheet';sheet.href=new URL('setup-flow.css',location.href).href;document.head.append(sheet);
 const button=(text,fn,cls='btn btn-secondary')=>{const b=document.createElement('button');b.type='button';b.className=cls;b.textContent=text;b.onclick=fn;return b;};
 const isVisible=x=>!!x&&!x.classList.contains('hidden');
 const neutral=!location.hash&&!q.has('room')&&!q.has('hostLogin')&&!q.has('member')&&!q.has('reset')&&!q.has('hostInvite');
 function setupFlow(setup){
  const nav=$('v22Navigation');if(!nav||$('n811Steps'))return;
  const buttons=[...nav.children],open=name=>{const b=buttons.find(x=>x.textContent.trim()===name);b?.click();nav.scrollIntoView({block:'start',behavior:'smooth'});};
  const pane=name=>[...setup.querySelectorAll('.v22-panel')].find(p=>p.querySelector('.v22-heading')?.textContent===name);
  const labels=[['Players','Choose your roster and attending members.'],['Games','Select your mode, patterns and optional mini-games.'],['Funds','Configure points and prize distribution.'],['Settings','Set up themes, audio, notifications and rules.']];
  buttons.forEach((b,i)=>{b.dataset.n811Step=i===0?'Review':String(i);if(i===1)b.setAttribute('aria-label','Players — roster and attendance');});
  const overview=pane('Overview');if(!overview)return;
  const intro=document.createElement('div');intro.id='n811Intro';intro.innerHTML='<strong>Prepare your Tambola game</strong><p>Choose your club or one-off game, then configure your roster and rules. Review the players before generating tickets.</p>';
  const steps=document.createElement('div');steps.id='n811Steps';for(const [name,desc] of labels){const b=button(name,()=>open(name));const text=document.createElement('small');text.textContent=desc;b.append(text);steps.append(b);}
  const note=overview.querySelector(':scope > .v22-note');if(note?.textContent.startsWith('Configure Players'))note.hidden=true;
  const metrics=$('v22Overview');if(metrics){metrics.after(steps);metrics.before(intro);}else overview.append(intro,steps);
  const review=overview.querySelector('button[onclick="setupPlayers()"]');if(review)review.textContent='Review players & generate tickets';
  const sequence=['Players','Games','Funds','Settings'];
  sequence.forEach((name,i)=>{const p=pane(name);if(!p)return;const desc=document.createElement('p');desc.className='n811-pane-info';desc.textContent=labels[i][1];p.querySelector('.v22-heading')?.after(desc);
   const footer=document.createElement('div');footer.className='n811-step-footer';footer.append(button(i===0?'Back to overview':'Back to '+sequence[i-1],()=>open(i===0?'Overview':sequence[i-1])),button(i===3?'Review setup':'Continue to '+sequence[i+1],()=>open(i===3?'Overview':sequence[i+1]),'btn btn-primary'));p.append(footer);
  });
 }
 function commonJoin(){
  const f=$('n4RoomJoin')?.querySelector('form'),c=$('n44RoomCode'),i=$('n44Invite');if(!f||!c||!i||f.dataset.n82Join)return;
  f.dataset.n82Join='1';c.maxLength=14;c.inputMode='text';c.pattern='[0-9]{6}|[CcSs]-[0-9A-Fa-f]{12}';c.placeholder='Game code';i.required=false;const help=$('n44CodeHelp');if(help)help.textContent='Enter the game code for Tambola, Carrom or Snakes & Ladders. Add your private invitation code, or sign in to access a linked game.';
  f.addEventListener('submit',e=>{const code=c.value.trim().toUpperCase(),token=i.value.trim();if(/^\d{6}$/.test(code)&&token)return;e.preventDefault();e.stopImmediatePropagation();const u=new URL(url('join','member'));u.hash='joinCode='+encodeURIComponent(code)+(token?'&joinToken='+encodeURIComponent(token):'');location.href=u.href;},true);
 }
 function mount(){
  $('n83AdminEntry')?.remove();
  const l=$('landingPage');
  if(l&&!$('n81LandingLink')){const a=anchor('Explore all NINETY games',pending()||new URL('games.html',location.href).href);a.id='n81LandingLink';a.style.width='100%';const footer=l.querySelector('.n44-entry footer');if(footer)footer.before(a);else l.append(a);}
  if(neutral&&l){commonJoin();const host=l.querySelector('.n44-host button');if(host&&!host.dataset.n811){host.dataset.n811='1';host.onclick=()=>location.href=url('home','host');}const player=$('n60MemberEntry');if(player&&!player.dataset.n811){player.dataset.n811='1';player.textContent='Players · My games & invitations';player.onclick=()=>location.href=url('my','member');}}
  const tools=$('n60HostTools');if(tools&&!tools.hidden){const b=tools.querySelector('button');if(b&&!b.dataset.n83){b.dataset.n83='1';b.textContent='Super Admin';b.onclick=()=>location.href=url('admin','host');}}
  const setup=$('adminSetup'),head=setup?.querySelector('.n605-workspace-head');
  if(head&&isVisible(setup)){const h=head.querySelector('h2');if(h&&h.textContent!=='Tambola setup')h.textContent='Tambola setup';
    if(!$('n811GamePath')){const path=document.createElement('div');path.id='n811GamePath';const back=document.createElement('a');back.textContent='‹ Host dashboard';back.href=url('home','host');back.onclick=e=>{if(!confirm('Return to Games? Unpublished setup changes may not be saved.'))e.preventDefault();};const label=document.createElement('span');label.textContent=' / Tambola';const home=document.createElement('a');home.textContent='NINETY home';home.href=new URL('index.html',location.href).href;home.onclick=back.onclick;path.append(back,label,document.createTextNode(' · '),home);head.before(path);}
   setupFlow(setup);const club=$('n55Club');if(club&&!club.querySelector('[data-n83-shared]')){const a=anchor('Shared club manager',url('clubs','host'));a.dataset.n83Shared='1';a.onclick=e=>{if(!confirm('Open the shared club manager? Unpublished setup changes may not be saved.'))e.preventDefault();};club.append(a);}
  }
  // No duplicate All games / Club games actions inside setup. The breadcrumb is the exit.
  for(const dialog of document.querySelectorAll('.n680-page[open]')){
   const header=dialog.querySelector('.n60-head'),title=header?.querySelector('h2')?.textContent;
   if(!header||header.querySelector('[data-n81-link]')||!['My NINETY','My game calendar','Club game calendar','Game calendar','Platform administration','Game history management'].includes(title))continue;
   const host=['Club game calendar','Game calendar','Platform administration','Game history management'].includes(title);
   const page=title.includes('calendar')?'calendar':title==='My NINETY'?'my':'home';const a=anchor(['Platform administration','Game history management'].includes(title)?'Back to Super Admin':pending()?'Return to games':'All games',['Platform administration','Game history management'].includes(title)?url('admin','host',{section:'records'}):(!host&&pending())||url(page,host?'host':'member'));a.dataset.n81Link='1';a.style.fontSize='12px';a.style.minWidth='0';header.style.flexWrap='wrap';header.append(a);
  }
 }
 let handled=false;
 function route(){
  if(handled||!q.has('n81'))return;const where=q.get('n81'),setup=$('adminSetup');if(role==='member'&&where==='return'&&isVisible($('landingPage'))&&$('n60MemberEntry')&&!document.querySelector('.n680-page[open]')){handled=true;$('n60MemberEntry').click();return;}
  if(role==='host'&&window.n66HostIdentity?.()&&where==='admin'){handled=true;location.replace(url('admin','host'));return;}
  if(role==='host'&&where==='admin-records'&&window.n66HostIdentity?.()&&window.n605HostPermissions?.()?.admin&&window.n63History){handled=true;window.n63History();return;}
  if(role==='host'&&!setup?.classList.contains('hidden')&&window.n66HostIdentity?.()){
   if(where==='calendar'&&window.n664OpenCalendar){handled=true;window.n664OpenCalendar();}
   else if(where==='clubs'){handled=true;location.replace(url('clubs','host'));}
   else if(where==='club'||where==='club-records'){
    const label=q.get('club'),clubs=window.n55Clubs?.planningClubs?.()||[];
    if(label&&(label==='__oneoff__'||clubs.some(c=>c.label===label))){handled=true;try{if(label!=='__oneoff__'||window.n55Clubs.selectedForPlanning())window.n55Clubs.selectForPlanning(label);if(where==='club-records')setTimeout(()=>{const root=$('n55Club');const b=[...(root?.querySelectorAll('button')||[])].find(b=>b.textContent.trim()==='Lifetime stats');b?.click();root?.scrollIntoView({block:'start'});},150);}catch(e){window.n66Notify?.(e.message);} }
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

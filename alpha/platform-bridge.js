/* NINETY V8.4.1: role-aware links and guided setup, preserving existing game state and handlers. */
(()=>{'use strict';
 const $=id=>document.getElementById(id),q=new URLSearchParams(location.search),role=q.has('hostLogin')?'host':'member';
 const url=(page,role,extra={})=>{const u=new URL('games.html',location.href);u.searchParams.set('role',role);u.searchParams.set('page',page);for(const [k,v] of Object.entries(extra))if(v)u.searchParams.set(k,v);return u.href;};
 const Nav=window.NinetyNav;
 const studioEntry=(kind,page)=>{const dest=Nav.studio(kind,page);if(kind==='host'&&window.n66HostIdentity?.()){Nav.clear('host');location.assign(dest);return;}Nav.enter(kind,dest);};
 function anchor(text,href,cls='btn btn-secondary'){const a=document.createElement('a');a.className=cls;a.textContent=text;a.href=href;a.style.textDecoration='none';a.style.display='inline-flex';a.style.alignItems='center';a.style.justifyContent='center';return a;}
 const sheet=document.createElement('link');sheet.rel='stylesheet';sheet.href=new URL('setup-flow.css',location.href).href;document.head.append(sheet);
 const button=(text,fn,cls='btn btn-secondary')=>{const b=document.createElement('button');b.type='button';b.className=cls;b.textContent=text;b.onclick=fn;return b;};
 const isVisible=x=>!!x&&!x.classList.contains('hidden');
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
  if(l&&!$('n81LandingLink')){const a=anchor('Explore all NINETY games',new URL('games.html',location.href).href);a.id='n81LandingLink';a.style.width='100%';const footer=l.querySelector('.n44-entry footer');if(footer)footer.before(a);else l.append(a);}
  if(l){commonJoin();const host=l.querySelector('.n44-host button');if(host&&!host.dataset.n841){host.dataset.n841='1';host.onclick=()=>studioEntry('host','home');}const player=$('n60MemberEntry');if(player&&!player.dataset.n841){player.dataset.n841='1';player.textContent='Players · My games & invitations';player.onclick=()=>studioEntry('member','my');}}
  const tools=$('n60HostTools');if(tools&&!tools.hidden){const b=tools.querySelector('button');if(b&&!b.dataset.n83){b.dataset.n83='1';b.textContent='Super Admin';b.onclick=()=>location.href=url('admin','host');}}
  const setup=$('adminSetup'),dash=$('adminDashboard'),head=setup?.querySelector('.n605-workspace-head'),liveHead=dash?.querySelector('.n605-workspace-head');
  function hostBack(root,header,id,live){
   if(!root||!header||!isVisible(root)||$(id))return;
   const path=document.createElement('div');path.id=id;path.className='n841-game-path';
   const back=document.createElement('a');back.textContent='‹ Host dashboard';back.href=Nav.studio('host','home');back.onclick=e=>{
    const prompt=live?'Return to the host dashboard? Keep this game available to resume. Local automatic calling stops when you leave this page.':'Return to the host dashboard? Unpublished setup changes may not be saved.';
    if(!confirm(prompt))e.preventDefault();
   };
   const label=document.createElement('span');label.textContent=' / Tambola';path.append(back,label);header.before(path);
  }
  if(head&&isVisible(setup)){const h=head.querySelector('h2');if(h&&h.textContent!=='Tambola setup')h.textContent='Tambola setup';
   hostBack(setup,head,'n811GamePath',false);
   setupFlow(setup);const club=$('n55Club');if(club&&!club.querySelector('[data-n83-shared]')){const a=anchor('Shared club manager',Nav.studio('host','clubs'));a.dataset.n83Shared='1';a.onclick=e=>{if(!confirm('Open the shared club manager? Unpublished setup changes may not be saved.'))e.preventDefault();};club.append(a);}
  }
  hostBack(dash,liveHead,'n841LivePath',true);
  // One exit per native page. Only explicit studio journeys override the existing Close.
  // A page opened from a ticket or a nested calendar retains its original Back/Close.
  for(const dialog of document.querySelectorAll('.n680-page[open]')){
   const header=dialog.querySelector('.n60-head'),title=header?.querySelector('h2')?.textContent;
   if(!header)continue;
   header.querySelector('[data-n81-link]')?.remove();
   const close=header.querySelector('.n60-close');
   if(!close||dialog.classList.contains('n680-covered')||close.textContent.trim()==='Back'&&!close.dataset.n841Exit)continue;
   const auth=dialog.dataset.n7Auth,where=q.get('n81');let dest=null,label='';
   if(title==='My NINETY'&&Nav.isAuth('member')){
    label='Back to NINETY';dest=Nav.landing();
   }else if(title==='My NINETY'&&q.get('member')==='1'&&['records','history','return','calendar'].includes(where)){
    if(['login','confirmation'].includes(auth)){dest=Nav.landing();label='Back to NINETY';}
    else{const page={records:'account',history:'history',return:'my',calendar:'calendar'}[where];dest=Nav.studio('member',page);label={account:'Back to my account',history:'Back to game history',my:'Back to my games',calendar:'Back to calendar'}[page];}
   }else if(where==='calendar'&&['My game calendar','Club game calendar','Game calendar'].includes(title)){
    dest=Nav.studio(role==='host'?'host':'member','calendar');label='Back to calendar';
   }else if(where==='admin-records'&&['Platform administration','Game history management'].includes(title)){
    dest=Nav.studio('host','admin',{section:'records'});label='Back to Super Admin';
   }
   if(dest){
    close.dataset.n841Exit='1';close.textContent=label;close.onclick=()=>{
     if(dialog.n7CanLeave&&!dialog.n7CanLeave())return;
     if(title==='My NINETY'&&Nav.isAuth('member')){Nav.cancel('member');return;}
     location.replace(dest);
    };
   }
  }
 }
 let handled=false;
 function route(){
  if(handled||!q.has('n81'))return;
  const where=q.get('n81'),setup=$('adminSetup'),dash=$('adminDashboard'),identity=window.n66HostIdentity?.();
  if(role!=='host'||['auth','recovery','return','host-entry'].includes(where))return;
  if(!identity)return;
  if(where==='admin'){handled=true;location.replace(Nav.studio('host','admin'));return;}
  if(where==='admin-records'&&window.n605HostPermissions?.()?.admin&&window.n63History){handled=true;window.n63History();return;}
  if(where==='clubs'){handled=true;location.replace(Nav.studio('host','clubs'));return;}
  if(where==='calendar'&&(isVisible(setup)||isVisible(dash))&&window.n664OpenCalendar&&window.n605HostPermissions?.()){handled=true;if(window.n605HostPermissions().calendar!==false)window.n664OpenCalendar();else window.n66Notify?.('Calendar access is not assigned.');return;}
  if(where==='history'&&(isVisible(setup)||isVisible(dash))){
   const surface=isVisible(dash)?dash:setup;
   const tabs=$(surface===dash?'v22LiveNavigation':'v22Navigation');
   [...(tabs?.querySelectorAll('button')||[])].find(b=>b.textContent.trim()===(surface===dash?'Results':'Overview'))?.click();
   const hist=[...surface.querySelectorAll('summary')].find(x=>x.textContent.includes('Game history & cleanup'));
   if(hist){handled=true;hist.parentElement.open=true;hist.scrollIntoView({block:'start'});}return;
  }
  if(where==='club'||where==='club-records'){
   const label=q.get('club'),clubs=window.n55Clubs?.planningClubs?.()||[];
   if(isVisible(dash)){handled=true;window.n66Notify?.('Your saved Tambola game is open. Finish or close it before preparing another game.');return;}
   if(isVisible(setup)&&label&&(label==='__oneoff__'||clubs.some(c=>c.label===label))){handled=true;try{
    if(label!=='__oneoff__'||window.n55Clubs.selectedForPlanning())window.n55Clubs.selectForPlanning(label);
    if(where==='club-records')setTimeout(()=>{const root=$('n55Club');const b=[...(root?.querySelectorAll('button')||[])].find(b=>b.textContent.trim()==='Lifetime stats');b?.click();root?.scrollIntoView({block:'start'});},150);
   }catch(e){window.n66Notify?.(e.message);}}
  }
 }
 let queued=false;function run(){if(queued)return;queued=true;requestAnimationFrame(()=>{queued=false;mount();route();});}
 new MutationObserver(records=>{if(records.some(r=>r.target===document.body||r.target=== $('adminSetup')||r.target=== $('adminDashboard')||r.target=== $('landingPage')||(r.target.closest?.('#adminSetup:not(.hidden),#adminDashboard:not(.hidden),.n680-page[open]')&&[...r.addedNodes].some(n=>n.nodeType===1))))run();}).observe(document.body,{childList:true,subtree:true});
 for(const id of ['adminSetup','adminDashboard','landingPage'])if($(id))new MutationObserver(run).observe($(id),{attributes:true,attributeFilter:['class']});
 run();
 // Bounded wait for asynchronous host library hydration only when explicitly requested.
 if(q.has('n81')&&!['auth','recovery','return','host-entry'].includes(q.get('n81'))){let n=0;const timer=setInterval(()=>{route();if(handled||++n>=20)clearInterval(timer);},700);}
})();

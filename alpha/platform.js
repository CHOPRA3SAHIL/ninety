(()=>{'use strict';
const N=window.N81,$=id=>document.getElementById(id),root=$('page'),notice=$('globalNotice'),q=new URL(location.href).searchParams;
const hash=new URLSearchParams(location.hash.slice(1)),invite=hash.get('invite'),joinCode=hash.get('joinCode'),joinToken=hash.get('joinToken'),role=N.scope,visitor=!invite&&!joinCode&&!['host','member'].includes(q.get('role'));
let ctx=null,user=null,rows=[],tamb=[],jobs=0,loading=false,tab=q.get('page')||'home',filter=q.get('game')||'all',profileRequired=false,year=new Date().getFullYear(),clubSelected=q.get('club'),currentId=q.get('match'),publicInvite=null,selectedClub=null;
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const el=(tag,text=null,cls='')=>{const n=document.createElement(tag);if(text!==null)n.textContent=text;if(cls)n.className=cls;return n;};
const button=(text,fn,cls='')=>{const b=el('button',text,cls);b.type='button';b.onclick=fn;return b;};
const link=(text,href,cls='button')=>{const a=el('a',text,cls);a.href=href;if(new URL(href,location.href).searchParams.get('n81')==='return')a.onclick=()=>N.rememberReturn(location.href);return a;};
const div=(cls,...children)=>{const d=el('div',null,cls);d.append(...children.filter(Boolean));return d;};
const action=(...children)=>div('actions',...children), panel=(...nodes)=>div('panel',...nodes);
const asArray=x=>Array.isArray(x)?x:[];
const validSeat=(c,i)=>Number.isInteger(i)&&i>=0&&i<asArray(c.seats).length;
const teamName=(c,i)=>asArray(c.seats).filter((x,k)=>(x.seat??k)%2===i).map(x=>x.name).join(' & ')||['White','Black'][i];
function selected(){return asArray(ctx?.ownedClubs).find(c=>c.id===selectedClub);}
function chooseClub(id){selectedClub=id||null;try{sessionStorage.setItem('n82-club:'+ (user.id||user.email),selectedClub||'');}catch{}}
function clubPicker(){const [l,c]=select('Who are you playing with?',[['','One-off game'],...asArray(ctx?.ownedClubs).map(x=>[x.id,x.label+' · '+asArray(x.roster).length+' members'])],selected()?.id||'');c.onchange=()=>{chooseClub(c.value);render(false);};return div('club-context',panel(el('h2','Choose your club'),l,el('p','Use the same club roster in Tambola and Carrom. Choose attending players in each game setup.','sub'),link('Manage clubs',route('clubs'),'button')));}
function tambolaSetup(schedule=false){return legacy('host',schedule?'calendar':'club',!schedule?{club:selected()?.label||'__oneoff__'}:{});}
function joinForm(){const f=el('form',null,'form'),[cl,c]=field('Game code','text',joinCode||'',true),[tl,t]=field('Private invitation code (if provided)','text',joinToken||'');c.autocomplete='off';c.maxLength=14;t.autocomplete='off';t.spellcheck=false;const b=el('button','Join game','primary');b.type='submit';f.append(cl,tl,b);f.onsubmit=e=>{e.preventDefault();const code=c.value.trim().toUpperCase(),token=t.value.trim();if(!/^\d{6}$/.test(code)&&!/^C-[A-F0-9]{12}$/.test(code)){message('Enter a six-digit Tambola code or a Carrom code beginning C-.',true);return;}if(token&&!UUID.test(token)){message('Enter the complete private invitation code.',true);return;}if(/^\d{6}$/.test(code)&&token){location.href=N.url('index.html',{room:code},'invite='+encodeURIComponent(token));return;}location.href=N.url('games.html',{role:'member',page:'join'},'joinCode='+encodeURIComponent(code)+(token?'&joinToken='+encodeURIComponent(token):''));};return f;}
async function joinPage(){root.append(heading('Join a game','One entry for Tambola and Carrom.'));root.append(panel(joinForm()));if(!joinCode)return;const code=joinCode.trim().toUpperCase(),token=joinToken||null;if(!/^\d{6}$/.test(code)&&!/^C-[A-F0-9]{12}$/.test(code)||token&&!UUID.test(token)){message('Check your game and invitation codes.',true);return;}
 if(/^\d{6}$/.test(code)&&token){location.replace(N.url('index.html',{room:code},'invite='+encodeURIComponent(token)));return;}
 if(!user&&!token){root.append(div('section',panel(el('p','Sign in to find your securely linked game, or enter your private invitation code above.'),button('Sign in',()=>{tab='account';render(false);},'primary'))));return;}
 try{if(/^C-/.test(code)){const v=await N.rpc('ninety_carrom_join_route_v82',{code_in:code,invite_in:token});if(!v?.match||!UUID.test(v.match))throw Error('Match not available to this account or invitation.');location.replace(token?invitationLink(token):route('match',{match:v.match}));}
 else{const games=asArray(await N.rpc('ninety_member_games_v698')),g=games.find(x=>String(x.code)===code&&x.canJoin&&UUID.test(x.room||''));if(!g)throw Error('No linked Tambola ticket found. Ask your host for your private invitation.');const v=await N.rpc('ninety_account_join_v698',{rid:g.room});if(!UUID.test(v.invitation)||String(v.code)!==code)throw Error('Private access unavailable');location.replace(N.url('index.html',{room:v.code},'invite='+encodeURIComponent(v.invitation)));}}catch(e){message(e.message,true);}
}

const date=x=>x?new Date(x).toLocaleString('en-IN',{day:'numeric',month:'short',year:'numeric',hour:'numeric',minute:'2-digit'}):'Ready when you are';
const message=(s='',error=false)=>{notice.textContent=s;notice.className='notice'+(error?' error':'');};
function heading(title,sub='',...right){return div('head',div('',el('h1',title),sub?el('p',sub,'sub'):null),right.length?action(...right):null);}
function route(page,extra={},fragment=''){return N.url('games.html',{role,page,...extra},fragment);}
function go(page,extra={}){if(loading)return;tab=page;filter=extra.game||'all';currentId=extra.match||null;clubSelected=extra.club||null;history.pushState(null,'',route(page,extra));render(true);}
function legacy(kind='member',section=null,extra={}){
 return N.url('index.html',{[kind==='host'?'hostLogin':'member']:'1',...(section?{n81:section}:kind==='host'?{n81:'host-entry'}:{}),...extra});
}
function authLink(){return legacy(role,'return');}
function section(title,nodes){return div('section',div('section-title',el('h2',title)),...nodes);}
function status(x){return x.status||x.state||'scheduled';}
function pill(x){const s=status(x).toLowerCase();return el('span',s.replaceAll('_',' ').replace(/^./,a=>a.toUpperCase()),'pill '+s);}
function empty(text){return el('div',text,'empty');}
async function perform(b,fn){if(b?.disabled)return;if(b)b.disabled=true;try{message('');await fn();}catch(e){message(e.message,true);}finally{if(b)b.disabled=false;}}
function control(label,field,small){return div('field',el('label',label),field,small?el('small',small):null);}
let fieldId=0;
function field(label,type,value='',required=false){const input=el('input');input.type=type;input.id='field'+(++fieldId);input.value=value;input.required=required;const wrap=control(label,input);wrap.querySelector('label').htmlFor=input.id;return [wrap,input];}
function select(label,options,value){const input=el('select');input.id='field'+(++fieldId);for(const [v,l] of options){const o=el('option',l);o.value=v;input.append(o);}if(value!==undefined)input.value=value;const wrap=control(label,input);wrap.querySelector('label').htmlFor=input.id;return [wrap,input];}
function saveFile(name,text,type='text/plain'){const url=URL.createObjectURL(new Blob([text],{type}));const a=link('',url);a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1500);}
async function share(text){if(navigator.share){try{await navigator.share({text});return;}catch(e){if(e.name==='AbortError')return;}}if(navigator.clipboard?.writeText){try{await navigator.clipboard.writeText(text);message('Copied to clipboard.');return;}catch{}}prompt('Copy this text',text);}
function invitationLink(token){return N.url('games.html',{role:'member'},'invite='+encodeURIComponent(token));}
function inviteText(c,seat){return 'NINETY · Carrom\n'+c.title+'\n'+c.club+(c.code?'\nGame code: '+c.code:'')+'\n'+date(c.at)+(seat?'\n'+seat.name+' · your private seat\nPrivate invitation code: '+seat.token:'')+'\n'+(seat?'Accept your invitation: ':'View match: ')+invitationLink(seat?.token||c.eventToken);}
function ics(c){const esc=s=>String(s).replace(/[\\;,]/g,'\\$&').replace(/\r?\n/g,'\\n');const ds=x=>new Date(x).toISOString().replace(/[-:]/g,'').replace(/\.\d+Z$/,'Z');if(!c.at)throw Error('This match has no scheduled time');const desc=c.eventToken?invitationLink(c.eventToken):'Open My NINETY';return ['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//NINETY//Carrom//EN','BEGIN:VEVENT','UID:'+c.id+'@ninety','DTSTAMP:'+ds(Date.now()),'DTSTART:'+ds(c.at),'DTEND:'+ds(Date.parse(c.at)+3600000),'SUMMARY:'+esc(c.title),'DESCRIPTION:'+esc(desc),'STATUS:'+(c.status==='cancelled'?'CANCELLED':'CONFIRMED'),'END:VEVENT','END:VCALENDAR',''].join('\r\n');}
async function readSession(){
 try{const s=await N.session(role);user=s?.user||null;if(!user)return;
 ctx=await N.rpc('ninety_platform_context_v81');
 profileRequired=role==='member'&&!ctx.profile;
 if(role==='host'){try{selectedClub=clubSelected||sessionStorage.getItem('n82-club:'+(user.id||user.email))||null;}catch{selectedClub=clubSelected||null;}if(!selected())selectedClub=null;}
 }catch(e){if(user)message('Platform services unavailable: '+e.message+'. Tambola and local Carrom remain available.',true);}
 const side=$('sideAccount');side.replaceChildren(el('strong',ctx?.profile?.name||user?.email||'Welcome'),el('p',user?(role==='host'?'Host workspace':'Player account'):'Sign in to view your games.','sub'),link(user?'Account':'Sign in',route('account'),'button'));
 $('adminNav').hidden=!ctx?.admin||role!=='host';
}
async function loadCarrom(){if(!ctx)return;rows=asArray(await N.rpc('ninety_carrom_list_v81'));}
async function loadTambola(page){
 if(!user)return [];
 if(role==='host'){
  if(!ctx?.host)return [];
  if(page==='calendar')return asArray(await N.rpc('ninety_calendar_manage_v667',{op:'list'})).map(x=>({...x,game:'tambola',status:x.cancelled?'cancelled':x.roomState||'scheduled',at:x.startsAt,club:x.club||x.clubLabel}));
  if(page==='my'||page==='history')return asArray(await N.rpc('ninety_history_v605',{archived:false,page_offset:0})).map(x=>({...x,game:'tambola',status:String(x.status||'').toLowerCase(),title:x.title||x.finale?.occasion||x.occasion||'Tambola game',club:x.club||x.finale?.club||x.club_label||'One-off game',at:x.completed_at||x.started_at||x.sort_at||x.created_at}));
 }else{
  if(page==='calendar')return asArray(await N.rpc('ninety_my_calendar_v61',{calendar_year:year})).map(x=>({...x,game:'tambola',status:x.cancelled?'cancelled':'scheduled',at:x.startsAt}));
  if(page==='history'){const d=await N.rpc('ninety_member_records_v604',{period:'all',page_offset:0});return asArray(d.history).map(x=>({...x,game:'tambola',status:'completed'}));}
  if(page==='my')return asArray(await N.rpc('ninety_member_games_v698')).map(x=>({...x,game:'tambola',status:x.state}));
 }
 return [];
}
function row(c,mode='my'){
 const isCarrom=c.game==='carrom',s=status(c).toLowerCase(),id=c.id||c.event||c.room;
 const meta=[isCarrom?'Carrom · '+(c.seatCount===4?'Doubles':'Singles'):'Tambola',c.club||'One-off game',c.at?date(c.at):null].filter(Boolean).join(' · ');
 let a;
 if(isCarrom)a=link(s==='live'?'Open match':s==='completed'?'View result':'Open event',route('match',{match:id}),'button');
 else if(role==='member'&&c.canJoin&&UUID.test(c.room||'')){a=button('Join Tambola',()=>perform(a,async()=>{const v=await N.rpc('ninety_account_join_v698',{rid:c.room});if(!/^\d{6}$/.test(String(v.code))||!UUID.test(v.invitation))throw Error('Private access unavailable');location.href=N.url('index.html',{room:v.code},'invite='+encodeURIComponent(v.invitation));}),'primary');}
 else if(role==='member'&&UUID.test(c.event||(mode==='calendar'?c.id:'')||'')){a=link('View invitation',N.url('index.html',{},'my-event='+encodeURIComponent(c.event||c.id)),'button');}
 else a=link(mode==='calendar'?'Open Tambola calendar':mode==='history'?'Open Tambola history':'Open Tambola',legacy(role,mode==='calendar'?'calendar':mode==='history'?'history':null),'button');
 const at=c.at&&Number.isFinite(Date.parse(c.at))?new Date(c.at):null;
 return div('row-card',mode==='calendar'&&at?div('date-tile',el('strong',at.getDate()),el('small',at.toLocaleString('en',{month:'short'}).toUpperCase())):null,div('info',pill(c),el('h3',c.title||'Tambola game'),el('p',meta),c.delayMessage?el('p',c.delayMessage):null),action(a));
}
function guestHome(){
 root.append(div('public-hero',div('hero-copy',el('span','NINETY · SOCIAL GAMING','kicker'),el('h1','Good games. Great company.'),el('p','Bring your people together, from Tambola night to a friendly Carrom match.','sub'),action(link('Host login',N.url('games.html',{role:'host',page:'home'}),'button primary'),link('Players',N.url('games.html',{role:'member',page:'my'}),'button'))),div('hero-right',el('h2','Joining a game?'),el('p','Use your invitation or enter the game codes supplied by your host.','sub'),joinForm())));
 root.append(section('Explore the games',[gameCards(true)]));
}
function gameCards(publicView=false){
 const tambArt=div('game-art tambola',div('balls',el('span','12'),el('span','55'),el('span','90'))),img=el('img');img.src='carrom/board-preview.png';img.alt='Carrom board';const carArt=div('game-art carrom',img);
 const host=role==='host'&&!publicView;let resume=false;try{const saved=JSON.parse(localStorage.getItem('housieGame')||'null');resume=Array.isArray(saved?.players)&&saved.players.length>0&&Array.isArray(saved.calledNumbers);}catch{}
 const tambActions=publicView?action(link('Explore Tambola',N.url('index.html'),'button')):host?action(link(resume?'Continue saved Tambola':'Open Tambola workspace',(resume?legacy('host'):tambolaSetup()),'button primary')):action(button('My Tambola games',()=>go('my',{game:'tambola'}),'primary'),button('Join game',()=>go('join')));
 const carActions=publicView?action(link('Practice Carrom',N.url('carrom/index.html',visitor?{}:{role}),'button'),link('Connected preview',N.url('carrom/demo.html',visitor?{}:{role}),'button')):host?action(ctx?.canCreate?button('Set up Carrom',()=>go('create',{game:'carrom',club:selected()?.id}),'primary'):link('Practice Carrom',N.url('carrom/index.html',visitor?{}:{role}),'button primary'),link('Connected preview',N.url('carrom/demo.html',visitor?{}:{role}),'button')):action(button('My Carrom matches',()=>go('my',{game:'carrom'}),'primary'),link('Practice',N.url('carrom/index.html',visitor?{}:{role}),'button'),link('Connected preview',N.url('carrom/demo.html',visitor?{}:{role}),'button'));
 return div('games',div('game-card',tambArt,div('game-info',el('h2','Tambola'),el('p',host?'Host a classic, smart or connected game.':'Tickets, invitations and family game nights.','sub'),tambActions)),div('game-card',carArt,div('game-info',el('h2','Carrom'),el('p',host?'Set up singles or four-player doubles using your selected club.':'Play locally, practise shots or join a match.','sub'),carActions)));
}
function home(){
 if(visitor){guestHome();return;}
 if(!user){login();return;}
 const live=rows.find(x=>!x.archived&&x.status==='live'),waiting=rows.filter(x=>!x.archived&&x.status==='waiting').sort((a,b)=>(Date.parse(a.at)||Infinity)-(Date.parse(b.at)||Infinity))[0],next=live||waiting;
 root.append(heading(role==='host'?'Host dashboard':'Your games',role==='host'?'Choose a game to host, or return to your existing games.':'Join your games, explore and practise.'));
 if(next)root.append(div('banner',el('span',live?'LIVE NOW':'YOUR NEXT CARROM MATCH','kicker'),el('h2',next.title),el('p',next.club+' · '+date(next.at),'sub'),action(link(live?'Open match':'View event',route('match',{match:next.id}),'button'))));
 if(role==='host')root.append(clubPicker());
 root.append(gameCards());
 root.append(section(role==='host'?'Your workspace':'Your NINETY account',[div('shortcut-grid',...[[role==='host'?'Manage games':'My games','my','Live games and invitations'],['Calendar','calendar','Plan and join upcoming games'],['Clubs','clubs','Your groups and rosters'],['History','history','Results and past games']].map(([title,page,sub])=>div('shortcut-card',el('h3',title),el('p',sub,'sub'),button('Open '+title.toLowerCase(),()=>go(page)))))]));
}

function login(){
 root.append(heading(role==='host'?'Host login':'Player login','Use your existing NINETY account.'));
 const f=el('form',null,'form'),[l,e]=field('Email address','email','',true),[p,pw]=field('Password','password','',true);e.autocomplete='email';pw.autocomplete='current-password';
 const submit=el('button','Sign in','primary');submit.type='submit';f.append(l,p,submit);
 f.onsubmit=ev=>{ev.preventDefault();perform(submit,async()=>{const {error}=await N.client(role).auth.signInWithPassword({email:e.value.trim(),password:pw.value});if(error)throw Error(error.message);pw.value='';await readSession();chrome();await loadCarrom();if(joinCode){tab='join';await render(false);}else if(invite){tab='invite';await render(false);}else go(role==='host'?'home':'my');});};
 root.append(div('login-shell',div('login-art',el('span','NINETY.','login-wordmark'),el('h2',role==='host'?'Bring everyone together.':'Your seat is waiting.'),el('p',role==='host'?'Manage your games, clubs, calendar and results.':'Your invitations, tickets and game history are all here.','sub')),div('panel login',f,div('section',action(link(role==='member'?'Create account or reset password':'Host registration & password recovery',authLink(),'button'),role==='member'?link('Join with game code',route('join'),'button'):null)))));
}
function account(){if(!user){login();return;}root.append(heading('Your NINETY account',user.email||''));root.append(panel(el('h2',ctx?.profile?.name||(role==='host'?'Host account':'Player profile')),el('p',profileRequired?'Complete your profile so your invitation can match your mobile number.':'Your existing account is shared across games.','sub'),action(link(profileRequired?'Complete player profile':'Manage existing account',authLink(),'button primary'),button('Sign out',async()=>{if(!confirm('Sign out of this '+role+' account?'))return;await N.client(role).auth.signOut({scope:'local'});location.href=route('home');}))));}
function filterBar(){return div('filter',...['all','tambola','carrom'].map(x=>{const b=button(x==='all'?'All games':x==='tambola'?'Tambola':'Carrom',()=>{filter=x;render(false);});b.setAttribute('aria-pressed',String(filter===x));return b;}));}
function listPage(page){
 const title={my:role==='host'?'Manage games':'My games',calendar:'Game calendar',history:'Game history'}[page];
 root.append(heading(title,page==='my'?'Your live and upcoming games.':page==='calendar'?'All game nights, in one place.':'Game-specific scores and reports stay separate.',...(role==='host'&&ctx?.canCreate&&page!=='history'&&(page!=='calendar'||ctx.canSchedule)?[button(page==='calendar'?'Schedule a game':'Create a game',()=>go('create',{schedule:page==='calendar'?'1':null}),'primary')]:[]),button('Refresh',()=>render(true))));
 if(!user){root.append(panel(el('p','Sign in to view your games.'),button('Sign in',()=>go('account'),'primary')));return;}
 const local=rows.filter(x=>page==='history'?x.status==='completed'||x.status==='cancelled':page==='calendar'?x.at&&!x.archived&&new Date(x.at).getFullYear()===year:!x.archived&&['waiting','live'].includes(x.status));
 const old=tamb.filter(x=>page==='history'?['completed','cancelled'].includes(status(x).toLowerCase()):page==='my'?!['completed','cancelled'].includes(status(x).toLowerCase()):!x.archived&&(!x.at||new Date(x.at).getFullYear()===year));
 const ordered=[...local,...old].filter(x=>filter==='all'||x.game===filter);
 ordered.sort((a,b)=>page==='history'?(Date.parse(b.completedAt||b.at||b.createdAt)||0)-(Date.parse(a.completedAt||a.at||a.createdAt)||0):((a.status==='live'?0:1)-(b.status==='live'?0:1))||((Date.parse(a.at)||Infinity)-(Date.parse(b.at)||Infinity)));
 const bar=div('section-title',filterBar(),page==='calendar'?action(button('‹',()=>{year--;render(true);}),el('strong',year),button('›',()=>{year++;render(true);})):null);
 root.append(panel(bar,...(ordered.length?ordered.map(c=>row(c,page)):[empty('No games in this view.')]),...(page==='history'?[div('section',link('Complete Tambola reports & settlements',legacy(role,'history'),'button'))]:[])));
}
function clubs(){root.append(heading('Your clubs','One club. Every game.',...(role==='host'?[link('Manage club rosters',legacy('host','clubs'),'button')]:[])));if(!user){root.append(panel(el('p','Sign in to access your clubs.'),button('Sign in',()=>go('account'),'primary')));return;}const items=role==='host'?asArray(ctx?.ownedClubs):asArray(ctx?.memberClubs);if(!items.length){root.append(empty('No linked clubs yet. Existing club memberships appear automatically.'));return;}
 for(const c of items){const matches=rows.filter(x=>x.clubId===c.id),complete=matches.filter(x=>x.status==='completed'),stats=div('stats',div('stat',el('strong',asArray(c.roster).length||'—'),el('small','Members')),div('stat',el('strong',complete.length),el('small','Carrom matches')),div('stat',el('strong',matches.filter(x=>x.status==='waiting'||x.status==='live').length),el('small','Upcoming/live')));
 root.append(div('section',panel(div('section-title',el('h2',c.label)),stats,div('section',action(role==='host'?link('Tambola setup',legacy('host','club',{club:c.label}),'button'):link('Tambola records',legacy('member'),'button'),role==='host'&&ctx?.canCreate?button('Create Carrom match',()=>{chooseClub(c.id);go('create',{club:c.id,game:'carrom'});},'primary'):link('My games',route('my'),'button'),role==='host'?button('Use this club',()=>{chooseClub(c.id);go('home');}):null)),...complete.slice(0,3).map(x=>row(x,'history')))));}
}
function create(){
 const params=new URL(location.href).searchParams,schedule=params.get('schedule')==='1';
 root.append(heading(params.get('game')==='carrom'?'Carrom match setup':schedule?'Schedule a game':'Create a game','',button('Back to games',()=>go('home'))));
 if(role!=='host'||!user||!ctx?.canCreate){root.append(panel(el('p','Sign in with an authorised host account.'),link('Host login',N.url('games.html',{role:'host',page:'account'}),'button primary')));return;}
 if(params.get('game')!=='carrom'){
  root.append(div('games',panel(el('h2','Tambola'),el('p',schedule?'Plan a Tambola event in the existing calendar.':'Configure players, patterns, funds and settings.','sub'),link(schedule?'Plan Tambola':'Open Tambola setup',tambolaSetup(schedule),'button primary')),panel(el('h2','Carrom'),el('p','Choose two or four players and the match format.','sub'),button(schedule?'Plan Carrom':'Set up Carrom',()=>go('create',{game:'carrom',schedule:schedule?'1':null,club:clubSelected||selected()?.id}),'primary'))));return;
 }
 if(!ctx.enabled)root.append(div('section',panel(el('h2','Connected Carrom preview'),el('p','Online matches are disabled. Configure your actual club and players below, then try the match privately in this browser. No database match will be created.','sub'))));
 const f=el('form',null,'form'),[tl,t]=field('Match title','text','Carrom match',true);t.maxLength=100;
 const owned=asArray(ctx.ownedClubs),[cl,c]=select('Club',[['','One-off game'],...owned.map(x=>[x.id,x.label])],clubSelected||selected()?.id||'');
 const [atL,at]=field('Scheduled date and time (optional)','datetime-local');if(!ctx.canSchedule){at.disabled=true;}else if(schedule){at.required=true;}
 const [countL,count]=select('Players',[['2','Singles · 2 players'],['4','Doubles · 4 players']],'2');
 const players=el('fieldset');let seatInputs=[],seatFields=[],lastClub=c.value;
 function roster(){const old=lastClub===c.value?seatFields.map(a=>a.map(x=>x.value)):[];lastClub=c.value;const n=count.value==='4'?4:2;players.replaceChildren(el('legend',n===4?'Teams · opposite seats are partners':'Players — white and black'));seatInputs=[];seatFields=[];const club=owned.find(x=>x.id===c.value);
 for(let i=0;i<n;i++){const label=n===4?['White · Player 1','Black · Player 1','White · Player 2','Black · Player 2'][i]:i===0?'White player':'Black player';if(club){const [l,s]=select(label,[['','Choose member'],...asArray(club.roster).map((x,k)=>[String(k),x.name+' · '+String(x.phone).slice(-4)])],old[i]?.[0]||'');s.required=true;players.append(l);seatFields.push([s]);seatInputs.push(()=>{const v=club.roster[Number(s.value)];if(s.value===''||!v)throw Error('Choose every player');return {name:v.name,phone:String(v.phone)};});}else{const [nl,nm]=field(label+' name','text',old[i]?.[0]||'',true),[pl,p]=field('Mobile with country code','tel',old[i]?.[1]||'',!!ctx.enabled);nm.maxLength=100;players.append(div('grid2',nl,pl));seatFields.push([nm,p]);seatInputs.push(()=>({name:nm.value.trim(),phone:p.value.trim()}));}}
 }c.onchange=()=>{chooseClub(c.value);roster();};count.onchange=roster;roster();
 const [fl,format]=select('Match format',[['match','Full match · 25 points / 8 boards'],['single','Single board']]);
 const [sl,surface]=select('Surface',[['standard','Standard'],['fast','Fast'],['grippy','Grippy']]);
 const [bl,theme]=select('Board finish',[['classic','Classic teak'],['maple','Tournament maple'],['walnut','Heritage walnut'],['emerald','Emerald edition']]);
 const [gl,guide]=select('Aiming assistance',[['standard','Standard'],['beginner','Beginner'],['expert','Expert']]);
 const [pl,policy]=select('Player access',[['secure','Secure · private link / recognised account'],['trusted','Trusted group · unverified mobile match']]);
 N.rpc('ninety_access_default_v698',{op:'read'}).then(v=>{if(['secure','trusted'].includes(v))policy.value=v;}).catch(()=>{});
 const spect=el('input');spect.type='checkbox';const sp=el('label','Allow securely linked club members to watch','check');sp.prepend(spect);
 const submit=el('button',ctx.enabled?'Create match & invitations':'Create preview match','primary');submit.type='submit';const preview=el('button','Preview this setup');preview.type='submit';
 f.append(tl,div('grid2',cl,atL),countL,players,div('grid2',fl,sl,bl,gl,pl),sp,el('p','Players accept using their existing account. The host starts after all players accept. Trusted mobile access is limited to this match.','sub'),action(submit,ctx.enabled?preview:null));
 f.onsubmit=ev=>{ev.preventDefault();perform(submit,async()=>{const seats=seatInputs.map(x=>x()),phones=seats.map(x=>x.phone.replace(/[^0-9]/g,''));if(seats.some(x=>!x.name)||c.value&&new Set(phones).size!==phones.length)throw Error('Choose distinct players');if(!ctx.enabled||ev.submitter===preview){sessionStorage.setItem('n82-demo-draft',JSON.stringify({title:t.value,players:seats.map(x=>x.name),club:owned.find(x=>x.id===c.value)?.label||'One-off game',surface:surface.value,theme:theme.value,guide:guide.value,format:format.value}));location.href=N.url('carrom/demo.html',{role:'host'});return;}if(phones.some(x=>x.length<10||x.length>15)||new Set(phones).size!==phones.length)throw Error('Enter a unique mobile number with country code for every player');await N.health();const card=await N.rpc('ninety_carrom_create_v82',{title_in:t.value,club_in:c.value||null,seats_in:seats,starts_in:at.value?new Date(at.value).toISOString():null,surface_in:surface.value,theme_in:theme.value,guide_in:guide.value,format_in:format.value,policy_in:policy.value,spectators_in:spect.checked});go('match',{match:card.id});});};root.append(div('section',panel(f)));
}
function gameURL(c){return N.url('carrom/index.html',{match:c.id,role});}
async function matchPage(mid){
 if(!UUID.test(mid||'')){root.append(empty('Match unavailable.'));return;}
 let c;try{c=await N.rpc('ninety_carrom_view_v81',{mid});}catch(e){root.append(heading('Carrom match'),panel(el('p',e.message),button('Return to My games',()=>go('my'))));return;}
 if(tab!=='match'&&tab!=='invite')return;
 const s=c.status,win=c.winner;
 root.append(heading(c.title,'Carrom · '+c.club,button('Refresh',()=>render(false))));
 const p=panel(div('section-title',pill(c),el('span',date(c.at),'sub')),c.code?el('p','Game code: '+c.code,'sub'):null,c.delayMessage?el('p',c.delayMessage,'notice'):null,el('h2',s==='waiting'?'Players':s==='completed'?'Final result':s==='cancelled'?'Match cancelled':'Match overview'));
 for(const seat of asArray(c.seats)){const n=div('seat',div('',el('strong',(seat.seat%2===0?'White':'Black')+(c.seatCount===4?' · Seat '+(seat.seat+1):'')+' · '+seat.name),el('p',seat.joined?(seat.answer==='yes'?'Accepted':'Declined'):'Not joined','sub')),el('span',seat.answer,'pill'));if(c.isHost&&seat.token&&s==='waiting')n.append(action(button('Share private invitation',()=>share(inviteText(c,seat)))));p.append(div('row-card',n));}
 const hasSeat=validSeat(c,c.mySeat),claimable=validSeat(c,c.claimSeat),seat=hasSeat?c.seats[c.mySeat]:null;
 if(role==='member'&&s==='waiting'&&(hasSeat||claimable)){
  const no=button('Decline invitation',()=>perform(no,async()=>{await N.rpc('ninety_carrom_claim_v81',{mid,seat_no:hasSeat?c.mySeat:c.claimSeat,answer_in:'no'});render(false);}));
  if(seat?.answer==='yes'){p.append(div('section',el('p','Your invitation is accepted.','notice'),no));}
  else{const yes=button('Accept invitation',()=>perform(yes,async()=>{await N.rpc('ninety_carrom_claim_v81',{mid,seat_no:hasSeat?c.mySeat:c.claimSeat,answer_in:'yes'});render(false); }),'primary');p.append(div('section',action(yes,no)));}
 }
 if(c.score)p.append(div('results',...c.score.map((v,i)=>div('result',el('span',teamName(c,i),'sub'),el('strong',v+' pts')))));
 if(s==='completed'){p.append(el('p',win===null||win===undefined?'Match complete':teamName(c,win)+' wins!'));const text=()=>['NINETY · Carrom',c.title,c.club,...c.score.map((v,i)=>teamName(c,i)+': '+v+' points'),win!==null&&win!==undefined?'Winner: '+teamName(c,win):'Completed'].join('\n');p.append(div('section',action(link('View final board',gameURL(c),'button primary'),button('Share result',()=>share(text())),button('Download report',()=>saveFile('ninety-carrom-'+c.id+'.txt',text())))));}
 if(s==='live'||s==='waiting'&&(c.isHost||hasSeat&&seat?.answer==='yes')){p.append(div('section',action(link(s==='live'?'Open match':'Open match lobby',gameURL(c),'button primary'))));}
 if(s==='waiting'&&!c.isHost&&hasSeat&&seat?.answer==='yes')p.append(el('p','Your seat is saved. The host starts the match after all players accept. Open the match lobby to wait; it will follow the server automatically.','notice'));
 if(c.isHost&&s==='waiting'&&ctx?.canSchedule){
 const edit=el('details');edit.append(el('summary','Reschedule / announce delay'));
 const f=el('form',null,'form'),[l,a]=field('New date and time','datetime-local','',true),[ml,m]=field('Message to invited players','text',c.delayMessage||'');m.maxLength=240;
 const submit=el('button','Save updated schedule','primary');submit.type='submit';f.append(l,ml,el('p','Existing acceptances and invitation links are retained.','sub'),submit);
 f.onsubmit=e=>{e.preventDefault();perform(submit,async()=>{await N.rpc('ninety_carrom_reschedule_v81',{mid,expected:c.revision,starts_in:new Date(a.value).toISOString(),message_in:m.value});render(false);});};edit.append(f);p.append(div('section',edit));
 }
 if(c.isHost&&c.eventToken){const items=[button('Share event link',()=>share(inviteText(c)))];if(c.at)items.push(button('Add to calendar',()=>saveFile('ninety-carrom.ics',ics(c),'text/calendar')));p.append(div('section',action(...items)));}
 if(c.isHost){const doOp=(op,confirmation)=>async()=>{await N.rpc('ninety_carrom_manage_v81',{mid,op,expected:c.revision,confirmation});if(op==='delete')go('my');else render(false);};let ops=[];
  if(s==='waiting'||s==='live'){const b=button('Cancel match',()=>{const phrase=s==='live'?'CANCEL STARTED MATCH':'CANCEL';if(s==='live'?prompt('Type '+phrase+' to cancel without results.')===phrase:confirm('Cancel this unused match?'))perform(b,doOp('cancel',phrase));},'danger');ops.push(b);}
  if(s==='waiting'){const b=button('Delete unused event',()=>{if(confirm('Delete this unused event and invalidate invitations?'))perform(b,doOp('delete','DELETE'));},'danger');ops.push(b);}
  if(s==='completed'||s==='cancelled'){const b=button(c.archived?'Restore event':'Archive event',()=>perform(b,doOp(c.archived?'restore':'archive',null)));ops.push(b);}
  if(ops.length)p.append(div('section',action(...ops)));
 }
 if(c.at&&!c.isHost)p.append(div('section',action(button('Add to calendar',()=>saveFile('ninety-carrom.ics',ics(c),'text/calendar')))));
 root.append(p);
}
async function invitationPage(){
 if(!UUID.test(invite||'')){root.append(empty('Invitation unavailable.'));return;}
 try{publicInvite=await N.rpc('ninety_carrom_invite_v81',{invite});}catch(e){root.append(heading('Invitation unavailable'),el('p',e.message,'notice'));return;}
 const c=publicInvite;root.append(heading(c.title,'Carrom · '+c.club),panel(pill(c),el('h2',c.personal?'Your private invitation':'Game invitation'),el('p',date(c.at),'sub'),c.delayMessage?el('p',c.delayMessage,'notice'):null,c.name?el('p','Invited player: '+c.name):null));
 if(c.status==='cancelled'){root.append(div('section',empty('The host cancelled this match.')));return;}
 if(c.status==='completed'){root.append(div('section',panel(el('h2','Match completed'),el('p',c.score?'Final score: '+c.score.map((x,i)=>(asArray(c.players).filter((_,k)=>k%2===i).join(' & ')||['White','Black'][i])+' '+x).join(' · '):'Open your account to view results.'))));return;}
 if(!user){root.append(div('section',panel(el('p','Sign in with your existing NINETY account to accept.'),button('Sign in',()=>{tab='account';render(false);},'primary'))));return;}
 if(profileRequired){root.append(div('section',panel(el('p','Complete your player profile with the mobile number your host uses.'),link('Complete profile',authLink(),'button primary'))));return;}
 if(c.personal&&c.status==='waiting'){
  try{const existing=await N.rpc('ninety_carrom_view_v81',{mid:c.id});if(existing.mySeat===c.seat&&existing.seats?.[c.seat]?.answer==='yes'){root.append(div('section',panel(el('p','Your invitation is already accepted.','notice'),link('Open match lobby',route('match',{match:c.id}),'button primary'))));return;}}catch{}
 }
 if(c.personal&&c.status==='waiting'){const submit=(answer)=>{const b=button(answer==='yes'?'Accept invitation':'Decline',()=>perform(b,async()=>{const data=await N.rpc('ninety_carrom_claim_v81',{mid:c.id,seat_no:c.seat,invite,answer_in:answer});location.replace(route('match',{match:data.id}));}),answer==='yes'?'primary':'');return b;};root.append(div('section',panel(action(submit('yes'),submit('no')))));}
 else root.append(div('section',panel(link('Open match',route('match',{match:c.id}),'button primary'),el('p','Access is available to selected players and permitted spectators.','sub'))));
}
async function admin(){root.append(heading('Platform administration','Carrom permissions are separate from Tambola.',link('Existing Super Admin',legacy('host','admin'),'button')));if(!ctx?.admin||role!=='host'){root.append(empty('Super Admin only.'));return;}const data=await N.rpc('ninety_carrom_admin_v81',{op:'read'}),box=panel(el('h2','Connected Carrom'),el('p',data.enabled?'Online matches enabled.':'Online matches disabled. Deploy and validate the simulator first.','sub'),div('stats',...['waiting','live','completed'].map(x=>div('stat',el('strong',data[x]),el('small',x)))),div('section',action(button(data.enabled?'Disable connected Carrom':'Enable connected Carrom',async e=>{if(!confirm(data.enabled?'Pause all connected Carrom actions?':'Confirm that the V8.2 schema and Edge Function were deployed and staging tests passed.'))return;await perform(e.currentTarget,async()=>{if(!data.enabled)await N.health();await N.rpc('ninety_carrom_admin_v81',{op:'set',enabled_in:!data.enabled});await readSession();render(false);});},'primary'))));
 for(const h of asArray(data.hosts)){const b=button(h.enabled?'Disable':'Enable',()=>perform(b,async()=>{await N.rpc('ninety_carrom_admin_v81',{op:'set',enabled_in:!h.enabled,host_in:h.id});render(false);}));box.append(div('row-card',div('info',el('strong',h.email),el('p',h.enabled?'Carrom permitted (subject to host rights)':'Carrom creation disabled')),b));}root.append(box);}
async function render(refresh=false){
 const seq=++jobs;loading=true;root.replaceChildren(el('p','Loading…','sub'));message('');
 for(const b of document.querySelectorAll('[data-page]'))b.setAttribute('aria-current',b.dataset.page===tab?'page':'false');
 try{
  if(refresh&&ctx){try{await loadCarrom();}catch(e){message('Carrom list unavailable: '+e.message,true);}if(['my','calendar','history'].includes(tab)){try{tamb=await loadTambola(tab);}catch(e){tamb=[];message('Tambola records temporarily unavailable. The original workspace remains available.',true);}}}
  if(seq!==jobs)return;root.replaceChildren();
  if(visitor)guestHome();else if(!user&&!['invite','join'].includes(tab))login();else if(tab==='join')await joinPage();else if(tab==='home')home();else if(tab==='account')account();else if(['my','calendar','history'].includes(tab))listPage(tab);else if(tab==='clubs')clubs();else if(tab==='create')create();else if(tab==='match')await matchPage(currentId);else if(tab==='invite')await invitationPage();else if(tab==='admin')await admin();else home();
 }catch(e){if(seq===jobs){root.replaceChildren(heading('Could not open this page'),panel(el('p',e.message),button('Try again',()=>render(true))));}}finally{if(seq===jobs)loading=false;}
}
function chrome(){
 const nav=$('nav'),layout=$('workspaceLayout'),badge=$('roleBadge'),publicHome=$('publicHome'),brand=$('brandHome');
 if(nav)nav.hidden=visitor||!user;if(layout)layout.classList.toggle('public-layout',visitor||!user);
 if(badge){badge.hidden=visitor;badge.textContent=role==='host'?'Host workspace':'Player workspace';}
 if(publicHome){publicHome.hidden=false;publicHome.href=N.url('index.html');publicHome.textContent='NINETY home';}if(brand)brand.href=visitor?N.url('games.html'):route('home');
 if($('workspaceLabel'))$('workspaceLabel').textContent=role==='host'?'Host workspace':'Player workspace';
 for(const b of document.querySelectorAll('[data-page]')){if(b.dataset.page==='home')b.textContent=role==='host'?'Dashboard':'Explore games';if(b.dataset.page==='join')b.hidden=role==='host';if(b.dataset.page==='my')b.textContent=role==='host'?'Manage games':'My games';}
}
for(const b of document.querySelectorAll('[data-page]'))b.onclick=()=>go(b.dataset.page);
window.addEventListener('popstate',()=>location.reload());
(async()=>{if((invite||joinCode)&&role==='host'){location.replace(N.url('games.html',{role:'member'},location.hash.slice(1)));return;}if(invite)tab='invite';else if(joinCode)tab='join';if(!visitor)await readSession();chrome();await render(true);})();
})();

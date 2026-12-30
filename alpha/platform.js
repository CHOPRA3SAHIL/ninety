(()=>{'use strict';
const N=window.N81,Nav=window.NinetyNav,$=id=>document.getElementById(id),root=$('page'),notice=$('globalNotice'),q=new URL(location.href).searchParams;
const hash=new URLSearchParams(location.hash.slice(1)),invite=hash.get('invite'),snakeInvite=hash.get('snakeInvite'),joinCode=hash.get('joinCode'),joinToken=hash.get('joinToken'),role=N.scope,visitor=!invite&&!snakeInvite&&!joinCode&&!['host','member'].includes(q.get('role'));
const ADMIN_SECTIONS=['overview','hosts','invitations','games','records'];
const adminLabels={overview:'Overview',hosts:'Hosts & permissions',invitations:'Host invitations',games:'Game availability',records:'Records & activity'};
let adminSaving=false,sessionUnavailable=false;
let ctx=null,user=null,rows=[],tamb=[],carromLoaded=false,tambLoaded=false,jobs=0,loading=false,tab=q.get('page')||'home',filter=q.get('game')||'all',profileRequired=false,year=new Date().getFullYear(),clubSelected=q.get('club'),currentId=q.get('match'),publicInvite=null,selectedClub=null,adminSection=ADMIN_SECTIONS.includes(q.get('section'))?q.get('section'):'overview',adminEdit=null,adminDirty=false,carView=q.get('view')||'auto';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const el=(tag,text=null,cls='')=>{const n=document.createElement(tag);if(text!==null)n.textContent=text;if(cls)n.className=cls;return n;};
const button=(text,fn,cls='')=>{const b=el('button',text,cls);b.type='button';b.onclick=fn;return b;};
const link=(text,href,cls='button')=>{const a=el('a',text,cls);a.href=href;return a;};
const div=(cls,...children)=>{const d=el('div',null,cls);d.append(...children.filter(Boolean));return d;};
const action=(...children)=>div('actions',...children), panel=(...nodes)=>div('panel',...nodes);
const asArray=x=>Array.isArray(x)?x:[];
const phoneKey=(x,stored=false)=>window.NinetyPhone?.canonical(x,stored)??null;
const phoneValue=(input,stored=false)=>input._n832Phone?input._n832Phone.read():phoneKey(input.value,stored);
function profileForm(profile,onSaved){
 const f=el('form',null,'form'),[nl,n]=field('Full name','text',profile?.name||'',true),[ml,m]=field('Mobile number','tel',profile?.mobile||'',true);
 n.autocomplete='name';n.maxLength=100;window.NinetyPhone?.attach(m);const save=el('button','Save profile & return to invitation','primary');save.type='submit';
 f.append(nl,ml,el('p','Use the number your host has for you. This does not verify mobile ownership or change your saved tickets.','sub'),save);
 f.onsubmit=e=>{e.preventDefault();perform(save,async()=>{const k=phoneValue(m);if(!k)throw Error('Enter a valid mobile number. Select your country.');await N.rpc('ninety_profile_save_v604',{display_name:n.value.trim(),mobile:'+'+k,auto_link:true});await readSession();await onSaved();});};return f;
}
function switchPlayer(){const b=button('Use another account',()=>perform(b,async()=>{await N.client('member').auth.signOut({scope:'local'});ctx=null;user=null;profileRequired=false;tab='invite';await render(false); }));return b;}
async function profileCorrection(){if($('inviteProfileEditor'))return;const profile=await N.rpc('ninety_profile_v604');if($('inviteProfileEditor'))return;const editor=div('section',panel(el('h2',profile?'Update your mobile number':'Complete your player profile'),profileForm(profile,()=>render(false))));editor.id='inviteProfileEditor';root.append(editor);}

const validSeat=(c,i)=>Number.isInteger(i)&&i>=0&&i<asArray(c.seats).length;
const teamName=(c,i)=>asArray(c.seats).filter((x,k)=>(x.seat??k)%2===i).map(x=>x.name).join(' & ')||['White','Black'][i];
const canGame=g=>role==='host'&&!!ctx?.host&&ctx?.games?.[g]===true;
const canAny=()=>canGame('tambola')||canGame('carrom')||canGame('snakes');
const canClub=()=>role==='host'&&!!ctx?.permissions?.club;
const canCalendar=()=>!!ctx?.permissions?.calendar;
function selected(){return asArray(ctx?.ownedClubs).find(c=>c.id===selectedClub);}
function chooseClub(id){selectedClub=id||null;try{sessionStorage.setItem('n82-club:'+ (user.id||user.email),selectedClub||'');}catch{}}
function clubPicker(){const [l,c]=select('Who are you playing with?',[['','One-off game'],...asArray(ctx?.ownedClubs).map(x=>[x.id,x.label+' · '+asArray(x.roster).length+' members'])],selected()?.id||'');c.onchange=()=>{chooseClub(c.value);render(false);};return div('club-context',panel(el('h2','Choose your club'),l,el('p','Use the same club roster across Tambola, Carrom and Snakes & Ladders. Choose attending players in each game setup.','sub'),button('View clubs & rosters',()=>go('clubs'))));}
function tambolaSetup(schedule=false){return legacy('host',schedule?'calendar':'club',!schedule?{club:selected()?.label||'__oneoff__'}:{});}
function joinForm(){const f=el('form',null,'form'),[cl,c]=field('Game code','text',joinCode||'',true),[tl,t]=field('Private invitation code (if provided)','text',joinToken||'');c.autocomplete='off';c.maxLength=14;t.autocomplete='off';t.spellcheck=false;const b=el('button','Join game','primary');b.type='submit';f.append(cl,tl,b);f.onsubmit=e=>{e.preventDefault();const code=c.value.trim().toUpperCase(),token=t.value.trim();if(!/^\d{6}$/.test(code)&&!/^[CS]-[A-F0-9]{12}$/.test(code)){message('Enter a six-digit Tambola code, C- Carrom code or S- Snakes & Ladders code.',true);return;}if(token&&!UUID.test(token)){message('Enter the complete private invitation code.',true);return;}if(/^\d{6}$/.test(code)&&token){location.href=N.url('index.html',{room:code},'invite='+encodeURIComponent(token));return;}location.href=N.url('games.html',{role:'member',page:'join'},'joinCode='+encodeURIComponent(code)+(token?'&joinToken='+encodeURIComponent(token):''));};return f;}
async function joinPage(){root.append(heading('Join a game','One entry for all NINETY games.'));root.append(panel(joinForm()));if(!joinCode)return;const code=joinCode.trim().toUpperCase(),token=joinToken||null;if(!/^\d{6}$/.test(code)&&!/^[CS]-[A-F0-9]{12}$/.test(code)||token&&!UUID.test(token)){message('Check your game and invitation codes.',true);return;}
 if(/^\d{6}$/.test(code)&&token){location.replace(N.url('index.html',{room:code},'invite='+encodeURIComponent(token)));return;}
 if(!user&&!token){root.append(div('section',panel(el('p','Sign in to find your securely linked game, or enter your private invitation code above.'),authAction('Sign in'))));return;}
 try{if(/^S-/.test(code)){const v=await N.rpc('ninety_snakes_join_v84',{code_in:code,invite_in:token});if(!v?.match||!UUID.test(v.match))throw Error('Race not available to this account or invitation.');location.replace(token?snakeLink(token):snakeRoute(v.match));}
 else if(/^C-/.test(code)){const v=await N.rpc('ninety_carrom_join_route_v82',{code_in:code,invite_in:token});if(!v?.match||!UUID.test(v.match))throw Error('Match not available to this account or invitation.');location.replace(token?invitationLink(token):route('match',{match:v.match}));}
 else{const games=asArray(await N.rpc('ninety_member_games_v698')),g=games.find(x=>String(x.code)===code&&x.canJoin&&UUID.test(x.room||''));if(!g)throw Error('No linked Tambola ticket found. Ask your host for your private invitation.');const v=await N.rpc('ninety_account_join_v698',{rid:g.room});if(!UUID.test(v.invitation)||String(v.code)!==code)throw Error('Private access unavailable');location.replace(N.url('index.html',{room:v.code},'invite='+encodeURIComponent(v.invitation)));}}catch(e){message(e.message,true);}
}

const date=x=>x?new Date(x).toLocaleString('en-IN',{day:'numeric',month:'short',year:'numeric',hour:'numeric',minute:'2-digit'}):'Ready when you are';
const message=(s='',error=false)=>{notice.textContent=s;notice.className='notice'+(error?' error':'');};
function heading(title,sub='',...right){return div('head',div('',el('h1',title),sub?el('p',sub,'sub'):null),right.length?action(...right):null);}
function route(page,extra={},fragment=''){return N.url('games.html',{role,page,...extra},fragment);}
function go(page,extra={}){if(loading||adminSaving||adminDirty&&!confirm('Discard unsaved permission changes?'))return;adminDirty=false;adminEdit=null;if(page==='admin')adminSection=ADMIN_SECTIONS.includes(extra.section)?extra.section:'overview';tab=page;filter=extra.game||'all';currentId=extra.match||null;clubSelected=extra.club||null;carView=extra.view||'auto';history.pushState(null,'',route(page,extra));chrome();render(true);}
function legacy(kind='member',section=null,extra={}){
 return N.url('index.html',{[kind==='host'?'hostLogin':'member']:'1',...(section?{n81:section}:kind==='host'?{n81:'host-entry'}:{}),...extra});
}
function currentAuthTarget(){const u=new URL(location.href);u.searchParams.set('role',role);return u.href;}
function authAction(text,kind=role,target=currentAuthTarget(),mode='signin',cls='button primary'){
 const a=link(text,Nav.authURL(kind,target,mode),cls);a.onclick=()=>{Nav.clear(kind);Nav.remember(kind,target);};return a;
}
function authNow(){if(sessionUnavailable){root.append(heading('Connection unavailable'),panel(el('p','We could not check your existing NINETY account. Try again or open the original sign-in page.'),action(button('Try again',()=>location.reload(),'primary'),authAction('Open sign in'))));return;}Nav.enter(role,currentAuthTarget(),'signin',true);}
function useOtherHost(){return button('Use another host account',async()=>{try{await N.client('host').auth.signOut({scope:'local'});Nav.enter('host',Nav.studio('host','home'),'signin',true);}catch(e){message(e.message,true);}});}
function playerRecords(){return legacy('member','records');}
function hostRecovery(){const target=Nav.studio('host','account');const u=new URL(Nav.authURL('host',target));u.searchParams.set('n81','recovery');const a=link('Reset password',u.href,'button');a.onclick=()=>{Nav.clear('host');Nav.remember('host',target);};return a;}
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
 try{sessionUnavailable=false;const s=await N.session(role);user=s?.user||null;if(!user)return;
 ctx=await N.rpc('ninety_platform_context_v83');await snakeContext();
 profileRequired=role==='member'&&!ctx.profile;
 if(role==='host'){try{selectedClub=clubSelected||sessionStorage.getItem('n82-club:'+(user.id||user.email))||null;}catch{selectedClub=clubSelected||null;}if(!selected())selectedClub=null;}
 }catch(e){ctx=null;sessionUnavailable=!user;if(user)message('Platform services unavailable: '+e.message+'. Tambola and local Carrom remain available.',true);}
 const side=$('sideAccount');if(side){const name=ctx?.profile?.name||user?.email||'Welcome';side.replaceChildren(el('strong',name),...(user?.email&&user.email!==name?[el('p',user.email,'sub')]:[]));}
 
}
async function loadCarrom(){carromLoaded=false;if(!ctx)return;rows=asArray(await N.rpc('ninety_carrom_list_v81'));carromLoaded=true;}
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
 const isCarrom=c.game==='carrom',isSnake=c.game==='snakes',s=status(c).toLowerCase(),id=c.id||c.event||c.room;
 const meta=[isSnake?'Snakes & Ladders · '+(Snake?.levelLabel(c.difficulty)||'Classic')+' · '+c.count+' players':isCarrom?'Carrom · '+(c.seatCount===4?'Doubles':'Singles'):'Tambola',c.club||'One-off game',c.at?date(c.at):null].filter(Boolean).join(' · ');
 let a;
 if(isSnake)a=link(s==='live'?'Open race':s==='completed'?'View result':'Open event',snakeRoute(id),'button');
 else if(isCarrom)a=link(s==='live'?'Open match':s==='completed'?'View result':'Open event',route('match',{match:id}),'button');
 else if(role==='member'&&c.canJoin&&UUID.test(c.room||'')){a=button('Join Tambola',()=>perform(a,async()=>{const v=await N.rpc('ninety_account_join_v698',{rid:c.room});if(!/^\d{6}$/.test(String(v.code))||!UUID.test(v.invitation))throw Error('Private access unavailable');location.href=N.url('index.html',{room:v.code},'invite='+encodeURIComponent(v.invitation));}),'primary');}
 else if(role==='member'&&UUID.test(c.event||(mode==='calendar'?c.id:'')||'')){a=link('View invitation',N.url('index.html',{},'my-event='+encodeURIComponent(c.event||c.id)),'button');}
 else a=link(mode==='calendar'?'Open Tambola calendar':mode==='history'?'Open Tambola history':'Open Tambola',legacy(role,mode==='calendar'?'calendar':mode==='history'?'history':null),'button');
 const at=c.at&&Number.isFinite(Date.parse(c.at))?new Date(c.at):null;
 return div('row-card',mode==='calendar'&&at?div('date-tile',el('strong',at.getDate()),el('small',at.toLocaleString('en',{month:'short'}).toUpperCase())):null,div('info',pill(c),el('h3',c.title||'Tambola game'),el('p',meta),c.delayMessage?el('p',c.delayMessage):null),action(a));
}
function guestHome(){
 root.append(div('public-hero',div('hero-copy',el('span','NINETY · SOCIAL GAMING','kicker'),el('h1','Good games. Great company.'),el('p','Bring your people together for Tambola, Carrom and Snakes & Ladders.','sub'),action(authAction('Host login','host',Nav.studio('host','home')),authAction('Players','member',Nav.studio('member','my'),'signin','button'))),div('hero-right',el('h2','Joining a game?'),el('p','Use your invitation or enter the game codes supplied by your host.','sub'),joinForm())));
 root.append(section('Explore the games',[gameCards(true)]));
}
function gameCards(publicView=false){
 const tambArt=div('game-art tambola',div('balls',el('span','12'),el('span','55'),el('span','90'))),img=el('img');img.src='carrom/board-preview.png';img.alt='Carrom board';const carArt=div('game-art carrom',img);
 const host=role==='host'&&!publicView;let resume=false;try{const saved=JSON.parse(localStorage.getItem('housieGame')||'null');resume=Array.isArray(saved?.players)&&saved.players.length>0&&Array.isArray(saved.calledNumbers);}catch{}
 const tambActions=publicView?action(link('Join Tambola',Nav.studio('member','join'),'button')):host?action(canGame('tambola')?link(resume?'Continue saved Tambola':'Open Tambola workspace',(resume?legacy('host'):tambolaSetup()),'button primary'):el('span','Hosting not assigned','pill'),!canGame('tambola')?link('Past Tambola records',legacy('host','history'),'button'):null):action(button('My Tambola games',()=>go('my',{game:'tambola'}),'primary'));
 const carActions=publicView?action(authAction('Play Carrom','member',Nav.studio('member','carrom')),authAction('Host Carrom','host',Nav.studio('host','carrom'),'signin','button'),link('Practice offline',N.url('carrom/index.html'),'button')):action(button('Open Carrom workspace',()=>go('carrom'),'primary'),host&&!canGame('carrom')?el('span','Read-only host access','pill'):null);
 return div('games',div('game-card',tambArt,div('game-info',el('h2','Tambola'),el('p',host?'Host a classic, smart or connected game.':'Tickets, invitations and family game nights.','sub'),tambActions)),div('game-card',carArt,div('game-info',el('h2','Carrom'),el('p',host?'Matches, invitations, calendar, singles and doubles.':'Play locally, practise shots or join a match.','sub'),carActions)),snakeGameCard(host,publicView));
}
function home(){
 if(visitor){guestHome();return;}
 if(!user){login();return;}
 if(role==='host'&&!ctx?.host){root.append(heading('Host access required'),panel(el('p','Ask your Super Admin for a host invitation or access to this account.'),action(useOtherHost(),link('NINETY home',Nav.landing(),'button'))));return;}
 const allGames=[...rows,...snakeRows],live=allGames.find(x=>!x.archived&&x.status==='live'),waiting=allGames.filter(x=>!x.archived&&x.status==='waiting').sort((a,b)=>(Date.parse(a.at)||Infinity)-(Date.parse(b.at)||Infinity))[0],next=live||waiting;
 root.append(heading(role==='host'?'Host dashboard':'Your games',role==='host'?'Select your people, then open a game workspace.':'Join your games, explore and practise.'));
 if(next)root.append(div('banner',el('span',live?'LIVE NOW':next.game==='snakes'?'YOUR NEXT RACE':'YOUR NEXT CARROM MATCH','kicker'),el('h2',next.title),el('p',next.club+' · '+date(next.at),'sub'),action(link(live?'Open match':'View event',next.game==='snakes'?snakeRoute(next.id):route('match',{match:next.id}),'button'))));
 if(role==='host')root.append(clubPicker());
 root.append(gameCards());

}

function login(){authNow();}
function account(){
 if(!user){login();return;}
 root.append(heading('Your NINETY account',user.email||''));
 const signout=button('Sign out',async()=>{if(!confirm('Sign out of this '+role+' account?'))return;await perform(signout,async()=>{await N.client(role).auth.signOut({scope:'local'});Nav.clear(role);location.replace(Nav.landing());});});
 const manage=role==='host'?hostRecovery():link(profileRequired?'Complete player profile':'Edit profile, preferences & records',playerRecords(),'button primary');
 root.append(panel(el('h2',ctx?.profile?.name||(role==='host'?'Host account':'Player profile')),el('p',profileRequired?'Complete your profile so your invitation can match your mobile number.':'Your existing account is shared across games.','sub'),action(manage,signout)));
}
function filterBar(games){return div('filter',...games.map(x=>{const b=button(x==='all'?'All games':x==='tambola'?'Tambola':x==='snakes'?'Snakes & Ladders':'Carrom',()=>{filter=x;const u=new URL(location.href);if(x==='all')u.searchParams.delete('game');else u.searchParams.set('game',x);history.replaceState(null,'',u.href);render(false);});b.setAttribute('aria-pressed',String(filter===x));return b;}));}
function compactEmpty(title,description='',...actions){return div('compact-empty',div('info',el('strong',title),description?el('p',description,'sub'):null),actions.length?action(...actions):null);}
function listPage(page){
 const host=role==='host',title={my:host?'Manage games':'My games',calendar:'Game calendar',history:'Game history'}[page],canCreate=host&&canAny()&&page!=='history'&&(page!=='calendar'||canCalendar());
 const createAction=canCreate?button(page==='calendar'?'Schedule a game':'Create a game',()=>go('create',{schedule:page==='calendar'?'1':null,from:page}),'primary'):null;
 root.append(heading(title,page==='my'?'Your live and upcoming games.':page==='calendar'?'All game nights, in one place.':'Game-specific scores and reports stay separate.',...([createAction,button('Refresh',()=>render(true))].filter(Boolean))));
 if(!user){root.append(compactEmpty('Sign in to view your games.','',authAction('Sign in')));return;}
 const local=[...rows,...snakeRows].filter(x=>page==='history'?['completed','cancelled'].includes(x.status):page==='calendar'?x.at&&!x.archived&&new Date(x.at).getFullYear()===year:!x.archived&&['waiting','live'].includes(x.status));
 const old=tamb.filter(x=>page==='history'?['completed','cancelled'].includes(status(x).toLowerCase()):page==='my'?!['completed','cancelled'].includes(status(x).toLowerCase()):!x.archived&&(!x.at||new Date(x.at).getFullYear()===year));
 const all=[...local,...old],complete=carromLoaded&&snakeLoaded&&tambLoaded;
 // On a failed load the existing records and error notice stay visible; never say there are no games.
 const ordered=all.filter(x=>filter==='all'||x.game===filter);
 ordered.sort((a,b)=>page==='history'?(Date.parse(b.completedAt||b.at||b.createdAt)||0)-(Date.parse(a.completedAt||a.at||a.createdAt)||0):((a.status==='live'?0:1)-(b.status==='live'?0:1))||((Date.parse(a.at)||Infinity)-(Date.parse(b.at)||Infinity)));
 const types=[...new Set(all.map(x=>x.game))],available=['all',...types];
 if(filter!=='all'&&!available.includes(filter))available.push(filter);
 const filters=all.length&&(types.length>1||filter!=='all')?filterBar(available):null;
 const years=page==='calendar'?div('year-controls',button('‹',()=>{year--;render(true);}),el('strong',year),button('›',()=>{year++;render(true);})):null;if(years){years.children[0].setAttribute('aria-label','Previous year');years.children[2].setAttribute('aria-label','Next year');}
 if(filters||years)root.append(div('list-toolbar',filters,years));
 if(ordered.length)root.append(panel(...ordered.map(c=>row(c,page))));
 else if(!complete)root.append(compactEmpty('Games could not be loaded.','Try refreshing. Existing games and reports are not affected.'));
 else if(all.length)root.append(compactEmpty('No games match this filter.','',button('Show all games',()=>{filter='all';const u=new URL(location.href);u.searchParams.delete('game');history.replaceState(null,'',u.href);render(false);})));
 else root.append(compactEmpty(page==='my'?'No active games':page==='calendar'?'No events in '+year:'No game history yet',page==='my'?(host?(canCreate?'Create a game when you’re ready.':'Your active games will appear here.'):'Join a game using your invitation or code.'):page==='calendar'?(canCreate?'Schedule your next game when you’re ready.':'Scheduled events will appear here.'):'Completed games will appear here.',...(!host&&page==='my'?[button('Join a game',()=>go('join'),'primary')]:[])));
 if(page==='history')root.append(div('section',link('Complete Tambola reports & settlements',(role==='member'?legacy('member','history'):legacy('host','history')),'button')));
}
const brandIcons={club:'♣',star:'★',heart:'♥',sun:'☀',crown:'♛',leaf:'❧'};
const brandColors={forest:'Forest',navy:'Navy',wine:'Wine',ochre:'Ochre',slate:'Slate'};
function clubBadge(c){const n=el('span',brandIcons[c.icon]||'♣','club-symbol');n.dataset.color=brandColors[c.color]?c.color:'forest';return n;}
function clubWrite(op,c,name,roster,color,icon){return N.rpc('ninety_club_write_v83',{op,club_in:c?.id||null,label_in:name||null,roster_in:roster||null,expected_label:c?.label||null,expected_roster:c?.roster||null,color_in:color||null,icon_in:icon||null,expected_color:c?.color||null,expected_icon:c?.icon||null});}
function clubById(id){return asArray(ctx?.ownedClubs).find(c=>c.id===id);}
async function refreshContext(){const fresh=await N.rpc('ninety_platform_context_v83');ctx=fresh;await snakeContext();if(!selected())chooseClub(null);chrome();}
function clubs(){
 root.append(heading('Your clubs','Create one permanent roster for every game.',...(canClub()?[button('+ Create club',()=>go('club-edit'),'primary')]:[])));
 if(!user){root.append(panel(el('p','Sign in to access your clubs.'),authAction('Sign in')));return;}
 const items=role==='host'?asArray(ctx?.ownedClubs):asArray(ctx?.memberClubs);
 if(!items.length){root.append(empty(canClub()?'No clubs yet. Create your first club to reuse its players across games.':'No linked clubs yet.'));return;}
 const list=div('club-list');
 for(const c of items){const header=div('club-identity',clubBadge(c),div('info',el('h2',c.label),el('p',role==='host'?asArray(c.roster).length+' members':'Club membership','sub')));const acts=role==='host'?action(button('View roster',()=>go('club-view',{club:c.id}),'primary'),canClub()?button('Edit club',()=>go('club-edit',{club:c.id})):null):action(button('My games',()=>go('my')));
 list.append(div('club-tile',header,acts));}root.append(list);
}
async function clubView(){
 const c=clubById(clubSelected);if(role!=='host'||!c){root.append(heading('Club unavailable','',button('All clubs',()=>go('clubs'))));return;}
 const matches=[...rows,...snakeRows].filter(x=>x.clubId===c.id&&!x.archived);
 root.append(heading(c.label,'Club workspace',button('All clubs',()=>go('clubs'))));
 root.append(panel(div('club-identity',clubBadge(c),div('info',el('h2',c.label),el('p',asArray(c.roster).length+' members','sub'))),action(canClub()?button('Edit club & members',()=>go('club-edit',{club:c.id}),'primary'):null,button('Choose this club',()=>{chooseClub(c.id);go('home');}))));
 root.append(div('section',panel(el('h2','Club roster'),...asArray(c.roster).map((m,i)=>div('roster-line',el('span',String(i+1),'roster-index'),div('info',el('strong',m.name),el('p',String(m.phone),'sub')))))));
 root.append(section('Play with this club',[div('games',panel(el('h2','Tambola'),el('p','Choose attendance, rules and tickets in the Tambola workspace.','sub'),canGame('tambola')?link('Open Tambola workspace',legacy('host','club',{club:c.label}),'button primary'):el('span','Hosting not assigned','pill')),panel(el('h2','Carrom'),el('p','Choose two players or four players for doubles.','sub'),button('Open Carrom workspace',()=>{chooseClub(c.id);go('carrom',{club:c.id});},'primary')),panel(el('h2','Snakes & Ladders'),el('p','Select up to 50 club members for a race.','sub'),button('Open Snakes & Ladders',()=>{chooseClub(c.id);go('snakes',{club:c.id});},'primary')))]));
 const statsBtn=button('View Tambola club statistics',()=>perform(statsBtn,async()=>{const d=await N.rpc('ninety_club_stats_v557',{club_label:c.label,period:'all'});const list=asArray(d.members);statsBox.replaceChildren(el('h3','Tambola lifetime statistics'),el('p',String(d.games||0)+' completed games · '+String(d.wins||0)+' pattern wins','sub'),...list.map(m=>div('roster-line',div('info',el('strong',m.name),el('p',String(m.games||0)+' games · '+String(m.wins||0)+' pattern wins','sub')))),link('Detailed Tambola club records & badges',legacy('host','club-records',{club:c.label}),'button'));}));const statsBox=panel(statsBtn);root.append(div('section',statsBox));
 if(matches.length)root.append(section('Recent club matches',[panel(...matches.slice(0,6).map(x=>row(x,'my')))]));
}
function clubEditor(){
 const c=clubSelected?clubById(clubSelected):null;if(!canClub()||clubSelected&&!c){root.append(heading('Club management unavailable','',button('All clubs',()=>go('clubs'))));return;}
 root.append(heading(c?'Edit '+c.label:'Create your club','One roster for all NINETY games.',button('Back to clubs',()=>go(c?'club-view':'clubs',c?{club:c.id}:{}))));
 const f=el('form',null,'form'),[nl,name]=field('Club name','text',c?.label||'',true);name.maxLength=100;
 const [cl,color]=select('Club colour',Object.entries(brandColors),c?.color||'forest'),[il,icon]=select('Club symbol',Object.entries(brandIcons).map(([k,v])=>[k,v+' '+k]),c?.icon||'club');
 const badge=clubBadge(c||{});color.onchange=()=>{badge.dataset.color=color.value;};icon.onchange=()=>{badge.textContent=brandIcons[icon.value];};
 const members=div('club-members'),counter=el('p','','sub');let fields=[];
 function renumber(){counter.textContent=fields.length+' / 50 members';fields.forEach((m,i)=>m.index.textContent=String(i+1));add.disabled=fields.length>=50;}
 function member(m={}){if(fields.length>=50)return;const [a,n]=field('Member name','text',m.name||'',true),[b,p]=field('Mobile number','tel',String(m.phone||''),true);n.maxLength=100;p.inputMode='numeric';p.maxLength=25;p.pattern='[0-9]{1,25}';window.NinetyPhone?.attach(p,{stored:true});const index=el('span','','roster-index'),rec={n,p,index,original:m},r=div('member-edit-row',index,a,b,button('Remove',()=>{fields=fields.filter(x=>x!==rec);r.remove();renumber();},'danger'));members.append(r);fields.push(rec);renumber();}
 const add=button('+ Add member',()=>member(), 'button');(c?.roster||[{},{}]).forEach(member);
 f.append(nl,div('identity-controls',badge,cl,il),el('h2','Members'),counter,members,add,el('p','Use each player’s actual mobile number. Select a different country only if needed. Existing roster numbers are retained; attendance is selected separately for each game.','sub'));
 const submit=el('button','Save club','primary');submit.type='submit';f.append(action(submit,button('Cancel',()=>go(c?'club-view':'clubs',c?{club:c.id}:{}))));
 f.onsubmit=e=>{e.preventDefault();perform(submit,async()=>{const label=name.value.trim(),roster=fields.map(m=>({...m.original,name:m.n.value.trim(),phone:(m.p._n832Phone?.raw()&&String(m.original.phone||'').trim()===m.p._n832Phone.raw()?String(m.original.phone).trim():(m.p._n832Phone?m.p._n832Phone.read()||'':m.p.value.trim()))}));if(fields.some(m=>m.p._n832Phone&&!m.p._n832Phone.raw()&&m.p._n832Phone.read()&&phoneKey(m.p._n832Phone.read(),true)!==m.p._n832Phone.read()))throw Error('This international number cannot be stored safely in the legacy club roster. Ask the host to use a one-off match.');if(!label||label==='__oneoff__'||/[<>\x00-\x1f\x7f]/.test(label)||roster.length<2||roster.length>50||roster.some(m=>!m.name||/[<>\x00-\x1f\x7f]/.test(m.name)||!/^\d{1,25}$/.test(m.phone))||new Set(roster.map(m=>phoneKey(m.phone,true)||m.phone)).size!==roster.length)throw Error('Enter a club name and 2–50 valid, uniquely numbered members.');const saved=await clubWrite('save',c,label,roster,color.value,icon.value);chooseClub(saved.id);await refreshContext();go('club-view',{club:saved.id});});};
 root.append(panel(f));
 if(c){const del=button('Delete club',()=>{if(!confirm('Delete '+c.label+' from your club list? Existing game history and issued tickets remain.'))return;perform(del,async()=>{await clubWrite('delete',c);if(selectedClub===c.id)chooseClub(null);await refreshContext();go('clubs');});},'danger');root.append(div('section',panel(el('h2','Club management'),el('p','Deleting a club does not delete historical matches, but removes its reusable roster and current membership.','sub'),del)));}
}
function carromWorkspace(){
 const host=role==='host';if(host&&!ctx?.host){root.append(heading('Host access required'),compactEmpty('Ask your Super Admin for host permission.'));return;}
 const cl=selected(),allowed=canGame('carrom'),unarchived=rows.filter(x=>!x.archived);
 const views={matches:unarchived.filter(x=>['waiting','live'].includes(x.status)),calendar:unarchived.filter(x=>!!x.at),history:unarchived.filter(x=>['completed','cancelled'].includes(x.status))};
 const viewsWithData=Object.keys(views).filter(k=>views[k].length>0);
 // Explicit calendar/result links remain supported.
 const viewing=views[carView]?carView:views.matches.length?'matches':views.history.length?'history':views.calendar.length?'calendar':'matches';
 const cards=views[viewing];
 root.append(heading('Carrom workspace',host?'Manage your matches and invitations.':'Your Carrom matches and invitations.',link('Practice',N.url('carrom/index.html',{role}),'button'),button('All games',()=>go('home'))));
 if(host&&allowed)root.append(clubPicker());
 if(host&&allowed){root.append(div('carrom-workspace-banner',div('info',el('h2',cl?'Play with '+cl.label:'Set up your next match'),el('p',ctx.enabled?'Singles or doubles · Choose your players and rules.':'Connected Carrom is disabled. Browser-local previews remain available.','sub')),action(button('Create match',()=>go('create',{game:'carrom',club:cl?.id,from:'carrom'}),'primary'),canCalendar()?button('Schedule match',()=>go('create',{game:'carrom',club:cl?.id,schedule:'1',from:'carrom'})):null)));}
 else if(host&&!allowed)root.append(compactEmpty('Carrom hosting is not assigned to your account.','You can review any existing matches.'));
 if(!carromLoaded&&!rows.length){root.append(div('section',compactEmpty('Carrom matches could not be loaded.','',button('Try again',()=>render(true)))));return;}
 if(!viewsWithData.length){
  // Host creation and scheduling already occupy the primary area. No empty tabs/card.
  if(!host)root.append(div('section',compactEmpty('No Carrom matches yet','Join a game with your invitation or code.',button('Join a game',()=>go('join'),'primary'))));
  return;
 }
 // Only display the record sections that contain data, plus the current view when explicitly opened.
 const visible=[...new Set([...viewsWithData,viewing])];const labels={matches:'Matches',calendar:'Calendar',history:'Results'};
 const controls=el('div',null,'filter');for(const key of ['matches','calendar','history'].filter(k=>visible.includes(k))){const b=button(labels[key],()=>go('carrom',{view:key}));b.setAttribute('aria-pressed',String(key===viewing));controls.append(b);}
 const sectionTitle=div('list-toolbar',visible.length>1?controls:el('h2',labels[viewing]),button('Refresh',()=>render(true)));
 root.append(div('section',sectionTitle,cards.length?panel(...cards.map(x=>row(x,viewing==='calendar'?'calendar':viewing==='history'?'history':'my'))):compactEmpty(viewing==='history'?'No completed matches yet':viewing==='calendar'?'No scheduled matches':'No active matches','Use the available match views to review your existing records.')));
}
function create(){
 const params=new URL(location.href).searchParams,schedule=params.get('schedule')==='1',from=['my','calendar','carrom','home'].includes(params.get('from'))?params.get('from'):params.get('game')==='carrom'?'carrom':schedule?'calendar':'my';
 const backLabels={my:'Back to manage games',calendar:'Back to calendar',carrom:'Back to Carrom',home:'Back to games'};
 root.append(heading(params.get('game')==='carrom'?'Carrom match setup':schedule?'Schedule a game':'Create a game','',button(backLabels[from],()=>go(from))));
 if(role!=='host'||!user||!ctx?.host||(params.get('game')==='carrom'?!canGame('carrom'):!canAny())){root.append(panel(el('p','Sign in with an authorised host account.'),role==='host'&&user?useOtherHost():authAction('Host login','host',Nav.studio('host','create'))));return;}
 if(params.get('game')!=='carrom'){
  root.append(div('games',panel(el('h2','Tambola'),el('p',schedule?'Plan a Tambola event in the existing calendar.':'Configure players, patterns, funds and settings.','sub'),canGame('tambola')?link(schedule?'Plan Tambola':'Open Tambola setup',tambolaSetup(schedule),'button primary'):el('span','Hosting not assigned','pill')),panel(el('h2','Carrom'),el('p','Choose two or four players and the match format.','sub'),canGame('carrom')?button(schedule?'Plan Carrom':'Set up Carrom',()=>go('create',{game:'carrom',schedule:schedule?'1':null,club:clubSelected||selected()?.id,from}),'primary'):el('span','Hosting not assigned','pill')),panel(el('h2','Snakes & Ladders'),el('p','Choose 2–50 players, board size and race rules.','sub'),canGame('snakes')&&ctx.snakesEnabled?button(schedule?'Plan a race':'Set up a race',()=>go('snake-create',{schedule:schedule?'1':null,club:clubSelected||selected()?.id,from}),'primary'):el('span','Connected hosting unavailable','pill'))));return;
 }
 if(schedule&&!canCalendar()){root.append(empty('Calendar access is not assigned to your account.'));return;}
 if(!ctx.enabled)root.append(div('section',panel(el('h2','Connected Carrom preview'),el('p','Online matches are disabled. Configure your actual club and players below, then try the match privately in this browser. No database match will be created.','sub'))));
 const f=el('form',null,'form'),[tl,t]=field('Match title','text','Carrom match',true);t.maxLength=100;
 const owned=asArray(ctx.ownedClubs),[cl,c]=select('Club',[['','One-off game'],...owned.map(x=>[x.id,x.label])],clubSelected||selected()?.id||'');
 const [atL,at]=field('Scheduled date and time (optional)','datetime-local');if(!canCalendar()){at.disabled=true;}else if(schedule){at.required=true;}
 const [countL,count]=select('Players',[['2','Singles · 2 players'],['4','Doubles · 4 players']],'2');
 const players=el('fieldset');let seatInputs=[],seatFields=[],lastClub=c.value;
 function roster(){const old=lastClub===c.value?seatFields.map(a=>a.map(x=>x._n832Phone?x._n832Phone.snapshot():x.value)):[];lastClub=c.value;const n=count.value==='4'?4:2;players.replaceChildren(el('legend',n===4?'Teams · opposite seats are partners':'Players — white and black'));seatInputs=[];seatFields=[];const club=owned.find(x=>x.id===c.value);
 for(let i=0;i<n;i++){const label=n===4?['White · Player 1','Black · Player 1','White · Player 2','Black · Player 2'][i]:i===0?'White player':'Black player';if(club){const [l,s]=select(label,[['','Choose member'],...asArray(club.roster).map((x,k)=>[String(k),x.name+' · '+String(x.phone).slice(-4)])],old[i]?.[0]||'');s.required=true;players.append(l);seatFields.push([s]);seatInputs.push(()=>{const v=club.roster[Number(s.value)];if(s.value===''||!v)throw Error('Choose every player');return {name:v.name,phone:String(v.phone)};});}else{const [nl,nm]=field(label+' name','text',old[i]?.[0]||'',true),[pl,p]=field('Mobile number','tel',typeof old[i]?.[1]==='string'?old[i][1]:'',!!ctx.enabled);nm.maxLength=100;const phone=window.NinetyPhone?.attach(p);if(phone&&typeof old[i]?.[1]==='object')phone.restore(old[i][1]);players.append(div('grid2',nl,pl));seatFields.push([nm,p]);seatInputs.push(()=>({name:nm.value.trim(),phone:phone?(phone.read()?'+'+phone.read():''):p.value.trim()}));}}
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
 f.onsubmit=ev=>{ev.preventDefault();perform(submit,async()=>{const seats=seatInputs.map(x=>x()),phones=seats.map(x=>phoneKey(x.phone,true));if(seats.some(x=>!x.name)||c.value&&new Set(phones).size!==phones.length)throw Error('Choose distinct players');if(!ctx.enabled||ev.submitter===preview){sessionStorage.setItem('n82-demo-draft',JSON.stringify({title:t.value,players:seats.map(x=>x.name),club:owned.find(x=>x.id===c.value)?.label||'One-off game',surface:surface.value,theme:theme.value,guide:guide.value,format:format.value}));location.href=N.url('carrom/demo.html',{role:'host'});return;}if(phones.some(x=>!x)||new Set(phones).size!==phones.length)throw Error('Enter a valid, unique mobile number for every player. Check country selection or the club roster.');await N.health();const card=await N.rpc('ninety_carrom_create_v82',{title_in:t.value,club_in:c.value||null,seats_in:seats.map((x,i)=>({...x,phone:'+'+phones[i]})),starts_in:at.value?new Date(at.value).toISOString():null,surface_in:surface.value,theme_in:theme.value,guide_in:guide.value,format_in:format.value,policy_in:policy.value,spectators_in:spect.checked});go('match',{match:card.id});});};root.append(div('section',panel(f)));
}
function gameURL(c){return N.url('carrom/index.html',{match:c.id,role});}
async function matchPage(mid){
 if(!UUID.test(mid||'')){root.append(empty('Match unavailable.'));return;}
 let c;try{c=await N.rpc('ninety_carrom_view_v81',{mid});}catch(e){root.append(heading('Carrom match'),panel(el('p',e.message),button(role==='host'?'Back to manage games':'Back to my games',()=>go('my'))));return;}
 if(tab!=='match'&&tab!=='invite')return;
 const s=c.status,win=c.winner;let assigned=[];if(c.isHost){try{assigned=asArray(await N.rpc('ninety_carrom_host_numbers_v832',{mid}));}catch{message('Assigned player numbers temporarily unavailable. You can still manage the match.',true);}}
 root.append(heading(c.title,'Carrom · '+c.club,button('Back to Carrom',()=>go('carrom')),button('Refresh',()=>render(false))));
 const p=panel(div('section-title',pill(c),el('span',date(c.at),'sub')),c.code?el('p','Game code: '+c.code,'sub'):null,c.delayMessage?el('p',c.delayMessage,'notice'):null,el('h2',s==='waiting'?'Players':s==='completed'?'Final result':s==='cancelled'?'Match cancelled':'Match overview'));
 for(const seat of asArray(c.seats)){const n=div('seat',div('',el('strong',(seat.seat%2===0?'White':'Black')+(c.seatCount===4?' · Seat '+(seat.seat+1):'')+' · '+seat.name),el('p',seat.joined?(seat.answer==='yes'?'Accepted':'Declined'):'Not joined','sub'),c.isHost&&assigned.find(x=>x.seat===seat.seat)?el('p','Mobile: '+assigned.find(x=>x.seat===seat.seat).mobile,'sub'):null),el('span',seat.answer,'pill'));if(c.isHost&&seat.token&&s==='waiting')n.append(action(button('Share private invitation',()=>share(inviteText(c,seat)))));p.append(div('row-card',n));}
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
 if(c.isHost&&s==='waiting'&&canCalendar()&&canGame('carrom')){
 const edit=el('details');edit.append(el('summary','Reschedule / announce delay'));
 const f=el('form',null,'form'),[l,a]=field('New date and time','datetime-local','',true),[ml,m]=field('Message to invited players','text',c.delayMessage||'');m.maxLength=240;
 const submit=el('button','Save updated schedule','primary');submit.type='submit';f.append(l,ml,el('p','Existing acceptances and invitation links are retained.','sub'),submit);
 f.onsubmit=e=>{e.preventDefault();perform(submit,async()=>{await N.rpc('ninety_carrom_reschedule_v81',{mid,expected:c.revision,starts_in:new Date(a.value).toISOString(),message_in:m.value});render(false);});};edit.append(f);p.append(div('section',edit));
 }
 if(c.isHost&&c.eventToken){const items=[button('Share event link',()=>share(inviteText(c)))];if(c.at)items.push(button('Add to calendar',()=>saveFile('ninety-carrom.ics',ics(c),'text/calendar')));p.append(div('section',action(...items)));}
 if(c.isHost){const doOp=(op,confirmation)=>async()=>{await N.rpc('ninety_carrom_manage_v81',{mid,op,expected:c.revision,confirmation});if(op==='delete')go('my');else render(false);};let ops=[];
  if(s==='waiting'||s==='live'){const b=button('Cancel match',()=>{const phrase=s==='live'?'CANCEL STARTED MATCH':'CANCEL';if(s==='live'?prompt('Type '+phrase+' to cancel without results.')===phrase:confirm('Cancel this unused match?'))perform(b,doOp('cancel',phrase));},'danger');ops.push(b);}
  if(s==='waiting'&&canCalendar()){const b=button('Delete unused event',()=>{if(confirm('Delete this unused event and invalidate invitations?'))perform(b,doOp('delete','DELETE'));},'danger');ops.push(b);}
  if((s==='completed'||s==='cancelled')&&ctx?.permissions?.archive){const b=button(c.archived?'Restore event':'Archive event',()=>perform(b,doOp(c.archived?'restore':'archive',null)));ops.push(b);}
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
 if(!user){root.append(div('section',panel(el('p','Sign in or create your NINETY account to respond to this invitation.'),action(authAction('Sign in'),authAction('Create account','member',currentAuthTarget(),'signup','button')))));return;}
 let state;try{state=await N.rpc('ninety_carrom_invite_status_v832',{invite});}catch{root.append(div('section',panel(el('p','We could not check your invitation just now. Your invitation is retained.'),button('Try again',()=>render(false),'primary'))));return;}
 if(state==='accepted'||state==='live'){root.append(div('section',panel(el('p',state==='live'?'Your match is live.':'Your invitation is already accepted.','notice'),link(state==='live'?'Open match':'Open match lobby',gameURL(c),'button primary'),link('Match details',route('match',{match:c.id}),'button'))));return;}
 if(state==='needs-profile'||state==='mobile-mismatch'){root.append(div('section',panel(el('p',state==='mobile-mismatch'?'Your profile mobile does not match this private invitation. Update your profile to the number your host used, or ask your host to check the assigned number.':'Complete your profile to respond.','notice'),switchPlayer())));await profileCorrection();return;}
 if(state==='ownership-conflict'){root.append(div('section',panel(el('h2','Account access needs attention'),el('p','This seat cannot be linked to the current account. Use the account originally associated with this player or ask your host to review the assigned identity. Your invitation has not been changed.'),switchPlayer())));return;}
 if(state==='verify-email'){root.append(div('section',panel(el('p','Verify your account email, then reopen this invitation.'),authAction('Account sign-in'),switchPlayer())));return;}
 if(state==='eligible'&&c.personal&&c.status==='waiting'){const submit=(answer)=>{const b=button(answer==='yes'?'Accept invitation':'Decline',()=>perform(b,async()=>{try{const data=await N.rpc('ninety_carrom_claim_v81',{mid:c.id,seat_no:c.seat,invite,answer_in:answer});location.replace(route('match',{match:data.id}));}catch(e){await render(false);message('Your response was not confirmed. Review the latest invitation status before retrying.',true);}}),answer==='yes'?'primary':'');return b;};root.append(div('section',panel(action(submit('yes'),submit('no')))));return;}
 if(state==='eligible-common'||state==='eligible'){root.append(div('section',panel(el('p','Your account matches a selected player.'),link('Open match & respond',route('match',{match:c.id}),'button primary'))));return;}
 if(state==='observer'){root.append(div('section',panel(el('p','Your account has permission to view this match.'),link('Open match',route('match',{match:c.id}),'button primary'))));return;}
 if(state==='personal-required'){root.append(div('section',panel(el('p','This common link does not establish private seat access. Use your personal invitation or check your player profile.'),action(button('Update profile',()=>profileCorrection()),switchPlayer()))));return;}
 root.append(div('section',panel(el('p',state==='disabled'?'Connected Carrom is currently disabled.':state==='closed'?'This match is no longer accepting new players.':'We could not confirm invitation access. Check the latest status.'),button('Refresh invitation',()=>render(false)))));

}
const permDefs=[['tambola','Host Tambola'],['carrom','Host Carrom'],['snakes','Host Snakes & Ladders'],['smart','Tambola Smart Play'],['paid','Tambola reward points'],['club','Manage clubs & branding'],['template','Manage game templates'],['calendar','Schedule games & attendance'],['archive','Archive & restore history']];
function toggle(label,value){const i=el('input');i.type='checkbox';i.checked=!!value;const l=el('label',null,'perm-toggle');l.append(i,el('span',label));return [l,i];}
function adminTab(id){if(loading||adminSaving||tab!=='admin'||role!=='host'||!ctx?.admin||!ADMIN_SECTIONS.includes(id)||adminDirty&&!confirm('Discard unsaved permission changes?'))return;adminDirty=false;adminSection=id;adminEdit=null;history.pushState(null,'',route('admin',{section:id}));render(true);}
function adminInviteURL(id){return N.url('index.html',{hostInvite:id});}
function adminForm(data){
 const h=adminEdit?.host||null,inviteMode=adminEdit?.kind==='invite',f=el('form',null,'form'),[l,email]=field('Host email','email',h?.email||'',true);email.readOnly=!!h;email.autocomplete='email';
 const [ml,mode]=select('Host access',[['active','Active'],['draining','Finish existing games, then suspend'],['immediate','Suspend immediately']],h?.mode||'active');
 const fields={};f.append(el('h2',inviteMode?'Invite a new host':h?'Edit host permissions':'Add an existing verified account'),l);if(!inviteMode)f.append(ml);
 for(const [title,keys] of [['Games',ctx?.snakesAvailable?['tambola','carrom','snakes']:['tambola','carrom']],['Tambola features',['smart','paid']],['Shared organisation',['club','template','calendar','archive']]]){const group=el('fieldset');group.append(el('legend',title));for(const key of keys){const [wrapper,control]=toggle(permDefs.find(x=>x[0]===key)[1],h?key==='tambola'||key==='carrom'?h[key]:!!h[key]:true);fields[key]=control;group.append(wrapper);}f.append(group);}
 const preset=select('Preset',[['custom','Custom'],['full','Full host'],['tambola','Tambola host'],['carrom','Carrom host'],...(ctx?.snakesAvailable?[['snakes','Snakes & Ladders host']]:[]),['restricted','Games only']],'custom');preset[1].onchange=()=>{const v=preset[1].value;if(v==='custom')return;for(const [k,x] of Object.entries(fields))x.checked=v==='full'||v==='tambola'&&!['carrom','snakes'].includes(k)||v==='carrom'&&!['tambola','snakes','smart','paid','template'].includes(k)||v==='snakes'&&!['tambola','carrom','smart','paid','template'].includes(k)||v==='restricted'&&['tambola','carrom','snakes'].includes(k);};for(const x of Object.values(fields))x.onchange=()=>{preset[1].value='custom';};f.children[2]?.before(preset[0]);f.oninput=()=>{adminDirty=true;};
 f.append(el('p',inviteMode?'The intended account verifies its email and sets its own password.':'Changes apply to new connected games. Finish or cancel unfinished connected matches before removing its hosting access or suspending the host.','sub'));
 const save=el('button',inviteMode?'Generate invitation':'Save permissions','primary');save.type='submit';f.append(action(save,button('Cancel',()=>adminTab('hosts'))));
 f.onsubmit=e=>{e.preventDefault();perform(save,async()=>{if(!inviteMode&&mode.value!=='active'&&!confirm('Change this host’s access status?'))return;const args={op:inviteMode?'invite':'save',email_in:email.value.trim(),mode_in:mode.value};for(const [k,v] of Object.entries(fields))args[k+'_in']=!!v.checked;adminSaving=true;try{await N.rpc(ctx?.snakesAvailable?'ninety_platform_host_write_v84':'ninety_platform_host_write_v83',args);}finally{adminSaving=false;}adminDirty=false;adminEdit=null;adminSection=inviteMode?'invitations':'hosts';history.replaceState(null,'',route('admin',{section:adminSection}));await render(false);message(inviteMode?'Invitation created. Share the private link with the invited host.':'Host permissions saved.');});};return panel(f);
}
async function admin(){
 if(role!=='host'||!ctx?.admin){root.append(heading('Administration unavailable'),compactEmpty('Super Admin access is required.','',button(role==='host'?'Back to host workspace':'Back to games',()=>go('home'),'primary')));return;}
 root.append(heading(adminLabels[adminSection]||'Overview','',button('Refresh',()=>{if(adminSaving)return;if(adminDirty&&!confirm('Discard unsaved permission changes?'))return;adminDirty=false;adminEdit=null;render(true);})));
 const data=await N.rpc(ctx?.snakesAvailable?'ninety_platform_admin_v84':'ninety_platform_admin_v83');
 if(adminEdit){root.append(adminForm(data));return;}
 if(adminSection==='overview'){root.append(div('admin-summary',...[[asArray(data.hosts).length,'Hosts'],[data.clubs??'—','Clubs'],[data.active??'—','Live Tambola'],[data.carromLive??'—','Live Carrom'],...(ctx?.snakesAvailable?[[data.snakesLive??'—','Live Snakes & Ladders'],[data.snakesCompleted??'—','Completed races']]:[]),[asArray(data.hosts).filter(h=>h.enabled).length,'Enabled hosts'],[data.completed??'—','Completed Tambola'],[data.carromCompleted??'—','Completed Carrom'],[data.profiles??'—','Player profiles'],[data.playerEntries??'—','Completed player entries'],[data.verifiedMembers??'—','Linked Tambola accounts']].map(([v,l])=>div('admin-metric',el('strong',v),el('small',l)))),el('p','Completed player entries are appearances, not unique people.','sub'));return;}
 if(adminSection==='hosts'){
  const list=div('admin-host-list'),[sl,search]=field('Search hosts','search');const [fl,statusFilter]=select('Access status',[['','All hosts'],['active','Active'],['draining','Finishing games'],['immediate','Suspended'],['admin','Super Admin']],'');
  function draw(){const rows=asArray(data.hosts).filter(h=>String(h.email).toLowerCase().includes(search.value.toLowerCase())&&(!statusFilter.value||(statusFilter.value==='admin'?h.admin:h.mode===statusFilter.value)));list.replaceChildren(...rows.map(h=>div('host-row',div('info',el('strong',h.email),el('p',h.admin?'Protected Super Admin':h.mode==='active'?'Active':h.mode==='draining'?'Finishing games':'Suspended','sub'),div('permission-pills',el('span','Tambola '+(h.tambola?'✓':'—'),'pill'),el('span','Carrom '+(h.carrom?'✓':'—'),'pill'),ctx?.snakesAvailable?el('span','Snakes & Ladders '+(h.snakes?'✓':'—'),'pill'):null)),h.admin?el('span','Protected','pill'):button('Edit permissions',()=>{adminEdit={kind:'edit',host:h};render(false);}))));if(!rows.length)list.append(empty('No matching hosts.'));}
  search.oninput=statusFilter.onchange=draw;draw();root.append(panel(div('section-title',el('h2','Hosts'),action(button('Add verified host',()=>{adminEdit={kind:'add'};render(false);}),button('Invite a host',()=>{adminEdit={kind:'invite'};render(false);},'primary'))),div('grid2',sl,fl),list));return;
 }
 if(adminSection==='invitations'){root.append(panel(div('section-title',button('Invite a host',()=>{adminEdit={kind:'invite'};render(false);},'primary')),...(asArray(data.invites).length?data.invites.map(i=>div('host-row',div('info',el('strong',i.email),el('p',i.status+' · Expires '+date(i.expires),'sub'),el('p',[i.tambola?'Tambola':null,i.carrom?'Carrom':null,i.snakes?'Snakes & Ladders':null].filter(Boolean).join(' · ')||'No hosting games','sub')),i.status==='Pending'?action(button('Share invitation',()=>share(adminInviteURL(i.id)),'primary'),button('Revoke',()=>{if(!confirm('Revoke this invitation?'))return;perform(null,async()=>{await N.rpc('ninety_host_revoke_v602',{invite_id:i.id});render(false);});},'danger')):null)):[empty('No invitations yet.')])));return;}
 if(adminSection==='games'){const b=button(data.carromEnabled?'Disable connected Carrom':'Enable connected Carrom',()=>{if(!confirm(data.carromEnabled?'Pause connected Carrom actions across NINETY?':'Confirm the updated Edge simulator and staging validation are complete.'))return;perform(b,async()=>{if(!data.carromEnabled)await N.health();await N.rpc('ninety_carrom_admin_v81',{op:'set',enabled_in:!data.carromEnabled});await refreshContext();render(false);});},'primary');root.append(panel(div('host-row',div('info',el('strong','Tambola'),el('p','Core game · managed through host permissions','sub')),el('span','Available','pill')),div('host-row',div('info',el('strong','Carrom'),el('p',data.carromEnabled?'Connected matches enabled':'Connected matches disabled · preview available','sub')),b)));if(ctx?.snakesAvailable)await snakesAdmin();else root.append(div('section',compactEmpty('Snakes & Ladders','Install V8.4 database upgrade for connected races.')));return;}
 const audit=await N.rpc('ninety_admin_audit_v604');root.append(panel(el('p','Permanent deletion remains protected by fresh password verification.','sub'),action(link('Tambola data management',legacy('host','admin-records'),'button primary')),el('h3','Recent administrative activity'),...(asArray(audit).length?asArray(audit).slice(0,50).map(x=>div('host-row',el('strong',x.action),el('span',date(x.at),'sub'))):[empty('No recorded activity.')])));
}
async function render(refresh=false,refreshAccess=true){
 if(snakeTimer){clearInterval(snakeTimer);snakeTimer=null;}const seq=++jobs;loading=true;root.replaceChildren(el('p','Loading…','sub'));message('');
 chrome();
 for(const b of document.querySelectorAll('[data-page]'))b.setAttribute('aria-current',b.dataset.page===tab?'page':'false');
 for(const b of document.querySelectorAll('[data-admin-section]'))b.setAttribute('aria-current',tab==='admin'&&b.dataset.adminSection===adminSection?'page':'false');
 try{
  if(refresh&&ctx){try{if(refreshAccess)await refreshContext();}catch(e){ctx=null;carromLoaded=false;tambLoaded=false;snakeLoaded=false;rows=[];tamb=[];snakeRows=[];chrome();message('Permissions could not be refreshed. Sign in again.',true);}if(ctx&&['home','my','calendar','history','clubs','club-view','carrom'].includes(tab)){try{await loadCarrom();}catch(e){message('Carrom list unavailable: '+e.message,true);}}if(ctx&&['home','my','calendar','history','clubs','club-view','snakes'].includes(tab)){try{await loadSnakes();}catch(e){message('Snakes & Ladders list unavailable: '+e.message,true);}}if(ctx&&['my','calendar','history'].includes(tab)){tambLoaded=false;try{tamb=await loadTambola(tab);tambLoaded=true;}catch(e){tamb=[];message('Tambola records temporarily unavailable. The original workspace remains available.',true);}}}
  if(seq!==jobs)return;root.replaceChildren();
  if(visitor)guestHome();else if(!user&&!['invite','snake-invite','join'].includes(tab))login();else if(user&&!ctx&&!['invite','snake-invite','join'].includes(tab)){root.append(heading('Workspace temporarily unavailable'),panel(el('p','Your account is still signed in. We could not check your workspace permissions.'),button('Try again',async()=>{await readSession();await render(true,false);},'primary')));}else if(tab==='join')await joinPage();else if(tab==='home')home();else if(tab==='account')account();else if(['my','calendar','history'].includes(tab))listPage(tab);else if(tab==='clubs')clubs();else if(tab==='club-view')await clubView();else if(tab==='club-edit')clubEditor();else if(tab==='carrom')carromWorkspace();else if(tab==='snakes')snakesWorkspace();else if(tab==='snake-create')snakesCreate();else if(tab==='snake-match')await snakesMatchPage(currentId);else if(tab==='snake-invite')await snakeInvitationPage();else if(tab==='create')create();else if(tab==='match')await matchPage(currentId);else if(tab==='invite')await invitationPage();else if(tab==='admin')await admin();else home();
 }catch(e){if(seq===jobs){root.replaceChildren(heading('Could not open this page'),panel(el('p',e.message),button('Try again',()=>render(true))));}}finally{if(seq===jobs)loading=false;}
}
const Snake=window.NinetySnakes;
let snakeRows=[],snakeLoaded=true,snakeTimer=null;
async function snakeContext(){
 try{const v=await N.rpc('ninety_snakes_context_v84');ctx.snakesAvailable=typeof v?.enabled==='boolean';ctx.snakesEnabled=v?.enabled===true;ctx.snakesDifficulty=v?.difficultyLevels===true;ctx.snakesMarathon=v?.marathon===true;ctx.snakesEntry=v?.entryRules===true;ctx.games={...ctx.games,snakes:v?.canCreate===true};}catch{ctx.snakesAvailable=false;ctx.snakesEnabled=false;ctx.snakesDifficulty=false;ctx.snakesMarathon=false;ctx.snakesEntry=false;}
}
async function loadSnakes(){snakeRows=[];snakeLoaded=false;if(!ctx?.snakesAvailable){snakeLoaded=true;return;}snakeRows=asArray(await N.rpc('ninety_snakes_list_v84'));snakeLoaded=true;}
const snakeLink=token=>N.url('games.html',{role:'member'},'snakeInvite='+encodeURIComponent(token));
const snakeRoute=id=>route('snake-match',{match:id});
function snakeShare(c,s){return ['NINETY · Snakes & Ladders',c.title,c.club,Snake.levelLabel(c.difficulty)+' · '+c.size+' squares · '+Snake.entryLabel(c.entry),c.at?date(c.at):null,'Game code: '+c.code,s?'Personal invitation for '+s.name:null,s?'Your private code: '+s.token:null,snakeLink(s?.token||c.eventToken)].filter(Boolean).join('\n');}
function snakeIcs(c){const esc=v=>String(v).replace(/[\\;,]/g,'\\$&').replace(/\r?\n/g,'\\n');const d=x=>new Date(x).toISOString().replace(/[-:]/g,'').replace(/\.\d+Z$/,'Z');return ['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//NINETY//Snakes and Ladders//EN','BEGIN:VEVENT','UID:'+c.id+'@ninety','DTSTAMP:'+d(Date.now()),'DTSTART:'+d(c.at),'DTEND:'+d(Date.parse(c.at)+3600000),'SUMMARY:'+esc(c.title),'DESCRIPTION:'+esc(c.eventToken?snakeLink(c.eventToken):'Open My NINETY'),'END:VEVENT','END:VCALENDAR'].join('\r\n');}
function snakeArt(){const art=div('game-art sl-card-art');if(Snake)art.append(Snake.board(36).node);else art.append(el('strong','Snakes & Ladders'));return art;}
function snakeGameCard(host,publicView){return div('game-card',snakeArt(),div('game-info',el('h2','Snakes & Ladders'),el('p','A race to the finish for 2–50 players. Easy, Classic or Hard.','sub'),action(publicView?link('Play locally',N.url('snakes/practice.html'),'button primary'):button('Open Snakes & Ladders',()=>go('snakes'),'primary'),publicView?authAction('Host a race','host',Nav.studio('host','snakes'),'signin','button'):host&&!canGame('snakes')?el('span','Hosting not assigned','pill'):null)));}
function snakesWorkspace(){
 const host=role==='host';root.append(heading('Snakes & Ladders','Race with your club or a one-off group.',button('Back to games',()=>go('home'))));
 if(host&&ctx?.host)root.append(clubPicker());
 root.append(panel(el('h2','Play your way'),el('p','2–50 players · 36, 64, 100 or 200 squares · three difficulty levels','sub'),action(host&&canGame('snakes')&&ctx.snakesEnabled?button('Create a race',()=>go('snake-create',{club:selected()?.id,from:'snakes'}),'primary'):null,host&&canGame('snakes')&&ctx.snakesEnabled&&canCalendar()?button('Schedule a race',()=>go('snake-create',{club:selected()?.id,schedule:'1',from:'snakes'})):null,link('Play locally',N.url('snakes/practice.html',{role}),'button'),!host?button('Join a game',()=>go('join')):null)));
 if(!ctx?.snakesAvailable)root.append(div('section',compactEmpty('Online game unavailable','Install the V8.4 database upgrade. Local play is ready.')));
 else if(!ctx.snakesEnabled)root.append(div('section',compactEmpty('Online game disabled','A Super Admin can enable connected races. Local play remains available.')));
 const active=snakeRows.filter(c=>!c.archived&&['waiting','live'].includes(c.status)),past=snakeRows.filter(c=>['completed','cancelled'].includes(c.status)&&!c.archived);
 if(active.length)root.append(section('Active & upcoming races',[panel(...active.map(c=>row(c)))]));
 if(past.length)root.append(section('Recent results',[panel(...past.slice(0,10).map(c=>row(c,'history')))]));
 if(!active.length&&!past.length&&ctx?.snakesEnabled&&snakeLoaded)root.append(div('section',compactEmpty('No races yet',host?'Create a race when you’re ready.':'Join using an invitation or game code.')));
}
function snakesCreate(){
 if(!ctx?.snakesEnabled||!canGame('snakes')||role!=='host'){root.append(heading('Hosting unavailable'),link('Local practice',N.url('snakes/practice.html',{role}),'button'));return;}
 const params=new URL(location.href).searchParams,scheduled=params.get('schedule')==='1',from=['my','calendar','snakes','home'].includes(params.get('from'))?params.get('from'):'snakes',backLabels={my:'Back to manage games',calendar:'Back to calendar',snakes:'Back to Snakes & Ladders',home:'Back to games'};if(scheduled&&!canCalendar()){root.append(empty('Calendar access is not assigned.'));return;}
 root.append(heading(scheduled?'Schedule a race':'Set up Snakes & Ladders','',button(backLabels[from],()=>go(from))));
 const f=el('form',null,'form'),[tl,t]=field('Game title','text','Snakes & Ladders night',true),owned=asArray(ctx.ownedClubs),[cl,c]=select('Players from',[['','One-off group'],...owned.map(x=>[x.id,x.label])],clubSelected||selected()?.id||''),[atL,at]=field('Scheduled date & time','datetime-local','',scheduled);
 t.maxLength=100;at.disabled=!canCalendar();const [bl,bs]=select('Board size',[['36','Quick · 36 squares'],['64','Medium · 64 squares'],['100','Full · 100 squares'],...(ctx.snakesMarathon?[['200','Marathon · 200 squares']]:[])],'100'),[fl,finish]=select('Race format',[['first','First to finish'],['podium','Top three finishers']],'first'),[pl,policy]=select('Player access',[['secure','Secure · personal or recognised account'],['trusted','Trusted group · unverified mobile match']]);
 const previewBoard=div('sl-preview-board'),previewStats=div('sl-preview-stats'),previewNode=div(''),previewNote=el('p','','sl-level-note');const level=ctx.snakesDifficulty?Snake.difficultyPicker('classic',refreshPreview):null;
 function refreshPreview(){const sz=Number(bs.value),d=level?.value||'classic',j=Snake.getJumps(sz,d),ladders=Object.entries(j).filter(([a,b])=>b>+a).length;previewStats.replaceChildren(el('span',Snake.levelLabel(d)+' · '+sz+' squares'),el('span',ladders+' ladders · '+(Object.keys(j).length-ladders)+' snakes'));previewNode.replaceChildren(Snake.board(sz,j).node);previewNote.textContent=d==='hard'?'Watch out: '+(sz-1)+' → '+j[sz-1]+'.':Snake.DIFFICULTIES[d].detail;}
 previewBoard.append(previewStats,previewNode,div('sl-legend',el('span','↗ Ladder · climb','ladder'),el('span','↘ Snake · slide','snake')),previewNote);bs.onchange=refreshPreview;refreshPreview();
 const [exL,ex]=toggle('Exact roll to finish',true),[boL,bo]=toggle('Extra roll on a six',false),[entryL,entry]=select('Entry rule',Object.entries(Snake.ENTRY),'one_or_six');N.rpc('ninety_access_default_v698',{op:'read'}).then(v=>{if(['secure','trusted'].includes(v))policy.value=v;}).catch(()=>{});
 const list=el('div','', 'sl-roster'),counter=el('p','','sub'),picker=div('section'),oneoff=[];let reads=[],selectedChecks=[];
 function count(){counter.textContent=(c.value?selectedChecks.filter(x=>x.checked).length:oneoff.length)+' / 50 players';}
 function addPlayer(){if(oneoff.length>=50)return;const [nl,n]=field('Name','text','',true),[ml,m]=field('Mobile','tel','',true);n.maxLength=100;const phone=window.NinetyPhone?.attach(m),record={n,m,phone};const del=button('Remove',()=>{const i=oneoff.indexOf(record);if(i>=0)oneoff.splice(i,1);r.remove();count();});const r=div('sl-oneoff-row',nl,ml,del);record.row=r;oneoff.push(record);list.append(r);count();}
 function roster(){list.replaceChildren();picker.replaceChildren();reads=[];selectedChecks=[];const club=owned.find(x=>x.id===c.value);
  if(club){for(const member of asArray(club.roster)){const box=el('input');box.type='checkbox';box.checked=true;box.onchange=count;const l=el('label');l.append(box,el('span',member.name+' · '+String(member.phone).slice(-4)));list.append(l);selectedChecks.push(box);reads.push(()=>box.checked?{name:member.name,phone:phoneKey(member.phone,true)}:null);}
  picker.append(action(button('Select all',()=>{selectedChecks.forEach(x=>x.checked=true);count();}),button('Clear',()=>{selectedChecks.forEach(x=>x.checked=false);count();})));}
  else{if(!oneoff.length){addPlayer();addPlayer();}else list.append(...oneoff.map(x=>x.row));picker.append(button('+ Add player',addPlayer));}count();}
 c.onchange=()=>{chooseClub(c.value);roster();};roster();
 const save=el('button','Create race & invitations','primary');save.type='submit';
 f.append(tl,cl,atL,div('grid2',bl,fl),level?level.node:el('p','Classic board only until the V8.4.2 database upgrade is installed.','sub'),ctx.snakesEntry?entryL:null,ctx.snakesEntry?el('p','A qualifying roll enters on square 1. The extra-roll rule is separate.','sl-level-note'):el('p','Install the V8.4.3 database upgrade for online marathon and entry rules.','sub'),div('grid2',exL,boL),pl,el('h2','Choose players'),counter,picker,list,el('p','Turn order is randomised. Start with at least two accepted players; if anyone is absent, you can start with the accepted group.','sub'),save);
 f.onsubmit=e=>{e.preventDefault();perform(save,async()=>{const players=c.value?reads.map(fn=>fn()).filter(Boolean):oneoff.map(x=>({name:x.n.value.trim(),phone:x.phone?x.phone.read():phoneKey(x.m.value)}));if(players.length<2||players.length>50||players.some(x=>!x.name||!x.phone)||new Set(players.map(x=>x.phone)).size!==players.length)throw Error('Select 2–50 players with distinct valid mobiles.');const card=await N.rpc(ctx.snakesEntry&&ctx.snakesMarathon?'ninety_snakes_create_v843':ctx.snakesDifficulty?'ninety_snakes_create_v842':'ninety_snakes_create_v84',{title_in:t.value.trim(),club_in:c.value||null,seats_in:players.map(x=>({...x,phone:'+'+x.phone})),starts_in:at.value?new Date(at.value).toISOString():null,size_in:Number(bs.value),exact_in:ex.checked,bonus_in:bo.checked,podium_in:finish.value==='podium',policy_in:policy.value,...(ctx.snakesDifficulty?{difficulty_in:level.value}:{}),...(ctx.snakesEntry&&ctx.snakesMarathon?{entry_in:entry.value}:{})});go('snake-match',{match:card.id});});};root.append(div('sl-preview-layout',panel(f),previewBoard));
}
async function snakeInvitationPage(){
 if(!UUID.test(snakeInvite||'')){root.append(empty('Invitation unavailable'));return;}
 const c=await N.rpc('ninety_snakes_invite_v84',{invite:snakeInvite});
 root.append(heading(c.title,'Snakes & Ladders · '+c.club),panel(pill(c),el('p',date(c.at)),el('p',Snake.levelLabel(c.difficulty)+' · '+c.size+' squares · '+Snake.entryLabel(c.entry)+' · '+c.count+' invited players'),c.name?el('p','Invitation for '+c.name):null));
 if(c.status==='completed'){root.append(section('Race results',[panel(...asArray(c.winners).map(x=>el('p','#'+x.rank+' · '+x.name)),user?link('Open my game history',route('history',{game:'snakes'}),'button'):null)]));return;}
 if(c.status==='cancelled'){root.append(empty('The host cancelled this race.'));return;}
 if(!user||c.state==='sign-in'){root.append(div('section',panel(el('p','Sign in with your NINETY account to accept your seat.'),action(authAction('Sign in'),authAction('Create account','member',currentAuthTarget(),'signup','button')))));return;}
 if(['accepted','live'].includes(c.state)){root.append(div('section',panel(el('p',c.state==='live'?'Your race is live.':'Your invitation is already accepted.','notice'),link(c.state==='live'?'Open race':'Open race lobby',snakeRoute(c.id),'button primary'))));return;}
 const switchUser=button('Use another account',()=>perform(switchUser,async()=>{await N.client('member').auth.signOut({scope:'local'});ctx=null;user=null;await render(false);}));
 if(['needs-profile','mobile-mismatch'].includes(c.state)){root.append(div('section',panel(el('p',c.state==='mobile-mismatch'?'Your profile mobile differs from the host’s assigned number. Update it or use the correct account.':'Complete your player profile.'),switchUser)));await profileCorrection();return;}
 if(c.state==='eligible'){const yes=button('Accept invitation',()=>perform(yes,async()=>{try{const v=await N.rpc('ninety_snakes_claim_v84',{mid:c.id,seat_no:c.seat,invite:snakeInvite,answer_in:'yes'});location.replace(snakeRoute(v.id));}catch(e){await render(false);message('Response not confirmed. Review your invitation again.',true);}}),'primary');const no=button('Decline',()=>perform(no,async()=>{await N.rpc('ninety_snakes_claim_v84',{mid:c.id,seat_no:c.seat,invite:snakeInvite,answer_in:'no'});location.replace(snakeRoute(c.id));}));root.append(div('section',panel(action(yes,no))));return;}
 root.append(div('section',panel(el('p',c.state==='conflict'?'This account cannot claim the seat. Ask your host to check the assigned identity.':c.state==='personal-required'?'Use your personal invitation or correct your profile mobile.':c.state==='disabled'?'Connected races are currently disabled.':'This race is no longer accepting players.'),action(c.state==='personal-required'?button('Update profile',()=>profileCorrection()):null,switchUser,button('Refresh invitation',()=>render(false))))));
}
async function snakesMatchPage(mid){
 if(!UUID.test(mid||'')||!Snake){root.append(empty('Race unavailable'));return;}
 let c=await N.rpc('ninety_snakes_view_v84',{mid}),busy=false,polling=false,playing=false,pending=null,view=null,boardSize=0,liveUI=null,lastRevision=-1,lastEnabled=null;
 const content=div('section'),net=el('p','','sub');net.setAttribute('role','status');
 root.append(heading(c.title,'Snakes & Ladders · '+c.club,button('Back to races',()=>go('snakes'))),net,content);
 const alive=()=>tab==='snake-match'&&currentId===mid&&content.isConnected!==false;
 async function present(next){
  if(!alive()||next.revision<c.revision)return;
  const m=next.lastMove,animate=liveUI&&view&&next.size===c.size&&next.revision===c.revision+1&&m?.revision===next.revision&&!!m.dice;
  c=next;
  if(animate){playing=true;for(const b of liveUI.acts.querySelectorAll('button'))b.disabled=true;if(liveUI.skip)liveUI.skip.disabled=true;
   liveUI.title.textContent=m.name;liveUI.clock.textContent='Turn in progress';net.textContent='';
   try{await Snake.playTurn(view,liveUI.die,liveUI.summary,m,alive);}catch{/* Animation failure never changes the confirmed game state. */}finally{playing=false;}
  }
  if(alive())draw();
 }
 async function refresh(force=false){if(!alive()||busy||playing||polling||document.hidden&&!force)return;polling=true;try{const next=await N.rpc('ninety_snakes_view_v84',{mid});if(!alive()||busy||playing||next.revision<c.revision)return;if(next.revision!==lastRevision||next.enabled!==lastEnabled){await present(next);}else if(liveUI)updateClock();net.textContent='';}catch{if(alive())net.textContent='Connection interrupted. Showing last confirmed state; retry automatically.';}finally{polling=false;}}
 async function run(fn){if(busy||playing)return;busy=true;try{message('');net.textContent='Confirming with server…';if(liveUI)for(const b of liveUI.acts.querySelectorAll('button'))b.disabled=true;const next=await fn();if(!alive())return;pending=null;await present(next);}catch(e){message(e.message+' · checking latest state.',true);net.textContent='Checking server…';}finally{busy=false;if(alive())draw();await refresh(true);}}
 const manage=(op,confirm_in=false,starts_in=null)=>run(()=>N.rpc('ninety_snakes_manage_v84',{mid,op,expected:c.revision,confirm_in,starts_in}));
 function turn(op){
  if(busy||playing)return;Snake.unlockSound();const key=pending?.op===op&&pending.rev===c.revision?pending.id:crypto.randomUUID();pending={id:key,op,rev:c.revision};
  run(()=>N.rpc('ninety_snakes_turn_v84',{mid,op,expected:c.revision,request_id:key}));
 }
 const rules=()=>Snake.levelLabel(c.difficulty)+' · '+c.size+' squares · '+Snake.entryLabel(c.entry)+' · '+(c.exact?'Exact finish':'Reach or pass')+' · '+(c.bonus?'Extra roll on six':'One roll each')+' · '+(c.podium?'Top three':'First to finish');
 const resultText=()=>['NINETY · Snakes & Ladders',c.title,rules(),...asArray(c.seats).filter(x=>x.active).sort((a,b)=>(a.rank||999)-(b.rank||999)||b.position-a.position).map(x=>(x.rank?'#'+x.rank+' · ':'')+x.name+' · square '+x.position+' · '+x.rolls+' rolls')].join('\n');
 function updateClock(){if(!liveUI)return;const current=asArray(c.seats).find(s=>s.seat===c.currentSeat),age=Math.max(0,Math.floor((Date.now()-Date.parse(c.turnAt))/1000));liveUI.clock.textContent=current?age+'s into this turn':'';if(liveUI.skip)liveUI.skip.disabled=!c.enabled||age<45||busy||playing;}
 function draw(){
  lastRevision=c.revision;lastEnabled=c.enabled;if(pending&&pending.rev!==c.revision)pending=null;
  const seats=asArray(c.seats),own=seats.find(x=>x.seat===c.mySeat),host=c.isHost;
  if(c.status==='live'||c.status==='completed'){
   if(!liveUI||boardSize!==c.size){view=Snake.board(c.size,c.jumps);boardSize=c.size;const title=el('strong'),clock=el('small'),die=el('span','','sl-die'),summary=el('p','','sl-summary'),standings=div(''),acts=div('sl-actions'),extras=div('section');
    summary.setAttribute('role','status');die.setAttribute('role','img');const results=div('sl-result-banner');results.hidden=true;const boardPanel=div('panel sl-board-panel',view.node,div('sl-legend',el('span','↗ Ladder · climb','ladder'),el('span','↘ Snake · slide','snake')));content.replaceChildren(el('p',rules(),'sub'),results,div('sl-game-layout',boardPanel,div('sl-controls',div('sl-turn',div('',clock,title),die),acts,Snake.presentationSettings(),summary,div('panel',el('h2','Race standings'),standings))),extras);liveUI={title,clock,die,summary,standings,acts,extras,results,skip:null};}
   const cur=seats.find(x=>x.seat===c.currentSeat);view.update(seats,c.currentSeat,c.lastMove);liveUI.title.textContent=c.status==='completed'?'Race complete':cur?.name||'Waiting for turn';Snake.diceFace(liveUI.die,c.lastMove?.dice,c.lastMove?.revision||0);liveUI.summary.textContent=Snake.description(c.lastMove);liveUI.summary.dataset.kind=c.lastMove?.kind||'';liveUI.standings.replaceChildren(Snake.leaderboard(seats.filter(s=>s.active),c.currentSeat,c.size,c.entry||'any'));liveUI.results.hidden=c.status!=='completed';if(!liveUI.results.hidden){const winners=seats.filter(x=>x.rank).sort((a,b)=>a.rank-b.rank);liveUI.results.replaceChildren(el('strong',winners[0]?winners[0].name+' wins!':'Race complete'),el('span',winners.map(x=>'#'+x.rank+' '+x.name).join(' · ')));}liveUI.acts.replaceChildren();liveUI.extras.replaceChildren();liveUI.skip=null;
   if(c.status==='live'){const mine=own?.active&&c.mySeat===c.currentSeat&&role==='member',roll=button(mine?'Roll dice':'Waiting for '+(cur?.name||'player'),()=>turn('roll'),'primary');roll.disabled=!mine||!c.enabled||busy||playing;liveUI.acts.append(roll);if(mine)liveUI.acts.append(button('Pass turn',()=>{if(confirm('Pass your turn without rolling?'))turn('pass');}));if(host){const skip=button('Skip inactive turn',()=>{if(confirm('Skip this turn?'))turn('skip');});liveUI.skip=skip;liveUI.extras.append(el('p','Host can skip an inactive turn after 45 seconds.','sub'),action(skip,button('Cancel race',()=>{if(confirm('Cancel this race without final winners?'))manage('cancel',true);},'danger')));}if(!c.enabled)liveUI.summary.textContent='Online races are paused by Super Admin. Last confirmed state retained.';}
   else{liveUI.extras.append(action(button('Share results',()=>share(resultText()),'primary'),button('Download report',()=>saveFile('ninety-snakes-'+c.id+'.txt',resultText())),host&&ctx?.permissions?.archive?button(c.archived?'Restore race':'Archive race',()=>manage(c.archived?'restore':'archive')):null));}
   updateClock();return;
  }
  liveUI=null;content.replaceChildren();
  if(c.status==='cancelled'){content.append(panel(el('h2','Race cancelled'),el('p','No final winners were awarded.'),host&&ctx?.permissions?.archive?button(c.archived?'Restore race':'Archive race',()=>manage(c.archived?'restore':'archive')):null));return;}
  const accepted=c.accepted??seats.filter(x=>x.answer==='yes').length;
  content.append(panel(div('section-title',pill(c),el('strong',accepted+' / '+seats.length+' accepted')),el('p','Game code: '+c.code),el('p',rules(),'sub'),c.at?el('p',date(c.at),'sub'):null,host&&c.eventToken?action(button('Share event link',()=>share(snakeShare(c)),'primary'),c.at?button('Add to calendar',()=>saveFile('ninety-snakes.ics',snakeIcs(c),'text/calendar')):null):null));
  if(host){const start=button(accepted===seats.length?'Start race':'Start with '+accepted+' accepted players',()=>{if(accepted===seats.length||confirm('Start with the '+accepted+' accepted players? Others will not take part in this race.'))manage('start',true);},'primary');start.disabled=accepted<2||!c.enabled||!canGame('snakes');content.append(div('section',panel(action(start,button('Cancel race',()=>{if(confirm('Cancel this invitation for everyone?'))manage('cancel',true);},'danger')),el('p','Turn order is shuffled at start. Players who have not accepted are excluded only with your confirmation.','sub'))));if(canCalendar()){const [dl,d]=field('Change date & time','datetime-local');content.append(panel(dl,button('Save schedule',()=>manage('schedule',false,d.value?new Date(d.value).toISOString():null))));}}
  else if(role==='member'&&(own||Number.isInteger(c.claimSeat))){if(own?.answer==='yes')content.append(panel(el('p','Invitation accepted. Stay here; the race opens automatically when the host starts.','notice')));else content.append(panel(action(button('Accept invitation',()=>run(()=>N.rpc('ninety_snakes_claim_v84',{mid,seat_no:own?.seat??c.claimSeat,answer_in:'yes'})),'primary'),button('Decline',()=>run(()=>N.rpc('ninety_snakes_claim_v84',{mid,seat_no:own?.seat??c.claimSeat,answer_in:'no'}))))));}
  const roster=div('sl-roster');for(const s of seats)roster.append(div('row-card',div('info',el('strong',s.name),el('p',(s.answer==='yes'?'Accepted':s.answer==='no'?'Declined':'Awaiting response')+(host&&s.mobile?' · '+s.mobile:''),'sub')),host&&s.token?button('Share private invite',()=>share(snakeShare(c,s))):null));content.append(section('Players',[panel(roster)]));
 }
 draw();if(['waiting','live'].includes(c.status)){let tick=0;const timer=setInterval(()=>{if(!alive()||!['waiting','live'].includes(c.status)){clearInterval(timer);return;}if(c.status==='live'||++tick%2===0)refresh();},2500);snakeTimer=timer;}
}
async function snakesAdmin(){
 const data=await N.rpc('ninety_snakes_admin_v84',{op:'read'});const b=button(data.enabled?'Disable connected Snakes & Ladders':'Enable connected Snakes & Ladders',()=>perform(b,async()=>{if(!confirm(data.enabled?'Disable connected races?':'Enable server-controlled Snakes & Ladders on this project?'))return;await N.rpc('ninety_snakes_admin_v84',{op:'feature',enabled_in:!data.enabled});await refreshContext();render(false);}), 'primary');
 root.append(div('section',panel(el('h2','Snakes & Ladders'),el('p',(data.enabled?'Connected races enabled':'Connected races disabled')+' · '+(data.live||0)+' live races · no Edge Function required','sub'),b,el('h3','Host game permissions'),...asArray(data.hosts).map(h=>{const grant=button(h.enabled?'Remove hosting grant':'Grant hosting',()=>perform(grant,async()=>{await N.rpc('ninety_snakes_admin_v84',{op:'grant',host_in:h.id,enabled_in:!h.enabled});render(false);}));return div('host-row',div('info',el('strong',h.email),el('p',h.admin?'Super Admin':h.enabled?'Hosting allowed':'Hosting not assigned','sub')),h.admin?null:grant);}))));
}

function chrome(){
 const nav=$('nav'),adminNav=$('adminNav'),layout=$('workspaceLayout'),badge=$('roleBadge'),publicHome=$('publicHome'),brand=$('brandHome'),switcher=$('superAdminCta'),top=$('topBar');
 const adminRoute=!visitor&&tab==='admin',mode=adminRoute&&!!user&&role==='host'&&!!ctx?.admin;
 const workspace=mode?'admin':(!visitor&&user&&role==='host')?'host':(!visitor&&user)?'player':'public';
 if(nav)nav.hidden=visitor||!user||adminRoute;
 if(adminNav)adminNav.hidden=!mode;
 if(layout){layout.classList.toggle('public-layout',visitor||!user||adminRoute&&!mode);layout.dataset.mode=workspace;}
 if(top)top.dataset.mode=workspace;
 if(switcher){switcher.hidden=visitor||!user||role!=='host'||!ctx?.admin;switcher.textContent=mode?'Back to host workspace':'Super Admin';switcher.className=mode?'host-return':'admin-cta';switcher.onclick=()=>go(mode?'home':'admin');}
 if(badge){badge.hidden=visitor||!user;badge.textContent=mode?'Super Admin':role==='host'?'Host workspace':'Player workspace';}
 if(publicHome){publicHome.hidden=mode;publicHome.href=Nav.landing();publicHome.textContent=user?'Public home':'NINETY home';}
 if(brand){brand.href=visitor?Nav.landing():mode?route('admin',{section:'overview'}):user?route('home'):Nav.landing();brand.onclick=mode?e=>{e.preventDefault();adminTab('overview');}:null;}
 if($('workspaceLabel'))$('workspaceLabel').textContent=role==='host'?'Host workspace':'Player workspace';
 for(const b of document.querySelectorAll('[data-page]')){if(b.dataset.page==='home')b.textContent=role==='host'?'Dashboard':'Explore games';if(b.dataset.page==='join')b.hidden=role==='host';if(b.dataset.page==='my')b.textContent=role==='host'?'Manage games':'My games';}
}
for(const b of document.querySelectorAll('[data-page]'))b.onclick=()=>go(b.dataset.page);
for(const b of document.querySelectorAll('[data-admin-section]'))b.onclick=()=>adminTab(b.dataset.adminSection);
window.addEventListener('beforeunload',e=>{if(adminDirty||adminSaving){e.preventDefault();e.returnValue='';}});
window.addEventListener('popstate',()=>location.reload());
(async()=>{if((invite||snakeInvite||joinCode)&&role==='host'){location.replace(N.url('games.html',{role:'member'},location.hash.slice(1)));return;}if(snakeInvite)tab='snake-invite';else if(invite)tab='invite';else if(joinCode)tab='join';if(!visitor)await readSession();chrome();await render(true,false);})();
})();

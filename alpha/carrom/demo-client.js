/* Browser-only preview transport. Never uses NINETY Auth, Supabase, or production IDs. */
(()=>{'use strict';
 const PREFIX='ninety-carrom-preview-v811:',UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
 const key=id=>PREFIX+id,clone=x=>JSON.parse(JSON.stringify(x));
 function read(id){if(!UUID.test(id||''))throw Error('Invalid preview match');const value=localStorage.getItem(key(id));if(!value)throw Error('Preview not found in this browser. Create a new preview from Connected Carrom.');const m=JSON.parse(value);if(m.id!==id||m.preview!==true)throw Error('Invalid preview state');return m;}
 function write(m){localStorage.setItem(key(m.id),JSON.stringify(m));return m;}
 function createMatch(d){const title=String(d.title||'').trim(),names=d.players.map(x=>String(x).trim());if(!title||![2,4].includes(names.length)||names.some(x=>!x))throw Error('Enter a match name and all player names.');const id=crypto.randomUUID();write({id,preview:true,title,club:d.club||'Preview · one-off match',seatCount:names.length,status:'waiting',revision:0,enabled:true,surface:['standard','fast','grippy'].includes(d.surface)?d.surface:'standard',theme:['classic','maple','walnut','emerald'].includes(d.theme)?d.theme:'classic',guide:['standard','beginner','expert'].includes(d.guide)?d.guide:'standard',format:d.format==='match'?'match':'single',state:null,lastAction:null,seats:names.map((name,seat)=>({seat,name,answer:'pending',joined:false}))});return id;}
 function create(title,white,black,format){return createMatch({title,players:[white,black],format});}
 const seatFor=v=>v==='white'?0:v==='black'?1:/^seat[0-3]$/.test(v)?Number(v.slice(-1)):null;
 function viewUrl(id,view){const u=new URL('index.html',location.href);u.searchParams.set('match',id);u.searchParams.set('demo','1');u.searchParams.set('view',view);const from=new URL(location.href).searchParams.get('role');if(['host','member'].includes(from))u.searchParams.set('returnRole',from);return u.href;}
 function scoped(m,v){const seat=seatFor(v);if(seat!==null&&seat>=m.seats.length)throw Error('Invalid preview seat');return {...clone(m),isHost:v==='host',mySeat:seat,canStart:v==='host'&&m.status==='waiting'&&m.seats.every(s=>s.answer==='yes')};}
 function atomic(id,fn){return navigator.locks?.request?navigator.locks.request(key(id),()=>fn(read(id))):Promise.resolve().then(()=>fn(read(id)));}
 window.N811Demo={create,createMatch,read,key,viewUrl};
 const q=new URLSearchParams(location.search);if(q.get('demo')!=='1')return;
 const id=q.get('match'),view=q.get('view');if(view!=='host'&&seatFor(view)===null)throw Error('Choose a preview perspective');
 window.N81={scope:view==='host'?'host':'member',session:async()=>({user:{id:'preview-'+view}}),
 rpc:async(name,args)=>{if(name!=='ninety_carrom_view_v81'||args.mid!==id)throw Error('Unavailable in preview');return scoped(read(id),view);},
 accept:async()=>atomic(id,m=>{const seat=seatFor(view);if(seat===null||seat>=m.seats.length||m.status!=='waiting')throw Error('Invitation is unavailable');if(m.seats[seat].answer!=='yes'){m.seats[seat].answer='yes';m.seats[seat].joined=true;m.revision++;write(m);}return scoped(m,view);}),
 action:async body=>atomic(id,m=>{if(body.mid!==id)throw Error('Wrong preview match');const input=window.N811DemoSimulator.validateRequest(body),c=scoped(m,view);if(c.status==='waiting'&&body.op==='start'&&!c.canStart)throw Error('All players must accept first');const out=window.N811DemoSimulator.simulate(c,input);m.state=out.state;m.revision++;m.status=out.state.match.matchWinner!==null?'completed':'live';m.lastAction={...out.details,op:body.op,requestId:body.requestId};write(m);return scoped(m,view);})};
})();

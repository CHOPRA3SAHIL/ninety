/* Browser-only preview transport. Never uses NINETY Auth, Supabase, or production IDs. */
(()=>{'use strict';
 const PREFIX='ninety-carrom-preview-v811:',UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
 const key=id=>PREFIX+id,clone=x=>JSON.parse(JSON.stringify(x));
 function read(id){if(!UUID.test(id||''))throw Error('Invalid preview match');const value=localStorage.getItem(key(id));if(!value)throw Error('Preview not found in this browser. Create a new preview from Connected Carrom.');const m=JSON.parse(value);if(m.id!==id||m.preview!==true)throw Error('Invalid preview state');return m;}
 function write(m){localStorage.setItem(key(m.id),JSON.stringify(m));return m;}
 function create(title,white,black,format){title=String(title).trim();white=String(white).trim();black=String(black).trim();if(!title||!white||!black||white.toLowerCase()===black.toLowerCase())throw Error('Enter a match name and two different player names.');const id=crypto.randomUUID();write({id,preview:true,title,club:'Preview · one-off match',status:'waiting',revision:0,enabled:true,surface:'standard',theme:'classic',guide:'standard',format:format==='match'?'match':'single',state:null,lastAction:null,seats:[{seat:0,name:white,answer:'pending',joined:false},{seat:1,name:black,answer:'pending',joined:false}]});return id;}
 function viewUrl(id,view){const u=new URL('index.html',location.href);u.searchParams.set('match',id);u.searchParams.set('demo','1');u.searchParams.set('view',view);const from=new URL(location.href).searchParams.get('role');if(['host','member'].includes(from))u.searchParams.set('returnRole',from);return u.href;}
 function scoped(m,v){const seat=v==='white'?0:v==='black'?1:null;return {...clone(m),isHost:v==='host',mySeat:seat,canStart:v==='host'&&m.status==='waiting'&&m.seats.every(s=>s.answer==='yes')};}
 function atomic(id,fn){return navigator.locks?.request?navigator.locks.request(key(id),()=>fn(read(id))):Promise.resolve().then(()=>fn(read(id)));}
 window.N811Demo={create,read,key,viewUrl};
 const q=new URLSearchParams(location.search);if(q.get('demo')!=='1')return;
 const id=q.get('match'),view=q.get('view');if(!['host','white','black'].includes(view))throw Error('Choose a preview perspective');
 window.N81={scope:view==='host'?'host':'member',session:async()=>({user:{id:'preview-'+view}}),
 rpc:async(name,args)=>{if(name!=='ninety_carrom_view_v81'||args.mid!==id)throw Error('Unavailable in preview');return scoped(read(id),view);},
 accept:async()=>atomic(id,m=>{const seat=view==='white'?0:view==='black'?1:null;if(seat===null||m.status!=='waiting')throw Error('Invitation is unavailable');if(m.seats[seat].answer!=='yes'){m.seats[seat].answer='yes';m.seats[seat].joined=true;m.revision++;write(m);}return scoped(m,view);}),
 action:async body=>atomic(id,m=>{if(body.mid!==id)throw Error('Wrong preview match');const input=window.N811DemoSimulator.validateRequest(body),c=scoped(m,view);if(c.status==='waiting'&&body.op==='start'&&!c.canStart)throw Error('Both players must accept first');const out=window.N811DemoSimulator.simulate(c,input);m.state=out.state;m.revision++;m.status=out.state.match.matchWinner!==null?'completed':'live';m.lastAction={...out.details,op:body.op,requestId:body.requestId};write(m);return scoped(m,view);})};
})();

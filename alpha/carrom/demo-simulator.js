/* V8.2 server simulator calculation for browser-local preview. */
(()=>{let impl;function build(){
const E=globalThis.CarromEngine,R=globalThis.CarromRules;
const VERSION='carrom-0.3.0';
const seatSide=(seat,count=2)=>count===4?[0,2,1,3][seat]:seat;
const seatCount=c=>c.seatCount===4?4:2;
function initial(count=2){
 const world=E.create('break'),match=R.create();
 E.place(world,370,match.turn);
 return {world,match,shots:0,lastResult:null,lastReplay:null,...(count===4?{seatTurn:0,starterSeat:0}: {})};
}
const num=(n,min,max)=>typeof n==='number'&&Number.isFinite(n)&&n>=min&&n<=max;
function validateRequest(body){
 if(!body||typeof body!=='object'||Array.isArray(body))throw Error('Invalid request');
 const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
 if(!uuid.test(body.mid)||!uuid.test(body.requestId)||!Number.isInteger(body.revision)||body.revision<0||!['start','shot','next'].includes(body.op))throw Error('Invalid match request');
 const allowed=new Set(['mid','revision','requestId','op',...(body.op==='shot'?['position','angle','power']:[])]);
 if(Object.keys(body).some(k=>!allowed.has(k)))throw Error('Only shot inputs are accepted');
 if(body.op==='shot'&&(!num(body.position,E.MIN_X,E.MAX_X)||!num(body.angle,-85,85)||!num(body.power,5,100)))throw Error('Invalid shot inputs');
 return body;
}
function simulate(card,b){
 if(!card?.enabled)throw Error('Connected Carrom is disabled');
 const count=seatCount(card),doubles=count===4;
 if(card.revision!==b.revision)throw Error('Match changed; refresh first');
 if(b.op==='start'){
  if(card.status!=='waiting'||!card.isHost||!card.canStart)throw Error('All players must accept before starting');
  return {state:initial(count),details:{message:'Match started'}};
 }
 if(card.status!=='live'||!card.state)throw Error('Match is not live');
 if(!Number.isInteger(card.mySeat)||card.mySeat<0||card.mySeat>=count)throw Error('Player access required');
 const s=E.clone(card.state);
 if(doubles&&(!Number.isInteger(s.seatTurn)||s.seatTurn<0||s.seatTurn>3||s.seatTurn%2!==s.match.turn||!Number.isInteger(s.starterSeat)||s.starterSeat<0||s.starterSeat>3||s.starterSeat%2!==s.match.starter))throw Error('Invalid doubles state');
 if(b.op==='next'){
  if(!R.next(s.match))throw Error('No next board');
  if(doubles){s.starterSeat=(s.starterSeat+1)%4;s.seatTurn=s.starterSeat;s.match.starter=s.starterSeat%2;s.match.turn=s.match.starter;}
  s.world=E.create('break');E.place(s.world,370,seatSide(doubles?s.seatTurn:s.match.turn,count));s.shots=0;s.lastResult=null;s.lastReplay=null;
  return {state:s,details:{message:'Next board'}};
 }
 const seat=doubles?s.seatTurn:s.match.turn,side=seatSide(seat,count);
 if(seat!==card.mySeat||s.match.result)throw Error('Not your turn');
 if(!E.placeable(s.world,b.position,side))throw Error('Choose an unblocked striker position');
 s.world.pots=[];E.place(s.world,b.position,side);
 const pre=E.clone(s.world),cfg={...E.surfaces[card.surface]},turn=s.match.turn;
 const speed=E.shoot(s.world,b.angle,b.power,side);
 if(speed===null)throw Error('Invalid striker state');
 let contacts=0,rails=0;
 const shot=E.run(s.world,cfg,e=>{if(e.type==='contact')contacts++;if(e.type==='rail')rails++;});
 if(shot.capped)throw Error('Shot exceeded simulation limit; no state changed');
 const pots=s.world.pots.slice(pre.pots.length),resolve=R.resolve(s.world,s.match,pots);
 if(card.format==='single'&&s.match.result)s.match.matchWinner=s.match.result.winner;
 if(doubles&&!s.match.result&&s.match.turn!==turn)s.seatTurn=(seat+1)%4;
 if(!s.match.result){
  const pos=E.place(s.world,s.match.turn!==turn?370:b.position,seatSide(doubles?s.seatTurn:s.match.turn,count));
  if(pos===null)s.world.b.find(b=>b.kind==='striker').active=false;
 }
 s.shots++;
 const words=pots.length?pots.map(p=>p.kind).join(', ')+' potted':'No coins potted';
 s.lastResult={speed,contacts,rails,foul:resolve.foul,message:[words,...resolve.messages].join(' · ')};
 s.lastReplay={world:pre,params:{angle:b.angle,power:b.power,turn:side,...(doubles?{seat}: {})},duration:shot.steps};s.world.pots=[];
 return {state:s,details:{params:{angle:b.angle,power:b.power,position:b.position,turn:side,...(doubles?{seat}: {})},duration:shot.steps,metrics:s.lastResult,message:s.lastResult.message}};
}
return {validateRequest,simulate};}
window.N811DemoSimulator={validateRequest:(...args)=>(impl??=build()).validateRequest(...args),simulate:(...args)=>(impl??=build()).simulate(...args)};
})();

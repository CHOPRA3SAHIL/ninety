/* NINETY Snakes & Ladders — original responsive board, offline and connected.
 * Local rules mirror n84_move; the connected game never uses the local RNG. */
(function(root){
'use strict';
const LEVELS={"easy":{"36":{"2":12,"5":17,"9":20,"14":25,"19":31,"23":33,"18":13,"28":22,"34":29},"64":{"2":17,"5":21,"11":26,"16":33,"25":40,"32":48,"39":55,"47":59,"23":18,"38":30,"53":45,"62":58},"100":{"3":22,"8":28,"14":35,"20":41,"31":50,"39":60,"46":66,"58":77,"69":88,"81":95,"26":19,"44":36,"62":53,"79":72,"96":90},"200":{"3":22,"8":28,"14":35,"20":41,"31":50,"39":60,"46":66,"58":77,"69":88,"81":95,"26":19,"44":36,"62":53,"79":72,"96":90,"103":122,"108":128,"114":135,"120":141,"131":150,"139":160,"146":166,"158":177,"169":188,"181":195,"126":119,"144":136,"162":153,"179":172,"196":190,"93":115}},"classic":{"36":{"3":15,"8":17,"13":26,"19":31,"16":5,"24":10,"30":21,"34":27},"64":{"3":19,"7":22,"14":34,"27":45,"35":53,"42":60,"18":6,"31":12,"41":25,"49":32,"57":39,"62":47},"100":{"4":23,"9":29,"16":37,"22":42,"33":58,"45":67,"54":76,"69":91,"26":8,"39":18,"48":31,"63":44,"75":55,"87":66,"95":73,"98":79},"200":{"4":23,"9":29,"16":37,"22":42,"33":58,"45":67,"54":76,"69":91,"26":8,"39":18,"48":31,"63":44,"75":55,"87":66,"95":73,"98":79,"104":123,"109":129,"116":137,"122":142,"133":158,"145":167,"154":176,"169":191,"126":108,"139":118,"148":131,"163":144,"175":155,"187":166,"195":173,"198":179,"92":113,"110":86}},"hard":{"36":{"4":15,"10":22,"19":30,"17":3,"27":8,"33":21,"35":6},"64":{"4":19,"12":28,"24":43,"37":56,"21":5,"34":15,"46":20,"59":40,"63":9},"100":{"4":25,"12":32,"21":43,"35":56,"50":71,"64":85,"28":10,"47":19,"61":39,"79":53,"92":68,"99":7},"200":{"4":25,"12":32,"21":43,"35":56,"50":71,"64":85,"28":10,"47":19,"61":39,"79":53,"92":68,"99":57,"104":125,"112":132,"121":143,"135":156,"150":171,"164":185,"128":110,"147":119,"161":139,"179":153,"192":168,"199":17,"90":113,"146":73}}};
const BOARDS=LEVELS.classic;
const DIFFICULTIES={easy:{label:"Easy",caption:"Generous ladders, gentle slides",detail:"A relaxed race for all ages."},classic:{label:"Classic",caption:"Balanced climbs and setbacks",detail:"The familiar race to the finish."},hard:{label:"Hard",caption:"Long slides, fewer ladders",detail:"The biggest comeback challenge."}};
const getJumps=(size,difficulty="classic")=>LEVELS[difficulty]?.[size];
const levelLabel=d=>DIFFICULTIES[d]?.label||"Classic";
const palette=['#286a55','#b35a34','#265a95','#8152a0','#ad7a15','#ae3d62','#197c80','#6b5844','#4954b9','#655e93'];
const color=i=>palette[i%palette.length];
const dimensions=size=>size===200?{cols:10,rows:20}:{cols:Math.sqrt(size),rows:Math.sqrt(size)};
const ENTRY={any:"Any roll",one:"Roll a 1",six:"Roll a 6",one_or_six:"Roll a 1 or 6"};
const entryLabel=e=>ENTRY[e]||ENTRY.any;
const entryAllowed=(e,d)=>e==="any"||e==="one"&&d===1||e==="six"&&d===6||e==="one_or_six"&&(d===1||d===6);
function point(n,size){const {cols:width,rows}=dimensions(size),r=Math.floor((n-1)/width),col=(n-1)%width;return {x:r%2?width-1-col:col,y:rows-1-r};}
function move(pos,dice,size,exact,difficulty="classic",entry="any"){const jumps=getJumps(size,difficulty);if(!Number.isInteger(pos)||pos<0||pos>=size||!Number.isInteger(dice)||dice<1||dice>6||!jumps||!Object.hasOwn(ENTRY,entry))throw Error('Invalid move');
 if(pos===0&&entry!=="any"){const entered=entryAllowed(entry,dice),to=entered?1:0;return {from:0,landing:to,to,dice,kind:entered?"entry":"locked",entry};}
 const landing=pos+dice>size&&exact?pos:Math.min(size,pos+dice),to=landing===pos?pos:jumps[landing]||landing;return {from:pos,landing,to,dice,kind:to>landing?'ladder':to<landing?'snake':landing===pos?'overshoot':'move'};}
function randomInt(max){const data=new Uint32Array(1),limit=0x100000000-(0x100000000%max);do{root.crypto.getRandomValues(data);}while(data[0]>=limit);return data[0]%max;}
function local(names,size=100,exact=true,bonus=false,podium=false,difficulty="classic",entry="any"){const jumps=getJumps(size,difficulty);
 if(!Array.isArray(names)||names.length<2||names.length>50||!jumps||!Object.hasOwn(ENTRY,entry))throw Error('Choose 2–50 players and a board');
 const order=names.map((_,i)=>i);for(let i=order.length-1;i>0;i--){const j=randomInt(i+1);[order[i],order[j]]=[order[j],order[i]];}
 const seats=names.map((name,seat)=>({seat,name:String(name),position:0,active:true,answer:'yes',rank:null,rolls:0,order:order.indexOf(seat)+1}));
 const state={size,exact,bonus,podium,difficulty,entry,seats,currentSeat:order[0],status:'live',lastMove:null,revision:0,jumps,target:podium?Math.min(names.length,3):1};
 function advance(dice){if(state.status!=='live')throw Error('Race complete');const p=seats[state.currentSeat],m=move(p.position,dice,size,exact,difficulty,entry);p.position=m.to;p.rolls++;if(p.position===size)p.rank=seats.filter(x=>x.rank!==null).length+1;state.revision++;state.lastMove={...m,name:p.name,seat:p.seat,rank:p.rank,revision:state.revision};if(seats.filter(x=>x.rank!==null).length>=state.target){state.status='completed';state.currentSeat=null;}else if(!(dice===6&&bonus&&!p.rank)){const next=[...seats].filter(x=>!x.rank).sort((a,b)=>Number(a.order<=p.order)-Number(b.order<=p.order)||a.order-b.order)[0];state.currentSeat=next.seat;}state.lastMove.extraRoll=state.status==='live'&&dice===6&&bonus&&!p.rank&&state.currentSeat===p.seat;return state;}
 return {state,roll:()=>advance(randomInt(6)+1),advance};
}
function el(tag,cls='',value){const n=root.document.createElement(tag);if(cls)n.className=cls;if(value!==undefined)n.textContent=value;return n;}
/* Original board illustration. All geometry follows the authoritative jump map.
 * The decorative canvas never supplies game rules or state. */
function difficultyPicker(value="classic",onChange=()=>{}){
 const group=el("fieldset","sl-levels"),legend=el("legend","","Difficulty");group.append(legend);
 const cards=el("div","sl-level-options");let selected=value;const radios=[];
 const name="sl-level-"+(++pickerId);
 for(const [key,meta] of Object.entries(DIFFICULTIES)){
  const label=el("label","sl-level-card"),input=el("input");input.type="radio";input.name=name;input.value=key;input.checked=key===value;
  const copy=el("span","sl-level-copy");copy.append(el("strong","",meta.label),el("small","",meta.caption));
  label.append(input,copy);cards.append(label);radios.push(input);
  input.onchange=()=>{if(input.checked){selected=key;onChange(key);}};
 }
 group.append(cards);return {node:group,get value(){return selected;}};
}
let pickerId=0;
const reduced=()=>!!root.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
function diceFace(node,dice,revision,rolling=false){
 const pips={1:[4],2:[0,8],3:[0,4,8],4:[0,2,6,8],5:[0,2,4,6,8],6:[0,2,3,5,6,8]};
 const fill=(parent,value)=>{for(let i=0;i<9;i++)parent.append(el("i",pips[value].includes(i)?"sl-pip on":"sl-pip"));};
 if(rolling){
  node.setAttribute("aria-label","Dice rolling");
  if(node.dataset.dice==="rolling")return;
  node.dataset.dice="rolling";node.dataset.rev=String(revision);node.replaceChildren();
  const cube=el("div","sl-cube");cube.setAttribute("aria-hidden","true");
  // Opposite faces sum to seven; the cube only illustrates tumbling.
  for(const [face,value] of [["front",1],["back",6],["right",3],["left",4],["top",2],["bottom",5]]){const side=el("div","sl-cube-face "+face);fill(side,value);cube.append(side);}
  node.append(cube);return;
 }
 if(node.dataset.dice===String(dice)&&node.dataset.rev===String(revision))return;
 node.dataset.dice=String(dice);node.dataset.rev=String(revision);node.replaceChildren();
 node.setAttribute("aria-label",dice?"Rolled "+dice:"Dice ready");
 if(!dice){node.append(el("span","sl-dice-ready","?"));return;}
 fill(node,dice);
}
let audio=null,soundOn=false,quick=false;
function unlockSound(){if(!soundOn)return;try{const AC=root.AudioContext||root.webkitAudioContext;if(!AC)return;audio??=new AC();if(audio.state==="suspended")audio.resume().catch(()=>{});}catch{}}
function fx(kind){if(!soundOn||!audio||audio.state!=="running")return;try{
 // Original non-musical game Foley: filtered noise taps, rattles and a soft slide.
 const duration=kind==="slide"?.28:kind==="win"?.16:kind==="roll"?.045:.065,frames=Math.floor(audio.sampleRate*duration),buf=audio.createBuffer(1,frames,audio.sampleRate),data=buf.getChannelData(0);
 for(let i=0;i<frames;i++)data[i]=(Math.random()*2-1)*Math.pow(1-i/frames,kind==="slide"?1.1:4);
 const source=audio.createBufferSource(),filter=audio.createBiquadFilter(),amp=audio.createGain();source.buffer=buf;filter.type="lowpass";filter.frequency.value=kind==="slide"?650:kind==="roll"?2200:1100;amp.gain.value=.15;
 source.connect(filter).connect(amp).connect(audio.destination);source.start();
 }catch{}}
function presentationSettings(){
 const row=el("div","sl-presentation-settings"),sound=el("button","button","Sound off"),pace=el("button","button","Cinematic pace");
 sound.type=pace.type="button";sound.setAttribute("aria-pressed","false");pace.setAttribute("aria-pressed","false");
 const sync=()=>{sound.textContent=soundOn?"Sound on":"Sound off";sound.setAttribute("aria-pressed",String(soundOn));pace.textContent=quick?"Quick pace":"Cinematic pace";pace.setAttribute("aria-pressed",String(quick));};
 sound.onclick=()=>{soundOn=!soundOn;unlockSound();sync();if(soundOn)fx("tap");};pace.onclick=()=>{quick=!quick;sync();};sync();row.append(sound,pace);return row;
}
async function playTurn(view,die,summary,m,alive=()=>true,phase=()=>{}){
 if(!m?.dice||reduced()||typeof die.animate!=="function"||!alive())return;
 const factor=quick?.43:1,t=ms=>sleep(ms*factor);
 const show=(kind,label,detail)=>{if(!alive())return;summary.dataset.kind=kind;summary.replaceChildren(el("strong","sl-phase-title",label),el("span","sl-phase-detail",detail));phase(label);};
 try{
  view.focus(m.from);show("rolling",m.name+" is rolling…","The dice are in motion.");
  die.classList.add("sl-die-rolling");
  const faces=[6,2,5,3,1,4,2,6],delays=[95,100,110,125,150,175,200,235];
  for(let i=0;i<faces.length;i++){if(!alive())return;diceFace(die,faces[i],m.revision,true);fx("roll");await t(delays[i]);}
  if(!alive())return;die.classList.remove("sl-die-rolling");diceFace(die,m.dice,m.revision);die.animate([{transform:"scale(.82) rotate(-10deg)"},{transform:"scale(1.18) rotate(3deg)"},{transform:"scale(1)"}],{duration:380*factor,easing:"cubic-bezier(.2,.8,.3,1)"});fx("tap");
  show("roll-result",m.name+" rolled "+m.dice,m.kind==="locked"?"Still waiting to enter":m.kind==="overshoot"?"Exact roll needed":m.kind==="entry"?"You're on the board!":"Watch the piece move.");
  await t(510);if(!alive())return;
  if(m.to!==m.from)await view.playMove(m,{alive,factor,show});
  if(!alive())return;
  const label=m.rank?"Finish #"+m.rank+"!":m.kind==="snake"?"Oh no! Back to "+m.to:m.kind==="ladder"?"Up to "+m.to+"!":m.kind==="entry"?"Race unlocked!":m.kind==="locked"?"Not quite.":m.kind==="overshoot"?"So close!":"Square "+m.to;
  show(m.kind,label,description(m));if(m.rank||m.kind==="ladder"){view.celebrate?.(m.to,m.rank?18:10,factor);fx("win");}await t(m.rank?950:m.kind==="snake"||m.kind==="ladder"?650:300);
 }finally{die.classList.remove("sl-die-rolling");view.clearMotion();}
}
function board(size,jumps=BOARDS[size]){
 if(!BOARDS[size]||!jumps)throw Error("Unsupported board");
 const {cols:n,rows}=dimensions(size),wrap=el("div","sl-board"),grid=el("div","sl-grid"),canvas=el("canvas","sl-lines"),motion=el("div","sl-motion");
 wrap.style.setProperty("--sl-side",n);wrap.style.setProperty("--sl-rows",rows);wrap.style.setProperty("--sl-ratio",n+"/"+rows);wrap.setAttribute("aria-label",size+" square Snakes & Ladders board");canvas.width=1600;canvas.height=1600*rows/n;canvas.setAttribute("aria-hidden","true");motion.setAttribute("aria-hidden","true");
 const cells={},ends=Object.fromEntries(Object.entries(jumps).map(([a,b])=>[b,+a]));
 for(let i=1;i<=size;i++){
  const p=point(i,size),c=el("div","sl-tile");c.style.gridColumn=p.x+1;c.style.gridRow=p.y+1;c.dataset.tone=(p.x+p.y)%2?"light":"dark";
  const label=el("span","sl-number",i);c.append(label);
  c.title=i===size?"Finish":i===1?"First square":jumps[i]?(jumps[i]>i?"Ladder up to ":"Snake down to ")+jumps[i]:ends[i]?"Arrival from "+ends[i]:"Square "+i;
  if(i===size){c.classList.add("sl-finish");c.append(el("span","sl-finish-mark","★"));}
  else if(i===1)c.classList.add("sl-start");else if(size===200&&i%50===0)c.classList.add("sl-stage-marker");
  if(jumps[i]){const j=el("span","sl-jump "+(jumps[i]>i?"up":"down"),(jumps[i]>i?"↗":"↘")+jumps[i]);c.append(j);}
  const stack=el("div","sl-tokens");c.append(stack);cells[i]={c,stack};grid.append(c);
 }
 wrap.append(grid,canvas,motion);
 const C=1600/n,center=v=>{const p=point(v,size);return [(p.x+.5)*C,(p.y+.5)*C];};
 const paths={};
 const ctx=canvas.getContext("2d");
 if(ctx){
  ctx.lineCap="round";ctx.lineJoin="round";
  const line=(a,b,w,ink)=>{ctx.beginPath();ctx.moveTo(...a);ctx.lineTo(...b);ctx.lineWidth=w;ctx.strokeStyle=ink;ctx.stroke();};
  const ellipse=(p,rx,ry,rot,ink)=>{ctx.beginPath();ctx.ellipse(p[0],p[1],rx,ry,rot,0,Math.PI*2);ctx.fillStyle=ink;ctx.fill();};
  // Ladders: shaped wooden rails, shaded edges and dimensional rungs.
  for(const [k,v] of Object.entries(jumps).filter(([a,b])=>b>+a)){
   const a=center(+k),b=center(v),dx=b[0]-a[0],dy=b[1]-a[1],len=Math.hypot(dx,dy),px=-dy/len,py=dx/len,half=C*.145;
   const at=(t,off)=>[a[0]+dx*t+px*off,a[1]+dy*t+py*off];
   paths[k]=t=>at(t,0);
   ctx.save();ctx.shadowColor="#38241666";ctx.shadowBlur=C*.035;ctx.shadowOffsetY=C*.035;
   const steps=Math.max(3,Math.floor(len/(C*.37)));
   for(let j=0;j<=steps;j++){const t=j/steps;line(at(t,-half),at(t,half),C*.105,"#744a24");line(at(t,-half),at(t,half),C*.072,"#e5bc72");line(at(t,-half),at(t,half),C*.023,"#f9e1a5");}
   for(const side of [-1,1]){line(at(-.018,half*side),at(1.018,half*side),C*.10,"#70451e");line(at(-.018,half*side),at(1.018,half*side),C*.067,"#d69d4c");line(at(-.018,half*side),at(1.018,half*side),C*.018,"#ffe0a0");}
   ctx.restore();
  }
  // Snakes: tapered serpentine silhouettes, alternating scales, eyes and forked tongues.
  const snakes=[["#913e39","#c96450","#f1a66f"],["#50365d","#88639b","#cf9fc0"],["#355b48","#578663","#a9c184"],["#754528","#bd7845","#efbd7a"]];
  let ix=0;
  for(const [k,v] of Object.entries(jumps).filter(([a,b])=>b<+a)){
   const a=center(+k),b=center(v),dx=b[0]-a[0],dy=b[1]-a[1],len=Math.hypot(dx,dy),px=-dy/len,py=dx/len;
   const [edge,body,scale]=snakes[ix++%snakes.length],waves=Math.max(1,Math.min(4,Math.round(len/(C*1.65)))),amp=Math.min(C*.22,len*.15);
   const path=t=>[a[0]+dx*t+px*Math.sin(t*Math.PI*2*waves)*amp*Math.sin(Math.PI*t)**.35,a[1]+dy*t+py*Math.sin(t*Math.PI*2*waves)*amp*Math.sin(Math.PI*t)**.35];
   paths[k]=path;
   const tangent=t=>{const p=path(Math.max(0,t-.004)),q=path(Math.min(1,t+.004)),ang=Math.atan2(q[1]-p[1],q[0]-p[0]);return ang;};
   const width=t=>C*(.13*(1-t)**.62+.013);
   ctx.save();ctx.shadowColor="#2d1a1645";ctx.shadowBlur=C*.025;ctx.shadowOffsetY=C*.03;
   ctx.beginPath();
   for(let j=0;j<=128;j++){const t=j/128,p=path(t),ang=tangent(t)+Math.PI/2,w=width(t);ctx[j?"lineTo":"moveTo"](p[0]+Math.cos(ang)*w,p[1]+Math.sin(ang)*w);}
   for(let j=128;j>=0;j--){const t=j/128,p=path(t),ang=tangent(t)+Math.PI/2,w=width(t);ctx.lineTo(p[0]-Math.cos(ang)*w,p[1]-Math.sin(ang)*w);}
   ctx.closePath();ctx.fillStyle=body;ctx.fill();ctx.strokeStyle=edge;ctx.lineWidth=C*.027;ctx.stroke();ctx.restore();
   const marks=Math.max(5,Math.floor(len/(C*.18)));
   for(let i=2;i<marks-1;i++){const t=i/marks,p=path(t),w=width(t),ang=tangent(t);ellipse(p,w*.33,w*.66,ang,scale);if(i%2===0)ellipse(p,w*.2,w*.3,ang,edge);}
   const ang=tangent(0),front=[-Math.cos(ang),-Math.sin(ang)],side=[-front[1],front[0]],head=[a[0]+front[0]*C*.025,a[1]+front[1]*C*.025];
   const hp=(f,s)=>[head[0]+front[0]*C*f+side[0]*C*s,head[1]+front[1]*C*f+side[1]*C*s];
   line(hp(.15,0),hp(.28,0),C*.024,"#ac3f54");line(hp(.28,0),hp(.34,.045),C*.018,"#ac3f54");line(hp(.28,0),hp(.34,-.045),C*.018,"#ac3f54");
   ellipse(head,C*.18,C*.138,ang,edge);ellipse(hp(.012,0),C*.156,C*.119,ang,body);
   for(const sign of [-1,1]){ellipse(hp(.065,sign*.075),C*.043,C*.035,ang,"#fff5dc");ellipse(hp(.08,sign*.075),C*.018,C*.029,ang,"#201e23");}
   ellipse(hp(-.055,0),C*.045,C*.038,ang,scale);
  }
 }
 const H=1600*rows/n;
 let node=wrap,viewport=null,follow=true,focusPos=0,ghostSeat=null;
 if(size===200){
  viewport=el("div","sl-marathon-viewport");viewport.tabIndex=0;viewport.setAttribute("aria-label","Scroll to explore the 200-square board");viewport.append(wrap);
  const tools=el("div","sl-board-navigation"),start=el("button","button","Start"),finish=el("button","button","Finish"),toggle=el("button","button","Follow piece: on");
  for(const b of [start,finish,toggle])b.type="button";
  const setFollow=value=>{follow=value;toggle.textContent="Follow piece: "+(value?"on":"off");toggle.setAttribute("aria-pressed",String(value));};
  start.onclick=()=>{setFollow(false);camera(0,false,true);};finish.onclick=()=>{setFollow(false);camera(size,false,true);};toggle.onclick=()=>{setFollow(!follow);if(follow)camera(focusPos,false,true);};setFollow(true);tools.append(start,finish,toggle);
  node=el("div","sl-marathon");node.append(tools,viewport);
  // Preview starts at the bottom of the route once laid out.
  if(typeof root.requestAnimationFrame==="function")root.requestAnimationFrame(()=>camera(0,false));
 }
 const place=p=>{const q=point(Math.max(1,p),size);return {left:(q.x+.5)/n*100,top:(q.y+.5)/rows*100};};
 function camera(p,smooth=true,force=false){
  focusPos=p;if(!viewport||!follow&&!force)return;const pos=place(p),target=Math.max(0,Math.min(viewport.scrollHeight-viewport.clientHeight,wrap.offsetHeight*pos.top/100-viewport.clientHeight*.5));
  if(viewport.scrollTo)viewport.scrollTo({top:target,behavior:smooth&&!reduced()?"smooth":"instant"});else viewport.scrollTop=target;
 }
 function clearMotion(){motion.replaceChildren();for(const {c,stack} of Object.values(cells)){c.classList.remove("sl-landing","sl-step");for(const t of [...stack.children])t.classList.remove("sl-in-flight");}ghostSeat=null;}
 function update(seats,currentSeat,lastMove){
  clearMotion();for(const v of Object.values(cells)){v.stack.replaceChildren();v.c.classList.remove("sl-current","sl-last");}
  const grouped={};for(const p of seats){if(!p.active||!p.position||!cells[p.position])continue;(grouped[p.position]??=[]).push(p);}
  for(const [pos,players] of Object.entries(grouped)){
   const {c,stack}=cells[pos];players.sort((a,b)=>Number(b.seat===currentSeat)-Number(a.seat===currentSeat)||a.seat-b.seat);
   for(const p of players.slice(0,2)){const chip=el("span","sl-token",p.seat+1);chip.style.background=color(p.seat);chip.title=p.name;chip.dataset.seat=p.seat;chip.setAttribute("aria-label",p.name);stack.append(chip);}
   if(players.length>2){const more=el("span","sl-token sl-more","+"+(players.length-2));more.title=players.slice(2).map(p=>p.name).join(", ");stack.append(more);}
   if(players.some(p=>p.seat===currentSeat))c.classList.add("sl-current");
  }
  if(lastMove&&cells[lastMove.to])cells[lastMove.to].c.classList.add("sl-last");
  const cur=seats.find(p=>p.seat===currentSeat);if(lastMove?.to!==undefined)camera(lastMove.to,false);else if(cur)camera(cur.position,false);
 }
 async function playMove(m,{alive,factor,show}){
  if(!alive()||m.from===m.to||typeof motion.animate!=="function")return;
  ghostSeat=m.seat;for(const {stack} of Object.values(cells))for(const child of [...stack.children])if(child.dataset.seat===String(m.seat))child.classList.add("sl-in-flight");
  const chip=el("span","sl-flying-token",m.seat+1);chip.style.background=color(m.seat);motion.append(chip);
  const set=p=>{chip.style.left=p.left+"%";chip.style.top=p.top+"%";};
  const first=place(m.from);if(m.from===0)first.top=Math.min(99,first.top+1.8);set(first);
  let prev=first;
  const wait=ms=>sleep(ms*factor);
  for(let step=m.from+1;step<=m.landing;step++){
   if(!alive())return;const next=place(step);camera(step);const mid={left:(prev.left+next.left)/2,top:(prev.top+next.top)/2-0.7};
   cells[step]?.c.classList.add("sl-step");
   const a=chip.animate([{left:prev.left+"%",top:prev.top+"%",transform:"translate(-50%,-50%) scale(1)"},{left:mid.left+"%",top:mid.top+"%",transform:"translate(-50%,-50%) scale(1.26)"},{left:next.left+"%",top:next.top+"%",transform:"translate(-50%,-50%) scale(1)"}],{duration:240*factor,easing:"ease-in-out"});await a.finished.catch(()=>{});set(next);prev=next;fx("tap");await wait(55);
  }
  if(m.to!==m.landing){
   const snake=m.kind==="snake";cells[m.landing]?.c.classList.add("sl-landing");
   show(m.kind,snake?"Snake!":"Ladder!",m.landing+" → "+m.to+" · "+(snake?"Hold on tight…":"Going up!"));await wait(540);if(!alive())return;
   const route=paths[m.landing],end=place(m.to),frames=[];
   for(let i=0;i<=48;i++){const p=route?route(i/48):null;frames.push(p?{left:p[0]/1600*100,top:p[1]/H*100}:{left:prev.left+(end.left-prev.left)*i/48,top:prev.top+(end.top-prev.top)*i/48});}
   const dist=Math.hypot(end.left-prev.left,(end.top-prev.top)*rows/n),duration=Math.min(2400,850+dist*10)*factor;
   fx(snake?"slide":"tap");
   const a=chip.animate(frames.map(p=>({left:p.left+"%",top:p.top+"%",transform:"translate(-50%,-50%) scale("+ (snake?".94":"1.12") +")"})),{duration,easing:snake?"cubic-bezier(.3,.05,.55,1)":"ease-in-out"});
   // Follow the actual animated chip within the board viewport, not the page.
   let tracking=true;const track=()=>{if(!tracking||!alive()||!viewport||!follow)return;const offset=chip.offsetTop;viewport.scrollTop=Math.max(0,Math.min(viewport.scrollHeight-viewport.clientHeight,offset-viewport.clientHeight*.5));root.requestAnimationFrame?.(track);};track();
   await a.finished.catch(()=>{});tracking=false;set(end);camera(m.to,false);fx("tap");
  }
  cells[m.to]?.c.classList.add("sl-landing");await wait(240);
 }
 function celebrate(pos,count,factor){
  const at=place(pos),colors=["#d7a447","#f4ddb0","#3a8968","#b75c45","#98bd91"];
  for(let i=0;i<count;i++){const spark=el("i","sl-confetti");spark.style.left=at.left+"%";spark.style.top=at.top+"%";spark.style.background=colors[i%colors.length];motion.append(spark);
   const angle=i/count*Math.PI*2,radius=24+(i%4)*10;
   spark.animate([{transform:"translate(-50%,-50%) scale(.2)",opacity:0},{transform:"translate("+Math.cos(angle)*radius+"px,"+Math.sin(angle)*radius+"px) rotate("+i*37+"deg) scale(1)",opacity:1},{transform:"translate("+Math.cos(angle)*radius*1.5+"px,"+(Math.sin(angle)*radius+18)+"px) rotate("+i*65+"deg) scale(.4)",opacity:0}],{duration:620*factor,easing:"ease-out",fill:"forwards"});
  }
 }
 return {node,update,focus:camera,playMove,clearMotion,celebrate};
}

function description(m){
 if(!m)return "The race is about to begin.";
 if(m.kind==="skip"||m.kind==="pass")return m.name+(m.kind==="skip"?" missed this turn.":" passed this turn.");
 const bonus=m.extraRoll?" · Extra roll!":".";
 if(m.kind==="locked")return m.name+" rolled "+m.dice+" · needs "+(m.entry==="one"?"1":m.entry==="six"?"6":"1 or 6")+" to enter"+bonus;
 if(m.kind==="entry")return m.name+" rolled "+m.dice+" · enters on square 1"+bonus;
 if(m.rank)return m.name+" rolled "+m.dice+" and finished #"+m.rank+"!";
 return m.name+" rolled "+m.dice+(m.kind==="ladder"?" · climbed "+m.landing+" → "+m.to:m.kind==="snake"?" · slid "+m.landing+" → "+m.to:m.kind==="overshoot"?" · exact roll needed":" · reached "+m.to)+bonus;
}
function leaderboard(seats,current,size=100,entry='any'){const list=el('div','sl-racers');const sorted=[...seats].sort((a,b)=>(a.rank||999)-(b.rank||999)||b.position-a.position||a.seat-b.seat);for(const p of sorted){const row=el('div','sl-racer');if(p.seat===current)row.classList.add('sl-racer-current');const chip=el('span','sl-player-chip',p.seat+1);chip.style.background=color(p.seat);const names=el('div','sl-racer-name');names.append(el('strong','',p.name),el('small','',p.rank?'Finished #'+p.rank:p.seat===current?(p.position===0&&entry!=='any'?'Taking turn · '+entryLabel(entry):'Taking turn'):!p.active?'Not in race':p.position===0?(entry==='any'?'At start':'Needs '+(entry==='one'?'1':entry==='six'?'6':'1 or 6')+' to enter'):'Square '+p.position));const track=el('span','sl-progress'),bar=el('i');bar.style.width=Math.max(0,Math.min(100,p.position/size*100))+'%';bar.style.background=color(p.seat);track.append(bar);names.append(track);row.append(chip,names,el('span','sl-position',p.rank?'#'+p.rank:p.active?String(p.position):'—'));list.append(row);}return list;}
root.NinetySnakes={BOARDS,LEVELS,DIFFICULTIES,ENTRY,entryLabel,entryAllowed,dimensions,presentationSettings,unlockSound,playTurn,getJumps,levelLabel,difficultyPicker,diceFace,point,move,local,board,description,leaderboard,color};
})(typeof window!=='undefined'?window:globalThis);

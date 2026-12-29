/* NINETY Snakes & Ladders — original responsive board, offline and connected.
 * Local rules mirror n84_move; the connected game never uses the local RNG. */
(function(root){
'use strict';
const BOARDS={36:{3:15,8:17,13:26,19:31,16:5,24:10,30:21,34:27},64:{3:19,7:22,14:34,27:45,35:53,42:60,18:6,31:12,41:25,49:32,57:39,62:47},100:{4:23,9:29,16:37,22:42,33:58,45:67,54:76,69:91,26:8,39:18,48:31,63:44,75:55,87:66,95:73,98:79}};
const palette=['#286a55','#b35a34','#265a95','#8152a0','#ad7a15','#ae3d62','#197c80','#6b5844','#4954b9','#655e93'];
const color=i=>palette[i%palette.length];
function point(n,size){const width=Math.sqrt(size),r=Math.floor((n-1)/width),col=(n-1)%width;return {x:r%2?width-1-col:col,y:width-1-r};}
function move(pos,dice,size,exact){if(!Number.isInteger(pos)||pos<0||pos>=size||!Number.isInteger(dice)||dice<1||dice>6||!BOARDS[size])throw Error('Invalid move');const landing=pos+dice>size&&exact?pos:Math.min(size,pos+dice),to=landing===pos?pos:BOARDS[size][landing]||landing;return {from:pos,landing,to,dice,kind:to>landing?'ladder':to<landing?'snake':landing===pos?'overshoot':'move'};}
function randomInt(max){const data=new Uint32Array(1),limit=0x100000000-(0x100000000%max);do{root.crypto.getRandomValues(data);}while(data[0]>=limit);return data[0]%max;}
function local(names,size=100,exact=true,bonus=false,podium=false){
 if(!Array.isArray(names)||names.length<2||names.length>50||!BOARDS[size])throw Error('Choose 2–50 players and a board');
 const order=names.map((_,i)=>i);for(let i=order.length-1;i>0;i--){const j=randomInt(i+1);[order[i],order[j]]=[order[j],order[i]];}
 const seats=names.map((name,seat)=>({seat,name:String(name),position:0,active:true,answer:'yes',rank:null,rolls:0,order:order.indexOf(seat)+1}));
 const state={size,exact,bonus,podium,seats,currentSeat:order[0],status:'live',lastMove:null,revision:0,jumps:BOARDS[size],target:podium?Math.min(names.length,3):1};
 function advance(dice){if(state.status!=='live')throw Error('Race complete');const p=seats[state.currentSeat],m=move(p.position,dice,size,exact);p.position=m.to;p.rolls++;if(p.position===size)p.rank=seats.filter(x=>x.rank!==null).length+1;state.revision++;state.lastMove={...m,name:p.name,seat:p.seat,rank:p.rank,revision:state.revision};if(seats.filter(x=>x.rank!==null).length>=state.target){state.status='completed';state.currentSeat=null;}else if(!(dice===6&&bonus&&!p.rank)){const next=[...seats].filter(x=>!x.rank).sort((a,b)=>Number(a.order<=p.order)-Number(b.order<=p.order)||a.order-b.order)[0];state.currentSeat=next.seat;}return state;}
 return {state,roll:()=>advance(randomInt(6)+1),advance};
}
function el(tag,cls='',value){const n=root.document.createElement(tag);if(cls)n.className=cls;if(value!==undefined)n.textContent=value;return n;}
function board(size,jumps=BOARDS[size]){
 if(!BOARDS[size])throw Error('Unsupported board');const n=Math.sqrt(size),wrap=el('div','sl-board'),grid=el('div','sl-grid'),canvas=el('canvas','sl-lines');
 wrap.style.setProperty('--sl-side',n);wrap.setAttribute('aria-label',size+' square Snakes & Ladders board');canvas.width=canvas.height=1000;canvas.setAttribute('aria-hidden','true');
 const cells={};for(let i=1;i<=size;i++){const p=point(i,size),c=el('div','sl-tile');c.style.gridColumn=p.x+1;c.style.gridRow=p.y+1;c.dataset.tone=(p.x+p.y)%2?'light':'dark';const label=el('span','sl-number',i);c.append(label);if(i===size)c.classList.add('sl-finish');if(jumps[i]){const j=el('span','sl-jump',jumps[i]>i?'↗':'↘');j.title=(jumps[i]>i?'Ladder to ':'Snake to ')+jumps[i];c.append(j);}const stack=el('div','sl-tokens');c.append(stack);cells[i]={c,stack};grid.append(c);}
 wrap.append(grid,canvas);
 const ctx=canvas.getContext('2d');if(ctx){
  const C=1000/n,center=v=>{const p=point(v,size);return [(p.x+.5)*C,(p.y+.5)*C];};
  ctx.lineCap='round';ctx.lineJoin='round';
  for(const [k,v] of Object.entries(jumps)){const a=center(Number(k)),b=center(v),dx=b[0]-a[0],dy=b[1]-a[1],len=Math.hypot(dx,dy),px=-dy/len,py=dx/len;
   if(v>Number(k)){
    const half=C*.14;ctx.strokeStyle='rgba(30,46,35,.7)';ctx.lineWidth=C*.082;
    for(const side of [-1,1]){ctx.beginPath();ctx.moveTo(a[0]+px*half*side,a[1]+py*half*side);ctx.lineTo(b[0]+px*half*side,b[1]+py*half*side);ctx.stroke();}
    ctx.strokeStyle='#d4a652';ctx.lineWidth=C*.044;
    for(let t=.05;t<.98;t+=Math.min(.20,C*.45/len)){ctx.beginPath();ctx.moveTo(a[0]+dx*t-px*half,a[1]+dy*t-py*half);ctx.lineTo(a[0]+dx*t+px*half,a[1]+dy*t+py*half);ctx.stroke();}
   }else{
    const wave=t=>Math.sin(t*Math.PI*4)*C*.19;
    const path=()=>{ctx.beginPath();for(let j=0;j<=64;j++){const t=j/64,x=a[0]+dx*t+px*wave(t),y=a[1]+dy*t+py*wave(t);j?ctx.lineTo(x,y):ctx.moveTo(x,y);}};
    path();ctx.strokeStyle='rgba(80,38,41,.78)';ctx.lineWidth=C*.16;ctx.stroke();path();ctx.strokeStyle='#bd6656';ctx.lineWidth=C*.105;ctx.stroke();ctx.beginPath();ctx.arc(a[0],a[1],C*.105,0,Math.PI*2);ctx.fillStyle='#8b3f42';ctx.fill();ctx.fillStyle='#fff';ctx.beginPath();ctx.arc(a[0]-dx/len*C*.03+px*C*.035,a[1]-dy/len*C*.03+py*C*.035,C*.018,0,Math.PI*2);ctx.fill();
   }
  }
 }
 function update(seats,currentSeat,lastMove){for(const v of Object.values(cells)){v.stack.replaceChildren();v.c.classList.remove('sl-current','sl-last');}const grouped={};for(const p of seats){if(!p.active||!p.position||!cells[p.position])continue;(grouped[p.position]??=[]).push(p);}
 for(const [pos,players] of Object.entries(grouped)){const {c,stack}=cells[pos];players.sort((a,b)=>Number(b.seat===currentSeat)-Number(a.seat===currentSeat)||a.seat-b.seat);for(const p of players.slice(0,2)){const chip=el('span','sl-token',p.seat+1);chip.style.background=color(p.seat);chip.title=p.name;chip.setAttribute('aria-label',p.name);stack.append(chip);}if(players.length>2){const more=el('span','sl-token sl-more','+'+(players.length-2));more.title=players.slice(2).map(p=>p.name).join(', ');stack.append(more);}if(players.some(p=>p.seat===currentSeat))c.classList.add('sl-current');}
 if(lastMove&&cells[lastMove.to])cells[lastMove.to].c.classList.add('sl-last');
 }
 return {node:wrap,update};
}
function description(m){if(!m)return 'The race is about to begin.';if(m.kind==='skip'||m.kind==='pass')return m.name+(m.kind==='skip'?' missed this turn.':' passed this turn.');if(m.rank)return m.name+' rolled '+m.dice+' and finished #'+m.rank+'!';return m.name+' rolled '+m.dice+(m.kind==='ladder'?' · climbed '+m.landing+' → '+m.to:m.kind==='snake'?' · slid '+m.landing+' → '+m.to:m.kind==='overshoot'?' · exact roll needed':' · reached '+m.to)+'.';}
function leaderboard(seats,current){const list=el('div','sl-racers');const sorted=[...seats].sort((a,b)=>(a.rank||999)-(b.rank||999)||b.position-a.position||a.seat-b.seat);for(const p of sorted){const row=el('div','sl-racer');if(p.seat===current)row.classList.add('sl-racer-current');const chip=el('span','sl-player-chip',p.seat+1);chip.style.background=color(p.seat);const names=el('div','sl-racer-name');names.append(el('strong','',p.name),el('small','',p.rank?'Finished #'+p.rank:p.seat===current?'Taking turn':!p.active?'Not in race':p.position===0?'At start':'Square '+p.position));row.append(chip,names,el('span','sl-position',p.rank?'#'+p.rank:p.active?String(p.position):'—'));list.append(row);}return list;}
root.NinetySnakes={BOARDS,point,move,local,board,description,leaderboard,color};
})(typeof window!=='undefined'?window:globalThis);

(function(root){'use strict';
const levels={Easy:{start:5,step:5,r:10},Balanced:{start:4,step:6,r:7},Expert:{start:3,step:8,r:4.5}};
const bands=[[13,'Burning','#b64b39'],[23,'Very close','#c57740'],[35,'Warm','#a48637'],[50,'Cold','#648bab'],[Infinity,'Ice cold','#52749a']];
const target=()=>({x:10+Math.random()*80,y:10+Math.random()*80});
function create(level='Balanced',layers=1){if(!levels[level]||![1,3].includes(layers))throw Error('Invalid configuration');return {level,layers,stage:0,calls:0,earned:levels[level].start,spent:0,bonus:[],final:false,closed:false,found:false,complete:false,coins:0,gems:1,caches:0,hint:false,history:[],total:0,target:target()};}
function left(s){return s.earned-s.spent}
function advance(s,n){if(s.final)return; if(!Number.isInteger(n)||n<s.calls||n>90)throw Error('Invalid call count');let k=levels[s.level].step;if(!s.closed&&!s.complete)s.earned+=Math.floor(n/k)-Math.floor(s.calls/k);s.calls=n;}
function bonus(s,id){if(s.final||s.closed||s.complete||s.bonus.includes(id)||s.bonus.length>=3)return false;s.bonus.push(id);s.earned++;return true;}
function finish(s){if(s.final||s.closed||s.complete)return false;s.final=true;s.earned+=2;return true;}
function search(s,x,y,id){let prior=s.history.find(h=>h.id===id);if(prior)return prior;if(s.closed||s.found||left(s)<=0)throw Error('Search unavailable');if(typeof id!=='string'||!id||![x,y].every(v=>Number.isFinite(v)&&v>=0&&v<=100))throw Error('Invalid search');let d=Math.hypot(x-s.target.x,y-s.target.y),win=d<=levels[s.level].r,p=s.history.at(-1),b=win?[0,'Discovered','#b99a59']:bands.find(a=>d<=a[0]);let h={id,x,y,d,label:b[1],color:b[2],win,trend:p&&s.level!=='Expert'?(d<p.d-.5?'Closer than before':d>p.d+.5?'Further away':'Similar distance'):'Follow your instinct'};s.spent++;s.total++;s.history.push(h);if(win){s.found=true;s.complete=s.stage===s.layers-1;}else if(s.total%3===0&&s.caches<2){s.coins+=10;s.caches++;h.cache=true;}return h;}
function next(s){if(!s.found||s.complete||s.closed)return false;s.stage++;s.target=target();s.history=[];s.found=false;s.hint=false;s.gems++;return true;}
function buy(s){if(s.closed||s.found||s.coins<20)return false;s.coins-=20;s.earned++;return true;}
function hint(s){if(s.closed||s.found||s.hint||!s.gems)return false;s.gems--;s.hint=true;return true;}
const api={levels,create,left,advance,bonus,finish,search,next,buy,hint};if(typeof module!=='undefined')module.exports=api;else root.Fortune=api;
})(typeof window!=='undefined'?window:globalThis);

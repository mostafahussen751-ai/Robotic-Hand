import { computeScores, FingerStateTracker } from "../ESP32-S3/Main/data/hand-classifier.js";
import { buildHand, pose, rng } from "./hand-model.mjs";
// Old logic copied verbatim from the original app.js
const d3=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,(a.z||0)-(b.z||0));
function ang(a,b,c){const u=[a.x-b.x,a.y-b.y,(a.z||0)-(b.z||0)],v=[c.x-b.x,c.y-b.y,(c.z||0)-(b.z||0)];const dot=u[0]*v[0]+u[1]*v[1]+u[2]*v[2];const nu=Math.hypot(...u),nv=Math.hypot(...v);return nu&&nv?Math.acos(Math.max(-1,Math.min(1,dot/(nu*nv))))*180/Math.PI:0}
function oldRaw(lm){const s=[0,0,0,0,0];[[5,6,7,8],[9,10,11,12],[13,14,15,16],[17,18,19,20]].forEach(([m,p,d,t],i)=>{s[i+1]=Number(ang(lm[m],lm[p],lm[d])>=150&&ang(lm[p],lm[d],lm[t])>=145&&d3(lm[t],lm[0])>d3(lm[p],lm[0])*1.02)});
 const pw=Math.max(d3(lm[5],lm[17]),1e-4);s[0]=Number(ang(lm[1],lm[2],lm[3])>=135&&ang(lm[2],lm[3],lm[4])>=145&&d3(lm[4],lm[5])/pw>0.55);return s}
const N=["thumb","index","middle","ring","pinky"];
const r=rng(777);
// Mixed set: clear poses AND realistic "relaxed open" fingers (slightly curled 0.15-0.30) and "loose fist" (0.7-0.85)
let tot=0,eo=0,en=0; const po=[0,0,0,0,0],pn=[0,0,0,0,0];
for(let m=0;m<32;m++)for(let k=0;k<60;k++){
  const open=N.map((_,i)=>(m>>i)&1);
  const flex=open.slice(1).map(o=>o?0.05+r()*0.25:0.7+r()*0.3);
  const th=open[0]?{pose:r()<0.5?"abducted":"adducted"}:{fold:0.8+r()*0.2};
  const lm=pose(buildHand(flex,th),r,{noise:0.35,scale:0.8+r()*0.5});
  const a=oldRaw(lm), b=computeScores(lm).map(s=>s>=0.5?1:0);
  open.forEach((o,i)=>{tot++; if(a[i]!==o){eo++;po[i]++} if(b[i]!==o){en++;pn[i]++}});
}
console.log(`relaxed open fingers (5-30% curl) vs loose fists, noise 0.35cm, ${tot} decisions`);
console.log(`OLD per-frame: ${(100*(1-eo/tot)).toFixed(1)}% correct`, Object.fromEntries(N.map((n,i)=>[n,po[i]])));
console.log(`NEW per-frame: ${(100*(1-en/tot)).toFixed(1)}% correct`, Object.fromEntries(N.map((n,i)=>[n,pn[i]])));

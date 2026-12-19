/* お手本の弾き手。音符を、指の位置・弓の速さ・力・駒からの位置に直すだけで、音はすべて engine.js の計算から出る。 */
(function(){
const OPEN=[55,62,69,76];
// 音符: [midi, 拍, 弦, オプション{sl:スラーで続ける, f:強さ0-1, vib, b:β}]
const N=(m,d,s,o)=>Object.assign({m,d,s},o||{});
const PIECES={
  open:{title:'開放弦 G・D・A・E',bpm:60,notes:[0,1,2,3].flatMap(s=>[N(OPEN[s],2.2,s,{f:.6,vib:0}),N(OPEN[s],2.2,s,{f:.6,vib:0})])},
  scale:{title:'ト長調の音階',bpm:84,notes:[[55,0],[57,0],[59,0],[60,0],[62,1],[64,1],[66,1],[67,1],[69,2],[71,2],[72,2],[74,2],[76,3],[78,3],[79,3]].map(([m,s],i)=>N(m,i==14?3:1,s,{f:.55,vib:i==14?1:.5}))},
  // ドヴォルザーク「新世界より」第2楽章の旋律（著作権は消滅）。ニ長調へ移した
  largo:{title:'ドヴォルザーク「新世界より」ラルゴ',bpm:50,notes:[
    N(66,.75,1,{f:.42}),N(69,.25,2,{f:.42,vib:.3}),N(69,1,2,{f:.5,vib:0}),N(66,.75,1,{f:.45,sl:0}),N(64,.25,1,{sl:1,f:.42}),N(62,1,1,{f:.42,vib:0}),
    N(64,.75,1,{f:.46}),N(66,.25,1,{sl:1,f:.5}),N(69,.75,1,{f:.58}),N(66,.25,1,{sl:1,f:.52}),N(64,2,1,{f:.46}),
    N(78,.75,3,{f:.5}),N(81,.25,3,{sl:1,f:.55}),N(81,1,3,{f:.62}),N(78,.75,3,{f:.55}),N(76,.25,2,{f:.5,vib:.6}),N(74,1,2,{f:.5}),
    N(76,.75,2,{f:.52}),N(78,.25,2,{sl:1,f:.56}),N(76,.75,2,{f:.5}),N(74,.25,2,{sl:1,f:.46}),N(74,2.4,2,{f:.42})]},
  // バッハ 無伴奏チェロ組曲第1番 前奏曲の出だしを1オクターブ上げてバイオリンで
  bach:{title:'バッハ 前奏曲（無伴奏チェロ組曲第1番より）',bpm:66,notes:(()=>{const st=m=>m<62?0:m<69?1:2;
    const bars=[[55,62,71,69,71,62,71,62],[55,64,72,71,72,64,72,64],[55,66,72,71,72,66,72,66],[55,67,71,69,71,67,71,67]];const o=[];
    for(const b of bars)for(let r=0;r<2;r++)b.forEach((m,i)=>o.push(N(m,.25,st(m),{f:i==0?.6:.46,vib:0,sl:i%4?1:0})));o.push(N(55,2.2,0,{f:.6,vib:0}));return o})()}
};
function compile(name){const p=PIECES[name],q=60/p.bpm;let t=.25,dir=-1;const ev=[];
  p.notes.forEach((n,i)=>{if(!n.sl)dir=-dir;const d=n.d*q;let a=i,tot=0;ev.push(Object.assign({},n,{t,dur:d,dir,stop:1-Math.pow(2,-(n.m-OPEN[n.s])/12)}));t+=d});
  // 1つの弓に入る長さから弓の速さを決める
  for(let i=0;i<ev.length;){let j=i+1;while(j<ev.length&&ev[j].sl)j++;const L=ev[j-1].t+ev[j-1].dur-ev[i].t;for(let k=i;k<j;k++){ev[k].g0=ev[i].t;ev[k].g1=ev[j-1].t+ev[j-1].dur;ev[k].gl=L}i=j}
  for(let i=0;i<ev.length;i++)ev[i].a0=i&&ev[i].sl&&ev[i].s===ev[i-1].s?ev[i-1].a0:ev[i].t;
  return {title:p.title,events:ev,dur:t+1.2}}
class Performer{constructor(name,opt){Object.assign(this,compile(name));this.i=0;this.t=0;this.pos=.12;this.n1=0;this.n2=0;this.seed=7;this.opt=opt||{};this.done=false;this.cur=null}
  rnd(){this.seed=(this.seed*16807)%2147483647;return this.seed/2147483647*2-1}
  tick(dt,e){this.t+=dt;const t=this.t,E=this.events;while(this.i<E.length-1&&t>=E[this.i+1].t)this.i++;const n=E[this.i];this.cur=n;
    if(t>=E[E.length-1].t+E[E.length-1].dur+1){this.done=true}
    this.n1+=(this.rnd()-this.n1)*Math.min(1,dt*18);this.n2+=(this.rnd()-this.n2)*Math.min(1,dt*14);
    const u=t-n.t,gu=t-n.g0,au=t-(n.a0===undefined?n.g0:n.a0),gr=n.g1-t,short=n.gl<.5,long=n.gl>1.2,f=n.f===undefined?.5:n.f,cross=n.sl&&au<gu-1e-6;
    // 弾き始め: 弦ごとに、速さの立ち上げ（約25ミリ秒）に見合う力で噛ませ、鳴ったら力を抜く（att.mjs の結果）
    const X={c0:1,cr:.01,ck:1.3,hold:.03},rise=cross?X.cr:.024,env=Math.max(0,Math.min(1,cross?X.c0+(1-X.c0)*au/rise:gu/rise,gr/(short?.025:.05)));
    const swell=long?.84+.28*Math.sin(Math.PI*Math.min(1,gu/n.gl)):1,v=(.16+.42*f)*swell*(1+.04*this.n1)*(short?.95:1),beta=n.b||(.112-.026*f);
    const kA=[1.36,1.1,.84,.62][n.s],kS=(.66+.28*f)*[1.15,1,.92,.78][n.s],mix=Math.max(0,Math.min(1,(au-X.hold)/.12)),F=(cross&&au<X.hold?X.ck:1)*1.6*[.342,.224,.187,.173][n.s]*v/beta*(kA+(kS-kA)*mix)*(1+.05*this.n2);
    const on=t>=E[0].t-.02&&t<E[E.length-1].t+E[E.length-1].dur;
    e.bow({string:n.s,speed:on?n.dir*v*env:0,force:on?F*(this.i===E.length-1&&gr<.05?Math.max(0,gr/.05):1):0,beta});
    const vd=n.vib===undefined?1:n.vib,vg=vd*Math.max(0,Math.min(1,(u-.09)/.22))*Math.min(1,Math.max(0,(n.dur-u)/.08)),cents=17*vg*Math.sin(2*Math.PI*(5.7+.25*this.n2)*u)-5*vg;
    const stop=n.stop>0?1-(1-n.stop)*Math.pow(2,-cents/1200):0;for(let k=0;k<4;k++)if(k===n.s)e.finger(k,stop);else if(k!==n.s&&!(this.hold))e.finger(k,0);
    this.pos=Math.max(.02,Math.min(.98,this.pos+(on?n.dir*v*env*dt/.65:0)));if(n.gl&&gu<dt)this.pos=n.dir>0?.15:.85}
}
globalThis.ViolinPerformer=Performer;globalThis.VIOLIN_PIECES=PIECES;
})();

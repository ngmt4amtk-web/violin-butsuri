/* 音の糸（AudioWorklet）。engine.js と performer.js と student.js を先に addModule しておく。
   受け取る: body / bow / finger / pluck / play / stroke / tweak / stop / gain。送る: snap（1周期の動き）・meter */
class ViolinNode extends AudioWorkletProcessor{
  constructor(o){super();this.eng=new ViolinEngine(sampleRate,o.processorOptions.body);this.gain=.22;this.gainT=.22;this.perf=null;this.frames=0;this.sum=0;this.peak=0;this.late=0;this.lastT=0;this.fade=1;this.next=null;this.env=0;
    this.man={string:2,speed:0,force:0,beta:.1};
    this.port.onmessage=e=>{const m=e.data,E=this.eng;
      if(m.type==='bow'){Object.assign(this.man,m);if(!this.perf)E.bow(m)}
      else if(m.type==='finger'){if(!this.perf)E.finger(m.string,m.stop)}
      else if(m.type==='pluck'){if(!this.perf)E.pluck(m.string,m.force,m.beta)}
      else if(m.type==='play'){this.perf=new ViolinPerformer(m.piece);this.id=m.id}
      // 生徒の弾き方の再現。loop なら、間をあけて弓を返しながら繰り返す。tweak は鳴らしたまま圧・速さなどを替える
      else if(m.type==='stroke'){this.man.force=0;this.perf=new StudentStroke(m.p);this.perf.loop=!!m.loop;this.id=m.id}
      else if(m.type==='tweak'){if(this.perf&&this.perf.p)Object.assign(this.perf.p,m.p)}
      else if(m.type==='stop'){this.endPerf()}
      else if(m.type==='gain'){this.gainT=m.value}
      else if(m.type==='body'){this.next=ViolinEngine.prepare(m.body,sampleRate)}}}
  endPerf(){if(!this.perf)return;this.perf=null;this.eng.side(-1,0);this.eng.bow({speed:0,force:0});for(let i=0;i<4;i++)this.eng.finger(i,0);this.port.postMessage({type:'ended',id:this.id})}
  process(_,out){const L=out[0][0],R=out[0][1]||L,E=this.eng,n=L.length;
    for(let i=0;i<n;i++){
      if((i&31)===0&&this.perf){this.perf.tick(32/sampleRate,E);if(this.perf.done){if(this.perf.loop){const q=this.perf;this.perf=new StudentStroke(q.p);this.perf.loop=true;this.perf.dir=-q.dir;this.perf.pos=q.dir>0?.96:.04}else this.endPerf()}}
      // 材質の入れ替えは10ミリ秒の間に音を絞ってから
      if(this.next){this.fade-=1/(sampleRate*.01);if(this.fade<=0){this.fade=0;E.setBody(this.next);E.reset();this.next=null}}else if(this.fade<1)this.fade=Math.min(1,this.fade+1/(sampleRate*.02));
      this.gain+=(this.gainT-this.gain)*.0005;E.step();let l=E.outL*this.gain*this.fade,r=E.outR*this.gain*this.fade;
      // 上限を越えそうな時だけ、なめらかに抑える
      const a=Math.max(Math.abs(l),Math.abs(r));this.env=a>this.env?a:this.env+(a-this.env)*.0002;if(this.env>.8){const g=.8/this.env;l*=g;r*=g}
      L[i]=l;R[i]=r;this.sum+=l*l;if(a>this.peak)this.peak=a}
    if(E.snapReady){const s=E.snapReady;E.snapReady=null;this.port.postMessage({type:'snap',...s},[s.buf.buffer])}
    this.frames+=n;if(this.frames>=sampleRate/30){const p=this.perf;this.port.postMessage({type:'meter',rms:Math.sqrt(this.sum/this.frames),peak:this.peak,regime:E.regime(),string:E.sel,stop:E.s[E.sel].stop,speed:E.vb,force:E.N,beta:E.s[E.sel].bt||E.beta,theta:E.theta,slip:E.slipAvg,
        perf:p?{t:p.t,dur:p.dur,pos:p.pos,note:p.cur&&p.cur.m,stroke:!!p.p}:null});this.frames=0;this.sum=0;this.peak=0}
    return true}
}
registerProcessor('violin-body',ViolinNode);

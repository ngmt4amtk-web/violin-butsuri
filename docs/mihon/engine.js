/* 弓・弦・駒・胴をその場で解く計算の核。録音は使わない。単位は SI（m, s, kg, N, Pa）。
   参考にした公開の式:
   - 弦を両向きの進行波で解く方法: McIntyre, Schumacher & Woodhouse (1983); Smith (1986)
   - 定常すべりの摩擦 μ(v) と熱で決まる摩擦: Smith & Woodhouse (2000)
   - 胴はモード（固有の揺れ）の和。model/violin_fem.py の有限要素の結果を読む */
(function(){
const TUNE=globalThis.VTUNE=Object.assign({touchQ:350,touchH:.3,base:0.001259,tq:0.8818,nz:0.008094,ma:0.0134,mb:0.3304,mc:0.3636,tauH:0.0004141,zh:43.74,hT:0,wmm:10.03,wsh:0.5254,ztk:1.813,vb1:0.224,hfk:0.5442,it:3,wide:1},globalThis.VTUNE||{});
const STR=[ // 開放弦の高さ, 波の抵抗 Z(kg/s), ねじれの波の速さの比, ねじれの抵抗の比, 内部損失, 高い音の損失
  {n:'G',K:5,m:2,tc:[31.4,22.8,25.8,7.9,34.4],f:196.00,Z:.342,ct:4.2,zt:1.9,Q:420,hf:3.3e-10},
  {n:'D',K:6,m:1,tc:[11.0,7.0,17.1,25.6,17.2],f:293.66,Z:.224,ct:4.8,zt:2.2,Q:520,hf:2.7e-10},
  {n:'A',K:4,m:1,tc:[18.9,19.4,16.6,15.8,29.3],f:440.00,Z:.187,ct:5.4,zt:2.6,Q:620,hf:2.2e-10},
  {n:'E',K:3,m:1,tc:[14.8,17.9,23.6,52.8,43.2],f:659.26,Z:.173,ct:7.0,zt:3.5,Q:1100,hf:1.0e-10}];
const TCN=[0,2,4,7,12],tcAt=(t,stop)=>{const n=-12*Math.log2(1-stop);let i=0;while(i<3&&n>TCN[i+1])i++;return t[i]+(t[i+1]-t[i])*Math.min(1,Math.max(0,(n-TCN[i])/(TCN[i+1]-TCN[i])))};
const muSteady=v=>TUNE.ma*Math.exp(-v/.01)+TUNE.mb*Math.exp(-v/TUNE.vb1)+TUNE.mc;
// 定常すべりの θ=μ(v)v を逆に引き、μ を接点の熱 θ の関数にする
const TH_N=2048,TH_MAX=2.0,MU=new Float64Array(TH_N+2);
(()=>{let v=0;for(let i=0;i<MU.length;i++){const t=i/TH_N*TH_MAX;while(muSteady(v)*v<t)v+=2e-5;MU[i]=muSteady(v)}})();
const muTheta=t=>{const x=Math.min(TH_N,t*TH_N/TH_MAX),i=x|0;return MU[i]+(MU[i+1]-MU[i])*(x-i)};
class Line{constructor(n){let s=1;while(s<n)s<<=1;this.b=new Float64Array(s);this.m=s-1;this.p=0}
  push(v){this.p=(this.p+1)&this.m;this.b[this.p]=v}
  // 3次ラグランジュ補間。遅れ d>=1（直前に push した値が d=0）
  read(d){const i=d|0,f=d-i,b=this.b,m=this.m,p=this.p,a=b[(p-i+1)&m],c=b[(p-i)&m],e=b[(p-i-1)&m],g=b[(p-i-2)&m];
    return -f*(f-1)*(f-2)/6*a+(f+1)*(f-1)*(f-2)/2*c-(f+1)*f*(f-2)/2*e+(f+1)*f*(f-1)/6*g}
  at(d){const i=d|0,f=d-i,b=this.b,m=this.m,p=this.p;return b[(p-i)&m]*(1-f)+b[(p-i-1)&m]*f}
  clear(){this.b.fill(0)}}
class StringModel{
  constructor(d,fs){Object.assign(this,d);this.fs=fs;const n=Math.ceil(fs/d.f*1.2)+16;
    this.nut=new Line(n);this.toB=new Line(n);this.fromB=new Line(n);this.tn=new Line(n);this.tb=new Line(n);
    {const dx=650*d.f/fs*d.m;this.K=TUNE.wide?Math.max(1,Math.round(TUNE.wmm/dx)+1):1}this.h=(this.K-1)*this.m/2;this.rg=new Float64Array(this.K*this.m);this.lg=new Float64Array(this.K*this.m);this.ar=new Float64Array(this.K);this.al=new Float64Array(this.K);this.vk=new Float64Array(this.K);this.Fk=new Float64Array(this.K);this.Fl=new Float64Array(this.K);this.th=new Float64Array(this.K);this.wt=new Float64Array(this.K).fill(1/this.K);if(this.K>2){let z=0;for(let k=0;k<this.K;k++)z+=this.wt[k]=1-TUNE.wsh*Math.abs(2*k/(this.K-1)-1);for(let k=0;k<this.K;k++)this.wt[k]/=z}this.ip=0;this.Nj=0;
    this.stop=0;this.stopT=0;this.beta=.1;this.len=1;this.lpN=0;this.lpT1=0;this.lpT2=0;this.touch=0;this.touchT=0;this.vib=0;this.trim=0;
    this.vbr=0;this.F=0;this.force=0;this.energy=0;this.coef()}
  coef(){ // 押さえた指は弦を少し鈍らせる。touch=1 で指で止めた弦
    const f=this.f/(1-this.stop),T=this.fs/f,Q=1/(1/this.Q+this.touch/TUNE.touchQ),lossF=Math.PI/Q,f2=5000;
    // 1往復あたりの損失: 基音は Q、5kHz は曲げの損失（f^3）から決める
    const loss5=Math.PI*(f2/f)*(1/Q*.35+f2*f2*this.hf*TUNE.hfk*(1+TUNE.touchH*this.touch))+TUNE.base;
    const w=2*Math.PI*f2/this.fs,A=Math.exp(-2*loss5),c=Math.cos(w); // |H|^2=(1-p)^2/(1-2pc+p^2)=A
    const qa=1-A,qb=-2+2*A*c;this.p=A>.9999?0:(-qb-Math.sqrt(Math.max(0,qb*qb-4*qa*qa)))/(2*qa);
    this.g=Math.exp(-Math.min(lossF,.2)*.5);const ww=2*Math.PI*f/this.fs;
    this.pd=Math.atan2(this.p*Math.sin(ww),1-this.p*Math.cos(ww))/ww;this.T=T;this.trim=this.plk?0:-(tcAt(this.tc,this.stop)+9*Math.min(1,this.touch))*Math.LN2/1200}
  set(stop,beta){this.stopT=stop;this.betaT=beta}
}
class ViolinEngine{
  constructor(sr,body){this.sr=sr;this.OS=2;this.fs=sr*2;this.s=STR.map(d=>new StringModel(d,this.fs));
    this.sel=2;this.vb=0;this.vbT=0;this.N=0;this.NT=0;this.beta=.1;this.betaT=.1;this.theta=0;this.tauH=TUNE.tauH;this.tilt=0;this.sel2=-1;this.share=0;this.noise=TUNE.nz;this.seed=20261219;this.nz=0;this.nz2=0;
    this.slip=0;this.slipAvg=0;this.pl=null;this.outL=0;this.outR=0;this.n=0;this.sticking=true;this.releases=0;this.lastRel=0;this.epT=new Float64Array(512);this.epD=new Float64Array(512);this.epN=0;this.ph0=0;this.on0=0;this.jSel=2;this.contactF=0;this.drift=0;this.driftT=0;
    this.snap=null;this.snapReady=null;this.lastSnap=-1e9;this.resets=0;this.ring=0;const c=t=>1-Math.exp(-1/(this.fs*t));this.kB=c(.0095);this.kN=c(.0065);this.kP=c(.0174);this.kS=c(.0065);this.kTch=c(.0052);this.kSl=c(.0208);this.kNz=c(4.2e-5);this.kNz2=c(5.15e-4);this.kT=c(7.5e-6);this.ktD=(1-this.kT)/this.kT;this.kCool=1-c(.0208);this.setBody(body)}
  setBody(b){Object.assign(this,b.ready?b:ViolinEngine.prepare(b,this.sr));this.snap=this.snapReady=null}
  static prepare(b,sr){const t={ready:true,sr};ViolinEngine.prototype.fill.call(t,b);return t}
  fill(b){const n=b.f.length;this.K=n;const A=k=>new Float64Array(k);
    this.q=A(n);this.v=A(n);this.a11=A(n);this.a12=A(n);this.a21=A(n);this.a22=A(n);this.b1=A(n);this.b2=A(n);this.ph=b.phi.map(p=>Float64Array.from(p));
    this.LA=A(n);this.LB=A(n);this.RA=A(n);this.RB=A(n);this.Lq=A(n);this.Rq=A(n);this.LF=A(4);this.RF=A(4);const h=1/this.sr;
    for(let k=0;k<n;k++){const w=2*Math.PI*b.f[k],z=b.eta[k]/2,s=-z*w,wd=w*Math.sqrt(1-z*z),e=Math.exp(s*h),c=Math.cos(wd*h),S=Math.sin(wd*h)/wd;
      this.a11[k]=e*(c-s*S);this.a12[k]=e*S;this.a21[k]=-e*w*w*S;this.a22[k]=e*(c+s*S);this.b1[k]=(1-this.a11[k])/(w*w);this.b2[k]=this.a12[k];
      // 音圧 = A*速度 + B*加速度/ω。加速度 = φF - ηω v - ω²q
      for(const [P,X,Q,G] of [[b.pL,'LA','Lq','LF'],[b.pR,'RA','Rq','RF']]){const B=P[1][k];this[X][k]=P[0][k]-B*2*z;this[Q][k]=-B*w;for(let j=0;j<4;j++)this[G][j]+=B/w*b.phi[j][k]}}
    this.bx=Float64Array.from(b.bridgeX);this.vis=Int32Array.from(b.vis)}
  reset(){this.forget();this.snap=this.snapReady=null;for(const s of this.s){for(const l of [s.nut,s.toB,s.fromB,s.tn,s.tb])l.clear();s.lpN=s.lpT1=s.lpT2=s.vbr=s.F=0;for(const a of [s.rg,s.lg,s.Fk,s.Fl,s.th])a.fill(0)}this.q.fill(0);this.v.fill(0);this.theta=0}
  // bow: {string, speed m/s(+=ダウン), force N, beta}
  bow(o){if(o.string!==undefined)this.sel=o.string;if(o.speed!==undefined)this.vbT=o.speed;if(o.force!==undefined)this.NT=o.force;if(o.beta!==undefined)this.betaT=o.beta}
  finger(i,stop,touch){const s=this.s[i];s.stopT=Math.max(0,Math.min(.82,stop));s.touchT=touch===undefined?(stop>0?1:0):touch}
  // 2本の弦に同時に触れる弓。share は2本目にかかる圧の割合
  side(i,share){this.sel2=i===this.sel?-1:i;this.share=this.sel2<0?0:Math.max(0,Math.min(1,share))}
  pluck(i,force,beta){this.s[i].plk=1;this.s[i].coef();this.pl={i,F:force||1.2,beta:beta||.2,t:0,n:Math.round(this.fs*.009)}}
  step(){ // 1標本（sr）進める。弦は2倍の細かさ
    const fs=this.fs;
    for(let os=0;os<2;os++){
      this.vb+=(this.vbT-this.vb)*this.kB;this.N+=(this.NT-this.N)*this.kN;this.beta+=(this.betaT-this.beta)*this.kP;
      this.seed=(Math.imul(this.seed,1664525)+1013904223)|0;const w=this.seed/2147483648;this.nz+=this.kNz*(w-this.nz);this.nz2+=this.kNz2*(this.nz-this.nz2);
      for(let j=0;j<4;j++){const s=this.s[j];
        s.stop+=(s.stopT-s.stop)*this.kS;s.touch+=(s.touchT-s.touch)*this.kTch;if(((this.n+j*8)&31)===0&&os===0){if(s.plk&&!this.pl&&this.N>.02&&(j===this.sel||j===this.sel2))s.plk=0;s.coef()}
        const T=s.T,Td=T-s.pd+1+s.trim*T,on=j===this.sel,pl=this.pl&&this.pl.i===j?this.pl:null;
        const K=s.K,m=s.m,h=s.h,bt=Math.max(pl?pl.beta:on?this.beta:Math.min(.45,this.beta*(1-this.s[this.sel].stop)/(1-s.stop)),(h+2.02)*2/Td),d2=bt*Td/2,d1=(1-bt)*Td,e1=d1-2*h,e2=d2-h;
        // 弓の毛の両端へ戻ってくる波
        const rn=s.nut.read(e1-1);s.lpN+=(1-s.p)*(rn-s.lpN);const fromNut=-s.g*s.lpN,fromBr=s.fromB.read(e2-1)*s.g;
        const Tt=T/s.ct,t1=-TUNE.tq*s.tn.read(Math.max(1,(1-bt)*Tt-1-this.ktD)),t2=-TUNE.tq*s.tb.read(Math.max(1,bt*Tt-1-this.ktD));
        s.lpT1+=this.kT*(t1-s.lpT1);s.lpT2+=this.kT*(t2-s.lpT2);const tw=s.lpT1+s.lpT2,zt=s.Z*s.zt*TUNE.ztk,ht=.5/zt,hz=.5/s.Z,ar=s.ar,al=s.al,Fk=s.Fk,ip=s.ip;
        // 毛の中の各点へ来る波。右（駒の側）へ進む ar、左（指の側）へ進む al
        ar[0]=fromNut;al[K-1]=fromBr;for(let k=1;k<K;k++){ar[k]=s.rg[(k-1)*m+ip];al[k-1]=s.lg[k*m+ip]}
        let S=0;const Nj=on?this.N*(1-this.share):j===this.sel2?this.N*this.share:0;
        if(pl){const u=pl.t/pl.n,F=u<1?pl.F*Math.min(1,u*1.6)*(u<.92?1:(1-u)/.08):0;if(++pl.t>pl.n+2)this.pl=null;for(let k=0;k<K;k++)S+=Fk[k]=F/K}
        else if(Nj>1e-4){
          const Yh=K/(2*TUNE.zh),Y=hz+ht+Yh,rough=1+this.noise*(this.nz-this.nz2)*3,wt=s.wt,th=s.th,Fl=s.Fl,kh=TUNE.hT>0?1/(TUNE.hT*fs):0;for(let k=0;k<K;k++)S+=Fk[k];
          for(let it=0;it<TUNE.it;it++)for(let k=0;k<K;k++){const o=S-Fk[k],lim=muTheta(th[k])*rough*Nj*wt[k];let F=(this.vb+Fl[k]*Yh-ar[k]-al[k]-tw-o*ht)/Y;F=F>lim?lim:F<-lim?-lim:F;Fk[k]=F;S=o+F}
          let ns=0,sm=0;for(let k=0;k<K;k++){const mu=muTheta(th[k])*rough,lim=mu*Nj*wt[k];let sl=0;if(Math.abs(Fk[k])>=lim*.999999){sl=Math.abs(this.vb+Fl[k]*Yh-ar[k]-al[k]-tw-S*ht-Fk[k]*(hz+Yh));ns+=wt[k];sm+=sl*wt[k]}
            th[k]+=(mu*sl-th[k])/(this.tauH*fs);if(th[k]<0)th[k]=0;Fl[k]+=(Fk[k]-Fl[k])*kh}
          if(on){const kc=K>>1,rel=Math.abs(this.vb-ar[kc]-al[kc]-tw-Fk[kc]*hz-S*ht),slip=rel>1.7*Math.abs(this.vb),sl=ns>.5?sm:0;this.part=ns;
            if(slip&&this.sticking){this.releases++;this.epN++;this.epT[this.epN&511]=this.ph0+os/T;this.epD[this.epN&511]=0;if(this.snap===null&&this.n-this.lastSnap>=this.sr*.06)this.startSnap()}
            if(slip)this.epD[this.epN&511]+=rel;this.sticking=!slip;this.slip=sl;this.slipAvg+=(ns-this.slipAvg)*this.kSl;this.contactF=S;this.theta=th[K>>1]}}
        else{Fk.fill(0);s.Fl.fill(0);for(let k=0;k<K;k++)s.th[k]*=this.kCool;if(on){this.slip=0;this.contactF=0;this.sticking=true;this.theta=0}}
        const dt=S*ht;for(let k=0;k<K;k++){s.vk[k]=ar[k]+al[k]+Fk[k]*hz;s.rg[k*m+ip]=ar[k]+Fk[k]*hz;s.lg[k*m+ip]=al[k]+Fk[k]*hz}
        s.nut.push(al[0]+Fk[0]*hz);s.toB.push(ar[K-1]+Fk[K-1]*hz);s.tn.push(s.lpT2+dt);s.tb.push(s.lpT1+dt);s.ip=(ip+1)%m;
        // 駒: 弦が押す力と駒の速度
        const vi=s.toB.read(Math.max(1,e2-1));const Fb=s.Z*(2*vi-s.vbr);s.F+=.5*Fb;s.fromB.push(s.vbr-vi);const kc=K>>1;s.d1=d1;s.d2=d2;s.e1=e1;s.e2=e2;s.bt=bt;s.vs=ar[kc]+al[kc]+tw+Fk[kc]*hz+S*ht;
      }
    }
    // 胴: 4本の弦の力を受けて全部のモードを進める
    const S=this.s,F0=S[0].F,F1=S[1].F,F2=S[2].F,F3=S[3].F,[p0,p1,p2,p3]=this.ph,{q,v,a11,a12,a21,a22,b1,b2,LA,RA,Lq,Rq}=this,K=this.K;
    let v0=0,v1=0,v2=0,v3=0,L=0,R=0;
    for(let k=0;k<K;k++){const f=p0[k]*F0+p1[k]*F1+p2[k]*F2+p3[k]*F3,qq=q[k],vv=v[k],nq=a11[k]*qq+a12[k]*vv+b1[k]*f,nv=a21[k]*qq+a22[k]*vv+b2[k]*f;
      q[k]=nq;v[k]=nv;v0+=p0[k]*nv;v1+=p1[k]*nv;v2+=p2[k]*nv;v3+=p3[k]*nv;L+=LA[k]*nv+Lq[k]*nq;R+=RA[k]*nv+Rq[k]*nq}
    S[0].vbr=v0;S[1].vbr=v1;S[2].vbr=v2;S[3].vbr=v3;S[0].F=S[1].F=S[2].F=S[3].F=0;
    this.outL=L+this.LF[0]*F0+this.LF[1]*F1+this.LF[2]*F2+this.LF[3]*F3;this.outR=R+this.RF[0]*F0+this.RF[1]*F1+this.RF[2]*F2+this.RF[3]*F3;
    this.bridgeF=[F0,F1,F2,F3][this.sel];this.n++;this.ph0+=2/this.s[this.sel].T;if(this.sel!==this.jSel||this.N<.02||Math.abs(this.vb)<.004){this.jSel=this.sel;this.forget()}if(this.snap&&this.snap.sel!==this.sel)this.snap=null;if(this.snap)this.snapStep();else if(this.n-this.lastSnap>this.sr*.12){const z=this.s[this.sel];this.ring+=.01*(Math.abs(z.vs)-this.ring);if(this.ring>2e-4)this.startSnap()}
    if(!(Math.abs(this.outL)<1e4&&Math.abs(this.outR)<1e4)){this.resets++;this.reset();this.outL=this.outR=0}
  }
  // --- 画面へ渡す記録: 弦がすべり始めた時から1周期を PH 枚に切って写す
  startSnap(){const s=this.s[this.sel];this.snap={t0:this.n,T:s.T/2,i:0,sel:this.sel,stop:s.stop,quiet:this.N<.02}}
  wave(M,out,o){ // 指から駒までの弦の速度を、弓から出た波の記録だけから組み立てて M 点で返す
    const s=this.s[this.sel],{d1,d2,e1,e2,h,m,K}=s,all=d1/2+d2,c=d1/2;for(let i=0;i<M;i++){const x=i/(M-1)*all;let a;
      if(x<=c-h){const y=c-h-x;a=s.nut.at(y)-s.g*s.nut.at(e1-y)}
      else if(x>=c+h){const y=x-c-h;a=s.toB.at(y)+s.fromB.at(Math.max(0,e2-y))}
      else{const z=(x-c+h)/m,k=Math.min(K-2,z|0),f=z-k;a=s.vk[k]*(1-f)+s.vk[k+1]*f}out[o+i]=a}}
  snapStep(){const c=this.snap,PH=32,M=72,KV=this.vis.length;if(!c.buf){c.buf=new Float32Array(PH*(M+KV+4));c.vel=new Float64Array(M);c.dis=new Float64Array(M);c.avg=new Float64Array(M)}
    const el=this.n-c.t0;this.wave(M,c.vel,0);const h=1/this.sr;for(let i=0;i<M;i++)c.dis[i]+=c.vel[i]*h;
    while(c.i<PH&&el>=c.i*c.T/PH){const o=c.i*(M+KV+4);for(let i=0;i<M;i++){c.buf[o+i]=c.dis[i];c.avg[i]+=c.dis[i]/PH}
      for(let k=0;k<KV;k++)c.buf[o+M+k]=this.q[this.vis[k]];let bx=0;for(let k=0;k<this.K;k++)bx+=this.bx[k]*this.q[k];
      c.buf[o+M+KV]=bx;c.buf[o+M+KV+1]=this.contactF;c.buf[o+M+KV+2]=this.sticking?0:this.slip;c.buf[o+M+KV+3]=this.theta;c.i++}
    if(c.i>=PH){ // 弓の平均の引きずり分を除き、速度の積分の任意定数（時間平均の形）を0にそろえる
      const S=M+KV+4,last=new Float64Array(M);for(let i=0;i<M;i++)last[i]=c.dis[i];for(let p=0;p<PH;p++)for(let i=0;i<M;i++)c.buf[p*S+i]-=c.avg[i]+last[i]*(p/PH-.5+.5/PH);
      this.snapReady={PH,M,KV,buf:c.buf,period:c.T/this.sr,string:c.sel,stop:c.stop,beta:this.s[c.sel].bt,quiet:c.quiet};this.snap=null;this.lastSnap=this.n}}
  // 今の鳴り方。すべりの1回ごとに「いつ・どれだけ」を見て決める。
  //   helmholtz 1周期に大きなすべりが1回 / flat 同じだが周期が伸びて音が低い（圧が強い）
  //   surface   1周期に何度もすべるか、滑りっぱなし（圧が足りない）
  //   raucous   すべりの間隔が乱れる、まばら（圧が強すぎる） / stuck すべらない
  // 時刻は「何周期進んだか」で数えるので、指を滑らせても間隔は1周期のまま
  forget(){this.on0=this.ph0;this.slipAvg=0}
  regime(){if(this.N<.02||Math.abs(this.vb)<.004)return 'idle';
    const n=this.ph0,t=[],d=[],i0=Math.max(1,this.epN-510);let mx=0,last=0;
    for(let i=i0;i<=this.epN;i++){const a=this.epT[i&511],z=this.epD[i&511];if(n-a>14||a<this.on0)continue;
      // すぐ続けてのすべり直しは1回にまとめる（まとめるのは0.3周期まで）
      if(t.length&&a-last<.05&&a-t[t.length-1]<.3)d[d.length-1]+=z;else{t.push(a);d.push(z)}last=a}
    if(n-this.on0<14||(i0>1&&n-this.epT[i0&511]<14))return 'start';
    for(const z of d)mx=Math.max(mx,z);const g=t.filter((_,i)=>d[i]>mx*.2);
    if(g.length<4)return this.slipAvg>.6?'surface':g.length?'raucous':'stuck';
    // 1周期あとにも同じすべりがあるか（繰り返しているか）と、その周期の長さ
    let hit=0,all=0,sum=0;for(const a of g){if(a+1.12>n)continue;all++;let best=1,w=0;for(const b of g){const x=b-a-1;if(Math.abs(x)<Math.abs(best)){best=x;w=x}}if(Math.abs(best)<.1){hit++;sum+=w}}
    const per=g.length/(g[g.length-1]-g[0]+1),rep=all?hit/all:0,late=hit?sum/hit:0;
    const many=this.N*this.s[this.sel].bt>2.2*this.s[this.sel].Z*Math.abs(this.vb)?'raucous':'surface';
    if(rep>=.7)return per>1.35?many:late>.035?'flat':'helmholtz';
    return per>1.35?many:'raucous'}
}
globalThis.ViolinEngine=ViolinEngine;globalThis.VIOLIN_STRINGS=STR;
})();

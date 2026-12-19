/* 鳴る範囲の地図（data/playable.json。engine.js を条件ごとに鳴らして作った表）から、
   「圧・速さ・駒からの距離のどれを、どこへ動かせば鳴るか」を出す。画面とは独立。
   表の形: {stops:[..], betas:[..], speeds:[m/秒..], lo:[弦][stop][beta][speed], hi:同じ}（N。鳴る圧が無い所は null） */
const L=Math.log, clamp=(v,a,b)=>Math.max(a,Math.min(b,v))
const spot=(xs,x,f=v=>v)=>{let i=0;while(i<xs.length-2&&x>xs[i+1])i++;return [i,clamp((f(x)-f(xs[i]))/(f(xs[i+1])-f(xs[i])),0,1)]}
export const MM=325 // 弦の長さ（mm）。beta は押さえた残りの長さに対する割合
export const toMm=(beta,stop)=>beta*MM*(1-stop)
export const toBeta=(mm,stop)=>mm/(MM*(1-stop))
export const toGram=n=>n*1000/9.80665
export function makeCoach(T){
  // 鳴る圧の下限と上限（N）。範囲が無ければ null
  function range(string,stop,beta,speed){
    const [a,u]=spot(T.stops,stop),[b,v]=spot(T.betas,beta,L),[c,w]=spot(T.speeds,Math.max(Math.abs(speed),T.speeds[0]),L)
    let lo=0,hi=0,sum=0
    for(const [i,p] of [[a,1-u],[a+1,u]])for(const [j,q] of [[b,1-v],[b+1,v]])for(const [k,r] of [[c,1-w],[c+1,w]]){
      const l=T.lo[string][i][j][k],h=T.hi[string][i][j][k],g=p*q*r
      if(l===null||g<=0)continue
      lo+=g*L(l);hi+=g*L(h);sum+=g
    }
    return sum<.5?null:[Math.exp(lo/sum),Math.exp(hi/sum)]
  }
  // 鳴る幅の中の置き場所。0=下限, 1=上限。外では圧が4倍ずれるごとに1動く（-.5 は下限の半分、1.5 は上限の2倍）
  const place=s=>{const r=range(s.string,s.stop,s.beta,s.speed),F=s.force;if(!r||!(F>0))return null
    return F<r[0]?L(F/r[0])/L(4):F>r[1]?1+L(F/r[1])/L(4):L(F/r[0])/L(r[1]/r[0])}
  const forceAt=(s,at)=>{const r=range(s.string,s.stop,s.beta,s.speed);return r?at<0?r[0]*4**at:at>1?r[1]*4**(at-1):r[0]*(r[1]/r[0])**at:null}
  // ほかの2つをそのままにして、1つだけ動かした時に鳴る区間の一覧。[[始,終]..]（端から EDGE 内側を「鳴る」とみなす）
  const EDGE=.08
  function zone(s,key,min,max,n=90){
    const out=[];let a=null,last
    for(let i=0;i<=n;i++){const x=min*(max/min)**(i/n),p=place({...s,[key]:x}),ok=p!==null&&p>=EDGE&&p<=1-EDGE
      if(ok&&a===null)a=x
      if(!ok&&a!==null){out.push([a,last]);a=null}
      last=x}
    if(a!==null)out.push([a,last])
    return out
  }
  const LIMITS={force:[.03,6],speed:[.04,1.2],beta:[.035,.22]}
  /* 診断。{side:'ok'|'weak'|'strong'|'none', at, moves:[{key,to,ratio}]} moves は動かす割合の小さい順 */
  function advise(s){
    const at=place(s);if(at===null)return {side:'none',at,moves:[]}
    const side=at<0?'weak':at>1?'strong':'ok',moves=[]
    if(side!=='ok')for(const key of ['force','speed','beta']){
      const [min,max]=LIMITS[key];let best=null
      for(const [a,b] of zone(s,key,min,max)){
        // 区間の端ではなく、少し中へ入った所を勧める
        const to=s[key]<a?a*(b/a)**.25:b*(a/b)**.25,cost=Math.abs(L(to/s[key]))
        if(!best||cost<best.cost)best={key,to,ratio:to/s[key],cost}
      }
      if(best)moves.push(best)
    }
    return {side,at,moves:moves.sort((a,b)=>a.cost-b.cost)}
  }
  return {range,place,forceAt,zone,advise,LIMITS}
}
/* 症状の定義（student.js の STUDENT_CASES）と、選んだ弦・指から、弓1回分の設定を作る。fix を渡すと、それだけを直した設定 */
export function strokeOf(coach,c,string,stop,fix){
  const b=c.base,s={string,stop,beta:b.beta,speed:b.speed},p={...b,...s,force:0,side:string===3?2:string+1}
  // at が表の時は [弦][0=開放, 1=指で押さえた]。かすれて聞こえる圧は弦で違う
  p.force=coach.forceAt(s,Array.isArray(b.at)?b.at[string][stop>0?1:0]:b.at)
  if(fix){
    if(fix.k==='force')p.force=coach.forceAt(s,fix.at)
    else if(fix.to!==undefined)p[fix.k]=fix.to
    else{const m=coach.advise({...s,force:p.force}).moves.find(m=>m.key===fix.k);if(!m)return null;p[fix.k]=m.to}
  }
  delete p.at
  return p
}

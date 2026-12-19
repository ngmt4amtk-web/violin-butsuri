/* 部屋の響き: 直方体の小さなホールの反射を、鏡像の音源で数えて作る（計算）。反射の多い後ろの部分だけは乱れで近似 */
export function roomIR(ctx,kind){
  if(kind==='none')return null;const sr=ctx.sampleRate,P=kind==='hall'?{L:[26,15,11],a:.17,T:1.9,wet:1.15}:{L:[8.5,6.2,3.6],a:.3,T:.55,wet:.75};
  const n=Math.ceil(sr*P.T*1.05),buf=ctx.createBuffer(2,n,sr),S=[P.L[0]*.28,P.L[1]*.46,1.5],Rr=[P.L[0]*(kind==='hall'?.55:.62),P.L[1]*.54,1.3],c=343,ref=1;
  for(let ch=0;ch<2;ch++){const d=buf.getChannelData(ch),ear=[Rr[0],Rr[1]+(ch?.12:-.12),Rr[2]],O=7;let seed=11+ch*97;const rnd=()=>{seed=seed*16807%2147483647;return seed/2147483647*2-1};
    for(let x=-O;x<=O;x++)for(let y=-O;y<=O;y++)for(let z=-O;z<=O;z++){const k=Math.abs(x)+Math.abs(y)+Math.abs(z);if(!k||k>9)continue;
      const im=[x,y,z].map((m,i)=>m%2?m*P.L[i]+P.L[i]-S[i]:m*P.L[i]+S[i]),r=Math.hypot(im[0]-ear[0],im[1]-ear[1],im[2]-ear[2]),t=r/c*sr,i=t|0,f=t-i;if(i+1>=n)continue;const g=ref/r*Math.pow(1-P.a,k/2)*(k%2&&z%2?.9:1);d[i]+=g*(1-f);d[i+1]+=g*f}
    // 高い音ほど空気と壁で早く消える。後ろの密な響き
    const q=f=>1-Math.exp(-f/sr),a1=q(20678),a2=q(4002),nrm=Math.sqrt(48000/sr);let lo=0,l2=0;const t0=P.T*.06*sr;for(let i=0;i<n;i++){const t=i/sr,w=rnd();lo+=a1*(w-lo);l2+=a2*(w-l2);const on=Math.min(1,Math.max(0,(i-t0)/(t0+1)));d[i]+=on*nrm*(kind==='hall'?.0105:.02)*(l2*2.4*Math.exp(-6.9*t/P.T)+(lo-l2)*1.1*Math.exp(-6.9*t/(P.T*.6)))}
    let lp=0;for(let i=0;i<n;i++){const a=Math.exp(-2*Math.PI*(9000*Math.exp(-i/sr*3.2/P.T*.9)+1800)/sr);lp=d[i]*(1-a)+lp*a;d[i]=lp*P.wet}}
  return buf}

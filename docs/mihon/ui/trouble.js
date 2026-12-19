import { strokeOf, toGram, toMm, toBeta } from '../coach.js'

const extras = {
  attack:'出だしの乱れの強さ', drift:'弓が流れる幅', shake:'震えの強さ',
  share:'となりの弦にかかる割合', fade:'弓先で圧が抜ける強さ', light:'指の押さえの浅さ'
}
const round = (n, digits=0) => Number(n.toFixed(digits))
const grams = n => round(toGram(n),toGram(n)<10?1:0)
const valid = s => s && ['force','speed','beta'].every(k=>Number.isFinite(s[k])&&s[k]>0)

// DOM に依存しない診断文。検証も画面と同じ関数を使う。
export function diagnosis(coach, c, s) {
  const advice=coach.advise(s)
  if(advice.side==='none')return 'この弾き方で鳴る圧はありません。駒からの距離か速さを変えてください'
  if(advice.side==='ok') {
    const cause=Object.keys(extras).find(k=>{
      if(!c.base[k])return false
      const fixed=c.fix.find(f=>f.k===k)?.to
      return typeof s[k]==='object'
        ? Object.keys(s[k]).some(p=>s[k][p]!==fixed?.[p])
        : !!s[k]
    })
    if(cause)return c.fix.find(f=>f.k===cause).say
    if(!Object.keys(extras).some(k=>c.base[k]) && coach.place(s)>.85)return c.fix[0].say
    return '圧・速さ・駒からの距離は鳴る範囲です'
  }
  const moves=advice.moves.slice(0,2).map(m=>{
    if(m.key==='force')return `圧を ${grams(m.to)}g ${m.ratio>1?'まで足す':'まで抜く'}`
    if(m.key==='speed')return `弓を ${round(m.to*100)}cm/秒${m.ratio>1?'まで速くする':'まで遅くする'}`
    return `弓を ${Math.max(1,round(Math.abs(toMm(m.to,s.stop)-toMm(s.beta,s.stop))))}mm ${m.ratio>1?'駒から離す':'駒へ寄せる'}`
  })
  return (advice.side==='weak'?'圧が足りない。':'圧が強すぎる。')+
    (moves.length?moves.join('か、'):'駒からの距離か速さを変えてください')
}

export function createTrouble({send, ready, getCoach, prepare, restore, getSelection, setSelection, dismiss}) {
  const $=id=>document.getElementById(id)
  const panel=$('troublePanel'), picker=$('troublePicker')
  let coach, current, bad, fixed=false, fixIndex=0, playing=false, serial=0
  let sliders=[], extra
  const button=(label, action)=>{
    const b=document.createElement('button');b.type='button';b.textContent=label;b.onclick=action;return b
  }
  const pressed=(b,on)=>b.setAttribute('aria-pressed',String(on))
  function corrected(index=fixIndex) {
    // Rebase the case on the teacher's edits, so comparison changes only the chosen fix.
    const at=coach.place(bad)
    if(at===null)return null
    return strokeOf(coach,{...current,base:{...bad,at}},bad.string,bad.stop,current.fix[index])
  }
  const sounding=()=>fixed?corrected():bad
  function transmit(restart=false) {
    const s=sounding()
    if(!valid(s)){playing=false;send({type:'stop'});return}
    if(playing)send(restart?{type:'stroke',p:s,loop:true,id:`trouble-${++serial}`}:{type:'tweak',p:s})
  }
  function close() {
    if(picker.open)picker.close()
    if(!current)return
    send({type:'stop'});playing=false;current=null
    panel.hidden=true;$('console').classList.remove('trouble-mode')
    document.body.classList.remove('trouble-open')
    restore()
  }
  function makeSlider(key,label,min,max,log=false) {
    const wrap=document.createElement('label');wrap.className='trouble-slider'
    const title=document.createElement('span');title.textContent=label
    const value=document.createElement('output');title.append(value)
    const rail=document.createElement('span');rail.className='trouble-rail'
    const bands=document.createElement('span');bands.className='trouble-bands';bands.setAttribute('aria-hidden','true')
    const input=document.createElement('input');input.type='range';input.min=0;input.max=1000;input.step=1
    input.setAttribute('aria-label',label)
    rail.append(bands,input);wrap.append(title,rail)
    const fraction=v=>log?Math.log(v/min)/Math.log(max/min):(v-min)/(max-min)
    const actual=v=>log?min*(max/min)**v:min+(max-min)*v
    input.oninput=()=>{
      const s=sounding();if(!s)return
      // Editing the corrected sound starts a new comparison from that audible state.
      bad={...s,[key]:actual(+input.value/1000)};fixed=false
      transmit();render()
    }
    return {key,wrap,value,input,bands,fraction,min,max}
  }
  function buildSliders() {
    const limits=coach.LIMITS
    sliders=[makeSlider('force','圧',Math.min(.001,bad.force),Math.max(6,bad.force),true),
      makeSlider('speed','弓の速さ',...limits.speed),makeSlider('beta','駒からの距離',...limits.beta)]
    $('troubleSliders').replaceChildren(...sliders.map(s=>s.wrap))
    $('troubleExtra').replaceChildren();extra=null
    const key=Object.keys(extras).find(k=>current.base[k]!==undefined)
    if(!key)return
    const label=document.createElement('label');label.className='trouble-slider'
    const title=document.createElement('span');title.textContent=extras[key]
    const value=document.createElement('output');title.append(value)
    const input=document.createElement('input');input.type='range';input.min=0
    input.max=key==='drift'?.16:key==='share'?.5:1;input.step=key==='light'?1:.01
    input.setAttribute('aria-label',extras[key])
    label.append(title,input);$('troubleExtra').append(label)
    extra={key,input,value}
    input.oninput=()=>{
      const s=sounding();if(!s)return
      const v=+input.value;bad={...s};fixed=false
      if(key==='attack') {
        const a=current.fix.find(f=>f.k===key).to,b=current.base.attack
        bad.attack=Object.fromEntries(Object.keys(b).map(k=>[k,a[k]+(b[k]-a[k])*v]))
      }else if(key==='shake')bad.shake={...s.shake,depth:v}
      else bad[key]=v
      transmit();render()
    }
  }
  function render() {
    const s=sounding()||bad
    pressed($('troubleBad'),!fixed);pressed($('troubleFixed'),fixed)
    $('troubleFixed').disabled=!valid(corrected())
    $('troublePlay').textContent=playing?'止める':'鳴らす'
    $('troublePlay').disabled=!valid(s)
    Array.from($('troubleFixes').children).forEach((b,i)=>{
      pressed(b,fixed&&i===fixIndex);b.disabled=!valid(corrected(i))
    })
    for(const slider of sliders) {
      const {key,input,value,bands,fraction,min,max}=slider
      input.value=1000*fraction(s[key])
      const text=key==='force'?`${grams(s.force)} g`:key==='speed'?`${round(s.speed*100)} cm/秒`:`${round(toMm(s.beta,s.stop),1)} mm`
      value.textContent=text;input.setAttribute('aria-valuetext',text)
      bands.replaceChildren(...coach.zone(s,key,min,max).map(([a,b])=>{
        const band=document.createElement('i');band.style.left=`${fraction(a)*100}%`
        band.style.width=`${Math.max(.3,(fraction(b)-fraction(a))*100)}%`;return band
      }))
    }
    $('troubleAdvice').textContent=diagnosis(coach,current,s)
    if(extra) {
      const {key,input,value}=extra
      let v=s[key]
      if(key==='shake')v=s.shake.depth
      if(key==='attack') {
        const a=current.fix.find(f=>f.k===key).to.force
        v=(s.attack.force-a)/(current.base.attack.force-a)
      }
      input.value=v
      value.textContent=key==='drift'?`${round(toMm(v,s.stop),1)} mm`:`${round(v*100)} %`
      input.setAttribute('aria-valuetext',value.textContent)
    }
    Array.from($('troubleStrings').children).forEach((b,i)=>pressed(b,s.string===3-i))
    Array.from($('troubleFingers').children).forEach((b,i)=>{
      pressed(b,Math.abs(s.stop-(1-2**(-[0,2,4,5,7][i]/12)))<1e-6)
      b.disabled=!i&&!!current.base.light // 開放弦では指の押さえを試せない
    })
  }
  // 材質を替えると鳴る範囲も変わる。弾き方は同じまま、帯と言葉だけ作り直す
  function refresh() {
    coach=getCoach()
    if(current){transmit();render()}
  }
  function choose(c) {
    close();coach=getCoach();prepare();dismiss()
    current=c;fixIndex=0;fixed=false
    const picked=getSelection(),string=picked.string,stop=c.base.light&&picked.stop<.05?1-2**(-4/12):picked.stop // 開放弦では指の押さえを試せない
    setSelection(string,stop);bad=strokeOf(coach,c,string,stop)
    $('troubleName').textContent=c.name;$('troubleWhy').textContent=c.why
    $('troubleFixes').replaceChildren(...(c.fix.length>1?c.fix.map((f,i)=>button(f.say,()=>{
      fixIndex=i;fixed=true;transmit();render()
    })):[]))
    buildSliders();panel.hidden=false;$('console').classList.add('trouble-mode')
    document.body.classList.add('trouble-open')
    playing=true;transmit(true);render()
    $('troubleBad').focus({preventScroll:true})
  }
  function note(string,stop) {
    const fresh=strokeOf(coach,current,string,stop)
    // Preserve the pressure's relative position and all other teacher adjustments.
    const at=coach.place(bad)
    fresh.beta=toBeta(toMm(bad.beta,bad.stop),stop)
    fresh.beta=Math.max(coach.LIMITS.beta[0],Math.min(coach.LIMITS.beta[1],fresh.beta))
    fresh.speed=bad.speed
    for(const k of Object.keys(extras))if(bad[k]!==undefined)fresh[k]=bad[k]
    // 移った先に鳴る範囲が無い時は、今の圧のまま移る
    fresh.force=(at===null?null:coach.forceAt(fresh,at))??bad.force
    bad=fresh;setSelection(string,stop);transmit(true);render()
  }
  for(let i=3;i>=0;i--)$('troubleStrings').append(button(['G','D','A','E'][i],()=>note(i,bad.stop)))
  for(const [i,n] of [0,2,4,5,7].entries())$('troubleFingers').append(button(i?String(i):'開放',()=>note(bad.string,1-2**(-n/12))))
  $('troubleBad').onclick=()=>{fixed=false;transmit();render()}
  $('troubleFixed').onclick=()=>{fixed=true;transmit();render()}
  $('troublePlay').onclick=()=>{playing=!playing;if(playing)transmit(true);else send({type:'stop'});render()}
  $('troubleClose').onclick=()=>{close();$('trouble').focus()}
  $('troublePickerClose').onclick=()=>picker.close()
  $('trouble').onclick=()=>{dismiss();picker.showModal()}
  panel.addEventListener('keydown',e=>{
    if(e.code==='Escape'){close();$('trouble').focus()}
    if(e.code!=='KeyP')e.stopPropagation()
  })
  // A missing or malformed replacement table must leave no entrance behind.
  ready.then(()=>{
    const c=getCoach(),cases=Object.values(globalThis.STUDENT_CASES)
    for(const s of [0,1,2,3])for(const stop of [0,1-2**(-5/12)])for(const item of cases) {
      const p=strokeOf(c,item,s,stop);diagnosis(c,item,p)
    }
    coach=c
    $('troubleCases').replaceChildren(...cases.map(c=>{
      const b=button(c.name,()=>choose(c)),sub=document.createElement('small');sub.textContent=c.sub;b.append(sub);return b
    }))
    $('trouble').hidden=false
  }).catch(()=>{})
  return {close,refresh,get active(){return !!current},get picking(){return picker.open}}
}

/* 生徒に多い「うまくいかない音」を、弓と指の動きだけで作る。音はすべて engine.js の計算から出る。録音は使わない。
   値の単位: speed m/秒, force N, beta 駒からの位置（弦の長さに対する割合）, stop 指の位置。
   mult は「鳴る圧の幅（下限〜上限）」に対する圧の置き場所。0=下限, 1=上限。coach.js の地図から力に直す。 */
(function(){
const TAU=2*Math.PI;
// base: その症状の弾き方 / fix: 1つだけ変えて直す案（先頭が第一候補）。どれも試験で鳴り方を確かめる
const CASES={
  kasure:{name:'かすれる',sub:'スースーいう',base:{speed:.45,beta:.16,at:[[-.75,-.8],[-.85,-.72],[-.45,-.42],[-.52,-.32]]},
    fix:[{k:'force',at:.4,say:'圧を足す'},{k:'speed',say:'弓をゆっくりにする'}],
    why:'弓の毛が弦をつかみきれず、1回の揺れの間に何度もすべっています。'},
  tsubure:{name:'つぶれる',sub:'ガリガリいう',base:{speed:.12,beta:.11,at:1.35},
    fix:[{k:'speed',say:'弓を速くする'},{k:'force',at:.5,say:'圧を抜く'}],
    why:'弓の毛が弦をつかみすぎて、決まった間隔で離せていません。'},
  sagaru:{name:'強く弾くと音が下がる',sub:'低くぶら下がる',base:{speed:.2,beta:.15,at:.93},
    fix:[{k:'force',at:.4,say:'圧を抜く'},{k:'beta',to:.08,say:'駒へ寄せる'}],
    why:'圧が上限に近く、弦が離れるのが毎回少しずつ遅れています。'},
  deShippai:{name:'出だしがガッと鳴る',sub:'頭に雑音',base:{speed:.25,beta:.11,at:.4,attack:{force:2.6,hold:.11,rise:.16,lead:.05}},
    fix:[{k:'attack',to:{force:1.15,hold:.04,rise:.03,lead:.04},say:'つかんだら、すぐ圧を抜いて弓を出す'}],
    why:'弓が動き出す前の圧が強く、最初の何回かの揺れで弦が離れるのが遅れています。'},
  deSuberi:{name:'出だしがすべる',sub:'音になるのが遅い',base:{speed:.4,beta:.11,at:.3,attack:{force:.12,hold:.12,rise:.004,lead:0}},
    fix:[{k:'attack',to:{force:1.15,hold:.04,rise:.03,lead:.04},say:'弦に圧を置いてから動かす'}],
    why:'弦に重みが乗る前に弓が動き、つかめないまま始まっています。'},
  nagareru:{name:'弓が斜めに流れる',sub:'途中で音がやせる',base:{speed:.3,beta:.1,at:.45,drift:.12},
    fix:[{k:'drift',to:0,say:'駒からの距離を保つ'}],
    why:'弓先へ行くほど指板の側へ流れ、同じ圧でも弦のつかみ方が変わっています。'},
  furue:{name:'弓が震える',sub:'音が細かく揺れる',base:{speed:.2,beta:.1,at:.16,shake:{depth:1,hz:7}},
    fix:[{k:'shake',to:{depth:0,hz:7},say:'圧を一定にする'}],
    why:'圧が1秒に7回ほど抜けたり入ったりして、そのたびにつかみ方が変わっています。'},
  tonari:{name:'となりの弦に触る',sub:'にごる・二重に鳴る',base:{speed:.3,beta:.11,at:.45,share:.35},
    fix:[{k:'share',to:0,say:'ひじの高さを変え、1本だけに当てる'}],
    why:'弓の角度が2本の弦の間にあり、圧が分かれています。'},
  saki:{name:'弓先でやせる',sub:'だんだん小さくなる',base:{speed:.3,beta:.11,at:.2,fade:.95},
    fix:[{k:'fade',to:0,say:'弓先へ行くほど圧を足す'}],
    why:'弓先は手から遠く、同じ力のつもりでも弦にかかる圧が減っています。'},
  yubi:{name:'指の押さえが浅い',sub:'こもる・かすれる',base:{speed:.3,beta:.11,at:.4,light:1},
    fix:[{k:'light',to:0,say:'弦が指板に付くまで押さえる'}],
    why:'指の腹が弦の揺れを吸い取り、高い成分が残りません。'}
};
// 設定 p の弾き方を1つの弓で演じる。u 秒目の弓と指を engine に渡す
class StudentStroke{
  constructor(p){this.p=p;this.t=0;this.pos=.04;this.dir=1;this.done=false;this.cur=null;this.dur=p.dur||1.9;this.way=0}
  tick(dt,e){this.t+=dt;const p=this.p,u=this.t-.03;
    // 弓の残りが無くなる前に、減速してこの弓を終える
    if(this.way>.56&&this.dur>u+.06)this.dur=u+.06;const D=this.dur;if(u>D+.7){this.done=true}
    const a=p.attack||{force:1.15,hold:.04,rise:.03,lead:.03},lead=a.lead,w=u-lead,on=u>=0&&u<D,x=Math.max(0,Math.min(1,u/D));
    // 弓を置く時間: 圧が先に入り、弓は lead 秒後に動く
    const v=on?p.speed*Math.max(0,Math.min(1,w/a.rise))*Math.min(1,(D-u)/.06):0;
    let F=p.force*(w<a.hold?a.force:a.force+(1-a.force)*Math.min(1,(w-a.hold)/.06));
    if(p.fade)F*=1-p.fade*Math.max(0,(x-.25)/.75);
    if(p.shake&&p.shake.depth)F*=Math.max(.03,1+p.shake.depth*1.25*Math.sin(TAU*p.shake.hz*u+.8*Math.sin(TAU*1.7*u)));
    const beta=p.drift?p.beta+p.drift*Math.max(0,(x-.1)/.9):p.beta;
    e.bow({string:p.string,speed:this.dir*v,force:on?F*Math.min(1,u/.012)*Math.min(1,(D-u)/.05):0,beta});
    e.side(p.share?p.side:-1,p.share||0);
    for(let k=0;k<4;k++)e.finger(k,k===p.string?p.stop:0,k===p.string?(p.stop>0?1+(p.light?5:0):0):0);
    this.way+=v*dt;this.pos=Math.max(.02,Math.min(.98,this.pos+this.dir*v*dt/.65))}
}
globalThis.STUDENT_CASES=CASES;globalThis.StudentStroke=StudentStroke;
})();

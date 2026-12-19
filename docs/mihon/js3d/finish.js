import * as T from 'three'

export function finishes(){
  let seed=331
  const noise=new T.DataTexture(Uint8Array.from({length:256*256},()=>((seed=Math.imul(seed,1664525)+1013904223)>>>24)),256,256,T.RedFormat)
  noise.wrapS=noise.wrapT=T.RepeatWrapping
  noise.magFilter=T.LinearFilter;noise.minFilter=T.LinearMipmapLinearFilter
  noise.generateMipmaps=true;noise.needsUpdate=true
  const metal=new T.Vector4(1,0,0,0),target=metal.clone(),delta=metal.clone(),body={value:0}
  const basic=(color,roughness=.35,metalness=0)=>new T.MeshStandardMaterial({color,roughness,metalness,side:T.DoubleSide})
  const m={
    cavity:new T.MeshBasicMaterial({color:0x130904,side:T.DoubleSide,toneMapped:false}),black:basic(0x070505),dark:basic(0x22120c),ebony:new T.MeshPhysicalMaterial({color:0x0b0909,side:T.DoubleSide,roughness:.52,specularIntensity:.18}),gold:basic(0xffbf5d,.21,.94),
    silver:basic(0xe2e4ea,.22,.91),ivory:basic(0xfde6bd),inside:basic(0xe4bb82,.68),
    pernambuco:basic(0x742811,.23),hair:basic(0xefd8a5,.51)
  }
  m.wound=basic(0xb8aca3,.28,.8)
  m.steel=basic(0xd7dfeb,.18,.86)
  m.wound.onBeforeCompile=s=>{
    s.vertexShader='varying float coil;\n'+s.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      coil=position.y*37.+position.x*1.5;
    `)
    s.fragmentShader='varying float coil;\n'+s.fragmentShader.replace('#include <color_fragment>',`
      #include <color_fragment>
      diffuseColor.rgb*=.88+.24*sin(coil)*(1.-smoothstep(1.5,5.,fwidth(coil)));
    `)
  }
  const variable=[]
  function finish(kind){
    const plate=kind==='top'||kind==='back',change=true
    const material=new T.MeshPhysicalMaterial({side:T.DoubleSide,roughness:.42,clearcoat:kind==='bridge'?.03:.74,clearcoatRoughness:.21})
    material.forceSinglePass=true
    if(change)variable.push(material)
    material.customProgramCacheKey=()=>kind
    material.onBeforeCompile=s=>{
      Object.assign(s.uniforms,{woodNoise:{value:noise},mixMat:{value:change?metal:new T.Vector4(1,0,0,0)},bodyTint:body})
      const spruce=kind==='top', maple=!spruce&&kind!=='bridge'
      const vary='varying vec3 woodP; varying vec2 border;\n'
      s.vertexShader=vary+(spruce?'attribute float holeDist; varying float toHole;\n':'')+(plate?'attribute float rim; attribute float shift;\n':'')+s.vertexShader.replace('#include <begin_vertex>',`
        #include <begin_vertex>
        woodP=position;
        ${spruce?'toHole=holeDist;':''}
        border=${plate?'vec2(rim,shift)':'vec2(50.,0.)'};
      `)
      s.fragmentShader=vary+`
        ${spruce?'varying float toHole;':''}
        uniform sampler2D woodNoise;
        uniform vec4 mixMat;
        uniform float bodyTint;
        float noiseAt(vec2 p){return texture2D(woodNoise,p/256.).r-.5;}
        float stripe(float x,float width){
          float w=max(.015,fwidth(x)*.55);
          return 1.-smoothstep(width-w,width+w,abs(x));
        }
      `+s.fragmentShader.replace('#include <color_fragment>',`
        vec2 p=${kind==='rib'?'vec2(woodP.z,woodP.y+.65*abs(woodP.x))':kind==='bridge'?'woodP.xz':'vec2(abs(woodP.x),woodP.y)'};
        ${kind==='maple'?'p.x+=woodP.z*.76;p.y+=.24*woodP.z;':''}
        float cloud=noiseAt(p*.032)+.48*noiseAt(p*.107)+.23*noiseAt(p*.32);
        float fibre=noiseAt(p*vec2(5.,.086));
        float streak=noiseAt(p*vec2(.54,.012));
        float d=border.x;
        vec3 timber;
        ${spruce?`
          // Integrate 1 / pitch over the bookmatched half. Pitch grows from 0.9 to 1.8 mm.
          float x=p.x+.055*cloud+.14*noiseAt(p*vec2(.067,.004));
          float cycles=log(1.+.01*x)/.009+.025*sin(x*.46)+.045*sin(x*.21);
          float width=fwidth(cycles);
          float late=pow(.5+.5*cos(cycles*6.2831853),14.);
          late=mix(late,.15,smoothstep(.20,.78,width));
          float shoulder=exp(-dot((p-vec2(54.,283.))/vec2(25.,46.),(p-vec2(54.,283.))/vec2(25.,46.)));
          float rubbed=.26*shoulder+.16*exp(-p.x*.035)+.26*exp(-abs(d-1.2)*1.2);
          float wear=.31+.25*cloud+.088*streak+.076*fibre+rubbed-.29*exp(-abs(d-6.)*.10);
          vec3 ground=vec3(.53,.239,.060);
          vec3 resin=vec3(.112,.019,.007);
          timber=mix(resin,ground,clamp(wear,0.,1.));
          timber*=1.-.22*late-.085*stripe(p.x,.09);
          timber*=1.-.41*exp(-toHole*.49)-.17*exp(-abs(d)*.38);
        `:kind==='bridge'?`
          // Isolated, short medullary rays across the quarter-sawn maple.
          vec2 q=p+vec2(.17,.08)*cloud;
          float rays=smoothstep(.19,.42,noiseAt(q*vec2(1.35,9.5)));
          float fine=noiseAt(q*vec2(3.5,.13));
          timber=vec3(.96,.664,.327)*(1.+.116*cloud+.043*fine-.132*rays+.024*fibre);
        `:`
          vec3 sight=inverseTransformDirection(normalize(vViewPosition),viewMatrix);
          vec3 outward=inverseTransformDirection(normalize(vNormal),viewMatrix);
          float grainAngle=dot(sight,normalize(vec3(.32,1.,.08)))-.72*outward.y;
          float flame=sin(.79*p.y+.12*p.x+1.35*cloud+1.2*sin(p.y*.20)+noiseAt(p*.074)*1.5);
          float flip=tanh(5.5*grainAngle);
          float wash=.39+.24*cloud+.105*streak+.084*fibre+.177*flame*flip+.041*flame;
          timber=mix(vec3(.092,.014,.005),vec3(.52,.161,.044),clamp(wash,0.,1.));
        `}
        ${plate?`
          timber=mix(timber,vec3(.61,.32,.088),stripe(d-4.,.58)*.85);
          timber=mix(timber,vec3(.016,.005,.002),max(stripe(d-3.52,.205),stripe(d-4.48,.205)));
          if(d<0.)timber*=.28;
          ${kind==='top'?`
            timber*=1.-.48*smoothstep(212.,247.,p.y)*(1.-smoothstep(9.,28.,p.x));
            timber*=1.-.89*exp(-length(vec2(max(0.,abs(p.x-14.5)-6.)*.55,max(0.,abs(p.y-161.)-2.)*.85)));
            timber*=1.-.56*(1.-smoothstep(95.,123.,p.y))*(1.-smoothstep(10.,26.,p.x));
          `:''}
        `:''}
        float brush=noiseAt(p*vec2(10.,.035));
        diffuseColor.rgb=timber*mixMat.x+vec3(.92,.51,.13)*mixMat.y+vec3(.54,.59,.65)*mixMat.z*(1.+.24*brush)+vec3(.37,.7,.79)*mixMat.w;
        // Absolute millimetres, independent of the frame's peak.
        float amount=abs(border.y);
        float slope=fwidth(border.y);
        float glow=bodyTint*(1.-exp(-amount*1.04));
        vec3 tint=border.y>0.?vec3(.82,.048,.01):vec3(.009,.172,.61);
        diffuseColor.rgb=mix(diffuseColor.rgb,tint,glow);
        float node=bodyTint*smoothstep(.002,.025,slope)*(1.-smoothstep(.12,.88,amount/max(slope,.00001)));
        diffuseColor.rgb*=1.-.32*node;
      `).replace('#include <roughnessmap_fragment>',`
        #include <roughnessmap_fragment>
        roughnessFactor+=.07*mixMat.x*(cloud+fibre)+.21*mixMat.z*brush;
        ${maple?'roughnessFactor-=.082*mixMat.x*flame*flip;':''}
      `).replace('#include <emissivemap_fragment>',`
        #include <emissivemap_fragment>
        totalEmissiveRadiance+=glow*tint*.12;
      `).replace('#include <opaque_fragment>',`
        ${spruce?`
          // Narrow vertical diffuser, reflected by the curved varnish.
          vec3 ray=inverseTransformDirection(reflect(-normalize(vViewPosition),normal),viewMatrix);
          vec2 offset=vec2(ray.x+.56,ray.y-.29);
          float softbox=exp(-offset.x*offset.x*118.-offset.y*offset.y*3.15)*smoothstep(.15,.65,ray.z);
          outgoingLight+=mixMat.x*(1.-.9*glow)*vec3(.24,.198,.148)*softbox;
        `:''}
        ${plate||kind==='rib'?`
          if(!gl_FrontFacing)outgoingLight*=mix(.009,1.,mixMat.w);
          outgoingLight*=mix(1.,.36+2.35*pow(1.-abs(dot(normal,normalize(vViewPosition))),2.),mixMat.w);
          outgoingLight+=mixMat.w*vec3(.34,.56,.64)*pow(1.-abs(dot(normal,normalize(vViewPosition))),3.);
          diffuseColor.a+=mixMat.w*pow(1.-abs(dot(normal,normalize(vViewPosition))),2.)*.65;
        `:''}
        #include <opaque_fragment>
      `)
    }
    return material
  }
  for(const name of ['maple','bridge','top','back','rib'])m[name]=finish(name)
  return {m,body,set(name){target.setScalar(0).setComponent(['wood','gold','aluminium','glass'].indexOf(name),1)},
    update(t){
      metal.lerp(target,t)
      if(delta.copy(metal).sub(target).lengthSq()<1e-6)metal.copy(target)
      for(const mat of variable){
        const transparent=metal.w>.001
        if(mat.transparent!==transparent){mat.transparent=transparent;mat.depthWrite=!transparent;mat.needsUpdate=true}
        mat.opacity=1-metal.w*.73
        mat.metalness=.97*(metal.y+metal.z)+.58*metal.w
        mat.roughness=.44*metal.x+.175*metal.y+.27*metal.z+.09*metal.w
        mat.clearcoat=(mat===m.bridge?.025:mat===m.top?.072:.55)*metal.x+.95*metal.w
        mat.specularIntensity=1.-metal.x*(mat===m.top?.91:.38)
      }
    },dispose(){noise.dispose();Object.values(m).forEach(x=>x.dispose())}}
}

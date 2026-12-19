import * as T from 'three'

export function sample(g,data,x,y,offset=0){
  const u=Math.max(0,Math.min(g.nx-1,(x-g.x0)*(g.nx-1)/(g.x1-g.x0)))
  const v=Math.max(0,Math.min(g.ny-1,(y-g.y0)*(g.ny-1)/(g.y1-g.y0)))
  const i=Math.min(g.nx-2,u|0),j=Math.min(g.ny-2,v|0), a=u-i,b=v-j,p=offset+i+j*g.nx
  return (1-b)*((1-a)*data[p]+a*data[p+1])+b*((1-a)*data[p+g.nx]+a*data[p+g.nx+1])
}

// Index segments by y so each ray only visits the contour near its scanline.
function contour(loop,padding=0){
  const rows=new Map()
  let a=loop.at(-1)
  for(const b of loop){
    const dx=b[0]-a[0],dy=b[1]-a[1]
    const segment={x:a[0],y:a[1],end:b[1],dx,dy,inv:1/(dx*dx+dy*dy)}
    const lo=Math.floor((Math.min(a[1],b[1])-padding)/4)
    const hi=Math.floor((Math.max(a[1],b[1])+padding)/4)
    for(let j=lo;j<=hi;j++){
      if(!rows.has(j))rows.set(j,[])
      rows.get(j).push(segment)
    }
    a=b
  }
  return (x,y)=>{
    const row=rows.get(Math.floor(y/4))
    if(!row)return padding
    if(!padding){
      let hit=false
      for(const e of row)if((e.y>y)!=(e.end>y)&&x<e.x+e.dx*(y-e.y)/e.dy)hit=!hit
      return hit
    }
    let r=padding*padding
    for(const e of row){
      const u=x-e.x,v=y-e.y
      const t=Math.min(1,Math.max(0,(u*e.dx+v*e.dy)*e.inv))
      r=Math.min(r,(u-e.dx*t)**2+(v-e.dy*t)**2)
    }
    return Math.sqrt(r)
  }
}

// Incremental Delaunay sweep. Retire circumcircles behind the advancing x coordinate.
function triangulate(points){
  const n=points.length, order=points.map((_,i)=>i).sort((i,j)=>points[i][0]-points[j][0])
  points.push([-5000,-3000],[5000,-3000],[0,6000])
  const open=[], done=[]
  function triangle(i,j,k){
    const [x,y]=points[i],a=points[j][0]-x,b=points[j][1]-y,c=points[k][0]-x,d=points[k][1]-y
    const D=2*(a*d-b*c)
    if(Math.abs(D)<1e-9)return
    const s=a*a+b*b,t=c*c+d*d,u=(s*d-t*b)/D,v=(a*t-c*s)/D
    open.push({i,j,k,x:x+u,y:y+v,r:u*u+v*v})
  }
  triangle(n,n+1,n+2)
  for(const k of order){
    const [x,y]=points[k], edges=new Map()
    function edge(a,b){
      if(!edges.delete(b*65536+a)) edges.set(a*65536+b,[a,b])
    }
    for(let h=open.length-1;h>=0;--h){
      const t=open[h],dx=x-t.x,dy=y-t.y
      if(dx>0&&dx*dx>t.r)done.push(t)
      else if(dx*dx+dy*dy<=t.r+1e-9){
        edge(t.i,t.j);edge(t.j,t.k);edge(t.k,t.i)
      }else continue
      open[h]=open.at(-1);open.pop()
    }
    for(const [a,b] of edges.values())triangle(a,b,k)
  }
  points.length=n
  return done.concat(open).filter(t=>Math.max(t.i,t.j,t.k)<n)
}

function inset(loop,d){
  return loop.map(([x,y],i)=>{
    const a=loop[(i+loop.length-1)%loop.length],b=loop[(i+1)%loop.length]
    const dx=b[0]-a[0],dy=b[1]-a[1],l=Math.hypot(dx,dy)
    return [x-d*dy/l,y+d*dx/l]
  })
}

export function plates(group,g,m){
  const grid=g.archGrid,arch=(x,y)=>3+sample(grid,grid.top,x,y)
  const anim=[],inBody=contour(g.outline),distance=contour(g.outline,20)
  const nearLeft=contour(g.fholeLeft,9),nearRight=contour(g.fholeRight,9)
  const left=contour(g.fholeLeft),right=contour(g.fholeRight)
  for(const side of ['top','back']){
    const front=side==='top',sign=front?1:-1,base=front?0:-g.ribHeight
    const loops=[g.outline,...(front?[g.fholeLeft,g.fholeRight]:[])].map(l=>l.slice())
    const valid=(x,y)=>inBody(x,y)&&(!front||!(left(x,y)||right(x,y)))
    const interior=[]
    for(let j=1;j<grid.ny-1;j++)for(let i=1;i<grid.nx-1;i++){
      const x=grid.x0+i*(grid.x1-grid.x0)/(grid.nx-1),y=grid.y0+j*(grid.y1-grid.y0)/(grid.ny-1)
      if(valid(x,y))interior.push([x,y])
    }
    for(const d of [1,2.6,4.5,6.5])for(const p of inset(g.outline,d))if(valid(...p))interior.push(p)
    let pts,tris
    // Recover any missing contour edge by bisecting on the original segment.
    for(let pass=0;pass<12;pass++){
      pts=loops.flat()
      const boundary=pts.length
      pts.push(...interior)
      tris=triangulate(pts)
      const edges=new Set()
      function mark(a,b){
        if(a<boundary&&b<boundary)edges.add(Math.min(a,b)*65536+Math.max(a,b))
      }
      for(const {i,j,k} of tris){mark(i,j);mark(j,k);mark(k,i)}
      let start=0,added=0
      for(const loop of loops){
        const n=loop.length
        for(let i=n-1;i>=0;i--){
          const j=(i+1)%n
          if(!edges.has((start+Math.min(i,j))*65536+start+Math.max(i,j))){
            const [x,y]=loop[i],[a,b]=loop[j]
            loop.splice(i+1,0,[(x+a)/2,(y+b)/2]);added++
          }
        }
        start+=n
      }
      if(!added)break
      if(pass===11)throw new Error("Plate contour could not be triangulated")
    }
    const pos=[],idx=[],edge=[]
    function vertex(x,y,z,d){
      pos.push(x,y,base+sign*z);edge.push(d)
    }
    for(const [x,y] of pts){
      const d=distance(x,y)
      vertex(x,y,3+sample(grid,grid[side],x,y)+.72*Math.exp(-((d-1.4)**2)/2)-.31*Math.exp(-((d-5)**2)/4),d)
    }
    for(const {i,j,k} of tris){
      if(valid((pts[i][0]+pts[j][0]+pts[k][0])/3,(pts[i][1]+pts[j][1]+pts[k][1])/3))
        idx.push(i,front?j:k,front?k:j)
    }
    function strip(a,b,n,reverse){
      for(let i=0;i<n;i++){
        const j=(i+1)%n
        if(reverse)idx.push(a+i,a+j,b+i,b+i,a+j,b+j)
        else idx.push(a+i,b+i,a+j,b+i,b+j,a+j)
      }
    }
    const outside=loops[0]
    let last=0
    for(const [d,z] of [[0,2.8],[0,.9],[.4,.23],[1,0],[3,0]]){
      const next=edge.length
      for(const [x,y] of inset(outside,d))vertex(x,y,z,0)
      strip(last,next,outside.length,!front);last=next
    }
    const seam=[]
    for(const hole of loops.slice(1)){
      const next=edge.length
      for(const [x,y] of hole)vertex(x,y,arch(x,y),-1)
      for(const [x,y] of hole)vertex(x,y,sample(grid,grid.top,x,y),-2)
      strip(next,next+hole.length,hole.length,T.ShapeUtils.isClockWise(hole.map(p=>new T.Vector2(...p)))===false)
      for(let j=0;j<hole.length;j++)seam.push([next+j,next+hole.length+j,loops[0].length+seam.length])
    }
    const geo=new T.BufferGeometry()
    geo.setAttribute('position',new T.Float32BufferAttribute(pos,3))
    geo.setAttribute('rim',new T.Float32BufferAttribute(edge,1))
    if(front){
      const holeDist=new Float32Array(edge.length)
      for(let i=0;i<edge.length;i++){
        const x=pos[3*i],y=pos[3*i+1]
        holeDist[i]=x<0?nearLeft(x,y):nearRight(x,y)
      }
      geo.setAttribute('holeDist',new T.BufferAttribute(holeDist,1))
    }
    geo.setIndex(idx);geo.computeVertexNormals()
    const mesh=new T.Mesh(geo,m[side]);group.add(mesh)
    const p=geo.attributes.position,normal=geo.attributes.normal.array
    const shift=new T.BufferAttribute(new Float32Array(p.count),1)
    geo.setAttribute('shift',shift)
    const motion=normal.slice()
    for(const [a,b,source] of seam){
      for(let j=0;j<3;j++)motion[3*a+j]=motion[3*b+j]=normal[3*source+j]
    }
    let weights=[],active=false
    anim.push({
      modes(g){
        weights=Array.from({length:g.K},(_,k)=>{
          const w=new Float32Array(p.count),offset=k*g.nx*g.ny
          for(let i=0;i<w.length;i++)w[i]=sample(g,g[side],pos[3*i],pos[3*i+1],offset)
          return w
        })
      },
      frame(q,gain){
        if(!active&&(!gain||!q||!weights.length))return
        active=!!(q&&gain&&weights.length)
        const s=shift.array
        s.fill(0)
        if(active)for(let k=0;k<Math.min(q.length,weights.length);k++){
          const w=weights[k],scale=q[k]*gain
          if(scale)for(let i=0;i<s.length;i++)s[i]+=scale*w[i]
        }
        for(let i=0;i<p.array.length;i++)p.array[i]=pos[i]+motion[i]*s[i/3|0]
        p.needsUpdate=shift.needsUpdate=true
      }
    })
  }
  const rib=inset(g.outline,2.6),v=[],indices=[]
  rib.forEach(([x,y],i)=>{
    const a=i*2,b=(a+2)%(2*rib.length)
    v.push(x,y,.2,x,y,-g.ribHeight-.2);indices.push(a,a+1,b,b,a+1,b+1)
  })
  const geo=new T.BufferGeometry()
  geo.setAttribute('position',new T.Float32BufferAttribute(v,3));geo.setIndex(indices);geo.computeVertexNormals()
  group.add(new T.Mesh(geo,m.rib))
  const post=new T.Mesh(new T.CylinderGeometry(3,3,52,20),m.inside)
  post.rotation.x=Math.PI/2;post.position.set(19,155,-13);group.add(post)
  const bar=new T.Mesh(new T.BoxGeometry(5.5,1,1,1,50,1),m.inside)
  const p=bar.geometry.attributes.position
  for(let i=0;i<p.count;i++){
    const t=p.getY(i),y=175+t*268,x=-18+t*6+p.getX(i)
    p.setXYZ(i,x,y,arch(x,y)-1-(.5-p.getZ(i))*(13-37*t*t))
  }
  bar.geometry.computeVertexNormals();group.add(bar)
  // バスバーは表板に貼ってあるので、表板と同じだけ動かす。
  const rest=p.array.slice()
  let barWeights=[]
  anim.push({
    modes(g){
      barWeights=Array.from({length:g.K},(_,k)=>Float32Array.from({length:p.count},(_,i)=>sample(g,g.top,rest[3*i],rest[3*i+1],k*g.nx*g.ny)))
    },
    frame(q,gain){
      for(let i=0;i<p.count;i++){
        let z=0
        if(q)for(let k=0;k<Math.min(q.length,barWeights.length);k++)z+=q[k]*gain*barWeights[k][i]
        p.array[3*i+2]=rest[3*i+2]+z
      }
      p.needsUpdate=true
    }
  })
  return {arch,modes:g=>anim.forEach(a=>a.modes(g)),frame:(q,gain)=>anim.forEach(a=>a.frame(q,gain))}
}

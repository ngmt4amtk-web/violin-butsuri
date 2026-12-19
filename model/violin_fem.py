"""バイオリンの胴を有限要素で解き、駒から見た揺れやすさ・1m先の音圧・板の揺れの形を材質ごとに書き出す。
使い方: violin_fem.py wood [--size 6] """
import sys, os, json, time, numpy as np, scipy.sparse as sp, scipy.linalg as sl
from scipy.sparse.linalg import splu, eigsh
from scipy.interpolate import LinearNDInterpolator, NearestNDInterpolator
from shapely.geometry import Polygon, Point
sys.path.insert(0,os.path.dirname(__file__)); import geometry as G; from shell import assemble, ortho_D, beam
mat=sys.argv[1]; size=float(sys.argv[sys.argv.index('--size')+1]) if '--size' in sys.argv else 4.8
RHO0,C0=1.2,343.0; FMAX=9000.
iso=lambda E,nu:(E,E,E/2/(1+nu),nu)
MAT={ # 表板, 裏板と横板, 密度(表,裏), 損失(表,裏), 厚みは全材質で同じ
 'wood':dict(top=(13.5e9,.85e9,.80e9,.37),back=(11.5e9,1.6e9,1.25e9,.33),rho=(420,630),eta=.013,etaf=.002),
 'gold':dict(top=iso(95e9,.40),back=iso(95e9,.40),rho=(13100,13100),eta=.0035,etaf=.0005),
 'aluminium':dict(top=iso(69e9,.33),back=iso(69e9,.33),rho=(2700,2700),eta=.0035,etaf=.0005),
 'glass':dict(top=iso(70e9,.22),back=iso(70e9,.22),rho=(2500,2500),eta=.0030,etaf=.0004)}[mat]
CACHE=f'work3/cache_{mat}.npz'
def solve_all():
    # ---------- 網目
    global gmsh
    import gmsh
    def mesh(pts,holes,embed,line=None):
        gmsh.initialize(); gmsh.option.setNumber('General.Terminal',0); g=gmsh.model.geo
        def loop(P): 
            p=[g.addPoint(x,y,0,size) for x,y in P]; l=[g.addLine(p[i],p[(i+1)%len(p)]) for i in range(len(p))]
            for k in l: g.mesh.setTransfiniteCurve(k,2)
            return g.addCurveLoop(l)
        s=g.addPlaneSurface([loop(pts)]+[loop(h) for h in holes]); e=[g.addPoint(x,y,0,size*.6) for x,y in embed]
        lines=[]
        if line is not None:
            q=[g.addPoint(x,y,0,size) for x,y in line]; lines=[g.addLine(q[i],q[i+1]) for i in range(len(q)-1)]
            for k in lines: g.mesh.setTransfiniteCurve(k,2)
        g.synchronize(); gmsh.model.mesh.embed(0,e,2,s); 
        if lines: gmsh.model.mesh.embed(1,lines,2,s)
        gmsh.option.setNumber('Mesh.Algorithm',6); gmsh.model.mesh.generate(2); tag,c,_=gmsh.model.mesh.getNodes(); P=c.reshape(-1,3)[:,:2]
        m=np.zeros(int(tag.max())+1,int); m[tag.astype(int)]=np.arange(len(tag)); _,t=gmsh.model.mesh.getElementsByType(2); T=m[t.astype(int)].reshape(-1,3); gmsh.finalize()
        a=P[T]; u=a[:,1]-a[:,0]; v=a[:,2]-a[:,0]; ar=u[:,0]*v[:,1]-u[:,1]*v[:,0]; T[ar<0]=T[ar<0][:,::-1]; use=np.unique(T); r=np.full(len(P),-1); r[use]=np.arange(len(use)); return P[use],r[T]
    def resample(P,h):
        P=np.r_[P,P[:1]]; s=np.r_[0,np.cumsum(np.hypot(*np.diff(P,axis=0).T))]; n=max(8,int(round(s[-1]/h))); u=np.linspace(0,s[-1],n,endpoint=False); return np.stack([np.interp(u,s,P[:,0]),np.interp(u,s,P[:,1])],1)
    rib=np.array(Polygon(G.outline()).buffer(0).buffer(-2.5).buffer(-2).buffer(2).exterior.coords)[:-1]; R=resample(rib,size)
    FH=[resample(G.f_hole(s),3.2) for s in (1,-1)]; POST=(17.5,155.5); FEET=[(-15.5,161.),(15.5,161.)]
    bar=np.stack([np.linspace(-17.5,-12.5,46),np.linspace(40,318,46)],1)
    Pt,Tt=mesh(R,FH,[POST]+FEET,bar); Pb,Tb=mesh(R,[],[POST]); near=lambda P,q:int(np.argmin(((P-np.array(q))**2).sum(1)))
    nt,nb=len(Pt),len(Pb); nr=len(R); it=np.array([near(Pt,p) for p in R]); ib=np.array([near(Pb,p) for p in R])+nt; nz=3
    zt=G.RIB/2+G.arch(Pt[:,0],Pt[:,1],G.H_TOP); zb=-G.RIB/2-G.arch(Pb[:,0],Pb[:,1],G.H_BACK)
    Xr=np.concatenate([np.c_[R,np.full(nr,-G.RIB/2+G.RIB*k/nz)] for k in range(1,nz)]); rows=[ib]+[nt+nb+nr*(k-1)+np.arange(nr) for k in range(1,nz)]+[it]
    neck=np.array([[0,353+i*38.,G.RIB/2-12+2*i] for i in range(0,7)]); in0=nt+nb+len(Xr)
    X=np.concatenate([np.c_[Pt,zt],np.c_[Pb,zb],Xr,neck])/1000.
    Trib=[]
    for k in range(nz):
        for i in range(nr):
            j=(i+1)%nr; a,b,c,d=rows[k][i],rows[k][j],rows[k+1][j],rows[k+1][i]; Trib+=[[a,b,c],[a,c,d]] if (i+k)%2 else [[a,b,d],[b,c,d]]
    Trib=np.array(Trib); Tb2=Tb[:,::-1]+nt; T=np.concatenate([Tt,Tb2,Trib]); mt,mb,mr=len(Tt),len(Tb2),len(Trib); m=len(T)
    C=X[T].mean(1)*1000; isT=np.arange(m)<mt; isB=(np.arange(m)>=mt)&(np.arange(m)<mt+mb); isR=np.arange(m)>=mt+mb
    d=np.hypot(C[:,0]/75,(C[:,1]-185)/150); th=np.where(isT,np.interp(d,[0,.5,1.],[2.75,2.6,2.4]),np.where(isB,np.interp(d,[0,.55,1.],[4.3,3.2,2.5]),1.1))
    blk=((C[:,1]>338)&(abs(C[:,0])<27))|((C[:,1]<14)&(abs(C[:,0])<24)); cor=np.zeros(m,bool)
    for cx,cy in ((86,141),(73,231)): cor|=np.hypot(abs(C[:,0])-cx,C[:,1]-cy)<11
    th=np.where(blk,np.where(isR,14.,9.),np.where(cor,np.where(isR,5.,6.),th))/1000
    rho=np.where(isT,MAT['rho'][0],MAT['rho'][1]).astype(float); D=np.where(isT[:,None,None],ortho_D(*MAT['top']),ortho_D(*MAT['back']))
    grain=np.tile([0.,1.,0.],(m,1)); e=X[T]; Nn=np.cross(e[:,1]-e[:,0],e[:,2]-e[:,0]); grain[isR]=np.cross([0,0,1.],Nn[isR])
    K,M,N,A=assemble(X,T,th,rho,D,grain); n=len(X)
    # 外向きの法線（表は+z、裏は-z、横は外）
    ctr=np.array([0,.18,0]); s=np.sign((N*(C/1000-ctr)).sum(1)); s[isT]=np.sign(N[isT][:,2]); s[isB]=-np.sign(N[isB][:,2]); s[isR]=np.sign((N[isR][:,:2]*np.array([Polygon(R).exterior.interpolate(0).x*0+c[:2] for c in C[isR]])).sum(1)) if False else s[isR]
    mid=(C[isR][:,:2]+N[isR][:,:2]*2); PR=Polygon(R); s[isR]=[-1 if PR.contains(Point(p)) else 1 for p in mid]; No=N*s[:,None]
    # ---------- 梁: バスバー・ネック、魂柱
    I,J,V=[],[],[]; Md=np.zeros(6*n)
    def add(k,a,b):
        dof=np.r_[6*a+np.arange(6),6*b+np.arange(6)]; i,j=np.meshgrid(dof,dof,indexing='ij'); I.append(i.ravel());J.append(j.ravel());V.append(k.ravel())
    EL_t,GL_t=MAT['top'][0],MAT['top'][2]; EL_b,GL_b=MAT['back'][0],MAT['back'][2]
    bi=[near(Pt,p) for p in bar]; w=.0055
    for q in range(len(bi)-1):
        a,b=bi[q],bi[q+1]; u=(q+.5)/(len(bi)-1); h=(4+8*np.sin(np.pi*u)**.8)/1000; Ar=w*h; add(beam(X[a],X[b],EL_t,GL_t,Ar,h*w**3/12,w*h**3/3,.2*h*w**3,np.array([0,0,1.])),a,b)
        mm=MAT['rho'][0]*Ar*np.linalg.norm(X[a]-X[b])/2
        for z in (a,b): Md[6*z:6*z+3]+=mm
    # ネック（指板の重さを含む）。材質を替えた時はネックも同じ材質にする
    top=[near(X[:in0]*1000,(x,354,z)) for x in (-12,0,12) for z in (-5,5,15)]
    for z in top: add(beam(X[in0],X[z],EL_b*3,GL_b*3,4e-4,2e-8,2e-8,2e-8,np.array([0,0,1.]) if abs(X[z][2]-X[in0][2])<.5*np.linalg.norm(X[z]-X[in0]) else np.array([1.,0,0])),in0,z) if np.linalg.norm(X[z]-X[in0])>1e-3 else None
    for q in range(6):
        a,b=in0+q,in0+q+1; Ar=.030*.024; add(beam(X[a],X[b],EL_b,GL_b,Ar,.030*.024**3/12*1.6,.024*.030**3/12,2.5e-8,np.array([0,0,1.])),a,b)
        mm=(MAT['rho'][1]*Ar+1100*.028*.006)*.038/2
        for z in (a,b): Md[6*z:6*z+3]+=mm; Md[6*z+3:6*z+6]+=mm*1e-4
    pt,pb=near(Pt,POST),nt+near(Pb,POST); kz=MAT['top'][0]*2.83e-5/.055
    for dd,k in ((0,2e5),(1,2e5),(2,kz)): 
        a,b=6*pt+dd,6*pb+dd; I.append([a,b,a,b]);J.append([a,b,b,a]);V.append([k,k,-k,-k])
    K=K+sp.csc_matrix((np.concatenate(V),(np.concatenate(I),np.concatenate(J))),shape=K.shape); M=M+sp.diags(Md).tocsc(); K=(K+K.T)/2
    mass=M.diagonal()[::6].sum(); nd=6*n
    # ---------- 固有値（シフトつき逆反復）
    t0=time.time(); sig=-(2*np.pi*150)**2
    # 入れ子分割の並べ替え: 節点を座標で2つに割り、境目を最後に回す。埋まる要素が減り、メモリが小さく済む
    Gr=(abs(K)+abs(M)).tocoo(); ng=sp.csr_matrix((np.ones(Gr.nnz),(Gr.row//6,Gr.col//6)),shape=(n,n)); ng.sum_duplicates()
    def nd_order(ids):
        if len(ids)<40: return list(ids)
        q=X[ids]; ax=int(np.argmax(np.ptp(q,axis=0))); o=np.argsort(q[:,ax],kind='stable'); a_,b_=ids[o[:len(ids)//2]],ids[o[len(ids)//2:]]
        mk=np.zeros(n); mk[b_]=1; sepm=(ng[a_]@mk)>0; return nd_order(a_[~sepm])+nd_order(b_)+list(a_[sepm])
    pn=np.array(nd_order(np.arange(n))); pm=(pn[:,None]*6+np.arange(6)).ravel(); inv=np.argsort(pm)
    LU_=splu((K-sig*M).tocsc()[pm][:,pm].tocsc(),permc_spec='NATURAL',options=dict(SymmetricMode=True),diag_pivot_thresh=0.)
    print(mat,'分解',round(time.time()-t0,1),'s 要素',LU_.L.nnz//10**6,'M',flush=True)
    class LU: solve=staticmethod(lambda v:LU_.solve(np.asarray(v).ravel()[pm])[inv])
    from scipy.sparse.linalg import LinearOperator
    nev=int(os.environ.get('NEV','290')); lam,Ph=eigsh(K,k=nev,M=M,sigma=sig,OPinv=LinearOperator((nd,nd),matvec=LU.solve)); f=np.sqrt(np.maximum(lam,0))/2/np.pi
    res=np.linalg.norm(K@Ph-(M@Ph)*lam,axis=0)/np.maximum(np.linalg.norm(K@Ph,axis=0),1e-9); print('  残差（弾性モードの最大） %.1e'%res[f>20].max())
    print(mat,'節点',n,'質量 %.0f g'%(mass*1000),'固有値 %.1fs'%(time.time()-t0),'最高 %.0f Hz'%f.max(),'最低の弾性',np.round(f[f>20][:6],0),flush=True)
    # 駒の足と空気の静的な形を足して、局所のたわみを落とさない
    nodeT=lambda q:near(Pt,q); pads=[[i for i in range(nt) if np.hypot(Pt[i,0]-x,Pt[i,1]-y)<6.5] for x,y in FEET]
    def vec(pairs): v=np.zeros(nd); [v.__setitem__(i,v[i]+c) for i,c in pairs]; return v
    fz=[vec([(6*i+2,1/len(p)) for i in p]) for p in pads]; fx=vec([(6*i,1/len(p)/2) for p in pads for i in p])
    av=np.zeros(nd); wA=A/3
    for i in range(3):
        for dd in range(3): np.add.at(av,T[:,i]*6+dd,wA*No[:,dd])
    V_air=abs((A*No[:,2]*C[:,2]/1000)[isT|isB].sum()); B=[Ph]
    for v in fz+[fx,av]:
        u=LU.solve(v)
        for _ in range(2): u-=sum(b@(b.T@(M@u)) for b in B)
        u/=np.sqrt(u@(M@u)); B.append(u[:,None])
    B=np.concatenate(B,1); nbm=B.shape[1]; Kr=B.T@(K@B); Mr=B.T@(M@B)
    Bt=np.stack([B[dd::6] for dd in range(3)],1).astype(np.float32)
    np.savez(CACHE,KEY=KEY,Kr=Kr,Mr=Mr,fL=fz[0]@B,fR=fz[1]@B,fX=fx@B,avB=av@B,V_air=V_air,Bt=Bt,X=X,T=T,No=No,A=A,C=C,Pt=Pt,Pb=Pb,nt=nt,mass=mass)
import hashlib; _src=open(__file__).read(); KEY=hashlib.sha1((repr(MAT['top'])+repr(MAT['back'])+repr(MAT['rho'])+str(size)+os.environ.get('NEV','290')+_src[_src.index('def solve_all'):_src.index('# ここまでが控えの中身')]+open(os.path.join(os.path.dirname(__file__),'shell.py')).read()+open(os.path.join(os.path.dirname(__file__),'geometry.py')).read()).encode()).hexdigest()
# ここまでが控えの中身
if not os.path.exists(CACHE) or 'KEY' not in np.load(CACHE) or str(np.load(CACHE)['KEY'])!=KEY: solve_all()
Z_=np.load(CACHE); Kr,Mr,fL,fR,fX,avB,V_air,Bt,X,T,No,A,C,Pt,Pb,nt,mass=[Z_[k] for k in 'Kr Mr fL fR fX avB V_air Bt X T No A C Pt Pb nt mass'.split()]
V_air=float(V_air); nt=int(nt); mass=float(mass); nbm=len(Kr); isT=np.arange(len(T))<-1
opt=lambda k,v:float(os.environ.get(k,v))
# ---------- 縮めた系に、空気のばね・f字孔の空気の塊・駒を足す
nx_=nbm+3; KK=np.zeros((nx_,nx_)); MM=np.zeros((nx_,nx_)); KK[:nbm,:nbm]=Kr; MM[:nbm,:nbm]=Mr; iH,iX,iZ=nbm,nbm+1,nbm+2
from scipy.special import ellipkm1
a_,b_=.0475,.0030; Cf=np.pi*a_/ellipkm1((b_/a_)**2)*2*.93; MM[iH,iH]=RHO0/Cf; va=np.r_[avB,1.,0,0]; KK+=RHO0*C0**2/V_air*np.outer(va,va)
h,dx=.033,.031; rr,rE=MAT['rho'][1]/630.,MAT['back'][0]/11.5e9; ml,mtp,mz=.0009*rr,opt('MTP',.0006)*rr,.0008*rr; fr_=np.sqrt(rE/rr)  # 駒も同じ材質: 重さは密度、硬さはヤング率に比例
th_=np.r_[(fL-fR)/dx,0,0,0]; ux=np.r_[fX,0,0,0]; uz=np.r_[(fL+fR)/2,0,0,0]; eX=np.zeros(nx_);eX[iX]=1; eZ=np.zeros(nx_);eZ[iZ]=1
kx=mtp*(2*np.pi*opt('FB',3300)*fr_)**2; kzb=mz*(2*np.pi*6500*fr_)**2; r=eX-ux-h*th_; KK+=kx*np.outer(r,r); r=eZ-uz; KK+=kzb*np.outer(r,r)
MM[iX,iX]+=mtp; MM[iZ,iZ]+=mz; MM+=ml*(np.outer(ux,ux)+np.outer(uz,uz))+5e-7*rr*np.outer(th_,th_)
w2,Y=sl.eigh(KK,MM); fm=np.sqrt(np.maximum(w2,0))/2/np.pi; ok=(fm>60)&(fm<FMAX); fm,Y=fm[ok],Y[:,ok]; U=np.einsum('ndb,bk->ndk',Bt,Y[:nbm]); nm=len(fm); om=2*np.pi*fm
XS=np.array([-17.2,-5.8,5.8,17.2])/1000; phi=[]
for x in XS:
    sa=-x/.042; ca=np.sqrt(1-sa*sa); top_th=(eX-ux)/h; phi.append((ca*eX+sa*(eZ-x*top_th))@Y)
phi=np.array(phi)  # [弦, モード] 質量で正規化済み（1/sqrt(kg)）
# ---------- 放射: 面の法線速度を小さい音源とみなして1m先へ足し合わせる
vn=np.einsum('mdk,md->mk',(U[T[:,0]]+U[T[:,1]]+U[T[:,2]])/3,No)
src=np.concatenate([C/1000,[[.040,.163,G.RIB/2000+.008],[-.040,.163,G.RIB/2000+.008]]]); nrm=np.concatenate([No,[[0,0,1.]]*2]); Q=np.concatenate([vn*A[:,None],np.repeat(Y[iH:iH+1]/2,2,0)])
def press(Rm):
    out=np.zeros((len(Rm),nm),complex); d=Rm[:,None]-src[None]; r=np.linalg.norm(d,axis=2); cs=(d*nrm[None]).sum(2)/r
    for k in range(nm):
        kk=om[k]/C0; ka2=(kk*.07)**2; g=1+cs*ka2/(1+ka2); out[:,k]=1j*om[k]*RHO0/4/np.pi*((g*np.exp(-1j*kk*(r-1.))/r)@Q[:,k])
    return out
ce=np.array([0,.18,0]); ang=np.radians(38); mics=ce+np.array([[-np.sin(ang),0,np.cos(ang)],[np.sin(ang),0,np.cos(ang)]]); PM=press(mics)
# 近似の補正: 小さい音源の足し合わせは 1.8kHz より上の放射を弱く見積もる（無響室の実録音9音の平均との差）。
# 音圧だけに、全材質で同じなめらかな曲線を掛ける。弦との結びつき（駒の揺れ）は計算のまま
RF=np.interp(np.log(fm),np.log([1200,1900,2300,3000,4300,6000,9000]),[0,5,8,7,9,6,4]); PM=PM*10**(RF*opt('RADFIX',1)/20)
g=np.arange(200)+.5; ph=np.arccos(1-2*g/200); tt=np.pi*(1+5**.5)*g; sph=ce+np.stack([np.cos(tt)*np.sin(ph),np.sin(tt)*np.sin(ph),np.cos(ph)],1); PS=press(sph)
Prad=4*np.pi*(np.abs(PS)**2).mean(0)/(2*RHO0*C0); eta_r=Prad/(om*.5); eta=opt('ETA',MAT['eta'])+opt('ETAF',MAT['etaf'])*(fm/1000)+np.minimum(eta_r,.25)
airfrac=Y[iH]**2*MM[iH,iH]; eta+=airfrac*.03
# ウルフ止め: 600Hz より上で1つの共鳴だけが駒で飛び抜けて動きやすい時は、その減衰を増やす（職人の調整にあたる）
need=(phi**2).max(0)/(om*opt('YMAX',.14)); hit=(fm>600)&(need>eta); print('ウルフ止めをしたモード:',' '.join(f'{fm[k]:.0f}Hz(Q{1/eta[k]:.0f}→{1/need[k]:.0f})' for k in np.where(hit)[0])); eta=np.where(hit,need,eta)
# ---------- 確かめ
F=np.geomspace(100,9000,1500); w_=2*np.pi*F
H=1j*w_[:,None]/(om**2+1j*eta*om*w_[:,None]-w_[:,None]**2); Yb=np.einsum('fk,sk,sk->fs',H,phi,phi); Pr=np.einsum('fk,sk,fk->fs',H,phi,PM[0].real+1j*PM[0].imag*w_[:,None]/om)  # 実音（engine.js）と同じ式
imp=np.argsort(-(phi[1]**2/eta/om))[:14]; imp=np.sort(imp)
print('モード',nm,'空気の体積 %.2f L'%(V_air*1000)); print(' 主な山(Hz,Q,放射の割合):',' '.join(f'{fm[k]:.0f}/Q{1/eta[k]:.0f}/{min(eta_r[k],.25)/eta[k]:.2f}' for k in imp)); iA=np.argmax(airfrac); print(' 空気の共鳴 A0 = %.0f Hz (Q %.0f)'%(fm[iA],1/eta[iA]),flush=True)
bd=[150,300,600,1200,1800,2500,3500,5000,7000]
for nm_,z_ in (('放射',Pr),('駒',Yb)): print(' ',nm_,' '.join('%.1f'%(10*np.log10((np.abs(z_[(F>=a_)&(F<b_2),1:3])**2).mean())) for a_,b_2 in zip(bd[:-1],bd[1:])))
np.savez(f'work3/fem_{mat}.npz',F=F,Yb=Yb,Pr=Pr,fm=fm,eta=eta,phi=phi,PM=PM,eta_r=eta_r)
# ---------- 書き出し
out=os.environ.get('OUT') or os.path.join(os.path.dirname(__file__),'..','docs','mihon','data'); os.makedirs(out,exist_ok=True)
KV=min(40,nm); sc=np.sqrt((phi**2).sum(0)/eta/om); vis=np.sort(np.argsort(-np.where(fm<3500,sc,0))[:KV]); gx=np.linspace(-108,108,37); gy=np.linspace(0,356,61); GX,GY=np.meshgrid(gx,gy); pq=np.c_[GX.ravel(),GY.ravel()]
inside=np.array([Polygon(G.outline()).buffer(6).contains(Point(p)) for p in pq]); grids=[]
for P,off,sg in ((Pt,0,1),(Pb,nt,-1)):
    W=sg*U[off+np.arange(len(P)),2][:,vis]; a=LinearNDInterpolator(P,W)(pq); b=NearestNDInterpolator(P,W)(pq); a=np.where(np.isnan(a),b,a); a[~inside]=0; grids.append(a.T)
gr=np.stack(grids,1); mx=np.abs(gr).reshape(len(vis),-1).max(1); q=np.round(gr/mx[:,None,None]*127).astype(np.int8); q.tofile(f'{out}/modes_{mat}.bin')
rd=lambda a,k=6:[float(f'%.{k}g'%v) for v in np.ravel(a)]
json.dump(dict(material=mat,massG=round(mass*1000,1),f=rd(fm),eta=rd(eta,4),phi=[rd(p,5) for p in phi],pL=[rd(PM[0].real,5),rd(PM[0].imag,5)],pR=[rd(PM[1].real,5),rd(PM[1].imag,5)],
  bridgeX=rd((eX@Y),5),vis=vis.tolist(),visScale=rd(mx,5),grid=dict(nx=37,ny=61,x0=-108,x1=108,y0=0,y1=356),A0=round(float(fm[iA]),1)),open(f'{out}/body_{mat}.json','w'),separators=(',',':'))

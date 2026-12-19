"""薄い曲面板の有限要素（三角形・DKT 曲げ＋CST 面内・直交異方性）。Batoz ら 1980 の式。節点の自由度は ux uy uz rx ry rz。SI 単位。"""
import numpy as np, scipy.sparse as sp
def ortho_D(E1,E2,G,nu12):
    nu21=nu12*E2/E1; d=1-nu12*nu21; return np.array([[E1/d,nu12*E2/d,0],[nu12*E2/d,E2/d,0],[0,0,G]])
def assemble(X,T,thick,rho,D,grain):
    """X 節点(n,3) T 三角形(m,3) thick(m) rho(m) D(m,3,3) grain(m,3)=繊維の向き。戻り K,M(疎)と面の法線・面積"""
    n=len(X); m=len(T); P=X[T]; e12=P[:,1]-P[:,0]; e13=P[:,2]-P[:,0]; N=np.cross(e12,e13); A2=np.linalg.norm(N,axis=1); N/=A2[:,None]
    g=grain-(grain*N).sum(1)[:,None]*N; g/=np.linalg.norm(g,axis=1)[:,None]; h=np.cross(N,g); R=np.stack([g,h,N],1)
    x=np.einsum('mi,mki->mk',g,P-P[:,:1]); y=np.einsum('mi,mki->mk',h,P-P[:,:1]); A=A2/2
    xd=lambda i,j:x[:,i]-x[:,j]; yd=lambda i,j:y[:,i]-y[:,j]
    x23,x31,x12,y23,y31,y12=xd(1,2),xd(2,0),xd(0,1),yd(1,2),yd(2,0),yd(0,1)
    # 面内 CST
    Z=np.zeros(m); Bm=np.zeros((m,3,18)); b=[y23,y31,y12]; c=[-x23,-x31,-x12]
    for i in range(3): Bm[:,0,6*i]=b[i]; Bm[:,1,6*i+1]=c[i]; Bm[:,2,6*i]=c[i]; Bm[:,2,6*i+1]=b[i]
    Bm/=A2[:,None,None]; Ke=np.einsum('mai,mab,mbj,m->mij',Bm,D,Bm,A*thick)
    # 曲げ DKT
    l2=lambda a,b:a*a+b*b; L4,L5,L6=l2(x23,y23),l2(x31,y31),l2(x12,y12)
    P4,P5,P6=-6*x23/L4,-6*x31/L5,-6*x12/L6; t4,t5,t6=-6*y23/L4,-6*y31/L5,-6*y12/L6
    q4,q5,q6=3*x23*y23/L4,3*x31*y31/L5,3*x12*y12/L6; r4,r5,r6=3*y23**2/L4,3*y31**2/L5,3*y12**2/L6
    Db=D*(thick**3/12)[:,None,None]; idx=np.array([6*i+k for i in range(3) for k in (2,3,4)]); Kb=np.zeros((m,9,9))
    for s,t in ((.5,0),(0,.5),(.5,.5)):
        o=np.ones(m); a=1-2*s; e=1-2*t
        Hxs=np.stack([P6*a+(P5-P6)*t, q6*a-(q5+q6)*t, -4+6*(s+t)*o+r6*a-t*(r5+r6), -P6*a+t*(P4+P6), q6*a-t*(q6-q4), (-2+6*s)*o+r6*a+t*(r4-r6), -t*(P5+P4), t*(q4-q5), -t*(r5-r4)],1)
        Hys=np.stack([t6*a+t*(t5-t6), o+r6*a-t*(r5+r6), -q6*a+t*(q5+q6), -t6*a+t*(t4+t6), -o+r6*a+t*(r4-r6), -q6*a-t*(q4-q6), -t*(t4+t5), t*(r4-r5), -t*(q4-q5)],1)
        Hxt=np.stack([-P5*e-s*(P6-P5), q5*e-s*(q5+q6), (-4+6*(s+t))*o+r5*e-s*(r5+r6), s*(P4+P6), s*(q4-q6), -s*(r6-r4), P5*e-s*(P4+P5), q5*e+s*(q4-q5), (-2+6*t)*o+r5*e+s*(r4-r5)],1)
        Hyt=np.stack([-t5*e-s*(t6-t5), o+r5*e-s*(r5+r6), -q5*e+s*(q5+q6), s*(t4+t6), s*(r4-r6), -s*(q4-q6), t5*e-s*(t4+t5), -o+r5*e+s*(r4-r5), -q5*e-s*(q4-q5)],1)
        f=lambda v:v[:,None]
        B=np.stack([f(y31)*Hxs+f(y12)*Hxt, -f(x31)*Hys-f(x12)*Hyt, -f(x31)*Hxs-f(x12)*Hxt+f(y31)*Hys+f(y12)*Hyt],1)/A2[:,None,None]
        Kb+=np.einsum('mai,mab,mbj,m->mij',B,Db,B,A/3)
    Ke[np.ix_(np.arange(m),idx,idx)]+=Kb
    # 面内の回転には、ごく小さい剛さだけを与える
    kz=1e-4*D[:,2,2]*thick*A; iz=[5,11,17]
    Ke[np.ix_(np.arange(m),iz,iz)]+=kz[:,None,None]*np.array([[1,-.5,-.5],[-.5,1,-.5],[-.5,-.5,1]])
    Q=np.zeros((m,18,18)); 
    for i in range(6): Q[:,3*i:3*i+3,3*i:3*i+3]=R
    Ke=np.einsum('mai,mab,mbj->mij',Q,Ke,Q)
    dof=(T[:,:,None]*6+np.arange(6)).reshape(m,18); I=np.repeat(dof,18,1).ravel(); J=np.tile(dof,(1,18)).ravel()
    K=sp.csc_matrix((Ke.ravel(),(I,J)),shape=(6*n,6*n)); M=np.zeros(6*n); MR=[]; mt=rho*thick*A/3; mr=mt*thick**2/12+mt*1e-7
    for i in range(3):
        for d in range(3): np.add.at(M,T[:,i]*6+d,mt)
        # 法線まわりの回転は物理の揺れではないので慣性を小さくし、可聴域の外へ出す
        mm=mr[:,None,None]*(np.eye(3)-.9999*N[:,:,None]*N[:,None,:])
        for d in range(3):
            for e in range(3): MR.append((T[:,i]*6+3+d,T[:,i]*6+3+e,mm[:,d,e]))
    M=sp.diags(M).tocsc()+sp.csc_matrix((np.concatenate([a[2] for a in MR]),(np.concatenate([a[0] for a in MR]),np.concatenate([a[1] for a in MR]))),shape=(6*n,6*n))
    return K,M,N,A
def beam(Xa,Xb,E,G,A,Iy,Iz,J,up):
    """まっすぐな梁 12x12。Iz は up を含む面内の曲げ。"""
    d=Xb-Xa; L=np.linalg.norm(d); ex=d/L; ez=np.cross(ex,up); ez/=np.linalg.norm(ez); ey=np.cross(ez,ex); k=np.zeros((12,12))
    def put(i,j,v): k[i,j]+=v
    for a,c in ((0,E*A/L),(3,G*J/L)): put(a,a,c);put(a+6,a+6,c);put(a,a+6,-c);put(a+6,a,-c)
    for (w,r,I,s) in ((1,5,Iz,1),(2,4,Iy,-1)):
        ii=[w,r,w+6,r+6]; c=E*I/L**3; kk=c*np.array([[12,6*L*s,-12,6*L*s],[6*L*s,4*L*L,-6*L*s,2*L*L],[-12,-6*L*s,12,-6*L*s],[6*L*s,2*L*L,-6*L*s,4*L*L]])
        k[np.ix_(ii,ii)]+=kk
    R=np.stack([ex,ey,ez]); Q=np.zeros((12,12)); 
    for i in range(4): Q[3*i:3*i+3,3*i:3*i+3]=R
    return Q.T@k@Q
if __name__=='__main__':
    # 検算: 四辺単純支持の長方形板（等方・直交異方）と教科書の式、傾けた置き方でも同じになるか
    from scipy.sparse.linalg import eigsh
    def plate(a,b,nx,ny,E1,E2,G,nu,t,rho,tilt):
        xs,ys=np.meshgrid(np.linspace(0,a,nx+1),np.linspace(0,b,ny+1)); X=np.stack([xs.ravel(),ys.ravel(),0*xs.ravel()],1); T=[]
        for j in range(ny):
            for i in range(nx):
                q=j*(nx+1)+i; r=[q,q+1,q+nx+2,q+nx+1]; T+= [[r[0],r[1],r[2]],[r[0],r[2],r[3]]] if (i+j)%2 else [[r[0],r[1],r[3]],[r[1],r[2],r[3]]]
        T=np.array(T); m=len(T); c,s=np.cos(tilt),np.sin(tilt); Rt=np.array([[c,0,s],[0,1,0],[-s,0,c]])@np.array([[1,0,0],[0,c,-s],[0,s,c]]); Y=X@Rt.T
        K,M,_,_=assemble(Y,T,np.full(m,t),np.full(m,rho),np.tile(ortho_D(E1,E2,G,nu),(m,1,1)),np.tile(Rt@[1,0,0],(m,1)))
        edge=(X[:,0]<1e-9)|(X[:,0]>a-1e-9)|(X[:,1]<1e-9)|(X[:,1]>b-1e-9); n=len(X); pen=sp.lil_matrix((6*n,6*n))
        for i in np.where(edge)[0]: pen[6*i:6*i+3,6*i:6*i+3]=np.eye(3)*1e10
        w=eigsh(K+pen.tocsc(),k=9,M=M,sigma=-1e4,return_eigenvectors=False); f=np.sort(np.sqrt(np.abs(w))/2/np.pi); f=f[f>1]
        nu21=nu*E2/E1; d=1-nu*nu21; D1=E1*t**3/12/d; D2=E2*t**3/12/d; H=nu*D2+2*G*t**3/12
        g=sorted(np.pi/2*np.sqrt((D1*(i/a)**4+2*H*(i/a)**2*(j/b)**2+D2*(j/b)**4)/(rho*t)) for i in range(1,7) for j in range(1,7))[:8]
        print(np.round(f[:8],1),'\n',np.round(g,1),' 最大の差 %.2f%%'%(100*np.max(np.abs(f[:8]/np.array(g)-1))))
    plate(.3,.2,30,20,70e9,70e9,70e9/2.6,.3,.003,2700,0); plate(.3,.2,30,20,13e9,.9e9,.8e9,.37,.0028,420,.5)

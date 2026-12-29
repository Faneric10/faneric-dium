function makeRenderer(){
let mode=0;
const track=[[1.04272, 4.38377, 10.35388], [1.1538, 6.92635, 11.18455], [2.07958, 11.49034, 7.05149]];
// DIUM 03 - renderer for the particular single-chain GLB packed by clips.py.
async function createDium(canvas,bytes){
 const gl=canvas.getContext('webgl2',{alpha:true,antialias:true})
 if(!gl)throw Error('WebGL 2 non disponibile')
 const view=new DataView(bytes),n=view.getUint32(12,true)
 const doc=JSON.parse(new TextDecoder().decode(new Uint8Array(bytes,20,n)))
 const data=(idx,Type)=>{const a=doc.bufferViews[idx];return new Type(bytes,28+n+(a.byteOffset||0),a.byteLength/Type.BYTES_PER_ELEMENT)}
 const raw=i=>data(doc.accessors[i].bufferView,({5126:Float32Array,5121:Uint8Array,5123:Uint16Array})[doc.accessors[i].componentType])
 const rig=doc.skins[0],ib=raw(rig.inverseBindMatrices),anim=doc.animations[0],bones=rig.joints.length
 const actions=doc.animations.map(clip=>{
  const paths=doc.nodes.map(()=>({}))
  for(const {target,sampler} of clip.channels)paths[target.node][target.path]=raw(clip.samplers[sampler].output)
  return paths
 })
 let tracks=actions[0]
 const shader=(type,code)=>{
  const obj=gl.createShader(type)
  gl.shaderSource(obj,'#version 300 es\nprecision highp float;\n'+code)
  gl.compileShader(obj)
  if(!gl.getShaderParameter(obj,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(obj))
  return obj
 }
 function program(vs,fs){
  const p=gl.createProgram()
  gl.attachShader(p,shader(gl.VERTEX_SHADER,vs))
  gl.attachShader(p,shader(gl.FRAGMENT_SHADER,fs))
  gl.linkProgram(p)
  if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(p))
  return p
 }
 const camera=`uniform vec4 view;uniform vec2 turn;
 vec4 project(vec3 p){
 vec2 a=-p.zx-view.xy;
 return vec4(mat2(turn.x,turn.y,-turn.y,turn.x)*a*view.zw,-.3*p.y,1.);
 }`
 const skin=program(camera+`
 layout(location=0) in vec3 position;
 layout(location=1) in vec3 normal;
 layout(location=2) in vec2 st;
 layout(location=3) in vec4 joints;
 layout(location=4) in vec4 weights;
 layout(location=5) in vec3 shade;
 layout(std140) uniform Chain{mat4 m[122];};
 out vec3 N,P,C;out vec2 uv;
 void main(){
 mat4 bone=m[int(joints.x)]*weights.x+m[int(joints.y)]*weights.y+
 m[int(joints.z)]*weights.z+m[int(joints.w)]*weights.w;
 P=(bone*vec4(position,1.)).xyz;
 N=mat3(bone)*normal;
 uv=st;C=shade;
 gl_Position=project(P);
 }`,`
 uniform sampler2D pigment,bump,surface;
 uniform float roughness;uniform vec3 tint;uniform int kind;
 in vec3 P,N,C;in vec2 uv;out vec4 frag;
 vec3 light(vec3 n,vec3 l,vec3 c,float r,vec3 rgb){
 float h=max(0.,dot(n,normalize(l+vec3(0,1,0))));
 return rgb*(c*max(0.,dot(n,l))+.033*pow(h,5./(r*r)) / (r*r+.04));
 }
 void main(){
 vec3 n=normalize(N),color=tint;float r=roughness;
 if(kind==1){
 color=pow(texture(pigment,uv).rgb,vec3(2.2));
 r=texture(surface,uv).g;
 vec2 a=dFdx(uv),b=dFdy(uv);
 vec3 d=dFdx(P),e=dFdy(P);
 float signD=sign(a.x*b.y-a.y*b.x);
 vec3 T=normalize(d*b.y-e*a.y)*signD;
 vec3 B=normalize(e*a.x-d*b.x)*signD;
 vec3 t=texture(bump,uv).rgb*2.-1.;
 n=normalize(n+t.x*T-t.y*B);
 }else if(kind==2){color=C;}
 vec3 result=.30*color+light(n,normalize(vec3(-.72,.92,.28)),color,r,vec3(1.,.92,.79))
 +light(n,normalize(vec3(.48,.73,-1.)),color,r,vec3(.46,.51,.57));
 result+=vec3(.11)*pow(1.-clamp(n.y,0.,1.),4.);
 result*=.66+.34*smoothstep(.03,.18,P.y);
 frag=vec4(pow(result/(1.+.27*result),vec3(.455)),1.);
 }`)
 const shadow=program(camera+`
 layout(location=0) in vec4 center;out float strength;
 uniform float density;
 void main(){gl_Position=project(center.xyz+vec3(.09,0.,-.04)*center.y);
 float diameter=center.w+center.y*.25;
 gl_PointSize=density*diameter;
 strength=.17*center.w/diameter*exp(-2.*center.y);
 }`,`
 in float strength;out vec4 frag;
 void main(){float d=length(gl_PointCoord-.5);frag=vec4(.032,.016,.005,strength*(1.-smoothstep(.06,.5,d)));}`)
 const uniform=(p,k)=>gl.getUniformLocation(p,k)
 gl.useProgram(skin)
 for(let i=0;i<3;i++){
  const im=doc.images[doc.textures[i].source]
  const image=await createImageBitmap(new Blob([data(im.bufferView,Uint8Array)],{type:im.mimeType}),{colorSpaceConversion:'none'})
  gl.activeTexture(gl.TEXTURE0+i)
  gl.bindTexture(gl.TEXTURE_2D,gl.createTexture())
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,image)
  gl.generateMipmap(gl.TEXTURE_2D)
  gl.uniform1i(uniform(skin,['bump','pigment','surface'][i]),i)
  image.close()
 }
 const ubo=gl.createBuffer()
 gl.bindBuffer(gl.UNIFORM_BUFFER,ubo)
 gl.bufferData(gl.UNIFORM_BUFFER,bones*64,gl.DYNAMIC_DRAW)
 gl.uniformBlockBinding(skin,gl.getUniformBlockIndex(skin,'Chain'),0)
 gl.bindBufferBase(gl.UNIFORM_BUFFER,0,ubo)
 function attribute(i,a,k,type,usage=gl.STATIC_DRAW){
  const b=gl.createBuffer()
  gl.bindBuffer(gl.ARRAY_BUFFER,b)
  gl.bufferData(gl.ARRAY_BUFFER,a,usage)
  gl.enableVertexAttribArray(i)
  gl.vertexAttribPointer(i,k,type,false,0,0)
  return b
 }
 const blobs=new Float32Array(120*4),vao=gl.createVertexArray()
 gl.bindVertexArray(vao)
 const dots=attribute(0,blobs,4,gl.FLOAT,gl.DYNAMIC_DRAW)
 const draws=doc.meshes.map(m=>{
  const v=gl.createVertexArray()
  gl.bindVertexArray(v)
  const p=m.primitives[0],mat=doc.materials[p.material].pbrMetallicRoughness
  ;['POSITION','NORMAL','TEXCOORD_0','JOINTS_0','WEIGHTS_0','COLOR_0'].forEach((key,i)=>{
   const j=p.attributes[key];if(j==null)return
   attribute(i,raw(j),[3,3,2,4,4,3][i],doc.accessors[j].componentType)
  })
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,gl.createBuffer())
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,raw(p.indices),gl.STATIC_DRAW)
  return ()=>{
   gl.bindVertexArray(v)
   gl.uniform1i(uniform(skin,'kind'),mat.baseColorTexture?1:p.attributes.COLOR_0!=null?2:0)
   gl.uniform3fv(uniform(skin,'tint'),(mat.baseColorFactor||[1,1,1]).slice(0,3))
   gl.uniform1f(uniform(skin,'roughness'),mat.roughnessFactor||.33)
   gl.drawElements(gl.TRIANGLES,doc.accessors[p.indices].count,gl.UNSIGNED_SHORT,0)
  }
 })

 const poses=new Float32Array(bones*16),local=new Float32Array(16),chain=new Float32Array(bones*16)
 function mul(out,o,a,i,b,j){
  for(let col=0;col<16;col+=4)for(let row=0;row<4;row++)
   out[o+col+row]=a[i+row]*b[j+col]+a[i+4+row]*b[j+col+1]+a[i+8+row]*b[j+col+2]+a[i+12+row]*b[j+col+3]
 }
 function pose(frame){
  const k=Math.min(143,Math.floor(frame)),u=frame-k
  for(let i=0;i<bones;i++){
   const {translation:t,rotation:r}=tracks[rig.joints[i]]
   const e=r.length===8?0:4*k,p=t.length===6?0:3*k
   let x=r[e]*(1-u)+r[e+4]*u,y=r[e+1]*(1-u)+r[e+5]*u,z=r[e+2]*(1-u)+r[e+6]*u,w=r[e+3]*(1-u)+r[e+7]*u
   const c=2/(x*x+y*y+z*z+w*w)
   local[0]=1-c*(y*y+z*z);local[1]=c*(x*y+z*w);local[2]=c*(x*z-y*w)
   local[4]=c*(x*y-z*w);local[5]=1-c*(x*x+z*z);local[6]=c*(y*z+x*w)
   local[8]=c*(x*z+y*w);local[9]=c*(y*z-x*w);local[10]=1-c*(x*x+y*y)
   for(let j=0;j<3;j++)local[12+j]=t[p+j]*(1-u)+t[p+3+j]*u
   local[15]=1
   const b=i*16
   if(i===0)chain.set(local)
   else mul(chain,b,chain,b-16,local,0)
   mul(poses,b,chain,b,ib,b)
   if(i<120){
    blobs[4*i]=chain[b+12];blobs[4*i+1]=chain[b+13];blobs[4*i+2]=chain[b+14]
    blobs[4*i+3]=.4*Math.min(1,.1+i*.06,1-(i-98)*.009)
   }
  }
 }
 return function draw(seconds,zoom=1){
  const index=mode===3?0:mode
  tracks=actions[index]
  const f=(seconds%6)*24
  pose(f)
  let [x,y,size]=track[index]
  if(mode===3){
   size=12
   y+=(.5-seconds/30)*23
   x+=.33*Math.sin(seconds*.47)
  }
  const dpr=Math.min(2,window.devicePixelRatio||1)
  const width=Math.max(1,Math.round(canvas.clientWidth*dpr)),height=Math.max(1,Math.round(canvas.clientHeight*dpr))
  if(canvas.width!==width||canvas.height!==height){canvas.width=width;canvas.height=height}
  const rotate=height>width
  const density=zoom*Math.min(Math.max(width,height),Math.min(width,height)*16/9)/size
  gl.viewport(0,0,width,height)
  gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT)
  function setup(p){
   gl.useProgram(p)
   gl.uniform4f(uniform(p,'view'),y,-x,2*density/width,2*density/height)
   gl.uniform2f(uniform(p,'turn'),rotate?0:1,rotate?1:0)
  }
  setup(shadow)
  gl.bindVertexArray(vao)
  gl.uniform1f(uniform(shadow,'density'),density*1.52)
  gl.bindBuffer(gl.ARRAY_BUFFER,dots)
  gl.bufferSubData(gl.ARRAY_BUFFER,0,blobs)
  gl.disable(gl.DEPTH_TEST)
  gl.enable(gl.BLEND)
  gl.blendFuncSeparate(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA,gl.ONE,gl.ONE_MINUS_SRC_ALPHA)
  gl.drawArrays(gl.POINTS,0,120)
  gl.disable(gl.BLEND)
  gl.enable(gl.DEPTH_TEST)
  setup(skin)
  gl.bindBuffer(gl.UNIFORM_BUFFER,ubo)
  gl.bufferSubData(gl.UNIFORM_BUFFER,0,poses)
  for(const draw of draws)draw()
 }
}

return {createDium,setMode(i){mode=i}};
}

const config={
 enabled:true, speed:0.65, dwell:5, width:420, mobileWidth:245,
 anchors:'[data-dium-anchor]', gap:80, zIndex:4,
 fallbackMode:'Passo', pauseLabel:'Pausa DIUM', playLabel:'Riproduci DIUM'
};

export async function mountDium(modelUrl){
 if(!config.enabled||matchMedia('(prefers-reduced-motion: reduce)').matches)return;
 const response=await fetch(modelUrl);
 if(!response.ok)throw Error('DIUM model '+response.status);
 const bytes=await response.arrayBuffer();
 const stage=document.createElement('div');stage.className='dium-stage';stage.setAttribute('aria-hidden','true');
 const canvas=document.createElement('canvas');stage.append(canvas);
 const button=document.createElement('button');button.className='dium-toggle';button.textContent=config.pauseLabel;
 document.body.append(stage,button);
 const engine=makeRenderer();
 let draw;
 try{draw=await engine.createDium(canvas,bytes)}catch(e){stage.remove();button.remove();throw e}
 let paused=false,raf=0,last=0,clock=0,phase=0,index=0,points=[],from,to,mode=-1,dead=false;
 const modes={Passo:0,Olfatto:1,Custode:2};
 function measure(){
  const width=document.documentElement.clientWidth;
  const height=Math.max(document.body.scrollHeight,document.documentElement.scrollHeight);
  stage.style.height=height+'px';stage.style.zIndex=config.zIndex;
  points=[...document.querySelectorAll(config.anchors)].map(el=>{
   const r=el.getBoundingClientRect();
   return {x:r.left+r.width/2+scrollX,y:r.top+r.height/2+scrollY,mode:modes[el.dataset.diumMode]??1,visible:r.width>0&&r.height>0};
  }).filter(p=>p.visible);
  if(!points.length)points=Array.from({length:Math.max(2,Math.ceil(height/Math.max(600,innerHeight)))},(_,i)=>({x:width*(i%2?.72:.28),y:Math.min(height-50,(i+.5)*Math.max(600,innerHeight)),mode:1}));
 }
 function segment(){
  from=points[index%points.length];to=points[(index+1)%points.length];
 }
 const ease=t=>t*t*t*(10+t*(-15+6*t));
 function frame(now){
  if(dead)return;
  raf=requestAnimationFrame(frame);
  const dt=last?Math.min(.06,(now-last)/1000):0;last=now;
  if(paused||document.hidden)return;
  clock+=dt;phase+=dt;
  const distance=Math.hypot(to.x-from.x,to.y-from.y);
  const travel=Math.max(2,distance/Math.max(30,config.speed*220));
  if(phase>=travel+config.dwell){phase=0;index++;segment()}
  const moving=phase<travel;
  const t=moving?ease(Math.min(1,phase/travel)):1;
  const nextMode=moving?0:to.mode;
  if(nextMode!==mode){mode=nextMode;engine.setMode(mode)}
  const x=from.x+(to.x-from.x)*t,y=from.y+(to.y-from.y)*t;
  const size=innerWidth<700?config.mobileWidth:config.width;
  canvas.style.width=Math.min(size,innerWidth*.88)+'px';
  const margin=config.gap;
  canvas.style.left=Math.max(0,Math.min(innerWidth-canvas.offsetWidth,x-canvas.offsetWidth/2+margin))+'px';
  canvas.style.top=(y-canvas.offsetHeight/2)+'px';
  canvas.style.transform=to.x<from.x?'scaleX(-1)':'none';
  draw(clock%6);
 }
 measure();segment();
 const observer=new ResizeObserver(()=>{measure();segment()});observer.observe(document.body);
 window.addEventListener('resize',measure);
 button.onclick=()=>{paused=!paused;button.textContent=paused?config.playLabel:config.pauseLabel;last=0};
 raf=requestAnimationFrame(frame);
 return ()=>{dead=true;cancelAnimationFrame(raf);observer.disconnect();window.removeEventListener('resize',measure);stage.remove();button.remove()};
}

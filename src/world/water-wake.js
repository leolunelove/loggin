import * as THREE from 'three';
import {COMMON} from '../oilpaint/common.js';

const MAX_WAVES=12,MAX_DROPS=96,MAX_CROWNS=4;
const clamp=THREE.MathUtils.clamp;
const waveLife=s=>.70+1.03*s;
const V=(x=0,y=0,z=0)=>new THREE.Vector3(x,y,z);

// Draw each pressure wave in the water's own paint, including the dark trough
// behind the crest. The shore and every solid object mask it in the depth pass.
export const WATER_WAVES=`
uniform int uWaveCount;
uniform vec4 uWave[${MAX_WAVES}];
vec3 disturbedWater(vec3 c,vec3 world,float sunlight){
  for(int i=0;i<${MAX_WAVES};i++){
    if(i>=uWaveCount)break;
    vec4 wave=uWave[i];
    float age=wave.z,force=wave.w,life=.70+1.03*force;
    vec2 d=world.xz-wave.xy-vec2(.018,.22)*age;
    d.y*=.91;
    float r=length(d),edge=.06+age*(.77+.47*force);
    if(r>edge+.15)continue;
    float grain=sin(world.x*19.+world.z*14.)*.012+sin(d.x*15.-d.y*21.)*.010;
    float behind=edge-r+grain;
    float width=.043+force*.029;
    float front=1.-smoothstep(.011,width,abs(behind));
    float trough=1.-smoothstep(.02,width*1.65,abs(behind-.080-.032*force));
    float inner=(1.-smoothstep(.012,width*.85,abs(behind-.20-.08*force)))*smoothstep(.09,.28,age);
    float broken=.79+.21*sin(d.x*13.+sin(d.y*13.)+wave.x);
    float fade=(1.-smoothstep(life*.33,life,age))*(.44+.50*force);
    c*=1.-.26*fade*trough;
    c=mix(c,vec3(.77,.86,.78)*(.74+.26*sunlight),fade*broken*(front+.56*inner));
  }
  return c;
}`;

function crownGeometry(){
  const xyz=[],values=[];
  function point(a,r,y){return [Math.cos(a)*r,y,Math.sin(a)*r];}
  const tri=(a,b,c,fa,fb,fc)=>{xyz.push(...a,...b,...c);values.push(fa,fb,fc);};
  // Four torn sheets flare out and fold back into the water. Each has a
  // scalloped, pale lip and tapers to the water at both ends.
  for(const [start,span,loft] of [[.08,1.62,.96],[1.83,1.21,.70],[3.40,1.42,.84],[5.06,1.01,.57]]){
    let last;
    for(let i=0;i<=10;i++){
      const t=i/10,a=start+span*t;
      const envelope=Math.sin(Math.PI*t)**.67;
      const height=.075+loft*envelope*(.72+.19*Math.sin(a*9)+.08*Math.cos(a*17));
      const rim=1+.095*Math.sin(a*7)+.07*height;
      const row=[point(a,.47+.05*Math.sin(a*3),0),point(a,rim-.19,height*.60),
        point(a,rim,height),point(a,rim+.04,height*.96)];
      if(last){
        const foam=[.10,.44,.89,1];
        for(let k=0;k<3;k++){
          tri(last[k],row[k],row[k+1],foam[k],foam[k],foam[k+1]);
          tri(last[k],row[k+1],last[k+1],foam[k],foam[k+1],foam[k+1]);
        }
      }
      last=row;
    }
  }
  const geo=new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.Float32BufferAttribute(xyz,3));
  geo.setAttribute('aFoam',new THREE.Float32BufferAttribute(values,1));
  return geo;
}

function waterMaterial(shared,sheet){
  return new THREE.ShaderMaterial({glslVersion:THREE.GLSL3,uniforms:shared,side:THREE.DoubleSide,transparent:true,forceSinglePass:true,depthWrite:false,
    vertexShader:`out vec3 vSplash;out float vFoam;${sheet?'in float aFoam;':''}
    void main(){vec4 p=modelMatrix*instanceMatrix*vec4(position,1.);vSplash=p.xyz;
      vFoam=${sheet?'aFoam':'.15+.83*max(dot(normal,normalize(vec3(-.36,.86,.36))),0.)'};gl_Position=projectionMatrix*viewMatrix*p;}`,
    fragmentShader:`${COMMON}
    in vec3 vSplash;in float vFoam;layout(location=0) out vec4 outC;
    void main(){float sun=woodSunAt(vSplash+vec3(0.,.16,0.));
      float grain=.5+.5*sin(vSplash.x*62.+sin(vSplash.z*47.)+vSplash.y*34.);
      float lip=smoothstep(.72,.97,vFoam+.09*grain);
      vec3 c=mix(vec3(.20,.39,.36),vec3(.55,.72,.65),vFoam)*(.75+.25*sun);
      c=mix(c,vec3(.86,.92,.84),lip*(.59+.34*grain));
      float alpha=${sheet?'.10+.20*vFoam+.53*lip*(.5+.5*grain)':'.34+.37*vFoam+.26*lip'};
      outC=vec4(hazed(c,vSplash),alpha);}`});
}

export class WaterWake {
  constructor(shared,surfaceAt,random=Math.random){
    this.surfaceAt=surfaceAt;this.random=random;
    this.waves=[];this.crowns=[];this.drops=[];
    this.uniforms={uWaveCount:{value:0},uWave:{value:Array.from({length:MAX_WAVES},()=>new THREE.Vector4())}};
    this.group=new THREE.Group();this.group.name='river splashes';this.group.visible=false;
    this.spray=new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1,1),waterMaterial(shared,false),MAX_DROPS);
    this.sheets=new THREE.InstancedMesh(crownGeometry(),waterMaterial(shared,true),MAX_CROWNS);
    for(const mesh of [this.spray,this.sheets]){
      mesh.frustumCulled=false;mesh.count=0;mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);this.group.add(mesh);
    }
    this.sheets.renderOrder=2;this.spray.renderOrder=3;
    this.dummy=new THREE.Object3D();
  }
  ring(point,power){
    if(this.waves.length===MAX_WAVES)this.waves.shift();
    this.waves.push({x:point.x,z:point.z,age:0,power});
  }
  disturb(point,power,velocity,entry=false){
    if(!Number.isFinite(point.y))return;
    const force=clamp(power,.08,1),rand=this.random;
    this.ring(point,force);
    if(entry){
      if(this.crowns.length===MAX_CROWNS)this.crowns.shift();
      this.crowns.push({point:point.clone(),force,age:0,turn:rand()*6.28,life:.16+force*.31});
    }
    const count=Math.round((entry?6:2)+(entry?40:12)*force);
    for(let i=0;i<count;i++){
      const a=(i+rand()*.86)/count*2*Math.PI,r=.055+force*.14;
      const outward=(.43+rand()*1.78)*(.46+force*.83),up=(1.6+rand()*2.9)*(.32+force*.67);
      if(this.drops.length===MAX_DROPS)this.drops.shift();
      this.drops.push({x:point.x+Math.cos(a)*r,y:point.y+.025,z:point.z+Math.sin(a)*r,
        vx:Math.cos(a)*outward+clamp(velocity?.x||0,-4,4)*.19,vy:up,vz:Math.sin(a)*outward+.16+clamp(velocity?.z||0,-4,4)*.19,
        age:0,r:(.010+rand()*.020)*(.70+force*.55),echo:entry&&i%10===0});
    }
  }
  update(dt){
    if(!dt)return;
    const transform=this.dummy;
    for(let i=this.waves.length-1;i>=0;i--){
      const w=this.waves[i];w.age+=dt;if(w.age>waveLife(w.power))this.waves.splice(i,1);
    }
    for(let i=this.crowns.length-1;i>=0;i--){
      const c=this.crowns[i];c.age+=dt;if(c.age>=c.life)this.crowns.splice(i,1);
    }
    this.crowns.forEach((c,i)=>{
      const t=c.age/c.life,size=(.12+c.force*.24)+t*(.16+c.force*.65);
      transform.position.copy(c.point);transform.position.y-=.027;
      transform.rotation.set(0,c.turn,0);transform.scale.set(size,Math.sin(Math.PI*t)**.75*(.075+.47*c.force),size);
      transform.updateMatrix();this.sheets.setMatrixAt(i,transform.matrix);
    });
    for(let i=this.drops.length-1;i>=0;i--){
      const d=this.drops[i];d.age+=dt;d.x+=d.vx*dt;d.z+=d.vz*dt;
      d.y+=d.vy*dt-6*dt*dt;d.vy-=12*dt;
      const water=this.surfaceAt(d.x,d.z);
      if((d.vy<0&&d.y<=water+.008)||d.age>1){
        if(d.echo&&Number.isFinite(water))this.ring(V(d.x,water,d.z),.10);
        this.drops.splice(i,1);
      }
    }
    this.drops.forEach((d,i)=>{
      transform.position.set(d.x,d.y,d.z);
      transform.rotation.set(Math.atan2(d.vz,Math.abs(d.vy)+.2),d.x,-Math.atan2(d.vx,Math.abs(d.vy)+.2));
      transform.scale.set(d.r,d.r*(1.18+.24*Math.abs(d.vy)),d.r*.80);transform.updateMatrix();this.spray.setMatrixAt(i,transform.matrix);
    });
    this.spray.count=this.drops.length;this.sheets.count=this.crowns.length;
    this.spray.instanceMatrix.needsUpdate=this.spray.count>0;this.sheets.instanceMatrix.needsUpdate=this.sheets.count>0;
    this.group.visible=!!(this.spray.count||this.sheets.count);
    this.uniforms.uWaveCount.value=this.waves.length;
    this.waves.forEach((w,i)=>this.uniforms.uWave.value[i].set(w.x,w.z,w.age,w.power));
  }
}

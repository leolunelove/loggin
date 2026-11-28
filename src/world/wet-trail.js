import * as THREE from 'three';
import {COMMON} from '../oilpaint/common.js';

const V=(x=0,y=0,z=0)=>new THREE.Vector3(x,y,z);
const {clamp,smoothstep}=THREE.MathUtils;
const PRINTS=160,DROPS=28;
const sides=['l','r'];

function bootMarks(shared,clock){
  const geometry=new THREE.PlaneGeometry(.184,.349);
  const ink=new THREE.InstancedBufferAttribute(new Float32Array(PRINTS*4),4);
  ink.setUsage(THREE.DynamicDrawUsage);geometry.setAttribute('aPrint',ink);
  const material=new THREE.ShaderMaterial({glslVersion:THREE.GLSL3,uniforms:{...shared,uMarkClock:clock},
    transparent:true,depthWrite:false,side:THREE.DoubleSide,forceSinglePass:true,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1,
    vertexShader:`in vec4 aPrint;out vec2 vSole;flat out vec4 vPrint;out vec3 vWorld;
      void main(){vPrint=aPrint;vSole=uv*2.-1.;vec4 p=modelMatrix*instanceMatrix*vec4(position,1.);
        vWorld=p.xyz;gl_Position=projectionMatrix*viewMatrix*p;}`,
    fragmentShader:`${COMMON}
      uniform float uMarkClock;in vec2 vSole;flat in vec4 vPrint;in vec3 vWorld;layout(location=0) out vec4 outC;
      void main(){
        float age=uMarkClock-vPrint.x,wet=vPrint.y,seed=vPrint.w;
        float life=40.+62.*wet;
        if(age>=life||wet<=0.)discard;
        vec2 p=vec2(vSole.x*vPrint.z,vSole.y);
        float grain=texture(tNoise,p*vec2(.75,1.45)+seed).g;
        // The outside edge carries through the waist; the instep leaves a gap.
        float heel=length((p-vec2(-.035,-.62))/vec2(.72,.325));
        float toe=length((p-vec2(.045,.39))/vec2(.90,.57));
        float waist=length((p-vec2(-.31,-.12))/vec2(.45,.40));
        float outline=min(min(heel,toe),waist);
        float edge=1.-smoothstep(.86,1.04,outline+(grain-.5)*.18);
        float groove=abs(fract(p.y*3.9+.30*abs(p.x)+seed*.08)-.50);
        float tread=smoothstep(.06,.17,groove);
        float instep=smoothstep(-.4,-.06,p.y)*(1.-smoothstep(-.06,.17,p.y))*smoothstep(.02,.57,p.x);
        float drying=1.-smoothstep(life*.24,life,age);
        float damp=wet*drying;
        float grainEdge=smoothstep(.30-damp*.20,.59-damp*.27,grain+.15*tread);
        float alpha=edge*(1.-instep)*drying*grainEdge*mix(.23,.83,wet)*mix(.38+.29*wet,1.,tread);
        if(alpha<.012)discard;
        float sheen=smoothstep(.31,.74,grain)*(.36+.64*smoothstep(-.8,.56,-p.x+p.y*.45));
        float rim=(smoothstep(.70,.92,outline)+.36*(1.-tread))*sheen*wet*exp(-age*.067);
        vec3 stain=mix(vec3(.047,.053,.048),vec3(.48,.54,.50),clamp(rim,0.,1.));
        outC=vec4(hazed(stain,vWorld),alpha);
      }`});
  return new THREE.InstancedMesh(geometry,material,PRINTS);
}

function clothDrops(shared){
  const material=new THREE.ShaderMaterial({glslVersion:THREE.GLSL3,uniforms:shared,transparent:true,depthWrite:false,
    vertexShader:`out vec3 vWorld;out float vEdge;
      void main(){vec4 p=modelMatrix*instanceMatrix*vec4(position,1.);vWorld=p.xyz;
        vEdge=dot(normal,vec3(-.52,.64,.52));gl_Position=projectionMatrix*viewMatrix*p;}`,
    fragmentShader:`${COMMON}
      in vec3 vWorld;in float vEdge;layout(location=0) out vec4 outC;
      void main(){float rim=smoothstep(-.15,.58,vEdge);
        vec3 c=mix(vec3(.16,.27,.26),vec3(.77,.86,.80),rim);
        outC=vec4(hazed(c,vWorld),.52+.40*rim);}`});
  return new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1,0),material,DROPS);
}

export class WetTrail {
  constructor(shared,bootPress=null,random=Math.random){
    this.bootPress=bootPress;this.random=random;this.clock={value:0};this.group=new THREE.Group();this.group.name='river-water-on-the-trail';
    this.prints=bootMarks(shared,this.clock);this.spray=clothDrops(shared);
    for(const mesh of [this.prints,this.spray]){
      mesh.count=0;mesh.frustumCulled=false;mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);mesh.renderOrder=7;this.group.add(mesh);
    }
    this.matrix=new THREE.Matrix4();this.dummy=new THREE.Object3D();this.reset();
  }

  reset(){
    if(this.bootPress)this.bootPress.uBootCount.value=0;
    this.pressIndex=0;this.pressUntil=0;
    this.prints.count=0;this.spray.count=0;this.group.visible=false;this.drops=[];this.next=0;this.until=0;
    this.dripDue=0;this.phase=null;this.locked={l:false,r:false};this.last={l:null,r:null};this.grounded=true;
  }

  stamp(side,point,normal,forward,wet){
    forward=forward.clone().projectOnPlane(normal).normalize();
    if(forward.lengthSq()<.9)return;
    const matrix=this.matrix.makeBasis(forward.clone().cross(normal),forward,normal).setPosition(point);
    const i=this.next;this.prints.setMatrixAt(i,matrix);this.prints.instanceMatrix.needsUpdate=true;
    const ink=this.prints.geometry.getAttribute('aPrint');
    ink.setXYZW(i,this.clock.value,wet,side==='l'?1:-1,this.random()*13);ink.needsUpdate=true;
    this.prints.count=Math.max(this.prints.count,i+1);this.next=(i+1)%PRINTS;
    this.until=Math.max(this.until,this.clock.value+40+62*wet);
    const grass=this.bootPress;
    if(grass){
      const boots=grass.uBoots.value;
      this.pressUntil=this.clock.value+2.45;
      boots[this.pressIndex].set(point.x,point.y,point.z,this.pressUntil);
      grass.uBootCount.value=Math.max(grass.uBootCount.value,this.pressIndex+1);this.pressIndex=(this.pressIndex+1)%boots.length;
    }
  }

  footprints(p,man,anim,moving,onTrail){
    const water=p.water,beat=anim.phase<.5?0:1,previous=this.phase;
    this.phase=beat;
    const walking=moving&&p.grounded&&!water.wet&&!p.crossing&&!p.balance;
    for(const [i,side] of sides.entries()){
      const planted=!!anim.lock?.[side],strike=(previous!==beat&&beat===i)||(planted&&!this.locked[side])||!this.grounded;
      this.locked[side]=planted;
      if(!walking||!strike||water.soles[side]<.065||(this.grounded&&p.actualSpeed<.14))continue;
      const ankle=man.bones['foot_'+side].getWorldPosition(V()),ball=man.bones['ball_'+side].getWorldPosition(V());
      const forward=ball.clone().sub(ankle).setY(0).normalize();
      if(forward.lengthSq()<.9)forward.copy(p.facing());
      const centre=ankle.clone().lerp(ball,.47);
      const hit=p.ground(centre.x,centre.z,centre.y+.16,.49);
      if(!hit||hit.normal.y<.58||hit.collider?.parent()?.isDynamic()||p.waterAt(centre.x,centre.z)>hit.y+.012)continue;
      if(Math.min(ankle.y-.075,ball.y-.025)-hit.y>.12)continue;
      const prior=this.last[side];
      if(this.grounded&&prior&&Math.hypot(centre.x-prior.x,centre.z-prior.z)<.205)continue;
      const soil=hit.collider?.shapeType()===p.R.ShapeType.HeightField;
      // The litter is painted on a 3–10 cm layer over the heightfield, and
      // connected dirt paths have their own surface just above that layer.
      const bare=Number.isFinite(p.waterAt(centre.x,centre.z));
      centre.y=soil?Math.max(hit.y,p.bankHeightAt(centre.x,centre.z))+(onTrail?.119:bare?.013:.107):hit.y+.009;
      const wet=water.printFrom(side);
      this.stamp(side,centre,hit.normal,forward,wet);this.last[side]=centre;
      p.events.push({kind:'dampStep',point:centre,wet});
    }
    this.grounded=p.grounded;
  }

  release(p,bones){
    const water=p.water,side=this.random()<.5?'l':'r',away=p.facing(),left=V(away.z,0,-away.x);
    const ankle=bones['foot_'+side].getWorldPosition(V()),knee=bones['calf_'+side].getWorldPosition(V());
    const fullness=clamp((water.dampHem-.08)/.66,0,1);
    let tip=ankle.clone().lerp(knee,Math.min(.94,fullness)*(.3+.65*this.random()));
    if(water.dampHem>.47&&this.random()<.38){
      const hip=bones.pelvis.getWorldPosition(V());
      tip=knee.lerp(hip,clamp((water.dampHem-.43)/.55,.05,.71)*(.52+.46*this.random()));
    }
    tip.addScaledVector(left,(side==='l'?1:-1)*(.078+.035*this.random())).addScaledVector(away,(this.random()-.5)*.085);
    const vx=p.vel.x*.40+(this.random()-.5)*.22,vz=p.vel.z*.40+(this.random()-.5)*.22;
    const dt=Math.sqrt(2*Math.max(.06,tip.y-p.feet.y)/9.2);
    const hit=p.ground(tip.x+dt*vx,tip.z+dt*vz,tip.y+.03,2.1);
    if(!hit||tip.y<hit.y+.035)return;
    const r=.010+.0075*this.random();
    this.drops.push({point:tip,vx,vz,vy:-.08,floor:hit.y+.008,r,landed:0});
  }

  update(dt,p,man,anim,{walking=true,onTrail=false,rain=0}={}){
    if(dt<=0)return;
    this.clock.value+=dt*(1+2.1*rain);
    if(this.bootPress){
      this.bootPress.uPressTime.value=this.clock.value;
      if(this.clock.value>=this.pressUntil){this.bootPress.uBootCount.value=0;this.pressIndex=0;}
    }
    if(this.prints.count&&this.clock.value>=this.until){this.prints.count=0;this.next=0;}
    const water=p.water;
    if(water.soles.l>=.065||water.soles.r>=.065)this.footprints(p,man,anim,walking,onTrail);
    else{this.phase=null;this.grounded=p.grounded;this.last.l=this.last.r=null;}
    if(!water.wet&&water.dripping>.07){
      this.dripDue-=dt;
      if(this.dripDue<=0&&this.drops.length<DROPS){
        this.release(p,man.bones);
        this.dripDue=(.68+.71*this.random())/(.5+4.1*water.dripping**1.55);
      }
    }else this.dripDue=0;
    this.spray.count=0;
    for(let i=this.drops.length-1;i>=0;i--){
      const d=this.drops[i],pos=d.point;
      if(pos.y>d.floor){
        d.vy-=9.2*dt;pos.x+=d.vx*dt;pos.z+=d.vz*dt;pos.y=Math.max(d.floor,pos.y+d.vy*dt);
        this.dummy.scale.set(d.r,d.r*(1.12+.68*Math.min(3,-d.vy)),d.r);
      }else{
        d.landed+=dt;if(d.landed>=.13){this.drops.splice(i,1);continue;}
        const s=d.r*(1.7+9*d.landed)*(1-smoothstep(d.landed,.055,.13));
        this.dummy.scale.set(s,.002,s);
      }
      this.dummy.position.copy(pos);this.dummy.updateMatrix();
      this.spray.setMatrixAt(this.spray.count++,this.dummy.matrix);
    }
    if(this.spray.count)this.spray.instanceMatrix.needsUpdate=true;
    this.group.visible=!!(this.prints.count||this.spray.count);
  }
}

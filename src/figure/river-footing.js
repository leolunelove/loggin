import * as THREE from 'three';
import {PLAYER_GROUPS} from '../world/woodland-physics.js';

const {clamp,lerp,damp,smoothstep}=THREE.MathUtils;
const V=(x=0,y=0,z=0)=>new THREE.Vector3(x,y,z);
const up=V(0,1,0);

// One stride of the bank search uses the same terrain and solid objects as the
// player. A beam over the water can block the direct line to an otherwise dry bank.
function clearStride(p,ray,from,dir){
  ray.origin={x:from.x,y:from.y+.72,z:from.z};ray.dir=dir;
  return !p.world.castRay(ray,.50,true,p.R.QueryFilterFlags.EXCLUDE_SENSORS,PLAYER_GROUPS,p.collider);
}
function bankFrom(p,origin,previous){
  const along=p.riverTangent?.(origin.z)??V(0,0,1);
  const across=V(along.z,0,-along.x),ray=new p.R.Ray(V(),V());
  let best=null,cost=Infinity;
  for(const side of [-1,1])for(const angle of [0,.40,-.40,.79,-.79]){
    const dir=across.clone().multiplyScalar(side).applyAxisAngle(up,angle);
    const pos=origin.clone();pos.y=p.bankHeightAt(pos.x,pos.z);
    let dry=0,grade=0;
    for(let i=1;i<=26;i++){
      const x=origin.x+dir.x*i*.43,z=origin.z+dir.z*i*.43,y=p.bankHeightAt(x,z);
      const rise=y-pos.y;
      if(rise>.41||!clearStride(p,ray,pos,dir))break;
      grade+=Math.max(0,rise-.10);pos.set(x,y,z);
      dry=p.waterAt(x,z)<y+.015?dry+1:0;
      if(dry<2)continue;
      const score=i*.43+grade*.85+Math.abs(angle)*.22+(previous&&dir.dot(previous)>.80?3:0);
      if(score<cost){best=pos.clone();cost=score;}
      break;
    }
  }
  return best;
}
function findBank(p,previous){
  if(!p.bankHeightAt)return null;
  const direct=bankFrom(p,p.feet,previous);
  if(direct)return direct;
  // A fork or a rock can hem him in on both sides. Take a short walk along
  // the current only after finding a clear way ashore from that point.
  const along=p.riverTangent?.(p.feet.z)??V(0,0,1),ray=new p.R.Ray(V(),V());
  let waypoint=null,cost=Infinity;
  for(const side of [-1,1]){
    const dir=along.clone().multiplyScalar(side),pos=p.feet.clone();pos.y=p.bankHeightAt(pos.x,pos.z);
    for(let i=1;i<=7;i++){
      if(!clearStride(p,ray,pos,dir))break;
      const before=pos.y;pos.addScaledVector(dir,.43);pos.y=p.bankHeightAt(pos.x,pos.z);
      if(pos.y-before>.41)break;
      if(i!==3&&i!==5&&i!==7)continue;
      const end=bankFrom(p,pos,previous);
      if(end){const distance=i*.43+pos.distanceTo(end);if(distance<cost){cost=distance;waypoint=pos.clone();}break;}
    }
  }
  return waypoint;
}

export class RiverFooting {
  constructor(){
    this.before=V();this.walkVelocity=V();
    this.reset();
  }
  reset(){
    this.walkVelocity.set(0,0,0);
    this.sampled=false;this.wet=false;this.level=-Infinity;this.depth=0;this.weight=0;this.raise=0;
    this.plants=null;this.impact=0;this.plantAge=Infinity;this.catchAge=Infinity;
    this.shore=null;this.seekBank=false;this.stall=0;
    this.beat=null;this.travel=0;this.deepest=0;this.exitPending=false;this.dryAge=Infinity;this.dryClothes();
  }

  observe(dt,p,wasGrounded,downward,airTime){
    const {feet,waterAt}=p,level=waterAt(feet.x,feet.z),depth=Math.max(0,level-feet.y);
    const vertical=Math.max(0,(this.before.y-feet.y)/dt);
    const falling=(!wasGrounded||airTime>.055)&&Math.max(downward,vertical)>1.15;
    const beforeLevel=waterAt(this.before.x,this.before.z);
    const speed=Math.hypot(feet.x-this.before.x,feet.z-this.before.z)/dt;
    if(!this.wet&&depth>.018){
      this.wet=true;this.deepest=0;this.exitPending=false;this.dryAge=Infinity;this.beat=null;this.travel=0;
      const bedDepth=p.bankHeightAt?Math.max(0,level-p.bankHeightAt(feet.x,feet.z)):1;
      const impact=falling?clamp(.19+.083*Math.max(downward,vertical)+.07*p.load,.27,1)*lerp(.43,1,smoothstep(bedDepth,.025,.58))
        :clamp(.10+speed*.085,.12,.41);
      // Place the impact on the part of the surface the boot actually crossed.
      const prior=this.before.y-beforeLevel;
      const t=Number.isFinite(prior)&&prior>0?clamp(prior/(prior+depth),0,1):1;
      const point=this.before.clone().lerp(feet,t);
      const surface=waterAt(point.x,point.z);point.y=Number.isFinite(surface)?surface:level;
      const alreadySubmerged=!this.sampled&&this.before.y<beforeLevel-.018;
      if(!alreadySubmerged)p.events.push({kind:'waterEntry',point,impact,falling,velocity:V(p.vel.x,0,p.vel.z)});
      this.plants=null;this.impact=falling?impact:0;this.catchAge=falling?0:Infinity;this.plantAge=Infinity;
      this.seekBank=falling&&bedDepth>.23;this.shore=null;this.stall=0;
    }else if(this.wet&&level<feet.y-.035){
      this.wet=false;this.exitPending=this.deepest>.30&&p.grounded;this.beat=null;this.travel=0;
      if(!p.grounded){this.shore=null;this.seekBank=false;}
    }
    if(this.wet)this.deepest=Math.max(this.deepest,depth);
    if(this.exitPending&&!this.shore&&p.grounded){this.dryAge=0;this.exitPending=false;}
    this.dryAge+=dt;
    this.sampled=true;this.level=level;this.depth=depth;
    if(Number.isFinite(this.catchAge)){
      this.catchAge+=dt;
      if(this.wet&&p.grounded&&!Number.isFinite(this.plantAge))this.plantAge=0;
      if(this.catchAge>2&&!this.wet)this.catchAge=Infinity;
    }
    if(Number.isFinite(this.plantAge))this.plantAge+=dt;
    const nearWater=!p.grounded&&downward>.8&&Number.isFinite(level)
      ?1-smoothstep(feet.y-level,.10,.46+Math.min(8,downward)*.05):0;
    const w=this.wet?.25+.75*smoothstep(depth,.035,.65):0;
    this.weight=damp(this.weight,w,this.wet?12:6,dt);
    this.raise=damp(this.raise,Math.max(w,nearWater*.90),this.wet||nearWater?14:4.7,dt);
    if(this.raise<.002)this.raise=0;
    if(this.weight<.002)this.weight=0;
    if(this.wet&&p.grounded)this.travel+=Math.min(.18,speed*dt);
    if(this.wet&&depth>0){
      const splash=this.catchStrength();
      const line=depth+.055+.23*splash;
      this.dampHem=Math.max(this.dampHem,line);
      const soak=.25+.75*smoothstep(line,.06,.76);
      this.wetStrength=Math.max(this.wetStrength,Math.min(soak,this.wetStrength+dt*3.6));
      const sole=Math.min(1,.55+depth*3.8);
      for(const side of ['l','r'])this.soles[side]=Math.max(this.soles[side],Math.min(sole,this.soles[side]+dt*5.5));
      this.dripping=Math.max(this.dripping,Math.min(soak,this.dripping+dt*2.9));
    }
  }

  dryClothes(){
    this.wetStrength=0;this.dampHem=0;this.dripping=0;this.soles={l:0,r:0};
  }

  dry(dt,heat,shelter=0){
    if(this.wet||dt<=0)return;
    const warmth=clamp(heat,0,1),cover=clamp(shelter,0,1);
    this.wetStrength=Math.max(0,this.wetStrength-dt*(.0038+.0019*cover+.048*warmth));
    this.dampHem=this.wetStrength?Math.max(.04,this.dampHem-dt*(.0012+.017*warmth)):0;
    this.dripping=Math.min(this.wetStrength,Math.max(0,this.dripping-dt*(.014+.052*warmth)));
    for(const side of ['l','r'])this.soles[side]=Math.max(0,this.soles[side]-dt*(.0042+.056*warmth));
  }

  printFrom(side){
    const before=this.soles[side];
    if(before<.065)return 0;
    this.soles[side]=Math.max(0,before-(.008+.014*before));
    return before;
  }

  cuffStrength(){
    return Number.isFinite(this.dryAge)?smoothstep(this.dryAge,.07,.25)*(1-smoothstep(this.dryAge,.56,.91)):0;
  }

  catchStrength(){
    if(!this.impact)return 0;
    const catchWater=Math.exp(-this.catchAge*4.8);
    const plant=Number.isFinite(this.plantAge)?(1-Math.exp(-this.plantAge*25))*Math.exp(-this.plantAge*4.8):0;
    return this.impact*Math.max(catchWater,plant);
  }

  move(dt,p,want,input,camYaw){
    const working=input.facingYaw!=null||input.aimHeld||input.swingPressed||input.interactPressed||input.workStep||input.blockJump||input.cartSpeed;
    if(want.mag>.10||working){this.seekBank=false;this.shore=null;}
    else if(this.seekBank&&this.plantAge>.48){
      this.shore=findBank(p,null);this.seekBank=false;
    }
    const manual=want.mag>.05,direction=manual?want.dir.clone():V();
    if(this.shore){
      direction.copy(this.shore).sub(p.feet).setY(0);
      if(direction.length()<.15){this.shore=null;this.seekBank=this.wet;direction.set(0,0,0);}
      else{
        direction.normalize();this.stall=p.actualSpeed<.16?this.stall+dt:0;
        if(this.stall>.55){this.shore=findBank(p,direction);this.stall=0;}
      }
    }
    const anim=p.anim,strafe=!this.shore&&!!input.strafe;
    if(p.mode!=='wade')this.walkVelocity.set(p.vel.x,0,p.vel.z);
    if(p.mode!=='wade'||p.strafe!==strafe){
      anim.enter(anim.locoState({strafe}),.18);p.mode='wade';p.strafe=strafe;
    }
    const pace=lerp(1.73,.92,smoothstep(this.depth,.05,.85))*(1-.10*p.load);
    const settle=Number.isFinite(this.plantAge)?lerp(.38,1,smoothstep(this.plantAge,0,.48)):1;
    const target=manual?Math.min(want.speed,pace*Math.min(1,want.mag*1.45)):this.shore?Math.min(pace,1.18):0;
    // The controller projects a stride onto the riverbed. Feeding that shorter
    // displacement back as the next request repeatedly brakes him on a slope.
    const velocity=this.walkVelocity;
    velocity.add(direction.clone().multiplyScalar(target*settle).sub(velocity).clampLength(0,dt*(target?4.1:7.8)));
    if(strafe||direction.lengthSq()>.01){
      const heading=strafe?(input.facingYaw??camYaw):Math.atan2(direction.x,direction.z);
      p.yaw=p.turnToward(p.yaw,heading,5.5,dt);
    }
    p.speed=velocity.length();
    const angle=Math.atan2(velocity.x,velocity.z)-p.yaw;
    p.moveAngle=strafe?Math.atan2(Math.sin(angle),Math.cos(angle)):0;
    if(!target&&p.speed<.028){
      const support=p.ground(p.feet.x,p.feet.z,p.feet.y+.10,.16);
      if(support){
        p.vel.set(0,0,0);p.moveCapsule(dt,V(),p.kcc);p.speed=0;return;
      }
    }
    p.step(dt,velocity);p.speed=p.actualSpeed;
  }

  bootfall(p,man,phase){
    if(!this.wet||!p.grounded||p.balance||p.crossing){this.beat=null;return;}
    const beat=phase<.5?0:1,old=this.beat;this.beat=beat;
    if(old==null||old===beat||this.travel<.20||p.actualSpeed<.12)return;
    this.travel=0;
    const side=beat===0?'l':'r',point=man.bones['foot_'+side].getWorldPosition(V());
    const level=p.waterAt(point.x,point.z);if(!Number.isFinite(level)||point.y>level+.13)return;
    point.y=level;
    p.events.push({kind:'waterStep',point,impact:clamp(.17+this.depth*.22+p.actualSpeed*.10,.20,.51),velocity:V(p.vel.x,0,p.vel.z)});
  }
}

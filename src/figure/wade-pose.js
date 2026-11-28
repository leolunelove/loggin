import * as THREE from 'three';
import {palmOn} from './hand-contact.js';

const V=(x=0,y=0,z=0)=>new THREE.Vector3(x,y,z);
const {clamp,smoothstep}=THREE.MathUtils;
const at=bone=>bone.getWorldPosition(V());

export function wadePosture(player,man,anim){
  const water=player.water,w=water.weight;
  if(!w)return;
  const b=man.bones,dir=player.facing(),left=V(dir.z,0,-dir.x);
  const catchWeight=water.catchStrength(),motion=clamp(player.actualSpeed/1.12,0,1);
  const phase=(anim.phase||0)*Math.PI*2,rock=Math.sin(phase)*motion;
  const boots=[at(b.foot_l),at(b.foot_r)];
  if(player.grounded&&water.impact&&water.plantAge<.47&&!water.plants){
    water.plants=boots.map((start,i)=>{
      const sign=i?-1:1,end=start.clone().addScaledVector(dir,sign*.105).addScaledVector(left,sign*.068);
      const floor=player.ground(end.x,end.z,player.feet.y+.42,1.05);
      end.y=(floor?.y??player.feet.y)+.087;
      return {start:start.clone(),end,origin:player.feet.clone()};
    });
  }
  const hips=at(b.pelvis);
  hips.y-=w*(.035+.145*catchWeight+.026*Math.abs(rock));
  hips.addScaledVector(left,w*(.075*catchWeight+.026*rock));
  b.pelvis.position.copy(b.pelvis.parent.worldToLocal(hips));b.pelvis.updateMatrixWorld(true);
  anim.rotateWorld(b.spine_01,left,w*(.09+.24*catchWeight));
  anim.rotateWorld(b.spine_02,dir,w*(.12*catchWeight-.055*rock));
  anim.rotateWorld(b.neck_01,left,w*(.055-.21*catchWeight));
  for(const [i,side] of ['l','r'].entries()){
    const sign=i?-1:1,boot=b['foot_'+side],target=boots[i];
    const swing=Math.max(0,-Math.sin(phase+Math.PI*i));
    target.addScaledVector(left,sign*w*(.038+.07*catchWeight+.028*swing));
    target.addScaledVector(dir,sign*w*catchWeight*.09);
    if(player.grounded){
      const bed=player.ground(target.x,target.z,player.feet.y+.42,.95);
      if(bed)target.y=Math.max(target.y,bed.y+.083);
    }
    target.y+=w*motion*swing*swing*(.13+.075*clamp(water.depth,0,1));
    if(water.plants&&water.plantAge<.49){
      const foot=water.plants[i],t=smoothstep(water.plantAge,i?.065:0,i?.30:.13);
      const planted=foot.start.clone().lerp(foot.end,t);
      if(i)planted.y+=.075*Math.sin(Math.PI*t);
      const release=smoothstep(water.plantAge,.28,.49);
      const reach=1-smoothstep(player.feet.distanceTo(foot.origin),.10,.32);
      target.lerp(planted,(1-release)*reach*w);
    }
    anim.legIK(side,target.sub(at(boot)),dir.clone().addScaledVector(left,sign*(.21+.3*catchWeight)));
  }
}

// The second hand counters the landing, then sweeps gently beside the coat.
export function wadeArm(player,man,anim){
  const water=player.water,w=water.weight,cuff=water.cuffStrength()*(1-smoothstep(player.actualSpeed,1.55,2.75));
  if(!w&&!cuff)return;
  const shoulder=at(man.bones.upperarm_l),dir=player.facing(),left=V(dir.z,0,-dir.x);
  const recover=water.catchStrength();
  const gait=Math.sin((anim.phase||0)*Math.PI*2)*clamp(player.actualSpeed/1.3,0,1);
  const palm=shoulder.clone().addScaledVector(left,.245+.20*recover).addScaledVector(dir,.12-.115*gait);
  palm.y-=.37-.19*recover+.032*gait;
  const elbow=shoulder.clone().addScaledVector(left,.28).addScaledVector(dir,-.17);
  elbow.y-=.19;
  let turn=player.yaw+.86+.29*recover,tilt=.30+.14*smoothstep(water.depth,.1,.7);
  if(cuff){
    const flick=Math.sin((water.dryAge-.15)*18);
    const shake=shoulder.clone().addScaledVector(left,.19+.047*flick).addScaledVector(dir,.105+.043*flick);
    shake.y-=.40-.030*Math.cos(water.dryAge*18);
    palm.lerp(shake,cuff);turn+=.48*flick*cuff;tilt+=.52*flick*cuff;
  }
  palmOn(man,anim,'l',palm,turn,.24-.12*recover,Math.max(w,cuff),tilt,elbow);
}

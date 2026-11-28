import * as THREE from 'three';
import {palmOn} from './hand-contact.js';

const V=(x=0,y=0,z=0)=>new THREE.Vector3(x,y,z);
const {clamp,lerp,smootherstep}=THREE.MathUtils;
const boneAt=bone=>bone.getWorldPosition(V());

export function balancePosture(player,man,anim){
  const a=player.balance,w=player.balanceWeight;
  if(!a||w<.001)return;
  const f=a.support,dir=f.forward.clone().multiplyScalar(a.sign),left=f.left.clone().multiplyScalar(a.sign);
  const motion=clamp(player.actualSpeed/1.6,0,1),phase=(anim.phase||0)*Math.PI*2;
  const roll=(.077*Math.sin(phase)*motion-.095*a.lean)*w;
  const grade=f.tangent.y*a.sign;
  const b=man.bones,pelvis=boneAt(b.pelvis);
  pelvis.y-=w*(.047+.021*motion);
  pelvis.addScaledVector(left,-.033*w+.019*Math.sin(phase)*motion*w);
  b.pelvis.position.copy(b.pelvis.parent.worldToLocal(pelvis));b.pelvis.updateMatrixWorld(true);
  anim.rotateWorld(b.pelvis,dir,roll);
  anim.rotateWorld(b.spine_02,dir,-roll*.62);
  const mounting=a.stage==='mount'?Math.sin(Math.PI*Math.min(1,a.age/a.duration))*clamp(f.bark-a.entryY,0,1):0;
  anim.rotateWorld(b.spine_01,left,(.085+.19*grade+.25*mounting)*w);
  anim.rotateWorld(b.neck_01,left,(.12-.065*motion)*w);

  if(!a.boots)a.boots={l:boneAt(b.foot_l),r:boneAt(b.foot_r)};
  for(const side of ['l','r']){
    const foot=b['foot_'+side],current=boneAt(foot),sign=side==='l'?1:-1;
    const width=Math.min(.079,f.radius*.33),offset=current.clone().sub(f.centre);
    const along=offset.dot(f.forward);
    const strideLift=clamp(current.y-man.object.position.y-.096,0,.27);
    const goal=current.clone().addScaledVector(f.left,sign*width*a.sign-offset.dot(f.left));
    goal.y=Math.max(f.bark,a.visualY-.045)+along*grade*a.sign/Math.max(.74,Math.hypot(f.tangent.x,f.tangent.z))
      +.098+strideLift-width*width/(2*Math.max(.065,f.radius));
    if(a.stage==='dismount'){
      const t=Math.min(1,a.age/a.duration),leading=side===a.lead;
      const step=smootherstep(t,leading?.03:.31,leading?.70:1);
      const bank=a.end.clone().addScaledVector(a.exitDirection,leading?.12:-.12).addScaledVector(left,sign*.10);
      bank.y+=.10;goal.lerpVectors(a.boots[side],bank,step);goal.y+=.12*Math.sin(Math.PI*step);
    }else if(a.stage==='mount'){
      const t=Math.min(1,a.age/a.duration),leading=side===a.lead;
      const step=smootherstep(t,leading?.04:.39,leading?.69:1);
      const bank=f.centre.clone().addScaledVector(dir,leading?.14:-.10).addScaledVector(left,sign*width);
      bank.y=f.bark+.10;
      goal.lerpVectors(a.boots[side],bank,step);
      goal.y+=Math.sin(Math.PI*step)*(.13+.09*clamp(f.bark-a.start.y,0,1));
    }
    anim.legIK(side,goal.sub(current).multiplyScalar(w),dir.clone().addScaledVector(left,sign*.12));
  }
}

// The tool has already solved the grip on the right. The left palm opens and
// counterbalances the planted boot, even when the player pauses halfway across.
export function balanceArm(player,man,anim){
  const w=player.balanceWeight;
  if(!w)return;
  const yaw=player.yaw,dir=V(Math.sin(yaw),0,Math.cos(yaw)),left=V(dir.z,0,-dir.x);
  const gait=Math.sin((anim.phase||0)*Math.PI*2)*clamp(player.actualSpeed/1.7,0,1);
  const lean=player.balance?.lean||0;
  const shoulder=boneAt(man.bones.upperarm_l);
  const palm=shoulder.clone().addScaledVector(left,.487).addScaledVector(dir,.085+.041*gait);
  palm.y-=.128+.047*gait+.060*lean;
  const elbow=shoulder.clone().addScaledVector(left,.32).addScaledVector(dir,-.15);
  elbow.y-=.17;
  const a=player.balance;
  let brace=0;
  if(a?.stage==='mount'){
    const t=a.age/a.duration,f=a.support;
    brace=smootherstep(f.bark-a.entryY,.63,1)*smootherstep(t,.02,.29)*(1-smootherstep(t,.56,.88));
    const bark=f.centre.clone().addScaledVector(dir,-.13).addScaledVector(left,Math.min(.08,f.radius*.4));
    bark.y=f.bark+.016;palm.lerp(bark,brace);
  }
  palmOn(man,anim,'l',palm,yaw+1.31*(1-brace),.16,w,-.13*(1-brace),elbow);
}

import * as THREE from 'three';
import {palmOn} from './hand-contact.js';

const V=(x=0,y=0,z=0)=>new THREE.Vector3(x,y,z);
const ease=THREE.MathUtils.smoothstep;

function warmHands(man,anim,seat,rest,weight){
 const b=man.bones,body=man.object,t=rest.age,reach=rest.reach*ease(weight,.50,1);
 if(reach<.001)return;
 const right=V(Math.cos(seat.yaw),0,-Math.sin(seat.yaw));
 const cycle=t%8.6;
 // Hold the open palms out, bring them together for a few strokes, then
 // offer the other edges to the fire. His breathing continues through each beat.
 const rub=ease(cycle,2.45,3.35)*(1-ease(cycle,4.78,5.86));
 const turn=ease(cycle,5.2,6.2)*(1-ease(cycle,7.3,8.55));
 const breath=Math.sin(t*1.68),stroke=Math.sin((cycle-3.02)*12.5)*rub;
 const lean=(.31+.023*breath-.11*rub)*reach;
 for(const [bone,fraction] of [['spine_01',.47],['spine_02',.33],['spine_03',.20]])anim.rotateWorld(b[bone],right,lean*fraction);
 anim.rotateWorld(b.neck_01,right,(.075+.075*rub)*reach);
 anim.rotateWorld(b.Head,right,(.073+.025*breath)*reach);
 for(const side of ['l','r']){
   const sign=side==='l'?1:-1,lead=side==='l'?.018:-.018;
   const spread=.164-.149*rub+.013*Math.sin(t*.87+sign)*(1-rub);
   const palm=body.localToWorld(V(sign*spread,
     .915+.058*rub+.014*breath+sign*stroke*.029+lead*(1-rub),
     .562-.188*rub+lead*(1-.83*rub)+sign*stroke*.026));
   const pole=body.localToWorld(V(sign*(.37-.09*rub),.755+.035*breath,.14));
   const yaw=seat.yaw-sign*(.08+1.38*rub+.35*turn);
   palmOn(man,anim,side,palm,yaw,.15+.075*rub+.10*turn,reach,-.91-.19*rub+.31*turn+lead,pole);
 }
}

export function seatedPose(man,animator,arms,seat,weight,rest=null){
 if(weight<=0)return;
 const body=man.object,b=man.bones;
 body.position.lerp(seat.position,weight);
 const turn=Math.atan2(Math.sin(seat.yaw-body.rotation.y),Math.cos(seat.yaw-body.rotation.y));body.rotation.y+=turn*weight;body.updateMatrixWorld(true);
 const hip=b.pelvis.getWorldPosition(V()),target=new THREE.Vector3(seat.position.x,seat.position.y+.59,seat.position.z);
 hip.lerp(target,weight);b.pelvis.position.copy(b.pelvis.parent.worldToLocal(hip));b.pelvis.updateMatrixWorld(true);
 for(const side of ['l','r']){
  const sign=side==='l'?1:-1;
  const foot=body.localToWorld(new THREE.Vector3(sign*.17,.11,.52));
  animator.legIK(side,foot.sub(b[`foot_${side}`].getWorldPosition(V())).multiplyScalar(weight));
  const wrist=new THREE.Vector3(sign*.24,.69,.37);
  if(side==='r'){
    const guiding=Math.sin(Math.PI*weight)**2;
    wrist.lerp(new THREE.Vector3(-.50,.98,-.02),guiding*.9);
  }
  arms.arm(side,body.localToWorld(wrist),weight);
 }
 if(rest)warmHands(man,animator,seat,rest,weight);
 body.updateMatrixWorld(true);
}

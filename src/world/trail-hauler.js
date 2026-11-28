import * as THREE from 'three';
import {clone} from 'three/addons/utils/SkeletonUtils.js';
import {paint} from '../figure/figure.js';
import {pinDabs} from '../oilpaint/pins.js';
import {woodlandPath} from '../figure/woodland-path.js';
import {PLAYER_GROUPS} from './woodland-physics.js';
import {Animator} from '../figure/animator.js';
import {seatedPose} from '../figure/sit.js';
import {palmOn} from '../figure/hand-contact.js';
import {haulRouteReady} from '../woodland.js';
import {haulerTime,wantsHaulerBreak,haulerBreakOver} from '../hauler-routine.js';

const V=(x=0,y=0,z=0)=>new THREE.Vector3(x,y,z);
const {clamp,damp,smoothstep,lerp}=THREE.MathUtils;
const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
const angle=(a,b)=>Math.atan2(Math.sin(a-b),Math.cos(a-b));
const direction=yaw=>V(Math.sin(yaw),0,Math.cos(yaw));

function haulerFigure(game,crew){
  const source=game.figure.man,object=clone(source.object),bones={};
  object.name='Trail hauler';object.position.set(0,0,0);object.rotation.set(0,0,0);
  object.traverse(o=>{if(o.isSkinnedMesh)o.skeleton.pose();if(o.isBone)bones[o.name]=o;});
  const jacket=[[.54,.68,.66],[.31,.43,.43],[.17,.27,.28]],trousers=[[.39,.43,.39],[.23,.28,.26],[.15,.17,.19]];
  const skin=[[.84,.64,.46],[.57,.38,.25],[.31,.21,.16]],cap=[[.86,.55,.35],[.57,.32,.22],[.30,.20,.17]];
  const leather=[[.57,.47,.35],[.36,.29,.22],[.22,.19,.16]],linen=[[.85,.73,.51],[.63,.54,.35],[.37,.32,.24]];
  const cloth=[cap,leather,linen],fabrics=cloth.map(p=>paint(game.shared,p,{material:'cloth'}));
  const fitted=cloth.map(p=>paint(game.shared,p,{skinned:true,material:'cloth',figure:true}));
  const pins=[],up=V(0,1,0);let eyes;
  object.traverse(o=>{
    if(o.name==='wood-carrying-pack')o.visible=false;
    if(o.name==='work-clothing'){
      o.visible=o.userData.hatStyle===1||o.userData.coatStyle===2;
      if(o.visible){
        const fabric=o.userData.hatStyle===1?0:o.userData.fabric===3?2:1;
        o.material=(o.isSkinnedMesh?fitted:fabrics)[fabric];
        pins.push({mesh:o,count:fabric===0?25:12,style:()=>({pal:3+fabric,size:[.016,.047],dir:up})});
      }
    }
    if(o.isSkinnedMesh&&/casualsuit/.test(o.name)){
      o.material=paint(game.shared,jacket,{skinned:true,lower:trousers,split:.98,grain:2.6,figure:true});
      pins.push({mesh:o,count:135,style:p=>({pal:p.y<.98?1:0,size:[.024,.06],dir:up})});
    }else if(o.isSkinnedMesh&&/generic/.test(o.name)){
      o.material=paint(game.shared,skin,{skinned:true,material:'skin',figure:true});
      o.material.uniforms.uBeard.value=1;o.material.uniforms.uWhisker.value.setRGB(.22,.20,.17);
      pins.push({mesh:o,count:40,accept:p=>Math.abs(p.x)>.37||p.y>1.56&&p.z<.055,style:()=>({pal:2,size:[.017,.041],dir:up})});
    }else if(o.isSkinnedMesh&&/high-poly|short01|eyebrow/.test(o.name)){
      if(o.material.uniforms){o.material=o.material.clone();Object.assign(o.material.uniforms,game.shared);}
      else o.material=paint(game.shared,skin,{skinned:true,material:/high-poly/.test(o.name)?'eyes':'hair',figure:true});
      if(o.material.uniforms.uBlink)eyes=o.material.uniforms;
    }
  });
  const man={...source,object,bones},anim=new Animator(man);
  const strokes=pinDabs(game.shared,[jacket,trousers,skin,cap,leather,linen],pins,{surface:true});
  crew.add(object,strokes.mesh);
  return {man,anim,strokes,eyes};
}

export function createTrailHauler(game,craft,crew){
  const figure=haulerFigure(game,crew),{man,anim,strokes,eyes}=figure;
  const {group,box,pole,join,mats}=craft;
  const props=group(crew),camp=group(props);
  const fire=game.home.fire.position,seatPoint=fire.clone().add(V(-2.15,0,.70));
  seatPoint.y=game.heightAt(seatPoint.x,seatPoint.z);
  pole(camp,'bark',seatPoint.toArray(),seatPoint.clone().add(V(0,.49,0)).toArray(),.33);
  pole(camp,'cut',seatPoint.clone().add(V(0,.485,0)).toArray(),seatPoint.clone().add(V(0,.515,0)).toArray(),.32);
  join(camp);
  game.exploration.clearAt(seatPoint,1.15);
  const campSeat={position:seatPoint.clone().add(V(0,.025,0)),yaw:Math.atan2(fire.x-seatPoint.x,fire.z-seatPoint.z)};
  const side=V(Math.cos(campSeat.yaw),0,-Math.sin(campSeat.yaw));
  campSeat.table=seatPoint.clone().addScaledVector(side,.69).add(V(0,.43,0));
  box(camp,'bark',campSeat.table.x,campSeat.table.y-.22,campSeat.table.z,.52,.44,.42);
  const picnic=group(props),tin=group(picnic),lid=group(tin,0,.065,-.08);
  box(tin,'blue',0,.029,0,.25,.06,.18);box(tin,'iron',0,0,0,.26,.018,.19);
  box(lid,'blue',0,0,.08,.26,.018,.19);join(lid);join(tin);
  box(picnic,'chalk',.07,.008,.04,.43,.012,.31);
  const mug=group(props);pole(mug,'blue',[0,-.045,0],[0,.045,0],.048);
  const handle=new THREE.Mesh(new THREE.TorusGeometry(.033,.010,5,12),mats.blue);handle.position.x=.054;mug.add(handle);join(mug);
  const campMug=mug.clone();props.add(campMug);campMug.position.copy(campSeat.table).add(V(.12,.052,.03));
  const bread=group(props),loaf=new THREE.Mesh(new THREE.SphereGeometry(1,10,7),mats.cut);
  loaf.scale.set(.052,.037,.086);bread.add(loaf);
  for(const x of [-.026,.004,.033]){const score=box(bread,'chalk',x,.027,0,.006,.009,.11);score.rotation.z=.3;}
  bread.remove(loaf);join(bread);bread.add(loaf);
  const crumbs=Array.from({length:4},()=>{const m=new THREE.Mesh(new THREE.IcosahedronGeometry(.008,0),mats.cut);props.add(m);return m;});
  let h=game.state.woodland.hauler,seat=campSeat,path=[],lastFoot=0,elapsed=0,body=null,collider=null,kcc=null,restWeight=0;
  let figurePoint=V(),previous=V(),lastPhase=h.phase,pathKey='',pendingSave=false,stalled=0;
  const probe=new game.RAPIER.Capsule(.48,.265),identity=new THREE.Quaternion();

  const ground=(x,z)=>game.creek?.surface(x,z)??game.heightAt(x,z);
  function selectedSeat(){
    return h.kind==='lunch'&&game.state.woodland.creek.stage===3?game.creek.lunchSeat:campSeat;
  }
  function resetPath(){path=[];pathKey='';}
  function phase(value){if(value==='rise')h.restAge=h.age;if(value==='settle')h.restAge=0;h.phase=value;h.age=0;resetPath();pendingSave=true;}
  function seatApproach(){return seat.position.clone().addScaledVector(direction(seat.yaw),.30);}
  function handlePoint(axle){return axle.localToWorld(V(0,0,1.66));}
  function createBody(){
    const R=game.RAPIER;
    body=game.physics.createRigidBody(R.RigidBodyDesc.kinematicPositionBased());
    collider=game.physics.createCollider(R.ColliderDesc.capsule(.59,.25).setFriction(0),body);
    kcc=game.physics.createCharacterController(.015);kcc.enableAutostep(.30,.12,false);kcc.enableSnapToGround(.40);
    kcc.setMaxSlopeClimbAngle(Math.PI*.25);kcc.setSlideEnabled(true);
  }
  function beginWalk(){seat=selectedSeat();phase('walk');}
  function guide(dt,cart,routes,nearest,towing){
    h=game.state.woodland.hauler;
    if(dt<=0)return false;
    const wanted=wantsHaulerBreak(game.state);
    if(['work','idle'].includes(h.phase)&&wanted){
      h.kind=wanted.kind;h.day=wanted.day;h.resume=cart.running;
      if(h.kind==='fire')h.fireDay=wanted.day;
      const n=nearest();
      if(!towing&&n&&n.distance<3.2){
        cart.route=n.i;cart.progress=n.progress;cart.running=true;cart.wait=.6;
        if(h.kind==='lunch'&&game.state.woodland.creek.stage===3){
          cart.returning=n.i!==3;cart.nextRoute=3;
        }else{cart.returning=true;cart.nextRoute=null;}
        phase('travel');
      }else phase('release');
    }
    if(h.phase==='travel'){
      if(haulerTime(game.state)?.kind==='fire'&&h.kind==='lunch'){
        h.kind='fire';h.day=haulerTime(game.state).day;h.fireDay=h.day;cart.returning=true;cart.nextRoute=null;
      }
      const landing=h.kind==='lunch'&&game.state.woodland.creek.stage===3;
      const arrived=landing?cart.route===3&&cart.progress>=.9999:cart.progress<=.0001;
      if(arrived||towing){cart.running=false;phase('release');}
    }else if(!['work','idle'].includes(h.phase))cart.running=false;
    if(h.phase==='rest'&&haulerBreakOver(game.state,h))phase('rise');
    const changed=pendingSave;pendingSave=false;return changed;
  }
  function walkRoute(from,to,routes){
    const nearest=p=>{
      let best;
      routes.forEach((r,i)=>{
        if(!haulRouteReady(game.state,i))return;
        const n=r.nearest(p);if(!best||n.distance<best.distance)best={...n,route:r};
      });return best;
    };
    const a=nearest(from),b=nearest(to),points=[];
    if(distance(from,to)>7&&a&&b){
      const add=(route,start,end)=>{
        const steps=Math.max(1,Math.ceil(Math.abs(end-start)*route.length/1.3));
        for(let i=1;i<=steps;i++){const p=route.sample(lerp(start,end,i/steps));points.push(V(p.x,ground(p.x,p.z),p.z));}
      };
      if(a.route===b.route)add(a.route,a.progress,b.progress);
      else{add(a.route,a.progress,0);add(b.route,0,b.progress);}
    }
    // The last few steps skirt the cart wheels before approaching the seat.
    points.push(to.clone());return points;
  }
  function moveToward(goal,dt,routes,axle){
    const from=V(h.x,ground(h.x,h.z),h.z);
    const key=goal.x.toFixed(2)+','+goal.z.toFixed(2);
    if(pathKey!==key){
      path=walkRoute(from,goal,routes);pathKey=key;
      const right=V(Math.cos(axle.rotation.y),0,-Math.sin(axle.rotation.y));
      if(h.phase==='walk'&&distance(from,axle.position)<2.6){
        const sign=goal.clone().sub(from).dot(right)>=0?1:-1;
        path.unshift(from.clone().addScaledVector(right,sign*1.60));
      }else if(h.phase==='back'){
        const sign=from.clone().sub(goal).dot(right)>=0?1:-1;
        path.splice(path.length-1,0,goal.clone().addScaledVector(right,sign*1.60));
      }
    }
    while(path.length>1&&distance(from,path[0])<.27)path.shift();
    const target=path[0],dx=target.x-h.x,dz=target.z-h.z,d=Math.hypot(dx,dz);
    if(path.length===1&&d<.045)return true;
    const pace=Math.min(1.38,d/Math.max(.001,dt));
    const yaw=Math.atan2(dx,dz);h.yaw+=angle(yaw,h.yaw)*(1-Math.exp(-7*dt));
    const wanted=V(dx/(d||1)*pace*dt,-.10,dz/(d||1)*pace*dt);
    body.setTranslation({x:h.x,y:ground(h.x,h.z)+.84,z:h.z},true);
    kcc.computeColliderMovement(collider,wanted,undefined,undefined,c=>c.handle!==game.player.collider?.handle&&c.parent()?.handle!==body.handle);
    const actual=kcc.computedMovement();
    h.x+=actual.x;h.z+=actual.z;
    stalled=Math.hypot(actual.x,actual.z)<.001?stalled+dt:0;
    if(stalled>.55){
      const clear=p=>{
        const floor=ground(p.x,p.z);
        const water=game.player.waterAt?.(p.x,p.z);
        if(Number.isFinite(water)&&water>floor+.06)return false;
        return !game.physics.intersectionWithShape({x:p.x,y:floor+.9,z:p.z},identity,probe,
          game.RAPIER.QueryFilterFlags.EXCLUDE_SENSORS,PLAYER_GROUPS,game.player.collider,body);
      };
      const around=woodlandPath(game,V(h.x,0,h.z),target,clear);
      if(around)path=[...around,...path.slice(1)];
      stalled=0;
    }
    return false;
  }
  function updateProps(weight){
    const picnicSeat=game.state.woodland.creek.stage===3?game.creek.lunchSeat:campSeat;
    const table=picnicSeat.table,meal=h.kind==='lunch'&&['settle','rest','rise'].includes(h.phase);
    picnic.position.copy(table);campMug.visible=picnicSeat!==campSeat;
    const time=h.phase==='rest'?h.age:h.phase==='rise'?h.restAge:0,cycle=time%24;
    const open=meal?(h.phase==='rise'?1-smoothstep(h.age,0,.65):smoothstep(time,.6,2.4)):0;lid.rotation.x=-1.86*open;
    const bite=meal?smoothstep(cycle,4.3,5.9)*(1-smoothstep(cycle,7.1,8.5)):0;
    const sip=meal?smoothstep(cycle,13.0,15.1)*(1-smoothstep(cycle,17.0,19.4)):0;
    const holdingBread=meal&&cycle>3&&cycle<12;
    const holdingMug=meal&&cycle>=12&&cycle<20;
    bread.visible=holdingBread;
    const b=man.bones,across=V(Math.cos(seat.yaw),0,-Math.sin(seat.yaw));
    if(meal&&weight>.01){
      const mouth=b.Head.getWorldPosition(V()).addScaledVector(direction(seat.yaw),.135);mouth.y-=.055;
      const lap=man.object.localToWorld(V(-.18,.81,.40));
      let take=cycle<4?1-smoothstep(cycle,2.3,3.8):0;
      if(cycle>10&&cycle<12)take=smoothstep(cycle,10.2,11.8);
      if(cycle>=12&&cycle<13.5)take=1-smoothstep(cycle,12,13.1);
      if(cycle>18.4&&cycle<20)take=smoothstep(cycle,18.4,19.7);
      const hand=lap.lerp(table.clone().add(V(.02,.08,.03)),take).lerp(mouth,bite||sip);
      palmOn(man,anim,'r',hand,seat.yaw,.55+.12*sip,weight,-.45-1.1*sip);
      const left=man.object.localToWorld(V(.20,.73,.40));
      const lift=smoothstep(time,0,.65)*(1-smoothstep(time,2.2,3.2));
      const close=h.phase==='rise'?1-smoothstep(h.age,.1,.65):0;
      left.lerp(table.clone().add(V(-.06,.11,-.08)),Math.max(lift,close));
      palmOn(man,anim,'l',left,seat.yaw,.22,weight,-.58);
      anim.rotateWorld(b.neck_01,across,(.07-.12*sip)*weight);
      anim.rotateWorld(b.spine_01,across,(.06+.06*bite)*weight);
    }
    const grip=b.hand_r.localToWorld(V(0,.105,.015));
    bread.position.copy(grip);bread.quaternion.copy(b.hand_r.getWorldQuaternion(new THREE.Quaternion()));
    loaf.scale.x=.052*Math.max(.5,1-.17*Math.floor(time/24));
    if(holdingMug){
      mug.position.copy(grip);mug.quaternion.copy(b.hand_r.getWorldQuaternion(new THREE.Quaternion()));
      mug.rotateX(-.6);mug.rotateZ(.5);
    }else{mug.position.copy(table).add(V(.19,.052,.05));mug.quaternion.identity();}
    for(const [i,crumb] of crumbs.entries()){
      const fall=cycle-7.4-i*.11;crumb.visible=meal&&fall>0&&fall<.7;
      if(crumb.visible){crumb.position.copy(grip).add(V((i-1.5)*.012,-.10-1.7*fall*fall,.02+fall*.04));}
    }
  }
  function step(dt,{axle,speed,grip,routes,towing}){
    h=game.state.woodland.hauler;
    if(!body)createBody();
    if(h.x===null){const p=handlePoint(axle);h.x=p.x;h.z=p.z;h.yaw=axle.rotation.y;}
    if(lastPhase!==h.phase){lastPhase=h.phase;resetPath();}
    elapsed+=dt;h.age+=dt;previous.set(h.x,0,h.z);
    const attached=(h.phase==='work'||h.phase==='travel')&&game.state.woodland.cart.running&&!towing;
    if(attached){const p=handlePoint(axle);h.x=p.x;h.z=p.z;h.yaw=axle.rotation.y;}
    seat=selectedSeat();
    if(h.phase==='release'&&h.age>=.52)beginWalk();
    if(h.phase==='walk'&&dt>0&&moveToward(seatApproach(),dt,routes,axle))phase('settle');
    if(h.phase==='settle'&&h.age>=1.45){
      if(h.kind==='lunch')h.lunchDay=h.day;
      phase('rest');
    }
    if(h.phase==='rise'&&h.age>=1.2)phase(towing?'idle':'back');
    if(h.phase==='back'&&towing)phase('idle');
    if(h.phase==='back'&&dt>0&&moveToward(handlePoint(axle),dt,routes,axle))phase('grip');
    if(h.phase==='grip'&&h.age>=.65){
      game.state.woodland.cart.running=h.resume&&!towing;h.kind=null;phase('work');
    }
    // A manual dispatch waits until he has physically returned to the handles.
    if((h.phase==='work'||h.phase==='idle')&&!attached&&game.state.woodland.cart.running&&!towing){
      h.resume=true;
      if(distance(V(h.x,0,h.z),handlePoint(axle))>.25){game.state.woodland.cart.running=false;phase('back');}
    }
    const freeSpeed=dt?Math.min(1.5,Math.hypot(h.x-previous.x,h.z-previous.z)/dt):0;
    const walking=attached?speed:freeSpeed;
    figurePoint.set(h.x,ground(h.x,h.z)+.025,h.z);
    man.object.position.copy(figurePoint);man.object.rotation.set(0,h.yaw,0);
    anim.update(dt,{speed:walking,moveAngle:0,grounded:true});anim.relaxHands(walking);
    anim.uprightTrunk(dt,walking,1);man.object.updateMatrixWorld(true);
    if(!['settle','rest','rise'].includes(h.phase))anim.placeFeet(dt,(x,z)=>({y:ground(x,z),normal:V(0,1,0)}),figurePoint.y,1);
    const targetWeight=['rest','rise'].includes(h.phase)?1:h.phase==='settle'?smoothstep(h.age,0,1.45):0;
    restWeight=h.phase==='rise'?1-smoothstep(h.age,0,1.2):targetWeight;
    if(restWeight>0){
      const rest=h.kind==='fire'?{age:h.phase==='rise'?h.restAge+h.age:h.age,reach:game.state.fire>=12?.82:0}:null;
      seatedPose(man,anim,{arm(s,p,w){palmOn(man,anim,s,p,seat.yaw,.18,w,-.4);}},seat,restWeight,rest);
    }else if(attached||h.phase==='release'||h.phase==='grip'){
      const weight=h.phase==='release'?1-smoothstep(h.age,0,.5):h.phase==='grip'?smoothstep(h.age,0,.65):1;
      grip(man,weight);
    }
    const glance=game.player.feet.clone().add(V(0,1.4,0)).sub(bonePosition('Head')).normalize();
    if(distance(game.player.feet,man.object.position)<5.5&&h.kind==='fire')anim.lookToward(dt,glance,.28);
    updateProps(restWeight);man.object.updateMatrixWorld(true);
    const close=game.camera.position.distanceToSquared(man.object.position);
    strokes.mesh.visible=close<32*32;if(strokes.mesh.visible)strokes.update();
    if(eyes){const blink=(elapsed+1.3)%4.9;eyes.uBlink.value=Math.max(0,1-Math.abs(blink-.11)/.11);}
    const pose=man.object.position,nearPlayer=distance(game.player.feet,pose)<1.15;
    collider.setCollisionGroups(nearPlayer?(1<<16)|0xfffb:0xffffffff);
    body.setNextKinematicTranslation({x:pose.x,y:pose.y+(restWeight>.5?.62:.84),z:pose.z});
    const footCycle=Math.floor(anim.phase*2);
    if(dt>0&&walking>.35&&footCycle!==lastFoot&&!attached){
      if(game.creek?.onTrail(pose))game.audio.boardStep?.(pose,.15);
      else game.audio.brushSound?.('ground',pose,.28);
    }lastFoot=footCycle;
    const changed=pendingSave;pendingSave=false;return changed;
  }
  function bonePosition(name){return man.bones[name].getWorldPosition(V());}
  function queue(){
    h=game.state.woodland.hauler;
    if(['work','idle','travel'].includes(h.phase))return;
    h.resume=true;game.state.woodland.cart.running=false;
  }
  return {guide,step,queue,figure,campSeat,get state(){return game.state.woodland.hauler;},get seat(){return seat;}};
}

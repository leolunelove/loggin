import * as THREE from 'three';
import {PLAYER_GROUPS} from '../world/woodland-physics.js';
import {settledTimber} from './timber-crossing.js';

const V=(x=0,y=0,z=0)=>new THREE.Vector3(x,y,z);
const DOWN=V(0,-1,0), paths=new WeakMap();
const {clamp,lerp,damp,smootherstep}=THREE.MathUtils;
const endMargin=.075;
const horizontalDistance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);

// Cache only the centreline in the collider's local frame. Its current position,
// tilt, solid top and visible bark are read from the tree that fell.
function pathFor(collider){
  let path=paths.get(collider);
  if(path)return path;
  const part=collider.fallenPart;
  let points;
  if(part){
    const wood=part.owner.wood;
    const stations=[part.lo,...wood.stock.map(r=>r.at).filter(s=>s>part.lo+.04&&s<part.hi-.04),part.hi];
    points=stations.map(s=>({point:wood.centre(s).sub(part.rest),radius:wood.radius(s)}));
  }else{
    points=[-.55,.55].map(y=>({point:V(0,y,0),radius:collider.fieldSection.r}));
  }
  let length=0;
  points.forEach((p,i)=>{
    if(i)length+=p.point.distanceTo(points[i-1].point);
    p.at=length;
  });
  path={points,length};paths.set(collider,path);return path;
}

function frame(collider,station){
  const {points,length}=pathFor(collider);
  station=clamp(station,endMargin,length-endMargin);
  let i=1;
  while(i<points.length-1&&points[i].at<station)i++;
  const a=points[i-1],b=points[i],t=(station-a.at)/(b.at-a.at);
  const q=collider.rotation();
  const centre=a.point.clone().lerp(b.point,t).applyQuaternion(q).add(collider.translation());
  const tangent=b.point.clone().sub(a.point).normalize().applyQuaternion(q);
  const forward=tangent.clone().setY(0).normalize(),left=V(forward.z,0,-forward.x);
  return {centre,tangent,forward,left,station,radius:lerp(a.radius,b.radius,t)};
}

function nearestStation(collider,point){
  const {points}=pathFor(collider),q=collider.rotation(),pos=collider.translation();
  let previous=points[0].point.clone().applyQuaternion(q).add(pos),best=Infinity,station=0;
  for(let i=1;i<points.length;i++){
    const next=points[i].point.clone().applyQuaternion(q).add(pos);
    const dx=next.x-previous.x,dz=next.z-previous.z;
    const t=clamp(((point.x-previous.x)*dx+(point.z-previous.z)*dz)/Math.max(.0001,dx*dx+dz*dz),0,1);
    const distance=(previous.x+t*dx-point.x)**2+(previous.z+t*dz-point.z)**2;
    if(distance<best){best=distance;station=lerp(points[i-1].at,points[i].at,t);}
    previous=next;
  }
  return station;
}

function surface(player,collider,station,bootY=null){
  const f=frame(collider,station);
  if(Math.abs(f.tangent.y)>.61||f.radius<.063)return null;
  const origin=f.centre.clone();origin.y+=f.radius+.88;
  const ray=new player.R.Ray(origin,DOWN),depth=2*f.radius+1.1;
  const hull=collider.castRayAndGetNormal(ray,depth,true);
  if(!hull||hull.normal.y<.35)return null;
  f.solid=origin.y-hull.timeOfImpact;
  const skin=collider.fallenPart?.skin;
  let bark=f.solid;
  if(skin){
    const hit=skin.castRayAndGetNormal(ray,depth,true);
    const crown=f.centre.y+f.radius*Math.hypot(f.tangent.x,f.tangent.z);
    const y=hit?origin.y-hit.timeOfImpact:crown;
    bark=Math.abs(y-crown)<.10+.27*f.radius?y:crown;
  }
  if(bark<(player.waterAt?.(f.centre.x,f.centre.z)??-Infinity)-.055)return null;
  f.bark=bark;f.solid=Math.max(f.solid,bark);
  const part=collider.fallenPart;
  if(part?.limbs.size){
    // A fork can run across the footpath while the curved bole continues
    // underneath. Sample the wood within a boot-length on either side.
    const flags=player.R.QueryFilterFlags.EXCLUDE_SENSORS;
    const isBough=c=>c.fallenPart===part&&c!==collider&&c!==skin;
    for(const reach of [0,.19,-.19]){
      const from=f.centre.clone().addScaledVector(f.forward,reach).setY(bark+.39);
      const hit=player.world.castRayAndGetNormal(new player.R.Ray(from,DOWN),.46,false,flags,PLAYER_GROUPS,player.collider,undefined,isBough);
      if(!hit||hit.normal.y<.35)continue;
      const high=from.y-hit.timeOfImpact;
      f.solid=Math.max(f.solid,high+.014);
      if(reach===0)f.bark=Math.max(f.bark,high);
    }
    if(bootY!=null){
      // Once a boot is on a fork, follow its real upper surface until it meets
      // the bole again. An overhead branch cannot be acquired from below.
      const from=f.centre.clone().setY(bootY+.24);
      const hit=player.world.castRayAndGetNormal(new player.R.Ray(from,DOWN),.64,false,flags,PLAYER_GROUPS,player.collider,undefined,isBough);
      if(hit&&hit.normal.y>.32){
        const under=from.y-hit.timeOfImpact;
        f.solid=Math.max(f.solid,under+.008);f.bark=Math.max(f.bark,under);f.onFork=true;
      }
    }
  }
  return f;
}

function nearby(player,at,span,visit){
  player.world.collidersWithAabbIntersectingAabb(at,span,c=>{
    if((c.fieldSection||c.fallenPart?.trunk===c)&&settledTimber(c))visit(c);
    return true;
  });
}

function openApproach(player,collider,entry){
  const flags=player.R.QueryFilterFlags.EXCLUDE_SENSORS,part=collider.fallenPart;
  const other=c=>c!==collider&&(!part||c.fallenPart!==part);
  for(const height of [.73,1.43]){
    const from=player.feet.clone();from.y+=height;
    const delta=entry.centre.clone().setY(entry.bark+height).sub(from),length=delta.length();
    if(length<.05)continue;
    const ray=new player.R.Ray(from,delta.divideScalar(length));
    if(player.world.castRay(ray,length,true,flags,PLAYER_GROUPS,player.collider,undefined,other))return false;
  }
  return true;
}

export function findBalance(player,want){
  if(want.mag<.12)return null;
  const feet=player.feet,ahead=feet.clone().addScaledVector(want.dir,.64);
  let best=null,score=Infinity;
  nearby(player,ahead.clone().add(V(0,.35,0)),V(1.1,.98,1.1),collider=>{
    const at=nearestStation(collider,feet),here=frame(collider,at);
    const alignment=want.dir.dot(here.forward),sign=Math.sign(alignment);
    if(Math.abs(alignment)<.71)return;
    const lateral=Math.abs(feet.clone().sub(here.centre).dot(here.left));
    const underfoot=horizontalDistance(here.centre,feet)<clamp(here.radius*.83,.16,.55)
      &&Math.abs(here.centre.y+here.radius-feet.y)<.27;
    const aheadAt=nearestStation(collider,ahead),entry=surface(player,collider,underfoot?at:aheadAt);
    if(!entry)return;
    const error=horizontalDistance(entry.centre,underfoot?feet:ahead);
    if(!underfoot&&(error>clamp(entry.radius*.67+.15,.23,.47)||lateral>entry.radius+.48))return;
    const delta=entry.centre.clone().sub(feet),rise=entry.bark-feet.y;
    if(delta.dot(want.dir)<-.13||horizontalDistance(entry.centre,feet)>1.07||rise<-.22||rise>1.20)return;
    // A lengthwise approach should have some wood ahead, including when
    // boarding from beside a trunk near its tapered end.
    const remaining=sign>0?pathFor(collider).length-entry.station:entry.station;
    if(!underfoot&&remaining<.29)return;
    const rank=error+Math.abs(rise)*.20;
    if(rank>=score||(!underfoot&&!openApproach(player,collider,entry)))return;
    score=rank;
    best={collider,station:entry.station,support:entry,sign,stage:underfoot?'walk':'mount',
      start:feet.clone(),entryY:feet.y,age:0,duration:clamp(.33+Math.max(0,rise)*.39,.34,.70),
      speed:0,sideTime:0,stall:0,steps:0,lean:0,visualY:feet.y};
  });
  return best;
}

// Transfer only where the two lengths meet. Removing a section opens a real gap.
function neighbour(player,a,tip,direction){
  const ahead=tip.centre.clone().addScaledVector(direction,.23);
  let best=null,distance=.32;
  nearby(player,ahead,V(.53,.60,.53),c=>{
    if(c===a.collider)return;
    const station=nearestStation(c,ahead),next=surface(player,c,station);
    if(!next||Math.abs(next.forward.dot(direction))<.82||Math.abs(next.bark-tip.bark)>.19)return;
    const path=pathFor(c),near=station<path.length/2?endMargin:path.length-endMargin;
    const end=frame(c,near),gap=horizontalDistance(end.centre,tip.centre);
    if(gap>=distance||next.centre.clone().sub(tip.centre).dot(direction)<.055)return;
    best={collider:c,station:near,sign:Math.sign(next.forward.dot(direction))};distance=gap;
  });
  return best;
}

function bankBelow(player,at,height){
  const ray=new player.R.Ray(at.clone().setY(height+.39),DOWN);
  const flags=player.R.QueryFilterFlags.ONLY_FIXED|player.R.QueryFilterFlags.EXCLUDE_SENSORS;
  const hit=player.world.castRayAndGetNormal(ray,2.02,true,flags,PLAYER_GROUPS,player.collider);
  if(!hit||hit.collider.fieldSection||hit.normal.y<.63)return null;
  const ground=ray.origin.y-hit.timeOfImpact;
  if(ground<(player.waterAt?.(at.x,at.z)??-Infinity)-.065)return null;
  return at.clone().setY(ground);
}

function exitPosition(start,end,t){
  const p=start.clone().lerp(end,smootherstep(t,0,.92));
  p.y=lerp(start.y,end.y+.019,smootherstep(t,.29,1))+.065*Math.sin(Math.PI*t);
  return p;
}

function clearExit(player,collider,end){
  const r=player.t.radius,h=player.halfHeight(),up=h+r+.087,world=player.world;
  const shape=player.crossProbe??=new player.R.Capsule(h-.048,r-.022);
  const q=new THREE.Quaternion(),start=player.feet;
  let previous=start.clone();previous.y+=up;
  for(let i=1;i<=5;i++){
    const next=exitPosition(start,end,i/5);next.y+=up;
    const hit=world.castShape(previous,q,next.clone().sub(previous),shape,.005,1,false,
      player.R.QueryFilterFlags.EXCLUDE_SENSORS,PLAYER_GROUPS,player.collider,undefined,c=>c!==collider);
    if(hit)return false;
    previous=next;
  }
  return true;
}

function startExit(player,a,here,travel,sideOnly=false){
  const left=V(travel.z,0,-travel.x),clearance=clamp(here.radius+.57,.78,1.18);
  const options=sideOnly?[[.74,0],[.91,.18],[.91,-.18]]:
    [[.70,0],[.44,clearance],[.44,-clearance],[0,clearance],[0,-clearance],[-.22,clearance],[-.22,-clearance]];
  for(const [ahead,side] of options){
    const at=player.feet.clone().addScaledVector(travel,ahead).addScaledVector(left,side);
    // A landing under the same stem is no exit, even when the soil is dry.
    const station=nearestStation(a.collider,at),rim=frame(a.collider,station);
    if(horizontalDistance(at,rim.centre)<rim.radius+.26)continue;
    const end=bankBelow(player,at,here.bark);
    if(!end||!clearExit(player,a.collider,end))continue;
    a.stage='dismount';a.age=0;a.start=player.feet.clone();a.end=end;a.boots=null;
    a.duration=.48+.19*Math.max(0,a.start.y-end.y);a.lead=player.anim.phase<.5?'l':'r';
    a.exitDirection=end.clone().sub(a.start).setY(0).normalize();
    return true;
  }
  return false;
}

function moveOnWood(player,dt,goal){
  if(!player.balanceController){
    const controller=player.world.createCharacterController(.016);
    controller.enableAutostep(.30,.075,true);controller.setApplyImpulsesToDynamicBodies(false);
    player.balanceController=controller;
  }
  const moved=player.moveCapsule(dt,goal.sub(player.feet),player.balanceController);
  player.vel.set(moved.x/dt,0,moved.z/dt);player.speed=player.actualSpeed;
  player.grounded=true;player.airTime=0;player.moveAngle=0;
  return moved;
}

export function advanceBalance(player,a,dt,want,active,permitted,jump){
  if(!active){
    moveOnWood(player,dt,player.feet.clone());return;
  }
  if(!settledTimber(a.collider,true))return 'lost';
  if(jump||!permitted)return 'leave';
  let here=surface(player,a.collider,a.station,a.stage==='walk'?player.feet.y:null);
  if(!here||horizontalDistance(here.centre,a.support.centre)>.58)return 'lost';
  const across=want.dir.dot(here.left),along=want.dir.dot(here.forward);
  a.sideTime=want.mag>.16&&Math.abs(along)<.43?a.sideTime+dt:0;
  if(a.stage==='walk'&&a.sideTime>.18){
    if(!startExit(player,a,here,here.left.clone().multiplyScalar(Math.sign(across)),true))return 'leave';
  }
  a.lean=damp(a.lean,across*want.mag*a.sign,5,dt);
  a.age+=dt;a.endWait=Math.max(0,(a.endWait||0)-dt);
  if(a.stage==='dismount'){
    if(a.finished||a.age>a.duration+.4)return 'leave';
    const t=Math.min(1,a.age/a.duration),goal=exitPosition(a.start,a.end,t);
    moveOnWood(player,dt,goal);a.visualY=player.feet.y;
    player.yaw=player.turnToward(player.yaw,Math.atan2(a.exitDirection.x,a.exitDirection.z),4.2,dt);
    if(t===1&&player.feet.distanceTo(a.end)<.15){
      player.events.push({kind:'land',impact:.20});a.finished=true;
    }
    return;
  }
  if(a.stage==='mount'){
    if(a.age<a.duration*.55&&(want.mag<.10||along*a.sign<-.25))return 'leave';
    const t=Math.min(1,a.age/a.duration),lift=smootherstep(t,0,.59);
    const goal=a.start.clone().lerp(here.centre,smootherstep(t,.15,1));
    goal.y=lerp(a.entryY,here.solid+.024,lift);
    a.visualY=lerp(a.entryY,here.bark,smootherstep(t,.06,.89));
    const reach=goal.sub(player.feet);
    const horizontal=Math.hypot(reach.x,reach.z);
    if(horizontal>2.9*dt){reach.x*=2.9*dt/horizontal;reach.z*=2.9*dt/horizontal;}
    reach.y=clamp(reach.y,-2.7*dt,3.3*dt);
    if(t===1&&a.stall>.24)return 'leave';
    moveOnWood(player,dt,player.feet.clone().add(reach));
    if(t===1&&horizontalDistance(player.feet,here.centre)<.14&&Math.abs(player.feet.y-here.solid)<.16){
      a.stage='walk';a.speed=want.mag>.12?a.sign*Math.min(1.15,want.speed):0;
    }else if(t===1)a.stall+=dt;
  }else{
    // The edge of a boot can still be bearing weight on a narrow fork after
    // the rays down the middle have passed beside it.
    const onKnot=a.knot&&Math.abs(a.station-a.knot.at)<.32;
    if(onKnot&&a.knot.height>here.solid){
      here.solid=a.knot.height;here.bark=Math.max(here.bark,here.solid-.03);here.onFork=true;
    }
    const drop=player.feet.y-here.solid;
    if(horizontalDistance(here.centre,player.feet)>.60||drop<-.54||drop>(a.support.onFork||a.descending?1.65:.58))return 'lost';
    a.descending=drop>.16;
    a.dropSpeed=a.descending?Math.min(4,(a.dropSpeed||.7)+player.t.gravity*dt):1.2;
    const water=player.waterAt?.(here.centre.x,here.centre.z)??-Infinity;
    if(Number.isFinite(water))a.overWater=true;
    if(want.mag>.13&&Math.abs(along)>.46)a.sign=Math.sign(along);
    const direction=here.forward.clone().multiplyScalar(a.sign);
    const alignment=clamp((player.facing().dot(direction)+1)*.5,.15,1);
    if(a.stall>.22&&a.overWater&&!Number.isFinite(water)&&want.mag>.15&&Math.abs(along)>.55){
      if(startExit(player,a,here,direction)){moveOnWood(player,dt,player.feet.clone());return;}
      a.stall=0;
    }
    const target=want.mag>.1&&Math.abs(along)>.35?
      Math.sign(along)*Math.min(want.speed,1.78)*Math.abs(along)*alignment:0;
    a.speed=damp(a.speed,target,target===0?17:8,dt);
    if(Math.abs(a.speed)<.022)a.speed=0;
    const nextAt=a.station+a.speed*dt/Math.max(.74,Math.hypot(here.tangent.x,here.tangent.z));
    const length=pathFor(a.collider).length;
    let next=surface(player,a.collider,nextAt,player.feet.y);
    if(a.speed!==0&&(nextAt<endMargin||nextAt>length-endMargin||!next)){
      const travel=here.forward.clone().multiplyScalar(Math.sign(a.speed));
      const retry=a.endWait>0&&Math.sign(a.speed)===a.endSign;
      const joined=retry?null:neighbour(player,a,here,travel);
      if(joined){
        Object.assign(a,joined);a.speed=Math.abs(a.speed)*a.sign;
        here=surface(player,a.collider,a.station);next=here;
      }else if(!retry&&startExit(player,a,here,travel)){moveOnWood(player,dt,player.feet.clone());return;}
      else{
        if(!retry){a.endWait=.22;a.endSign=Math.sign(a.speed);}
        a.speed=0;next=here;
      }
    }
    next??=here;
    let footing=next.solid;
    if(onKnot)footing=Math.max(footing,a.knot.height);
    const goal=next.centre.clone().setY(Math.max(footing+.022,player.feet.y-a.dropSpeed*dt));
    const offset=goal.clone().sub(player.feet),stride=Math.hypot(offset.x,offset.z);
    const limit=Math.max(.84,Math.abs(a.speed)+.30)*dt;
    if(stride>limit){goal.x=player.feet.x+offset.x*limit/stride;goal.z=player.feet.z+offset.z*limit/stride;}
    const moved=moveOnWood(player,dt,goal);
    // An oblique twig can fall between the sample rays. Use the actual boot
    // collision to finish that short step without pushing through the wood.
    const controller=player.balanceController;
    for(let i=0;i<controller.numComputedCollisions();i++){
      const hit=controller.computedCollision(i),part=a.collider.fallenPart;
      if(!part||hit.collider===a.collider||hit.collider?.fallenPart!==part||hit.normal1.y<=.30)continue;
      const contact=hit.witness1.y,boot=player.prevFeet.y;
      if(contact<next.bark+.37||(hit.normal1.y>.47&&contact>=boot-.22&&contact<=boot+.15)){
        a.knot={at:a.station,height:contact+.047};
      }
    }
    a.stall=Math.abs(a.speed)>.45&&player.actualSpeed<Math.abs(a.speed)*.24?a.stall+dt:0;
    a.station=nearestStation(a.collider,player.feet);
    a.station=clamp(a.station,endMargin,pathFor(a.collider).length-endMargin);
    a.visualY=Math.max(next.bark,player.feet.y-Math.max(.055,next.solid-next.bark+.022));
    a.steps+=Math.hypot(moved.x,moved.z);
    if(a.steps>=.62){player.events.push({kind:'timberStep',point:player.feet.clone()});a.steps%=.62;}
  }
  a.support=here;
  const forward=here.forward.clone().multiplyScalar(a.sign);
  player.yaw=player.turnToward(player.yaw,Math.atan2(forward.x,forward.z),6.2,dt);
}

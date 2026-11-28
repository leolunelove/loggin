// The eye: well back from the wanderer and a little to one side, so the figure sits small in the lower third of the
// canvas and the wood is the picture. It trails softly, stays off the ground and comes in when a trunk is in the way.
import * as THREE from 'three';

const damp = (a, b, rate, dt) => b + (a - b) * Math.exp(-rate * dt);

const UP=new THREE.Vector3(0,1,0);
const restAngles=[0,.22,-.22,.45,-.45,.72,-.72,1.03,-1.03,1.35,-1.35];
function firesideEye(rest,castRay,groundAt,previousAngle=0) {
  const focus=rest.target,offset=rest.position.clone().sub(focus),ray=new THREE.Vector3();
  const sights=[focus,rest.fire,rest.sitter].filter(Boolean);
  let bestScore=-Infinity,best;
  for(const angle of restAngles){
    const eye=offset.clone().applyAxisAngle(UP,(rest.orbit||0)+angle).add(focus);
    eye.y=Math.max(eye.y+(rest.tilt||0),groundAt(eye.x,eye.z)+.6);
    let clear=1,focusRange=1;
    for(const p of sights){
      ray.subVectors(eye,p);const distance=ray.length();
      const hit=castRay(p,ray.multiplyScalar(1/distance),distance+.28);
      const fraction=hit==null?1:THREE.MathUtils.clamp((hit-.28)/distance,0,1);
      clear=Math.min(clear,fraction);if(p===focus)focusRange=fraction;
    }
    const score=clear-Math.abs(angle)*.035-Math.abs(previousAngle-angle)*.025;
    if(score>bestScore){bestScore=score;best={eye,angle,focusRange};}
    if(angle===0&&clear===1)return best;
  }
  if(best.focusRange<1){best.eye.lerpVectors(focus,best.eye,Math.max(.06,best.focusRange));best.eye.y=Math.max(best.eye.y,groundAt(best.eye.x,best.eye.z)+.42);}
  return best;
}

export class Follow {
  constructor(camera) {
    this.camera = camera;
    this.yaw = 0; // looks along (sin yaw, 0, cos yaw)
    this.pitch = 0.05; // + looks down on him
    this.want = 6.4;
    this.distance = 6.4;
    this.shoulder = false;
    this.shoulderBlend = 0;
    this.shoulderDistance = 1.65;
    this.fieldOfView = camera.fov;
    this.side = 0.95;
    this.lift = 0.85;
    this.pivot = new THREE.Vector3();
    this.free = null; // { position, target }: a fixed view, for stills
    this.sink = 0; // when the ground lifts the eye, how far the look comes down with it to keep him in the picture (0..1)
  }

  get movementYaw() {
    if(!this.interior && !(this.exitBlend>0)) return this.yaw;
    const direction=this.camera.getWorldDirection(new THREE.Vector3());
    return Math.atan2(direction.x,direction.z);
  }

  get yaw() { return this._yaw; }
  set yaw(value) { this._yaw = this.aimYaw = value; }
  get pitch() { return this._pitch; }
  set pitch(value) { this._pitch = this.aimPitch = value; }

  look(look, dt = 1 / 60) {
    const sensitivity=1-this.shoulderBlend*.32;
    this.aimYaw -= look.x*sensitivity;
    this.aimPitch = THREE.MathUtils.clamp(this.aimPitch + look.y*sensitivity, this.shoulder?-.80:-1.43, 1.2);
    // A short, frame-rate independent filter removes mouse-event steps without a long camera trail.
    this._yaw = damp(this._yaw, this.aimYaw, 32, dt);
    this._pitch = damp(this._pitch, this.aimPitch, 32, dt);
    this.lookPrepared = true;
  }

  update(dt, target, look, zoom, castRay, groundAt) {
    const cam = this.camera;
    if (this.free) { cam.position.copy(this.free.position); cam.lookAt(this.free.target); return; }
    if (!this.lookPrepared) this.look(look, dt);
    this.lookPrepared = false;
    const close=this.shoulder&&!this.interior&&!this.rest;
    this.shoulderBlend=damp(this.shoulderBlend,close?1:0,close?11:8,dt);
    if(this.shoulderBlend<.0004)this.shoulderBlend=0;
    const blend=this.shoulderBlend;
    if(close)this.shoulderDistance=THREE.MathUtils.clamp(this.shoulderDistance+zoom*.18,1.42,2.45);
    else if(this.interior)this.roomZoom=THREE.MathUtils.clamp((this.roomZoom??1)+zoom*.070,.80,1.26);
    else this.want=THREE.MathUtils.clamp(this.want+zoom*.5,2.8,13);
    const lens=this.fieldOfView-4*blend;
    if(cam.isPerspectiveCamera&&Math.abs(cam.fov-lens)>.007){cam.fov=lens;cam.updateProjectionMatrix();}
    const skyLook=(1-blend)*THREE.MathUtils.smoothstep(-this.pitch,.38,1.28);
    const boom=THREE.MathUtils.lerp(THREE.MathUtils.lerp(this.want,this.shoulderDistance,blend),1.45,skyLook);
    if(this.rest){
      const rest=this.rest,blend=rest.warm||0;
      const r=blend>.001&&rest.warmEye?{...rest,position:rest.position.clone().lerp(rest.warmEye,blend),target:rest.target.clone().lerp(rest.warmFocus,blend)}:rest;
      const focus=r.target,orbit=r.orbit||0,tilt=r.tilt||0;
      this.restCheck=(this.restCheck||0)-dt;
      if(!this.restShot||this.restCheck<=0||Math.abs(orbit-this.lastOrbit)>.012||Math.abs(tilt-this.lastTilt)>.012){
        this.restShot=firesideEye(r,castRay,groundAt,this.restShot?.angle);
        this.restCheck=.28;this.lastOrbit=orbit;this.lastTilt=tilt;
      }
      const eye=this.restShot.eye;
      if(!this.restFocus)this.restFocus=new THREE.Vector3(0,0,-1).applyQuaternion(cam.quaternion).multiplyScalar(6).add(cam.position);
      cam.position.lerp(eye,1-Math.exp(-2.2*dt));this.restFocus.lerp(focus,1-Math.exp(-2.2*dt));cam.lookAt(this.restFocus);this.restActive=true;return;
    }
    if(this.restActive){this.restActive=false;this.restFocus=null;this.restShot=null;this.restExit=1.4;}
    const oldRotation=this.restExit>0||this.exitBlend>0?cam.quaternion.clone():null;

    if(this.interior){
      const c=this.interior.center, distance=this.interior.distance*(this.roomZoom??1);
      const centre=new THREE.Vector3(c.x+(target.x-c.x)*.14,c.y,c.z+(target.z-c.z)*.14);
      const eye=centre.clone().addScaledVector(new THREE.Vector3(.10,.84,.53).normalize(),distance);
      const shot=this.cabinShot;
      cam.userData.cabinLook=shot?.weight>.15?shot.focus:null;
      cam.userData.cabinWeight=shot?.weight||0;
      if(shot){
        const aspect=cam.aspect||1,axis=shot.eye.clone().normalize(),distance=shot.eye.length()*Math.max(1,.78/aspect);
        const focus=shot.focus.clone(),right=UP.clone().cross(axis).normalize();
        if(shot.panel){
          const span=distance*Math.tan(THREE.MathUtils.degToRad(cam.fov/2));
          if(aspect>=1.16)focus.addScaledVector(right,span*aspect*.26);
          else focus.addScaledVector(axis.clone().cross(right),-span*.33);
        }
        eye.lerp(focus.clone().addScaledVector(axis,distance),shot.weight);
        centre.lerp(focus,shot.weight);
      }
      const orientation=new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(eye,centre,UP));
      const blend=1-Math.exp(-5.3*dt);
      cam.position.lerp(eye,blend);cam.quaternion.slerp(orientation,blend);
      this.exitBlend=1.15;this.pivot.set(target.x,target.y+1.35,target.z);return;
    }
    cam.userData.cabinLook=null;cam.userData.cabinWeight=0;
    const oldPosition=(this.exitBlend>0||oldRotation)?cam.position.clone():null;
    const goal = new THREE.Vector3(target.x,target.y+1.35+.15*blend,target.z);
    if (this.pivot.lengthSq() === 0) this.pivot.copy(goal);
    this.pivot.x = damp(this.pivot.x, goal.x, 10+10*blend, dt);
    this.pivot.z = damp(this.pivot.z, goal.z, 10+10*blend, dt);
    this.pivot.y = damp(this.pivot.y, goal.y, 5+9*blend, dt);
    const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    const back = new THREE.Vector3(-Math.sin(this.yaw) * cp, sp, -Math.cos(this.yaw) * cp);
    const right = new THREE.Vector3(-Math.cos(this.yaw), 0, Math.sin(this.yaw));
    const k = Math.min(1, this.want / 6.4);
    // Keep the shoulder offset outside trunks, then leave clearance around the camera.
    const shoulder=THREE.MathUtils.lerp(this.side*k,1.13,blend),sign=Math.sign(shoulder)||1;
    const sideHit=castRay(this.pivot,right.clone().multiplyScalar(sign),Math.abs(shoulder)+.25);
    const side=sideHit==null?shoulder:sign*Math.min(Math.abs(shoulder),Math.max(0,sideHit-.3));
    const from = this.pivot.clone().addScaledVector(right,side);
    let hit=null;
    for(const offset of [new THREE.Vector3(),right.clone().multiplyScalar(.25),right.clone().multiplyScalar(-.25),new THREE.Vector3(0,.2,0),new THREE.Vector3(0,-.2,0)]){
      const d=castRay(from.clone().add(offset),back,boom+.4);
      if(d!=null&&(hit==null||d<hit))hit=d;
    }
    const clearance=THREE.MathUtils.lerp(.30,.23,blend);
    const available=hit==null?boom:Math.max(.075,Math.min(boom,hit-clearance));
    this.distance=damp(this.distance,available,available<this.distance?18:2.5+5*blend,dt);
    if(hit!=null&&blend>.025)this.distance=Math.min(this.distance,available);
    cam.position.copy(from).addScaledVector(back, this.distance);
    const floor = groundAt(cam.position.x, cam.position.z) + 0.45;
    let raised = 0;
    if (cam.position.y < floor) { raised = floor - cam.position.y; cam.position.y = floor; }
    const lookAt=from.clone().addScaledVector(back,-6);
    lookAt.y+=this.lift*k-raised*this.sink;
    if(blend>0){
      // Converge the offset shoulder sight at working distance to remove close-range parallax.
      const cut=this.pivot.clone().addScaledVector(back,-1.12);cut.y-=.22;
      const direction=lookAt.clone().sub(cam.position).normalize().lerp(cut.sub(cam.position).normalize(),blend).normalize();
      lookAt.copy(cam.position).add(direction);
    }
    if(skyLook){const skyPoint=cam.position.clone().addScaledVector(back,-6);lookAt.lerp(skyPoint,skyLook);}
    cam.lookAt(lookAt);
    if(oldRotation){
      const keep=Math.exp(-(this.restExit>0?2.2:4.8)*dt);
      cam.position.lerp(oldPosition,keep);cam.quaternion.slerp(oldRotation,keep);
      this.exitBlend=Math.max(0,(this.exitBlend||0)-dt);this.restExit=Math.max(0,(this.restExit||0)-dt);
    }
  }
}

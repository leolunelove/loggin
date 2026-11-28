import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {waterSamples} from '../src/water-audio.js';
import {timberSamples} from '../src/timber-audio.js';
import {ForestAudio} from '../src/audio.js';
import {createTreeFall,treeFallPose,trunkGroundGap} from '../src/mechanics.js';

const param=()=>({value:0,setTargetAtTime(v){this.value=v;},setValueAtTime(v){this.value=v;},linearRampToValueAtTime(v){this.value=v;},exponentialRampToValueAtTime(v){this.value=v;},cancelScheduledValues(){}});
function context(){
 const c={currentTime:10,sampleRate:22050,destination:{},sources:[],oscillators:0,resume:()=>Promise.resolve(),decodeAudioData:async()=>({duration:.4}),createBuffer:(_,n)=>({getChannelData:()=>new Float32Array(n)})};
 const node=()=>({gain:param(),pan:param(),frequency:param(),Q:param(),connect(n){return n;},disconnect(){}});
 c.createGain=c.createStereoPanner=c.createBiquadFilter=node;
 c.createDynamicsCompressor=()=>({...node(),threshold:param(),knee:param(),ratio:param(),attack:param(),release:param()});
 c.createBufferSource=()=>{const s={...node(),playbackRate:param(),start(at){this.startedAt=at;},stop(at){this.stoppedAt=at;}};c.sources.push(s);return s;};
 c.createOscillator=()=>{c.oscillators++;return {...node(),start(){},stop(){}};};return c;
}
async function engine(){const c=context();const a=new ForestAudio({contextFactory:()=>c,fetcher:async()=>({ok:true,arrayBuffer:async()=>new ArrayBuffer(4)}),random:()=>.4});await a.start();return {a,c};}

test('recorded audio is decoded before play; axe hits use no oscillators or delayed timers',async()=>{
 const {a,c}=await engine();assert.equal(a.buffers.size,7);const count=c.sources.length;
 a.hit(1,0,{x:0,z:0});a.hit(1,0,{x:0,z:0});
 assert.equal(c.sources.length,count+2);assert.equal(c.sources.at(-1).startedAt,10);assert.equal(c.oscillators,0);
 assert.notEqual(c.sources.at(-1).buffer,c.sources.at(-2).buffer,'no immediately repeated take');clearInterval(a.birds);
});
test('a fall has one crack, a growing rush, and exactly one landing at contact',async()=>{
 const {a,c}=await engine();const t={type:1,r:.2,x:0,z:0};const start=c.sources.length;
 const fall=a.beginFall(t);assert.equal(c.sources.length,start+2);a.updateFall(fall,.6);assert.ok(fall.voice.level.gain.value>0);
 a.land(fall);const count=c.sources.length;assert.ok(fall.landed);assert.equal(count,start+3);a.land(fall);assert.equal(c.sources.length,count);
 assert.ok(fall.voice.source.stoppedAt>10);clearInterval(a.birds);
});
test('mute also suppresses newly requested axe and fall sounds',async()=>{
 const {a,c}=await engine();await a.start(false);const start=c.sources.length;a.hit();a.land(a.beginFall({type:0,r:.5,x:0,z:0}));assert.equal(c.sources.length,start);assert.equal(a.master.gain.value,0);clearInterval(a.birds);
});
test('log bundles have a second settling knock and the axle has a distinct bounded friction sound',()=>{
  let seed=4;const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  const rate=22050,stack=timberSamples(rate,false,random),creak=timberSamples(rate,true,random);
  const energy=(s,a,b)=>s.slice(rate*a,rate*b).reduce((n,v)=>n+v*v,0);
  for(const s of [stack,creak]){assert.ok(s.every(Number.isFinite));assert.ok(s.every(v=>Math.abs(v)<=.8));assert.ok(Math.abs(s.at(-1))<.001);}
  assert.ok(energy(stack,0,.012)>.01);assert.ok(energy(stack,.076,.092)>energy(stack,.060,.076));assert.ok(energy(creak,.08,.23)>.05);
});
test('cart and rack voices stay local, respect mute and reuse their own wood samples',async()=>{
  const {a,c}=await engine(),p={x:0,z:1};let count=c.sources.length;
  a.cartRoll({x:30,z:0},1);assert.equal(c.sources.length,count);
  a.cartRoll(p,1);a.cartRoll(p,.1);a.stack(p,15);assert.equal(c.sources.length,count+3);
  assert.equal(c.sources.at(-3).buffer,c.sources.at(-2).buffer);assert.notEqual(c.sources.at(-1).buffer,c.sources.at(-2).buffer);
  await a.start(false);a.stack(p,8);a.cartRoll(p,1);assert.equal(c.sources.length,count+3);clearInterval(a.birds);
});
test('a missing audio file does not reject forest preload',async()=>{
 const warn=console.warn;console.warn=()=>{};try{const a=new ForestAudio({fetcher:async()=>({ok:false})});assert.deepEqual(await a.preload(),[]);}finally{console.warn=warn;}
});
test('landing pose follows sloping ground and precedes its single landing event',()=>{
 for(const slope of [-.12,0,.12]){
  const t={x:0,y:0,z:0,type:1,h:20,r:.2},height=(x,z)=>z*slope;
  const p=createTreeFall(t,0,1,height);
  assert.ok(Math.abs(trunkGroundGap(t,p.contactAngle,0,1,height))<.0001);
  assert.equal(treeFallPose(p,p.duration-.0001).landed,false);assert.equal(treeFallPose(p,p.duration).landed,true);
  assert.equal(treeFallPose(p,p.duration).angle,p.contactAngle);
 }
 const light=createTreeFall({x:0,y:0,z:0,type:1,h:16,r:.2},1,0,()=>0),heavy=createTreeFall({x:0,y:0,z:0,type:2,h:24,r:1.1},1,0,()=>0);
 assert.ok(heavy.duration>light.duration);
});
test('shipped contact clips have immediate attacks, no clipping, and bounded size',()=>{
 let bytes=0;
 for(const name of ['axe-1','axe-2','axe-3','axe-4','trunk-crack','tree-land']){
  const data=fs.readFileSync(new URL(`../public/audio/${name}.wav`,import.meta.url));bytes+=data.length;
  assert.equal(data.toString('ascii',0,4),'RIFF');assert.equal(data.readUInt32LE(24),22050);
  let onset=-1,peak=0;for(let i=44;i<data.length;i+=2){const v=Math.abs(data.readInt16LE(i))/32768;if(v>.03&&onset<0)onset=(i-44)/2;peak=Math.max(peak,v);}
  assert.ok(onset/22050<.002,`${name} attack is delayed`);assert.ok(peak<.96);
 }
 assert.ok(bytes<200000);
});

test('campfire has one persistent stereo loop, spatial gain, indoor filtering and sound toggle silence',async()=>{const {a,c}=await engine();const p={x:0,z:0};a.listener={x:1,z:0,yaw:0};a.updateFire(p,true);const source=a.fire.source,count=c.sources.length;assert.equal(source.loop,true);const near=a.fire.level.gain.value;a.updateFire(p,true,true);assert.ok(a.fire.level.gain.value<near);assert.equal(a.fire.filter.frequency.value,850);a.listener.x=30;a.updateFire(p,true);assert.equal(a.fire.level.gain.value,0);a.listener.x=1;a.updateFire(p,true);assert.equal(c.sources.length,count);await a.start(false);a.updateFire(p,true);assert.equal(a.fire.level.gain.value,0);await a.start(true);a.updateFire(p,true);assert.ok(a.fire.level.gain.value>0);assert.equal(a.fire.source,source);a.updateFire(p,false);assert.equal(a.fire.level.gain.value,0);clearInterval(a.birds);});
test('rain keeps two persistent loops and crossfades outdoor wash to roof patter without bypassing mute',async()=>{const {a,c}=await engine();a.updateRain(1,0);const sources=a.rainVoices.map(v=>v.source),count=c.sources.length;assert.ok(sources.every(s=>s.loop));assert.equal(a.rainVoices[1].level.gain.value,0);const outdoor=a.rainVoices[0].level.gain.value;a.updateRain(1,1);assert.ok(a.rainVoices[1].level.gain.value>outdoor);assert.ok(a.rainVoices[0].level.gain.value<outdoor);a.updateRain(1,.7);assert.equal(c.sources.length,count);await a.start(false);a.updateRain(1,1);assert.ok(a.rainVoices.every(v=>v.level.gain.value===0));await a.start(true);a.updateRain(0,0);assert.ok(a.rainVoices.every(v=>v.level.gain.value===0));a.updateRain(1,1,false);assert.ok(a.rainVoices.every(v=>v.level.gain.value===0));assert.equal(c.sources.length,count);clearInterval(a.birds);});

test('the river has distinct immediate splash and boot sounds, cached variations, clean tails and mute support',async()=>{
 const {a,c}=await engine(),bank={x:1,y:0,z:1};
 const impact=a.water(bank,.93),step=a.water(bank,.28,true);
 assert.equal(impact.source.startedAt,c.currentTime);assert.equal(step.source.startedAt,c.currentTime);
 assert.ok(impact.level.gain.value>step.level.gain.value*2);
 const keys=[...a.buffers.keys()];assert.ok(keys.some(k=>k.startsWith('body-splash'))&&keys.some(k=>k.startsWith('boot-slosh')));
 a.water(bank,.8);assert.equal([...a.buffers.keys()].filter(k=>k.startsWith('body-splash')).length,2);
 a.on=false;assert.equal(a.water(bank,1),undefined);
 for(const rate of [22050,48000]){
  const hit=waterSamples(rate,false,1),boot=waterSamples(rate,true,2);
  assert.ok(hit.length>boot.length*2);assert.ok(hit.every(n=>Number.isFinite(n)&&Math.abs(n)<1));
  assert.ok(hit.slice(0,rate*.025).some(n=>Math.abs(n)>.10));assert.equal(Math.abs(hit.at(-1)),0);
  assert.notDeepEqual(hit.slice(200,300),waterSamples(rate,false,2).slice(200,300));
 }
});

test('damp soles play alternating quiet takes and become silent as the soles dry',async()=>{
 const {a,c}=await engine(),p={x:0,z:0};
 const fresh=a.dampStep(p,1),fading=a.dampStep(p,.33),river=a.water(p,.5,true);
 assert.ok(fresh.level.gain.value<river.level.gain.value&&fading.level.gain.value<fresh.level.gain.value);
 assert.notEqual(fresh.source.buffer,fading.source.buffer);
 const n=c.sources.length;assert.equal(a.dampStep(p,.05),undefined);
 await a.start(false);assert.equal(a.dampStep(p,.95),undefined);assert.equal(c.sources.length,n);
 clearInterval(a.birds);
});

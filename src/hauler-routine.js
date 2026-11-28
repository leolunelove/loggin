const count=(value,max=1e6)=>Math.max(0,Math.min(max,Math.floor(Number(value)||0)));
const phases=['work','travel','release','walk','settle','rest','rise','back','grip','idle'];
export function readHauler(raw){
  const h=raw||{},position=Number.isFinite(h.x)&&Number.isFinite(h.z)&&Math.abs(h.x)<512&&Math.abs(h.z)<512;
  return {kind:['lunch','fire'].includes(h.kind)?h.kind:null,phase:phases.includes(h.phase)?h.phase:'work',
    day:count(h.day),lunchDay:count(h.lunchDay),fireDay:Number.isInteger(h.fireDay)?Math.max(-1,Math.min(1e6,h.fireDay)):-1,
    restAge:Number.isFinite(h.restAge)?Math.max(0,Math.min(1e6,h.restAge)):0,
    age:Number.isFinite(h.age)?Math.max(0,Math.min(1e6,h.age)):0,resume:h.resume===true,
    x:position?h.x:null,z:position?h.z:null,yaw:Number.isFinite(h.yaw)?h.yaw:0};
}
export function haulerTime(state){
  if(state.hour>=18.5||state.hour<6.5)return {kind:'fire',day:Math.max(0,state.day-(state.hour<6.5?1:0))};
  if(state.hour>=12&&state.hour<14)return {kind:'lunch',day:state.day};
  return null;
}
export function wantsHaulerBreak(state){
  const h=state.woodland.hauler,at=haulerTime(state);
  return at&&(at.kind==='lunch'?h.lunchDay<at.day:h.fireDay<at.day)?at:null;
}
export function haulerBreakOver(state,h){
  if(h.kind==='fire')return haulerTime(state)?.kind!=='fire';
  const cycle=h.age%24;
  return h.age>=27&&(cycle<3||cycle>20)&&(state.day!==h.day||state.hour>=13.35||state.hour<12);
}
export function haulerRoutineLabel(state){
  const h=state.woodland.hauler;
  if(!h||!h.kind||h.phase==='work'||h.phase==='idle')return '';
  if(h.phase==='travel')return h.kind==='lunch'?'Hauler heading to lunch':'Hauler coming home for the evening';
  if(['rise','back','grip'].includes(h.phase))return 'Hauler returning to the handcart';
  return h.kind==='lunch'?(state.woodland.creek.stage===3?'Hauler having lunch at the landing':'Hauler having lunch at camp'):'Hauler resting by the campfire';
}

import {haulerRoutineLabel} from './hauler-routine.js';

// A single, forgiving crossing grows through three permanent stages.
export const CREEK_NAME='Birch crossing';
export const creekComplete=s=>s.woodland?.creek?.stage===3;
export function readCreek(raw){
  const v=raw||{},p=v.source;
  const source=Number.isInteger(p?.tree)&&p.tree>=0&&p.tree<=99999&&
    Number.isFinite(p.lo)&&Number.isFinite(p.hi)&&p.lo>=.38&&p.hi-p.lo>=9&&p.hi<=100
    ?{tree:p.tree,lo:p.lo,hi:p.hi}:null;
  return {found:v.found===true,stage:Math.max(0,Math.min(3,Math.floor(Number(v.stage)||0))),source};
}
export function contributeCrossing(s){
  const c=s.woodland.creek;
  if(!c.found||c.stage>=3)return false;
  if(c.stage>0){if(s.planks<4)return false;s.planks-=4;}
  c.stage++;return true;
}
export function buildCreekCart(s){
  const c=s.woodland.cart;
  if(!creekComplete(s)||c.built||s.planks<8)return false;
  s.planks-=8;Object.assign(c,{built:true,route:3,progress:1,returning:true,wait:0,x:null,z:null});return true;
}
export function crossingPage(s,candidate,atLanding=false){
  const c=s.woodland.creek,w=s.woodland,cart=w.cart;
  const button=(id,text,on=true)=>'<button class="journal-button" data-creek="'+id+'" '+(on?'':'disabled')+'>'+text+'</button>';
  let body='<div class="stock-line"><span>Shared stock</span><b>'+s.planks+' planks</b><b>'+(s.wood-s.hardwood)+' logs</b></div>';
  const stories=[
    ['A trunk, two banks','The old rope is still sound. Lash this fallen tree to the bank posts, then add a broad deck for the handcart.','Secure the trunk · Use the rope here'],
    ['Rope holds the crossing','The trunk is secured. Lay the first half of the deck from the near bank.','Lay the near half · 4 planks'],
    ['Halfway over','Finish the boards and the small ramps. The handcart and its hauler will have a route to the eastern timber landing.','Finish the deck · 4 planks'],
    ['A new way through','Your crossing now connects camp to the eastern timber landing. Logs stacked there are available at every home.']
  ],[title,story,label]=stories[c.stage];
  body+='<section class="journal-row"><h3>'+title+'</h3><p>'+story+'</p><progress aria-label="Crossing built" value="'+c.stage+'" max="3"></progress>';
  if(c.stage<3){
    body+=button('build',candidate?label:'Find a spanning trunk',!!candidate&&(c.stage===0||s.planks>=4));
    if(c.stage>0&&s.planks<4)body+='<p>Saw 8 ordinary logs into 2 planks at the camp sawmill. Every delivery stays built.</p>';
  }else if(!cart.built)body+=button('cart','Bring a handcart · 8 planks',s.planks>=8);
  else if(!cart.hired)body+=button('hire','Invite the hauler · 16 logs',s.wood-s.hardwood>=16);
  else body+=button('round','Send the hauler over',!cart.running)+'<p>'+(haulerRoutineLabel(s)||(cart.running?'The hauler is on the trail. You can keep exploring.':'A return trip takes about a minute. Follow along or wait at the landing.'))+'</p>';
  body+='</section>';
  if(c.stage===3&&s.carried&&atLanding)body+='<section class="journal-row"><h3>Timber landing</h3><p>'+s.carried+' logs in your bag. Shared stock is credited as soon as you stack them.</p>'+button('unload','Stack your bag')+'</section>';
  return body;
}

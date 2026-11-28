import test from 'node:test';
import assert from 'node:assert/strict';
import {freshState,sanitize} from '../src/economy.js';
import {readHauler,haulerTime,wantsHaulerBreak,haulerBreakOver,haulerRoutineLabel} from '../src/hauler-routine.js';

test('midday is one lunch per camp day and evening continues across midnight',()=>{
  const s=freshState();s.hour=11.99;assert.equal(wantsHaulerBreak(s),null);
  s.hour=12;assert.equal(wantsHaulerBreak(s).kind,'lunch');
  s.woodland.hauler.lunchDay=s.day;assert.equal(wantsHaulerBreak(s),null);
  s.hour=18.5;const evening=wantsHaulerBreak(s);assert.equal(evening.kind,'fire');
  s.woodland.hauler.fireDay=evening.day;s.day++;s.hour=.5;
  assert.equal(haulerTime(s).day,evening.day);assert.equal(wantsHaulerBreak(s),null);
  s.hour=6.5;assert.equal(haulerTime(s),null);s.hour=12;
  assert.equal(wantsHaulerBreak(s).kind,'lunch');
});

test('lunch finishes between eating beats and the fireside rest ends at morning',()=>{
  const s=freshState();s.hour=15;
  const h={kind:'lunch',day:s.day,age:26};assert.equal(haulerBreakOver(s,h),false);
  h.age=30;assert.equal(haulerBreakOver(s,h),false);h.age=46;assert.equal(haulerBreakOver(s,h),true);
  h.kind='fire';s.hour=23;assert.equal(haulerBreakOver(s,h),false);
  s.hour=6.5;assert.equal(haulerBreakOver(s,h),true);
});

test('an interrupted routine retains its phase, spot and return to work through the real save reader',()=>{
  const s=freshState();s.woodland.hauler={kind:'fire',phase:'rest',day:4,fireDay:4,lunchDay:4,age:19.3,restAge:0,resume:true,x:3.4,z:6.9,yaw:2.7};
  const saved=sanitize(JSON.parse(JSON.stringify(s)));assert.deepEqual(saved.woodland.hauler,s.woodland.hauler);
  assert.match(haulerRoutineLabel(saved),/campfire/);
  const h=readHauler({kind:'bad',phase:'bad',x:Infinity,z:5,age:-9});
  assert.equal(h.kind,null);assert.equal(h.phase,'work');assert.equal(h.x,null);assert.equal(h.age,0);
});

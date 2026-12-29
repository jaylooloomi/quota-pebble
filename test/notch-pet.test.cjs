const {test}=require('node:test'),assert=require('node:assert/strict');
const behavior=require('../src/ui/pet-behavior'),animation=require('../src/ui/pet-animation');
const all=['drink','eat','hello','recharge','sad','sleep'];
test('a standing pet plays every action in turn and never walks away to eat',()=>{
  const pet=behavior.create(Math.random,{standing:true}),seen=[];let mode='walk';
  for(let i=0;i<20*600&&seen.length<12;i++){const next=pet.step(.05).mode;assert.notEqual(next,'seek');if(next!==mode&&next!=='walk')seen.push(next);mode=next;}
  assert.deepEqual([...seen.slice(0,6)].sort(),all);assert.deepEqual([...seen.slice(6)].sort(),all);
  seen.forEach((action,i)=>assert.notEqual(action,seen[i-1]));
});
test('a standing pet can start its next action at once, so each look shows a new one',()=>{
  const pet=behavior.create(Math.random,{standing:true}),seen=[];
  for(let i=0;i<6;i++)seen.push(pet.next());
  assert.deepEqual([...seen].sort(),all);assert.equal(pet.step(.05).mode,seen[5]);
});
test('every action picks its own frames for the whole time it runs',()=>{
  const set=name=>({claude:Array.from({length:12},(_,i)=>name+i)});
  const sets={greetings:set('hello'),sad:set('sad').claude.slice(0,6),rest:set('rest'),care:set('care'),recharge:set('recharge')};sets.sad={claude:sets.sad};
  for(const mode of ['walk',...all])for(let age=0;age<9000;age+=130){
    const {frames,sample}=animation.still(sets,mode,'claude',age);
    assert.ok(frames[sample.frame]&&frames[sample.next],mode+' '+age);assert.ok(sample.mix>=0&&sample.mix<=1);
    if(mode==='drink')assert.ok(sample.frame<6);if(mode==='eat')assert.ok(sample.frame>=6);
  }
  assert.equal(animation.still(sets,'eat','claude',500,true).sample.mix,0,'reduced motion shows one still picture');
});

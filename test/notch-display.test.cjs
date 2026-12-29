const {test}=require('node:test'),assert=require('node:assert/strict');
const {displayChoices,readDisplay,resolveDisplay}=require('../dist/notch-display');
const screenAt=(id,x,y,width=2880,height=1620,label='')=>({id,label,bounds:{x,y,width,height}});
const main=screenAt(1,0,0,2560,1600),right=screenAt(5,3840,0),left=screenAt(7,-2880,0),above=screenAt(6,456,-1620);
const all=[main,right,left,above];

test('each connected screen is described by where it sits relative to the main one',()=>{
  assert.deepEqual(displayChoices(all,1).map(c=>[c.id,c.side,c.number]),[['1','main',0],['7','left',0],['5','right',0],['6','above',0]]);
  assert.equal(displayChoices([main,screenAt(8,100,1600)],1)[1].side,'below');
});
test('screens on the same side are numbered outward from the main one',()=>{
  const far=screenAt(9,6720,0);
  assert.deepEqual(displayChoices([far,main,right],1).map(c=>[c.id,c.side,c.number]),[['1','main',0],['5','right',1],['9','right',2]]);
});
test('a chosen screen is found by id even after it moved',()=>{
  const saved=readDisplay({id:'5',x:3840,y:0,width:2880,height:1620});
  const moved=screenAt(5,-5000,0);
  assert.equal(resolveDisplay(saved,[main,moved]),moved);
});
test('a chosen screen whose id changed is found by its exact place and size',()=>{
  const saved=readDisplay({id:'99',x:-2880,y:0,width:2880,height:1620});
  assert.equal(resolveDisplay(saved,all),left);
});
test('an unplugged or unset screen resolves to nothing so the caller can fall back',()=>{
  assert.equal(resolveDisplay(readDisplay({id:'99',x:9000,y:0,width:800,height:600}),all),undefined);
  assert.equal(resolveDisplay(undefined,all),undefined);
});
test('damaged saved values are ignored',()=>{
  for(const raw of [null,'5',{},{id:5,x:0,y:0,width:1,height:1},{id:'5',x:'0',y:0,width:1,height:1},{id:'5',x:0,y:0,width:NaN,height:1},{id:'x'.repeat(65),x:0,y:0,width:1,height:1}])assert.equal(readDisplay(raw),undefined);
});

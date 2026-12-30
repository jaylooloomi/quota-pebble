const test=require('node:test'),assert=require('node:assert/strict'),{weather}=require('../dist/weather');
const reply=(t,body)=>{const real=global.fetch,asked=[];t.after(()=>{global.fetch=real;});global.fetch=async url=>{asked.push(new URL(url));return {ok:true,json:async()=>body};};return asked;};
const london={id:2643743,name:'倫敦',country:'英國',latitude:51.5085,longitude:-.1257},shown={id:2643743,name:'倫敦, 英國',latitude:51.5085,longitude:-.1257};
test('places are searched in the chosen language',async t=>{
  const asked=reply(t,{results:[london]});
  assert.deepEqual(await weather({search:' London ',language:'zh-TW'}),[shown]);
  assert.equal(asked[0].searchParams.get('language'),'zh-TW');assert.equal(asked[0].searchParams.get('name'),'London');
  for(const bad of [{search:'',language:'en'},{search:'x'.repeat(65),language:'en'},{search:'London',language:'xx'},{search:5,language:'en'},{id:-1,language:'en'},{id:'1',language:'en'}])assert.equal(await weather(bad),null);
  assert.equal(asked.length,1);
});
test('a known place is named by its id',async t=>{
  const asked=reply(t,london);
  assert.deepEqual(await weather({id:2643743,language:'zh-TW'}),[shown]);
  assert.ok(asked[0].pathname.endsWith('/get'));assert.equal(asked[0].searchParams.get('id'),'2643743');
});
test('a place saved without an id is only recognized at the same coordinates',async t=>{
  reply(t,{results:[{...london,id:1,country:'加拿大',latitude:42.98,longitude:-81.23},london]});
  assert.deepEqual(await weather({search:'London',language:'zh-TW',near:london}),[shown]);
});

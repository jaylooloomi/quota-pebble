const test=require('node:test');
const assert=require('node:assert/strict');
const {notchBounds}=require('../dist/window-position');
const {weather}=require('../dist/weather');
test('notch centers on the work area at mixed scale factors, including negative origins',()=>{
 for(const [w,h] of [[1920,1080],[2560,1440],[3840,2160]]){
   for(const scale of [1,1.25,1.5,2]){
     for(const expanded of [true,false]){
       const area={x:-Math.round(w/scale),y:-75,width:Math.round(w/scale),height:Math.round(h/scale)-48};
       const r=notchBounds(area,expanded);
       assert.equal(r.y,area.y);
       assert.ok(Math.abs(r.x+r.width/2-area.x-area.width/2)*scale<=1);
       assert.ok(r.height<=area.height&&r.width<=area.width);
       assert.equal(r.width,784);assert.equal(r.height,Math.min(area.height,expanded?680:318));
     }
   }
 }
 assert.deepEqual(notchBounds({x:0,y:50,width:440,height:300},false),{x:0,y:50,width:440,height:300});
});
test('weather rejects invalid coordinates, caches successes and marks expired fallback',async t=>{
 const now=Date.now();
 const clock=t.mock.method(Date,'now',()=>now);
 const fetch=t.mock.method(global,'fetch',async url=>{
   assert.equal(new URL(url).origin,'https://api.open-meteo.com');
   return {ok:true,json:async()=>({current:{time:'12:00'},hourly:{time:[]},daily:{time:[]}})};
 });
 assert.equal(await weather({latitude:91,longitude:0}),null);
 assert.equal(await weather('  '),null);
 assert.equal(fetch.mock.callCount(),0);
 const input={latitude:51,longitude:0};
 const first=await weather(input);
 assert.equal(first.at,now);
 assert.deepEqual(await weather(input),first);
 assert.equal(fetch.mock.callCount(),1);
 clock.mock.mockImplementation(()=>now+900001);
 fetch.mock.mockImplementation(async()=>{throw Error('offline')});
 assert.equal((await weather(input)).stale,true);
 assert.equal(await weather({latitude:1,longitude:1}),null);
});
test('city search encodes input and returns only display and forecast fields',async t=>{
 const fetch=t.mock.method(global,'fetch',async()=>({ok:true,json:async()=>({results:[{name:'Paris',country:'France',latitude:48,longitude:2,id:123}]})}));
 assert.deepEqual(await weather({search:'Paris&count=100',language:'en'}),[{id:123,name:'Paris, France',latitude:48,longitude:2}]);
 const url=new URL(fetch.mock.calls[0].arguments[0]);
 assert.equal(url.hostname,'geocoding-api.open-meteo.com');
 assert.equal(url.searchParams.get('count'),'5');
});

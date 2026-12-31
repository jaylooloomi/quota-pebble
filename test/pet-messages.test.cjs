const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');const {PetMessages,parseFeed,feedUrl,publicAddress}=require('../dist/pet-messages');
const rss=items=>'<rss version="2.0"><channel><title>Test</title>'+items.map(([id,title])=>'<item><guid>'+id+'</guid><title><![CDATA['+title+']]></title></item>').join('')+'</channel></rss>';
const {RssTitleTranslator}=require('../dist/rss-translation');

function translatedFeed(t, request, timeoutMs){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pebble-feed-'));
  let now=Date.now(),xml=rss([['old','Previously published']]);
  const translator=new RssTitleTranslator(request,()=>now,timeoutMs);
  const feed=new PetMessages(path.join(dir,'feed.json'),()=>{},async()=>xml,()=>now,true,translator);
  t.after(()=>{feed.close();fs.rmSync(dir,{recursive:true,force:true});});
  return {feed, async next(entries){
    now+=900001;
    xml=rss(entries);
    await feed.tick();
  }};
}

test('only new RSS titles are sent to Google and the bubble receives a cached Traditional Chinese title',async t=>{
  const titles=[];
  const {feed,next}=translatedFeed(t,async(url,options)=>{
    assert.equal(url.origin,'https://translate.googleapis.com');
    assert.equal(url.pathname,'/translate_a/single');
    assert.deepEqual(Object.fromEntries(url.searchParams),{
      client:'gtx',sl:'auto',tl:'zh-TW',dt:'t',q:'NASA Rocket Challenge',
    });
    assert.equal(options.redirect,'error');
    titles.push(url.searchParams.get('q'));
    return Response.json([[['NASA '],['火箭挑戰賽']]]);
  });
  await feed.tick();
  feed.preview();
  assert.deepEqual(titles,[],'initial feed and preview do not call Google');
  feed.acknowledge(feed.snapshot().items[0].id);
  await next([['new','NASA Rocket Challenge'],['new','NASA Rocket Challenge']]);
  await next([['another','NASA Rocket Challenge']]);
  assert.deepEqual(titles,['NASA Rocket Challenge']);
  assert.deepEqual(feed.snapshot().items.map(({title,source})=>({title,source})),[
    {title:'NASA 火箭挑戰賽',source:'github.blog'},
    {title:'NASA 火箭挑戰賽',source:'github.blog'},
  ]);
});

test('Google 429 delivers original RSS titles without marking the feed unhealthy',async t=>{
  let requests=0;
  const {feed,next}=translatedFeed(t,async()=>{
    requests++;
    return new Response(null,{status:429,headers:{'Retry-After':'1800'}});
  });
  await feed.tick();
  await next([['a','First headline']]);
  await next([['b','Second headline']]);
  assert.equal(requests,1,'the second poll respects the Google cooldown');
  assert.equal(feed.snapshot().sources[0].error,false);
  assert.deepEqual(feed.snapshot().items.map(item=>item.title),['First headline','Second headline']);
});

test('translation deadline aborts an in-flight Google request and displays the original title',async t=>{
  let aborted=false;
  const {feed,next}=translatedFeed(t,async(_url,{signal})=>new Promise((resolve,reject)=>{
    const keepAlive=setTimeout(()=>resolve(Response.json([[['Too late']]])),1000);
    signal.addEventListener('abort',()=>{
      clearTimeout(keepAlive);
      aborted=true;
      reject(signal.reason);
    },{once:true});
  }),20);
  await feed.tick();
  await next([['new','Original headline']]);
  assert.equal(aborted,true);
  assert.equal(feed.snapshot().items[0].title,'Original headline');
});
test('a decoded tag name survives a translator, and a queued article beyond the latest six still opens',async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pebble-feed-')),item=(k,t)=>`<item><guid>${k}</guid><title>${t}</title><link>https://example.com/${k}</link></item>`,feed=items=>'<rss version="2.0"><channel><title>x</title>'+items.join('')+'</channel></rss>';
  let now=Date.now(),xml=feed([item('old','Old')]);const settle=()=>new Promise(r=>setTimeout(r,50)),messages=new PetMessages(path.join(dir,'m.json'),()=>{},async()=>xml,()=>now,true,{translate:async titles=>titles});
  try{for(const s of messages.snapshot().sources)messages.configure('remove',s.id);messages.configure('add','https://example.com/feed.xml');await settle();now+=3600000;
    xml=feed([item('tag','The &amp;lt;dialog&amp;gt; element'),...Array.from({length:8},(_,i)=>item('n'+i,'News '+i)),item('old','Old')]);await messages.tick();
    const items=messages.snapshot().items;assert.equal(items.length,9);assert.ok(items.some(m=>m.title==='The <dialog> element'));for(const m of items)assert.match(messages.link(m.id),/^https:\/\/example\.com\//);
  }finally{messages.close();}
});
test('a title that a feed encoded twice reads as ordinary text',()=>{assert.equal(parseFeed('<rss version="2.0"><channel><title>x</title><item><guid>a</guid><title>Engineering &amp;#038; Safety &amp;amp; NASA&amp;#x2019;s &amp;lt;b&amp;gt; &amp;unknown; &amp;#9999999999;</title></item></channel></rss>')[0].title,'Engineering & Safety & NASA’s <b> &unknown; &#9999999999;');});
test('feed parsers normalize RSS and Atom as plain text, reject entity/oversize input and accept empty channels',()=>{assert.equal(parseFeed(rss([['a','<b>Hello</b> & friend']]))[0].title,'Hello & friend');assert.equal(parseFeed('<feed xmlns="http://www.w3.org/2005/Atom"><entry><id>x</id><title>Hello</title></entry></feed>')[0].title,'Hello');assert.deepEqual(parseFeed(rss([])),[]);assert.equal(parseFeed(rss([['code','Example <!DOCTYPE html>']])).length,1,'DOCTYPE text in CDATA is not a declaration');assert.throws(()=>parseFeed('<!DOCTYPE rss [<!ENTITY x "huge">]><rss/>'));assert.throws(()=>parseFeed('x'.repeat(524289)));assert.throws(()=>parseFeed('<html/>'));assert.throws(()=>parseFeed('<a>'.repeat(65)+'</a>'.repeat(65)));});
test('feed URLs and network addresses reject credentialed URLs and local/private destinations',()=>{for(const url of ['http://example.com/feed','https://user:pass@example.com/feed','https://localhost/feed','https://example.com:444/feed'])assert.throws(()=>feedUrl(url));assert.equal(feedUrl('https://example.com/feed').protocol,'https:');for(const ip of ['127.0.0.1','10.0.0.1','172.16.0.1','192.168.1.1','169.254.169.254','100.64.1.1','::1','::ffff:127.0.0.1','fc00::1','2001:db8::1'])assert.equal(publicAddress(ip),false,ip);assert.equal(publicAddress('8.8.8.8'),true);assert.equal(publicAddress('192.0.66.2'),true,'WordPress public feed address');});
test('first poll and restart seed silently; only new entries notify, duplicates collapse and no quota calls occur',async t=>{const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pebble-feed-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));let now=Date.now(),xml=rss([['a','old']]),calls=0;const file=path.join(dir,'feeds.json'),m=new PetMessages(file,()=>{},async url=>{assert.equal(url,'https://github.blog/feed/');calls++;return xml;},()=>now);await m.tick();assert.equal(m.snapshot().items.length,0);now+=900001;xml=rss([['b','new'],['b','new'],['a','old']]);await m.tick();assert.equal(m.snapshot().items.length,1);m.acknowledge(m.snapshot().items[0].id);now+=900001;await m.tick();assert.equal(m.snapshot().items.length,0);const restored=new PetMessages(file,()=>{},async()=>xml,()=>now);await restored.tick();assert.equal(restored.snapshot().items.length,0);assert.equal(calls,3);m.close();restored.close();});
test('mute stops delivery, disabled sources stop polls, pending queue is bounded with visible overflow',async t=>{const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pebble-feed-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));const m=new PetMessages(path.join(dir,'feed.json'),()=>{},async()=>rss([]));for(let i=0;i<52;i++)m.preview();assert.equal(m.snapshot().items.length,50);assert.equal(m.snapshot().overflow,2);m.configure('mute',true);m.preview();assert.equal(m.snapshot().items.length,0);m.configure('mute',false);m.preview();assert.equal(m.snapshot().items.length,1);m.close();});

test('feeds on one hostname keep independent queued messages and source limits',async t=>{const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pebble-feed-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));let now=Date.now(),fresh=false;const file=path.join(dir,'feed.json');fs.writeFileSync(file,JSON.stringify({version:2,sources:[]}));const m=new PetMessages(file,()=>{},async url=>rss(fresh?[[url,'new']]:[]),()=>now);m.configure('add','https://example.com/a');await new Promise(r=>setImmediate(r));m.configure('add','https://example.com/b');await new Promise(r=>setImmediate(r));now+=900001;fresh=true;await m.tick();assert.equal(m.snapshot().items.length,2);const first=m.snapshot().sources[0].id;m.configure('remove',first);assert.equal(m.snapshot().items.length,1);assert.notEqual(m.snapshot().items[0].sourceId,first);for(let i=0;i<7;i++)m.configure('add','https://example.com/feed-'+i);assert.throws(()=>m.configure('add','https://example.com/extra'));m.close();});

test('default feed migration adds GitHub Blog once and respects existing sources and choices',t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pebble-feed-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const file=path.join(dir,'feed.json'),github='https://github.blog/feed/';
 const load=()=>new PetMessages(file,()=>{},undefined,Date.now,false);
 const write=sources=>fs.writeFileSync(file,JSON.stringify({version:1,muted:true,sources}));
 write([{url:'https://example.com/feed',enabled:false}]);
 const migrated=load();
 assert.equal(migrated.snapshot().muted,true);
 assert.deepEqual(migrated.snapshot().sources.map(({url,enabled})=>({url,enabled})),[
  {url:'https://example.com/feed',enabled:false},{url:github,enabled:true},
 ]);
 migrated.configure('remove',migrated.snapshot().sources[1].id);
 assert.equal(load().snapshot().sources.length,1);
 write([{url:github,enabled:false}]);
 assert.deepEqual(load().snapshot().sources.map(({label,enabled})=>({label,enabled})),[{label:'GitHub Blog',enabled:false}]);
 write(Array.from({length:8},(_,i)=>({url:'https://example.com/feed-'+i,enabled:true})));
 assert.equal(load().snapshot().sources.some(s=>s.url===github),false);
});

test('recent articles are listed with a safe link, newest first, also before anything is new',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pebble-feed-')),at=Date.now();let now=at;
  const item=(id,title,link,age)=>`<item><guid>${id}</guid><title>${title}</title><link>${link}</link><pubDate>${new Date(at-age).toUTCString()}</pubDate></item>`;
  let items=item('a','Older','https://example.com/a',9e6)+item('b','Newer','https://example.com/b',6e6)+item('c','Unsafe','javascript:alert(1)',12e6);
  const feed=new PetMessages(path.join(dir,'feed.json'),()=>{},async()=>'<rss version="2.0"><channel>'+items+'</channel></rss>',()=>now,true,{translate:async titles=>titles.map(x=>x+'!')});
  t.after(()=>{feed.close();fs.rmSync(dir,{recursive:true,force:true});});
  await feed.tick();
  let recent=feed.snapshot().recent;
  assert.deepEqual(recent.map(m=>[m.title,m.linked]),[['Newer',true],['Older',true],['Unsafe',false]]);
  assert.equal(feed.link(recent[0].id),'https://example.com/b');assert.equal(feed.link(recent[2].id),undefined);assert.equal(feed.link('nope'),undefined);
  items=item('d','Breaking','https://example.com/d',1e5)+items;now+=900001;await feed.tick();
  recent=feed.snapshot().recent;assert.deepEqual(recent.map(m=>m.title),['Breaking!','Newer','Older','Unsafe']);
  assert.equal(recent[0].id,feed.snapshot().items[0].id);
  now+=900001;await feed.tick();assert.equal(feed.snapshot().recent[0].title,'Breaking!','a translated title stays');
  feed.configure('remove',feed.snapshot().sources[0].id);assert.deepEqual(feed.snapshot().recent,[]);
});
test('Atom entries use their web page link',()=>{
  const [entry]=parseFeed('<feed xmlns="http://www.w3.org/2005/Atom"><entry><id>1</id><title>A</title><link rel="edit" href="https://example.com/edit"/><link rel="alternate" href="https://example.com/page"/></entry></feed>');
  assert.equal(entry.link,'https://example.com/page');
});
test('messages shown together are cleared together, and an unknown id changes nothing',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pebble-feed-'));let changes=0;const feed=new PetMessages(path.join(dir,'feed.json'),()=>changes++,async()=>'',Date.now,false);
  t.after(()=>{feed.close();fs.rmSync(dir,{recursive:true,force:true});});
  feed.preview();feed.preview();feed.preview();const ids=feed.snapshot().items.map(m=>m.id),before=changes;
  feed.seen(ids.slice(0,2));assert.deepEqual(feed.snapshot().items.map(m=>m.id),ids.slice(2));assert.equal(changes,before+1);
  feed.seen(ids.slice(0,2));feed.seen('x');assert.equal(changes,before+1);
});

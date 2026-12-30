(() => {
 const api=window.quota;
 const option=document.getElementById('notch-option'), toggle=document.getElementById('notch-mode');
 const displayOption=document.getElementById('notch-display-option'),displaySelect=document.getElementById('notch-display');
 const root=document.createElement('aside');
 root.id='notch';root.setAttribute('data-localized-text','');root.hidden=true;
 root.innerHTML=`
 <svg class="rim" width="100%" height="100%"><path/></svg>
 <button class="peek"><span class="cat" aria-hidden="true"><canvas width="144" height="144"></canvas></span><time><span></span><span></span></time><span class="tasks"></span><span class="quotas"></span></button>
 <section class="forecast">
 <nav><div class="pages" role="tablist"><button data-page="quota" role="tab" id="notch-tab-quota" aria-controls="notch-quota"></button><button data-page="weather" role="tab" id="notch-tab-weather" aria-controls="notch-weather"></button></div><small class="mode"></small>
 <button data-view="quota"><svg><use href="#i-chart"/></svg></button>
 <button data-view="tasks"><svg><use href="#i-tasks"/></svg><span class="tasks"></span></button>
 <button data-view="messages"><svg><use href="#i-message"/></svg></button>
 <button data-view="settings"><svg><use href="#i-settings"/></svg></button>
 <button class="fold">⌃</button></nav>
 <div class="quota-board" id="notch-quota" role="tabpanel" aria-labelledby="notch-tab-quota"></div>
 <div class="weather-board" id="notch-weather" role="tabpanel" aria-labelledby="notch-tab-weather" aria-live="polite" hidden></div>
 <div class="places" hidden></div>
 <form hidden><input maxlength="64" required><button>↵</button><button type="button">×</button><div></div></form>
 </section>`;
 document.body.append(root);
 const q=s=>root.querySelector(s),board=q('.weather-board'),form=q('form'),rim=q('path');
 const strings={
 'zh-TW':['頂部劉海','天氣','額度','任務','訊息','設定','收合','逐時預報','未來幾天','濕度','風速','體感','搜尋城市','離線','過期','找不到城市','完整面板'],
 en:['Top notch','Weather','Quota','Tasks','Messages','Settings','Collapse','Hourly','Next days','Humidity','Wind','Feels','Search city','Offline','Stale','No cities found','Full panel'],
 ja:['上部ノッチ','天気','使用量','タスク','メッセージ','設定','閉じる','時間別','週間予報','湿度','風速','体感','都市検索','オフライン','期限切れ','該当なし','詳細パネル'],
 ko:['상단 노치','날씨','사용량','작업','메시지','설정','접기','시간별','예보','습도','풍속','체감','도시 검색','오프라인','오래됨','결과 없음','전체 패널']
 };
 const screens={
 'zh-TW':{title:'劉海顯示在',auto:'自動（跟隨浮動小島）',missing:'已選的螢幕未連接',main:'主螢幕',left:'左側螢幕',right:'右側螢幕',above:'上方螢幕',below:'下方螢幕'},
 en:{title:'Show notch on',auto:'Automatic (follow floating island)',missing:'Chosen screen disconnected',main:'Main screen',left:'Left screen',right:'Right screen',above:'Upper screen',below:'Lower screen'},
 ja:{title:'ノッチの表示先',auto:'自動（フローティング表示に合わせる）',missing:'選択した画面は未接続',main:'メイン画面',left:'左の画面',right:'右の画面',above:'上の画面',below:'下の画面'},
 ko:{title:'노치 표시 화면',auto:'자동(플로팅 창 위치)',missing:'선택한 화면이 연결되지 않음',main:'주 화면',left:'왼쪽 화면',right:'오른쪽 화면',above:'위쪽 화면',below:'아래쪽 화면'}
 };
 let shownDisplays='';
 function updateDisplays(state,enabled){
   const data=state.notchDisplays,choices=data?.choices??[];
   displayOption.hidden=!enabled||choices.length<2&&!data?.chosen;
   const key=JSON.stringify([state.settings.locale,data]);
   if(displayOption.hidden||key===shownDisplays)return;
   shownDisplays=key;
   const s=screens[state.settings.locale]??screens.en;
   displayOption.firstElementChild.textContent=s.title;
   displaySelect.replaceChildren(new Option(s.auto,''),...choices.map(c=>new Option(s[c.side]+(c.number?' '+c.number:'')+(c.name?' · '+c.name:''),c.id)));
   if(data.chosen==='missing'){const o=new Option(s.missing,'missing');o.disabled=true;displaySelect.append(o);}
   displaySelect.value=data.chosen;
 }
 displaySelect.onchange=()=>api.settings({notchDisplay:displaySelect.value});
 let locale,t,active=false,open=false,shown=false,near=false,hit,timer,last=0,seq=0;
 const cities=[['Taipei',25.04,121.56],['Tokyo',35.68,139.69],['Paris',48.86,2.35],['New York',40.71,-74]].map(([name,latitude,longitude])=>({name,latitude,longitude}));
 let city=cities[0];
 try{
   const saved=JSON.parse(localStorage.getItem('notchCity'));
   if(typeof saved?.name==='string'&&Number.isFinite(saved.latitude)&&Number.isFinite(saved.longitude)){
     city=cities.find(c=>c.name===saved.name)??saved;
     if(!cities.includes(city))cities.push(city);
   }
 }catch{}
 function node(parent,tag,text){
   const n=document.createElement(tag);n.textContent=text;parent.append(n);return n;
 }
 function select(c){
   if(!cities.includes(c)){if(cities.length===5)cities.pop();cities.push(c);}
   city=c;form.hidden=true;localStorage.setItem('notchCity',JSON.stringify(c));load();
 }
 function places(){
   const row=q('.places');row.replaceChildren();
   cities.forEach(c=>{
     const b=node(row,'button',c.name);b.title=c.name;b.classList.toggle('chosen',city===c);b.onclick=()=>select(c);
   });
   const add=node(row,'button','＋');add.title=t[12];add.onclick=()=>{
     form.hidden=false;form.querySelector('div').replaceChildren();q('input').focus();
   };
   node(row,'small','Weather by Open-Meteo · GeoNames');
 }
 form.querySelector('[type=button]').onclick=()=>form.hidden=true;
 form.onsubmit=async e=>{
   e.preventDefault();
   const results=form.querySelector('div'),name=q('input').value;
   results.textContent='…';
   const found=await api.weather(name);
   if(name!==q('input').value)return;
   results.textContent=found?.length?'':found?t[15]:t[13];
   found?.forEach(c=>{
     const b=node(results,'button',c.name);b.type='button';b.onclick=()=>select(c);
   });
 };
 function symbol(code,day=true){
   return code===0?(day?'☀':'☾'):code<=2?'🌤':code<=3?'☁':code<=48?'🌫':code>=95?'⛈':(code>=71&&code<=77)||code===85||code===86?'❄':'🌧';
 }
 const deg=v=>v==null?'—':Math.round(v)+'°';
 async function load(){
   const request=++seq;last=Date.now();places();board.textContent='…';
   const result=await api.weather(city);
   if(seq!==request)return;
   if(result?.stale)last=0;
   if(!result){last=0;board.textContent=city.name+' · '+t[13];return;}
   const {current:c,hourly:h,daily:d}=result.data;
   board.replaceChildren();
   const now=node(board,'div','');
   node(now,'strong',city.name+' · '+c.time.slice(11)+(result.stale?' · '+t[14]:''));
   const temp=node(now,'h2','');node(temp,'span',symbol(c.weather_code,c.is_day));temp.append(' '+deg(c.temperature_2m));
   node(now,'small',t[11]+' '+deg(c.apparent_temperature)+' · '+t[9]+' '+c.relative_humidity_2m+'%');
   node(now,'small',t[10]+' '+Math.round(c.wind_speed_10m)+' km/h');
   const hours=node(board,'div','');node(hours,'strong',t[7]);
   const strip=node(hours,'div','');strip.className='hours';const start=h.time.findIndex(v=>v>c.time);
   for(let i=start;i>=0&&i<Math.min(start+8,h.time.length);i++){
     const hour=+h.time[i].slice(11,13),col=node(strip,'div',hour);
     node(col,'em',symbol(h.weather_code[i],h.is_day?.[i]??(hour>=6&&hour<18)));node(col,'b',deg(h.temperature_2m[i]));
   }
   const days=node(board,'div','');node(days,'strong',t[8]);
   d.time.slice(0,4).forEach((date,i)=>{
     const line=node(days,'div',new Date(date+'T12:00').toLocaleDateString(locale,{weekday:'short'}));
     if(date===c.time.slice(0,10)){line.className='today';line.setAttribute('aria-current','date');}
     node(line,'b',symbol(d.weather_code[i])+' '+deg(d.temperature_2m_max[i])+' '+deg(d.temperature_2m_min[i]));
   });
 }
 const clock=q('.peek time');
 function tick(){
   if(!active)return;
   const now=new Date(),two=n=>String(n).padStart(2,'0');
   const parts=[now.toLocaleDateString(locale,{month:'short',day:'numeric',weekday:'short'}).replace('日週','日 週'),two(now.getHours())+':'+two(now.getMinutes())];
   parts.forEach((text,i)=>{if(clock.children[i].textContent!==text)clock.children[i].textContent=text;});
 }
 // Checking every second keeps the minute right after sleep or a clock change.
 setInterval(tick,1000);
 // The space cat stands here and plays its actions, but only while someone can see it.
 const cat=q('.cat'),catCanvas=q('.cat canvas'),reduced=matchMedia('(prefers-reduced-motion: reduce)');
 const catLife=QuotaPetBehavior.create(Math.random,{standing:true});
 const catActions=new Map();
 let loadingCat=false,catFrame=0,catTime=0;
 function drawCat(time){
   catFrame=0;
   if(!active||open||!shown||document.hidden)return;
   const still=reduced.matches,action=catLife.step(still?0:(time-catTime)/1000);catTime=time;
   const mode=still?'walk':action.mode;
   if(!catActions.has(mode)){
     loadingCat=true;
     QuotaPetAnimation.loadCatAction(mode).then(sets=>{
       catActions.set(mode,sets);
       loadingCat=false;
       wakeCat();
     }).catch(()=>{loadingCat=false;});
     return;
   }
   const {frames,sample}=QuotaPetAnimation.still(catActions.get(mode),mode,'claude',action.elapsed*1000,still);
   const g=catCanvas.getContext('2d'),breath=still?1:1+Math.sin(time/500)*.012;
   g.setTransform(1,0,0,1,0,0);g.clearRect(0,0,144,144);
   g.setTransform(1,0,0,breath,0,134*(1-breath)); // Breathe from the feet up.
   g.globalCompositeOperation='source-over';g.globalAlpha=1-sample.mix;g.drawImage(frames[sample.frame],0,0);
   if(sample.mix){g.globalCompositeOperation='lighter';g.globalAlpha=sample.mix;g.drawImage(frames[sample.next],0,0);}
   cat.dataset.action=still?'walk':action.mode;
   if(!still)catFrame=requestAnimationFrame(drawCat);
 }
 function wakeCat(){
   if(!active||open||!shown||document.hidden)return;
   if(loadingCat)return;
   if(!catFrame){catTime=performance.now();catFrame=requestAnimationFrame(drawCat);}
 }
 document.addEventListener('visibilitychange',wakeCat);reduced.addEventListener('change',wakeCat);
 // The two pages of the open notch. It always opens on the quotas.
 let page='quota';
 const pages=[...root.querySelectorAll('[data-page]')];
 function setPage(value){
   page=value;form.hidden=true;
   pages.forEach(b=>{const on=b.dataset.page===page;b.setAttribute('aria-selected',String(on));b.tabIndex=on?0:-1;});
   q('.quota-board').hidden=q('.mode').hidden=page!=='quota';board.hidden=q('.places').hidden=page!=='weather';
   if(page==='weather'&&Date.now()-last>600000)load();
 }
 pages.forEach((b,i)=>{
   b.onclick=()=>setPage(b.dataset.page);
   b.onkeydown=e=>{if(['ArrowLeft','ArrowRight'].includes(e.key)){const other=pages[1-i];setPage(other.dataset.page);other.focus();}};
 });
 let shownTasks='';
 function tasks(state){
   const parts=NotchPanel.taskSummary(state.tasks,locale),key=JSON.stringify(parts);
   if(key===shownTasks)return;
   shownTasks=key;
   root.classList.toggle('waiting',parts.some(p=>p.kind==='waiting'));root.classList.toggle('busy',!!parts.length);
   root.querySelectorAll('.tasks').forEach(box=>box.replaceChildren(...parts.map(p=>{
     const n=document.createElement('span');n.className='task '+p.kind;n.textContent=p.text;return n;
   })));
 }
 function openPanel(view){
   setView(view==='settings'?'quota':view);
   if(view==='settings')document.getElementById('settings-toggle').click();
   api.expand(true);
 }
 function fixButton(parent,text,view){const b=node(parent,'button',text);b.className='fix';b.onclick=()=>openPanel(view);}
 let shownServices='';
 // Runs after the panel has rendered and been translated, and uses its own functions for every number and status.
 function services(state){
   const say=NotchPanel.text(locale),translate=value=>QuotaI18n.translate(value,locale);
   const items=state.settings.order.filter(id=>state.providers[id]&&cardNodes[id]&&state.settings.visible?.[id]!==false).map(id=>{
     const s=state.providers[id],expired=s.updatedAt&&Date.now()-Date.parse(s.updatedAt)>24*3600000;
     const all=s.enabled&&!expired?shownWindows(s):[],{w:paced,p}=paceData(id,all);
     const label=w=>translate(w.group?(w.group==='Claude and GPT models'?'Claude／GPT':w.group==='Gemini Models'?'Gemini':w.group)+' · '+w.label.split(' · ').at(-1):QuotaPresentation.windowLabel(w.label));
     const picked=NotchPanel.pickWindows(id,all,paced);
     return {id,base:baseId(id),name:id==='gemini'?(state.settings.googleSource==='code_assist'?'Gemini':'Antigravity'):names[id],
       note:s.enabled&&s.status==='ready'&&!expired?'':cardNodes[id].querySelector('.status-label').textContent,plan:s.reading?.plan??'',more:all.length-picked.length,busy:s.enabled&&s.status==='loading',
       windows:picked.map(w=>({label:label(w),value:percent(w)+'%',tone:tone(w),reset:NotchPanel.resetText(w.resetsAt,locale)})),
       title:all.map(w=>label(w)+' · '+percent(w)+'%').join('\n'),
       advice:p?say[p.unit]+' '+paceNumber(p.allowance)+'%':'',basis:p?label(paced)+' · '+say.reserve+' '+paceNumber(p.reserve)+'%':''};
   });
   const mode=translate(state.settings.remaining?'剩餘額度':'已用額度'),key=JSON.stringify([items,mode,locale]);
   if(key===shownServices)return;
   shownServices=key;q('.mode').textContent=mode;
   // Six rows fit. With more services the last row says how many are left.
   const rows=items.length>6?items.slice(0,5):items;
   q('.quota-board').classList.toggle('tight',items.length>4);
   q('.quota-board').replaceChildren(...rows.map(item=>{
     const card=document.createElement('article'),head=node(card,'header',''),logo=document.createElement('img');
     card.className='service'+(item.note?' dim':'');card.dataset.provider=item.id;card.title=item.title;
     logo.src='icons/'+item.base+'.svg';logo.alt='';head.append(logo);
     const name=node(head,'div','');name.className='name';node(name,'h3',item.name).title=item.name;
     if(item.plan){const tier=node(name,'span',item.plan);tier.className='tier';tier.title=item.plan;}
     if(item.more)node(name,'span','+'+item.more).className='more';
     if(item.note||item.advice){const line=node(head,'p',item.note||item.advice);line.className=item.note?'note':'advice';line.title=item.note||item.basis;}
     item.windows.forEach(w=>{
       const row=node(card,'div','');row.className='window '+w.tone;row.title=w.label+' · '+w.value+'\n'+w.reset;
       node(row,'span',w.label.replace(/^GPT-[\d.]+-Codex-Spark · /i,'Spark · '));node(row,'b',w.value);
       const track=node(row,'div','');track.className='meter';node(track,'i','').style.width=w.value;
       node(row,'small',w.reset);
     });
     if(!item.windows.length&&!item.busy)fixButton(card,say.fix,'quota');
     return card;
   }));
   if(rows.length<items.length){
     const rest=node(q('.quota-board'),'div','');rest.className='service';
     node(rest,'span',say.rest(items.length-rows.length)).className='rest';fixButton(rest,say.all,'quota');
   }
   if(!items.length){
     const empty=node(q('.quota-board'),'div','');empty.className='service none';
     node(empty,'p',translate('所有服務已隱藏，請到設定開啟顯示。'));fixButton(empty,say.fix,'settings');
   }
 }
 let shownQuotas='';
 function quotas(state){
   const names={claude:'Claude',codex:'Codex',gemini:state.settings.googleSource==='code_assist'?'Gemini':'Antigravity'};
   const items=[...document.querySelectorAll('.compact-provider:not([hidden])')].map(button=>{
     const value=button.querySelector('.mini-value'),known=!value.classList.contains('unknown'),last=button.querySelector('.mini-window').textContent;
     // After a failed update, keep the last reading but dim it.
     const text=known?value.textContent:button.classList.contains('stale')&&last.endsWith('%')?last:'–';
     const account=state.accounts?.find(a=>a.id===button.dataset.account);
     const position=button.querySelector('#claude-account-count')?.textContent;
     const service=names[button.dataset.provider]+(position?' '+position:'');
     const label=account?service+' · '+account.label:service;
     return {id:button.dataset.provider,label,text,known,status:QuotaI18n.translate(value.textContent,locale)};
   });
   const working=NotchPanel.taskSummary(state.tasks,locale).map(p=>p.text);
   if(working.length&&state.tasks.inferred)working.push(NotchPanel.text(locale).inferred);
   const key=JSON.stringify([items,names.gemini,locale,working]);
   if(key===shownQuotas)return;
   shownQuotas=key;
   q('.quotas').replaceChildren(...items.map(item=>{
     const box=document.createElement('span'),logo=document.createElement('img');
     box.className='quota'+(item.known?'':' dim');box.dataset.provider=item.id;
     logo.src='icons/'+item.id+'.svg';logo.alt=item.label;box.append(logo);node(box,'b',item.text);
     return box;
   }));
   q('.peek').title=[...working,...items.map(item=>item.label+' · '+item.status)].join('\n')||t[1];
 }
 function draw(){
   const w=root.clientWidth,h=root.clientHeight-7,r=Math.min(26,h/3);
   rim.setAttribute('d',`M0 1 Q12 1 12 13 V${h-r} q0 ${r} ${r} ${r} H${w-12-r} q${r} 0 ${r} -${r} V13 Q${w-12} 1 ${w} 1 V-5 H0Z`);
 }
 new ResizeObserver(draw).observe(root);
 function change(value){
   clearTimeout(timer);
   if(open===value)return;
   open=value;q('.peek').inert=open||!shown;root.classList.toggle('wide',open);q('.forecast').inert=!open;wakeCat();
   if(!open){form.hidden=true;q('input').blur();}
   else setPage('quota');
 }
 function pointer(inside){
   if(!active||inside===near)return;
   near=inside;clearTimeout(timer);take();
   if(!near)timer=setTimeout(rest,320);
   else if(!shown)timer=setTimeout(()=>present(true),90); // Ignore a pointer that only passes through.
 }
 // Only the visible notch may receive clicks; while hidden they belong to the window below.
 function take(){
   const value=active&&shown&&near;
   if(value!==hit){hit=value;api.notchHit(hit);}
 }
 function present(value){
   if(value&&!shown)catLife.next(); // Each look shows a different action.
   shown=value;wakeCat();root.classList.toggle('away',!shown);q('.peek').inert=open||!shown;take();
 }
 function rest(){change(false);present(false);}
 function track(x,y){
   if(!active)return;
   const center=innerWidth/2;
   // Use the resting place, because the notch may still be sliding in.
   pointer(Math.abs(x-center)<=130&&y>=0&&y<14||shown&&rim.isPointInFill(new DOMPoint(x-center+root.offsetWidth/2,y)));
 }
 api.onNotchPointer(point=>point?track(point.x,point.y):pointer(false));
 window.addEventListener('mousemove',e=>track(e.clientX,e.clientY));
 document.documentElement.addEventListener('mouseleave',()=>pointer(false));
 q('.forecast').inert=true;
 q('.peek').onclick=()=>change(true);
 q('.fold').onclick=()=>{near=false;clearTimeout(timer);rest();};
 root.querySelectorAll('[data-view]').forEach(b=>b.onclick=()=>openPanel(b.dataset.view));
 toggle.onchange=()=>api.settings({notch:toggle.checked});
 setInterval(()=>{if(active&&open&&page==='weather'&&Date.now()-last>=900000)load();},60000);
 window.PebbleNotch={refreshQuotas(state){if(active)quotas(state);},update(state){
   const enabled=state.notchSupported&&state.settings.notch;
   option.hidden=!state.notchSupported;toggle.checked=!!enabled;updateDisplays(state,!!enabled);
   if(locale!==state.settings.locale||!t){
     locale=state.settings.locale;t=strings[locale]??strings.en;
     option.firstElementChild.textContent=t[0];q('input').placeholder=t[12];
     pages[0].textContent=t[2];pages[1].textContent=t[1];
     root.querySelectorAll('nav>button').forEach((b,i)=>b.title=i?t[i+2]:t[16]);
     last=0;shownTasks='';if(open&&page==='weather')load();
   }
   document.body.classList.toggle('top-panel',!!enabled&&state.expanded);
   const show=!!enabled&&!state.expanded;
   if(show!==active){
     active=show;root.hidden=!active;document.body.classList.toggle('notched',active);
     clearTimeout(timer);near=false;hit=undefined;change(false);present(active);
     if(active){draw();timer=setTimeout(rest,2000);} // Show where it lives, then get out of the way.
   }
   if(active){
     tick();
     tasks(state);services(state);quotas(state);
   }
 }};
})();

(() => {
 const api=window.quota;
 const option=document.getElementById('notch-option'), toggle=document.getElementById('notch-mode');
 const displayOption=document.getElementById('notch-display-option'),displaySelect=document.getElementById('notch-display');
 const root=document.createElement('aside');
 root.id='notch';root.hidden=true;
 root.innerHTML=`
 <svg class="rim" width="100%" height="100%"><path/></svg>
 <button class="peek" data-localized-text><span class="cat" aria-hidden="true"><canvas width="144" height="144"></canvas></span><time><span></span><span></span></time><span class="tasks"></span><span class="quotas"></span><span class="news"></span></button>
 <button class="bubble" data-localized-text aria-live="polite" inert><span class="from"></span><time></time><b></b><small></small></button>
 <section class="forecast">
 <nav data-localized-text><div class="pages" role="tablist">${['quota','accounts','tasks','messages','weather'].map(name=>`<button data-page="${name}" role="tab" id="notch-tab-${name}" aria-controls="${name==='quota'?'notch-quota':name==='weather'?'notch-weather':'island'}"></button>`).join('')}</div>
 <span class="tasks"></span>
 <button class="fold"><svg viewBox="0 0 28 18"><path class="light" d="M6 3.5h16"/><path class="arrow" d="m9 13.5 5-4.5 5 4.5"/></svg></button></nav>
 <div class="tools" data-localized-text><div class="modes" role="group"><button data-mode="remaining"></button><button data-mode="used"></button><button data-mode="pacing"></button></div><button class="add"></button></div>
 <button class="back" data-localized-text></button>
 <div class="quota-board" id="notch-quota" role="tabpanel" aria-labelledby="notch-tab-quota" data-localized-text></div>
 <div class="sky" data-localized-text>
 <div class="weather-board" id="notch-weather" role="tabpanel" aria-labelledby="notch-tab-weather" aria-live="polite"></div>
 <div class="places"></div>
 <form hidden><input maxlength="64" required><button>↵</button><button type="button">×</button><div></div></form>
 </div>
 <div class="host"></div>
 </section>`;
 document.body.append(root);
 const q=s=>root.querySelector(s),board=q('.weather-board'),form=q('.sky form'),rim=q('.rim path'),sheet=q('.forecast');
 // The panel itself moves in here, so every page keeps all of its functions.
 const island=document.getElementById('island'),home=island.parentElement;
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
 let locale,t,active=false,open=false,shown=false,near=false,note,noteTimer,hit,timer,last=0,seq=0;
 const cities=[['Taipei',25.04,121.56,'台北','台北','타이베이'],['Tokyo',35.68,139.69,'東京','東京','도쿄'],['Paris',48.86,2.35,'巴黎','パリ','파리'],['New York',40.71,-74,'紐約','ニューヨーク','뉴욕']]
   .map(([name,latitude,longitude,zh,ja,ko])=>({name,latitude,longitude,names:{en:name,'zh-TW':zh,ja,ko}}));
 const cityName=c=>c.names?.[locale]??c.name;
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
 // A place the user added is known in the language it was found in; ask once for each other one.
 async function nameCity(c){
   const asked=locale;
   if(c.names?.[asked])return;
   const found=await api.weather(c.id?{id:c.id,language:asked}:{search:c.name.split(', ')[0],language:asked,near:{latitude:c.latitude,longitude:c.longitude}});
   if(!found?.length)return;
   c.id=found[0].id;c.names={...c.names,[asked]:found[0].name};
   if(city===c)localStorage.setItem('notchCity',JSON.stringify(c));
   if(locale===asked){places();const title=board.querySelector('strong');if(city===c&&title?.dataset.rest)title.textContent=cityName(c)+title.dataset.rest;}
 }
 function places(){
   const row=q('.places');row.replaceChildren();
   cities.forEach(c=>{
     const b=node(row,'button',cityName(c));b.title=cityName(c);b.classList.toggle('chosen',city===c);b.onclick=()=>select(c);
   });
   const add=node(row,'button','＋');add.title=t[12];add.onclick=()=>{
     form.hidden=false;form.querySelector('div').replaceChildren();form.querySelector('input').focus();
   };
   node(row,'small','Weather by Open-Meteo · GeoNames');
 }
 form.querySelector('[type=button]').onclick=()=>form.hidden=true;
 form.onsubmit=async e=>{
   e.preventDefault();
   const results=form.querySelector('div'),name=form.querySelector('input').value;
   results.textContent='…';
   const asked=locale,found=await api.weather({search:name,language:asked});
   if(name!==form.querySelector('input').value)return;
   results.textContent=found?.length?'':found?t[15]:t[13];
   found?.forEach(c=>{
     const b=node(results,'button',c.name);b.type='button';b.onclick=()=>select({...c,names:{[asked]:c.name}});
   });
 };
 // Drawn here so that they look the same on every system.
 const cloud=move=>`<path fill="#c9d6ea" transform="${move}" d="M10 25a5.5 5.5 0 0 1-.6-11 7.5 7.5 0 0 1 14.4-.4A5.7 5.7 0 0 1 23 25z"/>`,high=cloud('translate(0 -5)');
 const line=(color,d)=>`<path fill="none" stroke="${color}" stroke-width="2.2" stroke-linecap="round" d="${d}"/>`;
 const icons={
   clear:'<circle cx="16" cy="16" r="6.2" fill="#ffc14d"/>'+line('#ffc14d','M16 3v3.5M16 25.5v3.5M3 16h3.5M25.5 16h3.5M6.8 6.8l2.5 2.5M22.7 22.7l2.5 2.5M25.2 6.8l-2.5 2.5M9.3 22.7l-2.5 2.5'),
   night:'<path fill="#ffdf9e" d="M26 19.5A10.5 10.5 0 1 1 12.5 6a8.5 8.5 0 0 0 13.5 13.5z"/>',
   partly:'<circle cx="12" cy="12" r="5" fill="#ffc14d"/>'+line('#ffc14d','M12 2v2M2 12h2M4.9 4.9l1.5 1.5M19.1 4.9l-1.5 1.5M4.9 19.1l1.2-1.2')+cloud('translate(4.5 4.5) scale(.88)'),
   cloudy:cloud('translate(-.5 -2)'),
   fog:high+line('#9fb0c8','M8 24h16M11 28.5h10'),
   rain:high+line('#6fb6ff','M11 23.5l-1.5 4M17 23.5l-1.5 4M23 23.5l-1.5 4'),
   snow:high+line('#eaf4ff','M10 24h.01M16 27.5h.01M22 24h.01M10 29h.01M22 29h.01'),
   storm:high+'<path fill="#ffc14d" d="M17.5 18.5l-6 6.5h4l-2 5.5 6.5-7.5h-4l3-4.5z"/>'
 };
 const skies={
 'zh-TW':{clear:'晴朗',night:'晴朗',partly:'多雲時晴',cloudy:'陰天',fog:'有霧',rain:'有雨',snow:'下雪',storm:'雷雨'},
 en:{clear:'Clear',night:'Clear',partly:'Partly cloudy',cloudy:'Cloudy',fog:'Fog',rain:'Rain',snow:'Snow',storm:'Thunderstorm'},
 ja:{clear:'晴れ',night:'晴れ',partly:'晴れ時々曇り',cloudy:'曇り',fog:'霧',rain:'雨',snow:'雪',storm:'雷雨'},
 ko:{clear:'맑음',night:'맑음',partly:'구름 조금',cloudy:'흐림',fog:'안개',rain:'비',snow:'눈',storm:'뇌우'}
 };
 function sky(code,day=true){
   return code===0?(day?'clear':'night'):code<=2?'partly':code<=3?'cloudy':code<=48?'fog':code>=95?'storm':(code>=71&&code<=77)||code===85||code===86?'snow':'rain';
 }
 function icon(parent,name){const n=node(parent,'em','');n.setAttribute('role','img');n.setAttribute('aria-label',(skies[locale]??skies.en)[name]);n.innerHTML='<svg viewBox="0 0 32 32">'+icons[name]+'</svg>';}
 const deg=v=>v==null?'—':Math.round(v)+'°';
 // The date where the chosen city is, which can differ from the one here.
 let cityDate=null;
 function showDate(){
   const box=board.querySelector('.date');if(!box||!cityDate)return;
   const date=cityDate();
   // The marked row follows the same midnight as the large date.
   board.querySelectorAll('.days>div').forEach(row=>{const on=row.dataset.day===date;row.classList.toggle('today',on);on?row.setAttribute('aria-current','date'):row.removeAttribute('aria-current');});
   if(box.dataset.date===date)return;
   box.dataset.date=date;const day=new Date(date+'T12:00'),part=options=>day.toLocaleDateString(locale,options);
   box.replaceChildren();node(box,'span',part({month:'long'}));node(box,'time',String(day.getDate())).dateTime=date;node(box,'span',part({weekday:'long'}));
 }
 async function load(){
   const request=++seq;last=Date.now();places();cities.forEach(nameCity);board.textContent='…';
   const result=await api.weather({latitude:city.latitude,longitude:city.longitude});
   if(seq!==request)return;
   if(result?.stale)last=0;
   if(!result){last=0;board.textContent=cityName(city)+' · '+t[13];return;}
   const {current:c,hourly:h,daily:d}=result.data;
   board.replaceChildren();
   const box=name=>{const n=node(board,'div','');n.className=name;return n;};
   const offset=result.data.utc_offset_seconds;
   cityDate=()=>Number.isFinite(offset)?new Date(Date.now()+offset*1000).toISOString().slice(0,10):c.time.slice(0,10);
   box('date');showDate();
   const now=box('now'),state=sky(c.weather_code,c.is_day),rest=' · '+c.time.slice(11)+(result.stale?' · '+t[14]:'');
   const place=node(now,'div','');place.className='place';
   node(place,'strong',cityName(city)+rest).dataset.rest=rest;node(place,'small',(skies[locale]??skies.en)[state]);
   icon(now,state);node(now,'h2',deg(c.temperature_2m));
   const facts=node(now,'dl','');
   [[t[11],deg(c.apparent_temperature)],[t[9],c.relative_humidity_2m+'%'],[t[10],Math.round(c.wind_speed_10m)+' km/h']].forEach(([name,value])=>{const fact=node(facts,'div','');node(fact,'dt',name);node(fact,'dd',value);});
   const strip=box('hours');strip.setAttribute('role','group');strip.setAttribute('aria-label',t[7]);
   const start=h.time.findIndex(v=>v>c.time);
   for(let i=start;i>=0&&i<Math.min(start+8,h.time.length);i++){
     const hour=+h.time[i].slice(11,13),col=node(strip,'div','');node(col,'span',h.time[i].slice(11,16));
     icon(col,sky(h.weather_code[i],h.is_day?.[i]??(hour>=6&&hour<18)));node(col,'b',deg(h.temperature_2m[i]));
   }
   const days=box('days');days.setAttribute('role','group');days.setAttribute('aria-label',t[8]);
   const highs=d.temperature_2m_max.slice(0,4),lows=d.temperature_2m_min.slice(0,4),known=[...highs,...lows].filter(Number.isFinite),low=Math.min(...known),span=Math.max(...known)-low||1;
   d.time.slice(0,4).forEach((date,i)=>{
     const row=node(days,'div','');node(row,'span',new Date(date+'T12:00').toLocaleDateString(locale,{weekday:'short'}));
     row.dataset.day=date;
     icon(row,sky(d.weather_code[i]));node(row,'small',deg(lows[i]));
     // Where this day lies between the coldest and the warmest of these days.
     const range=node(node(row,'i',''),'u','');
     if(Number.isFinite(lows[i])&&Number.isFinite(highs[i])){range.style.left=(lows[i]-low)/span*100+'%';range.style.right=100-(highs[i]-low)/span*100+'%';}
     node(row,'b',deg(highs[i]));
   });
   showDate();
 }
 const clock=q('.peek time');
 function tick(){
   if(!active)return;
   const now=new Date(),two=n=>String(n).padStart(2,'0');
   const parts=[now.toLocaleDateString(locale,{month:'short',day:'numeric',weekday:'short'}).replace('日週','日 週'),two(now.getHours())+':'+two(now.getMinutes())];
   parts.forEach((text,i)=>{if(clock.children[i].textContent!==text)clock.children[i].textContent=text;});
   showDate();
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
 // Weather belongs to the notch; the other pages are the views of the panel.
 const pages=[...root.querySelectorAll('[data-page]')];
 let weather=false,page='';
 const detail=()=>activeDetail||paceDetailsProvider||UsageTrends.active;
 function setPage(value){
   weather=value==='weather';UsageTrends.close();
   if(weather){settingsOpen=quotaDetailsOpen=false;activeDetail=paceDetailsProvider=footerPopover=null;render(state);}else setView(value);
 }
 // Runs before the panel's own listener, so a task never opens behind the weather.
 api.onTaskFocus(()=>{weather=false;});
 function back(){
   UsageTrends.close();activeDetail=paceDetailsProvider=null;quotaDetailsOpen=false;render(state);
 }
 // Decides what the open notch shows. Runs after every render of the panel.
 function layout(){
   if(settingsOpen||activeDetail)weather=false;
   const one=detail(),inside=currentView==='quota'&&(one||quotaDetailsOpen);
   const next=weather?'weather':settingsOpen?'settings':currentView==='quota'&&!inside?'overview':currentView;
   for(const [id,card] of Object.entries(cardNodes))card.classList.toggle('alone',!!one&&id===one);
   root.classList.toggle('single',!!one);q('.back').hidden=!inside||settingsOpen||weather;
   const chosen=weather?'weather':settingsOpen?'':currentView;
   pages.forEach((b,i)=>{const on=b.dataset.page===chosen;b.setAttribute('aria-selected',String(on));b.tabIndex=on||!chosen&&!i?0:-1;});
   root.querySelectorAll('.modes button').forEach(b=>b.setAttribute('aria-pressed',document.getElementById('mode-'+b.dataset.mode).getAttribute('aria-pressed')));
   if(next!==page){page=root.dataset.page=next;form.hidden=true;document.querySelector('.panel-body').scrollTop=0;if(page==='weather'&&Date.now()-last>600000)load();}
   fit();
 }
 // As tall as the page needs, as far as the window allows.
 function fit(){root.style.height=open?Math.min(sheet.offsetHeight+22,innerHeight-10)+'px':'';}
 new ResizeObserver(fit).observe(sheet);window.addEventListener('resize',fit);
 pages.forEach((b,i)=>{
   b.onclick=()=>setPage(b.dataset.page);
   b.onkeydown=e=>{if(['ArrowLeft','ArrowRight'].includes(e.key)){const other=pages[(i+(e.key==='ArrowRight'?1:pages.length-1))%pages.length];setPage(other.dataset.page);other.focus();}};
 });
 root.querySelectorAll('.modes button').forEach(b=>b.onclick=()=>document.getElementById('mode-'+b.dataset.mode).click());
 q('.back').onclick=back;
 q('.add').onclick=()=>{setPage('accounts');if(document.getElementById('add-account-form').hidden)document.getElementById('add-account-toggle').click();};
 let shownTasks='';
 function tasks(state){
   const parts=NotchPanel.taskSummary(state.tasks,locale),key=JSON.stringify(parts);
   if(key===shownTasks)return;
   shownTasks=key;
   root.classList.toggle('waiting',parts.some(p=>p.kind==='waiting'));
   root.querySelectorAll('.tasks').forEach(box=>box.replaceChildren(...parts.map(p=>{
     const n=document.createElement('span');n.className='task '+p.kind;n.textContent=p.text;return n;
   })));
 }
 function openPanel(view){if(view==='settings'){if(!settingsOpen)document.getElementById('settings-toggle').click();}else setPage(view);}
 function fixButton(parent,text,view){const b=node(parent,'button',text);b.className='fix';b.onclick=()=>openPanel(view);}
 let shownServices='';
 // Runs after the panel has rendered and been translated, and uses its own functions for every number and status.
 function services(state){
   const say=NotchPanel.text(locale),translate=value=>QuotaI18n.translate(value,locale);
   const items=state.settings.order.filter(id=>state.providers[id]&&cardNodes[id]&&!state.duplicates?.[id]&&state.settings.visible?.[id]!==false).map(id=>{
     const s=state.providers[id],expired=s.updatedAt&&Date.now()-Date.parse(s.updatedAt)>24*3600000;
     const all=s.enabled&&!expired?shownWindows(s):[],{w:paced,p}=paceData(id,all);
     const groupName=group=>group==='Claude and GPT models'?'Claude／GPT':group==='Gemini Models'?'Gemini':group;
     const label=w=>translate(w.group?groupName(w.group)+' · '+w.label.split(' · ').at(-1):QuotaPresentation.windowLabel(w.label));
     // Every weekly limit has a pace bar of its own, with the same reserve.
     const paces=state.settings.pacing&&p?QuotaPresentation.paceWindows(all,paced).map(w=>({w,p:w===paced?p:QuotaPresentation.pacing(w,state.settings.reservePercent?.[id]??10)})).filter(x=>x.p):[];
     const basis=(w,p)=>label(w)+' · '+say.reserve+' '+paceNumber(p.reserve)+'%';
     const lines=NotchPanel.groupLines(all,baseId(id)==='gemini'&&(id!=='gemini'||state.settings.googleSource!=='code_assist')),models=NotchPanel.modelLines(id,all),picked=lines?all:models?[models.short,...models.weeks]:NotchPanel.pickWindows(id,all,paced);
     const shown=w=>({label:label(w),value:percent(w)+'%',tone:tone(w),reset:NotchPanel.resetText(w.resetsAt,locale),at:NotchPanel.resetTime(w.resetsAt,locale),left:translate(countdown(w.resetsAt))});
     // agy turns the 5-hour limit off once the weekly one is used up.
     const missing=(line,period)=>{const why=line.week?.usedPercent>=100?say.weekUsed:say.notReported;return {label:translate(groupName(line.group)+' · '+period),value:'–',tone:'idle',reset:why,at:'',left:''};};

     return {id,base:baseId(id),name:id==='gemini'?(state.settings.googleSource==='code_assist'?'Gemini':'Antigravity'):names[id],
       ok:s.enabled&&s.status==='ready'&&!expired,status:cardNodes[id].querySelector('.status-label').textContent,plan:s.reading?.plan??'',more:all.filter(w=>paces.length?!paces.some(x=>x.w===w):!picked.includes(w)).length,busy:s.enabled&&s.status==='loading',
       lines:paces.length?paces.length:lines?lines.length:models?models.weeks.length:1,stacked:!!models&&!paces.length,
       windows:lines?lines.flatMap(line=>[line.short?shown(line.short):missing(line,'5 小時'),line.week?shown(line.week):missing(line,'每週')]):picked.map(shown),
       unlimited:NotchPanel.noShortLimit(id,picked)?{label:translate('5 小時'),width:state.settings.remaining?'100%':'0%'}:null,
       title:all.map(w=>label(w)+' · '+percent(w)+'%').join('\n'),
       advice:p?say[p.unit]+' '+paceNumber(p.allowance)+'%':'',basis:p?basis(paced,p):'',
       paces:paces.map(({w,p})=>({...p,left:paceNumber(p.remaining)+'%',basis:basis(w,p)}))};
   });
   const key=JSON.stringify([items,locale]);
   if(key===shownServices)return;
   shownServices=key;
   // The board grows with the number of services.
   const rows=items.reduce((sum,item)=>sum+item.lines,0);
   q('.quota-board').classList.toggle('tight',items.length>4||rows>8);q('.quota-board').style.setProperty('--rows',rows);
   q('.quota-board').replaceChildren(...items.map(item=>{
     const card=document.createElement('article'),head=node(card,'header',''),logo=document.createElement('img');
     card.className='service'+(item.ok?'':' dim');card.dataset.provider=item.id;card.title=item.title;card.style.setProperty('--lines',item.lines);
     const grip=node(card,'button','⠿');grip.className='grip';grip.title=translate('拖曳調整卡片順序');grip.setAttribute('aria-label',item.name+' · '+grip.title);enableReorder(grip,item.id,card);
     grip.onkeydown=e=>{const target=e.altKey&&items[items.findIndex(x=>x.id===item.id)+(e.key==='ArrowUp'?-1:e.key==='ArrowDown'?1:NaN)];if(target){e.preventDefault();moveProvider(item.id,target.id);render(state);q('.service[data-provider="'+item.id+'"] .grip')?.focus();}};
     logo.src='icons/'+item.base+'.svg';logo.alt='';head.append(logo);
     const name=node(head,'div','');name.className='name';node(name,'h3',item.name).title=item.name;
     if(item.plan){const tier=node(name,'span',item.plan);tier.className='tier';tier.title=item.plan;}
     const line=node(head,'p',item.status);line.className=item.ok?'state':'note';line.title=item.status;
     if(item.ok&&item.advice){const advice=node(head,'p',item.advice);advice.className='advice';advice.title=item.basis;}
     const area=node(card,'div','');area.className='windows'+(item.stacked?' stacked':'');
     if(item.paces.length)item.paces.forEach((pace,i)=>{
       const row=node(area,'div','');row.className='window pace';row.title=pace.basis;
       node(row,'span',pace.basis);node(row,'b',pace.left);
       const bar=node(row,'div','');bar.className='pace-bar';fillPaceBar(bar,pace);
       if(i<item.paces.length-1)return;
       const more=node(row,'button',translate('配速詳情 ›'));more.className='link';more.onclick=()=>cardNodes[item.id].querySelector('.pace-link').click();
     });else{if(item.unlimited){
       const row=node(area,'div','');row.className='window unlimited';row.title=say.noShortLimit;
       node(row,'span',item.unlimited.label);
       const sign=node(row,'b','');sign.setAttribute('role','img');sign.setAttribute('aria-label',say.noLimit);sign.innerHTML='<svg><use href="#i-infinity"/></svg>';
       const track=node(row,'div','');track.className='meter';node(track,'i','').style.width=item.unlimited.width;
       node(node(row,'small',''),'span',say.noLimit);
     }item.windows.forEach(w=>{
       const row=node(area,'div','');row.className='window '+w.tone;row.title=w.label+' · '+w.value+'\n'+w.reset;
       node(row,'span',w.label.replace(/^GPT-[\d.]+-Codex-Spark · /i,'Spark · '));node(row,'b',w.value);
       const track=node(row,'div','');track.className='meter';node(track,'i','').style.width=w.tone==='idle'?'0':w.value;
       const reset=node(row,'small','');node(reset,'span',w.at?w.left:w.reset);if(w.at)node(reset,'span',w.at);
     });}
     if(!item.windows.length&&!item.busy)fixButton(area,say.fix,'accounts');
     const actions=node(card,'div','');actions.className='actions';
     if(item.windows.length){
       const card=cardNodes[item.id];
       if(item.more){const all=node(actions,'button','+'+item.more);all.className='more';all.title=translate('查看所有配額');all.onclick=()=>card.querySelector('.quota-details-link').click();}
       const trend=node(actions,'button',''),title=card.querySelector('.trend-link').textContent.replace(/[▴▾]/,'').trim();
       trend.className='trend';trend.title=title;trend.setAttribute('aria-label',title);trend.innerHTML='<svg><use href="#i-chart"/></svg>';trend.onclick=()=>card.querySelector('.trend-link').click();
     }
     return card;
   }));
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
     const position=button.querySelector('.account-count')?.textContent;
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
 // The compact notch is as wide as what it shows.
 const peek=q('.peek');new ResizeObserver(()=>root.style.setProperty('--compact',peek.offsetWidth+52+'px')).observe(peek);
 function change(value){
   clearTimeout(timer);
   if(open===value)return;
   open=value;if(open&&note)endNote(true);if(!open)for(const menu of root.querySelectorAll(':popover-open'))menu.hidePopover();q('.peek').inert=open||!shown;root.classList.toggle('wide',open);sheet.inert=!open;wakeCat();
   if(!open){form.hidden=true;if(root.contains(document.activeElement))document.activeElement.blur();}
   fit();
 }
 // Opening and closing show at once; `wanted` waits for the main process to agree.
 let wanted;
 function ask(value){if(open!==value){wanted=value;change(value);api.expand(value);}}
 // Never close under a text being typed, an open list, the keyboard or a drag.
 let pressing=false;
 const using=()=>pressing||document.hasFocus()&&root.contains(document.activeElement)&&document.activeElement.matches('input:not([type=checkbox]):not([type=range]),select,:focus-visible');
 const leave=()=>{if(active&&!near&&shown&&!using()){clearTimeout(timer);timer=setTimeout(rest,320);}};
 root.addEventListener('change',e=>{if(e.target.matches('select:not(:focus-visible)'))e.target.blur();});
 const release=()=>{if(pressing){pressing=false;take();leave();}};
 // A scroll bar never reports its release, so it does not count as a press.
 root.addEventListener('pointerdown',e=>{pressing=e.offsetX<=e.target.clientWidth||!e.target.clientWidth;});
 for(const type of ['pointerup','pointercancel','dragend','blur'])window.addEventListener(type,release);
 window.addEventListener('mousemove',e=>{if(!e.buttons)release();});
 root.addEventListener('focusout',()=>setTimeout(leave));window.addEventListener('blur',leave);
 function pointer(inside){
   if(!active||inside===near)return;
   near=inside;clearTimeout(timer);take();
   if(note)near?pauseNote():runNote();
   if(!near)leave();
   else if(!shown)timer=setTimeout(()=>present(true),90); // Ignore a pointer that only passes through.
 }
 // Only the visible notch may receive clicks; while hidden they belong to the window below.
 function take(){
   const value=active&&shown&&(near||pressing);
   if(value!==hit){hit=value;api.notchHit(hit);}
 }
 function present(value){
   if(value&&!shown)catLife.next(); // Each look shows a different action.
   shown=value;wakeCat();root.classList.toggle('away',!shown);q('.peek').inert=open||!shown;take();
 }
 function rest(){ask(false);if(!note){present(false);setTimeout(()=>{if(state)news(state);},500);}}
 // New messages hang below the notch in a bubble for eight seconds, several at once as one, and wait while the pointer rests on them.
 function runNote(){note.since=Date.now();clearTimeout(noteTimer);noteTimer=setTimeout(()=>endNote(true),note.left);}
 function pauseNote(){clearTimeout(noteTimer);note.left=Math.max(1500,note.left-(Date.now()-note.since));}
 function endNote(seen){
   const ids=note.ids;note=undefined;clearTimeout(noteTimer);bubble.inert=true;
   if(!open&&!near)present(false);
   setTimeout(()=>{if(!note)root.classList.remove('telling');},near?0:300); // Keep the text while it slides out.
   if(seen)api.petMessagesSeen(ids);
 }
 const bubble=q('.bubble'),bubbleWords={'zh-TW':[n=>n+' 則新訊息','點一下開啟原文'],en:[n=>n===1?'1 new message':n+' new messages','Click to open the article'],ja:[n=>'新着 '+n+'件','クリックで記事を開く'],ko:[n=>'새 메시지 '+n+'개','클릭하여 원문 열기']};
 function news(state){
   const all=state.petMessages?.items??[];
   if(note){if(!active||state.notchCovered||!all.some(m=>note.ids.includes(m.id)))endNote(false);return;}
   if(!active||!all.length)return;
   // Whoever reads the message page has seen them.
   if(open){const read=all.filter(m=>m.sourceId).map(m=>m.id);if(page==='messages'&&read.length)api.petMessagesSeen(read);return;}
   // The preview was asked for; anything else waits for the pointer, for tasks that need the user and for full screen.
   const asked=all.some(m=>!m.sourceId),busy=near||state.tasks?.liveCoverage&&state.tasks.counts?.waiting>0;
   if(state.paused||state.notchCovered||document.hidden||busy&&!asked)return;
   const message=all.at(-1),linked=!!message.link,say=bubbleWords[locale]??bubbleWords.en;
   const [from,time,title,hint]=bubble.children,minutes=Math.max(0,Math.round((Date.now()-message.time)/60000)),ago=new Intl.RelativeTimeFormat(locale,{numeric:'auto',style:'short'});
   q('.news').textContent=say[0](all.length);
   from.textContent=message.source.replace(/^www\./,'');title.textContent=bubble.title=message.title;hint.textContent=linked?say[1]:'';
   time.textContent=!message.time?'':minutes<1?ago.format(0,'second'):minutes<60?ago.format(-minutes,'minute'):minutes<1440?ago.format(-Math.round(minutes/60),'hour'):ago.format(-Math.round(minutes/1440),'day');
   note={ids:all.map(m=>m.id),left:8000,link:linked?message.id:undefined};near=false;clearTimeout(timer);bubble.inert=false;
   root.classList.add('telling');present(true);runNote();
 }
 function track(x,y){
   if(!active)return;
   const center=innerWidth/2;
   // Use the resting place, because the notch may still be sliding in.
   // The way down to the bubble belongs to it, so the pointer can cross the gap.
   const onBubble=note&&shown&&y>=root.offsetHeight-12&&y<=bubble.offsetTop+bubble.offsetHeight&&Math.abs(x-center)<=bubble.offsetWidth/2;
   pointer(Math.abs(x-center)<=130&&y>=0&&y<14||onBubble||shown&&rim.isPointInFill(new DOMPoint(x-center+root.offsetWidth/2,y)));
 }
 api.onNotchPointer(point=>point?track(point.x,point.y):pointer(false));
 window.addEventListener('mousemove',e=>track(e.clientX,e.clientY));
 document.documentElement.addEventListener('mouseleave',()=>pointer(false));
 sheet.inert=true;
 bubble.onclick=()=>{
   if(!note)return;
   if(note.link===undefined){setPage('messages');ask(true);return;}
   api.feedOpen(note.link);near=false;endNote(true);take();
 };
 q('.peek').onclick=()=>{
   if(note){setPage('messages');ask(true);return;}
   // A sign-in that waits for the user comes back as it was.
   if(activeDetail&&state.auth[activeDetail]?.pending){weather=settingsOpen=false;render(state);}else setPage('quota');
   ask(true);
 };
 q('.fold').onclick=()=>{near=false;clearTimeout(timer);rest();};
 toggle.onchange=()=>api.settings({notch:toggle.checked});
 setInterval(()=>{if(active&&open&&weather&&Date.now()-last>=900000)load();},60000);
 window.PebbleNotch={refreshQuotas(state){if(active)quotas(state);},update(state){
   const enabled=state.notchSupported&&state.settings.notch;
   option.hidden=!state.notchSupported;toggle.checked=!!enabled;updateDisplays(state,!!enabled);
   if(locale!==state.settings.locale||!t){
     locale=state.settings.locale;t=strings[locale]??strings.en;
     option.firstElementChild.textContent=t[0];form.querySelector('input').placeholder=t[12];
     const say=value=>QuotaI18n.translate(value,locale);
     [t[2],say('帳號'),t[3],t[4],t[1]].forEach((text,i)=>pages[i].textContent=text);
     q('.fold').title=t[6];q('.fold').setAttribute('aria-label',t[6]);
     ['剩餘','已用','配速'].forEach((text,i)=>root.querySelectorAll('.modes button')[i].textContent=say(text));
     q('.modes').setAttribute('aria-label',say('配額顯示方式'));q('.add').textContent=say('＋ 新增帳號');q('.back').textContent='‹ '+say('返回配額');
     last=0;shownTasks='';if(open&&weather)load();
   }
   const show=!!enabled;
   if(show!==active){
     // Sizes measured in one place do not hold in the other.
     UsageTrends.close();
     for(const [id,card] of Object.entries(cardNodes)){delete quotaCardHeights[id];card.style.minHeight='';card.style.removeProperty('--trend-base');card.classList.remove('trend-expanded');}
     pressing=false;active=show;root.hidden=!active;document.body.classList.toggle('notched',active);
     if(active)q('.host').append(island);else home.prepend(island);
     if(note)endNote(false);
     clearTimeout(timer);near=false;hit=wanted=undefined;weather=false;change(false);present(active);
     if(active){draw();timer=setTimeout(rest,2000);} // Show where it lives, then get out of the way.
   }
   if(active){
     tick();
     tasks(state);services(state);quotas(state);
     if(state.expanded===wanted)wanted=undefined;
     // Opened or closed from elsewhere, such as the tray, a task bubble or a sign-in.
     if(wanted===undefined&&state.expanded!==open){change(state.expanded);if(open)present(true);else if(!near)timer=setTimeout(rest,320);}
     layout();news(state);
   }
 }};
})();

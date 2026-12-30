(() => {
 const api=window.quota;
 const option=document.getElementById('notch-option'), toggle=document.getElementById('notch-mode');
 const displayOption=document.getElementById('notch-display-option'),displaySelect=document.getElementById('notch-display');
 const root=document.createElement('aside');
 root.id='notch';root.hidden=true;
 root.innerHTML=`
 <svg class="rim" width="100%" height="100%"><path/></svg>
 <button class="peek" data-localized-text><span class="cat" aria-hidden="true"><canvas width="144" height="144"></canvas></span><time><span></span><span></span></time><span class="tasks"></span><span class="quotas"></span><span class="news" aria-live="polite"><span class="from"></span><b></b><span class="count"></span></span></button>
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
 function symbol(code,day=true){
   return code===0?(day?'☀':'☾'):code<=2?'🌤':code<=3?'☁':code<=48?'🌫':code>=95?'⛈':(code>=71&&code<=77)||code===85||code===86?'❄':'🌧';
 }
 const deg=v=>v==null?'—':Math.round(v)+'°';
 async function load(){
   const request=++seq;last=Date.now();places();cities.forEach(nameCity);board.textContent='…';
   const result=await api.weather({latitude:city.latitude,longitude:city.longitude});
   if(seq!==request)return;
   if(result?.stale)last=0;
   if(!result){last=0;board.textContent=cityName(city)+' · '+t[13];return;}
   const {current:c,hourly:h,daily:d}=result.data;
   board.replaceChildren();
   const now=node(board,'div','');
   const rest=' · '+c.time.slice(11)+(result.stale?' · '+t[14]:'');
   node(now,'strong',cityName(city)+rest).dataset.rest=rest;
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
   const items=state.settings.order.filter(id=>state.providers[id]&&cardNodes[id]&&state.settings.visible?.[id]!==false).map(id=>{
     const s=state.providers[id],expired=s.updatedAt&&Date.now()-Date.parse(s.updatedAt)>24*3600000;
     const all=s.enabled&&!expired?shownWindows(s):[],{w:paced,p}=paceData(id,all);
     const label=w=>translate(w.group?(w.group==='Claude and GPT models'?'Claude／GPT':w.group==='Gemini Models'?'Gemini':w.group)+' · '+w.label.split(' · ').at(-1):QuotaPresentation.windowLabel(w.label));
     const picked=NotchPanel.pickWindows(id,all,paced);
     return {id,base:baseId(id),name:id==='gemini'?(state.settings.googleSource==='code_assist'?'Gemini':'Antigravity'):names[id],
       ok:s.enabled&&s.status==='ready'&&!expired,status:cardNodes[id].querySelector('.status-label').textContent,plan:s.reading?.plan??'',more:all.length-picked.length,busy:s.enabled&&s.status==='loading',
       windows:picked.map(w=>({label:label(w),value:percent(w)+'%',tone:tone(w),reset:NotchPanel.resetText(w.resetsAt,locale),at:NotchPanel.resetTime(w.resetsAt,locale),left:translate(countdown(w.resetsAt))})),
       title:all.map(w=>label(w)+' · '+percent(w)+'%').join('\n'),
       advice:p?say[p.unit]+' '+paceNumber(p.allowance)+'%':'',basis:p?label(paced)+' · '+say.reserve+' '+paceNumber(p.reserve)+'%':'',
       pace:state.settings.pacing&&p?{...p,left:paceNumber(p.remaining)+'%'}:null};
   });
   const key=JSON.stringify([items,locale]);
   if(key===shownServices)return;
   shownServices=key;
   // The board grows with the number of services.
   q('.quota-board').classList.toggle('tight',items.length>4);q('.quota-board').style.setProperty('--rows',items.length);
   q('.quota-board').replaceChildren(...items.map(item=>{
     const card=document.createElement('article'),head=node(card,'header',''),logo=document.createElement('img');
     card.className='service'+(item.ok?'':' dim');card.dataset.provider=item.id;card.title=item.title;
     const grip=node(card,'button','⠿');grip.className='grip';grip.title=translate('拖曳調整卡片順序');grip.setAttribute('aria-label',item.name+' · '+grip.title);enableReorder(grip,item.id,card);
     grip.onkeydown=e=>{const target=e.altKey&&items[items.findIndex(x=>x.id===item.id)+(e.key==='ArrowUp'?-1:e.key==='ArrowDown'?1:NaN)];if(target){e.preventDefault();moveProvider(item.id,target.id);render(state);q('.service[data-provider="'+item.id+'"] .grip')?.focus();}};
     logo.src='icons/'+item.base+'.svg';logo.alt='';head.append(logo);
     const name=node(head,'div','');name.className='name';node(name,'h3',item.name).title=item.name;
     if(item.plan){const tier=node(name,'span',item.plan);tier.className='tier';tier.title=item.plan;}
     const line=node(head,'p',item.status);line.className=item.ok?'state':'note';line.title=item.status;
     if(item.ok&&item.advice){const advice=node(head,'p',item.advice);advice.className='advice';advice.title=item.basis;}
     const area=node(card,'div','');area.className='windows';
     if(item.pace){
       const row=node(area,'div','');row.className='window pace';row.title=item.basis;
       node(row,'span',item.basis);node(row,'b',item.pace.left);
       const bar=node(row,'div','');bar.className='pace-bar';fillPaceBar(bar,item.pace);
       const more=node(row,'button',translate('配速詳情 ›'));more.className='link';more.onclick=()=>cardNodes[item.id].querySelector('.pace-link').click();
     }else item.windows.forEach(w=>{
       const row=node(area,'div','');row.className='window '+w.tone;row.title=w.label+' · '+w.value+'\n'+w.reset;
       node(row,'span',w.label.replace(/^GPT-[\d.]+-Codex-Spark · /i,'Spark · '));node(row,'b',w.value);
       const track=node(row,'div','');track.className='meter';node(track,'i','').style.width=w.value;
       const reset=node(row,'small','');node(reset,'span',w.at?w.left:w.reset);if(w.at)node(reset,'span',w.at);
     });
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
 // The compact notch is as wide as what it shows.
 const peek=q('.peek');new ResizeObserver(()=>root.style.setProperty('--compact',peek.offsetWidth+52+'px')).observe(peek);
 function change(value){
   clearTimeout(timer);
   if(open===value)return;
   open=value;if(open&&note)endNote(true);q('.peek').inert=open||!shown;root.classList.toggle('wide',open);sheet.inert=!open;wakeCat();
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
 // New messages slide down with the cat for eight seconds, several at once as one, and wait while the pointer rests on them.
 function runNote(){note.since=Date.now();clearTimeout(noteTimer);noteTimer=setTimeout(()=>endNote(true),note.left);}
 function pauseNote(){clearTimeout(noteTimer);note.left=Math.max(1500,note.left-(Date.now()-note.since));}
 function endNote(seen){
   const ids=note.ids;note=undefined;clearTimeout(noteTimer);
   if(!open&&!near)present(false);
   setTimeout(()=>{if(!note)root.classList.remove('telling');},near?0:300); // Keep the text while it slides out.
   if(seen)api.petMessagesSeen(ids);
 }
 function news(state){
   const all=state.petMessages?.items??[];
   if(note){if(!active||state.notchCovered||!all.some(m=>note.ids.includes(m.id)))endNote(false);return;}
   if(!active||!all.length)return;
   // Whoever reads the message page has seen them.
   if(open){const read=all.filter(m=>m.sourceId).map(m=>m.id);if(page==='messages'&&read.length)api.petMessagesSeen(read);return;}
   // The preview was asked for; anything else waits for the pointer, for tasks that need the user and for full screen.
   const asked=all.some(m=>!m.sourceId),busy=near||state.tasks?.liveCoverage&&state.tasks.counts?.waiting>0;
   if(state.paused||state.notchCovered||document.hidden||busy&&!asked)return;
   const message=all.at(-1),box=q('.news');
   box.children[0].textContent=message.source.replace(/^www\./,'');box.children[1].textContent=box.title=message.title;box.children[2].textContent=all.length>1?'+'+(all.length-1):'';
   note={ids:all.map(m=>m.id),left:8000};near=false;clearTimeout(timer);
   root.classList.add('telling');present(true);runNote();
 }
 function track(x,y){
   if(!active)return;
   const center=innerWidth/2;
   // Use the resting place, because the notch may still be sliding in.
   pointer(Math.abs(x-center)<=130&&y>=0&&y<14||shown&&rim.isPointInFill(new DOMPoint(x-center+root.offsetWidth/2,y)));
 }
 api.onNotchPointer(point=>point?track(point.x,point.y):pointer(false));
 window.addEventListener('mousemove',e=>track(e.clientX,e.clientY));
 document.documentElement.addEventListener('mouseleave',()=>pointer(false));
 sheet.inert=true;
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

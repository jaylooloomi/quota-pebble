(function(){
  const $=id=>document.getElementById(id),words={
    'zh-TW':['外部訊息 · RSS / Atom','新增','暫停訊息','預覽訊息','無法加入來源，請確認 HTTPS 網址或來源數量。','讀取失敗','暫停','啟用','移除','每 15 分鐘檢查；首次只建立基準，新訊息才通知。最多 8 個來源。','待顯示','未顯示'],
    en:['Messages · RSS / Atom','Add','Mute messages','Preview message','Cannot add feed. Check the HTTPS URL or source limit.','Read failed','Pause','Enable','Remove','Checks every 15 minutes; first read establishes a baseline. Up to 8 sources.','Pending','Overflow'],
    ja:['外部メッセージ · RSS / Atom','追加','通知を一時停止','メッセージ確認','追加できません。HTTPS URL と取得元数を確認してください。','取得失敗','停止','有効','削除','15分ごとに確認。初回は基準のみ作成し、新着を通知。最大8件。','待機','超過'],
    ko:['외부 메시지 · RSS / Atom','추가','메시지 일시 정지','메시지 미리보기','추가할 수 없습니다. HTTPS URL 및 소스 수를 확인하세요.','읽기 실패','정지','사용','삭제','15분마다 확인하며 첫 읽기는 기준만 생성합니다. 최대 8개 소스입니다.','대기','초과']};
  let state,last='',present='';const node=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
  const messagesPanel=$('messages-panel'),feedSources=$('feed-sources'),previewButton=$('feed-preview');
  const alignFeedRows=new ResizeObserver(()=>{
    const actionWidth=previewButton.getBoundingClientRect().width;
    if(!actionWidth)return;
    messagesPanel.style.setProperty('--feed-action-width',actionWidth+'px');
    messagesPanel.style.setProperty('--feed-scrollbar-width',(feedSources.offsetWidth-feedSources.clientWidth)+'px');
  });
  alignFeedRows.observe(previewButton);
  alignFeedRows.observe(feedSources);
  async function configure(action,value){const result=await quota.petFeedConfigure(action,value);$('feed-error').hidden=result.ok;if(result.ok&&action==='add'){$('feed-url').value='';$('feed-form').hidden=true;$('feed-new').setAttribute('aria-expanded','false');$('feed-new').focus();}layout();}
  const layout=()=>window.dispatchEvent(new Event('companion-layout-change'));
  $('feed-new').onclick=()=>{const open=$('feed-form').hidden;$('feed-form').hidden=!open;$('feed-new').setAttribute('aria-expanded',String(open));if(open)$('feed-url').focus();else $('feed-error').hidden=true;layout();};
  $('feed-form').onsubmit=event=>{event.preventDefault();$('feed-add').click();};
  $('feed-add').onclick=async event=>{event?.preventDefault();const b=$('feed-add');b.disabled=true;try{await configure('add',$('feed-url').value.trim());}finally{b.disabled=false;}};
  $('feed-mute').onchange=()=>configure('mute',$('feed-mute').checked);
  $('feed-preview').onclick=async()=>{await quota.petMessagePreview();await quota.expand(false);if(!notched()&&!state.settings.petRoam)window.QuotaPets.previewAction('hello',{petPlacement:state.settings.petPlacement,petBackground:state.settings.petBackground,petCharacter:state.settings.petCharacter});};
  // In the notch, messages slide down in the notch itself and the latest ones are listed on this page.
  const notched=()=>!!state?.notchSupported&&!!state.settings.notch;
  const news={'zh-TW':['最近訊息','目前沒有訊息','開啟原文'],en:['Latest messages','No messages yet','Open article'],ja:['最近のメッセージ','メッセージはまだありません','記事を開く'],ko:['최근 메시지','아직 메시지가 없습니다','원문 열기']};
  const paused={'zh-TW':'已暫停，新訊息不會跳出',en:'Paused: new messages will not appear',ja:'停止中：新着は表示されません',ko:'일시 정지됨: 새 메시지가 표시되지 않음'};
  let shownNews='';
  function recent(){
    const box=$('feed-recent'),locale=state.settings.locale,w=news[locale]||news.en;box.hidden=!notched();if(box.hidden)return;
    const ago=time=>{if(!time)return'';const m=Math.max(0,Math.round((Date.now()-time)/60000)),f=new Intl.RelativeTimeFormat(locale,{numeric:'auto',style:'short'});return m<60?f.format(-m,'minute'):m<1440?f.format(-Math.round(m/60),'hour'):f.format(-Math.round(m/1440),'day');};
    const rows=(state.petMessages?.recent??[]).map(m=>({...m,ago:ago(m.time)})),key=JSON.stringify([rows,locale]);if(key===shownNews)return;shownNews=key;
    const held=document.activeElement?.dataset?.article;
    box.replaceChildren(node('h3',w[0]),...rows.map(m=>{
      const row=node('button');row.type='button';row.dataset.article=m.id;row.className='feed-article';row.disabled=!m.linked;row.title=m.title+(m.linked?'\n'+w[2]:'');
      row.append(node('span',m.source.replace(/^www\./,'')),node('b',m.title),node('time',m.ago));row.onclick=()=>quota.feedOpen(m.id);return row;
    }));
    if(!rows.length)box.append(node('p',w[1]));
    if(held)box.querySelector('[data-article="'+held+'"]')?.focus();
  }
  function position(){if(!state)return;const pet=state.settings.petPlacement==='title'?document.querySelector('.brand-pet'):document.getElementById('roam-pet'),stage=$('pet-stage'),message=state.petMessages?.items?.[0];const visible=pet&&!pet.hidden&&pet.getBoundingClientRect().width>0&&(state.settings.petPlacement==='title'?document.querySelector('.compact-brand').classList.contains('pet-idle'):!stage.hidden&&stage.dataset.phase==='roam');const allowed=message&&visible&&!notched()&&!state.expanded&&!state.paused&&!document.hidden&&!['seek','eat'].includes(pet?.dataset.action);const rect=pet?.getBoundingClientRect(),anchor=rect?rect.x+rect.width/2:45,id=allowed?message.id:null,key=id+':'+Math.round(anchor);if(key!==present){present=key;void quota.petMessagePresent(id,anchor);}}
  const labels={'zh-TW':['訊息','訂閱來源','＋ 新增來源','尚未新增來源','已連接','尚待檢查','每 15 分鐘檢查'],en:['Messages','Feed sources','＋ Add source','No sources yet','Connected','Not checked','Checks every 15 min'],ja:['メッセージ','購読元','＋ 取得元を追加','取得元はまだありません','接続済み','確認待ち','15分ごとに確認'],ko:['메시지','구독 소스','＋ 소스 추가','소스가 없습니다','연결됨','확인 전','15분마다 확인']};
  window.CompanionSettings={update(next,visible=false){state=next;if(visible)recent();$('messages-panel').hidden=!visible;const w=words[next.settings.locale]||words.en,l=labels[next.settings.locale]||labels.en;$('messages-tab-label').textContent=l[0];document.querySelector('.view-tabs').setAttribute('aria-label',({'zh-TW':'功能分頁',en:'Views',ja:'表示切替',ko:'보기 탭'})[next.settings.locale]||'Views');$('feed-url').setAttribute('aria-label',w[0]);if(visible)$('mode-label').textContent=l[0];const data=next.petMessages??{sources:[],items:[]},key=JSON.stringify([data,next.settings.locale,notched()]);if(key!==last){last=key;$('feed-heading').textContent=l[1];$('feed-new').textContent=l[2];$('feed-new').disabled=data.sources.length>=8;$('feed-add').textContent=w[1];$('feed-mute-label').querySelector('span').textContent=w[2];$('feed-preview').textContent='▶ '+w[3];$('feed-preview').disabled=!!data.muted;$('feed-error').textContent=w[4];$('feed-help').textContent=l[6]+' · '+data.sources.length+' / 8';$('feed-pending').classList.toggle('muted',!!data.muted);$('feed-heading').title=$('feed-help').textContent;$('feed-pending').textContent=data.muted&&notched()?paused[next.settings.locale]||paused.en:w[10]+': '+data.items.length+(data.overflow?' · '+w[11]+': '+data.overflow:'');$('feed-mute').checked=!!data.muted;$('feed-empty').textContent=l[3];$('feed-empty').hidden=!!data.sources.length;$('feed-sources').replaceChildren();for(const source of data.sources){const row=node('div');row.className='feed-source';const icon=document.createElementNS('http://www.w3.org/2000/svg','svg'),use=document.createElementNS(icon.namespaceURI,'use');use.setAttribute('href','#i-rss');icon.setAttribute('aria-hidden','true');icon.append(use);const identity=node('div');identity.className='feed-identity';const name=node('strong',source.label),url=node('span',source.url);name.title=source.label;url.title=source.url;identity.append(name,url);const status=node('span',source.error?w[5]:!source.enabled?w[6]:source.checkedAt?l[4]:l[5]);status.className='feed-status';status.dataset.state=source.error?'error':!source.enabled?'paused':source.checkedAt?'ready':'pending';const toggle=node('input'),remove=node('button',w[8]);toggle.className='feed-toggle';toggle.type='checkbox';toggle.setAttribute('role','switch');toggle.checked=source.enabled;toggle.title=(source.enabled?w[6]:w[7])+' '+source.label;toggle.setAttribute('aria-label',w[7]+' '+source.label);remove.className='feed-remove';remove.title=w[8];remove.setAttribute('aria-label',w[8]+' '+source.label);toggle.onchange=async()=>{toggle.disabled=true;try{await configure('toggle',source.id);}finally{toggle.disabled=false;}};remove.onclick=()=>configure('remove',source.id);row.append(icon,status,identity,toggle,remove);$('feed-sources').append(row);}}position();}};
  document.addEventListener('visibilitychange',position);setInterval(position,500);
})();

// What the notch says about quotas and tasks. Numbers come from the panel, so the two never differ.
(function(root){
  const words={
    'zh-TW':{waiting:'等待',running:'執行中',inferred:'* 依本機事件推定',reset:t=>t+' 重置',passed:'已重置，等待更新',unknown:'重置時間未提供',day:'今天建議用',hour:'每小時建議用',reserve:'保留',fix:'前往處理',noLimit:'目前沒有限制',noShortLimit:'Codex 目前沒有回報 5 小時限制',weekUsed:'每週額度用完，目前不適用',notReported:'目前沒有資料'},
    en:{waiting:'Waiting',running:'Running',inferred:'* Inferred from local events',reset:t=>'Resets '+t,passed:'Reset, awaiting update',unknown:'Reset time not provided',day:'Suggested today:',hour:'Suggested per hour:',reserve:'Reserve',fix:'Fix this',noLimit:'No limit right now',noShortLimit:'Codex reports no 5-hour limit right now',weekUsed:'Weekly limit used up',notReported:'No data right now'},
    ja:{waiting:'確認待ち',running:'実行中',inferred:'* ローカルイベントから推定',reset:t=>t+' リセット',passed:'リセット済み・更新待ち',unknown:'リセット時刻は未提供',day:'今日の目安',hour:'1時間の目安',reserve:'確保',fix:'対処する',noLimit:'現在制限なし',noShortLimit:'Codex は現在5時間の制限を報告していません',weekUsed:'週間枠を使い切ったため対象外',notReported:'現在データなし'},
    ko:{waiting:'대기',running:'실행 중',inferred:'* 로컬 이벤트로 추정',reset:t=>t+' 초기화',passed:'초기화됨, 업데이트 대기',unknown:'초기화 시간 미제공',day:'오늘 권장',hour:'시간당 권장',reserve:'예비',fix:'해결하기',noLimit:'현재 제한 없음',noShortLimit:'Codex가 현재 5시간 제한을 보고하지 않습니다',weekUsed:'주간 한도 소진, 현재 미적용',notReported:'현재 데이터 없음'}
  };
  const text=locale=>words[locale]??words.en;
  // Same choice as the panel card, but never more than two so three services fit side by side.
  // `keep` is the window the suggestion is about; it always gets a row.
  function pickWindows(id,windows,keep){
    const claude=/^claude(-account-|$)/.test(id)&&windows.some(w=>/^seven_day_/.test(w.id));
    if(claude){
      const main=windows.filter(w=>['five_hour','seven_day'].includes(w.id));
      if(windows.includes(keep)&&!main.includes(keep))return [...main.slice(0,1),keep];
      return main.length?main:windows.slice(0,1);
    }
    if(/^codex(-account-|$)/.test(id)&&windows.some(w=>w.scoped)){
      const main=windows.filter(w=>!w.scoped);
      if(main.length&&keep?.scoped)return [main.reduce((a,b)=>a.usedPercent>=b.usedPercent?a:b),keep];
      if(main.length===2)return main;
    }
    const byUse=(a,b)=>b.usedPercent-a.usedPercent,ranked=[...windows].sort((a,b)=>(b===keep)-(a===keep)||byUse(a,b));
    const most=ranked.slice(0,2).sort(byUse);
    return windows.some(w=>w.group)?most:windows.filter(w=>most.includes(w));
  }
  // Claude has one 5-hour limit and several weekly ones: all models, then single models such as
  // Fable. The weekly ones stack beside the 5-hour one. Null when there is nothing to stack.
  function modelLines(id,windows){
    const short=windows.find(w=>w.id==='five_hour'),weeks=windows.filter(w=>/^seven_day(_|$)/.test(w.id));
    if(!/^claude(-account-|$)/.test(id)||!short||weeks.length<2||weeks.length+1!==windows.length)return null;
    return {short,weeks:[...weeks.filter(w=>w.id==='seven_day'),...weeks.filter(w=>w.id!=='seven_day')]};
  }
  // Codex sometimes has only a weekly limit. Its row then shows the 5-hour place as unlimited.
  function noShortLimit(id,picked){return /^codex(-account-|$)/.test(id)&&picked.length===1&&!picked[0].scoped&&/^7\s*天$/.test(picked[0].label);}
  // Antigravity has one quota for Gemini and one for Claude and GPT, each with a 5-hour and a
  // weekly limit. Each gets a line of its own, 5 hours first. Null for any other set of limits.
  // With `both`, a quota that Google left out keeps its line, without a number.
  function groupLines(windows,both=false){
    const lines=new Map();
    for(const w of windows){
      const place=/ · 5 小時$/.test(w.label)?'short':/ · 每週$/.test(w.label)?'week':null,line=lines.get(w.group)??{group:w.group};
      if(!w.group||!place||line[place])return null;
      line[place]=w;lines.set(w.group,line);
    }
    const pair=['Gemini Models','Claude and GPT models'];
    if(both&&lines.size===1&&pair.includes([...lines.keys()][0]))return pair.map(group=>lines.get(group)??{group});
    return lines.size?[...lines.values()]:null;
  }
  function clock(at,locale,now){
    const two=n=>String(n).padStart(2,'0'),time=two(at.getHours())+':'+two(at.getMinutes());
    return at.toDateString()===new Date(now).toDateString()?time:[at.toLocaleDateString(locale,{month:'numeric',day:'numeric'}),at.toLocaleDateString(locale,{weekday:'short'}),time].join(' ');
  }
  // The bare time, for use next to a countdown. Empty when there is nothing to count down to.
  function resetTime(date,locale,now=Date.now()){const at=new Date(date??NaN);return at>now?clock(at,locale,now):'';}
  function resetText(date,locale,now=Date.now()){
    const t=text(locale),at=new Date(date??NaN);
    if(!Number.isFinite(at.getTime()))return t.unknown;
    return at<=now?t.passed:t.reset(clock(at,locale,now));
  }
  // Without current evidence there is no number to show; derived states keep their mark.
  function taskSummary(tasks,locale){
    if(!tasks?.liveCoverage)return [];
    const t=text(locale),mark=tasks.inferred?'*':'';
    return ['waiting','running'].filter(kind=>tasks.counts?.[kind]>0).map(kind=>({kind,text:t[kind]+' '+tasks.counts[kind]+mark}));
  }
  const api={text,pickWindows,groupLines,modelLines,noShortLimit,resetText,resetTime,taskSummary};
  if(typeof module==='object'&&module.exports)module.exports=api;else root.NotchPanel=api;
})(globalThis);

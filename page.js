const language=document.querySelector('#language');
const strings=[...document.querySelectorAll('[data-zh]')].map(el=>[el,el.textContent]);
const screenImage=document.querySelector('#screen');
const choices=[...document.querySelectorAll('[data-view]')];
const repo='https://github.com/jaylooloomi/quota-pebble';
let zh=new URLSearchParams(location.search).get('lang')==='zh-TW';
function render(){
  const locale=zh?'zh-TW':'en';
  document.documentElement.lang=locale;
  language.textContent=zh?'EN':'繁中';
  language.lang=zh?'en':'zh-TW';
  document.title=zh?'Quota Pebble · Claude、Codex 和 Antigravity 桌面額度監控':'Quota Pebble · AI quota monitor for Claude, Codex and Antigravity';
  for(const [el,en] of strings){
    const [first,last]=(zh?el.dataset.zh:en).split('|');
    el.textContent=first;
    if(last)el.append(document.createElement('br'),last);
  }
  for(const el of document.querySelectorAll('[data-file]'))el.src=el.dataset.file+'-'+locale+'.png';
  screenImage.alt=choices.find(b=>b.getAttribute('aria-pressed')==='true').querySelector('strong').textContent;
  document.querySelector('#docs').href=repo+(zh?'/blob/main/README.zh-TW.md':'#readme');
  document.querySelector('.notch a').href=repo+(zh?'/blob/main/README.zh-TW.md#從原始碼執行':'#run-from-source');
}
language.onclick=()=>{
  zh=!zh;
  const url=new URL(location.href);
  url.searchParams.set('lang',zh?'zh-TW':'en');
  history.replaceState(null,'',url);
  render();
};
for(const button of choices)button.onclick=()=>{
  for(const other of choices)other.setAttribute('aria-pressed',String(button===other));
  screenImage.dataset.file=button.dataset.view;
  render();
};
render();

const languages=['en','zh-TW','ja','ko'];
// English text in index.html → [繁體中文, 日本語, 한국어]. "|" is a line break.
const words={
  'Preview':['功能預覽','プレビュー','미리보기'],
  'Download':['下載','ダウンロード','다운로드'],
  'Your AI quota,|at a glance.':['還能用多少？|看一眼就知道。','AI の残量が、|ひと目でわかる。','AI 사용량,|한눈에 확인.'],
  'See what’s left in Claude, Codex and Antigravity and when each limit resets, from the top of your screen or a desktop island.':['在螢幕頂端的劉海或桌面小島，查看 Claude、Codex 與 Antigravity 的剩餘額度和重置時間。','画面上端のノッチやデスクトップの小島で、Claude、Codex、Antigravity の残量とリセット時刻を確認できます。','화면 위 노치나 데스크톱 아일랜드에서 Claude, Codex, Antigravity의 남은 사용량과 초기화 시각을 확인하세요.'],
  'Download for Windows':['下載 Windows 版','Windows 版をダウンロード','Windows용 다운로드'],
  'Other versions':['其他版本','ほかのバージョン','다른 버전'],
  'Demo data · Select the notch to explore':['示範資料 · 點選劉海預覽','デモデータ · ノッチを選ぶとプレビューへ','데모 데이터 · 노치를 눌러 살펴보기'],
  'PRODUCT TOUR':['功能預覽','機能紹介','기능 둘러보기'],
  'Make each reset count.':['掌握每次|重置前的用量','リセットまで、むだなく使う。','초기화 전까지 알차게 쓰세요.'],
  'Check your limits':['查看剩餘額度','残量を確認','남은 사용량 확인'],
  'Open the notch to compare short-term and weekly limits across every account.':['展開劉海，比較每個帳號的短期和每週額度。','ノッチを開いて、全アカウントの短期と週間の上限を比べられます。','노치를 펼쳐 모든 계정의 단기 및 주간 한도를 비교하세요.'],
  'Pace your usage':['安排使用配速','使うペースを決める','사용 속도 조절'],
  'Set a reserve and see whether your current pace will last until the next reset.':['設定想保留的額度，判斷現在的使用速度能否撐到下次重置。','残しておく量を決め、今のペースで次のリセットまで持つかを確認できます。','남겨 둘 양을 정하고 지금 속도로 다음 초기화까지 쓸 수 있는지 확인하세요.'],
  'See every account':['同時查看所有帳號','全アカウントをまとめて表示','모든 계정을 한 번에'],
  'Add up to 20 Claude, Codex and Antigravity accounts. Their quotas show together, with no switching.':['最多加入 20 個 Claude、Codex 和 Antigravity 帳號，額度同時顯示，不必切換。','Claude、Codex、Antigravity を合計 20 アカウントまで追加でき、切り替えずに残量を一覧できます。','Claude, Codex, Antigravity 계정을 모두 합쳐 20개까지 추가하고 전환 없이 함께 볼 수 있습니다.'],
  'App screens · v1.37.1 · demo data':['程式畫面 · v1.37.1 · 示範資料','アプリ画面 · v1.37.1 · デモデータ','앱 화면 · v1.37.1 · 데모 데이터'],
  'WINDOWS · v1.37.1':['WINDOWS · v1.37.1','WINDOWS · v1.37.1','WINDOWS · v1.37.1'],
  'Dock at the top.':['把小島放到螢幕頂端','画面の上端に置く。','화면 위에 붙이세요.'],
  'On Windows, turn on Top notch in Settings. Hover to see what is left. Click to open quotas, accounts, tasks, messages and weather.':['在 Windows 版的設定開啟「頂部劉海」。移入游標查看剩餘額度，點一下展開額度、帳號、任務、訊息和天氣。','Windows 版の設定で上部のノッチをオンにします。カーソルを合わせると残量、クリックすると使用量、アカウント、タスク、メッセージ、天気が開きます。','Windows 버전 설정에서 상단 노치를 켜세요. 마우스를 올리면 남은 사용량이 보이고, 클릭하면 사용량, 계정, 작업, 메시지, 날씨가 열립니다.'],
  'Release notes':['查看版本說明','リリースノート','릴리스 노트'],
  'FREE & OPEN SOURCE · MIT':['MIT 授權 · 免費開源','無料・オープンソース · MIT','무료 오픈 소스 · MIT'],
  'Pick your desktop.':['選擇桌面版本','お使いの環境を選ぶ。','사용 중인 데스크톱을 선택하세요.'],
  'Usage history stays on your device for up to 90 days or 50 MiB. Files up to v1.37.1 keep the former name, Quota Pebble.':['用量紀錄保留在裝置上，最多 90 天或 50 MiB。v1.37.1 以前的檔案仍使用舊名 Quota Pebble。','使用履歴は端末内に最長 90 日または 50 MiB まで保存されます。v1.37.1 までのファイルは旧名 Quota Pebble のままです。','사용 기록은 기기에 최대 90일 또는 50 MiB까지 보관됩니다. v1.37.1까지의 파일은 이전 이름인 Quota Pebble로 표시됩니다.'],
  'v1.37.1 · Portable EXE':['v1.37.1 · 免安裝 EXE','v1.37.1 · インストール不要の EXE','v1.37.1 · 무설치 EXE'],
  'v1.16.10 · Earlier ZIP':['v1.16.10 · 舊版 ZIP','v1.16.10 · 旧版 ZIP','v1.16.10 · 이전 버전 ZIP'],
  'All releases and checksums':['查看所有版本與校驗碼','すべてのリリースとチェックサム','모든 릴리스와 체크섬'],
  'Documentation':['使用說明','使い方','사용 설명서'],
  'Issues':['回報問題','問題を報告','문제 신고'],
};
const titles=['AI quota monitor for Claude, Codex and Antigravity','Claude、Codex 和 Antigravity 桌面額度監控','Claude、Codex、Antigravity の残量モニター','Claude, Codex, Antigravity 사용량 모니터'];
const picker=document.querySelector('#language');
const screenImage=document.querySelector('#screen');
const choices=[...document.querySelectorAll('[data-view]')];
const repo='https://github.com/jaylooloomi/agent-island';
for(const el of document.querySelectorAll('[data-t]')){
  const english=el.textContent;
  el.replaceChildren(...[english,...words[english]].map((text,i)=>{
    const item=document.createElement('i');item.lang=languages[i];
    const [first,last]=text.split('|');item.append(first);
    if(last)item.append(document.createElement('br'),last);
    return item;
  }));
}
let locale=new URLSearchParams(location.search).get('lang');
if(!languages.includes(locale))locale='en';
function render(){
  const index=languages.indexOf(locale);
  document.documentElement.lang=picker.value=locale;
  document.title='Agent Island · '+titles[index];
  for(const item of document.querySelectorAll('[data-t]>i'))item.classList.toggle('on',item.lang===locale);
  for(const el of document.querySelectorAll('[data-file]'))el.src=el.dataset.file+'-'+locale+'.webp';
  screenImage.alt=choices.find(b=>b.getAttribute('aria-pressed')==='true').querySelector('.on').textContent;
  document.querySelector('#docs').href=repo+(locale==='zh-TW'?'/blob/main/README.zh-TW.md':'#readme');
}
picker.onchange=()=>{
  locale=picker.value;
  const url=new URL(location.href);
  url.searchParams.set('lang',locale);
  history.replaceState(null,'',url);
  render();
};
for(const button of choices)button.onclick=()=>{
  for(const other of choices)other.setAttribute('aria-pressed',String(button===other));
  screenImage.dataset.file=button.dataset.view;
  render();
};
render();

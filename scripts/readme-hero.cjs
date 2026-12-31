// Makes the picture at the top of both READMEs: npx electron scripts/readme-hero.cjs
// The two notches are real captures from scripts/readme-notch-screenshots.cjs; only the scene
// behind them (docs/readme-notch/hero/background.jpg) is an illustration.
const {app,BrowserWindow}=require('electron'),fs=require('fs'),path=require('path'),{pathToFileURL}=require('url');
const dir=path.resolve('docs/readme-notch/hero'),url=name=>pathToFileURL(path.join(dir,name)).href,font=pathToFileURL(path.resolve('website/InterVariable.woff2')).href;
const words={en:['Your AI quota, at the top of your screen','Hover for a glance. Click for everything.','Demo data · Illustrated background'],'zh-TW':['AI 額度，就在螢幕最上方','滑過去看一眼，點一下看全部','展示資料 · 背景為插圖']};
const html=(locale,[line,hint,note])=>`<!doctype html><meta charset="utf-8"><style>
@font-face{font-family:Inter;src:url(${font});font-weight:100 900}
*{margin:0;box-sizing:border-box}body{width:1672px;height:941px;overflow:hidden;position:relative;color:#fff;text-align:center;font-family:Inter,"Microsoft JhengHei UI",sans-serif;background:#0b0c1d url(${url('background.jpg')}) center/cover}
body::before{content:"";position:absolute;inset:0;background:linear-gradient(#070812 0,#07081299 90px,transparent 300px),radial-gradient(52% 60% at 50% 58%,#080a18b8,transparent)}
.peek{position:absolute;top:0;left:50%;width:880px;transform:translateX(-50%);filter:drop-shadow(0 0 34px #6fb6ff88)}
h1{position:absolute;top:140px;width:100%;font-size:54px;line-height:62px;font-weight:800;letter-spacing:${locale==='en'?'-.025em':'.01em'};background:linear-gradient(95deg,#ffe9d2 32%,#c9c1ff 66%);background-clip:text;color:transparent}
p{position:absolute;top:211px;width:100%;font-size:23px;line-height:32px;font-weight:500;color:#c4cbe6}
.board{position:absolute;top:262px;left:50%;width:892px;transform:translateX(-50%);filter:drop-shadow(0 0 1px #a9b8ff) drop-shadow(0 0 40px #7c8cff55) drop-shadow(0 24px 40px #000b)}
small{position:absolute;right:22px;bottom:14px;font-size:14px;color:#c4cbe6b0}</style>
<img class="peek" src="${url('compact-'+locale+'.png')}"><h1>${line}</h1><p>${hint}</p><img class="board" src="${url('quota-'+locale+'.png')}"><small>${note}</small>`;
app.commandLine.appendSwitch('force-device-scale-factor','1');
app.whenReady().then(async()=>{
  const win=new BrowserWindow({width:1672,height:941,useContentSize:true,show:false,frame:false,enableLargerThanScreen:true,webPreferences:{offscreen:true}});
  for(const [locale,text] of Object.entries(words)){
    const page=path.join(app.getPath('temp'),'readme-hero-'+process.pid+'.html');fs.writeFileSync(page,html(locale,text));
    await win.loadFile(page);await win.webContents.executeJavaScript('Promise.all([document.fonts.load("800 54px Inter"),...[...document.images].map(i=>i.decode())]).then(()=>0)');
    await new Promise(r=>setTimeout(r,600));
    const image=await win.webContents.capturePage();console.log(locale,image.getSize());
    fs.writeFileSync(path.join(dir,'..','hero-'+locale+'.jpg'),image.toJPEG(92));fs.unlinkSync(page);
  }
}).catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>app.quit());

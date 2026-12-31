// Stands in for agy with a sign-in. It keeps its login in HOME, like the real one.
const fs=require('fs'),path=require('path'),args=process.argv.slice(2).join(' '),store=path.join(process.env.HOME,'.gemini/antigravity-cli'),token=path.join(store,'antigravity-oauth-token');
if(process.env.USERPROFILE!==process.env.HOME||process.env.AGY_CLI_FORCE_FILE_TOKEN_STORAGE!=='1'||process.env.GEMINI_API_KEY||process.cwd()!==fs.realpathSync(process.env.HOME)){console.error('not separate');process.exit(7);}
if(args==='--version')console.log('agy 1.6.4');
else if(args==='login --status')console.log('Signed in as user'+fs.readFileSync(token,'utf8')+'@example.test (Google OAuth).');
else if(args==='login --no-browser'){
  if(fs.existsSync(token)){console.log('Already signed in');process.exit(0);}
  if(process.env.STUBBORN)process.on('SIGTERM',()=>{}); // Ends only when forced, except on Windows.
  if(process.env.NO_LINK){console.error('unknown command');process.exit(2);}
  console.log('Open this URL:\n\n  https://accounts.google.com/o/oauth2/auth?prompt=consent&response_type=code&redirect_uri=https%3A%2F%2Fantigravity.google%2Foauth-callback&state=s\n\nPaste the code:');
  require('readline').createInterface({input:process.stdin}).once('line',code=>{
    if(code==='slow')return;
    if(code==='bad'){console.error("couldn't log in: token exchange failed: \"invalid_grant\"");process.exit(1);}
    fs.mkdirSync(store,{recursive:true});fs.writeFileSync(token,code);process.exit(0);
  });
}else if(args==='usage --output-format json'){
  const used=Number(fs.readFileSync(token,'utf8'));
  if(process.env.SLOW){fs.writeFileSync(process.env.SLOW,'');Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,700);fs.writeFileSync(token,String(used));} // The real one renews its login.
  console.log(JSON.stringify({conversation_id:'',status:'SUCCESS',num_turns:0,command:{name:'usage',data:{groups:[{name:'Gemini Models',buckets:[{id:'gemini-weekly',window:'weekly',remaining_fraction:1-used/100}]}]}}}));
}else process.exit(9);

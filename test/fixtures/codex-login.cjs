// Stands in for the Codex app-server. It keeps its login in CODEX_HOME, like the real one.
const fs=require('fs'),path=require('path'),auth=path.join(process.env.CODEX_HOME,'auth.json'),say=m=>console.log(JSON.stringify(m));
if(process.env.OPENAI_API_KEY||!process.argv.includes('cli_auth_credentials_store=file'))process.exit(7);
fs.appendFileSync(process.env.STARTS,process.pid+'\n');
require('readline').createInterface({input:process.stdin}).on('line',line=>{
  const {id,method}=JSON.parse(line),name=()=>JSON.parse(fs.readFileSync(auth,'utf8')).name;
  if(method==='initialize')say({id,result:{}});
  else if(method==='account/login/start'){say({id,result:{loginId:'l',authUrl:'https://auth.openai.com/x'}});if(process.env.FINISH)setTimeout(()=>{fs.writeFileSync(auth,JSON.stringify({name:process.env.FINISH}));say({method:'account/login/completed',params:{loginId:'l',success:true}});},50);}
  else if(method==='account/read')say({id,result:{account:{type:'chatgpt',email:name(),planType:'plus'}}});
  else if(method==='account/rateLimits/read')say({id,result:{rateLimits:{limitId:'codex',primary:{usedPercent:name().length,windowDurationMins:300}}}});
  else if(method==='account/logout'){fs.rmSync(auth);say({id,result:{}});}
  else if(id)say({id,result:{}});
});

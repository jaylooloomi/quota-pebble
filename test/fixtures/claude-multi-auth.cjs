// Stands in for the official CLI: signs in only inside the folder of an added account.
const fs=require('node:fs'),path=require('node:path');
const dir=process.env.CLAUDE_CONFIG_DIR;
if(!dir||!/^claude-code-[a-f0-9-]{36}$/.test(path.basename(dir))||['CLAUDE_CODE_OAUTH_TOKEN','ANTHROPIC_API_KEY','ANTHROPIC_AUTH_TOKEN','CLAUDE_CODE_OAUTH_REFRESH_TOKEN','CLAUDE_CODE_OAUTH_SCOPES'].some(k=>process.env[k]))process.exit(2);
const credentials=path.join(dir,'.credentials.json');
if(process.argv.includes('logout')){fs.rmSync(credentials,{force:true});process.exit(0);}
if(process.argv.includes('--print')){
  // A Hello that never ends, or one that renews the login and is then refused.
  if(fs.existsSync(path.join(dir,'hang'))){fs.writeFileSync(path.join(dir,'hanging'),'');setInterval(()=>{},1000);return;}
  if(fs.existsSync(path.join(dir,'broken')))process.exit(1);
  const login=JSON.parse(fs.readFileSync(credentials,'utf8'));login.claudeAiOauth.expiresAt=Date.now()+3600000;login.claudeAiOauth.accessToken+='-renewed';fs.writeFileSync(credentials,JSON.stringify(login));
  if(fs.existsSync(path.join(dir,'refused')))process.exit(1);
  process.stdout.write(JSON.stringify({type:'result',subtype:'success',is_error:false}));process.exit(0);
}
fs.writeFileSync(path.join(dir,'.claude.json'),'{}');
process.stdout.write('https://claude.ai/oauth/authorize?state=TEST\nPaste code here if prompted > ');
require('node:readline').createInterface({input:process.stdin}).on('line',code=>{
  const user=/^CODE-(\w+)$/.exec(code)?.[1];if(!user)process.exit(1);
  fs.writeFileSync(path.join(dir,'.claude.json'),JSON.stringify({oauthAccount:{accountUuid:user,organizationUuid:'org'}}));
  fs.writeFileSync(credentials,JSON.stringify({claudeAiOauth:{accessToken:'TEST-'+user,subscriptionType:'Pro',expiresAt:Date.now()+3600000}}));process.exit(0);
});

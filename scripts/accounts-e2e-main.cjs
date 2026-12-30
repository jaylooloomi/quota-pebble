// Exercise real bindings and cleanup with a stand-in for the Chrome window.
if(!process.argv.includes('--test-mode')||!process.env.QUOTA_TEST_DATA)throw Error('Test isolation required');
const {randomUUID}=require('node:crypto'),{app,shell}=require('electron');
const {ClaudeWebSession}=require('../dist/claude-web-session');
const {Providers}=require('../dist/providers'),{ProviderError}=require('../dist/model');
app.getVersion=()=>require('../package.json').version;
shell.openExternal=async()=>{throw Error('External navigation disabled');};
let sequence=0;
ClaudeWebSession.prototype.prepare=async function(){
  const partition='persist:pebble-claude-web-'+randomUUID(),org=randomUUID(),identityKey='fixture-'+(++sequence);
  this.queue({partition});
  this.pending={partition,source:{organizations:async()=>[{id:org}],read:async()=>({identityKey})},
    session:{cookies:{get:async()=>[],flushStore:async()=>{}}}};
};
ClaudeWebSession.prototype.waitForChromeLogin=async()=>{};
ClaudeWebSession.prototype.read=async function(){
  if(!this.account)throw new ProviderError('auth','Fixture signed out');
  const identityKey=this.account.identity;
  return {provider:'claude',source:'Fixture',identityKey,windows:[{id:'seven_day',label:'每週',
    usedPercent:identityKey==='fixture-1'?10:40,resetsAt:new Date(Date.now()+4*86400000).toISOString()}]};
};
const read=Providers.prototype.read;
Providers.prototype.read=function(id){if(id==='claude'&&this.claudeConfigDir)return read.call(this,id);return Promise.reject(new ProviderError('auth','Fixture signed out'));};
require('../dist/main');

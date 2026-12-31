// Exercise real folders, sign-ins and cleanup with a stand-in for the official CLI.
if(!process.argv.includes('--test-mode')||!process.env.QUOTA_TEST_DATA)throw Error('Test isolation required');
const path=require('node:path'),{app,shell}=require('electron');
app.getVersion=()=>require('../package.json').version;
shell.openExternal=async()=>{throw Error('External navigation disabled');};
const node=process.env.QUOTA_TEST_NODE;
require('../dist/cli').findCli=()=>({file:node,args:[path.join(__dirname,'../test/fixtures/claude-multi-auth.cjs')],env:{...process.env}});
require('../dist/http').jsonRequest=async(url,headers)=>{
  const user=/^Bearer TEST-([AB])/.exec(headers?.Authorization)?.[1];if(!user)throw Error('Network disabled');
  return url.endsWith('/profile')?{account:{uuid:user},organization:{uuid:'org'}}:{seven_day:{utilization:user==='A'?10:40,resets_at:new Date(Date.now()+4*86400000).toISOString()}};
};
const {Providers}=require('../dist/providers'),{ProviderError}=require('../dist/model');
const read=Providers.prototype.read;
Providers.prototype.read=function(id){if(id==='claude'&&this.own)return read.call(this,id);return Promise.reject(new ProviderError('auth','Fixture signed out'));};
require('../dist/main');

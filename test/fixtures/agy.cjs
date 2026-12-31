// Stands in for agy. argv[2] picks the answer.
const kind=process.argv[2],args=process.argv.slice(3);
const reply=(data,extra)=>console.log(JSON.stringify({conversation_id:'',status:'SUCCESS',num_turns:0,command:{name:'usage',data},...extra}));
if(args[0]==='--version'){if(kind==='noversion')process.exit(3);console.log(kind==='old'?'1.5.21':'agy 1.6.4');process.exit(0);}
if(args.join(' ')==='login --status'&&process.env.AGY_EMAIL){
  const fs=require('fs'),mark=process.env.SWITCH_FILE,switched=mark&&fs.existsSync(mark);if(mark)fs.writeFileSync(mark,'');
  console.log('Signed in as '+(switched?'new.':'')+process.env.AGY_EMAIL+' (Google OAuth).');process.exit(0);
}
if(args.join(' ')!=='usage --output-format json'||process.env.AGY_CLI_DISABLE_AUTO_UPDATE!=='true'){console.log('{"bad":"call"}');process.exit(9);}
if(kind==='model'){require('fs').writeFileSync(require('path').join(process.env.CALLS_DIR,String(process.pid)),'');reply({groups:[]},{num_turns:1,conversation_id:'c'});}
else if(kind==='limited'){require('fs').writeFileSync(require('path').join(process.env.CALLS_DIR,String(process.pid)),'');console.error('AGY_ERROR: {"status":"RESOURCE_EXHAUSTED"}');process.exit(1);}
else if(kind==='hang')setInterval(()=>{},1000);
else if(kind==='leftover'){
  const child=require('child_process').spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:['ignore','inherit','ignore']});
  require('fs').writeFileSync(process.env.LEFTOVER_FILE,String(child.pid));child.unref();
  reply({groups:[{name:'Gemini Models',buckets:[{id:'gemini-weekly',window:'weekly',remaining_fraction:.5}]}]});setTimeout(()=>process.exit(0),100);
}
else if(kind==='ok'||kind==='old'){console.log('log noise');reply({groups:[
  {name:'Gemini Models',buckets:[{id:'gemini-weekly',name:'Weekly Limit Remaining',window:'weekly',remaining_fraction:.7592,reset_time:'2027-01-04T16:32:07Z'},{id:'gemini-5h',window:'5h',remaining_fraction:1,reset_time:'1970-01-01T00:00:00Z'},{id:'gemini-off',window:'5h',remaining_fraction:0,disabled:true}]},
  {name:'Claude and GPT models',buckets:[{id:'3p-weekly',window:'weekly',remaining_fraction:.1}]}]});}
else if(kind==='empty')reply({groups:[]});
else{console.error(kind+' person@example.test');process.exit(1);}

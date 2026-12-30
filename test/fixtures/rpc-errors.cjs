// Answers the handshake, then fails every call the way argv[2] says.
const {createInterface}=require('node:readline'),kind=process.argv[2];
createInterface({input:process.stdin}).on('line',line=>{const m=JSON.parse(line);if(m.id==null)return;
  if(m.method==='initialize'){process.stdout.write(JSON.stringify({id:m.id,result:{args:process.argv.slice(3)}})+'\n');return;}
  if(kind==='silent')return;
  if(kind==='pid'){process.stdout.write(JSON.stringify({id:m.id,result:{pid:process.pid,args:process.argv.slice(3)}})+'\n');return;}
  process.stdout.write(JSON.stringify({id:m.id,error:{message:kind}})+'\n');});

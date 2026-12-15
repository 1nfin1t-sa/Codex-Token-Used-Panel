'use strict';
const fs=require('node:fs'), path=require('node:path'), os=require('node:os');
const http=require('node:http'),crypto=require('node:crypto');
const {Worker,isMainThread,parentPort,workerData}=require('node:worker_threads');
const {openIndex,indexer}=require('./lib/indexer');
const {snapshots}=require('./lib/snapshots');
const config=require('./settings.json');
const {DatabaseSync}=require('node:sqlite');
const version=require('./package.json').version;
const address='127.0.0.1';
if(!isMainThread){
  const db=openIndex(workerData.file);
  const ingest=indexer(db,workerData.home);
  ingest.watch();
  function pump(){
    try {parentPort.postMessage(ingest.tick(false,config.discoverMs));}
    catch {parentPort.postMessage({errors:1});}
  }
  pump();
  const timer=setInterval(pump,Math.max(config.pollMs,1000));
  parentPort.once('message',()=>{clearInterval(timer);ingest.close();db.close();parentPort.close();});
}
async function serve({home=process.env.CODEX_HOME||path.join(os.homedir(),'.codex'),data=path.join(__dirname,'data'),port=config.port}={}){
  fs.mkdirSync(data,{recursive:true});
  const file=path.join(data,'index.sqlite'),run=path.join(data,'run.json');
  const instance=crypto.randomUUID(),stop=path.join(data,'stop-'+instance);
  // The OS releases SQLite locks on process death, even with a stale run.json.
  const guard=new DatabaseSync(path.join(data,'writer.sqlite'),{timeout:0});
  try{guard.exec('BEGIN EXCLUSIVE');}catch(e){guard.close();throw e;}
  let db;
  try{db=openIndex(file);}catch(e){guard.close();throw e;}
  const assets=new Map([['/',['index.html','text/html']],['/ui.js',['ui.js','text/javascript']],['/style.css',['style.css','text/css']]]);
  let worker,origin,healthy=false,closing=false,checked=0,workerFailures=0,restart;
  const isReady=()=>healthy&&Date.now()-checked<9000;
  const snapshot=snapshots(db);
  const server=http.createServer({maxHeaderSize:8192,requestTimeout:5000,headersTimeout:5000},(req,res)=>{
    const send=(code,body,type='application/json')=>{
      res.writeHead(code,{'Content-Type':type+'; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff',
        'Content-Security-Policy':"default-src 'none'; style-src 'self'; script-src 'self'; connect-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
        'Referrer-Policy':'no-referrer','Cross-Origin-Resource-Policy':'same-origin','X-Frame-Options':'DENY',
        'Permissions-Policy':'camera=(), microphone=(), geolocation=()'});
      res.end(type==='application/json'?JSON.stringify(body):body);
    };
    const h=req.headers;
    if(!origin || h.host!==origin.slice(7) || req.headersDistinct.host?.length!==1 ||
        (h.origin!==undefined&&h.origin!==origin) ||
        (h['sec-fetch-site'] && !['none','same-origin'].includes(h['sec-fetch-site']) && !(req.url==='/'&&h['sec-fetch-mode']==='navigate')))
      return send(403,{error:'origin'});
    if(req.method!=='GET')return send(405,{error:'method'});
    if(!/^\/(?!\/)/.test(req.url)||req.url.includes('\\')||req.url.length>1800)return send(400,{error:'path'});
    try{
      const url=new URL(req.url,origin);
      if(url.pathname==='/api/health')return send(200,{name:'CodexUsageMonitor',instance,ready:isReady(),checked,version,speedVersion:'2.1.0'});
      if(url.pathname==='/api/data'){
        if(h['x-usage-client']!=='local')return send(403,{error:'client'});
        const body=snapshot(Object.fromEntries(url.searchParams));
        const status={...body.status,checked:checked||body.status.checked};
        return send(200,{...body,status,ready:isReady(),uiMs:config.uiMs});
      }
      if(assets.has(url.pathname)){
        const [name,type]=assets.get(url.pathname);
        return send(200,fs.readFileSync(path.join(__dirname,'public',name)),type);
      }
      return send(404,{error:'missing'});
    }catch(e){return e.errcode===5||e.errcode===6?send(503,{error:'busy'}):send(400,{error:'invalid'});}
  });
  function listen(p){
    return new Promise((resolve,reject)=>{
      const error=e=>{server.off('listening',ok);reject(e);};
      const ok=()=>{server.off('error',error);resolve();};
      server.once('error',error);server.once('listening',ok);server.listen(p,address);
    });
  }
  try{
    try {await listen(port);}catch(e){if(!['EADDRINUSE','EACCES'].includes(e.code))throw e;await listen(0);}
  }catch(e){db.close();guard.close();throw e;}
  port=server.address().port;origin='http://'+address+':'+port;
  function startWorker(){
    const started=Date.now();
    worker=new Worker(__filename,{workerData:{home,file}});
    worker.on('message',state=>{healthy=!!state.checked&&!state.errors;if(state.checked)checked=state.checked;});
    worker.on('error',()=>{healthy=false;});
    worker.on('exit',()=>{
      healthy=false;
      if(closing)return;
      if(Date.now()-started>300000)workerFailures=0;
      if(workerFailures<3)restart=setTimeout(startWorker,[1000,4000,15000][workerFailures++]);
      else{process.exitCode=2;close();}
    });
  }
  startWorker();
  const temp=run+'.next';
  fs.writeFileSync(temp,JSON.stringify({pid:process.pid,instance,port,version}));fs.renameSync(temp,run);
  const timer=setInterval(()=>{if(fs.existsSync(stop)||fs.existsSync(path.join(data,'paused')))close();},600);
  async function close(){
    if(closing)return;closing=true;clearInterval(timer);clearTimeout(restart);
    const done=new Promise(resolve=>server.close(resolve));server.closeIdleConnections();
    if(worker.threadId!==-1)await new Promise(resolve=>{worker.once('exit',resolve);worker.postMessage('stop');});
    await done;db.close();
    if(fs.existsSync(stop))fs.unlinkSync(stop);
    try{if(fs.existsSync(run)&&JSON.parse(fs.readFileSync(run)).instance===instance)fs.unlinkSync(run);}finally{guard.close();}
  }
  return {origin,close,db};
}
if(isMainThread && require.main===module)serve(fs.existsSync(path.join(__dirname,'runtime.json'))?{home:require('./runtime.json').home}:{}).then(({close})=>{
  process.once('SIGINT',close);process.once('SIGTERM',close);
}).catch(()=>{console.error('Monitor startup failed');process.exitCode=1;});
module.exports={serve};

'use strict';
// Local stdio. Only /api/health uses loopback. App-only read tool returns
// data as widget metadata, never content/structuredContent or model context.
const fs=require('node:fs'),path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const {snapshots}=require('./lib/snapshots');
const {panelThread}=require('./lib/project');
const {uiMs}=require('./settings.json');
const resource='ui://local-usage/panel-v1.html',mimeType='text/html;profile=mcp-app';
const dir=path.join(__dirname,'data');
const descriptor={uri:resource,name:'Local Token Usage',mimeType};
const annotations={readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false};
const empty={type:'object',properties:{},additionalProperties:false};
function tool(name,title,description,inputSchema,metadata){
  return {name,title,description,inputSchema,annotations,_meta:metadata};
}
const tools=[
  tool('open_usage_panel','Local Token Usage','Open the local usage panel without sending a chat message.',empty,
    {ui:{resourceUri:resource,visibility:['app']},'openai/ui':{entrypoints:[{type:'thread'},{type:'global'}]}}),
  tool('read_usage_view','Refresh local usage','Read local usage for the panel only.',{...empty,properties:{
    ...Object.fromEntries(['range','from','to','model','thread','project','open'].map(k=>[k,{type:'string',maxLength:128}])),
    page:{type:'integer'},sub:{type:'integer'},frame:{type:'string',maxLength:32}
  }},{ui:{visibility:['app']}})];
function html(){
  const read=f=>fs.readFileSync(path.join(__dirname,'public',f),'utf8');
  return read('index.html').replace('<link rel="stylesheet" href="/style.css">',()=>'<style>'+read('style.css')+'</style>')
    .replace('<script defer src="/ui.js"></script>','')
    .replace('</body>',()=>'<script>'+read('ui.js')+'</script></body>');
}
let lastLaunch=0,reader,expire;
function release(){
  if(reader){reader.db.close();reader=null;}
}
function read(file,instance,params,thread){
  if(reader&&reader.instance!==instance)release();
  if(!reader){
    const db=new DatabaseSync(file,{readOnly:true,timeout:1800});
    db.exec('PRAGMA query_only=ON;PRAGMA temp_store=MEMORY;');
    reader={db,instance,get:snapshots(db)};
  }
  clearTimeout(expire);expire=setTimeout(release,10000);expire.unref();
  try{return reader.get(params,new Date(),thread);}catch(e){release();throw e;}
}
const stamped=new Set();
function stamp(key){
  if(process.env.USAGE_SELF_TEST==='1'||stamped.has(key)||!fs.existsSync(path.join(dir,'panel-enabled')))return;
  // A single timestamp per protocol stage. Never record arguments or caller IDs.
  try{fs.writeFileSync(path.join(dir,'stage-'+key),String(Date.now()));stamped.add(key);}catch{}
}
async function heartbeat(){
  try{
    const run=JSON.parse(fs.readFileSync(path.join(dir,'run.json')));
    if(!Number.isInteger(run.port)||run.port<1||run.port>65535||!/^[-0-9a-f]{36}$/.test(run.instance))return;
    const health=await new Promise((resolve,reject)=>{
      const req=require('node:http').get({host:'127.0.0.1',port:run.port,path:'/api/health',agent:false,signal:AbortSignal.timeout(1200)},res=>{
        let buf='';
        res.on('data',s=>{buf+=s;if(buf.length>1024)req.destroy(Error('health'));});
        res.on('error',reject);res.on('end',()=>{try{resolve(JSON.parse(buf));}catch{reject(Error('invalid'));}});
      });req.on('error',reject);
    });
    if(health.name==='CodexUsageMonitor'&&run.instance===health.instance&&health.version==='2.0.0')return health;
  }catch{}
}
async function dispatch(m){
  if(m.method==='initialize')stamp('init');
  if(m.method==='tools/list')stamp('list');
  if(m.method==='resources/read'&&m.params?.uri===resource)stamp('resource');
  if(m.method==='tools/call'&&m.params?.name==='open_usage_panel')stamp('open');
  if(m.method!=='tools/call'||m.params?.name!=='read_usage_view')return result(m.method,m.params);
  if(!fs.existsSync(path.join(dir,'panel-enabled')))return {content:[],_meta:{view:null}};
  stamp('view');
  const frame=m.params.arguments?.frame;
  if(typeof frame==='string'&&/^visible-(light|dark|fallback|manual)-(fit|wide)$/.test(frame))stamp(frame);
  const health=await heartbeat();
  if(!health){
    release();
    if(Date.now()-lastLaunch>=60000&&!['maintenance','paused','last-error.txt'].some(f=>fs.existsSync(path.join(dir,f)))){
      lastLaunch=Date.now();
      const exe=path.join(__dirname,'LocalTokenUsage.exe');
      if(fs.existsSync(exe)){
        const proc=require('node:child_process').spawn(exe,['--ensure'],{cwd:__dirname,detached:true,windowsHide:true,stdio:'ignore'});
        proc.on('error',()=>{});proc.unref();
      }
    }
    return {content:[],_meta:{view:null}};
  }
  return result(m.method,m.params,health);
}
function result(method,p={},health){
  switch(method){
    // This server implements the stateful MCP 2025-11-25 handshake.
    // Explicit method-not-found lets probing clients fall back to initialize.
    case 'initialize':return {protocolVersion:['2024-11-05','2025-03-26','2025-06-18','2025-11-25'].includes(p.protocolVersion)?p.protocolVersion:'2025-11-25',
      capabilities:{tools:{},resources:{}},serverInfo:{name:'local-usage',version:'2.0.0'}};
    case 'ping':return {};
    case 'tools/list':return {tools};
    case 'resources/list':return {resources:[descriptor]};
    case 'resources/templates/list':return {resourceTemplates:[]};
    case 'resources/read':
      if(p.uri===resource)return {contents:[{...descriptor,text:html(),_meta:{ui:{prefersBorder:false,csp:{connectDomains:[],resourceDomains:[]}}}}]};
      break;
    case 'tools/call':{
      if(p.name==='open_usage_panel')return {content:[]};
      if(p.name!=='read_usage_view')break;
      const file=path.join(dir,'index.sqlite');
      if(!fs.existsSync(path.join(dir,'panel-enabled'))||!fs.existsSync(path.join(dir,'run.json'))||!fs.existsSync(file))
        return {content:[],_meta:{view:null}};
      const {frame,...params}=p.arguments||{};
      const view=read(file,health?.instance,params,panelThread(p._meta));
      const status={...view.status,checked:health?.checked||view.status.checked};
      if(health?.ready)stamp('data');
      return {content:[],_meta:{view:{initialProject:null,...view,status,uiMs,frameSupport:true,ready:!!health?.ready&&!status.errors}}};
    }
  }
  throw Error('unsupported');
}
if(require.main===module){
  const lines=require('node:readline').createInterface({input:process.stdin,crlfDelay:Infinity});
  lines.on('line',async line=>{
    let m;
    try{m=JSON.parse(line);}catch{return;}
    if(!m||m.jsonrpc!=='2.0'||m.id==null)return;
    let response={jsonrpc:'2.0',id:m.id};
    try{
      response.result=await dispatch(m);
    }catch(e){response.error=e.message==='unsupported'?{code:-32601,message:'Method not found'}:{code:-32602,message:'Unavailable'};}
    process.stdout.write(JSON.stringify(response)+'\n');
  });
  const timer=setInterval(()=>{if(!fs.existsSync(path.join(dir,'panel-enabled')))process.exit(0);},3000);
  timer.unref();
}
module.exports={result,html};

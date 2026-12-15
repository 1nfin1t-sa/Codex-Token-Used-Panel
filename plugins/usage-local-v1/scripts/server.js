'use strict';
// Portable stdio only. No detached child, listeners, or access to source
// directories during MCP discovery.
const fs=require('node:fs'),path=require('node:path');
const {panelThread}=require('../lib/project');
const {client}=require('../lib/client');
const {version,build}=require('../package.json');
const {version:readVersion}=require('../lib/integrity');
let hostVersion=null;
const resource='ui://local-usage/panel-v1.html',mimeType='text/html;profile=mcp-app';
const descriptor={uri:resource,name:'Local Token Usage',mimeType};
const annotations={readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false};
const empty={type:'object',properties:{},additionalProperties:false};
function tool(name,title,description,inputSchema,metadata){
  return {name,title,description,inputSchema,annotations:name==='read_usage_view'?{...annotations,readOnlyHint:false,idempotentHint:false}:annotations,_meta:metadata};
}
const tools=[
  tool('open_usage_panel','Local Token Usage','Open the local usage panel without sending a chat message.',empty,
    {ui:{resourceUri:resource,visibility:['app']},'openai/ui':{entrypoints:[{type:'thread'},{type:'global'}]}}),
  tool('read_usage_view','Refresh local usage','Update the local SQLite index from read-only usage logs and return a private view to this panel.',{...empty,properties:{
    ...Object.fromEntries(['range','from','to','model','thread','project','open','calculation'].map(k=>[k,{type:'string',maxLength:128}])),
    recheck:{type:'integer'},page:{type:'integer'},sub:{type:'integer'},frame:{type:'string',maxLength:32}
  }},{ui:{visibility:['app']}})];
function html(){
  const read=f=>fs.readFileSync(path.join(__dirname,'../public',f),'utf8');
  return read('index.html').replace('<link rel="stylesheet" href="/style.css">',()=>'<style>'+read('style.css')+'</style>')
    .replace('<script defer src="/ui.js"></script>','')
    .replace('</body>',()=>'<script>'+read('ui.js')+'</script></body>');
}
function result(method,p={}){
  switch(method){
    // This server implements the stateful MCP 2025-11-25 handshake.
    // Explicit method-not-found lets probing clients fall back to initialize.
    case 'initialize':hostVersion=readVersion(p.clientInfo?.version);return {protocolVersion:['2024-11-05','2025-03-26','2025-06-18','2025-11-25'].includes(p.protocolVersion)?p.protocolVersion:'2025-11-25',
      capabilities:{tools:{},resources:{}},serverInfo:{name:'local-usage',version}};
    case 'ping':return {};
    case 'tools/list':return {tools};
    case 'resources/list':return {resources:[descriptor]};
    case 'resources/templates/list':return {resourceTemplates:[]};
    case 'resources/read':
      if(p.uri===resource)return {contents:[{...descriptor,text:html(),_meta:{ui:{prefersBorder:false,csp:{connectDomains:[],resourceDomains:[]}}}}]};
      break;
    case 'tools/call':{
      if(p.name==='open_usage_panel')return {content:[]};
      break;
    }
  }
  throw Error('unsupported');
}
function request(params){
  const args=params.arguments??{},fields=tools[1].inputSchema.properties;
  if(typeof args!=='object'||Array.isArray(args))throw Error('invalid');
  for(const [k,v] of Object.entries(args)){
    if(!Object.hasOwn(fields,k))throw Error('invalid');
    const field=fields[k];
    if(field.type==='integer'?!Number.isSafeInteger(v)||v<0||v>2147483647:typeof v!=='string'||v.length>field.maxLength)throw Error('invalid');
  }
  if(args.calculation&&!['hybrid','legacy','s6'].includes(args.calculation))throw Error('invalid');
  const {frame,...filters}=args;
  return {args:filters,thread:panelThread(params._meta)};
}
async function main(){
  if(Number(process.versions.node.split('.')[0])<24||!process.getBuiltinModule?.('node:sqlite')?.DatabaseSync){
    process.stderr.write('Local Token Usage requires Node.js 24+ with built-in SQLite. Restart Codex after installing Node.js.\n');
    process.exitCode=1;return;
  }
  if(process.platform!=='win32')process.umask(0o077);
  const c=client();
  const lines=require('node:readline').createInterface({input:process.stdin,crlfDelay:Infinity});
  const shutdown=()=>{lines.close();process.stdin.pause();void c.close();};
  lines.once('close',()=>void c.close());
  process.stdout.on('error',shutdown);
  for(const sig of ['SIGTERM','SIGINT'])process.once(sig,shutdown);
  lines.on('line',async line=>{
    let m;
    try{m=JSON.parse(line);}catch{return;}
    if(!m||m.jsonrpc!=='2.0'||m.id==null)return;
    const msg={jsonrpc:'2.0',id:m.id};
    try{
      if(m.method==='tools/call'&&m.params?.name==='read_usage_view'){
        const {args,thread}=request(m.params);
        const view=await c.read(args,thread);
        msg.result={content:[],_meta:{view:{...view,bridgeBuild:build,bridgeVersion:version,hostVersion}}};
      }else msg.result=result(m.method,m.params);
    }catch(e){
      msg.error=e.message==='unsupported'?{code:-32601,message:'Method not found'}:{code:-32602,message:'Unavailable'};
    }
    if(!process.stdout.destroyed)process.stdout.write(JSON.stringify(msg)+'\n');
  });
  return c;
}
if(require.main===module)main().catch(()=>{process.stderr.write('Local Token Usage could not start. Check Node.js 24+ and SQLite.\n');process.exitCode=1;});
module.exports={result,html,request,main};

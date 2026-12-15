'use strict';
// Read-only logical byte access shared by usage and both timing cursors.
// One decoded file at a time. Small files stay in RAM. Spill blocks are
// authenticated independently, with a fresh key never written to disk.
const fs=require('node:fs'),path=require('node:path'),zlib=require('node:zlib');
const {createHash,randomBytes,createCipheriv,createDecipheriv}=require('node:crypto');
const {pipeline}=require('node:stream/promises');
const {Writable}=require('node:stream');
const MB=1024*1024,block=256*1024;
const fault=kind=>Object.assign(new Error(kind),{kind});
function stat(file){
 const s=fs.lstatSync(file,{bigint:true});
 if(!s.isFile()||s.isSymbolicLink()||s.size>BigInt(Number.MAX_SAFE_INTEGER))throw fault('unreadable');
 return {size:Number(s.size),dev:s.dev+'-'+s.ino,stamp:Number(s.mtimeNs/1000000000n)*1000+Number(s.mtimeNs%1000000000n)/1e6,
  version:[s.dev,s.ino,s.size,s.mtimeNs,s.ctimeNs].join(':')};
}
function supported(){
 return typeof zlib.createZstdDecompress==='function'&&Number.isInteger(zlib.constants.ZSTD_d_windowLogMax);
}
function cleanup(dir){
 if(!dir||!fs.lstatSync(dir,{throwIfNoEntry:false})?.isDirectory())return;
 // Only the owner of the exclusive writer lock may clear a crashed spool.
 for(const n of fs.readdirSync(dir)){
  if(!/^\.ltu33-[\da-f]{32}\.tmp$/.test(n))continue;
  const f=path.join(dir,n),s=fs.lstatSync(f);
  if(s.isFile()&&s.nlink===1)try{fs.unlinkSync(f);}catch{}
 }
}
function spool(dir,name,memory){
 let chunks=[],length=0,key,fd,tmp,last=-1,cache,buf=Buffer.allocUnsafe(block),used=0;
 function write(b){
  const iv=randomBytes(12),c=createCipheriv('aes-256-gcm',key,iv);
  const sealed=Buffer.concat([iv,c.update(b),c.final(),c.getAuthTag()]);
  for(let i=0;i<sealed.length;){const n=fs.writeSync(fd,sealed,i,sealed.length-i);if(!n)throw fault('storage');i+=n;}
 }
 function commit(){
  if(!used)return;
  if(fd==null&&length>memory){
   if(!dir||!fs.lstatSync(dir).isDirectory())throw fault('storage');
   key=randomBytes(32);tmp=path.join(dir,'.ltu33-'+randomBytes(16).toString('hex')+'.tmp');
   fd=fs.openSync(tmp,'wx+',0o600);
   for(const b of chunks)write(b);
   chunks=[];
  }
  const b=buf.subarray(0,used);
  if(fd==null)chunks.push(Buffer.from(b));else write(b);
  used=0;
 }
 function page(index){
  if(fd==null)return chunks[index];
  if(index===last)return cache;
  const size=Math.min(block,length-index*block),b=Buffer.allocUnsafe(size+28);
  if(fs.readSync(fd,b,0,b.length,index*(block+28))!==b.length)throw fault('storage');
  const d=createDecipheriv('aes-256-gcm',key,b.subarray(0,12));
  d.setAuthTag(b.subarray(-16));cache=Buffer.concat([d.update(b.subarray(12,-16)),d.final()]);
  last=index;return cache;
 }
 return {name,get length(){return length;},get disk(){return fd==null?0:length+Math.ceil(length/block)*28;},
  push(b){
   for(let i=0;i<b.length;){
    const n=Math.min(b.length-i,block-used);b.copy(buf,used,i,i+n);length+=n;i+=n;used+=n;
    if(used===block)commit();
   }
  },finish(){commit();buf=null;},
  read(dst,off,len,pos){
   let n=0;while(n<len&&pos<length){
    const part=page(Math.floor(pos/block)),at=pos%block,k=Math.min(len-n,part.length-at);
    part.copy(dst,off+n,at,at+k);pos+=k;n+=k;
   }return n;
  },
  dispose(){
   chunks=[];cache=buf=null;last=-1;key?.fill(0);
   if(fd!=null){fs.closeSync(fd);fd=null;fs.unlinkSync(tmp);}
  }};
}
async function decode(file,dir,{signal,expected,limit=16*1024*MB,ratio=2048,memory=8*MB}={}){
 if(!supported())throw fault('unsupported');
 const before=stat(file);
 if(expected&&before.version!==expected)throw fault('changing');
 if(before.size<4)throw fault('truncated');
 const view=spool(dir,file.slice(0,-4),memory),max=Math.min(limit,Math.max(128*MB,before.size*ratio));
 try{
  const d=zlib.createZstdDecompress({chunkSize:block,params:{[zlib.constants.ZSTD_d_windowLogMax]:27}});
  const sink=new Writable({write(b,enc,done){
   try{if(view.length+b.length>max)throw fault('limit');view.push(b);done();}catch(e){done(e);}
  }});
  await pipeline(fs.createReadStream(file,{highWaterMark:block,end:before.size-1}),d,sink,{signal});
  if(d.bytesWritten!==before.size)throw fault('trailing');
  if(stat(file).version!==before.version)throw fault('changing');
  view.finish();return view;
 }catch(e){
  view.dispose();
  if(e.kind)throw e;
  if(e.name==='AbortError')throw fault('cancelled');
  if(e.code==='Z_BUF_ERROR')throw fault('truncated');
  if(/dictionary/i.test(e.code))throw fault('dictionary');
  if(/windowTooLarge|memory_allocation/i.test(e.code))throw fault('limit');
  if(/^(ZSTD|Z_)/.test(e.code))throw fault('damaged');
  throw fault(e.code==='ENOSPC'?'storage':'unreadable');
 }
}
const openSync=f=>typeof f==='string'?fs.openSync(f,'r'):f;
const readSync=(fd,...args)=>typeof fd==='number'?fs.readSync(fd,...args):fd.read(...args);
const closeSync=fd=>{if(typeof fd==='number')fs.closeSync(fd);};
const sha=b=>createHash('sha256').update(b).digest('hex');
// Chain complete 1 MiB blocks. The partial last block is re-read on append.
// Transitions and replacements must re-prove the entire committed prefix.
function proof(f,end,prev){
 let pos=prev?.base||0,chain=prev?.chain||'',digest=chain;
 if(end<pos||end<0)throw fault('conflict');
 const fd=openSync(f);
 try{
  const buf=Buffer.allocUnsafe(Math.min(MB,end-pos));
  while(pos<end){
   const n=Math.min(MB,end-pos);
   if(readSync(fd,buf,0,n,pos)!==n)throw fault('changing');
   digest=sha(chain+'|'+n+'|'+sha(buf.subarray(0,n)));
   if(n<MB)break;
   chain=digest;pos+=n;
  }
  return {base:pos,chain,digest:digest||sha('')};
 }finally{closeSync(fd);}
}
module.exports={openSync,readSync,closeSync,proof,stat,decode,cleanup,fault,supported};

'use strict';
const io=require('./source');
const fs=require('node:fs'),path=require('node:path');
const {alias,hash}=require('./session-parser');
// The first header alone defines the initial working directory. A child log may
// contain several inherited headers. Do not store absolute paths or open the cwd.
function identify(cwd){
  if(typeof cwd!=='string'||!cwd||cwd.length>32767||/[\x00-\x1f]/.test(cwd))return null;
  const win=/^(?:[a-z]:[\\/]|\\\\)/i.test(cwd);
  if(!win&&!cwd.startsWith('/'))return null;
  const flavor=win?path.win32:path.posix;
  const clean=flavor.normalize(cwd.replace(/^\\\\\?\\(?=[a-z]:)/i,'')).replace(/[\\/]$/,'')||'/';
  const key=hash('cwd|'+(win?clean.toLowerCase():clean)).slice(0,24);
  const label=(flavor.basename(clean)||'根目錄').replace(/[\u202a-\u202e\u2066-\u2069]/g,'').slice(0,80);
  return {key,label};
}
// A tools/call scope comes from Codex, never from the widget's arguments.
// Convert to the same alias used by session_meta before accessing SQLite.
function panelThread(meta){
  const id=meta?.threadId;
  return typeof id==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id)
    ?alias(id.toLowerCase()):null;
}
function header(file,end,thread){
  if(!end||!thread)return null;
  const fd=io.openSync(file,'r'),buf=Buffer.alloc(16384),chunks=[];
  try{
    let pos=0;
    while(pos<Math.min(end,4*1024*1024)){
      const n=io.readSync(fd,buf,0,Math.min(end-pos,buf.length),pos);
      if(!n)break;
      pos+=n;
      const i=buf.subarray(0,n).indexOf(10);
      chunks.push(Buffer.from(buf.subarray(0,i<0?n:i)));
      if(i<0)continue;
      let row;
      try{row=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{return null;}
      const p=row?.payload;
      if(row?.type==='session_meta'&&alias(p?.id||p?.thread_id)===thread)return identify(p.cwd);
      break;
    }
    return null;
  }finally{io.closeSync(fd);}
}
module.exports={identify,header,panelThread};

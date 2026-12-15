'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {hash}=require('./session-parser');
const slug='CodexUsageMonitor';
function locations(env=process.env,profile=os.homedir(),platform=process.platform){
  const win=platform==='win32',p=win?path.win32:path.posix;
  if(!p.isAbsolute(profile))throw Error('No local home');
  let defaultHome=p.join(profile,'.codex');
  const raw=env.CODEX_HOME||defaultHome;
  if(!p.isAbsolute(raw)||win&&/^\\\\/.test(raw))throw Error('Local absolute CODEX_HOME required');
  let home=p.resolve(raw);
  const key=s=>win?s.toLowerCase():s;
  if(key(home)===key(defaultHome))home=defaultHome;
  // Keep the exact spelling recovered by the OS when the same Windows
  // directory is addressed through a differently cased environment value.
  if(platform===process.platform&&fs.existsSync(home)){
    const real=fs.realpathSync.native(home);
    if(!fs.lstatSync(home).isDirectory()||win&&key(real)!==key(home))throw Error('Linked source home');
    // macOS resolves the platform temp prefix /var to /private/var.
    if(!win&&fs.existsSync(defaultHome)&&fs.lstatSync(defaultHome).isDirectory())defaultHome=fs.realpathSync.native(defaultHome);
    if(!win||home!==defaultHome)home=real;
  }
  const parent=win?env.LOCALAPPDATA||p.join(profile,'AppData','Local'):
    platform==='darwin'?p.join(profile,'Library','Application Support'):p.join(profile,'.local','share');
  if(!p.isAbsolute(parent)||win&&/^\\\\/.test(parent))throw Error('Local data storage required');
  const root=p.join(parent,slug),id=hash(key(home)).slice(0,32);
  const data=home===defaultHome?p.join(root,'data'):p.join(root,'sources',id,'data');
  return {home,data,file:p.join(data,'index.sqlite'),writer:p.join(data,'writer.sqlite'),root};
}
// Never follow a link at a managed database, WAL or lock location.
function prepare(loc){
  for(const dir of [loc.root,...(path.dirname(loc.data)===loc.root?[]:[path.join(loc.root,'sources'),path.dirname(loc.data)]),loc.data]){
    if(!fs.existsSync(dir))fs.mkdirSync(dir,{recursive:true,mode:0o700});
    if(!fs.lstatSync(dir).isDirectory())throw Error('Invalid index directory');
  }
  for(const f of [loc.writer,loc.file])for(const ext of ['','-wal','-shm','-journal']){
    const st=fs.lstatSync(f+ext,{throwIfNoEntry:false});
    if(st&&(!st.isFile()||st.nlink!==1))throw Error('Invalid index file');
  }
}
module.exports={locations,prepare};

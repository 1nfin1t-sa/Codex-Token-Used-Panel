'use strict';
const path=require('node:path'),{Worker}=require('node:worker_threads');
// The stdio thread never performs SQLite I/O. Slow first reads return
// progress; concurrent equivalent reads share one outstanding request.
function client({idle=9000,spawn=()=>new Worker(path.join(__dirname,'../scripts/worker.js'))}={}){
  let worker,expiry,serial=0,nextStart=0,failures=0,closed=false;
  const tasks=new Map(),keys=new Map();
  function settle(id,view){
    const t=tasks.get(id);
    if(!t)return;
    clearTimeout(t.deadline);tasks.delete(id);keys.delete(t.key);
    if(view?.ready){failures=0;nextStart=0;}
    t.resolve(view);
  }
  function stop(){
    clearTimeout(expiry);
    const w=worker;
    worker=null;
    for(const id of tasks.keys())settle(id,{phase:'unavailable'});
    if(!w)return Promise.resolve();
    return new Promise(resolve=>{
      const timer=setTimeout(()=>w.terminate().catch(()=>{}),2500);
      w.once('exit',()=>{clearTimeout(timer);resolve();});
      w.postMessage({close:true});
    });
  }
  function failure(w){
    if(worker!==w)return;
    nextStart=Date.now()+[1000,4000,15000,60000][Math.min(failures++,3)];
    void stop();
  }
  function start(){
    const w=spawn();
    worker=w;
    w.on('message',m=>{if(worker===w)settle(m.id,m.view);});
    w.on('error',()=>failure(w));
    w.on('exit',()=>{
      if(worker===w){
        worker=null;nextStart=Date.now()+[1000,4000,15000,60000][Math.min(failures++,3)];
        for(const id of tasks.keys())settle(id,{phase:'unavailable'});
      }
    });
  }
  async function read(args,thread){
    if(closed||Date.now()<nextStart)return {phase:'unavailable'};
    if(!worker)start();
    clearTimeout(expiry);
    expiry=setTimeout(()=>void stop(),idle);
    const key=JSON.stringify([thread,args]);
    let task=keys.get(key);
    if(!task){
      if(tasks.size>=12)return {phase:'busy'};
      const id=++serial,w=worker;
      let resolve;
      const promise=new Promise(ok=>{resolve=ok;});
      task={key,resolve,promise,deadline:setTimeout(()=>failure(w),120000)};
      tasks.set(id,task);keys.set(key,task);
      w.postMessage({id,args,thread});
    }
    let timer;
    const progress=new Promise(ok=>{timer=setTimeout(()=>ok({phase:'indexing'}),850);});
    try{return await Promise.race([task.promise,progress]);}finally{clearTimeout(timer);}
  }
  return {read,active:()=>!!worker,close(){closed=true;return stop();}};
}
module.exports={client};

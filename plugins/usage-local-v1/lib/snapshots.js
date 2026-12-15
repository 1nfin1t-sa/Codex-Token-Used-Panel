'use strict';
const {query}=require('./query');
// Reuse only within one SQLite generation, one time zone and one local day.
// Do not hold an open transaction between requests.
function snapshots(db){
  const version=db.prepare('PRAGMA data_version'),cache=new Map();
  const projectFor=db.prepare('SELECT project FROM directories WHERE thread=?');
  let generation='';
  return (params,now=new Date(),panelThread=null)=>{
    const current=[version.get().data_version,now.toDateString(),now.getTimezoneOffset(),Intl.DateTimeFormat().resolvedOptions().timeZone].join('|');
    if(generation!==current){cache.clear();generation=current;}
    // Omitted project asks for an initial selection. An explicit empty
    // string means "All projects", including after a refresh or reconnect.
    const auto=panelThread&&!Object.hasOwn(params,'project')&&!Object.hasOwn(params,'thread')?panelThread:null;
    const key=JSON.stringify([auto,params]);
    if(cache.has(key)&&!(cache.get(key).compatibility?.nextCheck<=+now))return cache.get(key);
    let body;
    db.exec('BEGIN');
    // Existing V2 panels sent a thread field even for "all". Keep those
    // sessions compatible without enumerating conversations for new panels.
    try{
      // Resolve and aggregate in the same read transaction. directories
      // only includes threads with one unambiguous initial working directory.
      const initialProject=auto?(projectFor.get(auto)?.project||''):null;
      body=query(db,auto?{...params,project:initialProject}:params,now,{listThreads:Object.hasOwn(params,'thread')});
      if(auto)body.initialProject=initialProject;
    }finally{db.exec('ROLLBACK');}
    if(cache.size>=6)cache.delete(cache.keys().next().value);
    cache.set(key,body);
    return body;
  };
}
module.exports={snapshots};

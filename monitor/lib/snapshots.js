'use strict';
const {query}=require('./query');
// Reuse only within one SQLite generation, one time zone and one local day.
// Do not hold an open transaction between requests.
function snapshots(db){
  const version=db.prepare('PRAGMA data_version'),cache=new Map();
  let generation='';
  return (params,now=new Date())=>{
    const current=[version.get().data_version,now.toDateString(),now.getTimezoneOffset(),Intl.DateTimeFormat().resolvedOptions().timeZone].join('|');
    if(generation!==current){cache.clear();generation=current;}
    const key=JSON.stringify(params);
    if(cache.has(key))return cache.get(key);
    let body;
    db.exec('BEGIN');
    // Existing V2 panels sent a thread field even for "all". Keep those
    // sessions compatible without enumerating conversations for new panels.
    try{body=query(db,params,now,{listThreads:Object.hasOwn(params,'thread')});}finally{db.exec('ROLLBACK');}
    if(cache.size>=6)cache.delete(cache.keys().next().value);
    cache.set(key,body);
    return body;
  };
}
module.exports={snapshots};

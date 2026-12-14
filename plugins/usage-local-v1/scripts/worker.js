'use strict';
const {parentPort}=require('node:worker_threads');
const {engine}=require('../lib/engine');
const {locations}=require('../lib/paths');
const client=engine(locations());
parentPort.on('message',message=>{
  if(message.close){client.close();parentPort.close();return;}
  const {id,args,thread}=message;
  parentPort.postMessage({id,view:client.read(args,thread)});
});
parentPort.once('close',client.close);

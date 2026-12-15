'use strict';
const {collect}=require('./diagnostic');
const {writer}=require('./ledger32');
const {processor}=require('./reconcile');
// Called from the one Worker holding writer.sqlite. A disconnected or busy
// diagnostic source must never block the token ledger or legacy speed.
function active(db,signature,home,frozen=false){
 const ledger=writer(db,signature),queue=processor(db);
 let next=0,delay=0,retry=0,busy=true;
 function step(known,changed=false){
  const now=Date.now();
  if(!frozen&&(now>=next||next-now>60000)){
   try{
    const r=collect(db,home);
    if(r.inserted)busy=true;
    delay=r.pending?0:r.status==='Ready'?3400:Math.min(60000,Math.max(3000,delay*2));
   }catch{delay=15000;}
   next=now+delay;
  }
  if(!changed&&!busy)return;
  if(now<retry&&retry-now<=30000&&!changed)return;
  let pending=true;
  try{const f=ledger.scan(known);pending=f.pending>0;retry=f.errors?now+30000:0;}
  catch{retry=now+30000;}
  try{busy=queue.batch().pending>0||pending;}
  catch{busy=true;retry=now+30000;}
 }
 return {step,retry(){next=0;retry=0;},reset:ledger.reset};
}
module.exports={active};

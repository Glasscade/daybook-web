// The password-protected connection is independent of the temporary sign-in.
// Only the browser's IndexedDB holds the non-exportable key for this grant.
export const grantName='daybook-web.grant.v1';
export const lifetime=30*24*60*60*1000;
const bytes=new TextEncoder();
function keyStore(operation,value){
  return new Promise((resolve,reject)=>{
    const open=indexedDB.open('daybook-web.device',1);
    open.onupgradeneeded=()=>open.result.createObjectStore('keys');
    open.onblocked=open.onerror=()=>reject(Error('Device storage unavailable.'));
    open.onsuccess=()=>{
      const db=open.result;
      try{
        const tx=db.transaction('keys',operation==='get'?'readonly':'readwrite');
        const store=tx.objectStore('keys');
        const request=operation==='put'?store.put(value,grantName):store[operation](grantName);
        tx.oncomplete=()=>resolve(request.result);
        tx.onabort=()=>reject(tx.error);
      }catch(e){reject(e);}
      finally{db.close();}
    };
  });
}

export function validAt({issued},time=Date.now()){
  return Number.isSafeInteger(issued)&&issued<=time&&time-issued<lifetime;
}
export async function remember(token,lockId,connection,store=keyStore){
  const key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const issued=Date.now();
  const plain=bytes.encode(JSON.stringify({token,lockId,issued}));
  const data=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:bytes.encode(connection)},key,plain);
  await store('put',key);
  const record=JSON.stringify({iv:[...iv],data:[...new Uint8Array(data)]});
  localStorage.setItem(grantName,record);
  return {issued,record};
}
export async function restore(connection,store=keyStore){
  const record=localStorage.getItem(grantName);
  if(!record||!connection)return null;
  try{
    const {iv,data}=JSON.parse(record);
    const key=await store('get');
    const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:new Uint8Array(iv),
      additionalData:bytes.encode(connection)},key,new Uint8Array(data));
    const grant=JSON.parse(new TextDecoder().decode(plain));
    if(validAt(grant)&&grant.lockId&&grant.token)return {...grant,record};
  }catch{/* Cleared, corrupt or unreadable storage requires a password. */}
  revoke(record,store);
  return null;
}
export function revoke(record,store=keyStore){
  try{
    const current=localStorage.getItem(grantName);
    if(!current||(record&&record!==current))return;
    localStorage.removeItem(grantName);
    void store('delete').catch(()=>{});
  }catch{/* A browser blocking storage also cannot resume a saved sign-in. */}
}

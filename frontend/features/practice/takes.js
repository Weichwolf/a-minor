// Public practice has no user account. Keep one local take per part and
// section, comparing scores inside the same IndexedDB transaction.
export function practiceTake(key,candidate){
  return new Promise((resolve,reject)=>{
    const open=indexedDB.open('a-minor-practice',1);
    open.onupgradeneeded=()=>open.result.createObjectStore('takes');
    open.onerror=()=>reject(open.error);
    open.onsuccess=()=>{
      const db=open.result,tx=db.transaction('takes',candidate?'readwrite':'readonly');
      const store=tx.objectStore('takes'),get=store.get(key);
      get.onsuccess=()=>{
        if(candidate&&candidate.grade>=(get.result?.grade??-1))store.put(candidate,key);
      };
      tx.oncomplete=()=>resolve(get.result);
      tx.onabort=()=>reject(tx.error);
      db.close();
    };
  });
}

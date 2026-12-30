export async function bounded(task,ms,errorKey){
  const controller=new AbortController();
  let timer;
  const timeout=new Promise((_,reject)=>{
    timer=setTimeout(()=>reject(Error(errorKey)),ms);
  });
  try{return await Promise.race([task(controller.signal),timeout]);}
  catch(error){controller.abort();throw error;}
  finally{clearTimeout(timer);}
}

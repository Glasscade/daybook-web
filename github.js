import {Notebook, isNote, isJournalFile, lockFile, preparePage} from './notebook.js';
import {verify, verifier} from './lock.js';

const repo='https://api.github.com/repos/Glasscade/daybook';
const changed='The journal changed on another device. Refresh and check the latest page before saving again.';
function problem(status,message){return Object.assign(Error(message),{status});}
async function request(token,path='',method='GET',data){
  const headers={Authorization:'Bearer '+token,Accept:'application/vnd.github+json'};
  if(data)headers['Content-Type']='application/json';
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),30000);
  try{
    const response=await fetch(repo+path,{method,headers,body:JSON.stringify(data),
      signal:controller.signal,cache:'no-store',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer'});
    if(response.ok)return await response.json();
    const status=response.status;
    if(status===401||status===404)throw problem(status,'Check the GitHub token, its expiry date and access to the private daybook repository.');
    if(status===403||status===429)throw problem(status,'GitHub refused access. Check Contents read and write permission, or wait if you reached a rate limit.');
    if(status===409||status===422)throw problem(409,changed);
    throw problem(status,'GitHub did not confirm this request. Refresh to check your journal.');
  }catch(e){
    if(e.status)throw e;
    throw Error('Cannot reach GitHub. Check your connection and refresh before retrying.');
  }finally{clearTimeout(timer);}
}

async function readBlob(get,sha){
  const blob=await get('/git/blobs/'+sha);
  if(blob.encoding!=='base64'||blob.sha!==sha)throw problem(409,'Incomplete GitHub file. Please refresh.');
  const bytes=Uint8Array.from(atob(blob.content),c=>c.charCodeAt(0));
  return new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);
}

// Each mutation starts with a copy of the last snapshot. Only publish it to
// the UI after the branch advances. A competing commit cannot be overwritten.
export async function connect(token,password,{now,onRevoke=()=>{},trustedLock}={}){
  if(!/^github_pat_[a-zA-Z0-9_]+$/.test(token))throw Error('Use a fine-grained GitHub token for daybook.');
  const get=(...args)=>request(token,...args);
  async function checkPrivate(){
    const info=await get();
    if(info.private!==true||info.full_name?.toLowerCase()!=='glasscade/daybook')
      throw problem(403,'Daybook requires the original private repository.');
  }
  let head,tree,files=new Map(),cache=new Map(),lockText,lockId,closed=false;
  async function refresh(unlock){
    const {object}=await get('/git/ref/heads/journal');
    if(object.sha===head&&head)return;
    const commit=await get('/git/commits/'+object.sha);
    const listing=await get('/git/trees/'+commit.tree.sha+'?recursive=1');
    if(listing.truncated||!listing.sha)throw problem(409,'GitHub returned an incomplete journal. Try again later.');
    const blobs=listing.tree.filter(f=>f.type==='blob'&&f.mode==='100644');
    const lock=blobs.find(f=>f.path===lockFile);
    if(!lock)throw problem(403,'Missing private Daybook lock.');
    const nextLock=await readBlob(get,lock.sha);
    if(!head){
      if(unlock!==undefined)await verify(unlock,JSON.parse(nextLock));
      else if(!trustedLock||trustedLock!==lock.sha)throw problem(401,'The journal lock changed. Enter your password again.');
    }else if(lockText!==nextLock){
      closed=true;
      onRevoke();
      throw problem(401,'Password changed. Please unlock again.');
    }
    const next=new Map(),nextCache=new Map();
    const queue=blobs.filter(f=>isJournalFile(f.path));
    async function worker(){
      while(queue.length){
        const {path,sha}=queue.shift();
        const text=cache.get(sha)??await readBlob(get,sha);
        if(isNote(path))await preparePage(text);
        next.set(path,text);
        nextCache.set(sha,text);
      }
    }
    await Promise.all(Array.from({length:4},worker));
    head=object.sha;tree=listing.sha;files=next;cache=nextCache;lockText=nextLock;lockId=lock.sha;
  }
  await checkPrivate();
  await refresh(password);
  password=null;
  async function publish(entries){
    if(!entries.length)return;
    await checkPrivate();
    const next=await get('/git/trees','POST',{base_tree:tree,
      tree:entries.map(([path,content])=>({path,mode:'100644',type:'blob',
        ...(content===null?{sha:null}:{content})}))});
    const commit=await get('/git/commits','POST',{message:'Update Daybook journal',tree:next.sha,parents:[head]});
    if(closed)throw problem(401,'Unlock Daybook again.');
    await get('/git/refs/heads/journal','PATCH',{sha:commit.sha,force:false});
    tree=next.sha;head=commit.sha;
  }
  async function run(route,body){
    if(closed)throw problem(401,'Unlock Daybook again.');
    const [name,query]=route.split('?');
    const params=new URLSearchParams(query);
    const date=params.get('date');
    if(name==='search')return new Notebook(files,now).search(params.get('q'));
    if(name==='tracker')return new Notebook(files,now).tracker(date);
    if(name==='fileInfo')return new Notebook(files,now).fileInfo(date);
    // Edits must be based on exactly what was shown. Keeping the original HEAD
    // as parent lets GitHub reject a stale edit even across several files.
    if(name==='state')await refresh();
    else if(!['review','settings','habit','edit','deleteFile'].includes(name)||!body)throw problem(400,'Invalid journal action.');
    const draft=new Notebook(files,now);
    if(body)draft[name](body);
    const result=draft.state(name==='review'?'':body?.date||date);
    const edits=[...draft.files].filter(([path,text])=>isJournalFile(path)&&files.get(path)!==text);
    if(name==='deleteFile'){
      for(const path of files.keys())if(isNote(path)&&!draft.files.has(path))edits.push([path,null]);
    }
    await publish(edits);
    files=draft.files;
    return {...result,local:false,urls:[],folder:''};
  }
  let tail=Promise.resolve();
  function serial(fn){
    const job=tail.then(fn);
    tail=job.catch(()=>{});
    return job;
  }
  return {
    lockId,
    api:(route,body)=>serial(()=>run(route,body)),
    markdown:date=>files.get('bujo-'+date+'.md'),
    changePassword:(current,next)=>serial(async()=>{
      await verify(current,JSON.parse(lockText));
      const text=JSON.stringify(await verifier(next))+'\n';
      await publish([[lockFile,text]]);
      lockText=text;
    }),
    close(){closed=true;files.clear();cache.clear();}
  };
}

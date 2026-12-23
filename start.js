import {connect} from './github.js';
import {seal,unseal} from './lock.js';
import {grantName,remember,restore,revoke,validAt,lifetime} from './device.js';
import {installControl} from './install.js';

const $=id=>document.getElementById(id);
const key='daybook-web.connection.v1';
const button=$('open-book');
let saved,session,hiddenAt=0,locking=false,changing=false;
let grant,expiryTimer;
function checkExpiry(){
  if(!grant)return true;
  let active=false;
  try{active=localStorage.getItem(grantName)===grant.record&&localStorage.getItem(key)===saved;}catch{}
  if(!validAt(grant)||!active){
    lock();
    return false;
  }
  clearTimeout(expiryTimer);
  // A single 30-day timeout would exceed the browser's signed 32-bit limit.
  expiryTimer=setTimeout(checkExpiry,Math.min(3600000,grant.issued+lifetime-Date.now()));
  return true;
}
function endTrust(){
  clearTimeout(expiryTimer);
  revoke(grant?.record);
  grant=null;
}
function updateChoice(){
  $('trust').disabled=!saved&&!$('remember').checked;
  if($('trust').disabled)$('trust').checked=false;
  $('trust-hint').hidden=!$('trust').checked;
}
$('remember').onchange=$('trust').onchange=updateChoice;
window.addEventListener('storage',e=>{
  if(grant&&(e.key===null||e.key===grantName||e.key===key))checkExpiry();
});
function error(text){
  $('error').hidden=!text;
  $('error').textContent=text;
}
async function setup(){
  $('loading').hidden=true;
  if(!window.isSecureContext||!crypto.subtle||window.top!==window.self){
    button.disabled=true;
    error('Open Daybook directly over HTTPS.');
    return;
  }
  try{saved=localStorage.getItem(key);}catch{$('remember').checked=false;$('remember').disabled=true;}
  $('pair').hidden=$('remember-label').hidden=!!saved;
  $('token').required=!saved;
  $('forget').hidden=!saved;
  let supported=false;
  try{supported=!!window.indexedDB;}catch{}
  $('trust-label').hidden=!supported||$('remember').disabled;
  updateChoice();
  if(saved){
    button.disabled=true;
    $('forget').disabled=true;
    button.textContent='Opening…';
    try{
      const restored=await restore(saved);
      if(restored){
        const {token,lockId,issued,record}=restored;
        grant={issued,record};
        session=await connect(token,undefined,{onRevoke:lock,trustedLock:lockId});
        if(checkExpiry())await openBook(token);
        return;
      }
    }catch(e){
      session?.close();
      if(e.status===401||e.status===403||e.status===404)endTrust();
      else grant=null;
      error(e.message);
    }
    $('forget').disabled=false;
    button.textContent='Unlock journal';
  }
  button.disabled=false;
}
$('forget').onclick=()=>{
  if(!confirm('Remove the saved connection from this device? You will need a GitHub token to reconnect.'))return;
  endTrust();
  localStorage.removeItem(key);
  $('pass').value='';
  error('');
  setup();
};
function lock(){
  if(locking)return;
  locking=true;
  document.body.classList.add('masked');
  endTrust();
  session?.close();
  $('dialog').close();
  document.title='Daybook';
  $('book').replaceChildren();
  location.reload();
}
function layout(){
  const narrow=matchMedia('(max-width:940px)');
  const week=document.createElement('button');
  week.id='quick-tracker';week.textContent='Tracker';
  week.onclick=()=>$('tracker').click();
  $('habit-add').before(week);
  function move(){
    week.hidden=!narrow.matches;
    if(narrow.matches)$('log').after($('habits'));
    else $('calendar').after($('habits'));
  }
  move();narrow.addEventListener('change',move);
  $('lock').onclick=()=>{
    if(!changing&&!$('book').hasAttribute('aria-busy'))lock();
  };
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden){
      hiddenAt=Date.now();
      document.body.classList.add('masked');
    }else if(!grant&&hiddenAt&&Date.now()-hiddenAt>=60000)lock();
    else if(checkExpiry())document.body.classList.remove('masked');
  });
  window.addEventListener('pagehide',()=>document.body.classList.add('masked'));
  window.addEventListener('pageshow',e=>{if(e.persisted)location.reload();});
  window.addEventListener('focus',checkExpiry);
}
function download(date){
  const file=session.markdown(date);
  if(file===undefined)return;
  const link=document.createElement('a');
  link.href=URL.createObjectURL(new Blob([file],{type:'text/markdown;charset=utf-8'}));
  link.download='bujo-'+date+'.md';link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),60000);
}
function settings(content,token){
  content.append($('private-settings').content.cloneNode(true));
  installControl(content);
  const trustStatus=$('trust-status');
  trustStatus.textContent=grant?'Remembered until '+new Date(grant.issued+lifetime).toLocaleString()+'. Lock now to end this sign-in.':'Lock and sign in again to remember this device for 30 days.';
  const form=$('change-form'),status=$('lock-status');
  $('lock-now').onclick=()=>{if(!changing)lock();};
  $('change-lock').onclick=()=>{form.hidden=!form.hidden;if(!form.hidden)$('old-pass').focus();};
  form.onsubmit=async e=>{
    e.preventDefault();
    if(changing)return;
    const old=$('old-pass').value,next=$('next-pass').value;
    if(next!==$('confirm-pass').value){status.textContent='The new passwords do not match.';return;}
    if(old===next){status.textContent='Choose a different password.';return;}
    changing=true;status.textContent='Changing password…';
    try{
      const replacement=saved?await seal(next,token):null;
      await session.changePassword(old,next);
      endTrust();
      trustStatus.textContent='Remembered sign-in is off.';
      form.reset();form.hidden=true;
      status.textContent='Password updated.';
      if(replacement){
        try{localStorage.setItem(key,replacement);saved=replacement;}
        catch{localStorage.removeItem(key);saved=null;status.textContent='Password updated. Reconnect this device next time.';}
      }
    }catch(e){status.textContent=e.message;}
    finally{changing=false;}
  };
}
async function openBook(token){
  $('pass').value='';$('token').value='';
  window.daybookCloud={api:async(...args)=>{
    if(!checkExpiry())throw Error('Sign in again.');
    try{return await session.api(...args);}
    catch(e){if(grant&&(e.status===401||e.status===404))lock();throw e;}
  },download,settings:content=>settings(content,token)};
  layout();
  await import('./app.js');
  $('gate').remove();
  $('book').hidden=false;
}
$('unlock').onsubmit=async e=>{
  e.preventDefault();
  if(button.disabled)return;
  button.disabled=true;$('forget').disabled=true;button.textContent='Opening…';error('');
  try{
    const password=$('pass').value;
    const token=saved?await unseal(password,saved):$('token').value.trim();
    const saveToken=!saved&&$('remember').checked;
    const trust=$('trust').checked&&!$('trust').disabled;
    session=await connect(token,password,{onRevoke:lock});
    if(saveToken){
      const encrypted=await seal(password,token);
      try{localStorage.setItem(key,encrypted);saved=encrypted;}
      catch{throw Error('Could not remember the token. Untick the box and try again.');}
    }
    endTrust();
    if(trust&&saved){
      try{grant=await remember(token,session.lockId,saved);}
      catch{
        $('trust').checked=false;updateChoice();
        $('pair').hidden=$('remember-label').hidden=true;
        $('token').required=false;$('token').value='';$('forget').hidden=false;
        throw Error('Device storage is unavailable. Enter your password again to continue without the 30-day option.');
      }
    }
    await openBook(token);
  }catch(e){
    session?.close();
    if(grant)endTrust();
    $('pass').value='';
    error(e.message);
    button.textContent='Unlock journal';button.disabled=false;$('forget').disabled=false;
  }
};
installControl($('install'));
setup();

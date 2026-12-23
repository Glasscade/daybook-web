import {connect} from './github.js';
import {seal,unseal} from './lock.js';

const $=id=>document.getElementById(id);
const key='daybook-web.connection.v1';
const button=$('open-book');
let saved,session,hiddenAt=0,locking=false,changing=false;
function error(text){
  $('error').hidden=!text;
  $('error').textContent=text;
}
function setup(){
  $('loading').hidden=true;
  if(!window.isSecureContext||!crypto.subtle||window.top!==window.self){
    button.disabled=true;
    error('Open Daybook directly in Safari over HTTPS.');
    return;
  }
  try{saved=localStorage.getItem(key);}catch{$('remember').checked=false;$('remember').disabled=true;}
  $('pair').hidden=$('remember-label').hidden=!!saved;
  $('token').required=!saved;
  $('forget').hidden=!saved;
  if(navigator.standalone)$('install').hidden=true;
  button.disabled=false;
}
$('forget').onclick=()=>{
  if(!confirm('Remove the saved connection from this device? You will need a GitHub token to reconnect.'))return;
  localStorage.removeItem(key);
  $('pass').value='';
  error('');
  setup();
};
function lock(){
  if(locking)return;
  locking=true;
  document.body.classList.add('masked');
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
    }else if(hiddenAt&&Date.now()-hiddenAt>=60000)lock();
    else document.body.classList.remove('masked');
  });
  window.addEventListener('pagehide',()=>document.body.classList.add('masked'));
  window.addEventListener('pageshow',e=>{if(e.persisted)lock();});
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
$('unlock').onsubmit=async e=>{
  e.preventDefault();
  if(button.disabled)return;
  button.disabled=true;button.textContent='Opening…';error('');
  try{
    const password=$('pass').value;
    const token=saved?await unseal(password,saved):$('token').value.trim();
    const remember=!saved&&$('remember').checked;
    session=await connect(token,password,{onRevoke:lock});
    if(remember){
      const encrypted=await seal(password,token);
      try{localStorage.setItem(key,encrypted);saved=encrypted;}
      catch{throw Error('Could not remember the token. Untick the box and try again.');}
    }
    $('pass').value='';$('token').value='';
    window.daybookCloud={api:session.api,download,settings:content=>settings(content,token)};
    layout();
    await import('./app.js');
    $('gate').remove();
    $('book').hidden=false;
  }catch(e){
    session?.close();
    $('pass').value='';
    error(e.message);
    button.textContent='Unlock journal';button.disabled=false;
  }
};
setup();

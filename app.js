'use strict';
const $=id=>document.getElementById(id);
const shapes={
 tracker:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18M7 14l1.5 1.5 3-3M15 15h2"/>',
 panel:'<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M10 4v16"/>',
 left:'<path d="m15 6-6 6 6 6"/>',right:'<path d="m9 6 6 6-6 6"/>',
 settings:'<path d="M10 2h4l.7 2.5 2 .9 2.5-1.1 2.1 3.6-2 1.9v4.3l2 2-2.1 3.6-2.5-1.1-2 .9L14 22h-4l-.7-2.5-2-.9-2.5 1.1-2.1-3.6 2-2V9.8l-2-1.9 2.1-3.6 2.5 1.1 2-.9Z"/><circle cx="12" cy="12" r="3.3"/>',
 bookmarks:'<path d="M6 5.5h11V22l-5.5-4L6 22zM10 2h10v15"/>',
 bookmark:'<path d="M5.5 3.5h13V21L12 16.5 5.5 21z"/>',
 flag:'<path d="M5 21V4c5-5 9 4 15-1v11c-6 5-10-4-15 1"/>',
 calendar:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18M8 15h2"/>',
 search:'<circle cx="10.5" cy="10.5" r="7.3"/><path d="m16 16 5 5"/>',
 expand:'<path d="M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5"/>',
 less:'<path d="M9 4v5H4m16 0h-5V4m0 16v-5h5M4 15h5v5"/>',
 minus:'<path d="M5 12h14"/>',plus:'<path d="M4 12h16M12 4v16"/>',
 window:'<rect x="5" y="5" width="14" height="14" rx="1"/>',
 close:'<path d="m6 6 12 12M6 18 18 6"/>',
 more:'<circle cx="5" cy="12" r=".9"/><circle cx="12" cy="12" r=".9"/><circle cx="19" cy="12" r=".9"/>',
 file:'<path d="M14 2H5v20h14V7ZM14 2v6h5M8.5 12h7m-7 4h5"/>',
 check:'<path d="m4 12 5 5 11-11"/>',
 edit:'<path d="m4 16 12-12a2.9 2.9 0 0 1 4 4L8 20l-5 1zm10-10 4 4"/>',
 trash:'<path d="M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7"/>',
 up:'<path d="m6 15 6-6 6 6"/>',down:'<path d="m6 9 6 6 6-6"/>'
};
const icon=name=>'<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">'+shapes[name]+'</svg>';
function label(btn,text){btn.title=text;btn.setAttribute('aria-label',text);}
for(const el of document.querySelectorAll('[data-icon]')){
  el.innerHTML=icon(el.dataset.icon);
  if(el.title) label(el,el.title);
}
const element=(tag,cls,text)=>{
  const e=document.createElement(tag);
  if(cls)e.className=cls;
  if(text!==undefined)e.textContent=text;
  return e;
};
function button(cls,title,symbol,click) {
  const el=element('button',cls);
  el.type='button';label(el,title);
  if(symbol)el.innerHTML=icon(symbol);
  el.onclick=click;
  return el;
}
const statuses={' ':['open','Open'],x:['complete','Complete'],'-':['cancelled','Cancelled'],'>':['delayed','Delayed']};
const normal=s=>({'✓':'x','X':'x','→':'>','–':'-','—':'-'})[s]||s;
const mark=s=>element('i','mark '+statuses[s][0]);
const format=(iso,options)=>new Date(iso+'T12:00:00Z').toLocaleDateString('en-GB',{timeZone:'UTC',...options});
const friendly=iso=>format(iso,{day:'numeric',month:'long',year:'numeric'});
const short=iso=>format(iso,{day:'numeric',month:'short'});
const shifted=(iso,n)=>new Date(Date.parse(iso+'T12:00:00Z')+86400000*n).toISOString().slice(0,10);
function monthAfter(iso,n){
  const d=new Date(iso+'T12:00:00Z');d.setUTCMonth(d.getUTCMonth()+n,1);return d.toISOString().slice(0,10);
}
const dialog=$('dialog'),content=$('dialog-body'),menu=$('menu'),desktop=window.daybook;
const cloud=window.daybookCloud;
const small=matchMedia('(max-width:940px)');
const newTitle=$('new-title'),newNote=$('new-note'),buttons=document.querySelector('.composer .form-buttons');
let state,month,view=0,busy=false,timer,toastTimer,menuAnchor,skipReview='',offline=false;
const drafts=new Map();
function message(text,action,handler,delay=3800) {
  if(dialog.open) {
    content.querySelector('.alert')?.remove();
    const warn=element('p','alert',text);warn.role='alert';content.append(warn);
    if(action)warn.append(' ',button('secondary',action,null,()=>{dialog.close();handler();}));
    if(action)warn.querySelector('button').textContent=action;
    warn.scrollIntoView({block:'nearest'});return;
  }
  clearTimeout(toastTimer);
  const t=$('toast');t.textContent=text;t.hidden=false;
  if(action) {
    const btn=element('button','',action);btn.onclick=()=>{t.hidden=true;handler();};t.append(btn);
  }
  toastTimer=setTimeout(()=>t.hidden=true,delay);
}
async function api(route,body) {
  if(cloud)return cloud.api(route,body);
  const response=await fetch('/api/'+route,body===undefined?{cache:'no-store'}:
    {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  const data=await response.json();
  if(!response.ok)throw Object.assign(new Error(data.error||'Request failed.'),{status:response.status});
  return data;
}
function saved(text,error=false) {
  $('saved').classList.toggle('error',error);
  $('saved').innerHTML=text==='Saved'?icon('check'):'';
  $('saved').append(text);
}
function fail(e){
  const network=!e.status;
  offline=network;
  saved(network?'Disconnected':'Check changes',true);
  message(network&&!cloud?'Cannot reach Daybook. Check that the local server is running.':e.message,'Refresh',()=>load(state?.date),10000);
  if(network)schedule(5000);
}
function schedule(ms){
  clearTimeout(timer);
  if(cloud&&document.hidden)return;
  const interval=cloud?60000:20000;
  timer=setTimeout(()=>load(state?.date,true),ms??Math.max(350,Math.min(interval,(state?.untilNext||interval)+180)));
}
async function load(date,quiet=false) {
  if(busy){schedule(900);return;}
  const id=++view;
  try{
    let data=await api('state'+(date?'?date='+date:''));
    if(id!==view)return;
    if(quiet && state && state.today!==data.today && state.date===state.today && !dialog.open&&!menuAnchor){
      data=await api('state');
      if(id!==view)return;
    }
    if(quiet && dialog.open && data.date===state?.date && data.rev!==state?.rev){schedule(3000);return;}
    render(data,!quiet);
    if(!quiet)$('paper').scrollTop=0;
  }catch(e){if(id===view)fail(e);}
}
async function write(route,changes,after){
  if(busy||!state)return;
  busy=true;view++;saved('Saving…');
  $('book').setAttribute('aria-busy','true');
  const body={date:state.date,rev:state.rev,metaRev:state.metaRev,...changes};
  try{
    let data=await api(route,body);
    if(changes.time && state.today!==data.today && state.date===state.today)data=await api('state');
    if(dialog.open && route!=='sharing')dialog.close();
    render(data,false);
    if(after)after(data);
  }catch(e){fail(e);}finally{busy=false;$('book').removeAttribute('aria-busy');}
}
function edit(item,action,changes={},after) {
  return write('edit',{id:item?.id,action,...changes},after);
}
function showSide(open){
  if(small.matches) {
    document.body.classList.toggle('show-side',open);
    $('paper').inert=open;
  } else {
    document.body.classList.toggle('folded',!open);
    try{localStorage.setItem('folded',open?'no':'yes');}catch{}
  }
}
try {if(localStorage.getItem('folded')==='yes')document.body.classList.add('folded');}catch{}
small.addEventListener('change',()=>{document.body.classList.remove('show-side');$('paper').inert=false;});
$('fold').onclick=$('shade').onclick=()=>showSide(false);
$('unfold').onclick=()=>showSide(true);
function go(date) {
  if(small.matches)showSide(false);
  if(dialog.open)dialog.close();
  closeMenu();load(date);
}
function calendar(){
  if(menuAnchor&&$('days').contains(menuAnchor))closeMenu();
  $('month').textContent=format(month,{month:'long',year:'numeric'});
  const start=shifted(month,-((new Date(month+'T12:00:00Z').getUTCDay()+6)%7));
  const end=monthAfter(month,1);
  const days=$('days');days.replaceChildren();
  const pages=new Set(state.dates);
  const due=new Set(state.deadlines.map(d=>d.date));
  for(let i=0;i<42;i++) {
    const date=shifted(start,i);
    if(date>=end && i%7===0 && i>=35)break;
    const b=button('',friendly(date),null,()=>go(date));
    if(pages.has(date)){
      b.setAttribute('aria-haspopup','menu');
      b.oncontextmenu=e=>{e.preventDefault();fileMenu(b,date);};
    }
    b.textContent=Number(date.slice(-2));
    if(!date.startsWith(month.slice(0,7)))b.classList.add('other');
    if(date===state.date){b.classList.add('selected');b.setAttribute('aria-pressed','true');}
    if(date===state.today){b.classList.add('today');b.setAttribute('aria-current','date');}
    if(due.has(date))label(b,friendly(date)+', open deadline');
    if(date!==state.date){
      if(due.has(date))b.classList.add('has-deadline');
      else if(pages.has(date))b.classList.add('has-page');
    }
    days.append(b);
  }
}
let deadlinePage=0,showOverdue=false;
const pageSize=3;
function renderDeadlines(){
  const upcoming=state.deadlines.filter(d=>d.date>=state.today);
  const overdue=state.deadlines.filter(d=>d.date<state.today).reverse();
  if(!overdue.length)showOverdue=false;
  else if(!upcoming.length)showOverdue=true;
  const rows=showOverdue?overdue:upcoming;
  const count=Math.ceil(rows.length/pageSize);
  deadlinePage=Math.max(0,Math.min(deadlinePage,count-1));
  $('deadlines-heading').textContent=showOverdue?'Overdue':'Deadlines';
  $('deadline-empty').hidden=!!rows.length;
  const list=$('deadline-list');
  list.classList.toggle('paged',count>1);
  list.replaceChildren();
  const start=deadlinePage*pageSize;
  for(const {title,date} of rows.slice(start,start+pageSize)){
    const li=element('li');
    // ISO date-only values use UTC midnight, including across clock changes.
    const days=(Date.parse(date)-Date.parse(state.today))/86400000;
    const when=days===0?'Today':Math.abs(days)+(Math.abs(days)===1?' Day':' Days')+(days<0?' Overdue':' Away');
    const b=button('deadline-row',title+', '+when+', due '+friendly(date),null,()=>go(date));
    const time=element('time',days<3?'urgent':days>30?'distant':'',when);
    time.dateTime=date;
    b.append(element('span','',title),time);
    li.append(b);list.append(li);
  }
  $('deadline-pages').hidden=count<=1;
  $('deadline-prev').disabled=deadlinePage===0;
  $('deadline-next').disabled=deadlinePage>=count-1;
  $('deadline-count').textContent=(deadlinePage+1)+' / '+count;
  $('deadline-switch').hidden=!upcoming.length||!overdue.length;
  $('deadline-switch').textContent=showOverdue?'Upcoming':overdue.length+' overdue';
}
$('deadline-prev').onclick=()=>{deadlinePage--;renderDeadlines();};
$('deadline-next').onclick=()=>{deadlinePage++;renderDeadlines();};
let swipeStart;
$('deadline-list').onpointerdown=e=>{if(e.isPrimary&&e.pointerType==='touch')swipeStart=e;};
$('deadline-list').onpointercancel=()=>{swipeStart=null;};
$('deadline-list').onpointerup=e=>{
  if(!swipeStart||e.pointerId!==swipeStart.pointerId)return;
  const dx=e.clientX-swipeStart.clientX,dy=e.clientY-swipeStart.clientY;
  swipeStart=null;
  if(Math.abs(dx)>Math.max(40,2*Math.abs(dy)))$(dx<0?'deadline-next':'deadline-prev').click();
};
$('deadline-switch').onclick=()=>{showOverdue=!showOverdue;deadlinePage=0;renderDeadlines();};
$('deadline-add').onclick=()=>{
  if(!state)return;
  popup('deadline','Add a deadline',
    '<form id="deadline-form" autocomplete="off"><label for="deadline-title">Task</label>'+
    '<input id="deadline-title" maxlength="2000" required placeholder="What’s due?">'+
    '<label for="deadline-date">Due date</label><input id="deadline-date" type="date" required>'+
    '<label for="deadline-note">Note (optional)</label><textarea id="deadline-note" maxlength="20000" rows="2"></textarea>'+
    '<div class="form-buttons"><button type="button" data-dismiss>Cancel</button><button class="primary">Add deadline</button></div></form>');
  const date=$('deadline-date');
  date.min=state.today;
  date.value=state.date>=state.today?state.date:state.today;
  $('deadline-title').focus();
  $('deadline-form').onsubmit=e=>{
    e.preventDefault();
    const due=date.value,title=$('deadline-title').value.trim(),note=$('deadline-note').value;
    if(!title)return $('deadline-title').focus();
    edit(null,'addDeadline',{title,note,due},()=>message('Deadline added for '+friendly(due)+'.','Open',()=>go(due)));
  };
};
$('back-month').onclick=()=>{if(month){month=monthAfter(month,-1);calendar();}};
$('next-month').onclick=()=>{if(month){month=monthAfter(month,1);calendar();}};
$('back-day').onclick=()=>state&&go(shifted(state.date,-1));
$('next-day').onclick=()=>state&&go(shifted(state.date,1));
$('today').onclick=()=>go('');
$('ribbon').onclick=()=>state&&write('settings',{bookmark:state.date},d=>message(d.prefs.bookmarks.includes(d.date)?'Page bookmarked.':'Bookmark removed.'));
$('download').onclick=()=>{
  if(!state?.items.length && !state?.dates.includes(state?.date))return;
  if(cloud)return cloud.download(state.date);
  const anchor=element('a');anchor.href='/api/download?date='+state.date;anchor.download='bujo-'+state.date+'.md';anchor.click();
};
function render(data,force) {
  const moved=state?.date!==data.date;
  const changed=moved || state?.rev!==data.rev || state.dates.includes(data.date)!==data.dates.includes(data.date);
  const habitsChanged=moved || state?.today!==data.today || state?.hasSchedule!==data.hasSchedule ||
    JSON.stringify(state?.habits)!==JSON.stringify(data.habits);
  const finished=!moved && state?.today===data.today && state.habits.some(h=>h.status!=='x') &&
    data.habits.length===state.habits.length && data.habits.every(h=>h.status==='x');
  const reviewChanged=data.today!==state?.today;
  if(moved && state) drafts.set(state.date,[newTitle.value,newNote.value,!newNote.hidden]);
  const deadlinesChanged=reviewChanged||JSON.stringify(state?.deadlines)!==JSON.stringify(data.deadlines);
  const redrawCalendar=force||moved||deadlinesChanged||String(state?.dates)!==String(data.dates);
  if(changed)closeMenu();
  state=data;offline=false;
  if(moved||force)month=monthAfter(data.date,0);
  if(redrawCalendar)calendar();
  if(deadlinesChanged){deadlinePage=0;showOverdue=false;renderDeadlines();}
  if(moved){
    $('weekday').textContent=format(data.date,{weekday:'long'});
    $('date').textContent=friendly(data.date);
    document.title='Daybook · '+friendly(data.date);
    newTitle.disabled=false;
    const [text,note,show]=drafts.get(data.date)||['','',false];
    newTitle.value=text;newNote.value=note;newNote.hidden=!show;composer();
  }
  if(changed){
    const tasks=$('tasks');tasks.replaceChildren();
    data.items.forEach((item,i)=>tasks.append(taskRow(item,i)));
    const done=data.items.filter(t=>t.status==='x').length;
    $('progress').textContent=data.items.length?done+' of '+data.items.length+' complete':'';
    $('progress').classList.toggle('all-done',done>0&&done===data.items.length);
    $('download').querySelector('span').textContent='bujo-'+data.date+'.md';
    $('download').disabled=!data.dates.includes(data.date);
    $('download').title=$('download').disabled?'Add a task or habit to create this page':'Download this Markdown page';
  }
  if(habitsChanged)renderHabits(finished);
  const bookmarked=data.prefs.bookmarks.includes(data.date);
  $('ribbon').setAttribute('aria-pressed',String(bookmarked));
  label($('ribbon'),bookmarked?'Remove bookmark':'Bookmark this page');
  const review=reviewSummary(data);
  $('pending').hidden=!review||data.date!==data.today;
  $('pending').textContent='Review '+review;
  saved(data.dates.includes(data.date)?'Saved':'');
  schedule();
  if(review && data.today!==skipReview && !dialog.open && !menuAnchor && (reviewChanged||data.date===data.today) && document.visibilityState!=='hidden')openReview();
}
function reviewSummary({pending,habitReview}) {
  const tasks=pending.length, habits=habitReview.length;
  return [tasks && tasks+' unfinished '+(tasks===1?'task':'tasks'),
          habits && habits+' unchecked '+(habits===1?'habit':'habits')].filter(Boolean).join(' and ');
}
function streakNumber(streak) {
  const n=element('small','streak',String(streak));
  // Make the first few days visible and keep a gradual change on long runs.
  n.style.opacity=String(.42+.56*streak/(streak+21));
  n.title=streak+' day'+(streak===1?'':'s')+' in a row';
  n.setAttribute('aria-label',n.title);
  return n;
}
function renderHabits(animate) {
  const {habits,today,date}=state;
  const current=today===date, future=date>today;
  const editable=current||date===shifted(today,-1);
  const count=habits.filter(h=>h.status==='x').length;
  const list=$('habit-list'),cover=$('habit-cover'),page=$('habit-page'),book=$('habit-book');
  const wasFocused=book.contains(document.activeElement);
  const complete=habits.length>0 && count===habits.length;
  $('habit-count').textContent=habits.length?(future?'Upcoming':count+' / '+habits.length):'';
  $('habit-count').title=count+' of '+habits.length+' complete';
  const first=current&&!habits.length&&!state.hasSchedule;
  $('habit-add').hidden=!current||first;
  $('first-habit').hidden=!first;
  $('habit-empty').hidden=first||!!habits.length;
  $('habit-empty').textContent=current?'No habits due today.':'No habits due this day.';
  list.replaceChildren();
  habits.forEach((h,i)=>{
    const done=h.status==='x';
    const row=element('li',done?'done':'');
    const action=editable?(done?'Reopen ':'Complete '):done?'Completed ':future?'Scheduled ':'Missed ';
    const check=button('habit-toggle',action+h.title,null,ev=>{
      const keyboard=!ev.detail;
      write('habit',{action:'status',id:h.id,status:done?' ':'x'},()=>{
        if(keyboard && cover.hidden)list.children[i]?.firstElementChild.focus({preventScroll:true});
      });
    });
    check.disabled=!editable;
    check.setAttribute('aria-pressed',String(done));
    const box=element('i','habit-check');
    if(done)box.innerHTML=icon('check');
    check.append(box,element('span','habit-name',h.title));
    if(!future) {
      const n=streakNumber(h.streak);
      check.setAttribute('aria-label',check.title+', '+n.title);
      check.append(n);
    }
    row.append(check);list.append(row);
  });
  function showChecklist() {
    book.classList.remove('shut','closing');
    book.style.removeProperty('--closed-size');
    cover.hidden=true;
    page.inert=false;
    page.removeAttribute('aria-hidden');
  }
  showChecklist();
  if(complete) {
    const size=page.offsetHeight;
    book.style.setProperty('--closed-size',Math.max(86,Math.min(152,size))+'px');
    book.style.setProperty('--open-size',size+'px');
    cover.hidden=false;
    book.classList.add('shut');
    if(animate)book.classList.add('closing');
    if(wasFocused)cover.focus({preventScroll:true});
    page.inert=true;
    page.setAttribute('aria-hidden','true');
    cover.onclick=()=>{
      showChecklist();
      list.querySelector('button:enabled')?.focus({preventScroll:true});
    };
  }
}
$('habit-add').onclick=$('first-habit').onclick=()=>habitEditor();
$('habit-book').onanimationend=e=>{
  if(e.animationName==='settle-ribbon')$('habit-book').classList.remove('closing');
};
$('tracker').onclick=()=>{if(state)openTracker(state.date);};
const weekdays=['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'];
function repeatLabel(days) {
  if(days.length===7)return 'Every day';
  if(days.join()==='1,2,3,4,5')return 'Weekdays';
  if(days.join()==='6,7')return 'Weekends';
  return days.map(d=>weekdays[d-1].slice(0,3)).join(', ');
}
function habitEditor(habit,tracker) {
  const editing=!!habit;
  const day=tracker?.today||state.today;
  const target={date:day,rev:tracker?.rev||state.rev,metaRev:tracker?.metaRev||state.metaRev};
  popup('habit',editing?'Edit habit':'Add a habit',
    '<form id="habit-form" autocomplete="off"><label for="habit-title">Habit name</label>'+
    '<input id="habit-title" required maxlength="160" placeholder="Read for ten minutes">'+
    '<fieldset class="repeat"><legend>Repeat on</legend><div id="repeat-days"></div>'+
    '<div id="repeat-presets"></div></fieldset>'+
    '<p class="caption" id="habit-info" aria-live="polite"></p><div class="form-buttons"><button type="button" id="habit-cancel">Cancel</button>'+
    '<button class="primary" id="habit-submit"></button></div></form>');
  const input=$('habit-title');
  input.value=habit?.title||'';
  const selected=new Set(habit?.days||[1,2,3,4,5,6,7]);
  function refreshDays(){
    const days=[...selected].sort();
    for(const b of $('repeat-days').children)b.setAttribute('aria-pressed',String(selected.has(Number(b.value))));
    $('habit-submit').disabled=!input.value.trim()||!days.length;
    let info='Choose at least one day.';
    if(days.length){
      const first=Array.from({length:7},(_,i)=>shifted(day,i))
        .find(date=>selected.has(new Date(date+'T12:00:00Z').getUTCDay()||7));
      info=habit?.paused?'This habit stays inactive until you resume it.':
        (first===day?'On today’s list.':'Next on '+format(first,{weekday:'long',day:'numeric',month:'short'})+'.')+
        ' Days off keep your streak intact.';
    }
    $('habit-info').textContent=info;
  }
  weekdays.forEach((name,i)=>{
    const d=i+1;
    const b=button('',name,null,()=>{
      if(selected.has(d))selected.delete(d);else selected.add(d);
      refreshDays();
    });
    b.value=d;b.textContent=name.slice(0,3);$('repeat-days').append(b);
  });
  for(const days of [[1,2,3,4,5,6,7],[1,2,3,4,5],[6,7]]){
    const b=button('',repeatLabel(days),null,()=>{
      selected.clear();days.forEach(d=>selected.add(d));refreshDays();
    });
    b.textContent=repeatLabel(days);$('repeat-presets').append(b);
  }
  $('habit-submit').textContent=editing?'Save':'Add habit';
  $('habit-cancel').onclick=()=>tracker?openTracker(day,true):dialog.close();
  input.oninput=refreshDays;
  refreshDays();
  $('habit-form').onsubmit=e=>{
    e.preventDefault();
    if(!input.value.trim()||!selected.size)return;
    const days=[...selected].sort();
    const info=$('habit-info').textContent;
    write('habit',{...target,action:editing?'rename':'add',id:habit?.id,title:input.value,days},()=>{
      if(tracker)openTracker(day,true);
      else if(!state.habits.some(h=>h.title===input.value.trim()))message('Habit saved. '+info);
      else if(small.matches)showSide(true);
    });
  };
  input.focus();input.select();
}
function stopHabit(h,tracker) {
  popup('stop','Stop tracking?',
    '<p id="stop-title"></p><p class="caption">This removes the habit and its checkmark from today onwards. Earlier pages stay as they are.</p>'+
    '<div class="form-buttons"><button id="habit-keep">Keep habit</button><button class="primary danger" id="habit-stop">Stop tracking</button></div>');
  $('stop-title').textContent=h.title;
  $('habit-keep').onclick=()=>openTracker(tracker.today,true);
  $('habit-stop').onclick=()=>write('habit',{date:tracker.today,rev:tracker.rev,metaRev:tracker.metaRev,action:'stop',id:h.id},()=>openTracker(tracker.today,true));
}
async function openTracker(date,manage=false) {
  popup('tracker','Habit tracker',
    '<div class="tracker-tabs"><button id="weekly">Week</button><button id="manage-habits">Manage</button></div>'+
    '<div id="tracker-body" aria-live="polite"></div>');
  const body=$('tracker-body');
  $('weekly').setAttribute('aria-pressed',String(!manage));
  $('manage-habits').setAttribute('aria-pressed',String(manage));
  $('weekly').onclick=()=>openTracker(date);
  $('manage-habits').onclick=()=>openTracker(date,true);
  try {
    const data=await api('tracker?date='+date);
    if(!dialog.open||body!==$('tracker-body'))return;
    if(manage)manageHabits(body,data);
    else weekGrid(body,data,date);
  }catch(e){if(body===$('tracker-body')&&dialog.open)fail(e);}
}
function manageHabits(body,data) {
  const head=element('div','flex week-head');
  const add=button('primary','Add a habit','plus',()=>habitEditor(null,data));
  add.append('Add habit');
  head.append(element('h3','', 'Active habits'),add);
  body.append(head);
  if(!data.managed.length)body.append(element('p','caption','Add a habit and choose when it should appear.'));
  else if(data.managed.every(h=>h.paused))body.append(element('p','caption','All your habits are paused.'));
  for(const paused of [false,true]){
    const group=data.managed.filter(h=>h.paused===paused);
    if(!group.length)continue;
    if(paused)body.append(element('h3','inactive-title','Inactive habits'));
    for(const h of group) {
      const row=element('div','manage-row flex');
      const details=element('div','habit-details');
      details.append(element('span','habit-name',h.title),element('small','',repeatLabel(h.days)));
      const verb=paused?'Resume':'Pause';
      const toggle=button('habit-pause secondary',verb+' '+h.title,null,()=>{
        write('habit',{date:data.today,rev:data.rev,metaRev:data.metaRev,id:h.id,action:verb.toLowerCase()},
          ()=>openTracker(data.today,true));
      });
      toggle.textContent=verb;
      row.append(details,streakNumber(h.streak),toggle,
        button('icon','Edit name and schedule for '+h.title,'edit',()=>habitEditor(h,data)),
        button('icon danger','Stop tracking '+h.title,'minus',()=>stopHabit(h,data)));
      body.append(row);
    }
  }
  if(data.managed.length)body.append(element('p','caption','Use the pencil to change days. Pausing keeps your schedule and streak. The minus sign stops tracking permanently.'));
}
function weekGrid(body,{days,today},date) {
  const head=element('div','flex week-head');
  const jump=button('secondary','This week',null,()=>openTracker(today));jump.textContent='Today';
  head.append(element('h3','',short(days[0].date)+' – '+short(days[6].date)+' '+days[6].date.slice(0,4)),
    button('icon small','Previous week','left',()=>openTracker(shifted(date,-7))),jump,
    button('icon small','Next week','right',()=>openTracker(shifted(date,7))));
  body.append(head);
  const habits=new Map();
  const columns=days.map(d=>new Map(d.habits.map(h=>{habits.set(h.id,h.title);return [h.id,h];})));
  const table=element('table','week'),thead=table.createTHead().insertRow();
  const rows=table.createTBody();
  thead.append(element('th','','Habit'));
  for(const day of days) {
    const th=element('th',day.date===date?'selected':'');
    const b=button('', 'Open '+friendly(day.date),null,()=>{
      go(day.date);
      if(small.matches)showSide(true);
    });
    b.append(format(day.date,{weekday:'short'}),element('strong','',Number(day.date.slice(-2))));
    if(day.date===today)b.setAttribute('aria-current','date');
    th.append(b);thead.append(th);
  }
  for(const [id,title] of habits) {
    const tr=rows.insertRow(), name=element('th','',title);
    name.scope='row';tr.append(name);
    days.forEach(({date:day},i)=>{
      const h=columns[i].get(id);
      const status=!h?'Inactive':h.status==='x'?'Complete':day<today?'Missed':day===today?'Open':'Upcoming';
      const td=tr.insertCell();
      if(day===date)td.className='selected';
      const symbol=element('i','day-mark '+status.toLowerCase());
      if(status==='Complete')symbol.innerHTML=icon('check');
      td.title=(h?.title||title)+' · '+short(day)+' · '+status;
      td.setAttribute('aria-label',td.title);td.append(symbol);
    });
  }
  body.append(table);
  if(!habits.size)body.append(element('p','caption','No habits were active this week. Use Manage to add one today.'));
  else {
    const key=element('div','week-key');
    for(const text of ['Complete','Missed','Open','Upcoming','Inactive']) {
      const item=element('span','flex'),dot=element('i','day-mark '+text.toLowerCase());
      if(text==='Complete')dot.innerHTML=icon('check');
      item.append(dot,text);key.append(item);
    }
    body.append(key,element('p','caption','Select a date above to open that page. You can check off habits for today and yesterday.'));
  }
}
function setStatus(t,status,focus=false,to){
  if(!statuses[status]||status===t.status)return;
  const wasMoved=t.to && t.status==='>';
  edit(t,'status',{status,to},d=>{
    const index=d.items.findIndex(row=>row.id===t.id);
    if(focus && index>=0)$('tasks').children[index].querySelector('.status').focus();
    if(status==='>'){
      const to=d.items[index].to;
      message('Moved to '+short(to)+'.','Open',()=>go(to));
    }else if(wasMoved)message('The copy on '+short(t.to)+' is unchanged.');
  });
}
function taskRow(t,index) {
  const [cls,name]=statuses[t.status];
  const row=element('li','task '+cls);
  const b=button('status',name+' · '+t.title+' · Click to '+(t.status==='x'?'reopen':'complete')+', or type X, –, > or Space',null,
    ev=>setStatus(t,t.status==='x'?' ':'x',ev.detail===0));
  b.append(mark(t.status));
  b.onkeydown=e=>{
    if(e.altKey||e.ctrlKey||e.metaKey)return;
    const key=normal(e.key);
    if(statuses[key]){e.preventDefault();setStatus(t,key,true);}
    if(['ArrowUp','ArrowDown'].includes(key)){e.preventDefault();(key==='ArrowDown'?row.nextElementSibling:row.previousElementSibling)?.querySelector('.status').focus();}
  };
  const copy=button('task-copy','Edit task or note',null,()=>editDialog(t));
  copy.setAttribute('aria-label','Edit '+t.title);
  if(t.deadline){
    const flag=element('i','deadline-flag');
    flag.innerHTML=icon('flag');flag.title='Deadline';
    copy.setAttribute('aria-label','Edit deadline '+t.title);
    copy.append(flag);
  }
  copy.append(element('span','task-title',t.title));
  if(t.note)copy.append(element('span','note',t.note));
  row.append(b,copy);
  if(t.to){
    const link=button('move-link','Open '+friendly(t.to),null,()=>go(t.to));
    link.textContent=short(t.to);row.append(link);
  }
  const more=button('more icon','Actions for '+t.title,'more',()=>openMenu(more,t,index));
  more.setAttribute('aria-haspopup','menu');row.append(more);
  return row;
}
function closeMenu(){menu.hidden=true;menuAnchor?.setAttribute('aria-expanded','false');menuAnchor=null;}
function fileMenu(anchor,date){
  if(busy)return;
  closeMenu();menuAnchor=anchor;
  anchor.setAttribute('aria-expanded','true');
  const remove=button('danger','Delete File','trash',async()=>{
    closeMenu();
    popup('delete-file','Delete file?','<p id="file-description"></p><p class="caption" id="file-summary">Checking file…</p>'+
      '<div class="form-buttons"><button type="button" data-dismiss autofocus>Cancel</button>'+
      '<button type="button" class="primary danger" id="delete-file" disabled>Delete File</button></div>');
    const submit=$('delete-file');
    $('file-description').textContent='Delete bujo-'+date+'.md for '+friendly(date)+'?';
    content.querySelector('[data-dismiss]').focus();
    try{
      const info=await api('fileInfo?date='+date);
      if(!dialog.open||!submit.isConnected)return;
      $('file-summary').textContent='This removes the entire file, including '+info.tasks+' task'+(info.tasks===1?'':'s')+
        ', '+info.habits+' habit '+(info.habits===1?'entry':'entries')+', all notes, deadlines and the page bookmark. You can’t undo this in Daybook.';
      submit.disabled=false;
      submit.onclick=()=>{
        submit.disabled=true;
        write('deleteFile',{fileDate:date,fileRev:info.rev,confirm:true},()=>message('Deleted bujo-'+date+'.md.'));
      };
    }catch(e){if(dialog.open&&submit.isConnected)fail(e);}
  });
  remove.append('Delete File');remove.role='menuitem';
  menu.replaceChildren(remove);
  showMenu(anchor);
}
$('sidebar').addEventListener('scroll',closeMenu);
function openMenu(anchor,t,index){
  if(menuAnchor===anchor){closeMenu();return;}
  closeMenu();menuAnchor=anchor;
  anchor.setAttribute('aria-expanded','true');menu.replaceChildren();
  function add(title,symbol,fn,cls=''){
    const b=button(cls,title,statuses[symbol]?null:symbol,()=>{closeMenu();fn();});
    if(statuses[symbol])b.append(mark(symbol));
    b.append(title);b.role='menuitem';menu.append(b);
  }
  add(t.note?'Edit task & note':'Edit or add note','edit',()=>editDialog(t));
  if(t.status!=='>')add(t.deadline?'Remove deadline':'Mark as deadline','flag',()=>edit(t,'deadline',{deadline:!t.deadline}));
  menu.append(element('hr'));
  for(const [s,name] of [[' ','Reopen'],['x','Complete'],['-','Cancel task'],['>',state.date<state.today?'Delay to today':'Delay to '+short(shifted(state.date,1))]]){
    if(s!==t.status)add(name,s,()=>setStatus(t,s));
  }
  if(t.status!=='>')add('Delay to date…','calendar',()=>delayDialog(t));
  menu.append(element('hr'));
  if(index>0)add('Move up','up',()=>edit(t,'up'));
  if(index<state.items.length-1)add('Move down','down',()=>edit(t,'down'));
  add('Delete…','trash',()=>deleteDialog(t),'danger');
  showMenu(anchor);
}
function showMenu(anchor){
  menu.hidden=false;
  const box=anchor.getBoundingClientRect();
  menu.style.left=Math.max(8,box.right-menu.offsetWidth)+'px';
  menu.style.top=Math.max(8,Math.min(innerHeight-menu.offsetHeight-8,box.bottom+4))+'px';
  menu.querySelector('button').focus({preventScroll:true});
}
document.addEventListener('pointerdown',e=>{if(!menu.hidden&&!menu.contains(e.target)&&!menuAnchor.contains(e.target))closeMenu();});
$('paper').addEventListener('scroll',closeMenu);
window.addEventListener('resize',closeMenu);
function composer(){
  const active=Boolean(newTitle.value.trim()||!newNote.hidden);
  buttons.hidden=!active;
  buttons.querySelector('[type=submit]').disabled=!newTitle.value.trim();
  $('composer').classList.toggle('active',active);
  $('note-toggle').hidden=!newNote.hidden;
}
newTitle.oninput=composer;
$('note-toggle').onclick=()=>{newNote.hidden=false;composer();newNote.focus();};
$('plus').onclick=()=>{if(newTitle.value.trim())$('composer').requestSubmit();else newTitle.focus();};
function discard(){newTitle.value='';newNote.value='';newNote.hidden=true;composer();}
$('discard').onclick=()=>{discard();newTitle.focus();};
$('composer').onkeydown=e=>{
  if(e.isComposing)return;
  if(e.key==='Enter'&&e.shiftKey&&e.target===newTitle){e.preventDefault();$('note-toggle').click();}
  if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)&&e.target===newNote){e.preventDefault();$('composer').requestSubmit();}
  if(e.key==='Escape'){discard();document.activeElement.blur();}
};
$('composer').onsubmit=e=>{
  e.preventDefault();
  const title=newTitle.value,note=newNote.value;
  if(!title.trim())return;
  edit(null,'add',{title,note},()=>{
    if(newTitle.value===title&&newNote.value===note)discard();
    if(!dialog.open){newTitle.focus();newTitle.scrollIntoView({block:'nearest'});}
  });
};

function popup(kind,title,html){
  closeMenu();
  if(small.matches)showSide(false);
  dialog.dataset.kind=kind;
  $('dialog-title').textContent=title;content.innerHTML=html;
  if(!dialog.open)dialog.showModal();
  dialog.scrollTop=0;
  content.querySelectorAll('[data-dismiss]').forEach(btn=>btn.onclick=()=>dialog.close());
}
$('close').onclick=()=>dialog.close();
dialog.addEventListener('click',e=>{
  const r=dialog.getBoundingClientRect();
  if(e.target===dialog&&(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom))dialog.close();
});
dialog.onclose=()=>{
  if(dialog.dataset.kind==='review')skipReview=state.today;
  if(state && !busy)schedule(300);
};
function delayDialog(t){
  popup('delay',t.deadline?'Delay deadline':'Delay task',
    '<form id="delay-form"><p id="delay-title"></p><label for="delay-date">Move to</label>'+
    '<input type="date" required id="delay-date"><p class="caption" id="delay-info"></p>'+
    '<div class="form-buttons"><button type="button" data-dismiss>Cancel</button><button class="primary">Delay</button></div></form>');
  $('delay-title').textContent=t.title;
  $('delay-info').textContent=t.deadline?'The new date becomes the deadline. This page will link to it.':
    'The task and its notes will move together. This page will link to the new date.';
  const date=$('delay-date');
  date.value=date.min=state.date<state.today?state.today:shifted(state.date,1);
  date.focus();
  $('delay-form').onsubmit=e=>{e.preventDefault();setStatus(t,'>',false,date.value);};
}
function editDialog(t){
  popup('edit','Edit task','<form id="editing"><label for="title">Task</label><input id="title" maxlength="2000" required><label for="note">Note</label><textarea id="note" rows="3" maxlength="20000" placeholder="Add context…"></textarea><div class="form-buttons"><button type="button" data-dismiss>Cancel</button><button class="primary">Save</button></div></form>');
  $('title').value=t.title;$('note').value=t.note;
  $('editing').onsubmit=e=>{e.preventDefault();edit(t,'change',{title:$('title').value,note:$('note').value});};
  $('title').focus();
}
function deleteDialog(t){
  popup('delete','Delete task?','<p id="remove-title"></p><p class="caption">This removes the task and its notes from this page.</p><div class="form-buttons"><button data-dismiss>Keep task</button><button class="primary danger" id="remove">Delete</button></div>');
  $('remove-title').textContent=t.title;
  $('remove-title').style.overflowWrap='anywhere';
  $('remove').onclick=()=>edit(t,'delete');
}
function openReview(){
  if(!reviewSummary(state))return;
  const {pending,today,habitReview}=state;
  popup('review','Daily review','<p id="review-info"></p><p class="caption">Use one symbol per task. A &gt; carries it to today or a date you choose. A deadline moves with its task.</p><div class="choices"><button value="x"><b>x</b> Complete</button><button value="-"><b>–</b> Cancel</button><button value=">"><b>&gt;</b> Carry over</button></div><form id="review-form"><div id="decisions"></div><div class="form-buttons"><button type="button" data-dismiss>Review later</button><button type="submit" class="primary">Apply review</button></div></form>');
  $('review-info').textContent=reviewSummary(state)+' before '+friendly(today)+'.';
  if(!pending.length){
    content.querySelector('.choices').hidden=true;
    content.querySelector('.caption').hidden=true;
  }
  const habitInputs=[];
  if(habitReview.length){
    const habits=element('section',pending.length?'section':'');
    habits.append(element('h3','','Yesterday’s habits · '+short(habitReview[0].date)),
      element('p','caption','Tick what you finished yesterday. Leaving a habit unchecked records a miss and resets its streak.'));
    for(const h of habitReview) {
      const line=element('label','review-habit');
      const input=element('input');input.type='checkbox';
      line.append(input,element('span','',h.title));
      habits.append(line);habitInputs.push(input);
    }
    $('decisions').after(habits);
  }
  let active=0;
  const targets=[];
  const inputs=pending.map((t,i)=>{
    const row=element('div','review-row');
    const field=element('input');
    field.maxLength=1;field.value='>';field.id='review-'+i;field.required=true;
    field.autocapitalize='off';field.autocomplete='off';field.spellcheck=false;
    const name=element('label','',t.title);name.htmlFor=field.id;
    name.append(element('small','',friendly(t.date)+(t.note?' · '+t.note:'')));
    field.onfocus=()=>{active=i;field.select();};field.onclick=()=>field.select();
    field.onkeydown=e=>{
      const k=normal(e.key);
      if(['x','-','>'].includes(k)&&!e.ctrlKey&&!e.metaKey){
        e.preventDefault();choose(k,i);
      }
      if(e.key==='ArrowUp'||e.key==='ArrowDown'){
        e.preventDefault();inputs[i+(e.key==='ArrowUp'?-1:1)]?.focus();
      }
    };
    field.oninput=()=>choose(normal(field.value),i);
    if(t.deadline)name.prepend(element('strong','review-deadline','Deadline · '));
    const target=element('input','review-date');
    target.type='date';target.required=true;target.min=target.value=today;
    target.setAttribute('aria-label','Carry '+t.title+' to');
    target.onfocus=()=>{active=i;};
    targets.push(target);
    const details=element('div','review-details');
    details.append(name,target);
    row.append(field,details);$('decisions').append(row);
    return field;
  });
  function choose(symbol,i){
    const valid=['x','-','>'].includes(symbol);
    const f=inputs[i];f.value=valid?symbol:'';
    targets[i].disabled=targets[i].hidden=symbol!=='>';
    if(valid)(inputs[i+1]||f).focus();
    else f.focus();
    (inputs[active]||f).select();
  }
  content.querySelectorAll('.choices button').forEach(b=>b.onclick=()=>{if(inputs.length)choose(b.value,active);});
  $('review-form').onsubmit=e=>{
    e.preventDefault();
    const choices=pending.map(({id,date,rev},i)=>({date,rev,id,status:inputs[i].value,to:targets[i].value}));
    const habits=habitReview.map(({id,date,rev},i)=>({date,rev,id,status:habitInputs[i].checked?'x':'-'}));
    write('review',{today,choices,habits},()=>{message('Daily review saved.');$('paper').scrollTop=0;});
  };
  if(inputs.length){inputs[0].focus();inputs[0].select();}
  else habitInputs[0].focus();
}
$('pending').onclick=openReview;
$('settings').onclick=()=>{
  if(!state)return;
  popup('settings','Settings','<form id="settings-form"><label for="time">Start of the journal day</label><p class="caption">Until this time, Today opens the previous page. At the start of the day, Daybook asks about unfinished tasks and yesterday’s unchecked habits. The clock follows your host computer.</p><input type="time" required id="time"><div class="form-buttons"><button class="primary">Save time</button></div></form><section class="section" id="files"><h3>Markdown folder</h3><p class="caption" id="folder"></p></section><section class="section" id="sharing"><h3>Phone access</h3><p class="caption">Only use this on a trusted home network. Anyone who can reach this address can read and edit your journal without a password. The connection is unencrypted.</p><div id="urls"></div><button class="secondary" id="share"></button></section>');
  $('settings-form').after($('task-key').content.cloneNode(true));
  $('time').value=state.prefs.time;
  $('settings-form').onsubmit=e=>{e.preventDefault();write('settings',{time:$('time').value},()=>message('Journal day starts at '+state.prefs.time+'.'));};
  if(cloud){
    $('files').remove();$('sharing').remove();
    $('settings-form').querySelector('.caption').textContent='Until this time, Today opens the previous page. The clock follows this device.';
    cloud.settings(content);
    $('trust-status').closest('section').after($('guide').content.cloneNode(true));
    return;
  }
  $('files').hidden=!state.local;
  $('folder').textContent=state.folder;
  content.append($('guide').content.cloneNode(true));
  if(state.local)$('files').append(element('p','caption','Back up deadlines, schedules and inactive habits in '+state.metaFolder+'.'));
  if(desktop){
    const open=element('button','secondary','Open folder');open.onclick=()=>desktop.action('folder');$('files').append(open);
  }
  $('sharing').hidden=!state.local;
  function refresh(){
    if(!dialog.open || dialog.dataset.kind!=='settings')return;
    $('share').textContent=state.urls.length?'Stop sharing':'Share on home network';
    $('urls').replaceChildren();
    if(state.urls.length) {
      $('urls').append(element('p','caption','On the same Wi-Fi, open the address in Safari, then choose Share and Add to Home Screen. Leave Daybook running on this computer.'));
      for(const url of state.urls)$('urls').append(element('p','',url));
    }
  }
  $('share').onclick=()=>write('sharing',{enabled:!state.urls.length},refresh);refresh();
};
$('bookmarks').onclick=()=>{
  if(!state)return;
  popup('bookmarks','Bookmarks','');
  if(!state.prefs.bookmarks.length)content.append(element('p','caption','Select the ribbon at the top of a page to keep it here.'));
  for(const date of state.prefs.bookmarks){
    const b=button('result',friendly(date),'bookmark',()=>go(date));
    b.append(friendly(date));content.append(b);
  }
};
$('search').onclick=()=>{
  if(!state)return;
  popup('search','Search journal','<input type="search" id="query" placeholder="Search tasks, notes or dates…" aria-label="Search tasks, notes or dates"><div id="results"></div>');
  const input=$('query'),results=$('results');
  input.focus();let version=0;
  async function search() {
    const seq=++version;
    try{
      const found=await api('search?q='+encodeURIComponent(input.value));
      if(seq!==version)return;
      results.replaceChildren();
      if(!found.length)results.append(element('p','caption',input.value?'No matching tasks.':'Your tasks will appear here.'));
      for(const t of found){
        const b=button('result',friendly(t.date),null,()=>go(t.date));
        const name=element('span','',t.title);
        name.append(element('small','',friendly(t.date)+(t.note?' · '+t.note:'')));
        b.append(mark(t.status),name);results.append(b);
      }
      if(found.length===100)results.append(element('p','caption','Showing the latest 100 matches. Narrow your search for older entries.'));
    }catch(e){fail(e);}
  }
  input.oninput=search;search();
};
if(desktop){
  document.body.classList.add('desktop');
  $('window').hidden=false;
  for(const action of ['min','max','quit'])$(action).onclick=()=>desktop.action(action);
}
if(!document.fullscreenEnabled)$('expand').hidden=true;
$('expand').onclick=async()=>{
  try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen();}
  catch{message('Full screen is unavailable here.');}
};
document.addEventListener('fullscreenchange',()=>{
  const full=Boolean(document.fullscreenElement);
  $('expand').innerHTML=icon(full?'less':'expand');label($('expand'),full?'Exit full screen':'Full screen');
});
document.addEventListener('keydown',e=>{
  if(dialog.open||e.defaultPrevented||e.ctrlKey||e.metaKey||e.altKey||e.target.matches('input,textarea'))return;
  if(e.key==='Escape'){
    if(menuAnchor){menuAnchor.focus();closeMenu();}
    else if(small.matches)showSide(false);
  }
  if(!state||menuAnchor)return;
  if(e.key==='/'){e.preventDefault();$('search').click();}
  if(e.key==='n'){e.preventDefault();if(small.matches)showSide(false);newTitle.focus();}
  if(e.key==='t')go('');
});
document.addEventListener('visibilitychange',()=>{if(!document.hidden)load(state?.date,true);});
window.addEventListener('focus',()=>{if(state||offline)load(state?.date,true);});
load();

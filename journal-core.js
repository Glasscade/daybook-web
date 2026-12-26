'use strict';
// The disk and web stores supply the same synchronous page operations. The web
// store operates on a snapshot until its entire transaction has been accepted.
export default function journalCore({schedules, digest, randomUUID, habitID = digest}) {
class Problem extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
function requireThat(ok, message='Invalid request.', status=400) {
  if (!ok) throw new Problem(status, message);
}
const two = n => String(n).padStart(2,'0');
const localDate = d => [d.getFullYear(),two(d.getMonth()+1),two(d.getDate())].join('-');
function dateOK(s) {
  if (typeof s !== 'string' || !/^[1-9]\d{3}-\d\d-\d\d$/.test(s)) return false;
  const d = new Date(s+'T12:00:00Z');
  return !isNaN(d) && d.toISOString().slice(0,10) === s;
}
function shift(date,n) {
  const d = new Date(date+'T12:00:00Z');
  d.setUTCDate(d.getUTCDate()+n);
  return d.toISOString().slice(0,10);
}
function journalClock(now,time) {
  const [h,m] = time.split(':').map(Number);
  const boundary = new Date(now);
  boundary.setHours(h,m,0,0);
  const before = now < boundary;
  const today = localDate(now);
  if (!before) boundary.setDate(boundary.getDate()+1);
  // Use the configured wall time again if a DST jump normalized today's time.
  if (!before) boundary.setHours(h,m,0,0);
  return {today:before ? shift(today,-1) : today, untilNext:boundary-now};
}
const fileRE = /^bujo-([1-9]\d{3}-\d\d-\d\d)\.md$/;
const filename = date => 'bujo-'+date+'.md';
const validTime = v => typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
const conflict = 'This page changed elsewhere. Refresh and check your changes before saving again.';
const taskLine = /^[-*+] \[([ xX>\-])\][ \t]+(.+)$/;
const deadlineFile = 'deadlines.md';
const deadlineTag = /[ \t]+<!-- deadline -->$/;
const habitTag = /[ \t]+<!-- habit:([a-f0-9-]{8,64}) -->$/i;
const habitKey = title => title.trim().normalize('NFC').toLowerCase();
function habitTitle(s) {
  requireThat(typeof s==='string' && s.trim() && !/[\r\n\0]/.test(s) && s.trim().length<=160 && !s.includes('<!-- habit:'),
    'Write a habit on one line, up to 160 characters.');
  return s.trim();
}
function habitLine({id,title,status}) {
  return '- ['+status+'] '+title+' <!-- habit:'+id+' -->';
}
const destination = / +→ \[\[bujo-(\d{4}-\d\d-\d\d)\]\]$/;
function parse(text, identify = habitID) {
  const lines = text.split(/\r?\n/);
  const items = [], habits = [];
  let fence = null, habitHeading = -1, inHabits = false;
  for(let i=0;i<lines.length;i++){
    const line = lines[i].replace(/^\ufeff/,'');
    if (fence) {
      if (line.trim().startsWith(fence) && !line.trim().split(fence[0]).join('')) fence = null;
      continue;
    }
    const block = line.match(/^ {0,3}(\x60{3,}|~{3,})/);
    if (block) { fence = block[1]; continue; }
    if (/^ {0,3}#{1,2}(?:\s|$)/.test(line)) {
      inHabits = /^ {0,3}##[ \t]+Habits(?:[ \t]+#+)?[ \t]*$/i.test(line);
      if(inHabits && habitHeading<0) habitHeading=i;
      continue;
    }
    const match = taskLine.exec(line);
    if (!match) continue;
    const id = i;
    const status = match[1].toLowerCase();
    let title = match[2].trim(), to = '';
    if(inHabits) {
      if(status==='>') continue;
      const tag=title.match(habitTag);
      if(tag) title=title.slice(0,tag.index).trim();
      // A hand-written checkbox without an identifier also works across days.
      if(title) habits.push({id:tag?.[1]||identify(habitKey(title)),title,status,line:i});
      continue;
    }
    const link = status === '>' && title.match(destination);
    if (link && dateOK(link[1])) { to = link[1]; title = title.slice(0,link.index); }
    const deadline=deadlineTag.test(title);
    if(deadline) title=title.replace(deadlineTag,'').trim();
    const notes = [];
    while (i+1<lines.length) {
      const note = lines[i+1].match(/^(?: {2,}|\t)[-*+] (?!\[[ xX>\-]\] )(.+?)\s*$/);
      if(!note) break;
      notes.push(note[1]);
      i++;
    }
    items.push({id,status,title,note:notes.join('\n'),to,deadline,lines:1+notes.length});
  }
  return {items, habits, habitHeading, openFence:!!fence, lines, eol:text.includes('\r\n')?'\r\n':'\n'};
}
function entry(title,note='') {
  requireThat(typeof title==='string' && title.trim() && title.length<=2000 && !/[\r\n\0]/.test(title), 'Write a task on one line, up to 2,000 characters.');
  requireThat(!deadlineTag.test(title.trim()),'Use the task menu to mark a deadline.');
  requireThat(typeof note==='string' && note.length<=20000 && !note.includes('\0'),'Use up to 20,000 characters for a note.');
  const notes = note.split(/\r\n?|\n/).map(s=>s.trim()).filter(Boolean);
  requireThat(notes.every(s=>!/^\[[ xX>\-]\] /.test(s)), 'Start a note with text. Checkbox prefixes are reserved for tasks.');
  return {title:title.trim(),note:notes.join('\n')};
}
function render(item) {
  const link = item.status==='>' && item.to ? ' → [[bujo-'+item.to+']]' : '';
  const flag=item.deadline?' <!-- deadline -->':'';
  return ['- ['+item.status+'] '+item.title+flag+link, ...item.note.split('\n').filter(Boolean).map(s=>'  - '+s)];
}
function replace(page,item,updated) {
  const lines = updated ? render(updated) : [];
  if (item.id===0 && page.lines[0].startsWith('\ufeff') && lines[0]) lines[0]='\ufeff'+lines[0];
  page.lines.splice(item.id,item.lines,...lines);
}
function append(page,item) {
  requireThat(page.habitHeading>=0 || !page.openFence,'Close the unfinished Markdown code block in '+filename(page.date)+' before adding a task.',409);
  if(page.lines.length===1 && !page.lines[0]) page.lines=['# '+page.date,'',''];
  if(page.habitHeading>=0) {
    // Keep appended tasks and their notes out of the habit checklist, including
    // when several tasks are carried into the same day in one review.
    let at=page.habitHeading;
    if(at>1 && !page.lines[at-1].trim() && !/^# /.test(page.lines[at-2])) at--;
    const chunk=render(item);
    if(at===page.habitHeading) chunk.push('');
    if(at===0 && page.lines[0].startsWith('\ufeff')){
      page.lines[0]=page.lines[0].slice(1);
      chunk[0]='\ufeff'+chunk[0];
    }
    page.lines.splice(at,0,...chunk);
    page.habitHeading+=chunk.length;
    return;
  }
  if(page.lines.at(-1)!=='') page.lines.push('');
  page.lines.splice(-1,0,...render(item));
}
function addHabits(page,rows) {
  if(page.habitHeading<0) {
    requireThat(!page.openFence,'Close the unfinished Markdown code block in '+filename(page.date)+' before saving habits.',409);
    if(page.lines.length===1 && !page.lines[0]) page.lines=['# '+page.date,''];
    if(page.lines.at(-1)!=='') page.lines.push('');
    page.habitHeading=page.lines.length;
    page.lines.push('## Habits','','');
  }
  let at=page.habits.length?page.habits.at(-1).line+1:page.habitHeading+1;
  if(!page.habits.length && page.lines[at]==='') at++;
  page.lines.splice(at,0,...rows.map(habitLine));
  if(page.lines.at(-1)!=='') page.lines.push('');
}
function setHabit(page,row,status) {
  page.lines[row.line]=page.lines[row.line].replace(/\[[ xX-]\]/,'['+status+']');
}
function ensureHabits(page,habits) {
  const missing=habits.filter(h=>!page.habits.some(row=>row.id===h.id));
  if(!missing.length)return false;
  addHabits(page,missing);
  Object.assign(page,parse(page.lines.join(page.eol)));
  return true;
}

// Each section is that day's entire active list. An empty one deliberately
// stops recurrence. Gaps count as misses, even when no page was ever opened.
function habitHistory(pages,today) {
  const snapshots=[];
  let last, counts=new Map();
  for(const page of pages) {
    if(page.habitHeading<0) continue;
    const consecutive=last && shift(last,1)===page.date;
    const rows=page.habits.map(({id,title,status})=>{
      const prior=consecutive ? counts.get(id)||0 : 0;
      const streak=status==='x'?prior+1:page.date===today && status===' '?prior:0;
      return {id,title,status,streak};
    });
    snapshots.push({date:page.date,rows});
    last=page.date;
    counts=new Map(rows.map(h=>[h.id,h.streak]));
  }
  return date=>{
    const previous=snapshots.findLast(s=>s.date<=date);
    if(!previous) return [];
    if(previous.date===date) return previous.rows;
    const carry=date===today && shift(previous.date,1)===date;
    return previous.rows.map(({id,title,streak})=>({id,title,status:' ',streak:carry?streak:0}));
  };
}
// Each due date owns its rows. Replace them together so identical titles,
// reordered checkboxes and changing Markdown line numbers remain unambiguous.
function readDeadlines(text) {
  const rows=[];
  for(const line of text.replace(/^\ufeff/,'').split(/\r?\n/)){
    if(!line.trim()||line==='# Deadlines')continue;
    const match=/^- \[\[bujo-(\d{4}-\d\d-\d\d)\]\] (.+)$/.exec(line);
    requireThat(match&&dateOK(match[1]),'Check the format of meta_md/deadlines.md.',409);
    rows.push({date:match[1],title:match[2]});
  }
  return rows.sort((a,b)=>a.date.localeCompare(b.date));
}
function deadlineText(rows) {
  const lines=rows.sort((a,b)=>a.date.localeCompare(b.date))
    .map(({date,title})=>'- [[bujo-'+date+']] '+title);
  return ['# Deadlines','',...lines].join('\n')+'\n';
}
function activeDeadlines({date,items}) {
  return items.filter(t=>t.deadline&&t.status===' ').map(t=>({date,title:t.title}));
}
function delayTarget(date,today,to) {
  const first=date<today?today:shift(date,1);
  if(to===undefined||to==='')to=first;
  requireThat(dateOK(to)&&to>=first&&to>date,'Choose a later journal date, no earlier than today.');
  return to;
}
class JournalCore {
  constructor(now) {
    this.now=now;
  }
  setPrefs(prefs){
    this.prefs=prefs;
    requireThat(validTime(prefs.time) && Array.isArray(prefs.bookmarks) && prefs.bookmarks.every(dateOK),'Invalid .daybook.json file.');
  }
  clock(){ return journalClock(this.now(),this.prefs.time); }
  editCopy(date) {
    const p=this.page(date);
    return {...p,lines:[...p.lines]};
  }
  deadlines() {
    return readDeadlines(this.metaFile(deadlineFile).text);
  }
  fileInfo(date) {
    this.recover();
    const page=this.page(date);
    requireThat(this.dates().includes(date),'This file no longer exists. Refresh the calendar.',409);
    return {rev:page.rev,tasks:page.items.length,habits:page.habits.length};
  }
  deleteFile({fileDate, fileRev, confirm, date}) {
    requireThat(confirm===true&&dateOK(fileDate)&&dateOK(date),'Confirm the file and journal date.');
    requireThat(this.fileInfo(fileDate).rev===fileRev,conflict,409);
    const prefs={...this.prefs,bookmarks:this.prefs.bookmarks.filter(d=>d!==fileDate)};
    // Do not immediately recreate today's deleted note from scheduled habits.
    if(fileDate===this.clock().today)prefs.deletedDay=fileDate;
    const changed=JSON.stringify(prefs)!==JSON.stringify(this.prefs);
    this.commitTasks([{date:fileDate,rev:fileRev,deleted:true}],changed?prefs:undefined);
    this.prefs=prefs;
  }
  commitTasks(pages,prefs) {
    const file=this.metaFile(deadlineFile);
    const dates=new Set(pages.map(p=>p.date));
    const rows=readDeadlines(file.text).filter(row=>!dates.has(row.date));
    for(const page of pages){
      if(page.deleted)continue;
      const {items}=parse(page.lines.join(page.eol));
      rows.push(...activeDeadlines({date:page.date,items}));
    }
    const text=deadlineText(rows);
    const changed=(file.text||rows.length)&&text!==file.text;
    this.commit(pages,undefined,changed?{meta:deadlineFile,rev:file.rev,text}:undefined,prefs);
  }
  metadata() {
    const files=schedules.files.map(name=>this.metaFile(name));
    const rev=digest(files.map(f=>f.rev).join(':'));
    try {
      return {files,rev,plans:schedules.parsePlans(files.map(f=>f.text),dateOK)};
    } catch {
      throw new Problem(409,'Check the format of habit schedules.md and inactive habits.md in meta_md. No changes were saved.');
    }
  }
  pending(today,dates) {
    const pending=[];
    for(const date of dates) {
      if(date>=today) break;
      const page=this.page(date);
      for (const t of page.items) if(t.status===' ') pending.push({...t,date,rev:page.rev});
    }
    return pending;
  }
  history(dates,today,metadata=this.metadata()) {
    const pages=dates.map(date=>this.page(date));
    return schedules.scheduledHistory(pages,today,metadata.plans,habitHistory(pages,today),shift);
  }
  habitReview(history,today) {
    const date=shift(today,-1);
    const missed=history(date).filter(h=>h.status===' ');
    if(!missed.length) return [];
    const {rev}=this.page(date);
    return missed.map(({id,title})=>({id,title,date,rev}));
  }
  tracker(date) {
    this.recover();
    const {today}=this.clock();
    date=date||today;
    requireThat(dateOK(date),'Choose a valid date.');
    const first=shift(date,-((new Date(date+'T12:00:00Z').getUTCDay()+6)%7));
    const metadata=this.metadata();
    const history=this.history(this.dates(),today,metadata);
    const days=Array.from({length:7},(_,i)=>{
      const day=shift(first,i);
      return {date:day,habits:history(day,true)};
    });
    return {today,days,active:history(today),managed:history.managed(),metaRev:metadata.rev,rev:this.page(today).rev};
  }
  state(date) {
    this.recover();
    const clock=this.clock(), {today}=clock;
    date=date||today;
    requireThat(dateOK(date),'Choose a valid date.');
    let dates=this.dates();
    const metadata=this.metadata();
    const history=this.history(dates,today,metadata);
    const habits=history(date);
    // Only start a physical page when a habit is due today. Looking at an
    // arbitrary past or future date must never populate the journal.
    const original=this.page(date);
    if(date===today && habits.length && !original.openFence && (this.prefs.deletedDay!==date||dates.includes(date))) {
      const current=this.editCopy(date);
      if(ensureHabits(current,habits)) {
        this.commit([current]);
        dates=this.dates();
      }
    }
    const p=this.page(date);
    const hasSchedule=[...metadata.plans.values()].some(rules=>rules.at(-1).mode!=='Stopped');
    return {...clock,date,rev:p.rev,items:p.items,dates,prefs:this.prefs,pending:this.pending(today,dates),hasSchedule,
      deadlines:this.deadlines(),habits,metaRev:metadata.rev,habitReview:this.habitReview(history,today)};
  }
  habit({date,rev,metaRev,action,id,title,status,days}) {
    this.recover();
    const {today}=this.clock();
    const page=this.editCopy(date);
    const metadata=this.metadata();
    requireThat(page.rev===rev && (metaRev===undefined||metaRev===metadata.rev),conflict,409);
    const history=this.history(this.dates(),today,metadata);
    const changeStatus=action==='status';
    requireThat(date===today || (changeStatus && date===shift(today,-1)),
      'Update habits today or correct yesterday’s checkboxes. Refresh to check the current day.',409);
    const checklist=history(date);
    if(changeStatus) {
      requireThat(status==='x'||status===' ','Choose a valid habit status.');
      requireThat(checklist.filter(h=>h.id===id).length===1,'This habit is not due on that day.',409);
      ensureHabits(page,checklist);
      setHabit(page,page.habits.find(h=>h.id===id),status);
      this.commit([page]);
      return;
    }

    const roster=history.managed();
    const adding=action==='add';
    if(adding)id=randomUUID();
    const previous=roster.find(h=>h.id===id);
    requireThat(adding||previous,'Habit no longer exists. Refresh the tracker.',409);
    requireThat(['add','rename','schedule','pause','resume','stop'].includes(action),'Unknown habit action.');
    if(action==='pause'||action==='resume') {
      requireThat(previous.paused===(action==='resume'),conflict,409);
    }
    if(adding||action==='rename') {
      title=habitTitle(title);
      requireThat(!roster.some(h=>h.id!==id && habitKey(h.title)===habitKey(title)),
        'You’re already tracking this habit. Check the inactive list too.');
    } else title=previous.title;

    if(days===undefined)days=previous?.days||schedules.everyDay;
    requireThat(schedules.validDays(days),'Choose at least one weekday, Monday through Sunday.');
    const paused=action==='pause'||(previous?.paused && action!=='resume');
    const mode=action==='stop'?'Stopped':paused?'Paused':'Active';
    const rule={id,date,title,mode,days:[...days].sort((a,b)=>a-b)};
    // Unmodified daily habits still work directly from the journal, including
    // checkboxes written by hand before scheduling was introduced.
    const saveRule=metadata.plans.has(id)||days.length<7||paused;
    if(saveRule)schedules.putRule(metadata.plans,rule);

    ensureHabits(page,checklist);
    const matches=page.habits.filter(h=>h.id===id);
    requireThat(matches.length<=1,'Check the habit identifiers in Markdown.',409);
    const row=matches[0];
    const due=schedules.due(rule,date);
    if(row) {
      if(mode==='Stopped'||(!due && row.status!=='x'))page.lines.splice(row.line,1);
      else if(row.title!==title)page.lines[row.line]=habitLine({...row,title});
    } else if(due) {
      addHabits(page,[{id,title,status:' '}]);
    }
    const changed=digest(page.lines.join(page.eol))!==page.rev;
    this.commit(changed?[page]:[],saveRule?metadata:undefined);
  }
  search(q) {
    const matches=[];
    q=q.trim().toLowerCase();
    for(const date of this.dates().reverse()){
      for(const item of this.page(date).items){
        if(!q || [item.title,item.note,date].some(s=>s.toLowerCase().includes(q))) matches.push({...item,date});
        if(matches.length>=100) return matches;
      }
    }
    return matches;
  }
  edit(body) {
    this.recover();
    const {date,rev,id,action,status}=body;
    const page=this.editCopy(date);
    requireThat(page.rev===rev,conflict,409);
    const writes=[page];
    if(action==='addDeadline'){
      requireThat(dateOK(body.due)&&body.due>=this.clock().today,'Choose today or a future due date.');
      const dest=body.due===date?page:this.editCopy(body.due);
      append(dest,{...entry(body.title,body.note),status:' ',deadline:true});
      this.commitTasks([dest]);
      return;
    } else if(action==='add'){
      append(page,{...entry(body.title,body.note),status:' '});
    } else {
      const index=page.items.findIndex(t=>t.id===id);
      const t=page.items[index];
      requireThat(t,'Task no longer exists.',409);
      if(action==='change') {
        replace(page,t,{...t,...entry(body.title,body.note)});
      } else if(action==='deadline') {
        requireThat(typeof body.deadline==='boolean'&&t.status!=='>','Choose a task on its current page.');
        replace(page,t,{...t,deadline:body.deadline});
      } else if(action==='delete') {
        replace(page,t,null);
      } else if(action==='up' || action==='down') {
        const other=page.items[index+(action==='up'?-1:1)];
        requireThat(other,'Cannot move this task any further.');
        const [a,b]=t.id<other.id ? [t,other] : [other,t];
        const first=page.lines.slice(a.id,a.id+a.lines), last=page.lines.slice(b.id,b.id+b.lines);
        page.lines.splice(b.id,b.lines,...first);
        page.lines.splice(a.id,a.lines,...last);
      } else if(action==='status') {
        requireThat([' ','x','-','>'].includes(status),'Choose a valid status.');
        if(status===t.status) return;
        const changed={...t,status,to:''};
        if(status==='>'){
          changed.to=delayTarget(date,this.clock().today,body.to);
          changed.deadline=false;
          const next=this.editCopy(changed.to);
          append(next,{...t,status:' ',to:''});
          writes.push(next);
        }
        replace(page,t,changed);
      } else throw new Problem(400,'Unknown action.');
    }
    this.commitTasks(writes);
  }
  review(body) {
    this.recover();
    const {today}=this.clock();
    const dates=this.dates(),pending=this.pending(today,dates);
    const metadata=this.metadata();
    requireThat(body.metaRev===undefined||body.metaRev===metadata.rev,conflict,409);
    const history=this.history(dates,today,metadata);
    const missed=this.habitReview(history,today);
    const decisions=body.habits??[];
    requireThat(body.today===today && Array.isArray(body.choices) && body.choices.length===pending.length,'The list has changed. Reopen the daily review.',409);
    requireThat(Array.isArray(decisions) && decisions.length===missed.length,'The habits have changed. Reopen the daily review.',409);
    const sources=new Map(),destinations=new Map();
    for(const [index,t] of pending.entries()){
      const c=body.choices[index];
      requireThat(c && c.date===t.date && c.rev===t.rev && c.id===t.id,conflict,409);
      requireThat(['x','-','>'].includes(c.status),'Give every task a symbol.');
      if(!sources.has(t.date)) sources.set(t.date,this.editCopy(t.date));
      const to=c.status==='>'?delayTarget(t.date,today,c.to):'';
      replace(sources.get(t.date),t,{...t,status:c.status,to,deadline:!to&&t.deadline});
      if(to){
        if(!destinations.has(to))destinations.set(to,this.editCopy(to));
        append(destinations.get(to),{...t,status:' ',to:''});
      }
    }
    if(missed.length) {
      const {date}=missed[0];
      const page=sources.get(date)||this.editCopy(date);
      ensureHabits(page,history(date));
      missed.forEach((h,i)=>{
        const c=decisions[i];
        requireThat(c && c.id===h.id && c.rev===h.rev && c.date===date,conflict,409);
        requireThat(c.status==='x'||c.status==='-','Mark the habit complete or missed.');
        const row=page.habits.find(r=>r.id===h.id);
        requireThat(row?.status===' ',conflict,409);
        setHabit(page,row,c.status);
      });
      sources.set(date,page);
    }
    this.commitTasks([...destinations.values(),...sources.values()]);
  }
  settings({time,bookmark}) {
    const prefs={...this.prefs};
    if(time!==undefined) { requireThat(validTime(time),'Choose a valid time.'); prefs.time=time; }
    if(bookmark!==undefined) {
      requireThat(dateOK(bookmark),'Choose a valid date.');
      const dates=new Set(prefs.bookmarks);
      if(dates.has(bookmark)) dates.delete(bookmark); else dates.add(bookmark);
      prefs.bookmarks=[...dates].sort().reverse();
    }
    this.saveSettings(JSON.stringify(prefs,null,2)+'\n');
    this.prefs=prefs;
  }
}
return {JournalCore,Problem,requireThat,parse,journalClock,shift,dateOK,filename,fileRE,conflict,deadlineFile,activeDeadlines,deadlineText};
};

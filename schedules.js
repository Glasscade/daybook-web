'use strict';

// Weekdays use ISO numbering: Monday = 1, Sunday = 7.
const names=['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
const everyDay=[1,2,3,4,5,6,7];
const files=['habit schedules.md','inactive habits.md'];
const weekday=date=>new Date(date+'T12:00:00Z').getUTCDay()||7;
const due=(rule,date)=>rule.mode==='Active' && rule.days.includes(weekday(date));
const effective=(rules,date)=>rules?.findLast(r=>r.date<=date);

function validDays(days) {
  return Array.isArray(days) && days.length>0 && days.length<=7 &&
    days.every(d=>everyDay.includes(d)) && new Set(days).size===days.length;
}

// Keep a dated history so a schedule edit never changes what was due last week.
// The current pause is kept in the inactive file. On resume it becomes history.
function parsePlans(texts,dateOK) {
  const plans=new Map();
  for(const text of texts) {
    for(const line of text.replace(/^\ufeff/,'').split(/\r?\n/)) {
      if(!line.trim() || /^# (Habit schedules|Inactive habits)$/.test(line)) continue;
      const match=line.match(/^- (\d{4}-\d\d-\d\d) \| (Active|Paused|Stopped) \| ([A-Za-z ]+) \| (.+) <!-- habit:([a-f0-9-]{8,64}) -->$/i);
      if(!match) throw new Error('Invalid schedule line');
      const [,date,mode,labels,title,id]=match;
      const days=labels.split(' ').map(d=>names.indexOf(d)+1);
      if(!dateOK(date)||!validDays(days)||!['Active','Paused','Stopped'].includes(mode)||!title.trim())
        throw new Error('Invalid schedule');
      if(!plans.has(id)) plans.set(id,[]);
      const rules=plans.get(id);
      if(rules.some(r=>r.date===date)) throw new Error('Duplicate schedule');
      rules.push({id,date,mode,days,title});
    }
  }
  for(const rules of plans.values())rules.sort((a,b)=>a.date.localeCompare(b.date));
  return plans;
}
function renderPlans(plans) {
  const main=['# Habit schedules',''], inactive=['# Inactive habits',''];
  for(const rules of plans.values()) {
    for(const rule of rules) {
      const {id,date,mode,days,title}=rule;
      const target=mode==='Paused' && rule===rules.at(-1)?inactive:main;
      const labels=days.map(d=>names[d-1]).join(' ');
      target.push('- '+date+' | '+mode+' | '+labels+' | '+title+' <!-- habit:'+id+' -->');
    }
  }
  return [main,inactive].map(lines=>lines.join('\n')+'\n');
}
function putRule(plans,rule) {
  const rules=plans.get(rule.id)||[];
  const index=rules.findIndex(r=>r.date>=rule.date);
  if(index<0)rules.push(rule);
  else if(rules[index].date===rule.date)rules[index]=rule;
  else rules.splice(index,0,rule);
  plans.set(rule.id,rules);
}

function scheduledHistory(pages,today,plans,daily,shift) {
  const byDate=new Map(pages.map(p=>[p.date,p.habits]));
  const entry=(id,date)=>byDate.get(date)?.find(h=>h.id===id);

  // Walk only the scheduled occurrences. A missing page on a due day breaks
  // the streak. Entire pauses are skipped without scanning the calendar.
  function priorStreak(id,date) {
    const rules=plans.get(id);
    let count=0, cursor=shift(date,-1);
    for(let i=rules.length-1;i>=0;i--){
      const rule=rules[i];
      if(rule.date>cursor)continue;
      if(rule.mode==='Stopped')return count;
      if(rule.mode==='Active'){
        while(cursor>=rule.date){
          const day=weekday(cursor);
          const distance=Math.min(...rule.days.map(d=>(day-d+7)%7));
          cursor=shift(cursor,-distance);
          if(cursor<rule.date)break;
          if(entry(id,cursor)?.status!=='x')return count;
          count++;
          cursor=shift(cursor,-1);
        }
      }
      // A tick recorded before a same-day pause or weekday change is kept.
      if(!due(rule,rule.date) && entry(id,rule.date)?.status==='x')count++;
      cursor=shift(rule.date,-1);
    }
    const legacy=daily(cursor).find(h=>h.id===id);
    return count+(legacy?.status==='x'?legacy.streak:0);
  }

  function history(date,includeCompleted=false) {
    const rows=new Map(daily(date).map(h=>[h.id,h]));
    for(const [id,rules] of plans) {
      const rule=effective(rules,date);
      if(!rule)continue;
      const stored=entry(id,date);
      if(!due(rule,date) && !(stored?.status==='x' && (date<today||includeCompleted))) {
        rows.delete(id);
        continue;
      }
      const status=stored?.status||' ';
      const streak=status==='x'?priorStreak(id,date)+1:
        date===today && status===' '?priorStreak(id,date):0;
      rows.set(id,{id,title:stored?.title||rule.title,status,streak});
    }
    return [...rows.values()];
  }
  history.managed=()=>{
    const roster=new Map(history(today,true).map(h=>[h.id,{...h,days:everyDay,paused:false}]));
    for(const [id,rules] of plans){
      const r=effective(rules,today);
      if(!r || r.mode==='Stopped')continue;
      const h=roster.get(id);
      roster.set(id,{id,title:h?.title||r.title,days:r.days,paused:r.mode==='Paused',
        streak:h?.streak??priorStreak(id,today)});
    }
    return [...roster.values()];
  };
  return history;
}

export default {files,everyDay,validDays,parsePlans,renderPlans,putRule,scheduledHistory,due};

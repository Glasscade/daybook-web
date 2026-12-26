import makeCore from './journal-core.js';
import schedules from './schedules.js';

// Revision comparisons never leave the device. Length prefixes make the
// combined metadata revision unambiguous even for hand-edited Markdown.
const legacy = new Map();
const {JournalCore, fileRE, dateOK, parse, requireThat, filename, deadlineFile, activeDeadlines, deadlineText} = makeCore({
  schedules, randomUUID:()=>crypto.randomUUID(), digest:text=>text.length+':'+text,
  habitID:key=>{
    if (!legacy.has(key)) throw Error('Refresh the journal to load this habit.');
    return legacy.get(key);
  }
});
export const prefsFile = '.daybook.json';
export const lockFile = '.daybook-lock.json';
export const deadlinePath = 'meta_md/'+deadlineFile;
export const isNote = path => dateOK(fileRE.exec(path)?.[1]);
export const isJournalFile = path => isNote(path) || path===prefsFile || path===deadlinePath ||
  schedules.files.some(name=>path==='meta_md/'+name);

// Untagged checkboxes use SHA-256 of the normalised name on desktop. Compute
// these IDs before entering the synchronous shared parser.
export async function preparePage(text) {
  const keys = new Set();
  parse(text,key=>{ keys.add(key); return key; });
  for (const key of keys) {
    if (legacy.has(key)) continue;
    const bytes = new TextEncoder().encode(key);
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    legacy.set(key, Array.from(hash,b=>b.toString(16).padStart(2,'0')).join(''));
  }
}
export class Notebook extends JournalCore {
  constructor(files, now=()=>new Date()) {
    super(now);
    this.files = new Map(files);
    this.cache = new Map();
    this.setPrefs(this.files.has(prefsFile) ? JSON.parse(this.files.get(prefsFile)) : {time:'06:00',bookmarks:[]});
  }
  recover() {} // The branch advances in a single fast-forward, or not at all.
  saveSettings(text) { this.files.set(prefsFile,text); }
  dates() {
    return Array.from(this.files.keys(),name=>fileRE.exec(name)?.[1]).filter(dateOK).sort();
  }
  page(date) {
    requireThat(dateOK(date),'Choose a valid date.');
    if (!this.cache.has(date)) {
      const text = this.files.get(filename(date)) || '';
      this.cache.set(date,{date,rev:text.length+':'+text,...parse(text)});
    }
    return this.cache.get(date);
  }
  metaFile(name) {
    const text=this.files.get('meta_md/'+name)||'';
    return {meta:name,text,rev:text.length+':'+text};
  }
  // Offline sync has already validated all merged pages, including external
  // Markdown edits. Derive the index from that snapshot, never from one side.
  rebuildDeadlines() {
    const rows=this.dates().flatMap(date=>activeDeadlines(this.page(date)));
    if(rows.length||this.files.has(deadlinePath))this.files.set(deadlinePath,deadlineText(rows));
  }
  commit(pages,metadata,deadlines,prefs) {
    if(prefs)this.saveSettings(JSON.stringify(prefs,null,2)+'\n');
    for (const page of pages) {
      if(page.deleted)this.files.delete(filename(page.date));
      else this.files.set(filename(page.date),page.lines.join(page.eol));
      this.cache.delete(page.date);
    }
    if(deadlines)this.files.set(deadlinePath,deadlines.text);
    if (metadata) {
      const texts=schedules.renderPlans(metadata.plans);
      metadata.files.forEach(({meta,text},i)=>{
        if (text!==texts[i]) this.files.set('meta_md/'+meta,texts[i]);
      });
    }
  }
}

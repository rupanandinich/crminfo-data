// Offline, metadata-only comparison of two reviewed first-page LWC snapshots.
// No network, persistence, publication, deletion inference or scheduler.
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';

const ID = 'salesforce-lwc-oss';
const URL = 'https://github.com/salesforce/lwc/releases';
const fields = ['version', 'url', 'published_at', 'prerelease'];
const fail = () => { throw Error('Invalid or inconsistent LWC snapshot'); };
const exact = (x, keys) => x !== null && typeof x === 'object' && !Array.isArray(x) &&
  Object.keys(x).length === keys.length && keys.every(k => Object.hasOwn(x,k));
const time = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(s) &&
  Number.isFinite(Date.parse(s)) && new Date(s).toISOString().replace('.000Z','Z') === s.replace('.000Z','Z');
const ms = Date.parse;
const errorMessages = { partial_response:'Some releases failed validation.', timeout:'The GitHub request timed out.', network_error:'GitHub could not be reached.', invalid_response:'The response could not be validated.' };
function validate(s) {
  if (!exact(s,['schema_version','generated_at','sources','items']) || s.schema_version !== '1.0' || !time(s.generated_at) || !Array.isArray(s.sources) || s.sources.length !== 1 || !Array.isArray(s.items) || s.items.length > 20) fail();
  const x = s.sources[0];
  if (!exact(x,['id','name','url','collection_method','coverage','page_size','status','checked_at','last_success_at','error','record_count']) || x.id !== ID || x.name !== 'Lightning Web Components releases' || x.url !== URL || x.collection_method !== 'github_releases_api' || x.coverage !== 'first_page_only' || x.page_size !== 20 || x.record_count !== s.items.length || !time(x.checked_at) || ms(x.checked_at)>ms(s.generated_at)) fail();
  const at = x.last_success_at;
  if (at !== null && (!time(at) || ms(at)>ms(x.checked_at))) fail();
  if (x.status === 'ok') { if (at !== x.checked_at || x.error !== null) fail(); }
  else if (x.status === 'error') {
    if (!exact(x.error,['code','message']) || typeof x.error.code !== 'string') fail();
    const code=x.error.code, expected= /^http_[1-5]\d{2}$/.test(code) ? `GitHub returned HTTP ${code.slice(5)}.` : Object.hasOwn(errorMessages,code) ? errorMessages[code] : null;
    if (expected === null || x.error.message !== expected || (at===null && s.items.length)) fail();
  } else fail();
  const map=new Map();
  for(const r of s.items) {
    if (!exact(r,['id','source_id','title','url','version','published_at','observed_at','prerelease']) || typeof r.id !== 'string' || !/^salesforce-lwc-oss:[1-9]\d*$/.test(r.id) || !Number.isSafeInteger(Number(r.id.slice(ID.length+1))) || map.has(r.id) || r.source_id !== ID || typeof r.version !== 'string' || r.version.length>80 || !/^v?\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(r.version) || r.title !== 'LWC '+r.version || r.url !== URL+'/tag/'+r.version || typeof r.prerelease !== 'boolean' || !time(r.published_at) || at===null || r.observed_at!==at || ms(r.published_at)>ms(at)) fail();
    map.set(r.id,r);
  }
  return {x,map};
}
function equal(a,b) {return a.size===b.size && [...a].every(([id,r])=>b.has(id)&&fields.every(f=>r[f]===b.get(id)[f]));}
export function compareSnapshots(previous,current) {
  const a=validate(previous), b=validate(current), prior=a.x.last_success_at, next=b.x.last_success_at;
  if (ms(b.x.checked_at)<ms(a.x.checked_at) || (prior!==null&&(next===null||ms(next)<ms(prior)))) fail();
  // A retained page cannot mutate without a newer successful observation.
  if (prior!==null && next!==null && ms(prior)===ms(next) && !equal(a.map,b.map)) fail();
  // A failed check may follow intervening successful observations. Compare only successful endpoints.
  const base={source_id:ID,coverage:'first_page_only',previous_success_at:prior,current_success_at:next,current_checked_at:b.x.checked_at};
  if (b.x.status==='error') return {...base,status:'inconclusive_current_error',delta:null};
  if (prior===null) return {...base,status:'no_previous_success',delta:null};
  if (ms(prior)===ms(next)) return {...base,status:'same_observation',delta:null};
  const delta={added:[],changed:[],unchanged:[],not_observed:[]};
  for(const id of [...b.map.keys()].sort()) {
    const r=b.map.get(id), old=a.map.get(id);
    if(!old) delta.added.push(id);
    else {const changed=fields.filter(f=>r[f]!==old[f]); if(changed.length) delta.changed.push({id,fields:changed}); else delta.unchanged.push(id);}
  }
  for(const id of [...a.map.keys()].sort()) if(!b.map.has(id)) delta.not_observed.push(id);
  return {...base,status:'compared_successful_pages',delta};
}
function selfTest() {
  const t='2026-11-29T12:00:00Z', u='2026-11-30T12:00:00Z', v='2026-11-30T13:00:00Z';
  const row=(n,tag='v1.2.3',at=t)=>({id:ID+':'+n,source_id:ID,title:'LWC '+tag,url:URL+'/tag/'+tag,version:tag,published_at:'2026-11-28T00:00:00Z',observed_at:at,prerelease:false});
  const snap=(at,items,checked=at,error=null)=>({schema_version:'1.0',generated_at:checked,sources:[{id:ID,name:'Lightning Web Components releases',url:URL,collection_method:'github_releases_api',coverage:'first_page_only',page_size:20,status:error?'error':'ok',checked_at:checked,last_success_at:at,error,record_count:items.length}],items});
  const timeout={code:'timeout',message:errorMessages.timeout};
  const a=snap(t,[row(1),row(2),row(3)]), b=snap(u,[row(4,'v1.2.4',u),row(2,'v1.2.3',u),row(1,'v1.2.4',u)]);
  let n=0; const check=(f)=>{f();n++;};
  check(()=>assert.deepEqual(compareSnapshots(a,b).delta,{added:[ID+':4'],changed:[{id:ID+':1',fields:['version','url']}],unchanged:[ID+':2'],not_observed:[ID+':3']}));
  check(()=>assert.deepEqual(compareSnapshots(a,{...b,items:[...b.items].reverse()}),compareSnapshots(a,b)));
  check(()=>assert.equal(compareSnapshots(a,a).status,'same_observation'));
  check(()=>assert.equal(compareSnapshots(a,snap(t,a.items,u,timeout)).delta,null));
  check(()=>assert.equal(compareSnapshots(snap(null,[],t,timeout),b).status,'no_previous_success'));
  check(()=>assert.equal(compareSnapshots(snap(t,a.items,u,timeout),snap(v,[])).delta.not_observed.length,3));
  check(()=>assert.equal(compareSnapshots(a,snap(u,[])).delta.not_observed.length,3));
  check(()=>assert.throws(()=>compareSnapshots(b,a)));
  check(()=>assert.throws(()=>compareSnapshots(a,snap(t,[row(1)],u,timeout))));
  check(()=>assert.throws(()=>compareSnapshots(a,snap(null,[],u,timeout))));
  check(()=>assert.throws(()=>compareSnapshots(a,snap(u,[row(1,'v1.2.3',u),row(1,'v1.2.4',u)]))));
  check(()=>assert.throws(()=>compareSnapshots(a,snap(u,[{...row(1,'v1.2.3',u),body:'not allowed'}]))));
  check(()=>assert.throws(()=>compareSnapshots(a,snap(u,[{...row(1,'v1.2.3',u),url:'https://invalid.example'}]))));
  check(()=>assert.throws(()=>compareSnapshots(a,snap(t,a.items,u,{code:'timeout',message:'arbitrary text'}))));
  check(()=>assert.throws(()=>compareSnapshots(a,snap(u,[row(1)]))));
  check(()=>assert.throws(()=>compareSnapshots(a,snap(u,[row(9007199254740992,'v1.2.3',u)]))));
  return n;
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  try {
    const args=process.argv.slice(2);
    if(args.length===1 && args[0]==='--self-test') console.log(`${selfTest()} checks passed (synthetic fixtures)`);
    else if(args.length===2) {
      const load=async p=>{const bytes=await readFile(p);if(bytes.length>65536)fail();return JSON.parse(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes));};
      console.log(JSON.stringify(compareSnapshots(await load(args[0]),await load(args[1])),null,2));
    } else throw Error('usage');
  } catch { console.error('Comparison failed. Use --self-test or two reviewed snapshot JSON paths.'); process.exitCode=1; }
}

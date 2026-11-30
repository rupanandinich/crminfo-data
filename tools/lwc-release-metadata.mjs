// Public metadata-only reference collector; no private application code.
// Source: https://github.com/salesforce/lwc (MIT core; no code or release prose copied).
// Public endpoint documented at https://docs.github.com/en/rest/releases/releases#list-releases
// API terms: https://docs.github.com/en/site-policy/github-terms/github-terms-of-service#h-api-terms
// Scope: LWC open-source releases, NOT Salesforce seasonal platform releases.
// Review 2026-11-30: collect only numeric release ID, version, official URL, publication date,
// prerelease flag and observation provenance. No credentials, bodies, authors or assets.
// Single bounded page; missing observations never imply deletion. No schedule or automatic publishing.
// Live network attempt: curl --max-time 8 to API endpoint failed DNS (HTTP 000);
// web retrieval also could not access API JSON. Live data and network-path tests remain pending.
// Offline validation: 14/14 assertions executed using exact serialized function definitions
// in JS isolate; run Node CLI independently: node tools/lwc-release-metadata.mjs --self-test.
// Explicit live read only: node tools/lwc-release-metadata.mjs --collect (no file or DB writes).
// Do not use output in live UI until successful network-path tests and review.
const endpoint="https://api.github.com/repos/salesforce/lwc/releases?per_page=20&page=1";
function validTime(s){return typeof s==="string"&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().replace(".000Z","Z")===s.replace(".000Z","Z");}

function normalize(rows,observedAt,synthetic=true){
 if(!validTime(observedAt)||!Array.isArray(rows)||rows.length>20||typeof synthetic!=="boolean")throw Error("invalid batch");
 const records=[],seen=new Set(),rejected=[];
 for(const [i,x] of rows.entries()){
  if(!x||x.draft!==false||typeof x.prerelease!=="boolean"||!Number.isSafeInteger(x.id)||x.id<1||typeof x.tag_name!=="string"||!/^v?\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(x.tag_name)||x.tag_name.length>80||x.html_url!=="https://github.com/salesforce/lwc/releases/tag/"+x.tag_name||!validTime(x.published_at)||Date.parse(x.published_at)>Date.parse(observedAt)){rejected.push({index:i,reason:"invalid_release"});continue;}
  const key="salesforce-lwc-oss:"+x.id;
  if(seen.has(key)){rejected.push({index:i,reason:"duplicate_id"});continue;}
  seen.add(key);records.push({key,source_id:"salesforce-lwc-oss",version:x.tag_name,url:x.html_url,published_at:x.published_at,observed_at:observedAt,prerelease:x.prerelease,synthetic,publishable:false});
 }
 return {records,rejected,counts:{input:rows.length,accepted:records.length,rejected:rejected.length}};
}

async function collect(fetcher,observedAt,signal){
 if(!validTime(observedAt))throw Error("invalid observation time");
 const resp=await fetcher(endpoint,{method:"GET",redirect:"error",credentials:"omit",headers:{Accept:"application/vnd.github+json","X-GitHub-Api-Version":"2026-03-10"},signal});
 if(resp.status!==200)throw Error("collection_http_"+resp.status);
 if(!/^application\/json\b/i.test(resp.headers.get("content-type")||""))throw Error("unexpected content type");
 if(!resp.body?.getReader)throw Error("missing response stream");
 const reader=resp.body.getReader(), decoder=new TextDecoder("utf-8",{fatal:true});let size=0,body="";
 try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>2_000_000)throw Error("response too large");body+=decoder.decode(value,{stream:true});}body+=decoder.decode();}finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
 const out=normalize(JSON.parse(body),observedAt,false);
 return {...out,source_url:endpoint,observed_at:observedAt,coverage:"first_page_only",complete:false,status:out.rejected.length?"partial":"observed",publishable:false};
}

function reconcile(previous,current){
 if(!current||current.complete!==false||!["observed","partial"].includes(current.status)||!Array.isArray(previous)||!Array.isArray(current.records))throw Error("invalid observation");
 const map=items=>{const m=new Map();for(const x of items){if(x.source_id!=="salesforce-lwc-oss"||x.synthetic!==false||x.publishable!==false||m.has(x.key))throw Error("invalid reconciliation record");m.set(x.key,x);}return m;};
 const a=map(previous),b=map(current.records),result={added:[],changed:[],unchanged:[],not_observed:[]};
 for(const [k,v] of b){const old=a.get(k);if(!old)result.added.push(k);else result[["version","url","published_at","prerelease"].some(f=>old[f]!==v[f])?"changed":"unchanged"].push(k);}
 for(const k of a.keys())if(!b.has(k))result.not_observed.push(k);
 return result;
}

function selfTest(){
 const now="2026-11-30T13:00:00Z",item=(id,tag="v1.2.3")=>({id,tag_name:tag,html_url:"https://github.com/salesforce/lwc/releases/tag/"+tag,published_at:"2026-11-29T10:00:00Z",draft:false,prerelease:false,body:"discard me",author:{login:"discard me"}});
 const t=[],check=(name,fn)=>{if(!fn())throw Error(name);t.push(name);},throws=fn=>{try{fn();return false}catch{return true}};
 const x=normalize([item(1),item(1),{...item(2),draft:true},{...item(3),html_url:"https://evil.example/"}],now);
 check("input accounting",()=>x.counts.input===4&&x.counts.accepted===1&&x.counts.rejected===3);
 check("no prose or personal data",()=>!JSON.stringify(x).includes("discard me"));
 check("synthetic nonpublishable",()=>x.records[0].synthetic&&x.records[0].publishable===false);
 check("timestamp validity",()=>!validTime("2026-02-30T00:00:00Z")&&validTime(now));
 check("bounded page",()=>throws(()=>normalize(Array(21).fill(item(1)),now)));
 check("future event rejected",()=>normalize([{...item(1),published_at:"2026-12-01T00:00:00Z"}],now).records.length===0);
 check("bad tag rejected",()=>normalize([item(1,"../bad")],now).records.length===0);
 check("prerelease explicit",()=>normalize([{...item(1,"v1.2.3-beta.1"),prerelease:true}],now).records[0].prerelease===true);
 check("stable key and timestamps",()=>x.records[0].key==="salesforce-lwc-oss:1"&&x.records[0].observed_at===now);
 const a=normalize([item(1),item(2)],now,false).records,b=normalize([item(1,"v1.2.4"),item(3)],now,false).records,d=reconcile(a,{status:"observed",complete:false,records:b});
 check("changed added not observed",()=>d.changed.length===1&&d.added.length===1&&d.not_observed[0]==="salesforce-lwc-oss:2");
 check("idempotent",()=>reconcile(a,{status:"observed",complete:false,records:a}).unchanged.length===2);
 check("reject synthetic in live reconciliation",()=>throws(()=>reconcile(x.records,{status:"observed",complete:false,records:b})));
 check("failed run never reconciled",()=>throws(()=>reconcile(a,{status:"failed",complete:false,records:[]})));
 check("live input stays nonpublishable",()=>b.every(y=>!y.synthetic&&!y.publishable));
 return t;
}

export {normalize,collect,reconcile,selfTest};
if(process.argv[1]&&import.meta.url===new URL("file://"+process.argv[1]).href){
 if(process.argv[2]==="--self-test"){console.log(JSON.stringify(selfTest(),null,2));}
 else if(process.argv[2]==="--collect"){try{console.log(JSON.stringify(await collect(fetch,new Date().toISOString(),AbortSignal.timeout(10000)),null,2));}catch(e){console.error("Collection failed:",e.message);process.exitCode=1;}}
 else {console.error("Specify --self-test or --collect");process.exitCode=1;}
}

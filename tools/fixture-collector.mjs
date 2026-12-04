function validateRegistry(registry){
 if(registry.schema_version!==1||!Array.isArray(registry.sources)||registry.sources.length===0)throw Error("Invalid registry");
 const ids=new Set(),urls=new Set();
 for(const s of registry.sources){
 if(!/^[a-z0-9-]+$/.test(s.id)||ids.has(s.id))throw Error("Duplicate or invalid id");
 if(typeof s.name!=="string"||!s.name.trim()||!s.category||!s.description)throw Error("Missing metadata");
 if(!/^https:\/\/(?:[a-z0-9-]+\.)*salesforce\.com\/[^\s#]*$/.test(s.canonical_url)||urls.has(s.canonical_url))throw Error("Duplicate or non-allowlisted URL");
 if(s.collection_enabled!==false||s.reuse_status!=="pending_source_specific_review"||s.review_status!=="candidate"||s.terms_url!=="https://www.salesforce.com/company/legal/sfdc-website-terms-of-service/")throw Error("Source permission gate");
 ids.add(s.id);urls.add(s.canonical_url);
 }
 return ids.size;
}

function collectFixture(registry,sourceId,fixture,observedAt){
 validateRegistry(registry);
 if(!registry.sources.some(s=>s.id===sourceId))throw Error("Unregistered source");
 if(!Array.isArray(fixture)||!Number.isFinite(Date.parse(observedAt)))throw Error("Invalid fixture or date");
 const seen=new Map(), rejected=[];
 for(let i=0;i<fixture.length;i++){
 const x=fixture[i];
 if(!x||x.synthetic!==true||typeof x.id!=="string"||!/^[a-z0-9-]{1,80}$/.test(x.id)||typeof x.title!=="string"||!x.title.trim()||x.title.length>200){rejected.push({index:i,reason:"invalid_synthetic_item"});continue;}
 const key=sourceId+":"+x.id,record={key,source_id:sourceId,title:x.title.trim(),observed_at:observedAt,synthetic:true,publishable:false};
 if(seen.has(key)){rejected.push({index:i,reason:seen.get(key).title===record.title?"duplicate":"conflicting_duplicate"});continue;}
 seen.set(key,record);
 }
 return {records:[...seen.values()],rejected,counts:{input:fixture.length,accepted:seen.size,rejected:rejected.length}};
}

function reconcile(previous,current){
 if(!Array.isArray(previous)||!Array.isArray(current))throw Error("Invalid snapshots");
 const map=items=>{const m=new Map();for(const item of items){if(item.synthetic!==true||item.publishable!==false||m.has(item.key))throw Error("Invalid snapshot record");m.set(item.key,item);}return m;};
 const a=map(previous),b=map(current);const result={added:[],changed:[],unchanged:[],not_observed:[]};
 for(const [k,v] of b){if(!a.has(k))result.added.push(k);else result[a.get(k).title===v.title?"unchanged":"changed"].push(k);}
 for(const k of a.keys())if(!b.has(k))result.not_observed.push(k);
 return result;
}
export { validateRegistry, collectFixture, reconcile };

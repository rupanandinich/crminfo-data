// Offline transport-contract checks. Mock responses are never published or persisted.
import test from 'node:test';
import assert from 'node:assert/strict';
import {collect} from '../tools/lwc-release-metadata.mjs';
const now='2026-11-30T13:00:00Z';
const row={id:1,tag_name:'v1.2.3',html_url:'https://github.com/salesforce/lwc/releases/tag/v1.2.3',published_at:'2026-11-29T10:00:00Z',draft:false,prerelease:false};
const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json'}});
const run=resp=>collect(async()=>resp,now);
test('request contract and nonpublishable bounded observation',async()=>{
 const signal=AbortSignal.timeout(1000);
 const out=await collect(async(url,opts)=>{assert.equal(url,'https://api.github.com/repos/salesforce/lwc/releases?per_page=20&page=1');assert.equal(opts.method,'GET');assert.equal(opts.credentials,'omit');assert.equal(opts.redirect,'error');assert.equal(opts.signal,signal);return json([row]);},now,signal);
 assert.equal(out.status,'observed');assert.equal(out.complete,false);assert.equal(out.coverage,'first_page_only');assert.equal(out.publishable,false);assert.equal(out.records[0].publishable,false);assert.equal(out.counts.accepted,1);
});
test('partial response visibly rejected',async()=>{const out=await run(json([row,row]));assert.equal(out.status,'partial');assert.equal(out.counts.rejected,1);});
test('rate limited or unavailable response fails',async()=>{for(const status of [403,429,500])await assert.rejects(run(json([],status)),new RegExp('collection_http_'+status));});
test('unexpected content type fails',async()=>{await assert.rejects(run(new Response('<html>',{headers:{'content-type':'text/html'}})),/unexpected content type/);});
test('invalid JSON fails',async()=>{await assert.rejects(run(new Response('{',{headers:{'content-type':'application/json'}})),SyntaxError);});
test('oversized response fails',async()=>{await assert.rejects(run(new Response('x'.repeat(2000001),{headers:{'content-type':'application/json'}})),/response too large/);});
test('invalid UTF-8 fails',async()=>{await assert.rejects(run(new Response(Uint8Array.of(0xff),{headers:{'content-type':'application/json'}})),TypeError);});
test('missing body fails',async()=>{await assert.rejects(run(new Response(null,{headers:{'content-type':'application/json'}})),/missing response stream/);});
test('fetch failure propagates',async()=>{await assert.rejects(collect(async()=>{throw Error('mock network outage');},now),/mock network outage/);});

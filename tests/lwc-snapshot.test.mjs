import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { collect } from '../tools/lwc-release-metadata.mjs';
import { collectSnapshot, successfulSnapshot } from '../tools/lwc-snapshot.mjs';

const first = '2026-11-17T12:00:00Z';
const later = '2026-11-18T12:00:00Z';
const release = {
  id: 753, tag_name: 'v1.3.0', html_url: 'https://github.com/salesforce/lwc/releases/tag/v1.3.0',
  published_at: '2026-11-15T00:00:00Z', prerelease: false, draft: false,
  body: 'private fixture text', author: { login: 'private fixture author' }, assets: ['private fixture asset'],
};
const json = (rows, status = 200, mime = 'application/json; charset=utf-8') =>
  new Response(JSON.stringify(rows), { status, headers: { 'content-type': mime } });
const attempt = (fetcher, previous, checkedAt = first) =>
  collectSnapshot({ fetcher, previous, checkedAt, now: () => checkedAt });
const success = () => attempt(() => json([release]));

test('public view contains only reviewed fields and independently constructed titles', async () => {
  const candidate = await attempt((url, opts) => {
    assert.equal(opts.headers['User-Agent'], 'CRMInfo-public-release-metadata/0.4');
    return json([release]);
  });
  const [source] = candidate.sources;
  assert.deepEqual([source.record_count,source.checked_at,source.last_success_at,source.status,source.error],
    [1,first,first,'ok',null]);
  assert.deepEqual(candidate.items[0], {
    id: 'salesforce-lwc-oss:753', source_id: 'salesforce-lwc-oss', title: 'LWC v1.3.0',
    version: release.tag_name, url: release.html_url, published_at: release.published_at,
    observed_at: first, prerelease: false,
  });
  assert.doesNotMatch(JSON.stringify(candidate), /private fixture/);
});

test('failed first observation reports HTTP status and no last-success timestamp', async () => {
  const out = await attempt(() => json({ message: 'private fixture response' },429));
  assert.equal(out.sources[0].error.code,'http_429');
  assert.equal(out.sources[0].last_success_at,null);
  assert.equal(out.sources[0].record_count,0);
  assert.deepEqual(out.items,[]);
  assert.doesNotMatch(JSON.stringify(out),/private fixture/);
});

test('rejected, duplicate or malformed pages preserve the actual last verified rows', async () => {
  const previous = await success();
  const wrongURL = { ...release, html_url: 'https://untrusted.example' };
  for (const [fetcher,code] of [
    [() => json([wrongURL]), 'partial_response'],
    [() => json([release,release]), 'partial_response'],
    [() => json([release,wrongURL]), 'partial_response'],
    [() => json([],200,'application/json-seq'), 'invalid_response'],
    [() => new Response('private fixture text',{headers:{'content-type':'application/json'}}), 'invalid_response'],
    [() => { throw new DOMException('timeout details','TimeoutError'); }, 'timeout'],
    [() => { throw new TypeError('fetch failed'); }, 'network_error'],
  ]) {
    const now = await attempt(fetcher,previous,later);
    assert.equal(now.sources[0].status,'error');
    assert.equal(now.sources[0].error.code,code);
    assert.equal(now.sources[0].checked_at,later);
    assert.equal(now.sources[0].last_success_at,first);
    assert.deepEqual(now.items,previous.items);
    assert.doesNotMatch(JSON.stringify(now),/private fixture|timeout details|untrusted/);
  }
});

test('null or undefined transport rejections retain the last successfully observed page', async () => {
  const previous = await success();
  for (const reason of [null, undefined]) {
    const current = await attempt(() => Promise.reject(reason), previous, later);
    const [state] = current.sources;
    assert.equal(state.status, 'error');
    assert.deepEqual(state.error, { code: 'invalid_response', message: 'The response could not be validated.' });
    assert.equal(state.checked_at, later);
    assert.equal(state.last_success_at, first);
    assert.deepEqual(current.items, previous.items);
  }
});

test('a valid empty page is observed as empty and recovery refreshes its timestamp', async () => {
  const failed = await attempt(() => json(null,503));
  const fixed = await attempt(() => json([]),failed,later);
  assert.deepEqual(fixed.items,[]);
  assert.equal(fixed.sources[0].last_success_at,later);
  assert.equal(fixed.sources[0].status,'ok');
  assert.equal(fixed.sources[0].error,null);
  assert.equal(fixed.sources[0].coverage,'first_page_only');
});

test('failure after failure retains the last success and discards extra stored text', async () => {
  const previous = await success();
  const failed = await attempt(() => json(null,500),previous,later);
  failed.items[0].title='private fixture tampering';
  failed.items[0].body='private fixture prose';
  const next = await attempt(() => json(null,403),failed,'2026-11-19T12:00:00Z');
  assert.deepEqual(next.items,previous.items);
  assert.doesNotMatch(JSON.stringify(next),/private fixture/);
  assert.equal(next.sources[0].last_success_at,first);
});

test('invalid last-good provenance and backward attempts fail before sending a request', async () => {
  const previous = await success();
  const fetcher = () => { assert.fail('unexpected source request'); };
  await assert.rejects(attempt(fetcher,previous,'2026-11-16T01:00:00Z'),/invalid previous/);
  previous.items[0].url='https://untrusted.example';
  await assert.rejects(attempt(fetcher,previous,later),/invalid release/);
});

test('synthetic input and unverified or inconsistent source observations cannot become public rows', async () => {
  const observed = await collect(() => json([release]),first);
  for (const changed of [
    {...observed,source_url:'https://untrusted.example'},
    {...observed,counts:{input:20,accepted:1,rejected:0}},
    {...observed,records:[{...observed.records[0],synthetic:true}]},
    {...observed,records:[{...observed.records[0],observed_at:later}]},
  ]) assert.throws(() => successfulSnapshot(changed,later));
});

test('stored R0.4 candidate conforms to the same checked bounded contract', async () => {
  const saved = JSON.parse(await readFile(new URL('../snapshots/lwc-releases.json',import.meta.url),'utf8'));
  const [source] = saved.sources;
  assert.equal(source.status,'ok');
  assert.equal(source.record_count,saved.items.length);
  assert.ok(saved.items.length <= 20);
  const verify = await attempt(() => json(null,503),saved,source.checked_at);
  assert.deepEqual(verify.items,saved.items);
});

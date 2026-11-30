import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { collect, endpoint, normalize, validTime } from './lwc-release-metadata.mjs';

const source = {
  id: 'salesforce-lwc-oss',
  name: 'Lightning Web Components releases',
  url: 'https://github.com/salesforce/lwc/releases',
  collection_method: 'github_releases_api',
  coverage: 'first_page_only',
  page_size: 20,
};

function projectItems(records, observedAt, fromObservation) {
  if (!Array.isArray(records) || records.length > source.page_size) throw Error('invalid records');
  // Apply the collector's ID, tag, canonical URL, date, duplicate and prerelease checks
  // again at the point where previously stored or reviewed input enters the public file.
  const rows = records.map(record => {
    const key = fromObservation ? record.key : record.id;
    if (record.source_id !== source.id || record.observed_at !== observedAt ||
        !/^salesforce-lwc-oss:[1-9]\d*$/.test(key) ||
        (fromObservation && (record.synthetic !== false || record.publishable !== false))) {
      throw Error('invalid provenance');
    }
    return {
      id: Number(key.split(':')[1]), tag_name: record.version, html_url: record.url,
      published_at: record.published_at, draft: false, prerelease: record.prerelease,
    };
  });
  const checked = normalize(rows, observedAt, false);
  if (checked.rejected.length) throw Error('invalid release fields');
  return checked.records.map(record => ({
    id: record.key, source_id: source.id, title: 'LWC ' + record.version,
    url: record.url, version: record.version, published_at: record.published_at,
    observed_at: observedAt, prerelease: record.prerelease,
  })).sort((a, b) => Date.parse(b.published_at) - Date.parse(a.published_at) || a.id.localeCompare(b.id));
}

function snapshot(checkedAt, lastSuccess, items, error, generatedAt) {
  if (!validTime(checkedAt) || !validTime(generatedAt) || Date.parse(checkedAt) > Date.parse(generatedAt)) {
    throw Error('invalid snapshot timestamps');
  }
  return {
    schema_version: '1.0', generated_at: generatedAt,
    sources: [{ ...source, status: error ? 'error' : 'ok', checked_at: checkedAt,
      last_success_at: lastSuccess, error, record_count: items.length }],
    items,
  };
}

export function successfulSnapshot(observation, generatedAt) {
  const { records, counts, observed_at: at } = observation;
  if (observation.source_url !== endpoint || observation.status !== 'observed' ||
      observation.complete !== false || observation.coverage !== 'first_page_only' ||
      observation.publishable !== false || observation.rejected?.length !== 0 ||
      counts?.rejected !== 0 || !Array.isArray(records) ||
      counts.input !== records.length || counts.accepted !== records.length) throw Error('invalid observation');
  return snapshot(at, at, projectItems(records, at, true), null, generatedAt);
}

function previousSuccess(previous, checkedAt) {
  if (previous == null) return { lastSuccess: null, items: [] };
  const state = previous.sources?.[0];
  if (previous.schema_version !== '1.0' || previous.sources?.length !== 1 || state?.id !== source.id ||
      state.url !== source.url || state.collection_method !== source.collection_method ||
      state.coverage !== source.coverage || state.page_size !== source.page_size ||
      !['ok', 'error'].includes(state.status) || !validTime(state.checked_at) ||
      Date.parse(checkedAt) < Date.parse(state.checked_at) ||
      !Array.isArray(previous.items) || state.record_count !== previous.items.length) throw Error('invalid previous snapshot');
  const at = state.last_success_at;
  if (at === null && state.status === 'error' && previous.items.length === 0) return { lastSuccess: null, items: [] };
  if (!validTime(at) || Date.parse(at) > Date.parse(state.checked_at) ||
      (state.status === 'ok' && state.checked_at !== at)) throw Error('invalid previous success time');
  return { lastSuccess: at, items: projectItems(previous.items, at, false) };
}

function publicError(reason) {
  const message = typeof reason?.message === 'string' ? reason.message : '';
  const code = /^collection_http_(\d{3})$/.exec(message)?.[1];
  if (code) return { code: 'http_' + code, message: 'GitHub returned HTTP ' + code + '.' };
  if (message === 'partial') return { code: 'partial_response', message: 'Some releases failed validation.' };
  if (reason?.name === 'TimeoutError' || reason?.name === 'AbortError') {
    return { code: 'timeout', message: 'The GitHub request timed out.' };
  }
  if (message === 'fetch failed') return { code: 'network_error', message: 'GitHub could not be reached.' };
  return { code: 'invalid_response', message: 'The response could not be validated.' };
}

export async function collectSnapshot({ fetcher = fetch, previous = null,
  checkedAt = new Date().toISOString(), signal = AbortSignal.timeout(10000),
  now = () => new Date().toISOString() } = {}) {
  const prior = previousSuccess(previous, checkedAt);
  try {
    const observation = await collect(fetcher, checkedAt, signal);
    if (observation.status === 'partial') throw Error('partial');
    return successfulSnapshot(observation, now());
  } catch (reason) {
    return snapshot(checkedAt, prior.lastSuccess, prior.items, publicError(reason), now());
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [action, previousPath, ...extra] = process.argv.slice(2);
  if (action !== '--collect' || extra.length) {
    console.error('Usage: node tools/lwc-snapshot.mjs --collect [previous-snapshot.json]');
    process.exitCode = 2;
  } else {
    try {
      const previous = previousPath ? JSON.parse(await readFile(previousPath, 'utf8')) : null;
      const candidate = await collectSnapshot({ previous });
      console.log(JSON.stringify(candidate, null, 2));
      if (candidate.sources[0].status === 'error') process.exitCode = 1;
    } catch {
      console.error('Could not validate input or produce a snapshot.');
      process.exitCode = 1;
    }
  }
}

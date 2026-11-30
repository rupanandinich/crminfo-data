# LWC release metadata review

## Source and fields

The Salesforce-maintained Lightning Web Components repository publishes open-source framework releases. A version appearing here establishes a release in that repository. It does not establish a seasonal Salesforce platform change, an org rollout date or required administrator action. [Salesforce LWC repository](https://github.com/salesforce/lwc)

The GitHub Releases API permits unauthenticated reads of published releases from public repositories. API use is subject to GitHub’s terms and primary and secondary rate limits. This collection uses a single fixed first-page GET with a maximum of 20 results, an identifying User-Agent, omitted credentials, refused redirects, a response-size cap and a deadline. It has no automatic retry or scheduler. [Release endpoint](https://docs.github.com/en/rest/releases/releases#list-releases) · [API terms](https://docs.github.com/en/site-policy/github-terms/github-terms-of-service#h-api-terms) · [Rate limits](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api)

The source-specific review covers a small linked index of factual public release identifiers, version tags, canonical release URLs, publication timestamps and prerelease flags. CRMInfo supplies the observation time and constructs each title from the tag. The repository identifies its core code license as MIT. This collection uses no code or copied release prose and relies on no license to republish content supplied by users. Authors, assets, descriptions, notes and customer data are discarded. Reassess this scope before adding fields or automated refreshes. The other source-directory entries retain their existing collection settings.

## First snapshot

One anonymous request to `https://api.github.com/repos/salesforce/lwc/releases?per_page=20&page=1` started at `2026-11-30T17:57:00.661Z`. GitHub returned HTTP 200, JSON, server time `2026-11-30T17:57:03Z`, rate limit 60 and remaining 59. The existing collector accepted all 20 rows and rejected zero. All 20 had `prerelease: false`. The latest publication on this page was v9.6.1 on 2026-11-23 at 16:25:07 UTC. [Official v9.6.1 release](https://github.com/salesforce/lwc/releases/tag/v9.6.1)

The single live request ran through the baseline collector at `248cd68c3264c94bfff7558d85d65ff8b9e4df6d` with an explicit User-Agent, a 15-second timeout and the process’s standard proxy settings. Only its filtered observation was retained for conversion. The public projection in `snapshots/lwc-releases.json` was produced from that same observation. The revised transport parser and failure paths were exercised offline with Response fixtures. The CLI defaults to 10 seconds.

## Refresh and failure behavior

From the data repository, manually prepare a new local candidate using the previously reviewed file. Preserve the command’s exit status and inspect the candidate before replacing any published snapshot.

```sh
node tools/lwc-snapshot.mjs --collect snapshots/lwc-releases.json > candidate.json
```

A fully valid page sets `status` to `ok`, updates `last_success_at` and records the page, including a valid empty page. Partial or invalid responses, timeouts, rate limits and HTTP failures set `status` to `error` and advance only the check time. They preserve validated previous items and their original observation time. The first failed attempt has no items and a null last-success timestamp. An error candidate produces exit 1. An invalid previous file fails before a request and produces no candidate. The CLI writes candidate JSON to stdout and does not update any deployed data.

The first page is a bounded observation. An absent tag carries no deletion implication. The bundled file gives the time of the last check, last successful observation and assembly of the snapshot. It has no scheduled refresh interval.

## Executed checks

On Node 24.22.3, `node --test tests/*.test.mjs` passed all 18 reported tests, including the original fixture suite. `node tools/lwc-release-metadata.mjs --self-test` passed all 14 collector assertions. `python -m unittest discover -s tests -p 'test_*.py'` passed the registry test. These checks cover scoped projections, deterministic titles, unsafe URLs, duplicate or malformed input, unsupported MIME types, chronology, failure retention, rate limiting and recovery from a first failure. Transport errors and malformed responses were simulated.

A separate review reproduced a failure when a transport rejected its promise with null or undefined. The public error mapper now accepts either value and emits its generic validation error while retaining the last successful page. After the fix, `node --test tests/lwc-http.test.mjs tests/lwc-snapshot.test.mjs` passed 18/18 targeted checks. The 7,454-byte observed snapshot retained SHA-256 `3235aea76835683721708e97cba1baffd692ffcaaf409210e0035e4c50528623`.

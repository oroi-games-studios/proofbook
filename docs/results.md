# Results

Results are never written on a page. They are read from the newest run, each time somebody looks.

## The states

| State | It means |
|---|---|
| pass | Every check of the requirement has a result, and all pass |
| fail | At least one check fails |
| not run | At least one check has no result, or only a stale one, and none fails |
| no check | No row names the requirement |

```bash
npx proofbook status                 # every requirement and its state
npx proofbook show SHLIST            # one page, with the tests that decided each state
```

## When a result goes stale

A result carries the fingerprint of the request it was made for. Reword the request, and the old result counts as not
run, with the reason "stale".

The run also keeps a hash of the files each subject is made from (`sources` in the extension). `prove --stale` makes
again what was reworded, what was never made, and what changed underneath:

```bash
npx proofbook prove my-product --stale
npx proofbook prove my-product --failing
```

**Only `prove --stale` looks at the files.** `status` and the site cannot: there, a result made before a change to the
code still shows as it was. And the wording of a *requirement* is not part of any fingerprint. When you change what a
requirement promises, change its check too.

## Where results go

| Named in | As |
|---|---|
| `PROOFBOOK_RESULTS_DIR`, `PROOFBOOK_RESULTS_S3` in the environment | A folder, or an S3 prefix |
| `results` in `proofbook.config.json` | A folder, or `s3://bucket/prefix` |
| `validation/source.json` beside the pages | `{ "dir": "…" }`, or `{ "s3": "…", "profile": "…" }` |
| Nothing | `.results/` beside `proofbook.config.json` |

S3 is read and written through the `aws` command, with your own profile or `PROOFBOOK_AWS_PROFILE`.

Each product proved makes one run, a folder named by when it started:

| File | What it is |
|---|---|
| `latest.json` | Beside the runs: the newest run of each suite |
| `<run>/run.json` | The product, its version and commit, whether anything was uncommitted, and the extensions |
| `<run>/proof/<product>.json`, `<run>/play/<product>.json` | The reports: one entry for each request |
| `<run>/artifacts/<id>/record.json` | Everything about one request: its inputs, its checks, how it ended |
| `<run>/artifacts/<id>/*.png` | The pictures |
| `<run>/report.html` | All of it, for a person to read |

A published run is never overwritten, and `latest.json` changes last. Proving one request leaves the others standing:
their results are carried over, and each names the run it came from.

## Tests you already have

Name the requirement in the test's own name:

```js
test('keeps a line when the app is closed [SHLIST-R1]', () => {});
```

Name the test in the page. A row names one test, or the start of a set: everything up to a full stop.

```markdown
| SHLIST-R1 | unit test | `List` |
```

Then have your runner write JUnit XML, and bring it in:

```bash
npx proofbook import junit junit.xml --product shoplist
npx proofbook import junit api.xml --product shoplist --suite shoplist-api
```

A test is known by its `classname` and `name` with a full stop between them, and without the tag. `import` warns about
a tagged test that no row reaches. It refuses a tag no page holds. Give each test runner a `--suite` of its own, or the
second report takes the first one's place.

## Metrics

A `metric` row names a channel, a metric and a target: `Store / Wishlists >= 1000`. Its readings are in
`<folder>/<product>/analytics.json`:

```json
{ "readings": [{ "date": "2030-01-15", "channel": "Store", "metric": "Wishlists", "value": 1240 }] }
```

```bash
npx proofbook metrics --marketing ../marketing --dry
npx proofbook metrics --marketing ../marketing
```

The newest reading decides. A metric with no reading is not run.

## The report format

Anything can publish a result, and a check that a person made has to. Put a report in a folder, in a folder of its
kind:

```text
playtest-1/
  run.json                  { "run": "2030-01-15-playtest", "date": "2030-01-15T10:00:00Z" }
  playtest/shoplist.json
```

```json
{
  "format": "proofbook-test-report/v1",
  "tests": [
    {
      "name": "Five shoppers, each with a basket in one hand, add one thing to the list",
      "outcome": "pass",
      "requirements": ["SHLIST-R6"],
      "detail": "Four of five within two seconds"
    }
  ]
}
```

`name` is the check, exactly as the page writes it. `outcome` is `pass`, `fail` or `skip`.

```bash
npx proofbook results playtest-1     # what it would settle
npx proofbook publish playtest-1
```

## In continuous integration

```yaml
- uses: actions/checkout@v5
- uses: actions/setup-node@v5
  with: { node-version: 22 }
- run: npm ci
- run: npx playwright install --with-deps chromium
- run: npx proofbook check
- run: npx proofbook conformance my-product
- run: npx proofbook prove my-product
- uses: actions/upload-artifact@v4
  if: always()
  with: { name: proof, path: .results, include-hidden-files: true }
```

`check`, `conformance` and `prove` each end with code 1 when something fails.

## The site

The pages as a site, with each result beside its promise:

```bash
npx proofbook init --site
```

It writes three files and a `package.json` into the folder of pages. There, run `npm install` and `npm run dev`. The
site is [Astro](https://astro.build) with [Starlight](https://starlight.astro.build). At `/canvas/` it lays all of them
out as cards: see [the canvas](canvas.md).

On your machine it reads the results as each page opens. A built site (`npm run build`) has no results unless you set
`results: true` in `astro.config.mjs`, which copies the newest runs from a local results folder into it, pictures
included. **Leave it out where the site is public and the product is not.**

`brand/tokens.json` beside the pages sets the site's colours. Copy `src/site/tokens.json` from this package to start
from. Diagrams (`mermaid` blocks) are drawn by a script the browser loads from a public address.

### Names of its own

The site's classes, its custom properties, the formats `proofs --json` and `plays --json` print and the environment
variables start with `proofbook`. A team whose pages and tools already use another word sets `"prefix": "acme"` in
`site.config.json`, and all of them start with that. `src/styles/site.css` beside the pages takes the place of the
package's stylesheet. `npx proofbook tokens` writes the colours to `mockups/_shared/tokens.css`, for mockups to draw
with.

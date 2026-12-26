# Contributing

Thank you for looking. Bug reports, kits, better guides and new checks are all welcome.

## Set up

```bash
git clone https://github.com/oroi-games-studios/proofbook.git
cd proofbook
npm install
npx playwright install chromium
npm test
npm run examples
```

You need Node 22 or newer and Python 3.9 or newer. The C# test needs the .NET SDK, and is skipped without it.

| Command | What it runs |
|---|---|
| `npm test` | The core, the pages' checker, the conformance test against extensions that lie, and the guides against the code |
| `npm run examples` | Each example in a repository of its own, with the packed tool installed, then broken on purpose |
| `npm run examples -- --site` | The same, and builds an example's pages as a site |

## Where things are

| Folder | What it holds |
|---|---|
| `src/core/` | Requests, the connection to extensions, drivers, picture checks, results, the conformance test |
| `src/kit-web/` | The web kit |
| `src/docs/` | The reader and checker of the pages, and matching results to requirements |
| `src/site/` | The pages as a site |
| `src/site/canvas/` | The canvas in the browser. `src/docs/cards.mjs` reads what it shows, and `src/docs/boards.mjs` keeps the boards |
| `sdk/` | Helpers for extensions in Python and C# |
| `template/`, `template-site/` | What `proofbook init` writes |
| `docs/`, `skills/` | The guides, and the skills for agents |
| `examples/` | Two products, each with its pages and its extension |

## The rules

1. **The core decides, and the extension reports.** A change that lets an extension say what passed will not be taken.
2. **Nothing passes by default.** What was not measured is listed for a person. What cannot be made fails, and says
   why. An unknown field is an error.
3. **A new check comes with a planted fault it catches** and a good example it lets through.
4. **A new conformance test comes with an extension that lies in just that way.** `test/core.test.mjs` has eleven.
5. **The protocol changes slowly.** Add a field that old extensions can leave out. Raise its version only when an
   extension that was right would no longer be.
6. **The core names no product and no engine.** What is special to one belongs in a kit or an extension.
7. **The guides change in the same commit.** Their examples are run by the tests.

## Reporting a bug

Say what you asked for, what you expected, and what came back. `record.json` in the run's `artifacts/<id>/` usually
holds all three. Read it before you share it: it holds your product's words and screens.

A check that passed on a broken product is the most serious bug there is here. Please say so in the title.

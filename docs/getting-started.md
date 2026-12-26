# Getting started

By the end of this page one promise about your product is written down and proved. It takes a web app. For anything
else, do steps 1 and 2 here, then follow [any language](extensions/any-language.md).

You need Node 22 or newer, and git.

## 1. Install it in your product's repository

```bash
npm install --save-dev github:oroi-games-studios/proofbook playwright
npx playwright install chromium
npx proofbook init
```

`init` writes these, and refuses if any of them is there already:

| File | What it is |
|---|---|
| `proofbook.config.json` | Where the pages are, where results go, and which extension serves the product |
| `design/` | The pages: who the product is for, and what it promises them |
| `proof/extension.mjs` | The extension: what your product can show, and how to tell which state it is in |
| `proof/known.json` | Requests whose answer you know, which test the extension |
| `proof/planted/` | Pages with faults planted in them, for those tests |
| `app/index.html` | A stand-in for your app. Delete it when yours is in place |
| `VERSION` | Your product's version, one line |

## 2. See it work

```bash
npx proofbook check
npx proofbook conformance my-product
npx proofbook prove my-product
```

- `check` reads the pages and says what is wrong with how they are written.
- `conformance` tests the extension. Run it before you believe a result.
- `prove` makes every check the pages ask for, and keeps the results in `.results/`. Add that folder to `.gitignore`.

Open `.results/<run>/report.html` to see the pictures.

## 3. Point it at your app

Change `my-product` to your product's name, in lower case with hyphens, in `proofbook.config.json` and in the folder
`design/products/my-product/`. Then change `app` in `proof/extension.mjs` to one of these:

```js
app: { dir: 'dist' },                                                     // a folder of built files
app: { command: ['npm', 'run', 'dev'], url: 'http://localhost:5173' },    // a server to start
```

## 4. Name one screen and one state

A state is a moment you can name and test. Say how to set it out, and how to tell that it holds:

```js
subjects: {
  'screen:basket': {
    path: '/basket',
    sources: ['src'],
    states: {
      'two-things': {
        set: async (page) => { /* put two things in the basket */ },
        holds: async (page) => (await page.getByRole('listitem').count()) === 2,
      },
    },
  },
},
```

`holds` is the important half. The core does not believe that a state was reached until `holds` says so.

## 5. Write the promise and ask for its proof

```bash
npx proofbook new feature my-product/the-basket --key MPBASKET
```

Fill in the page it writes. [Writing pages](writing-pages.md) says how. Ask for a picture in its front matter:

```yaml
proof:
  - id: MPBASKET-P1
    subject: screen:basket
    show: The basket with two things in it
    kind: still
    settings: { state: two-things, screens: supported }
```

Then name it as the check of a requirement:

```markdown
- **MPBASKET-R1** (must · owner) The basket shows everything in it and what it costs, on a phone and on a desktop.

| Req | Way | Check |
|---|---|---|
| MPBASKET-R1 | picture | MPBASKET-P1 |
```

And prove it:

```bash
npx proofbook index
npx proofbook check
npx proofbook prove MPBASKET-P1
npx proofbook status
```

## 6. Break it on purpose

Change the app so that the promise is broken, and prove it again. If it still passes, the check proves nothing yet.
This takes a minute, and it is the best habit the tool can give you. [Choosing checks](choosing-checks.md) says what
to do when it passes.

## Next

- [Ask for a run](asking-for-runs.md), to prove that a flow works and not only that a screen looks right.
- [Bring in the tests you have](results.md#tests-you-already-have).
- [Read the pages as a site](results.md#the-site), with each result beside its promise.
- [See all of it on one board](canvas.md).

# Proofbook

Write down what your product promises. Then prove it, by using the product itself.

A page says what a feature does for a person, as requirements with ids. Each requirement names the check that proves
it. Proofbook makes that check from the real product, judges it, and shows the result beside the promise.

```markdown
- **SHLIST-R1** (must · owner) A thing added to the list is still on it when the app is closed and opened again.

| Req | Way | Check |
|---|---|---|
| SHLIST-R1 | autoplay | SHLIST-A1 |
```

```text
$ npx proofbook prove shoplist
pass  SHLIST-P1     4 pictures
pass  SHLIST-A1     complete in 3 steps
FAIL  SHLIST-A2     Ticks it: did not see "milk-ticked"
```

It has two kinds of proof:

- **Lookbook** proves how a product looks. It pictures a screen, a level or an asset in a named state, on every screen
  size you support, and measures the colours, the type and the layout.
- **The Proving ground** proves how a product works. It plays a level or walks a flow to the end your page names: by a
  script, a recorded line, a search for a way to win, or random input.

Your own unit tests count too. Any runner that writes JUnit XML can settle a requirement.

## How it fits together

The tool lives here. What only your product knows lives with your product, as an **extension** in its own repository.

| Layer | Lives in | Knows |
|---|---|---|
| The core | This repository | Requests, drivers, limits, checks, records, results. It decides what passed |
| A kit | This repository, or anyone's | How one engine or platform is started, driven and pictured. The web kit is here |
| Your extension | Your product's repository | Your screens, levels and flows, and how to tell which state each is in |
| Your pages | Your repository, or another | What you promise, and which check proves it |

An extension is a JavaScript module, or a program in any language that answers JSON messages. There are helpers for
Python and C#. [The architecture](docs/architecture.md) says why the lines are drawn there.

## Start

You need Node 22 or newer. In your product's repository:

```bash
npm install --save-dev github:oroi-games-studios/proofbook playwright
npx playwright install chromium
npx proofbook init
npx proofbook conformance my-product
npx proofbook prove my-product
```

[Getting started](docs/getting-started.md) goes through it step by step.

## The guides

| To | Read |
|---|---|
| Prove a first promise | [Getting started](docs/getting-started.md) |
| Understand the design | [The architecture](docs/architecture.md) |
| Write pages that can be proved | [Writing pages](docs/writing-pages.md) |
| Pick checks that would really fail | [Choosing checks](docs/choosing-checks.md) |
| Ask for a picture, and set your look | [Lookbook: asking for pictures](docs/asking-for-pictures.md) |
| Ask for a run | [The Proving ground: asking for runs](docs/asking-for-runs.md) |
| Write an extension for your product | [Writing an extension](docs/extensions/README.md) |
| … for a web app | [The web kit](docs/extensions/web.md) |
| … in Python, C# or any language | [Any language](docs/extensions/any-language.md) |
| … for Unity, Unreal, Godot, Blender, a phone or a service | [By engine](docs/extensions/engines.md) |
| Share what you wrote for an engine | [Writing a kit](docs/extensions/writing-a-kit.md) |
| Look up a call | [The protocol](docs/protocol.md) |
| Read, publish and track results | [Results](docs/results.md) |
| See a whole product at once | [The canvas](docs/canvas.md) |
| Know what it cannot do | [Limits](docs/limits.md) |

## The examples

| Example | Made with | Its extension |
|---|---|---|
| [shoplist](examples/shoplist) | A web app | [JavaScript, on the web kit](examples/shoplist/proof/extension.mjs) |
| [maze](examples/maze) | A Python game | [Python, on the bare protocol](examples/maze/proof/extension.py) |

`node test/examples.mjs` copies each into a repository of its own, installs the packed tool there and proves it. Then
it breaks each product on purpose, eight ways in all, and fails unless the proof notices every time.

## With an agent

[`skills/`](skills/README.md) holds seven skills for Claude Code and other agents: six that make pages better, and one
that writes an extension. Copy the ones you want into your repository's `.claude/skills/`.

## Help

[CONTRIBUTING.md](CONTRIBUTING.md) says how to work on the tool. The licence is [MIT](LICENSE).

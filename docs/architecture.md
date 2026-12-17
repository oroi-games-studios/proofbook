# The architecture

## The layers

```text
  your pages            what you promise, and which check proves it
      │  requests
      ▼
  the core              chooses inputs, sets limits, measures, judges, records, publishes
      │  the protocol: "start this", "apply that", "what state is it in?"
      ▼
  a kit (optional)      starts, drives and pictures one engine or platform
      ▼
  your extension        your screens, levels, flows and states
      ▼
  your product          unchanged
```

**The core** is this package. It is the same for every product and every engine.

**A kit** holds what every product on one platform needs. The web kit starts a browser, holds its clock still, sends
it input and reads its layout. A kit is optional: an extension may speak the protocol itself.

**Your extension** holds what only your product knows. It lives in your product's repository, changes in the same
commit as the product, and is versioned with it.

**Your pages** may lie in the product's repository or another. `pages` in `proofbook.config.json` is a folder, a
`requirements.json` file, or the address of one that a site serves.

## The rule that draws the lines

**The extension says what happened. The core decides what it means.**

An extension never says "pass". It says "the state is now this, and the game says it was won". The core compares that
with what the page asked for:

| The extension | The core |
|---|---|
| Lists its subjects, and the states and settings each takes | Refuses a request for anything not listed, before it starts anything |
| Applies one input and reports the state after it | Chooses the next input, and decides when the run is over |
| Reports `win`, `lose`, `complete` or nothing yet | Decides whether that is what the page asked for |
| Writes a picture | Measures the picture |
| Reports the boxes of the text and controls | Decides what overlaps, is cut off or is too small |
| Names the files a subject is made from | Hashes them, and knows when a result is stale |

So different people can write extensions, and every result still means the same thing. It also keeps an extension
small.

## Why an extension is tested

One thing is left to trust: that the extension tells the truth about its product. An extension that always answers
"won" would make every check pass. So `proofbook conformance` tests each one before anyone believes it, and fails an
extension that has never shown a failure. [Writing an extension](extensions/README.md#5-test-the-extension) says how.

## Why a protocol and not a library

A game engine, a Python program and a browser share no library. They can all read and write a line of JSON. So the
contract between the core and an extension is [a protocol](protocol.md), and a JavaScript extension is the same calls
without the wire. The protocol has a version. The core refuses an extension that speaks another, so a change to one
never quietly changes what the other's results mean.

## What goes where

| You want to add | Put it in |
|---|---|
| A screen, a level, a flow, a state | Your extension |
| A way to start, drive or picture an engine that others use too | [A kit](extensions/writing-a-kit.md) |
| A new measurement of a picture, a driver, an ending | The core: [contribute it](../CONTRIBUTING.md) |
| A rule of your brand | [Your brand page](asking-for-pictures.md#your-look) |
| A promise | [A page](writing-pages.md) |

## Several products, several extensions

`proofbook.config.json` may name several products, and several extensions for one. Two extensions of one product never
list the same subject. The core refuses to start if they do, since nobody could say which one a result came from.

## What it costs your product

Nothing a customer can notice. The extension is development code, like a test. Keep it out of what you ship, and have
your build check that it stays out: [by engine](extensions/engines.md#keeping-it-out-of-what-you-ship).

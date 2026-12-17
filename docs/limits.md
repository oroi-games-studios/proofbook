# Limits

What this version does not do. A request for any of it fails and says so. It never passes.

## In the format, and not made yet

A page may already ask for these. `check` warns, and `prove` fails them with the reason.

| Asked for with | What it would be |
|---|---|
| `kind: turntable`, `kind: video` | A model turned round, or a moving picture |
| `kind: walkthrough`, `critique` | Every step of a flow pictured and laid out, and judged for the person walking it |
| `script`, `at`, `sound` on a picture | A picture or a film of a run |
| `audience`, `placement` | A picture judged for the people it is made for |
| `message:`, `media:` subjects | Emails and notifications, and finished files |
| `driver: agent`, `walk` | An AI agent walking a flow as a person would |
| `driver: ai`, `settings.seeds`, `expect.rate`, `median`, `mean`, `measure` | Many runs, judged together, for balance |
| `compare` | One run played on two builds, step by step |
| `expect.timing`, `expect.lost`, `events.<name>.perSecond` | How long things take, and where a walker gets lost |

## What no version can tell you

- **Whether it is good.** A passing picture is whole, readable and in your colours. It may still be ugly.
- **Whether you asked the right question.** The tool proves what the page asks.
  [Break the product](choosing-checks.md#break-it-on-purpose) to find out.
- **What only a real device shows**: a real camera, a push to a closed app, a real payment, a store's own sheets.
- **How it holds under load.**

## What to know about this version

- **An extension is trusted to tell the truth about its product.** The conformance test finds extensions that are
  wrong. It is not a defence against one written to deceive.
- **A solver searches breadth first**, through the protocol, one move at a time. It suits puzzles with thousands of
  states, not millions. Past `steps` or `length` it fails, and says how far it got.
- **Requests are made one after another.**
- **A published result is filed by time**, and names its version. There is no view by version.
- **Uncommitted changes are marked, not refused.** `dirty` is true in `run.json` when anything was uncommitted.
- **The web kit drives Chromium only**, and has no solver.
- **Unity, Unreal, Godot, Blender and phone kits do not exist yet.** [By engine](extensions/engines.md) says how to
  write an extension for each. Those routes are advice: only the C# and Python helpers are tested here.
- **It is developed on macOS and tested on Linux.** Windows is untried.

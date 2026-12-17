# Writing a kit

A kit is what is left of an extension when you take the product out. Write an extension for one product first, and a
second for another. What the two share is the kit.

## Where the line goes

| In the kit | In the product's extension |
|---|---|
| Starting and stopping the engine | Which build to start |
| Holding its clock, randomness and network still | The seed's way into its own systems |
| Sending input | What an input means, where it is more than a press |
| Taking a picture, reading the layout and the faces | Names on its elements |
| Keeping sessions, refusing what is not known | Subjects, states, scripts, recorded lines, planted faults |

If a product has to change the kit to use it, the line is in the wrong place. Give the kit a function to call instead,
as the web kit calls `prepare`, `set` and `holds`.

## The shape that works

A kit is one function. It takes what the product says about itself, and gives an extension:

```js
import { defineExtension, Refused } from '@oroi-games-studios/proofbook/extension';

export function terminalExtension({ name, version, command, subjects }) {
  return defineExtension({
    async hello() { return { protocol: 1, name, version, engine: { name: 'Terminal' }, reads: ['layout'] }; },
    async subjects() { return []; /* worked out from `subjects` */ },
    async start({ subject }) { throw new Refused(`no subject ${subject}`); },
    async end() {},
  });
}
```

[The web kit](../../src/kit-web/index.mjs) is about 250 lines and can be read in one sitting.

In another language it is the same: a base class or a module the product's extension fills in, over
[the protocol](../protocol.md).

## What a kit owes its users

- **It is right about what it can read.** Name `layout` in `reads` only when the boxes come from the engine. Never
  guess them from the picture.
- **It refuses rather than guesses.** A target that matches two things is an error with both in it.
- **It fails on the product's own errors**, without being asked.
- **It reports what is drawn**, not what was asked for: the font the letters came from, not the one in the style.
- **It says how it holds the product still**, in a table like [the web kit's](web.md#what-is-held-still), so that a user
  knows what is left to them.

## Testing it

Give the kit a test product of its own, with a fault planted for each thing it can see: text cut off, text on text, an
image stretched, a wrong font, an error on the fifth press, a flow that forgets. Write a known answer for each, and run
the conformance test on every change. [Shoplist's](../../examples/shoplist/proof/known.json) is a list to start from.

Then break the test product, and see the proof notice. `test/examples.mjs` does this for the two examples.

## Sharing it

Keep it in a repository of its own, and publish it as your engine's people expect: an npm package, a Unity package, a
plugin. Say which protocol it speaks and which engine versions it was tested on. A pull request that adds it to
[By engine](engines.md) is welcome. Kits in this repository are held to its own tests, so one goes here only when those
tests can run it.

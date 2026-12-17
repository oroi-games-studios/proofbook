# Writing an extension

An extension tells Proofbook what your product has: its screens, levels and flows, and which state each is in. It lives
in your product's repository. This page is what every extension shares, whatever it is written in.

Two whole ones to read beside it: [a web app's](../../examples/shoplist/proof/extension.mjs), on the web kit, and
[a Python game's](../../examples/maze/proof/extension.py), on [the bare protocol](../protocol.md).

## 1. Choose what to expose

Start from your pages, not from your product. List the promises you want proved, and expose only what they need. One
screen and one flow is a good first extension.

| It is | Call it | For example |
|---|---|---|
| A screen a person opens | `screen:` | `screen:basket` |
| Something a person does from start to end | `flow:` | `flow:pay-with-a-card` |
| Something played to an ending | `level:` | `level:two-rooms` |
| A place or a moment that is neither | `scene:` | `scene:night-market` |
| A thing looked at by itself | `asset:` | `asset:hero-ship` |

The names are written into pages, so choose ones a reader understands, and keep them.

## 2. Name the states

A **state** is a yes or no question about your product, with a name: `empty`, `signed-in`, `has-key`. It is the most
important thing you write, since every run and every picture is judged by them. A good state:

- **asks what a person would see**, not what a variable holds;
- **asks about your product**, not its platform. A browser ticks a box by itself:
  [a true story](../choosing-checks.md#a-true-story);
- **is exact.** `three-things` checks for those three, not for "more than none";
- **answers at any moment**, without waiting and without failing. Asked in the wrong place, it is just "no";
- **may be about something bad.** `in-a-wall` and `an-empty-line` are for `never`.

## 3. Make it the same every time

With one seed, the same inputs have to lead to the same states:

| What varies | What to do |
|---|---|
| Random numbers | Seed them from `seed` |
| The clock | Start it at a fixed time, and move it yourself |
| Frames | Step the product by fixed frames until it settles, then answer |
| Animations | Finish them before a picture |
| The network | Put a stand-in where the service was |
| Made-up ids | Number them |
| Saved data | Start each session from its own empty store |

**Never touch real data.** A run sends thousands of inputs, some of them "Delete". Give each session a store of its
own, and throw it away at `end`.

## 4. Plant faults

Before you trust a check that passes, see one fail. Add a few subjects with a fault you know: a screen with text cut
off, a level that cannot be won, a flow that forgets. Mark them `test: true`, so that no sweep meets them, and keep
them beside the extension, never in the product.

Then write what you know in the file that `known` names in `proofbook.config.json`:

```json
[
  { "subject": "level:first-steps", "outcome": "win", "driver": "solver", "result": "pass" },
  { "subject": "level:no-way-out", "outcome": "win", "driver": "solver", "result": "fail", "because": "no way to win" },
  { "subject": "screen:planted-cut-off", "kind": "still", "result": "fail", "because": "text is cut off" }
]
```

Each is a request as a page writes it, with no id or `show`, and the `result` it must have. A failure names
`because`: words its reason has to hold. A check that fails for the wrong reason has not caught your fault.

## 5. Test the extension

```bash
npx proofbook subjects my-product
npx proofbook conformance my-product
```

| It checks that the extension | Because otherwise |
|---|---|
| Refuses a subject it does not list, and an input it does not offer | A misspelt request could pass on the wrong thing |
| Starts the same way, and plays the same inputs to the same states | A pass would be luck |
| Changes its hash when anything it reports changes | A solver would call a level impossible that is not |
| Gives a copy that leaves the original alone | A solver would search a game that moves under it |
| Reaches the states it says it set | A picture would be of some other moment |
| Draws the same picture twice | Two pictures could not be compared |
| Gives every known answer, and for the reason you gave | You would not know whether it can fail |
| Has a known failure and a known pass, for runs and for pictures | The same |

`none` beside a line means there was nothing of that kind to test. It is not a pass. It tries the first four subjects
of each kind, so put your least typical ones first. Run it whenever the extension changes.

## 6. Break the product

Conformance shows that the extension is honest. It cannot show that your states ask the right question. So break a
promise in the product, run its check with `--dry`, and see it fail.

## 7. Keep it out of what you ship

The extension is development code. Nothing of it belongs in what a customer gets, and your product has to work the same
without it. Change the product only by adding: a way to reach a state, a name on an element.

## The configuration

```json
{
  "pages": "design",
  "results": ".results",
  "products": {
    "my-game": {
      "version": "VERSION",
      "extensions": [
        { "module": "proof/extension.mjs" },
        { "command": ["python3", "proof/rules.py"] },
        { "command": ["./Build/MyGame", "-batchmode"], "transport": "socket", "startWithin": 120000 }
      ],
      "known": "proof/known.json"
    }
  }
}
```

| Field | What it says |
|---|---|
| `pages` | The folder of pages, a `requirements.json`, or the address of one |
| `results` | A folder, or an `s3://` prefix |
| `products.<id>` | The id is the product's folder in the pages |
| `version` | The file that holds the product's version |
| `extensions` | Each is a `module`, or a `command` written as a list |
| `transport`, `cwd`, `env`, `startWithin` | For a command: `socket` or nothing, its folder, its environment, and how many milliseconds a socket may take to connect |
| `known` | The known answers: a file, or the list itself |

`prove` runs the commands this file names, as `npm run` does. Read it before you run somebody else's repository.

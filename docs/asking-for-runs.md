# The Proving ground: asking for runs

A page asks for a run in its front matter, under `play:`. The Proving ground plays the product until it ends, and says
whether it ended as the page asked.

```yaml
play:
  - id: MZLEVEL-A1
    subject: level:*
    show: Every level of the game has a way to win
    outcome: win
    driver: solver
    settings: { count: 3 }
    expect: { never: [in-a-wall], events: { key: { exactly: 1 } } }
```

An `autoplay` row in *How it is validated* then names it: `| MZLEVEL-R1 | autoplay | MZLEVEL-A1 |`.

## The request

| Field | What it says |
|---|---|
| `id` | The page's key, `-A` and a number. Never used twice |
| `subject` | `<kind>:<name>`, as the extension lists it, with `*` for any text |
| `show` | What is played and what must hold, in a sentence |
| `outcome` | What the run must end in |
| `driver` | What chooses the inputs. Left out: the first of `replay`, `script`, `solver`, `random` the subject offers |
| `settings` | How to set it up |
| `expect` | What must hold on the way |
| `product` | The product, on a page that is no product's |

## The outcomes

| Outcome | The run passes when |
|---|---|
| `win`, `lose` | The product says it was won, or lost |
| `complete` | Every step of the script was done and everything it looked for was seen, or the product says it is complete |
| `reach` | `settings.state` holds after an input. If it held from the start, that alone proves nothing, and the run goes on |
| `survive` | It reaches its limit of steps or time with no error, never stuck, and with no other ending |
| `impossible` | A solver tried every move there is and found no way to win |

`survive` is for a subject that does not end. A level that random input can win ends in `win`, and so does not survive.

## The drivers

| Driver | It plays by | It proves |
|---|---|---|
| `replay` | A recorded line of inputs | This way still works |
| `script` | Steps that do something or look for a state | A person can do this, and sees what they should |
| `solver` | Searching every move, the nearest first | A way exists, or none does |
| `random` | Inputs the product offers, chosen from a seed | Nothing a person does breaks it |

A subject lists the drivers it can be played by. What a solver finds is played again from the start before it counts.

### A script

The extension keeps its scripts. Each step may do something, look for a state, or both:

```json
[
  { "step": "Adds milk", "do": { "click": "#add" }, "see": "milk-listed" },
  { "step": "Closes the app and opens it", "do": { "reload": true }, "see": "milk-listed", "notSee": "empty" }
]
```

`step` is what the report calls it. A script that should end in `complete` has to end by looking. One that stops after
doing something is refused, since it would pass whatever came of it.

## The settings the core reads

| Setting | What it does | Left out |
|---|---|---|
| `state` | For `reach`: the state to get to | |
| `steps` | The most inputs sent, or moves a solver tries | 10,000 |
| `length` | The most time: `45s`, `10m` | 10 minutes |
| `stuckAfter` | The inputs in a row that may change nothing | 300 |
| `seed` | Chooses the random inputs, and is given to the product | Worked out from the request |
| `count`, `group` | With `*`, how many subjects there must be, and from which group | |

Any other setting is the product's own, one value each, and the extension has to list it.

A web page takes longer for each input than a game's rules do. Set `steps` to what you are willing to wait for.

## What must hold on the way

| Under `expect` | It checks |
|---|---|
| `always: [state]` | The state holds at the start and after every input |
| `never: [state]` | The state never holds |
| `events: { name: { exactly: 1 } }` | How often the product reports an event: `exactly`, `most` or `least` |

A run fails at the first step that breaks an `always` or a `never`, and names the step.

A solver treats a way that breaks one of them as no way: it looks for a win that keeps to the rules. So it does not
report that a rule *can* be broken. To look for that, use `random`.

## When it fails

The result says how it ended, at which step, and why. Beside it the run keeps:

- every input and the seed, so `npx proofbook replay <run> <id>` plays it again to the same step;
- a picture of the screen at that moment, where the extension can take one;
- for a random run that hit an error or broke a rule, the shortest line it found that still fails the same way
  (`shortened` in its record).

A failing replay, script or random run is played a second time from the same seed. If it goes another way, the result
is **unsteady**: something in the product, or the extension, depends on more than the seed. Fix that first. Until you
do, a pass is luck.

## Sweeps

A `*` plays every subject that matches, and passes only when every one does. A sweep that matches nothing fails. Give a
`count` when the page says how many there are. Test subjects (`test: true` in the extension) are in no sweep.

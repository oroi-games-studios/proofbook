# Choosing checks

A check is worth having when it fails as soon as the person stops getting what was promised. This page is about
choosing checks like that.

## The ways

| Way | The check names | Use it for | Settled by |
|---|---|---|---|
| `picture` | A request's id, `KEY-P1` | How something looks | `proofbook prove` |
| `autoplay` | A request's id, `KEY-A1` | What happens when the product is used | `proofbook prove` |
| `unit test` | A test's name, or the start of several | Rules that code can settle | [Your test runner's report](results.md#tests-you-already-have) |
| `metric` | `Channel / Metric >= number` | A goal you can count | [Your readings](results.md#metrics) |
| `playtest` | Who tries what | Feel, clarity, difficulty | A person |
| `customer` | Who confirms it, and how | What only a real user can accept | A person |
| `review` | Who reads what, and agrees | A document, a setting, a taste | A person |

A check that a person settles stays "not run" until somebody publishes [a report](results.md#the-report-format) that
names it, word for word.

## Ask one question

**What is the worst version of this feature that would still pass?**

| Grade | The worst version that passes |
|---|---|
| Strong | Still gives the person what was promised |
| Partial | Keeps some of the promise and breaks the rest |
| For show | Is useless: the screen opens, the file exists, the run ended |

### A true story

The shoplist example promises that a thing put back on the list "can be ticked off as before". Its script removed
milk, put it back, ticked it, and looked for the state `milk-ticked`. That state asked the browser whether the box was
ticked.

Then the app was broken on purpose, so that a tick did nothing at all. **The check still passed.** A browser draws the
tick by itself, whether or not the app takes any notice. The state now also looks for the line the app draws through
the word, and the same break fails.

Reading the check had not shown it. Breaking the product did.

## What makes a check strong

- **It looks where the person looks.** The other phone shows the line, not "the request returned 200".
- **It looks at what your product did**, not at what its platform does by itself.
- **It tries the failure.** "Never", "at most" and "only" are proved by something trying to break them.
- **It goes on afterwards.** See [the take-back](#proving-a-take-back) below.
- **It can fail.** You have seen it fail.

## Which request fits which promise

| The promise | Ask for |
|---|---|
| Everything on the screen is readable on a phone | A `still` with `screens: supported`. The layout checks do the rest |
| It says so in the person's language | A `still` with `language`, and the words under `text` |
| It never shows a price before signing in | A `still` with the words under `notText`, and a run with `never` |
| It looks like us | A `still`, and a `look:` block on [the brand page](asking-for-pictures.md#your-look) |
| A person can do this, start to end | `outcome: complete`, `driver: script` |
| Every level can be won | `subject: level:*`, `outcome: win`, `driver: solver`, and a `count` |
| There is no way to win without the key | `outcome: impossible`, `driver: solver`, on a level with no key |
| This known way still works | `driver: replay`, with a recorded line |
| Nothing a person does breaks it | `outcome: survive`, `driver: random`, and `never` for each thing that must not happen |
| It happens exactly once | `expect: { events: { paid: { exactly: 1 } } }` |
| It is fun | A `playtest` row |

### Proving a take-back

Undo, restart, restore, untick: a take-back puts something back as it was. It goes wrong in a special way. The state
is put back and the screen is not, or the other way round. Everything compares equal, and the person finds that the
thing put back cannot be used.

So a check of a take-back does three things:

1. It **uses** what was put back, through the input a person uses.
2. It **goes on after it**, to the end of the flow.
3. It checks **what is shown against what is kept**, after every step.

Pair the script with a random run whose inputs include the take-back. Random input puts things back at moments no
script thought of.

## Making your pages fit Lookbook

A picture is only as good as the moment it shows. Work through these in order:

1. **Name the state.** Give `settings.state`. The core then checks that the product is in that state before it
   believes the picture. Without one, the report asks a person to judge the moment.
2. **Say the words.** List under `text` what the person has to be able to read. It fails when a word is missing, and
   the layout checks fail when it is cut off.
3. **Say the screens.** Put the sizes you support on the product's overview, with `safe` and `minText`, and ask for
   `screens: supported`. A size added later is then in every picture.
4. **Say the look.** Put the colours and faces in the brand page's `look:` block. They are measured on every picture,
   so no page has to repeat them.
5. **Read what is left.** The report lists what no check measured, under "for you to judge". Composition is yours.

Write `show` as a sentence about the moment: "The empty list in French, with a line that says there is nothing to buy".
It is the caption in the report, and the first thing a reviewer compares the picture with.

## Break it on purpose

For each check that carries a page's goal, break the product so that the promise is broken, and run it:

```bash
npx proofbook prove SHLIST-A2 --dry
```

`--dry` publishes nothing, so a deliberate failure never reaches your results. If it passes, the check is for show. Look
at the named state first, since that is the part you wrote yourself.

## How many

One run that goes through the whole promise beats five that each touch a detail. A page whose goal is proved and whose
details are not is in better shape than the reverse.

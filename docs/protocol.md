# The protocol, version 1

The calls the core makes of an extension. A JavaScript extension is an object with these as async methods. Any other is
a program that reads and writes them as lines of JSON.

## The messages

One JSON object to a line, in UTF-8. The core asks, and the extension answers with the same `id`:

```json
{"id": 4, "method": "apply", "params": {"session": "s1", "input": "left"}}
```

```json
{"id": 4, "result": {"state": {"hash": "9f2c", "holds": ["has-key"], "outcome": null}}}
```

```json
{"id": 4, "error": {"code": "refused", "message": "left is a wall"}}
```

| Code | It means |
|---|---|
| `refused` | The extension understood and says no: an unknown subject, an input not allowed, a state out of reach |
| `crash` | Anything else went wrong |
| `no-method` | The extension has no such method |

The core asks one thing at a time. It waits 60 seconds for an answer, then fails the run.

**Over standard input and output** (the default), write nothing but messages to standard output. Logs go to standard
error, and the core shows the end of them if the program dies.

**Over a socket** (`"transport": "socket"`), for an engine that prints to standard output: connect to `127.0.0.1` on the
port in `PROOFBOOK_PORT`, and send `{"token": "<PROOFBOOK_TOKEN>"}` as the first line. Nothing else is different.

`PROOFBOOK_SDK` names the folder of helpers: `python/proofbook_extension.py` and `csharp/ProofbookServer.cs`.

## What every extension answers

### `hello`

Given `{ protocol, product, root }`: the version the core speaks, the product, and its repository's folder.

```json
{
  "protocol": 1, "name": "maze-python", "version": "1.0.0",
  "engine": { "name": "Python", "version": "3.12" },
  "reads": ["layout", "faces"]
}
```

`reads` says what it can read from the screen. Leave it empty if it only draws pixels.

### `subjects`

Gives the list of everything it can picture or play:

```json
[
  {
    "kind": "level", "name": "two-rooms",
    "captures": true,
    "drivers": ["solver", "random"],
    "states": ["has-key", "in-a-wall"],
    "events": ["step", "key"],
    "settings": { "difficulty": ["easy", "hard"] },
    "group": "campaign",
    "sources": ["game/levels", "game/rules.py"],
    "test": false
  }
]
```

| Field | What it says |
|---|---|
| `kind`, `name` | Required. Together they are the subject: `level:two-rooms` |
| `captures` | It can be pictured |
| `drivers` | What can play it: `replay`, `script`, `solver`, `random` |
| `states` | Every state it can be tested for |
| `events` | Every event it reports |
| `settings` | Each setting it takes, with the values allowed, or `true` for any |
| `group` | For `settings.group` |
| `sources` | Files and folders it is made from, from the repository's root. The core hashes them, so `--stale` knows what changed |
| `test` | It is there to test the extension, and is in no sweep |

### `start`

Given `{ subject, settings, seed, purpose, screen }`. Gives `{ session, state }`: an id of your choosing, and
[the state](#a-state).

- `purpose` is `run` or `capture`. For a `capture`, set out `settings.state` before you answer, and refuse if you
  cannot. For a `run`, start where a person starts: the run has to get there.
- `screen` is `{ name, width, height, scale }`, given for a capture.
- Everything that could vary follows from `seed`.

Several sessions are open at once while a solver searches.

### `end`

Given `{ session }`. Forget it.

## What an extension answers where it says it can

| Method | Given | Gives | Needed for |
|---|---|---|---|
| `inputs` | `{ session }` | `{ inputs: […] }`: every input allowed now, in an order that does not change | `solver`, `random` |
| `apply` | `{ session, input }` | `{ state }`, once the product has settled | Every driver |
| `copy` | `{ session }` | `{ session }`: another, the same as the first and apart from it | `solver` |
| `line` | `{ subject }` | `{ inputs: […], hashes: […] }`: a recorded line. `hashes` may be left out. With them, one for the start and one for each input, a replay fails where the states part | `replay` |
| `script` | `{ subject }` | `{ steps: [{ step, do, see, notSee }] }`. A step does an input, looks for a named state, or both | `script` |
| `capture` | `{ session, file, screen }` | `{ pixelRatio }`, having written a PNG at `file`. Its size is the screen's times `pixelRatio`, 1 if left out | Pictures |
| `layout` | `{ session }` | `{ elements: […] }`, as [below](#an-element) | `reads: ["layout"]` |
| `shutdown` | `{}` | Nothing. Close what you opened | Tidying up |

An input is any JSON value. Only your extension reads it. Keep it small and clear, since it is in every record.

## A state

```json
{
  "hash": "9f2c11d04ab7",
  "holds": ["has-key"],
  "outcome": null,
  "events": [{ "name": "step" }],
  "errors": [],
  "view": "at 3,1 with the key"
}
```

| Field | What it says |
|---|---|
| `hash` | Required. A string that is the same for the same state, and different for any other |
| `holds` | The named states that hold now |
| `outcome` | `win`, `lose`, `complete`, or `null` while it goes on |
| `events` | What happened since the last answer, each with a `name` |
| `errors` | Errors the product logged since the last answer. Any one fails the run |
| `view` | A short description for a person, shown by `proofbook replay` |

**The hash matters most.** The core uses it to tell that a run is stuck, that a replay has parted, and that a solver has
been here before. If it misses something, a solver skips states it never saw and reports "no way" where there is one.
Put in everything that could change what happens next. Leave out what could not: a frame count or the time of day makes
every state new, and then nothing is ever stuck.

## An element

Boxes are in the screen's pixels, from its top left corner, before `pixelRatio`.

```json
{
  "id": "e7", "kind": "text", "text": "Milk", "size": 18,
  "box": { "x": 24, "y": 310, "width": 42, "height": 22 },
  "in": "e6", "name": "line", "role": "label",
  "clipped": false, "scroll": ["y"], "faces": ["Inter"]
}
```

| Field | What it says |
|---|---|
| `id`, `kind`, `box` | Required. The kind is `text`, `control` or `image` |
| `text` | Its words, or a control's value |
| `size` | The height of its type in pixels |
| `in` | The `id` of the control it belongs to, so a label on its own button is no overlap |
| `name`, `role` | What `allow.offScreen` may call it |
| `clipped` | Part of it is hidden, and no one can get to it |
| `scroll` | `x`, `y`: the ways a person can scroll to the rest of it |
| `faces` | The families it is really drawn in |
| `natural` | For an image: `{ width, height }` it was made at. Leave it out where the image is meant to be cropped |

Report what is drawn. Leave out what is hidden, and text meant only for screen readers.

## Changes

`protocol` goes up when an extension that was right would no longer be. A new field or method that an old extension can
leave out does not raise it.

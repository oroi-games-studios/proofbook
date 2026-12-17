# An extension in any language

An extension is a program that answers questions, a line of JSON at a time. This page builds a whole one, in Python,
for a product small enough to hold in your head. The tool's own tests take the code from this page and run it.

Read [writing an extension](README.md) first. [The protocol](../protocol.md) has every field.

## The product

A lock with three dials. Each turns from 0 to 2. It opens at 1, 2, 0, and jams after eight turns.

```python file=lock.py
class Lock:
    OPENS_AT = [1, 2, 0]

    def __init__(self):
        self.dials = [0, 0, 0]
        self.turns = 0

    def turn(self, dial):
        self.dials[dial] = (self.dials[dial] + 1) % 3
        self.turns += 1

    @property
    def open(self):
        return self.dials == self.OPENS_AT

    @property
    def jammed(self):
        return not self.open and self.turns >= 8
```

## The extension

```python file=proof/extension.py
import copy
import os
import sys

sys.path[:0] = [os.getcwd(), os.path.join(os.environ["PROOFBOOK_SDK"], "python")]

from lock import Lock
from proofbook_extension import PROTOCOL, Refused, serve, state_hash


class LostDial(Lock):
    """A planted fault: the middle dial never turns, so this lock cannot be opened."""

    def turn(self, dial):
        if dial != 1:
            super().turn(dial)
        else:
            self.turns += 1


SUBJECTS = {"level:lock": Lock, "level:planted-lost-dial": LostDial}
STATES = {
    "first-dial-set": lambda lock: lock.dials[0] == 1,
    "past-its-limit": lambda lock: lock.turns > 8,
}


class LockExtension:
    def __init__(self):
        self.sessions = {}
        self.made = 0

    # What it is, and what it has.

    def hello(self, **_):
        return {"protocol": PROTOCOL, "name": "lock", "version": "1.0.0", "reads": []}

    def subjects(self, **_):
        return [
            {
                "kind": "level",
                "name": name.split(":")[1],
                "drivers": ["solver", "random"],
                "states": list(STATES),
                "sources": ["lock.py"],
                "test": "planted" in name,
            }
            for name in SUBJECTS
        ]

    # Playing it.

    def start(self, subject, **_):
        if subject not in SUBJECTS:
            raise Refused(f"no subject {subject}")
        lock = SUBJECTS[subject]()
        return {"session": self._keep(lock), "state": self._state(lock)}

    def inputs(self, session):
        lock = self._lock(session)
        return {"inputs": [] if lock.open or lock.jammed else [0, 1, 2]}

    def apply(self, session, input):
        if input not in self.inputs(session)["inputs"]:
            raise Refused(f"no dial {input} to turn")
        lock = self._lock(session)
        lock.turn(input)
        return {"state": self._state(lock)}

    def copy(self, session):
        return {"session": self._keep(copy.deepcopy(self._lock(session)))}

    def end(self, session):
        self.sessions.pop(session, None)

    # The two helpers every extension ends up with.

    def _keep(self, lock):
        self.made += 1
        self.sessions[f"s{self.made}"] = lock
        return f"s{self.made}"

    def _lock(self, session):
        if session not in self.sessions:
            raise Refused(f"no session {session}")
        return self.sessions[session]

    def _state(self, lock):
        return {
            "hash": state_hash([lock.dials, lock.turns]),
            "holds": [name for name, test in STATES.items() if test(lock)],
            "outcome": "win" if lock.open else "lose" if lock.jammed else None,
            "view": f"{lock.dials} after {lock.turns} turns",
        }


serve(LockExtension())
```

Four things in it are worth a second look:

- **It imports the product's own rules.** An extension that wrote the rules again would prove its copy of them.
- **`turns` is in the hash.** Two locks with the same dials differ when one is about to jam. Leave `turns` out, and the
  solver would take them for the same.
- **`apply` refuses what `inputs` does not offer.** So a script with a mistake in it fails, and never passes by doing
  nothing.
- **The planted lock lies with the extension**, not in `lock.py`.

## What you know

```json file=proof/known.json
[
  { "subject": "level:lock", "outcome": "win", "driver": "solver", "result": "pass" },
  { "subject": "level:planted-lost-dial", "outcome": "win", "driver": "solver", "result": "fail", "because": "no way to win" }
]
```

## The configuration

```json file=proofbook.config.json
{
  "pages": "design",
  "products": {
    "lock": {
      "extensions": [{ "command": ["python3", "proof/extension.py"] }],
      "known": "proof/known.json"
    }
  }
}
```

```bash
npx proofbook subjects lock
npx proofbook conformance lock
```

A page can now ask for `subject: level:lock` with `outcome: win`, and for a random run with
`expect: { never: [past-its-limit] }`.

## Adding to it

| To | Add | And list |
|---|---|---|
| Replay a known way | `line`, giving `{"inputs": [0, 1, 1]}` | `replay` in `drivers` |
| Walk a flow | `script`, giving `{"steps": [...]}` | `script` in `drivers` |
| Be pictured | `capture`, writing a PNG, and setting out `settings["state"]` in `start` when `purpose` is `capture` | `captures: true` |
| Have its words and layout checked | `layout` | `reads: ["layout"]` in `hello` |
| Count what happens | `events` in the state | `events` |

The [maze example](../../examples/maze/proof/extension.py) does the first, the third and the last.

## In C#

`sdk/csharp/ProofbookServer.cs` is one file to copy into your project. It needs Newtonsoft.Json. Calls wait in a queue
until you call `Poll()`, so they are answered on the thread you choose:

```csharp
using var server = new Proofbook.Server();
server
    .On("hello", _ => new JObject { ["protocol"] = Proofbook.Server.Protocol, ["name"] = "counter", ["version"] = "1.0.0" })
    .On("start", p => /* … */ null)
    .On("apply", p => throw new Proofbook.Refused("count by one or two"));
while (server.Running) { server.Poll(); Thread.Sleep(1); }
```

It speaks over a socket, so name `"transport": "socket"` beside the command. The tests hold
[a whole one](../../test/csharp/Counter.cs).

## In another language

Nothing more is needed than reading lines, writing lines, and JSON:

1. Read a line from standard input. Stop when there is none.
2. Parse it: `id`, `method`, `params`.
3. Call the method. Write `{"id": …, "result": …}` on one line, and flush.
4. On a refusal, write `{"id": …, "error": {"code": "refused", "message": …}}`. On any other error, the code `crash`.
5. After `shutdown`, answer and stop.

What goes wrong most often:

| You see | It is |
|---|---|
| "wrote a line that is no message" | Something printed to standard output. Send logs to standard error, or use the socket |
| "did not answer within 60 s" | The answer was not flushed, or the product waits for a window, a frame or a person |
| "parted at step 3" | A random number, a clock or an unordered collection that the seed does not reach |
| "one hash, …, for two states that differ" | Something you report is not in the hash |

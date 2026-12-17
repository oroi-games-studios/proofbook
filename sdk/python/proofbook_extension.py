"""Serves a Proofbook extension written in Python (3.9 or newer, nothing else to install).

    import os, sys
    sys.path.insert(0, os.path.join(os.environ["PROOFBOOK_SDK"], "python"))
    from proofbook_extension import Refused, serve, state_hash

    class Maze:
        def hello(self, **_): ...
        def subjects(self, **_): ...

    serve(Maze())

Each method of the protocol (docs/protocol.md) is a method of the object, called with the protocol's parameters as
keyword arguments. Raise Refused for what the extension does not allow; any other exception is reported as a crash.
"""

import hashlib
import json
import os
import socket
import sys

PROTOCOL = 1


class Refused(Exception):
    """The subject is not known, the input is not allowed, the state cannot be reached."""


def state_hash(state):
    """A hash of everything that makes up a state, the same however its keys are ordered."""
    return hashlib.sha256(json.dumps(state, sort_keys=True, separators=(",", ":")).encode()).hexdigest()[:16]


def serve(extension):
    port = os.environ.get("PROOFBOOK_PORT")
    if port:
        connection = socket.create_connection(("127.0.0.1", int(port)))
        stream = connection.makefile("rw", encoding="utf-8", newline="\n")
        read, write = stream, stream
        write.write(json.dumps({"token": os.environ["PROOFBOOK_TOKEN"]}) + "\n")
        write.flush()
    else:
        # What the product prints goes to standard error, so it never lands among the messages.
        read, write = sys.stdin, os.fdopen(os.dup(1), "w", encoding="utf-8", newline="\n")
        os.dup2(2, 1)
    for line in iter(read.readline, ""):
        if not line.strip():
            continue
        message = json.loads(line)
        method = getattr(extension, message["method"], None) if not message["method"].startswith("_") else None
        reply = {"id": message["id"]}
        try:
            if method is None:
                reply["error"] = {"code": "no-method", "message": f"no method {message['method']}"}
                if message["method"] == "shutdown":
                    reply = {"id": message["id"], "result": None}
            else:
                reply["result"] = method(**(message.get("params") or {}))
        except Refused as e:
            reply["error"] = {"code": "refused", "message": str(e)}
        except Exception as e:  # noqa: BLE001 - every crash is told to the core, which fails the run
            reply["error"] = {"code": "crash", "message": f"{type(e).__name__}: {e}"}
        write.write(json.dumps(reply) + "\n")
        write.flush()
        if message["method"] == "shutdown":
            return

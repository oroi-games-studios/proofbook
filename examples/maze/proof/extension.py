"""Maze's extension, in the language Maze is written in. It answers the protocol's calls from the game's own rules and
drawing; the core searches for a way out, judges the endings and checks the pictures."""

import copy
import json
import os
import struct
import sys
import zlib
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE.parent / "game"), os.path.join(os.environ["PROOFBOOK_SDK"], "python")]

import maze  # noqa: E402
from proofbook_extension import PROTOCOL, Refused, serve, state_hash  # noqa: E402

# Levels that are here only to show the checks work. They lie with the extension, never in the game.
PLANTED = {
    "no-way-out": ["#####", "#@.k#", "#####", "#..D#", "#####"],
    "only-a-pit": ["####", "#@o#", "####"],
    "no-door": ["########", "#@..#..#", "#.#..#.#", "#...#..#", "#.#....#", "########"],
}
OUTCOMES = {"won": "win", "lost": "lose", None: None}
STATES = {
    "has-key": lambda g: g.has_key,
    "in-a-wall": lambda g: g.rows[g.y][g.x] == "#",
}


def write_png(path, rows, scale):
    raw = b"".join((b"\0" + b"".join(bytes(c) * scale for c in row)) * scale for row in rows)
    chunk = lambda kind, data: struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))
    size = struct.pack(">IIBBBBB", len(rows[0]) * scale, len(rows) * scale, 8, 2, 0, 0, 0)
    Path(path).write_bytes(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", size) + chunk(b"IDAT", zlib.compress(raw)) + chunk(b"IEND", b""))


class MazeExtension:
    def __init__(self):
        self.games = {}
        self.count = 0

    def _keep(self, game):
        self.count += 1
        self.games[str(self.count)] = game
        return str(self.count)

    def _game(self, session):
        if session not in self.games:
            raise Refused(f"no session {session}")
        return self.games[session]

    def _state(self, game):
        whole = {"at": [game.x, game.y], "key": game.has_key, "ended": game.ended, "level": game.rows}
        sounds, game.sounds = game.sounds, []
        return {
            "hash": state_hash(whole),
            "holds": [name for name, test in STATES.items() if test(game)],
            "outcome": OUTCOMES[game.ended],
            "events": [{"name": s} for s in sounds],
            "view": f"at {game.x},{game.y}, {'with' if game.has_key else 'without'} the key",
        }

    def hello(self, **_):
        return {"protocol": PROTOCOL, "name": "maze-python", "version": "1.0.0", "engine": {"name": "Python", "version": sys.version.split()[0]}, "reads": []}

    def subjects(self, **_):
        def level(name, test):
            line = (HERE / "lines" / f"{name}.json").exists()
            return {
                "kind": "level", "name": name, "captures": True, "states": list(STATES), "events": ["step", "key"], "test": test,
                "drivers": (["replay"] if line else []) + ["solver", "random"], "sources": ["game"],
            }
        return [level(n, False) for n in maze.LEVELS] + [level(n, True) for n in PLANTED]

    def start(self, subject, settings=None, purpose="run", **_):
        name = subject.removeprefix("level:")
        rows = {**maze.LEVELS, **PLANTED}.get(name)
        if rows is None:
            raise Refused(f"no subject {subject}")
        game = maze.Game(rows)
        # A picture opens on the state it asks for. A run starts where a player does, and has to get there.
        state = (settings or {}).get("state")
        if purpose == "capture" and state == "has-key":
            self._walk_to_key(game)
        elif purpose == "capture" and state is not None:
            raise Refused(f"{subject} cannot be set to {state}")
        return {"session": self._keep(game), "state": self._state(game)}

    @staticmethod
    def _walk_to_key(game):
        """Sets out the moment the player holds the key, by walking there as a player would."""
        seen, queue = {(game.x, game.y)}, [copy.deepcopy(game)]
        while queue:
            here = queue.pop(0)
            for move in here.allowed():
                there = copy.deepcopy(here)
                there.move(move)
                if there.has_key:
                    game.__dict__.update(there.__dict__)
                    return
                if there.ended is None and (there.x, there.y) not in seen:
                    seen.add((there.x, there.y))
                    queue.append(there)
        raise Refused("the key cannot be reached")

    def inputs(self, session):
        return {"inputs": self._game(session).allowed()}

    def apply(self, session, input):
        game = self._game(session)
        if input not in game.allowed():
            raise Refused(f"{input} is not allowed at {game.x},{game.y}")
        game.move(input)
        return {"state": self._state(game)}

    def copy(self, session):
        return {"session": self._keep(copy.deepcopy(self._game(session)))}

    def line(self, subject):
        return json.loads((HERE / "lines" / f"{subject.removeprefix('level:')}.json").read_text())

    def capture(self, session, file, screen=None, **_):
        write_png(file, self._game(session).frame(), maze.SCALE)
        return {"pixelRatio": 1}

    def end(self, session):
        self.games.pop(session, None)


serve(MazeExtension())

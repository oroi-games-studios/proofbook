---
title: "Fair levels"
description: "Every level can be won, and the door opens only for a player with the key."
key: MZLEVEL
kind: feature
version: 1.0.0
consumers: [player]
retired: []
proof:
  - id: MZLEVEL-P1
    subject: level:*
    show: Every level as the player has just picked up its key, in the game's own colours on its own grid
    kind: still
    settings: { state: has-key, screens: supported }
play:
  - id: MZLEVEL-A1
    subject: level:*
    show: Every level of the game has a way to win
    outcome: win
    driver: solver
    settings: { count: 3 }
    expect: { events: { key: { exactly: 1 } } }
  - id: MZLEVEL-A2
    subject: level:first-steps
    show: The way shown to new players still wins the first level
    outcome: win
    driver: replay
  - id: MZLEVEL-A3
    subject: level:no-door
    show: A thousand steps in any direction, in a level with no way to end, never put the player in a wall
    outcome: survive
    driver: random
    settings: { steps: 1000 }
    expect: { never: [in-a-wall] }
---

## Goal

A player who is stuck knows that a way out exists, and looks again.

## Who uses it

A player with a few minutes. One level that cannot be won teaches them not to trust the next.

## How it works

Each level has one key and one door. The door opens only when the player holds the key. A pit ends the level.

## Requirements

- **MZLEVEL-R1** (must · owner) Every level can be won, and winning it takes its key.
- **MZLEVEL-R2** (must · owner) The way the first level shows to new players wins it.
- **MZLEVEL-R3** (must · owner) No input puts the player inside a wall.
- **MZLEVEL-R4** (should · owner) Every level is drawn in the game's colours, each art pixel a whole block.
- **MZLEVEL-R5** (should · owner) A new player wins the first level within a minute, with no one helping.

## Not part of it

- Levels made by players.

## Decisions

None.

## How it is validated

| Req | Way | Check |
|---|---|---|
| MZLEVEL-R1 | autoplay | MZLEVEL-A1 |
| MZLEVEL-R2 | autoplay | MZLEVEL-A2 |
| MZLEVEL-R3 | autoplay | MZLEVEL-A3 |
| MZLEVEL-R4 | picture | MZLEVEL-P1 |
| MZLEVEL-R5 | playtest | Five people who have never seen the game play the first level |

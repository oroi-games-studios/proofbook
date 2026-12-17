---
title: "The list"
description: "Holds what there is to buy, and gives back what was removed by mistake."
key: SHLIST
kind: feature
version: 1.0.0
consumers: [shopper]
retired: []
proof:
  - id: SHLIST-P1
    subject: screen:list
    show: The list with three things on it, one of them ticked
    kind: still
    settings: { state: three-things, screens: supported, scheme: [light, dark] }
    text: [Milk, Bread, Coffee]
  - id: SHLIST-P2
    subject: screen:list
    show: The empty list in French, with a line that says there is nothing to buy
    kind: still
    settings: { state: empty, screens: [mobile], language: fr }
    text: [Rien à acheter]
    notText: [Nothing to buy]
play:
  - id: SHLIST-A1
    subject: flow:add-and-keep
    show: A shopper adds milk, closes the app, opens it again, and milk is still there
    outcome: complete
  - id: SHLIST-A2
    subject: flow:remove-and-put-back
    show: A shopper removes milk by mistake, puts it back, and ticks it off
    outcome: complete
  - id: SHLIST-A3
    subject: screen:list
    show: A hundred presses and words in any order, with no error and never an empty line on the list
    outcome: survive
    driver: random
    settings: { steps: 100 }
    expect: { never: [an-empty-line] }
---

## Goal

A shopper never stands in the shop wondering what they came for.

## Who uses it

A shopper, at home when something runs out and in the shop when it is time to buy. Without it they go home without the
milk.

## How it works

The shopper types a thing and adds it. They tick it off in the shop. A thing removed by mistake is put back with one
press. The list stays on the phone between visits.

## Requirements

- **SHLIST-R1** (must · owner) A thing added to the list is still on it when the app is closed and opened again.
- **SHLIST-R2** (must · owner) A thing removed is put back in its place with one press, and can be ticked off as before.
- **SHLIST-R3** (must · owner) The whole list is readable on a phone and on a desktop, in light and dark.
- **SHLIST-R4** (must · owner) An empty list says that there is nothing to buy, in the shopper's language.
- **SHLIST-R5** (should · owner) The list never holds a line with nothing on it.
- **SHLIST-R6** (should · owner) A thing is added within two seconds of opening the app, by a person holding a basket.

## Not part of it

- Sharing a list between people.

## Decisions

None.

## How it is validated

| Req | Way | Check |
|---|---|---|
| SHLIST-R1 | autoplay | SHLIST-A1 |
| SHLIST-R2 | autoplay | SHLIST-A2 |
| SHLIST-R3 | picture | SHLIST-P1 |
| SHLIST-R4 | picture | SHLIST-P2 |
| SHLIST-R5 | autoplay | SHLIST-A3 |
| SHLIST-R6 | playtest | Five shoppers, each with a basket in one hand, add one thing to the list |

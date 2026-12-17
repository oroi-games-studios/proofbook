---
title: "A greeting"
description: "Says hello to whoever opens the product."
key: MPGREET
kind: feature
version: 0.1.0
consumers: [customer]
retired: []
proof:
  - id: MPGREET-P1
    subject: screen:home
    show: The first screen, with its greeting
    kind: still
    settings: { state: greeted, screens: supported }
    text: [Hello]
---

## Goal

A customer knows at once that they are in the right place.

## Who uses it

A customer opening the product for the first time.

## How it works

The first screen greets them.

## Requirements

- **MPGREET-R1** (must · owner) The first screen greets the customer, whole and readable on a phone and on a desktop.

## Not part of it

None.

## Decisions

None.

## How it is validated

| Req | Way | Check |
|---|---|---|
| MPGREET-R1 | picture | MPGREET-P1 |

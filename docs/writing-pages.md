# Writing pages

A page says what one feature does for a person, and how you would know. It is Markdown with a little front matter. It
reads the same on GitHub, in an editor and as a site.

The pattern rests on one idea: **a promise and its proof are written together.** A requirement that nothing could
prove is then found while it is still cheap to change.

## What is on a page, and what is not

| On the page | Somewhere else |
|---|---|
| What the feature does, for whom, and why | How it is built: the code and its own documents |
| Requirements, each with an id that never changes | Tasks, who is on them and by when: your issue tracker |
| How each requirement is checked | The results: they are read from the latest run, never written by hand |
| What was left out, and why | Notes and drafts |

Write in the present tense, as if it were done: "The list stays on the phone", never "the list will stay". A page then
stays true from the day it is written, and the results say how far the product has come.

### The pages are the only source

Whoever reviews a page works from the pages, not the code. If the code has to be opened to learn what a requirement
means, the requirement is not finished.

## The folders

```text
design/
  site.config.json          names, groups, and which folders are read
  README.md                 the first page
  people/<person>.md        who the products are for
  products/<product>/
    README.md               the overview of a product
    <feature>.md            a feature: one thing the product does
    <part>/<feature>.md     a feature of a part, where a product has parts
  capabilities/<slug>.md    a thing people do in more than one product (optional)
  strategy/<area>/<slug>.md what the marketing must achieve (optional)
  brand/<product>.md        how a product looks, with the rules pictures are measured by
```

Every folder the site shows has a `README.md`. `siteRoots` in `site.config.json` lists the folders you use.

## A feature page

`npx proofbook new feature <product>/<slug> --key <KEY>` writes one to fill in. This one is whole:

```markdown
---
title: "The list"
description: "Holds what there is to buy, and gives back what was removed by mistake."
key: SHLIST
kind: feature
version: 1.0.0
consumers: [shopper]
retired: []
---

## Goal

A shopper never stands in the shop wondering what they came for.

## Who uses it

A shopper, at home when something runs out and in the shop when it is time to buy.

## How it works

The shopper types a thing and adds it. They tick it off in the shop. The list stays on the phone between visits.

## Requirements

- **SHLIST-R1** (must · owner) A thing added to the list is still on it when the app is closed and opened again.

## Not part of it

- Sharing a list between people.

## Decisions

None.

## How it is validated

| Req | Way | Check |
|---|---|---|
| SHLIST-R1 | unit test | `List.keeps` |
```

`proofbook check` holds every page to this shape: the same seven sections in the same order, with "None." in an empty
one. A reader always knows where to look.

| Field | What it is |
|---|---|
| `key` | Two to eight capitals or digits. Every id on the page starts with it. Start it with a code for the product, so that ids sort together |
| `kind` | `feature`, `capability`, `module` or `strategy`. It has to match the folder |
| `consumers` | Who relies on it: people from `people/`, or products and parts that build on it |
| `version` | The version of the product this feature last changed in |
| `retired` | Ids that were dropped. An id is never used twice, so an old test never proves a new promise |
| `stub: true` | A page that holds a place and has no requirement yet |
| `unchecked: true` | A page whose `must`s do not all have checks yet. `check` then warns instead of failing |
| `proof`, `play` | What you ask to be [pictured](asking-for-pictures.md) and [played](asking-for-runs.md) |

## A requirement

```text
- **SHLIST-R1** (must · owner) A thing added to the list is still on it when the app is closed and opened again.
      id       priority  source  the statement
```

**Priority** is `must`, `should` or `could`. Every `must` needs a check.

**Source** says where it came from: `owner` (the person who decides said so), `research`, `decision`, `spec`, `code`
(written up from what exists), or `assumption` (a guess nobody has confirmed). It tells a builder what may be
questioned.

**The statement** passes six questions:

1. Is it one statement? Two joined by "and" can half pass.
2. Is it about something a person, or another product, can notice? "The state is kept in a store" is not.
3. Could it fail? "Works well" cannot. "Within a second" can.
4. Does the page's goal need it?
5. Is it free of how it is built?
6. Is it free of plans and dates?

| Loose | Tight |
|---|---|
| The app is fast | A thing is on the list within a second of pressing Add |
| Lists sync correctly | A line added on one phone shows on the others within a second |
| Handles errors gracefully | With no signal, the list opens with what it held last and says that it is offline |
| Levels are fun | *Nothing here can fail. Ask for a playtest, and say what the player must say or do* |

## An overview

A product's `README.md` says what it is. Its front matter names its `group`, its `users`, its `version` and the
[`screens`](asking-for-pictures.md#the-screens-you-support) it supports. The lists of features are written for you,
between markers, by `proofbook index`:

```markdown
<!-- features:product:start -->
<!-- features:product:end -->
```

| Page | Block |
|---|---|
| `people/README.md` | `people` |
| `people/<person>.md` | `person` |
| `products/README.md` | `products` |
| `products/<product>/README.md` | `product` |
| `products/<product>/<part>/README.md` | `part` |
| `capabilities/README.md` | `capabilities` |

### Unresolved

What is still open goes at the end of the overview, under *Unresolved*, one line each, with what it holds up:

| Kind | What it is |
|---|---|
| **Question.** | A choice only the owner can make |
| **Needed.** | A fact or a value the design lacks |
| **To confirm.** | Requirements sourced `assumption` that nobody has confirmed |
| **Conflict.** | Two pages that say different things |

Look for the answer first, in the other pages and then outside. If what you found helps and does not decide, leave it
under the item, on a line that starts *Found.* Never guess quietly: a guess is a requirement sourced `assumption`.

### The version of a product

A change to what a product does raises the overview's `version`, and sets the version of each page it changed. A change
of wording raises none. The product's repository keeps its own version in the file `proofbook.config.json` names, so a
result says which version it proved.

### Proof from the product

A page asks for what it needs proved, and a row names it:

| It asks under | It gets | The row's way | The id |
|---|---|---|---|
| `proof:` | A picture, made and measured by Lookbook | `picture` | `KEY-P1` |
| `play:` | A run, played and judged by the Proving ground | `autoplay` | `KEY-A1` |

**Rewording a request makes its old result stale.** Each request has a fingerprint of everything it asks for. A result
made for another wording counts as not run, so a promise never passes on proof of a different one.

## Writing so that it can be proved

Write the page, then read each requirement as the person who has to prove it:

- **Name the moment.** "The list with three things on it, one ticked" can be pictured. "The main screen" cannot: which
  one? Each moment worth a promise becomes a named state in the extension.
- **Name the end.** "The shopper adds milk, closes the app, opens it, and milk is there" is a script with an ending
  somebody can see.
- **Say what never happens.** "The list never holds an empty line" is proved by random input trying to make one.
- **Say how many.** "Every level can be won" with `count: 47` fails on the day a 48th level is added, until the page
  agrees.
- **Give a person what only a person can judge.** Whether it is fun, clear or worth paying for is a `playtest` or a
  `customer` row. Saying so is better than a run that pretends.

[Choosing checks](choosing-checks.md) goes on from here.

## Checking the pages

`npx proofbook check` fails on a broken id, a `must` with no check, an unknown way, a request it cannot read, a person
no page describes, or a broken link. It reads no results and needs no network, so it can run on every commit.

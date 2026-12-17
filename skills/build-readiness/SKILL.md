---
name: build-readiness
description: Tests whether a product's pages can be built from without asking anyone, by reading them as a builder who has never seen the product would, and listing every question that builder would have to ask. Gives each page a verdict (ready, ready with assumptions, not ready) and writes the questions under Unresolved. Use for "is this ready to build", "can this be handed over", "what is missing from X", "is the design finished", and as the last step before a design goes to be built.
---

# Build readiness

A design is finished when a session that has never seen the product can build it from the pages alone, and prove it,
without asking. This skill finds out by trying: it reads as that builder, and every place the builder would stop is a
finding. It comes last, after `requirement-quality`, `find-contradictions` and `proof-strength`.

**Read as a stranger.** Use only the pages. Not the code, not what was said earlier in the conversation, not what
you know of the product from elsewhere. If you know the answer and the page does not say it, the page is not ready.

## 1. Set out what is to be built

From the product's overview: what it is, who uses it, the version its pages describe, and the pages of that version.
Read the overview's **Unresolved** first, and note which requirements each item holds up.

## 2. Walk each page as its builder

Go through the page from *Goal* to *How it is validated*, and at each requirement ask: **could I build this now, and
would I know when I had?** Stop wherever the answer is no. The usual places:

| Where the builder stops | What is missing |
|---|---|
| A thing is named and never defined | What it is, in the page, the glossary or a page it links |
| A screen, a message, a list is required, and nothing says what is on it | Its contents, in order, or a mockup |
| A choice is offered and its default is not given | The default, and what a new person sees first |
| A number is needed and absent | The size, the limit, the time, the count |
| A rule is given for the usual case only | What happens when it is empty, full, late, offline, refused, done twice |
| Someone may do something | Who may not, and what they see instead |
| It relies on another feature, product or outside service | That the other one promises what is relied on, on its own page; and what happens when it does not answer |
| Something is kept | For how long, who may see it, and how it is removed |
| It differs by platform, screen or language | Which ones, and what each gets |
| A `must` has no check, or a check that could not be made as written | The check; for a picture or a run, its request and a subject the product could list |
| A request names a subject, a screen or a setting | That the product's overview, brand page or other pages give the builder enough to provide it |
| *Not part of it* is empty | Whether the obvious neighbours of the feature are left out on purpose |

Then ask of the page as a whole: **if every requirement were built exactly as written and nothing else, would the
goal be met?** What the goal needs and no requirement asks for is the most valuable finding on the page.

## 3. Sort the questions

Each place the builder stopped becomes one question. Before keeping it:

1. **Look for the answer on another page** of the product, its people, its brand, a capability. If it is there, the
   finding is a missing link or sentence, and the page settles it.
2. **Research it** when it is a fact about the world: a platform's rule, a standard, what comparable products do.
   Strong evidence settles it, with its sources under *Decisions*.
3. **Otherwise it is open.** Write it under the overview's Unresolved in the form `writing-pages.md` gives: **Needed.**
   for a fact or a value, **Question.** for a choice that is the owner's, with the requirement it holds up.

Do not answer a question by guessing, however reasonable the guess. A guess written as a requirement is sourced
`assumption`, and listed under **To confirm.**

## 4. Give each page a verdict

| Verdict | When |
|---|---|
| **Ready** | Every `must` can be built and checked from the pages, and nothing open holds one up |
| **Ready with assumptions** | It can be built, but only by building on requirements sourced `assumption`. Name them |
| **Not ready** | A `must` cannot be built or cannot be checked without an answer. Name the question |

A product is ready when every page of the version to be built is ready or ready with assumptions, and the owner has
seen the assumptions.

## 5. Report

1. The product's verdict in a line, and how many pages are in each verdict.
2. What was settled, from which page or which source.
3. The open questions, the ones that hold up the most first, each with the answer you would recommend and why.
   Recommendations go in the reply; the page holds only what is open.
4. What you did not read.

Then run `proofbook index` and `proofbook check`.

---
name: requirement-quality
description: Judges whether each requirement on a page or product is well formed: one statement, about what a person or another product can notice, exact enough to fail, needed by the page's goal, and free of how it is built, of plans and of status. Rewrites what the page itself settles and lists the rest. Use for "are these requirements any good", "tighten the requirements", "clean up the wording of X", "is this testable", and before judging a page's checks.
---

# Requirement quality

A requirement is a promise someone will build to and someone else will check. A loose one is built one way and
checked another, and the person gets whichever was easier. This skill reads the statements themselves. It comes before
`proof-strength`: a check cannot be stronger than the statement it checks.

Work from the pages alone. Never open the code to see what a vague requirement "really" means (`writing-pages.md`, "The
pages are the only source").

## 1. Read the page's goal first

Write down, in one sentence, what the page's *Goal* promises and to whom. Every requirement is read against it.

## 2. Ask six things of each requirement

The six are the long-standing marks of a good requirement (necessary, singular, unambiguous, verifiable, feasible, and
free of design), put as questions.

| Ask | A weak requirement | Made good |
|---|---|---|
| **Is it one statement?** | "The list is shared and sorted and works offline" | Three requirements, each with its own id |
| **Is it about what can be noticed?** By the person, or by another product that relies on it | "Uses a queue to deliver changes"; "the service validates the token" | "A change made on one device shows on the others within a second" |
| **Could it fail?** It names a number, a state or a difference someone could observe | "Fast", "easy", "clear", "robust", "supports", "handles", "as appropriate" | The measure in the statement: within a second, at most three taps, every level, never |
| **Does it say who and when?** | "Is notified" | Who is told, by what, how soon after what |
| **Does the goal need it?** | Something true of the product that serves no promise on the page | Moved to the page whose goal it serves, or questioned |
| **Is it free of how, when and whether?** | A library, a file, an endpoint; "will", "planned", "for now", "no longer"; a date; "done", "in progress" | What is true of the product, in the present tense |

Three more, of the set rather than of one statement:

- **The edges are stated.** A rule with a number says what happens at the number, above it and with none. A rule about
  who may says who may not.
- **Priority matches the words.** A `must` is something the product is not working without. A statement with "where
  possible" or "ideally" is a `should`, or is not yet a requirement.
- **Nothing is said twice.** Two requirements that say one thing drift apart; one is kept and the other retired.

## 3. Read the prose the same way

*How it works*, *Not part of it* and *Decisions* keep the same voice: present tense, no dates, no plans, no status,
nothing that would change only because the code was rewritten. A sentence of prose that states a rule no requirement
holds is a missing requirement: note it.

## 4. Rewrite, or list

Rewrite only when the page itself gives the answer **and** nothing to build changes:

- splitting one requirement into the statements it already makes (the first keeps the id, the rest take new ones);
- putting into the statement a measure the page's prose already gives;
- taking out how it is built, a date, a plan or a status;
- retiring an exact duplicate, with its id in `retired:`.

Everything else is listed and left as it is: a measure nobody has given, a `must` that reads like a `should`, a
requirement the goal does not need, a rule in the prose with no requirement. For a missing measure, research it first
(what comparable products do, what a platform requires, what a standard says), settle it on strong evidence, and
otherwise write it under the overview's Unresolved as **Needed.** (`writing-pages.md`, "Unresolved").

Never change what a requirement asks for, its priority or its source without the owner. Never reuse an id. A
requirement whose wording changes keeps its checks: read each one again against the new wording.

## 5. Report

1. How many requirements were read, and how many are sound as written.
2. What was rewritten, by id, and which sentence of the page settled it.
3. What is left, the worst first: each id, which of the six it fails, and the wording you would propose.
4. Rules found in the prose with no requirement.

Then run `proofbook index` and `proofbook check`.

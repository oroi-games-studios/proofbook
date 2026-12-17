---
name: write-an-extension
description: Writes or extends a product's Proofbook extension from what its pages ask for, names states that look at what a person sees, plants faults, and shows by conformance and by breaking the product that its results can be believed. Use for "write an extension for X", "make this requirement provable", "prove fails with no extension lists", "add a screen or flow to the extension", and when a check passes on a broken product.
---

# Write an extension

An extension tells Proofbook what a product has and which state it is in. It never says what passed. The work is done
when the conformance test passes **and** a broken product has been seen to fail.

The guides are in `node_modules/@oroi-games-studios/proofbook/docs/`: `extensions/README.md` for the method, `extensions/web.md`
for a web app, `extensions/any-language.md` and `protocol.md` for anything else, `extensions/engines.md` by engine.

## 1. Read what is asked for

Run `npx proofbook proofs` and `npx proofbook plays`. List each subject, state, setting and event the requests name,
and which of them the extension has (`npx proofbook subjects <product>`). Expose what is asked for, and nothing more.

If a page's request cannot be met as written, say so and propose new wording. Do not quietly prove something nearer to
hand.

## 2. Choose the way in

- A web app: the web kit.
- Rules that run without an engine: an extension for the rules, with `copy`, so that levels can be solved.
- Anything else: the protocol, over a socket if the program prints to standard output.

Import the product's own code. Never write its rules again in the extension.

## 3. Write each state as a question about what a person sees

For each, ask: **what is the worst product for which this still answers yes?** If that product is useless to the
person, look at something else. Watch for what the platform does by itself: a browser ticks a box, an engine plays a
sound, whether or not the product took any notice.

A state answers at once, at any moment, and never throws.

## 4. Hold it still

Seed the randomness, fix the clock, finish the animations, stand in for the network, start from an empty store. Never
use real data, a real account or a production service. Put all that can change what happens next in the hash, and
nothing else.

## 5. Plant faults, and write the known answers

At least one known failure and one known pass for runs, and the same for pictures. Mark the planted subjects
`test: true`, and keep them with the extension. Each known failure says `because`.

Run `npx proofbook conformance <product>`. Fix the extension until it conforms. Never remove a known answer, or loosen
its `because`, to make it pass.

## 6. Break the product

For each request that carries a page's goal: break the promise in the product, run
`npx proofbook prove <id> --dry`, and see it fail for the right reason. **Then put the product back**, and check with
`git diff` that nothing is left.

If the broken product passes, go back to step 3.

## 7. Report

1. The subjects and states added, and the requests they serve.
2. What conformance said.
3. Each way the product was broken, and what the proof said.
4. What is not proved, and why. A `none` from conformance, a check listed "for you to judge" and a request the version
   cannot make all belong here.

Change the product only by adding, and say what was added.

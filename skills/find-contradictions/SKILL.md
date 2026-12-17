---
name: find-contradictions
description: Finds where this repository's pages disagree with each other or with themselves (a promise no requirement keeps, two numbers for one thing, a product relying on something another product does not promise), fixes what the pages themselves settle, and writes the rest under Unresolved. Use for "check for contradictions", "do these pages agree", "clean up the docs of X", and before a design is handed over to be built.
---

# Find contradictions

A contradiction is two statements that cannot both be true of the product. A builder who meets one has to guess, and
the person using the product gets whichever guess was made.

**Scope.** One product at a time, named by the owner. For "all the products", go product by product and finish each.

**The pages are the only source.** Never open the code or its links to see which side is right (`writing-pages.md`, "The
pages are the only source").

## 1. Read

1. Read every page of the product whole, its parts included. Searching for words misses most contradictions, because
   the two sides rarely use the same ones.
2. Search the rest of the repository for the product's name, its tasks and its features' names, and read what other
   pages say about it: other products, capabilities, people, strategy, brand, the glossary.
3. Read the overview's **Unresolved** list. Those are known: do not report them as new, but do test each one, because
   another product's page often already holds the answer.

## 2. Compare

Look in these places, the most harmful first.

| Where | Ask |
|---|---|
| The overview's promise, against the requirements | Does a requirement keep each promise? "Every", "never" and "no" are the words to test: look for the one case that escapes |
| A page's goal and its measure, against its requirements | Could every requirement be met and the goal still missed? |
| A requirement, against the prose, description and table of its own page | Same numbers, same exceptions, same names? |
| Two features of one product that meet | When both apply to the same thing, do they give the same outcome, status, default and limit? |
| One product, against another that relies on it | Does the product relied on promise what the other one needs? |
| Who may do what | Do the pages that offer an action and the pages that limit it agree? |
| A name | Is one thing called two names, or an old name? |

Detail on one page and silence on another is not a contradiction. Neither is a default that another page overrides.
Before keeping a finding, try to write one sentence in which both statements are true. If you can, drop it, or make
the wording say that sentence.

## 3. Settle or leave open

Fix it only when the pages decide it **and** the fix changes nothing to build. They decide it when:

1. one side is sourced `owner` and the other is not: the owner's stands;
2. one side is a requirement and the other is prose, a description or a summary of it: the requirement stands, unless
   the prose is the page's goal or the overview's promise;
3. one side is the page the subject belongs to and the other mentions it in passing: the subject's own page stands.

`code` against `spec` decides nothing. A goal or a promise that the requirements do not keep is never fixed by
weakening the promise: that is the owner's choice. So is anything that changes what the product does, because it
raises the product's version.

- **Fixed:** correct every place that says the wrong thing, descriptions included, and delete its Unresolved item.
  The version stays.
- **Researched:** when the pages do not decide it, look outside before leaving it open: a standard, a platform's own
  rule, a study. Strong evidence for one side settles it, with the sources under *Decisions*; evidence that helps
  without deciding goes under the item as a *Found.* line (`writing-pages.md`, "Unresolved"). What is the owner's alone to
  choose is never settled this way.
- **Left open:** add a `**Conflict.**` line under Unresolved on the overview of the product that has to change, in the
  form `writing-pages.md` gives: both sides, with their ids, and what it holds up. An item another page partly answers is
  narrowed to what is still missing.

After a fix, compare the corrected statement with the rest of its page and its neighbours once more. Settling one
contradiction often uncovers another that it was hiding.

Never change a requirement's source, and never reuse an id.

## 4. Finish

Run `proofbook index` and `proofbook check`. Then tell the owner, briefly:

1. what was fixed, and which page settled it;
2. what is left open, the most harmful to the person first, each with the answer you recommend and why;
3. what you did not read.

Recommendations go in the reply, not on the page. The page holds only what is open.

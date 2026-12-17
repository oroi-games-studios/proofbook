---
name: value-check
description: Asks of each feature of a product who it is for, what they get, whether they would miss it, and what would make it better, then recommends which to keep, improve, merge, question or drop. Use for "is this worth having", "what should we improve in X", "review the value of X", "which features matter", and before designing more features for a product.
---

# Value check

The question is what the product does for a person, not how much it does. A small team pays for every feature
for as long as it exists, so a feature has to be worth keeping, not only worth having built.

Work from the pages and from what the owner says. How hard something is to build is not an argument here.

## 1. Start with the person

Read the product's overview, the pages of the people in its `users:` and, for a product that is sold, its positioning
and goals under `strategy/` where the site has a strategy. Write down, in a sentence each:

- the moment in the person's day when they reach for the product;
- what they would do without it;
- how the product says it is judged.

For a team's own tool the person is nearly always its owner, and the value is their time, their money, or not
having to worry. An agent using a tool is a means to that.

## 2. Judge each feature

Read every feature page whole. For each one:

| Question | A weak answer looks like |
|---|---|
| Who notices it, and when? | "The system"; nobody; only someone reading logs |
| What do they get that they did not have? | A restatement of the feature |
| What happens to them if it is gone for a month? | Nothing |
| How do we know? | No evidence: every requirement is sourced from `code` or `spec`, none from `owner`, `research` or a customer |
| Does it do its job at the moment they need it? | It answers, but somewhere they are not looking, or too late |

Give each one verdict:

| Verdict | When |
|---|---|
| **Keep** | Missed at once, and does its job |
| **Improve** | Wanted, but the person gets less than the page promises |
| **Merge** | Its value only exists as part of another feature |
| **Question** | Nobody has said they want it. Say what would settle it: an answer from the owner, a reading, a customer |
| **Drop** | Its absence would not be noticed |

A feature that protects people (privacy, money, consent, never acting without a yes) is missed only when it fails. Judge
it by the harm it prevents, never by how often it is noticed.

## 3. Look for what is missing

Walk through the person's moment from step 1 with the features as they are written. Note where they have to wait,
check, remember or guess. The best improvement is often there rather than on any page.

## 4. Recommend

1. The product's value in one sentence, as the pages support it.
2. A table of every feature: what the person gets, and its verdict.
3. At most three improvements, the most valuable first. For each: what changes for the person, why we believe it, and
   what would show that it worked.

Say plainly which judgements are yours and which rest on evidence. Change no page until the owner chooses. A feature is
dropped, merged or changed only by them, and the change raises the product's version (`writing-pages.md`, "The version of a
product"). A question only they can answer goes under the overview's Unresolved.

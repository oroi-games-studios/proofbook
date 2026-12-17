---
name: proof-strength
description: Judges whether the checks on a page or product would really prove that people get what it promises, rather than only show that something ran. Grades each check strong, partial, for show or missing, and proposes the few checks that would prove the most. Use for "is the validation strong enough", "check the coverage", "do these checks prove anything", "give this page its checks".
---

# Proof strength

A check is worth having when it fails as soon as the person stops getting the value. This skill judges the checks as
they are written in *How it is validated*, with the `proof:` and `play:` requests they name. It judges the design of
the proof, not the results of the runs, and it never opens the tests or the code.

## 1. Say what has to be proved

For each page write one sentence before looking at its checks: **"This works if [the person] can [get the value], even
when [the thing most likely to go wrong]."** Take it from *Goal* and *Who uses it*, not from the requirements.

Then pick the requirements that carry that sentence, usually one to three. They matter most. A page with twenty checked
details and an unproved goal is weakly proved.

## 2. Grade each check

Ask: **what is the worst version of this feature that would still pass?**

| Grade | The worst version that passes |
|---|---|
| **Strong** | Still gives the person what the requirement promises |
| **Partial** | Keeps some of the requirement and breaks the rest. Name the part that is not proved |
| **For show** | Is useless to the person: the screen opens, the file exists, the run ended, the tests passed |
| **Missing** | There is no check |

Grade each requirement in a row by itself. One check is often listed against four requirements and proves two.

What makes a check strong:

- **It shows the result where the person meets it**: the other phone shows the line, not "the line was saved".
- **It tries the failure.** A rule about who may not, what never or at most is proved only by trying to break it.
- **Something other than the thing being judged decides.** An agent's own "done" proves nothing about its work.
- **It can fail.** It names a number, a state or an observable difference. "Works well" and "looks right" cannot fail.
- **It uses what it put back.** A take-back (undo, restart, retry, revert, restore, untick, a card that returns a
  piece) is proved by using each thing put back through the person's own input and going on to the end, with what is
  shown checked against what is kept after every step. A check that only compares the state with how it was is
  partial: the worst version that passes puts the state back and leaves the screen as it was played, and the thing put
  back cannot be used (`choosing-checks.md`, "Proving a take-back").
- **Everyone in the requirement takes part.** "The others are told" needs another person in the run.
- **The way fits the claim** (`choosing-checks.md` names the ways). Rules suit a unit test, behaviour a
  run of the product, looks a picture, feel and clarity a person using it. Whether people want it or come back needs
  a customer or a reading. A review where a run could settle it depends on someone remembering to look.

### What each technology can show

A check is only as strong as what the thing that runs it can see. Products are made with a few
technologies, and each shows some things and is blind to others. Propose a check the technology can make, and never
grade one strong for something it cannot see.

| Made with | A run or a picture can show | It cannot show |
|---|---|---|
| Unreal Engine, Unity | A level or a match played through the game's own rules to a named end; a menu walked through; an asset, a level from the game's cameras, a widget and where its edges are; a video of a line of play | How it feels in the hand, whether it is fun or fair, the frame rate on a player's machine, anything a store adds (achievements unlocking, cloud saves arriving) unless the store's own test mode is in the run |
| The web | A flow through an app's screens in a real browser with a controlled clock; a screen at every supported size with each element's box and face; two signed-in people in one run | A real phone's keyboard, camera and notifications; a real payment; an email arriving in a real inbox, unless the run names how the message is caught |
| A phone app in a simulator or an emulator | The same flows and screens as on the web, at a phone's sizes | What only a real device has: the camera on a barcode, a push arriving while the app is closed, the store's purchase sheet |
| Blender | A render or a turntable of a model, an icon or a mockup | Anything about the product running: Blender proves how a thing looks, never that it is in the product |
| AWS and other deployed services | A request sent to the deployed service and the answer it gives; that what is stored is private (try to open it unsigned, and be refused); that a published file is the file that was sent | That it holds under real load or cost, and that it comes back after a failure, unless the run causes one |

Two things follow. What a technology cannot show needs a person (one who uses it, a customer, a reviewer) or a
reading, and saying so is better than a run that pretends. And a rule that depends on something outside the product
(a shop's prices, a payment, a store) is proved only when the run says what stands in for it.

## 3. Propose

For the requirements that carry the goal, write the check that would make them strong, in the words of the table:

`| KEY-R1, KEY-R4 | <way> | What is set up, what is done, and what must be seen |`

- Prefer one run that goes through the whole promise to five that each touch a detail.
- Say which existing checks could go because a stronger one covers them.
- Where a requirement is too vague to fail, propose the measurable wording instead of a check.
- Do not propose a check only to fill a row. If nothing could reasonably prove a `must`, question the `must`.

## 4. Report

1. One line per page: the sentence from step 1, and whether it is proved, partly proved or not proved.
2. The checks that are partial or for show, each with the worst version that would pass.
3. At most five proposed checks for a product, in order of what they would prove.

Write checks into the pages only when the owner agrees to them. A check names the test, the run or the person, never a
file path; a run or a picture also needs its `play:` or `proof:` request (`writing-pages.md`, "Proof from the product").
`unchecked: true` comes off only when every `must` has a check. Then run `proofbook index` and
`proofbook check`.

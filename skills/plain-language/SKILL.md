---
name: plain-language
description: Makes a page short, clear and to the point: one idea to a sentence, short common words, the point first, nothing said twice, without changing what any requirement asks. Use whenever writing or editing a page here, and for "make this clearer", "tighten this", "this is too wordy", "shorten X", "make it concise", "simplify the language".
---

# Plain language

A page is read by someone who wants to build from it or decide from it. Every word they do not need costs them time
and hides the words they do. Write so that the reader gets it on the first reading, and cut the rest.

This skill changes how a page says something, never what it says. It applies to every page, and to anything you write
here from the start.

## The rules

**Sentences**

1. **One idea to a sentence.** When a sentence has "and", "which" or a colon carrying a second idea, make two.
2. **Short.** Aim for 15 to 20 words. Split any sentence over 25, the limit the UK government's writing guidance sets
   for the same reason: past it, readers stop following.
3. **The point first.** Say what is true, then the condition, then the reason. "A line shows on the other phones
   within a second" comes before why.
4. **Active, with the doer named.** "The owner approves the post", never "the post is approved".
5. **Present tense.** What the product does, as `writing-pages.md` asks.

**Words**

6. **The short common word.** Use, never utilise. Start, never initiate. Help, never facilitate. Show, never display
   or surface. About, never regarding. So, never therefore.
7. **One word for one thing.** Pick the name and keep it on every page. Two names make a reader look for two things.
8. **No filler.** Cut "in order to", "it is important to note that", "basically", "simply", "currently", "various",
   "a number of", "as well as", "is able to", "in the event that".
9. **No hedges.** "Should generally", "may potentially", "where appropriate" say nothing a builder can use. Say what
   happens, or say it is not decided and write it under Unresolved.
10. **Concrete.** A number, a name, an example. "Within a second" for "quickly"; "the other phones" for "other
    clients".

**Pages**

11. **Say it once.** A fact lives on one page, and other pages link to it. Within a page, the prose does not restate
    the requirements, and the description does not restate the title.
12. **A list or a table for parallel things.** Three or more items of one kind are a list. Things compared on the same
    points are a table. Reasoning stays in sentences.
13. **Cut the wind-up.** No sentence that announces the next one ("This section describes"), and none that sums up
    the last.
14. **Keep one voice.** One kind of English, sentence case, no em dashes, no slogans, nothing that sounds
    written to impress.

## What never changes

- **What a requirement asks.** Its measure, its edges, who and when. If shortening would lose any of them, keep the
  longer sentence. A requirement may run past 25 words when it holds one rule and its measure.
- **An id, a priority, a source, a key, a check's name, a request.** Tests and runs point at these word for word
  (`choosing-checks.md`). A `review` or `playtest` row's check is matched word for word too: reword it only where no
  result has been recorded against it.
- **Names as the product writes them**, in any language.
- **Generated lists**, and anything between `<!-- features:… -->` or `<!-- catalog:… -->` markers.
- **Exactness.** Shorter is better only while it is as exact. Do not swap a precise word for a vague one because it
  is shorter, and do not cut the one clause that says when a rule does not apply.

## How to do a pass

1. Read the page whole first, so you know what it is for.
2. Go through it section by section. For each sentence ask: **what does the reader lose if this goes?** If nothing,
   cut it. If something, say that something in fewer, shorter words.
3. Split long sentences, then cut filler, then swap long words. In that order: most long words leave with the filler.
4. Read each changed requirement against the original. If a builder could now build something different, restore it.
5. Read the page again from the top. If it reads as notes, with the reasoning gone, put back the joining words.
   Short is not the same as clipped.

Do not shorten by dropping "the" and "a", by abbreviating, or by using symbols and arrows for words. That saves the
writer time and costs the reader.

## Report

1. Words before and after, for each page.
2. Any sentence you left long, and why.
3. Anything you found unclear in meaning, not in wording. That is a finding for `requirement-quality` or
   `find-contradictions`, not something to fix by rewording.

Then run `proofbook index` and `proofbook check`.

# The canvas

Every page of a product, its proof and the plans for it, laid out as cards on a board. You pan, zoom in to read, and
step back to see what a thing belongs to.

It comes with [the site](results.md#the-site). Start the site, then open `/canvas/`:

```bash
npm run dev
```

## The boards

| Board | Address | What is on it |
|---|---|---|
| All of it | `/canvas/` | One card for each product, one for what belongs to no product, and your own boards |
| A product's | `/canvas/?product=shoplist` | Five frames, read from left to right |
| Your own | `/canvas/?board=Next%20week` | What you put on it |

The five frames are the same for every product: who it is for, what it does, how people hear of it, how we know, and
what is on the way. Outside *What it does*, a group of more than 12 cards is one stack. Open it to see its cards.

`&card=` and a key or an id opens a board on that card: `/canvas/?product=shoplist&card=SHLIST-R3`. Each page links to
its own card.

A card is never a copy. It is read from the page, and changes when the page does. Nothing you do on the canvas changes
a page.

## What a state looks like

| Sign | State |
|---|---|
| ✓ in green | Pass |
| ✕ on red | Fail |
| ○ | Not run |
| – | No check |
| ? | Unknown: the results cannot be read |

Yellow means that something waits for your answer. The first line counts what fails and what waits. Press a count to go
to each in turn. When some of the results cannot be read, the count says *At least*, and when none can, *unknown*.

## Moving about

| To | Do |
|---|---|
| Pan | Drag the empty board, scroll, or hold space and drag |
| Zoom | Pinch, hold Ctrl (Cmd on a Mac) and turn the wheel, or press `+` and `-` |
| See all of it | Shift and 1 |
| Go to the chosen card | Shift and 2 |
| Find a title or an id | `/`, or Ctrl and F |
| Choose a card | Press it, or Tab to it and press Enter |
| Open a card | Press it twice, or press Enter again |
| Move a card | Drag it, use the arrow keys, or press *Move* and then where it goes |
| Undo, redo | Ctrl and Z; Ctrl, Shift and Z |

A card keeps its place when its page changes, takes another name, or gets new neighbours. A new page takes a free place
and is marked *new* until you choose it. *Tidy* lays one frame out afresh. It changes only where the cards lie: every
note and arrow stays, and a card with an arrow to it stays out of the stack. The frame stays where it is. It takes the
shape that shows the whole board largest, and no other frame moves for it.

## What is on the way

These folders lie beside the pages. None of them is needed, and nothing is said of one that is not there.

| Folder | One file is |
|---|---|
| `questions/<product>/<impact>/q012-a-few-words.md` | A question for the owner. The impact is `critical`, `high`, `medium` or `low`. `proposals` in its place holds proposed checks |
| `proposals/<product>/<name>.md` | A design the owner has not decided on |
| `research/<product>/<name>.md` | What somebody found out |
| `mockups/<product>/<name>.html` | A page or a picture that draws a design |
| `boards/` | The boards |

Something waits for the owner while it is one of these:

- A question with nothing under its `## Answer` heading. The answer `research` sends it to an agent instead.
- A proposal that is still in its folder.
- An item that starts with **Question.** or **To confirm.** under `## Unresolved` on a page, unless a question's file
  names the same id or page.

With a git history, a card says for how many days it has waited.

## A board as a file

Each board is a file in the open [JSON Canvas](https://jsoncanvas.org/) format: `boards/products/<product>.canvas`, or
`boards/<name>.canvas` for your own. An agent can write one as it writes any file.

```json
{
  "nodes": [
    { "id": "f1", "type": "group", "label": "First", "x": 0, "y": 0, "width": 720, "height": 340 },
    { "id": "c1", "type": "file", "file": "products/shoplist/the-list.md", "ref": "SHLIST", "x": 20, "y": 20, "width": 320, "height": 280 },
    { "id": "c2", "type": "file", "file": "products/shoplist/the-list.md", "ref": "SHLIST-R1", "x": 360, "y": 20, "width": 280, "height": 200 },
    { "id": "n1", "type": "text", "text": "Ask a shopper first", "changed": "2026-01-31", "x": 0, "y": 380, "width": 260, "height": 160 }
  ],
  "edges": [
    { "id": "e1", "fromNode": "n1", "toNode": "c1", "label": "before" }
  ]
}
```

A card is a `file` node. `file` is a path from the root of the pages. `ref` is the name that never changes, and is
looked for first, so a page that has moved is still found:

| A card for | `ref` |
|---|---|
| A page with a key | Its key, `SHLIST` |
| One requirement | Its id, `SHLIST-R1` |
| A picture or a run | Its id, `SHLIST-P1` |
| A page's checks of another way | The key and the way, `SHLIST/unit test` |
| A question | The product and the number, `shoplist/Q12` |
| Anything else, such as a whole product by its `README.md` | None |

Write the day in `changed` on a note, since a note shows its age. What the canvas does not know is kept as it is.

Sizes that show all a card has to say: 320 by 280 for a page, 280 by 240 for a picture or a mockup, and 280 by 200 for
the rest.

If a file changes while you have the board open, the canvas shows what it holds. If you had a change that was not saved
yet, it writes over nothing and asks which to keep. A file that cannot be read is left as it is, and its board cannot be
changed until the file is mended.

## Who sees what

| Where the site is | What the canvas shows | Can a board be changed |
|---|---|---|
| Your computer, under `npm run dev` | Everything | Yes |
| The same site, opened from another computer or through a tunnel | The cards of the pages | No |
| A built site | The cards of the pages, with the day they were read | No |

The questions, proposals, research notes and boards are private: they hold prices, plans and thoughts. The site has no
sign-in to check. So away from your computer the canvas shows nothing of them, their number included.

A board is saved only into `boards/`, and only from the site's own page.

One way in looks just like your own computer: a port you forward yourself, as with `ssh -L` or `ssh -R`. Whoever opens
the site through it sees everything and can change the boards. Forward the port to nobody but yourself.

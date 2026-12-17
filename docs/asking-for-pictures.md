# Lookbook: asking for pictures

A page asks for a picture in its front matter, under `proof:`. Lookbook makes it from the product and measures it.

```yaml
proof:
  - id: SHLIST-P1
    subject: screen:list
    show: The list with three things on it, one of them ticked
    kind: still
    settings: { state: three-things, screens: supported, scheme: [light, dark] }
    text: [Milk, Bread, Coffee]
```

A `picture` row in *How it is validated* then names it: `| SHLIST-R3 | picture | SHLIST-P1 |`.

## The request

| Field | What it says |
|---|---|
| `id` | The page's key, `-P` and a number. Never used twice |
| `subject` | `<kind>:<name>`, as the extension lists it. The kind is `screen`, `level`, `scene`, `flow` or `asset`. A `*` matches any text: `level:*` is every level |
| `show` | The moment, in a sentence |
| `kind` | `still` |
| `settings` | How to set it out: see below |
| `text` | Words that must be on screen, whole |
| `notText` | Words that must not be |
| `allow` | What to let through for this picture alone: `colours`, names of reserved colours; `offScreen`, names, ids or roles of elements that may leave the picture |
| `product` | The product, on a page that is no product's |

An unknown field is an error, so a misspelt one never silently asks for nothing. The format holds a few more kinds and
fields that this version cannot make, listed under [limits](limits.md). `check` warns about them and `prove` fails
them.

### The settings the core reads

| Setting | What it does |
|---|---|
| `state` | The named state to open on. The picture fails if the extension does not report it |
| `screens` | `supported`, or names from the product's `screens` |
| `resolution` | `1920x1080`, instead of `screens` |
| `count` | With a `*`, how many subjects there must be |
| `group` | With a `*`, only subjects of this group |
| `seed` | The seed. Left out, one is worked out from the request |

Any other setting is the product's own (`language`, `scheme`, `difficulty`). The extension lists the ones it takes, and
a request for another fails before anything starts.

**A setting given as a list makes a picture of each value.** With two screens and two schemes, the request above makes
four pictures, and passes only when all four do.

With neither `screens` nor `resolution`, the picture is taken on the first screen the product names.

## The screens you support

On the product's overview:

```yaml
screens:
  - { name: mobile, size: 390x844, safe: { top: 47, bottom: 34 }, minText: 14 }
  - { name: desktop, size: 1440x900, minText: 12 }
  - { name: large-ui, size: 1920x1080, scale: 150 }
```

`safe` is the inset that text and controls stay inside, one number or one for each side. `minText` is the smallest
text, in pixels. `scale` is the interface scale in percent. Safe area and text size are checked only where a screen
names them.

## What is measured

**Always:**

| Check | Fails when |
|---|---|
| captured | The product could not be started, set out or pictured |
| state | The extension does not report the named state |
| no error | The product logged an error on the way there |
| size | The picture is not the size of the screen |
| not blank | The whole picture is one colour |

**Where the extension can read the layout:**

| Check | Fails when |
|---|---|
| off screen | An element lies partly outside the picture. Content a person can scroll to is let through |
| safe area | Text or a control lies outside the safe area |
| overlap | Two texts, or a text and a control it does not belong to, are drawn over each other |
| cut off | Text runs past an edge that hides it |
| too small | Text is smaller than the screen's `minText` |
| stretched | An image is drawn at a ratio it was not made for |
| shows "…" | Words under `text` are not on screen |
| does not show "…" | Words under `notText` are |

**Where the brand page says so:** palette, reserved colours, pixel grid, transparency and type.

Where a fault has a place, it is framed on a copy of the picture, in the report and on the site.

**What was not measured is never passed.** When an extension cannot read the layout, those checks are listed "for you
to judge". A request that needs the words (`text`, `notText`) then fails, and says why.

## Your look

The rules of a product's look are values in the front matter of its brand page, `brand/<product>.md`:

```yaml
look:
  palette: ["#1f2a2e", "#fbf7ee", "#2f6b4f"]
  paletteOutside: 1%
  faces: [Inter, Noto Sans]
  reserved:
    - { name: alarm, hex: "#e5484d" }
  pixelGrid: { size: 320x180, scale: 6 }
  transparency: none
```

| Key | The check |
|---|---|
| `palette` | Every pixel is one of these colours, or a blend of two, as a soft edge is |
| `paletteOutside` | The share of pixels let outside it: 1% unless you say, and none where there is a `pixelGrid` |
| `faces` | The families text is really drawn in, letter by letter. A fallback font fails |
| `reserved` | A colour that appears only in pictures whose `allow.colours` names it |
| `pixelGrid` | Every art pixel is one whole block. Colours then have to match exactly |
| `transparency: none` | No half-transparent pixel |

Every key is optional. A key the tool does not know is listed for you to judge, never passed.

A product that shows photographs has colours no palette holds. Leave `palette` out, and use `reserved` for the colours
that matter.

## The same picture every time

A picture is taken with a fixed seed and size, and the extension holds the clock still. The conformance test takes each
twice and compares them. Text is drawn a little differently from one operating system to the next, and a machine may
lack a font. So make the pictures you keep on one kind of machine.

# By engine

How to write an extension for a product made in each of these. **This page is advice, not a tested kit.** It says which
parts of an engine answer which call, and what usually goes wrong. Only [the web kit](web.md) and the Python and C#
helpers are tested here. If you build one of these, [share it as a kit](writing-a-kit.md).

Read [writing an extension](README.md) and [any language](any-language.md) first.

## Decide between the rules and the engine

Ask first whether your game's rules run without the engine.

| If they do | If they do not |
|---|---|
| Write an extension for the rules alone. It plays thousands of moves a second, can copy a state, and so can solve levels | Write one that runs the engine. It is slower, and shows what the player really gets |

Many games want both: the rules for "every level can be won", the engine for "this level can be won with the
controller" and for every picture. Give each its own subject names (`level:` and `scene:`), since two extensions of one
product may not list the same subject.

Rules that run without the engine keep no screen. They cannot show that the screen agrees with them, so prove undo and
restart in the engine.

## Unity

| Call | With |
|---|---|
| The connection | `ProofbookServer.cs` over `"transport": "socket"`, since Unity prints to standard output. `Poll()` once a frame, on the main thread |
| `start` | `SceneManager.LoadScene`, then `Random.InitState(seed)` |
| `apply` | The Input System's test devices (`InputTestFixture`), or your own input layer |
| Settling | `Time.captureFramerate`, so that each frame is the same length. Answer after a fixed number of frames |
| `state` | A hash of your game's model, and the named states |
| `capture` | A camera into a `RenderTexture` of the screen's size, then `EncodeToPNG` |
| `layout` | `RectTransform.GetWorldCorners` for UGUI, `worldBound` for UI Toolkit. Turn the y axis over: Unity counts from the bottom |
| The command | A development build, or the editor with `-batchmode`. Leave out `-nographics` when you take pictures |

`Poll()` answers within one call, and a scene takes several frames to load. So begin the work in one frame and answer in
a later one: change the helper to keep the call and reply when you are ready.

Put the code in an assembly definition that is for the editor and development builds only.

## Unreal Engine

| Call | With |
|---|---|
| The connection | A small socket client in a plugin, following [the five steps](any-language.md#in-another-language), with the engine's own JSON |
| `start` | Open the level, and seed your `FRandomStream`s. Global `FMath::Rand` is shared, so do not rely on it |
| `apply` | Enhanced Input's injection, or your own player controller |
| Settling | `-UseFixedTimeStep` with `-FPS=30`, then tick a fixed number of frames |
| `capture` | A high resolution screenshot, or a scene capture into a render target |
| `layout` | Widget geometry: `GetCachedGeometry`, in absolute coordinates |
| The command | A development build, or the editor with `-game`. `-RenderOffScreen` for pictures with no window. `-nullrhi` draws nothing |

Put it in a module of type `DeveloperTool` or `Editor`, in a plugin that shipping builds leave out. Temporal
antialiasing and streamed textures make the first frames differ: let them settle before a picture, or turn them off.

## Godot

| Call | With |
|---|---|
| The connection | `StreamPeerTCP` from an autoload, or the C# helper in the .NET build |
| `start` | `change_scene_to_file`, and `seed()` |
| `apply` | `Input.parse_input_event` |
| Settling | `--fixed-fps 60`, and a fixed number of `process_frame`s |
| `capture` | `get_viewport().get_texture().get_image().save_png()`, after `frame_post_draw` |
| `layout` | `Control.get_global_rect()` |

`--headless` draws nothing. Leave it out when you take pictures.

## Blender

It can be pictured and not played: `asset:` subjects with `captures: true` and no drivers.

Blender runs Python, so the Python helper works inside it:

```json
{ "command": ["blender", "--background", "--factory-startup", "--python", "proof/blender.py"], "transport": "socket" }
```

Use the socket, since Blender prints to standard output. Open a copy of the file, never the file itself. Set the
resolution from `screen`, fix the render seed, and write a still with `bpy.ops.render.render(write_still=True)`. Render
on the processor when the pictures have to be the same from one machine to the next.

## Phone apps

| | iOS | Android |
|---|---|---|
| Runs on | The Simulator | An emulator |
| Driven by | XCUITest, or Appium | UI Automator, or Appium |
| `capture` | `xcrun simctl io booted screenshot` | `adb exec-out screencap -p` |
| `layout` | The accessibility tree and its frames | The view hierarchy and its bounds |
| A fresh start | Install the app again for each session | `adb shell pm clear <package>` |

Set the status bar to a fixed time (`xcrun simctl status_bar`, or Android's demo mode), or no two pictures match. A
phone counts in points and draws in pixels: report `pixelRatio`, and give boxes in points. Put the safe area in your
product's `screens`.

If your app is written once for both, write one extension with a `platform` setting.

## A command line tool

`apply` runs a command in a temporary folder, and the state is what it printed and what it left there:

- `start` makes an empty folder, and `end` removes it;
- an input is a list of arguments, `["add", "milk"]`;
- the hash covers the folder's files, the output and the exit code;
- states ask about them: `milk-in-the-file`, `said-what-went-wrong`.

## A service

Expose flows, not endpoints: `flow:order-and-cancel`.

- Run the service on your own machine with a database of its own, emptied at `start`. **Never point an extension at a
  production service.** Random input will find the button that deletes things.
- An input is a request: `{ "post": "/orders", "body": { "item": "milk" } }`.
- States ask what another person would see: `order-listed-for-the-shop`.
- Leave times and generated ids out of the hash, or number them in the order they appear.

## Keeping it out of what you ship

| Made with | How |
|---|---|
| The web | The extension lies in `proof/` and nothing in the app imports it. Serve planted pages from the extension's folder, never from the app's |
| Unity | An assembly definition for the editor and development builds only |
| Unreal | A `DeveloperTool` or `Editor` module, in a plugin shipping builds leave out |
| Anything | It listens to nothing unless `PROOFBOOK_PORT` is set |

Then check it. Put a word nobody else would write in the extension, such as `proofbook-planted-7f3a`. Have your release
build search what it made for that word, and fail if it is there. Test that check once, by leaving the extension in.

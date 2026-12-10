# design

A read-only design canvas kept in the repository: one self-contained viewer file, and an empty `canvas.json` to start from. The format and the viewer's behavior are described in [`docs/design-canvas.md`](../../docs/design-canvas.md).

## Files

- `files/design/index.html`: the viewer. One file, no dependencies, no network. It carries a version marker, `<meta name="canvas-viewer">`.
- `files/design/canvas.json`: an empty canvas (`format: 1`) with the pages `elements`, `components`, `screens` and `trials`.
- `example/`: a small example canvas that uses every part of the format. It is not copied into projects.

## Open it

Serve the `design/` folder with any static server bound to localhost, then open the address it prints:

```sh
python3 -m http.server --bind 127.0.0.1 4173 --directory design
```

A page opened straight from disk cannot read `canvas.json`, so the viewer asks for a server.

To look at the example from a clone of the kit:

```sh
python3 -m http.server --bind 127.0.0.1 4173 --directory modules/design
# then open /files/design/index.html?canvas=../../example/canvas.json
```

## Commands

```sh
kit design check [directory] [--find <text>]...
kit design move <downloaded folder> [--to <directory>]
```

`check` reads the folder (default `design`) and changes nothing. It reports a board without a file and a file without a board, `order` that differs from `boards`, a page that does not exist, overlapping frames, a draft-named board (`Trial-`) outside the `trials` page, a narrow board apart from its wide counterpart, leftovers of the hosted tool's runtime, a network address a board would load, a link to a board that does not exist, and any text given with `--find` that is still present. It exits with 1 when it reports anything.

`move` takes a folder that holds a hosted canvas's `canvas.json` and its board files, and writes `boards/`, `assets/fonts/` and `canvas.json` into the canvas folder. It refuses a canvas that already has boards. Downloading the hosted canvas is outside the kit: it needs the hosted tool's own account and tools. Boards that have logic of their own, use template values or draw another board inside them are still moved, and are listed for a look by hand.

## Rules

- The viewer is never edited in a product repository. A fix goes into the kit and the file is copied again.
- `canvas.json`, `boards/`, `shared/` and `assets/` belong to the product repository.
- `kit init design` copies files only. It does not create or change `package.json`, installs nothing and runs none of the project's scripts.
- `kit init design` copies the empty `canvas.json` only when the repository has none. Applying the module again replaces `index.html` with the kit's current viewer and leaves an existing `canvas.json` as it is.
- Boards are plain HTML files named in `canvas.json`. Memos inside a board are marked with `data-canvas-rail`, `data-canvas-memo` and `data-canvas-pin` so the viewer can count them.

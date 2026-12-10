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

## Rules

- The viewer is never edited in a product repository. A fix goes into the kit and the file is copied again.
- `canvas.json`, `boards/`, `shared/` and `assets/` belong to the product repository.
- `kit init design` copies the empty `canvas.json` only when the repository has none. Applying the module again replaces `index.html` with the kit's current viewer and leaves an existing `canvas.json` as it is.
- Boards are plain HTML files named in `canvas.json`. Memos inside a board are marked with `data-canvas-rail`, `data-canvas-memo` and `data-canvas-pin` so the viewer can hide and count them.

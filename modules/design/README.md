# design

A read-only design canvas kept in the repository: one self-contained viewer file, and an empty `canvas.json` to start from. The format and the viewer's behavior are described in [`docs/design-canvas.md`](../../docs/design-canvas.md). How work moves through a canvas (drafts, confirming, bringing code in line) is the [design canvas procedure](../../docs/procedures/design-canvas.md).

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
```

`check` reads the folder (default `design`) and changes nothing. It reports a board without a file and a file without a board, `order` that differs from `boards`, a page that does not exist, overlapping frames, a draft-named board outside the draft page (defaults to `Trial-` on `trials`, overridable via `"draft": { "page": "...", "prefix": "..." }`), a narrow board apart from its wide counterpart, a network address a board would load, a link to a board that does not exist, a shared-part marker (`<!-- part:Name ... -->`) that is unclosed, points to a missing source board or differs from a matching marked block in its source board, and any text given with `--find` that is still present. It exits with 1 when it reports anything.

`check` also says when `design/index.html` is not the viewer this kit ships, by its version line or, with the same version, because the file was edited or formatted. `kit init design` replaces it and keeps `canvas.json` and the boards. `kit check` reports the same viewer check under the `rules` column whenever a repository has `design/canvas.json` (repositories without a canvas are left alone).

One format is checked: the latest. A canvas in an older format is not read; the check lists what to change to reach the latest format, and is run again after the change. A canvas in a newer format needs a newer kit.

When `canvas.json` has a `copy` field, `check` also compares wording. `copy` lists the files or folders that hold the product's own strings, relative to the canvas folder: `"copy": ["../src/i18n"]`. Text shown on a board that is nearly one of those strings, but not the same, is reported: the usual cause is that the wording changed in the code and the board still shows the old one. Text with no near string is taken for sample content and left alone, and boards on the `trials` page are not read, since a draft may show wording the code does not have yet. The files are read as text for their string literals, so a message built from pieces can be missed. Without `copy` this part is skipped; the check never asks a repository to gather its strings.

## Rules

- The viewer is never edited in a product repository. A fix goes into the kit and the file is copied again.
- `canvas.json`, `boards/`, `shared/` and `assets/` belong to the product repository.
- `kit init design` copies files only. It does not create or change `package.json`, installs nothing and runs none of the project's scripts.
- `kit init design` copies the empty `canvas.json` only when the repository has none. Applying the module again replaces `index.html` with the kit's current viewer and leaves an existing `canvas.json` as it is.
- Boards are plain HTML files named in `canvas.json`. Memos inside a board are marked with `data-canvas-rail`, `data-canvas-memo` and `data-canvas-pin` so the viewer can count them.

# Design canvas in the repository

- Status: **draft for discussion**, written on 2026-12-10. Section 10 lists what the owner has decided. The viewer and the check are built, in the [`design` module](../modules/design/); the rest is not.
- This document is design background, like [`redesign.md`](redesign.md). An agent doing a task reads the [design canvas procedure](procedures/design-canvas.md), which [`START.md`](START.md) points to, and the format in the [`design` module](../modules/design/README.md).

## 1. Why

The owner settles how a screen looks visually before code is written. The canvas is a **pre-code exploration and decision gate**, not a permanent mirror of every shipped screen. It records what is being proposed, what was confirmed, who decided, and which commit or PR brought it into code; once shipped, the running product code (and any live stories or previews) is the source of truth.

The owner only views the canvas; an agent makes almost every edit. Kept as files in the product's repository, the canvas gains four things:

- **It is versioned with the code.** History is Git, and a removed draft is found by commit.
- **It changes in the same branch and pull request as the screen.** A board and the decision records that cite it change together.
- **Any agent can edit it.** A board is a plain file. No connector or special tool is needed.
- **No account is needed to view it.** One small viewer file opens it on the owner's computer.

## 2. Scope

In:

- A file layout and a structure file for a canvas kept in a repository.
- A rule for what a board file is.
- A read-only viewer that opens on the owner's computer.
- A read-only check.
- How the canvas ties to commits and decision records.

Out, decided on 2026-12-10 (the owner views only, on one computer):

- Editing in the viewer. Boards and notes are changed by editing files.
- Hosting, sign-in, sharing by link, comments.
- Narrow or touch layouts for the viewer itself. (Boards that draw a narrow screen are content and stay.)
- Importing from other design tools.

What the canvas has to do:

- Hold several pages. The page a board is on is its state: confirmed or draft.
- Place boards with a position, size, title and page.
- Let a board fill its frame height, and let a board take clicks inside the canvas.
- Place notes with a position, width, text and page. A note can be a row heading, and can have a color.
- Open on a chosen page.
- Link from one board to another.
- Draw one board inside another, for shared parts such as a header.
- Carry memos inside a board, each pinned beside the spot it is about.
- Share style sheets between boards.
- Use fonts and images that are kept with the canvas.

## 3. Layout

One folder at the root of the product's repository.

```text
design/
  canvas.json      structure: pages, boards, notes
  index.html       the viewer, one self-contained file
  boards/          one HTML file per board
  shared/          style sheets used by more than one board
  assets/          fonts and images
```

The viewer is copied into the repository as one file with a version marker. The kit holds the original in a new `design` module, beside an empty `canvas.json` with the standard pages. The canvas then opens with any static file server and does not need the kit installed.

- The copy in a product repository is never edited there. A fix goes into the kit, and the file is copied again.
- `kit check` reports a repository whose viewer is older than the kit's.
- `canvas.json`, `boards/`, `shared/` and `assets/` belong to the product repository. Nothing from the kit overwrites them.

## 4. Structure file

The meanings below are this document's.

```json
{
  "format": 1,
  "title": "Product design",
  "launch": { "page": "screens" },
  "copy": ["../src/messages"],
  "pages": [{ "id": "screens", "name": "Screens" }],
  "boards": {
    "Report-Share.html": {
      "page": "screens",
      "x": 0,
      "y": 240,
      "w": 1180,
      "h": 900,
      "title": "Report · confirming before sharing",
      "expand": "fill",
      "is_interactive": false
    }
  },
  "order": ["Report-Share.html"],
  "notes": {
    "basis": { "page": "screens", "x": 0, "y": 0, "w": 520, "text": "…", "fill": "blue", "kind": "title1" }
  }
}
```

- `format` is the version of this layout. The viewer and the check refuse a number they do not know.
- A board's key is its file name under `boards/`. Every key has a file and every file has a key.
- `x`, `y`, `w`, `h` are in canvas units, one unit to one CSS pixel at 100% zoom. Frames on one page do not overlap.
- `expand`: optional. The viewer draws every board at `w`×`h` and ignores it. Content that does not fit the frame is cut off without scroll bars.
- `is_interactive: true`: clicks go into the board. Every other board ignores the pointer. A scroll or a middle-button drag over a board that takes clicks still moves the canvas, so such a board does not scroll inside the viewer.
- `order` is the drawing and reading order of boards.
- `copy` is optional: the files or folders that hold the product's own strings, relative to the canvas folder. It turns on the wording check of section 8. A repository that does not keep its strings in one place leaves it out.
- `draft` is optional: `{ "page": "...", "prefix": "..." }` to override the default draft page (`trials`) and draft board prefix (`Trial-`) checked by `kit design check`.
- `wording` is optional: the owner's own words for notes, which turn on the note checks of section 8. `dated: true` asks every note that is not a heading for a `YYYY-MM-DD` date. `basis` is the text a basis note on a confirmed page contains. `confirmed` is the word that marks a confirmed group heading, followed by `·` or `(`; `past` exempts a draft group kept on purpose. `undecided` is the text that marks a draft group heading. Each part runs only when its key is set. The kit holds no one's words; ThreeLight's are in [`defaults.md`](defaults.md).
- A note has `text`, a position and a width; its height follows the text. `fill` is `blue`, `orange` or `yellow`, or absent. `kind: "title1"` marks a heading.

## 5. Board files

A board is an ordinary, complete HTML document.

- It opens by itself in a browser, straight from disk, and looks the same as in the viewer.
- It needs no script to draw. Scripts are allowed only in boards marked `is_interactive`.
- It loads nothing from the network. Fonts and images come from `assets/`, shared styles from `shared/`, both by relative path. (Open, section 10.)
- It links to another board by relative file name.
- It is drawn for the width in `w`.

A board may carry memos about single spots on the screen it draws (confirmed by the owner, 2026-12-10):

- A rail down the left side of the board holds the memos. The screen is drawn to its right at its real width, so the board is wider than the screen by the rail.
- Each memo sits at the height of the spot it is about, and a numbered pin marks that spot on the screen's edge.
- The rail is annotation, not design. It is marked so that the viewer can count the memos and the check can tell the rail from the screen.
  The marking is by attribute: the rail element carries `data-canvas-rail`, each memo `data-canvas-memo`, and each numbered pin on the screen `data-canvas-pin`. The memo count is the number of `data-canvas-memo` elements. The viewer always shows the rail: a control that hid it was built and removed on 2026-12-10, because every board changed shape when it was pressed.
- A sticky note on the canvas speaks about a group of boards; a memo in the rail speaks about one spot.

A memo can be placed with CSS anchor positioning, with a plain numbered list as the fallback where a browser lacks it, or its position can be fixed when the board is written. Which one is open (section 10).

## 6. Shared parts

Boards may draw one board inside another, for a header or a footer, with attributes that choose a variant. Options:

| Option | For | Against |
| --- | --- | --- |
| A. Copy the part's markup into each board between marker comments; the check fails when a copy differs from its source, and a script refreshes the copies | Boards stay plain and open alone. No script in the board | Duplicated markup. Variants must be expressible as marked blocks |
| B. A small script in each board fetches and inserts the part | One source | Boards no longer draw without script, and do not open from disk |
| C. A build step writes the boards from sources | One source, plain output | Two sets of files, and a step to forget |

Proposed: A, provisionally. An agent makes the edits, so duplication costs little, and the check is what keeps copies honest. This is decided only when the first canvas that uses shared parts is written.

## 7. Viewer

One HTML file, no dependencies, read-only.

- Reads `canvas.json` from its own folder and draws each board of the current page as a frame at its position and size, with the title above it.
- Draws notes in place: color, heading size for `title1`, line breaks kept.
- Switches pages. Opens on `launch.page`.
- Pans with a scroll (two fingers on a trackpad, or the wheel) and with a drag of the middle mouse button. Zooms toward the pointer with a pinch or the wheel held with Ctrl or Cmd. Cmd or Ctrl with + and − zooms the canvas around its center, not the browser page, and with 0 fits the page. Fits the page on opening.
- A drag with the primary button does not pan. It is left to the browser so text can be selected, and so a three-finger drag, which the system sends as a primary-button drag, does nothing to the canvas.
- Loads a board only when its frame comes near the view, because a page can hold dozens of boards.
- Opens a board alone in a new tab from its title.
- Says under a board's title how many memos it has. Memo rails are always shown.
- Follows a link between boards by moving to the target board, on whichever page it is.
- Keeps the page and the board in the address (`#page=screens&board=Report-Share`), so a decision record or a chat message can point at one board.
- Shows a collapsible, session-only right-hand review panel when opened with `?review=BoardA,BoardB` (or repeated `?review=BoardA:summary|point@.selector&review=BoardB`). Items keep persistent numbers (`1`, `2`, `3`, …); clicking an item switches pages, focuses that board, and expands its accordion notes. Detail points ending in `@.class`, `@#id`, or `@[attr]` zoom and spotlight that exact DOM element inside the board without modifying any canvas file. Opening the viewer without `?review=` hides the panel completely.
- Shows a plain message when `canvas.json` cannot be read or its `format` is unknown.

Opening: a browser does not let a page opened from disk read a neighboring JSON file, so the canvas is served by a local static server bound to this computer. Each repository documents one command for it. Which command is open (section 10).

## 8. Check

Read-only, like `kit check`. It reports and changes nothing. It is `kit design check`.

The viewer: `index.html` in the folder is compared with the one the kit ships. A different version line, or the same version with other bytes, is reported with the command that replaces it. `kit check` runs this viewer check along with target-state checks for `design/shared/tokens.css` (`design-tokens`) and the `wording` field in `canvas.json` (`design-wording`) in its `rules` column whenever a repository has `design/canvas.json`.

Shared parts: a `<!-- part:Name ... -->...<!-- /part:Name -->` block is checked for a closing marker and a matching `Name.html` source board; when the source board defines a marked block with the same attributes, copies that differ from it are reported.

Formats. There is one check and it reads the latest format only. It does not keep code for older formats. When the format changes:

1. `FORMAT` goes up by one, and the checks are rewritten for the new format.
2. One entry is added to the list of changes in the check: what to change in a canvas of the previous format, in words an agent can follow.
3. The viewer is changed to read the new format, and its version line goes up.

A canvas in an older format is then not read. The check prints the entries from its format up to the latest, and ends with "set `format` and run the check again". Whoever runs the check makes those changes in the repository, in one commit with the new viewer. A canvas in a newer format than the check knows is told that it needs a newer kit. Nothing updates a repository on its own.

Wording, only when `copy` is set: text shown on a board outside the draft page that is nearly one of the product's strings but not the same. The product's files are the source; the board is what has gone stale. Text with no near string is taken for sample content and is not reported, and draft boards are not read. The files are read as text for their string literals, in any layout (message catalog, constants file), so a message built from pieces can be missed. The check never proposes that a repository reorganize its strings.

Notes, only when `wording` is set (section 4): a note without a date, a canvas with no basis note on a confirmed page, a group heading marked confirmed still on the draft page, and one marked undecided on a confirmed page. Only the first line of a note is read for a heading. Pages other than `elements`, `components`, `screens` and `trials`, such as an earlier version, are neither confirmed nor draft.

Not built yet: a board name cited in the repository's documents.

- `canvas.json` does not match section 4, or `format` is unknown.
- A board key without a file, or a file without a key.
- Overlapping frames on one page.
- A link to a board that does not exist.
- A network address in a board.
- A draft-named board outside the draft page, and a confirmed group left on the draft page.
- A note without a date. A missing basis note.
- A narrow-screen board placed away from its wide counterpart.
- Old values or words given on the command line that are still present.
- A copied shared part that differs from its source (option A).
- A board name cited in the repository's documents that does not exist.

## 9. Ties to the repository

- **History is Git.** A removed draft is found by commit. There is no separate version list.
- **A change to a screen and its canvas go in one pull request.** Then renaming a board and fixing the decision records that cite it is one change.
- **The basis note stays, and gets smaller.** Being in the same commit does not make the canvas match the code. The note lists only the differences: what the canvas is ahead on (confirmed, not built) and what it is behind on. When there is none it says so, with the date it was compared.
- **A decision record cites a board by path**, which the check can follow.
- **Merged and deployed stay separate words**, as now.

Visibility is a real consequence. A canvas in a public repository publishes its drafts, its undecided options and its notes.

- Everything is tracked, drafts included. An untracked draft has no history, no backup, and does not appear in another worktree.
- Before the first commit of a canvas into a public repository, its notes and boards are read once for anything that must not be public: words quoted in notes, plans not yet announced, screenshots of other people's products.
- A draft that must not be public is not drawn on a public repository's canvas. Where it goes instead is decided when the first one appears.

## 10. Decided and open

Decided by the owner on 2026-12-10:

- **Public repositories.** The whole canvas is tracked in the product's repository, drafts included, under the conditions in section 9.
- **Where the tooling lives.** In this kit, as a `design` module: the viewer original, the empty canvas, the check and the procedure. Not in the UI library, which is product code. If the viewer grows into an editor it is split out then.
- **Where the viewer lives.** One file copied into each repository from the module (section 3).
- **Memos inside a board.** Kept as section 5 describes: a rail on the left, each memo at the height of its spot, a numbered pin on the screen's edge. The viewer counts the memos and always shows the rails; the control that hid them was built and removed on 2026-12-10 after the owner tried it. How a memo is placed is still open.
- **Applying the module again.** `kit init design` copies the empty `canvas.json` only when the repository has none, and never overwrites one that exists. The viewer file is replaced each time. A module names such files in the `keep` list of its `module.json`. `kit init design` only copies files: it does not create or change `package.json`, installs nothing and runs none of the project's scripts.
- **Not offered unasked.** An agent does not bring the design module up on its own. A repository that has the canvas folder uses it; one that does not is left alone unless its owner asks. `kit check` may name the module among what a repository could add, since running the check is asking that question. No refusal is recorded anywhere: not in the product repository, not in the skill, not in a file of the kit's own.
- **Where the rules live** (decided on 2026-12-13). The rules anyone could follow are the [design canvas procedure](procedures/design-canvas.md). The owner's own choices (page names, board prefixes, note voice and fixed wording, visual principles) are under "Design canvas" in [`defaults.md`](defaults.md). The installed skill only names when it triggers.
- **Canvas role: lightweight decision gate** (decided on 2026-12-13). The canvas exists to review and confirm visual changes before writing code, not to maintain a permanent 1:1 HTML replica of every shipped screen. Once a confirmed board is implemented and merged, the running code is the source of truth; routine post-ship edits do not require back-porting to static boards. Decided or discarded drafts and retired versions stay in Git history rather than accumulating on `trials` or `legacy` pages.
- **Shared tokens between app and canvas** (decided on 2026-12-13). Design tokens (colors, typography, spacing, radii) live in one CSS Custom Properties stylesheet (such as `src/styles/tokens.css`, linked or shared at `design/shared/tokens.css`) consumed by both the product code and new or updated canvas boards, replacing hardcoded hex values in board markup.

Open. Each needs the owner's decision; proposals are marked.

1. **The command that serves it.** A package script per repository (proposed), or a `kit` subcommand. The kit's CLI must keep having no runtime dependencies either way.
2. **No network in boards.** Proposed. It needs every font to be committed, which depends on licenses.
3. **Shared parts.** Option A is proposed; decided at the first canvas that needs it.
4. **How a memo is placed beside its spot.** CSS anchor positioning with a list fallback (proposed), or positions written into the board.
5. **Where the rules live.** Decided on 2026-12-13; see above.
6. **Formatters in the product repository.** A formatter that rewrites `design/index.html` breaks the rule that the copy is never edited. Proposed: the product's formatter ignores `design/index.html`; whether boards are formatted is the product's choice.

## 11. Order

1. This document, discussed and corrected.
2. The viewer built, with the check. Done on 2026-12-10, and tried on a real canvas of 56 boards.
3. Shared parts decided.
4. The rules written for files, and the skill reduced to a pointer. Done on 2026-12-13, with the note checks of section 8 that read the owner's wording from `wording`.

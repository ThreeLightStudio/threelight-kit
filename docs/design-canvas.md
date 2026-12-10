# Design canvas in the repository

- Status: **draft for discussion**, written on 2026-12-10. Section 12 lists what the owner has decided; nothing is built.
- This document is design background, like [`redesign.md`](redesign.md). An agent doing a task does not read it yet, and [`START.md`](START.md) does not point to it.

## 1. Why

The owner settles how a screen looks on a design canvas before any code is written: values, then components, then screens, with undecided drafts on a separate page. The canvas is a decision ledger. It says what is confirmed, what is still a draft, who decided, and which code it matches.

Today that canvas lives in a hosted design tool. The owner only views it; an agent makes almost every edit. In that use the hosted tool costs more than it gives.

| Symptom, seen while tidying three canvases on 2026-12-09 | Cause |
| --- | --- |
| A working copy went stale after every upload | Editing is download, change, upload |
| Decision records cited board names the canvas no longer had | The canvas and the repository change separately |
| The note saying which commit a canvas matches was missing or old | The match is written by hand |
| The method works only where that tool's connector is installed | The format and the viewer belong to the tool |

Keeping the canvas as files in the product's repository removes the first three and makes the fourth a question of one small viewer.

## 2. Scope

In:

- A file layout and a structure file for a canvas kept in a repository.
- A rule for what a board file is.
- A read-only viewer that opens on the owner's computer.
- A read-only check.
- How the canvas ties to commits and decision records.
- How to move an existing hosted canvas over.

Out, decided on 2026-12-10 (the owner views only, on one computer):

- Editing in the viewer. Boards and notes are changed by editing files.
- Hosting, sign-in, sharing by link, comments.
- Narrow or touch layouts for the viewer itself. (Boards that draw a narrow screen are content and stay.)
- Importing from other design tools.

## 3. What was actually used

Counted from the files of three existing canvases: 211 boards and 139 notes in all (56, 39 and 116 boards). How the owner pans, zooms or reads is not in the files and was not measured.

| Feature | Use |
| --- | --- |
| Pages | 4 to 6 per canvas. The page a board is on is its state: confirmed or draft |
| Boards | Position, size, title, page |
| Board that fills its frame height | 73 boards |
| Board that can be clicked inside the canvas | 5 boards |
| Notes | Position, width, text, page |
| Heading notes (row titles) | 59 |
| Note color | Orange 55, blue 10, yellow 1, none 73 |
| Page shown on opening | Set on two canvases |
| Links from one board to another | Some boards |
| One board drawn inside another (shared parts such as a header) | Two canvases |
| Memos inside a board, each pinned beside the spot it is about | One canvas, about half of its boards |
| Shared style sheets | 2 files |
| Web fonts fetched from a font service | Most boards |
| Version history | Only as a way back |

Present in the format and empty on all three: attachments, design-system links.

## 4. Layout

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

## 5. Structure file

`canvas.json` keeps the field names the existing canvases already use, so an existing file moves over almost unchanged and the existing check script keeps working. The meanings below are this document's; they are not taken from the hosted tool's own specification, which was not read.

```json
{
  "format": 1,
  "title": "Product design",
  "launch": { "page": "screens" },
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

- `format` is new. The viewer and the check refuse a number they do not know.
- A board's key is its file name under `boards/`. Every key has a file and every file has a key.
- `x`, `y`, `w`, `h` are in canvas units, one unit to one CSS pixel at 100% zoom. Frames on one page do not overlap.
- `expand`: kept for compatibility with the existing files. The viewer draws every board at `w`×`h` and ignores the field. Content that does not fit the frame is cut off without scroll bars.
- `is_interactive: true`: clicks go into the board. Every other board ignores the pointer. A scroll or a middle-button drag over a board that takes clicks still moves the canvas, so such a board does not scroll inside the viewer.
- `order` is the drawing and reading order of boards.
- A note has `text`, a position and a width; its height follows the text. `fill` is `blue`, `orange` or `yellow`, or absent. `kind: "title1"` marks a heading.
- Dropped from the existing files: attachments, design-system links, creation stamps, a separate note order.

## 6. Board files

A board is an ordinary, complete HTML document.

- It opens by itself in a browser, straight from disk, and looks the same as in the viewer.
- It needs no script to draw. Scripts are allowed only in boards marked `is_interactive`.
- It loads nothing from the network. Fonts and images come from `assets/`, shared styles from `shared/`, both by relative path. (This is stricter than today, when most boards fetch web fonts. Open, section 12.)
- It links to another board by relative file name.
- It is drawn for the width in `w`.

A board may carry memos about single spots on the screen it draws. One canvas already does this on about half of its boards, and the owner wants to keep it (2026-12-10):

- A rail down the left side of the board holds the memos. The screen is drawn to its right at its real width, so the board is wider than the screen by the rail.
- Each memo sits at the height of the spot it is about, and a numbered pin marks that spot on the screen's edge.
- The rail is annotation, not design. It is marked so that the viewer can count the memos and the check can tell the rail from the screen.
  The marking is by attribute: the rail element carries `data-canvas-rail`, each memo `data-canvas-memo`, and each numbered pin on the screen `data-canvas-pin`. The memo count is the number of `data-canvas-memo` elements. The viewer always shows the rail: a control that hid it was built and removed on 2026-12-10, because every board changed shape when it was pressed.
- A sticky note on the canvas speaks about a group of boards; a memo in the rail speaks about one spot.

The existing boards place a memo with CSS anchor positioning and fall back to a plain numbered list where a browser lacks it. Whether to keep that or fix positions when the board is written is open (section 12).

The existing boards do not meet this: every one of 262 board files read depends on the hosted tool's runtime script and its wrapper elements. That code is not copied. Section 10 covers moving them.

## 7. Shared parts

Two canvases draw one board inside another, for a header or a footer, with attributes that choose a variant. Options:

| Option | For | Against |
| --- | --- | --- |
| A. Copy the part's markup into each board between marker comments; the check fails when a copy differs from its source, and a script refreshes the copies | Boards stay plain and open alone. No runtime | Duplicated markup. Variants must be expressible as marked blocks |
| B. A small script in each board fetches and inserts the part | One source | Boards no longer draw without script, and do not open from disk |
| C. A build step writes the boards from sources | One source, plain output | Two sets of files, and a step to forget |

Proposed: A, provisionally. An agent makes the edits, so duplication costs little, and the check is what keeps copies honest. This is decided only when the first canvas that uses shared parts is moved; the pilot canvas has none.

## 8. Viewer

One HTML file, no dependencies, read-only.

- Reads `canvas.json` from its own folder and draws each board of the current page as a frame at its position and size, with the title above it.
- Draws notes in place: color, heading size for `title1`, line breaks kept.
- Switches pages. Opens on `launch.page`.
- Pans with a scroll (two fingers on a trackpad, or the wheel) and with a drag of the middle mouse button. Zooms toward the pointer with a pinch or the wheel held with Ctrl or Cmd. Fits the page on opening.
- A drag with the primary button does not pan. It is left to the browser so text can be selected, and so a three-finger drag, which the system sends as a primary-button drag, does nothing to the canvas.
- Loads a board only when its frame comes near the view. The largest page seen holds dozens of boards.
- Opens a board alone in a new tab from its title.
- Says under a board's title how many memos it has. Memo rails are always shown.
- Follows a link between boards by moving to the target board, on whichever page it is.
- Keeps the page and the board in the address (`#page=screens&board=Report-Share`), so a decision record or a chat message can point at one board.
- Shows a plain message when `canvas.json` cannot be read or its `format` is unknown.

Opening: a browser does not let a page opened from disk read a neighboring JSON file, so the canvas is served by a local static server bound to this computer. Each repository documents one command for it. Which command is open (section 12).

## 9. Check

Read-only, like `kit check`. It reports and changes nothing. It is `kit design check`.

Not built yet: the checks that depend on the owner's wording (a note without a date, a missing basis note, a confirmed group left on the draft page), a copied shared part that differs from its source, and a board name cited in the repository's documents. The first group stays in the owner's own script until the wording is settled as a default.

From the existing script:

- A draft-named board outside the draft page, and a confirmed group left on the draft page.
- A note without a date. A missing basis note.
- A narrow-screen board placed away from its wide counterpart.
- Old values or words given on the command line that are still present.

Added for files in a repository:

- `canvas.json` does not match section 5, or `format` is unknown.
- A board key without a file, or a file without a key.
- Overlapping frames on one page.
- A link to a board that does not exist.
- A copied shared part that differs from its source (option A).
- A network address in a board.
- Leftovers of the hosted tool's runtime in a board.
- A board name cited in the repository's documents that does not exist. This is the mismatch that had to be fixed by hand on 2026-12-09.

## 10. Ties to the repository

- **History is Git.** A removed draft is found by commit. There is no separate version list.
- **A change to a screen and its canvas go in one pull request.** Then renaming a board and fixing the decision records that cite it is one change.
- **The basis note stays, and gets smaller.** Being in the same commit does not make the canvas match the code. The note lists only the differences: what the canvas is ahead on (confirmed, not built) and what it is behind on. When there is none it says so, with the date it was compared.
- **A decision record cites a board by path**, which the check can follow.
- **Merged and deployed stay separate words**, as now.

Visibility is a real consequence. A canvas in a public repository publishes its drafts, its undecided options and its notes. Of the three existing canvases, one belongs to a public repository.

- Everything is tracked, drafts included. An untracked draft has no history, no backup, and does not appear in another worktree.
- Before the first commit of a canvas into a public repository, its notes and boards are read once for anything that must not be public: words quoted in notes, plans not yet announced, screenshots of other people's products.
- A draft that must not be public is not drawn on a public repository's canvas. Where it goes instead is decided when the first one appears.

## 11. Moving an existing canvas

Per canvas:

1. Download the structure file and every board.
2. Rewrite each board as a plain document: unwrap the tool's elements, move head content into the head, drop the runtime script, and fix links to the new file names.
3. Download the assets the boards point at into `assets/` and repoint them. Check each font's license before committing it. Whether every hosted asset can be downloaded with the tools at hand is not yet known.
4. Replace boards drawn inside other boards as section 7 decides.
5. Compare each moved board with the hosted one by screenshot at the board's width.
6. Run the check until it is clean.

Steps 2 and 3, for fonts embedded in a board, are done by `kit design move`; step 6 is `kit design check`. Step 1 is outside the kit, because it needs the hosted tool's account and tools. The pilot (2026-12-10) moved all 56 boards with no board needing a look by hand; a second run from fresh clones of the kit and the product gave the same files, and the product's own verify passed with the folder in place. Five boards were compared with the hosted canvas by eye; the one difference, scroll bars on a board wider than its frame, was fixed in the viewer.

What the runtime script does beyond wrapping is not known; the script was not read. The pilot is where that is found out.

Pilot: the smallest canvas, 56 boards, which draws no board inside another. It passes when all 56 boards open in the viewer and alone, the check is clean, the screenshots of step 5 show no difference the owner cares about, and one real change has gone through the whole loop in the repository: draft, confirmation, move to the confirmed page, code.

The hosted canvases stay as they are until all three have moved. Closing them is a separate decision.

## 12. Decided and open

Decided by the owner on 2026-12-10:

- **Public repositories.** The whole canvas is tracked in the product's repository, drafts included, under the conditions in section 10. The pilot is the canvas of the public repository.
- **Where the tooling lives.** In this kit, as a `design` module: the viewer original, the empty canvas, the check and the procedure. Not in the UI library, which is product code. If the viewer grows into an editor it is split out then.
- **Where the viewer lives.** One file copied into each repository from the module (section 4).
- **Memos inside a board.** Kept as section 6 describes: a rail on the left, each memo at the height of its spot, a numbered pin on the screen's edge. The viewer counts the memos and always shows the rails; the control that hid them was removed after the owner tried it. Confirmed on the hosted canvas draft. How a memo is placed is still open.
- **Applying the module again.** `kit init design` copies the empty `canvas.json` only when the repository has none, and never overwrites one that exists. The viewer file is replaced each time. A module names such files in the `keep` list of its `module.json`.
- **Until the tooling works,** the design of the viewer itself is kept on a hosted canvas, the same way the product canvases are today. It moves into this repository with the others.
- **Not offered unasked.** An agent does not bring the design module up on its own. A repository that has the canvas folder uses it; one that does not is left alone unless its owner asks. `kit check` may name the module among what a repository could add, since running the check is asking that question. No refusal is recorded anywhere: not in the product repository, not in the skill, not in a file of the kit's own.

Open. Each needs the owner's decision; proposals are marked.

1. **The command that serves it.** A package script per repository (proposed), or a `kit` subcommand. The kit's CLI must keep having no runtime dependencies either way.
2. **No network in boards.** Proposed. It needs every font to be committed, which depends on licenses.
3. **Shared parts.** Option A is proposed; decided at the first canvas that needs it.
4. **File name ending.** Plain `.html` (proposed). Existing boards and at least one decision record use a longer, tool-specific ending.
5. **How a memo is placed beside its spot.** CSS anchor positioning with a list fallback, as the existing boards do (proposed), or positions written into the board.
6. **Where the rules live.** The working rules are now a personal skill tied to the hosted tool. Proposed: the rules that anyone could follow become a procedure document here, the owner's own choices (page names, note voice, naming) go to the defaults side, and the installed skill shrinks to a pointer, as the kit's distribution principles ask.
7. **Formatters in the product repository.** A formatter that rewrites `design/index.html` breaks the rule that the copy is never edited. Proposed: the product's formatter ignores `design/index.html`; whether boards are formatted is the product's choice.

## 13. Order

1. This document, discussed and corrected.
2. The viewer drawn on a hosted canvas and confirmed by the owner, then built, with the extended check, and tried on the pilot canvas.
3. The pilot canvas moved, and one real change taken through it.
4. Shared parts decided, and the other two canvases moved.
5. The rules rewritten for files, and the skill reduced to a pointer.

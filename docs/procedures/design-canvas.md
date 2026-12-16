# Procedure: design canvas

How work moves through a design canvas kept in the repository: drawing a draft, confirming it, and bringing the code in line.

It applies where the repository already has `design/canvas.json`. A repository without one is left alone; a canvas is started only when its owner asks (section 10).

The format of the folder, the viewer and the check are in the [`design` module](../../modules/design/README.md), with background in [`design-canvas.md`](../design-canvas.md). This document does not repeat them. Page names, board prefixes and the wording of notes are the owner's choices: ThreeLight's are under "Design canvas" in [`defaults.md`](../defaults.md); anyone else's are in their repository's `AGENTS.md`.

## 1. What the canvas is

The canvas is a **pre-code decision gate**, not a permanent replica of every shipped screen. From the canvas, the owner reviews visual proposals before code is written and the next session can tell what is still undecided, what was confirmed, who decided, and which commit or pull request implemented it. Once a screen ships, the running product code is the source of truth; routine post-ship tweaks do not need to be mirrored back onto static boards unless the screen is being redesigned visually.

- **Canvas, then the owner's confirmation, then code.** A visual change or new screen starts on the canvas. Removing a page or route, or making routine post-ship adjustments, goes straight to code.
- **The page a board is on is its state.** A board on a confirmed page (values, components, screens) is confirmed; a board on the draft page is not. A name or note that says otherwise is what needs fixing.
- **One canvas, one naming scheme.** A canvas that already uses its own prefixes keeps them. Two schemes inside one canvas are the problem, not two canvases that differ.

## 2. Open it

Serve the folder with the command the repository's `AGENTS.md` names, or with a static server bound to this computer:

```sh
python3 -m http.server --bind 127.0.0.1 <port> --directory design
```

Point the owner at a single board with `http://localhost:<port>/#page=<page id>&board=<file name without .html>`, or at a group of boards to review with one URL using `?review=`:

```text
http://localhost:<port>/?review=BoardA,BoardB,BoardC
```

`?review=` accepts comma-separated or repeated parameters (`?review=BoardA&review=BoardB`), strips an optional `.html` suffix, and allows an optional review body after `:` split into accordion items by `|`:

```text
http://localhost:<port>/?review=BoardA:Summary+line|Check+header@.header|Check+CTA@#primary-cta&review=BoardB:Check+empty+state
```

The viewer opens a session-only right-hand review panel with persistent item numbers (`1`, `2`, `3`, …) without touching `canvas.json`. Selecting an item focuses the board and expands its review body; a detail line ending in `@.class`, `@#id`, or `@[attr]` becomes a focusable sub-point (`⌖`) that zooms and spotlights that exact element inside the board (clicking it again or clicking the parent item returns to the full board). When presenting multiple boards for review, give that single viewer URL, list the items with matching numbers (`1.`, `2.`, `3.`) in the same order so the owner can give feedback by number, and do not attach `file://` links to `.html` board files (clicking them opens raw HTML source instead of the rendered board). The viewer only shows; every change is made in the files.

## 3. One change, start to end

1. **Draw it on the draft page**, under a group heading that names the topic, the date and that it is undecided. Where the repository keeps decision records, put the number in the board name.
2. **Offer one direction**, thought through, made with the product's real assets and real text. A row of near-identical variants only moves the cost of choosing to the owner. Lay out A, B and C only when there is a real fork, and then write the recommendation and the reason in a note.
3. **Draw what comes with it** (section 4).
4. **Show it to the owner and wait.** No code changes before confirmation.
5. **Confirm it** with every step of section 6, at once.
6. **Bring the code in line** (section 7), then close the note with the pull request that did it.

## 4. What comes with a topic

One default screen leaves questions for whoever builds it. Draw these from the start:

- **States**: every look the screen can really have: empty, loading, error, blocked, just deleted, just copied, editing. Many states go on one `-States` board.
- **Narrow screen**: a `-Narrow` board (390 wide) beside the wide one, the same markup at a narrower width, not drawn again.
- **Languages**: a pair of boards when the product ships in more than one language, each written in its language, not translated.
- **Dark appearance**: only when the product has one.
- **Parts**: a new or changed part gets its own component board.

Number rows one way: options are letters (A, B, C), steps of a flow are numbers (1, 2, 3), states have names and no number.

## 5. Boards and notes

A board file:

- Is a complete, plain HTML document with `body { margin: 0 }` and an outermost element the size of the board's `w` × `h`. Content larger than the frame is cut off without scroll bars, so raise `h` when it must not be.
- Has no script unless the board is marked `is_interactive`, and loads nothing from the network. Fonts and images come from `assets/` and shared styles from `shared/`, by relative path.
- Loads the repository's shared token stylesheet (`../shared/tokens.css`, linked to or shared with the product's own token CSS) when one exists, using CSS variables (`var(--...)`) for colors, typography, spacing and radii instead of hardcoding raw hex values. Existing boards are migrated opportunistically when touched rather than rewritten in bulk.
- Has a key with the same file name in `boards` (`page`, `x`, `y`, `w`, `h`, `title`) and in `order`. Frames on one page do not overlap; rows leave room for their heading.
- Where the repository copies a shared part into boards between marker comments, the part's own board is the source, and every copy changes in the same pull request.

A memo about one spot of a screen goes in the board's left rail, marked `data-canvas-rail`, `data-canvas-memo` and `data-canvas-pin`. A note on the canvas speaks about a group of boards; a memo in the rail speaks about one spot.

Every note says three things when they apply:

- **Who decided.** What the owner chose, apart from what the agent filled in. The owner confirms a board as a whole, not each sentence, and later needs to know which parts were their decision.
- **Invented text.** Product wording, titles and sample text the agent wrote, said so. Wording that exists in a manuscript or in the code is used instead when there is some.
- **What was not checked.** "Not seen on screen", "contrast is calculated, not measured".

One **basis note** on the screens page says which point of the code the canvas matches: the branch, the commit and its date, and below it what the canvas is ahead on (confirmed, not built). Take the commit from the latest remote default branch, not a local one that may be behind. When areas were matched at different points, give one line per area. When the boards were not compared one by one, say so.

A value or component board reads in this order: title and one line of purpose, a table of values (name, value, use), rules of use and when not to use it, then numbered points to know. Give a color its role and its contrast, saying when the contrast was calculated rather than measured. Name where each value lives in the code. Put the date the values were confirmed at the top, and change it when a confirmed screen changes a value.

## 6. Confirming

A pattern leaks almost always at this moment. Moving the board and leaving the rest for later makes the canvas contradict itself. For each confirmation, do all of this in one change:

1. **Rename.** Drop the draft prefix and name the board the way its layer is named on this canvas. Before renaming, find every use of the old name, inside the canvas (boards that link to or embed it) and outside (decision records and documents in the repository, for example with `grep -rn`). Fix the repository through the pull request; leave copies on unmerged branches alone. After renaming several boards at once, leave a note on the screens page with a table of old name to new name, because old conversations and unmerged branches still use the old names.
2. **Move it** to the confirmed page, together with its narrow board, its language pair and its states board.
3. **Retitle the group heading** to the confirmed form, with the date and the decision number.
4. **Fix the value and component boards in the same change.** If the confirmation changed a color, a font, a spacing, a part or a product name, those boards change now. Otherwise they keep calling the old value confirmed.
5. **Find the old values and words** that the change replaced, in notes and headings too: `kit design check design --find <old>`.
6. **Tidy the draft page.** Delete the options not chosen rather than keeping past drafts or `legacy` pages on the canvas—Git history holds them. Write in one line of the confirmation note which commit or pull request still holds a deleted draft if it may be referenced later.
7. **Update the basis note.** Not built yet means it goes under what the canvas is ahead on.
8. **Check that the notes say what is true.** Before writing "emptied", "moved" or "set to 340 wide", look. The next session reads notes as facts.
   - Take the state of the implementation from the repository. "Not built" in a heading was true on the day it was written. See whether the pull request merged, and keep **merged** and **deployed** apart; when deployment was not seen, write that only the merge was checked.
   - Later work can make an earlier note wrong. Fix that note too.
   - Do not make up a date. An old note without a date gets one only when it can be known; otherwise leave it and report how many there are.

## 7. Into code

- Only a confirmed board goes into code. The board moved to its confirmed page and the code change go in one pull request. A pull request with only a draft says in its description that the code comes after confirmation.
- Once the pull request merges, close the confirmation note with the PR number. After shipping, the running code (and any live stories or previews) is the source of truth; do not maintain static boards for routine post-ship edits unless returning to the canvas for a visual redesign.
- Where the code differs from the canvas on purpose (a system font instead of the drawn one), write it in a note. Unwritten, it looks like a bug next time.
- Where the repository keeps decision records, record the decision first and cite its number in the note, then the pull request when it is done.
- A screenshot of the product comes from a real running build, not a placeholder.

## 8. Check

Run the check after every change:

```sh
node <clone>/kit design check <repository>/design [--find <old value or word>]...
```

It reads the format and changes nothing (see the [module](../../modules/design/README.md)). When `canvas.json` has a `wording` field it also reads the notes: notes without a date, a missing basis note, a confirmed group left on the draft page, an undecided group on a confirmed page. Without `wording`, read the canvas for those yourself, or add the owner's wording to `canvas.json` (ThreeLight's is in the defaults).

Then open the viewer and look at the board itself before telling the owner it is done.

An existing canvas carries drift from before these rules. Fix only the group the task is about; report how many other findings there are and ask whether to tidy them. Do not rename dozens of boards unasked. When a tidy-up is approved:

- Write the old name to new name table as a file and apply it with a script, not by hand. The same table becomes the note on the canvas and the fix in the repository.
- After moving boards, check that frames do not overlap.
- Run the check again on the result.
- Report separately anything done beyond what the owner asked: a group moved, sample text chosen again, a new name made up.

### Bringing an existing canvas to the current standard

Do not trace version-by-version history. Compare the canvas directly against the current standard, report what differs, and converge after the owner approves:

1. Run `node <clone>/kit check <repository> --only rules` and `node <clone>/kit design check <repository>/design` to list gaps against the current standard (`design-viewer`, `design-tokens`, `design-wording`, format and note findings).
2. Refresh `design/index.html` with `kit init design` if the viewer is missing, outdated, or edited.
3. Link or share the product's CSS tokens at `design/shared/tokens.css` (new or edited boards adopt `var(--...)` opportunistically; do not rewrite untouched boards in bulk).
4. Add the owner's `wording` field to `canvas.json` (ThreeLight's is in [`defaults.md`](../defaults.md)) and resolve or report note findings.
5. Remove any `legacy` page and decided or discarded drafts from `trials`—Git history holds them; cite the commit or pull request in the relevant note if needed.
6. Update the repository's `AGENTS.md` design canvas section (folder path, serve command, shared token link, check command) and re-run both checks.

## 9. Ties to the repository

- A draft, its confirmation and the code change go on one branch and one pull request.
- In a public repository, read the notes and boards before each commit for anything that must not be public: names of private repositories, customer details, keys, plans not announced. Commit a font with its license.
- The viewer, `design/index.html`, is never edited in the repository. A fix goes into the kit, and `kit init design` copies it again; `canvas.json` and the boards stay.
- The repository's formatter does not rewrite `design/index.html`.

## 10. Starting a canvas

Only when the owner asks. Do not suggest it.

1. In the repository, run `kit init design` from a local clone of the kit. It copies the viewer and an empty `canvas.json`, installs nothing and runs no script.
2. Copy the current implementation onto the canvas as it is, as the baseline, with a basis note. A redesign comes after, on the draft page.
3. Add a section to the repository's `AGENTS.md`: where the canvas is, the command that serves it, and the check command.

## 11. When stuck

- When there is no direction, stop drawing drafts and find out what is not known.
- When the owner says a draft looks generic, it is usually a stock layout: one sentence, two buttons, a grid of cards, placeholder content. Start again from the product's real screens, real sentences and what the owner said.
- When the owner brought an idea, put it at the center.

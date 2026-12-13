# Field run: design canvas migration and viewer 0.1.2 (2026-12-13)

This is a point-in-time record of kit `0.2.0` (unreleased `main` at `25d7569`, comparing viewer `0.1.1` against `0.1.2`), not an instruction.

## Kit and environment

- **Kit**: `0.2.0` (`main` `25d7569`, before viewer `0.1.2`)
- **Machine**: Apple M4 Pro, macOS 26.7.3, Node `v24.14.1`
- **Browser**: Headless Google Chrome `159.0.8154.58` via Chrome DevTools Protocol (`1440×900`, `deviceScaleFactor: 1`), served over `127.0.0.1` by a local Node static server

## Targets

- `ThreeLightStudio/webside`: `b34ca1a` (before migration) → `83c10d8` (after migration; 49-board `screens` page, 0-board `trials` page)
- `ThreeLightStudio/threelight-studio`: `cab9aff` (before migration) → `6eb336b` (after migration; `legacy` page removed, 9-board `screens` page, 2-board `trials` page)
- One private repository canvas (counts only; 129 → 106 total boards, 68-board `screens` page, 25 → 2-board `trials` page)

## Method

For each canvas:

1. Static size (`canvas.json`, `boards/*.html`, approximate HTML tag count) and median of 5 runs of `node kit design check <dir>`.
2. Runtime measurement in Headless Chrome (`1440×900`): navigate to `#page=screens` and `#page=trials`, wait until spawned board iframes finish loading, record HTTP requests, DOM nodes (`Performance.getMetrics`), JS heap, then dispatch 40 pan `wheel` events and 15 zoom `Ctrl+wheel` events on `#view`, recording `requestAnimationFrame` durations, `RecalcStyleCount`, `RecalcStyleDuration`, and `LayoutDuration`.

## Results

### 1. Canvas pruning migration (before vs. after, viewer `0.1.1`)

| Target | Total boards | HTML size | `trials` boards | `trials` HTTP reqs | `trials` DOM nodes | `trials` pan layout (40 ticks) | `kit design check` median |
| --- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `webside` | 60 → 56 | 589.0 → 562.2 KB | 4 → 0 | 10 → 2 | 686 → 95 | 3.2 → 3.4 ms | 204.4 → 196.7 ms |
| `threelight-studio` | 39 → 22 | 510.7 → 324.6 KB | 5 → 2 (`legacy` 14 removed) | 38 → 26 | 1,597 → 797 | 2.8 → 2.7 ms | 33.5 → 29.4 ms |
| Private canvas | 129 → 106 | 1,797.1 → 1,493.8 KB | 25 → 2 | 462 → 41 | 5,384 → 372 | 55.1 → 2.6 ms | 39.4 → 38.2 ms |

### 2. Viewer `0.1.1` vs. `0.1.2` on dense `screens` pages (same post-migration canvases)

| Metric | Private `screens` (68 boards) `0.1.1` | Private `screens` `0.1.2` | Change | `webside` `screens` (49 boards) `0.1.1` → `0.1.2` |
| --- | :---: | :---: | :---: | :---: |
| Pan p95 frame (40 ticks) | 82.3 ms | **17.6 ms** | -78.6% | 17.5 → **17.2 ms** |
| Pan avg frame | 22.08 ms | **16.65 ms** | -24.6% | 16.68 → 16.68 ms |
| Pan layout duration | 188.0 ms | **0.0 ms** | -100% | 2.5 → **0.0 ms** |
| Pan style recalc duration | 14.5 ms | **4.1 ms** | -71.7% | 2.2 → 2.5 ms |
| Initial load wall time | 1,599 ms | **1,165 ms** | -27.1% | 275 → 275 ms |
| Initial iframes spawned | 47 | **33** | -29.8% | 49 → 49 |
| Initial HTTP requests | 909 | **641** | -29.5% | 109 → 109 |
| DOM nodes | 12,106 | **8,153** | -32.7% | 8,546 → 8,319 |
| JS heap | 10.1 MB | **7.2 MB** | -28.7% | 11.6 → 10.9 MB |

## What was right and what was wrong

- **Right**: Pruning retired drafts and `legacy` pages cut `trials` DOM nodes by 50–93% and layout time by up to 95%, and `kit design check` remained fast (~30–40 ms without `copy`, ~200 ms with fuzzy `copy` matching).
- **Wrong in viewer `0.1.1`**:
  1. Opening a dense page via `fit()` zoomed out to 5% and spawned 47–49 iframes simultaneously, flooding the browser and local server.
  2. Pure panning rewrote `--z` and `--iz` CSS custom properties on `#plane` and toggled `.wide` on every board header on every `wheel` event without coalescing into `requestAnimationFrame`.
  3. Off-screen iframes remained painted and laid out indefinitely without CSS containment or visibility culling.

## What was not checked

- Real interactive feel on Safari, Firefox, or a single-threaded `python3 -m http.server` (the benchmark used a concurrent local Node static server).
- GPU memory usage beyond `Performance.getMetrics` JS heap.

## What changed afterward

Viewer `0.1.2` (`modules/design/files/design/index.html`) added GPU layer promotion (`will-change: transform`) and per-frame containment (`contain: layout style paint`), off-screen iframe visibility culling (`.frame.offscreen iframe { visibility: hidden }`), `requestAnimationFrame` coalescing that skips `--z`/`--iz`/`.wide` updates during pure panning, and a viewport-center-prioritized load queue capped at 4 concurrent boards (`MAX_CONCURRENT = 4`) that pauses new spawns during active pan/zoom gestures. On the 68-board `screens` page, pan layout dropped from 188.0 ms to 0.0 ms and pan p95 frame time dropped from 82.3 ms to 17.6 ms.

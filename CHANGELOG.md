# Changelog

<!-- <START NEW CHANGELOG ENTRY> -->

## 0.3.0

([Full Changelog](https://github.com/almond-sh/almond-scalafmt/compare/v0.2.0...f8f5d44a29934cd3bb829d7795b5363e39c4f75f))

This release makes formatting more reliable. It works while cells are running, undo behaves as expected, failures say what went wrong, and the commands only show up where they apply. Most changes come from [#33](https://github.com/almond-sh/almond-scalafmt/pull/33), with follow-ups in [#35](https://github.com/almond-sh/almond-scalafmt/pull/35).

### Highlights

- **Format while cells are running.** Almond doesn't send busy / idle statuses for format requests while a cell is executing, so formatting at that time never completed: no notification was shown, and an error appeared later when the kernel was restarted or shut down. A request is now done once the kernel has replied and every cell has a response. If a kernel can't format code (Almond with scalafmt disabled, older Almond versions, other Scala kernels), the extension gives up when the kernel goes idle without replying, or after 60 seconds without any message, and says so. ([#33](https://github.com/almond-sh/almond-scalafmt/pull/33))
- **Formatting is its own undo step, and the cursor stays put.** Undoing formatting triggered right after typing used to undo that typing too. Formatting is now a separate undo step. Only the changed part of a cell is replaced, so the cursor and selection stay in place when they lie outside it. ([#33](https://github.com/almond-sh/almond-scalafmt/pull/33))
- **Clearer error reporting.** When scalafmt can't format a cell (a syntax error, or an invalid scalafmt configuration in the notebook metadata), the reason is now logged to the browser console. It is also shown in the notification when all the failed cells share the same error. Before, users were only told how many cells failed. ([#33](https://github.com/almond-sh/almond-scalafmt/pull/33))
- **Progress notification.** A "Formatting with scalafmt…" notification appears if formatting takes more than a second, for example the first time Almond downloads scalafmt. This lets users know formatting is in progress, so they don't trigger it again. ([#33](https://github.com/almond-sh/almond-scalafmt/pull/33), [#35](https://github.com/almond-sh/almond-scalafmt/pull/35))

### Enhancements made

- The formatting commands are now **hidden in non-Scala notebooks**. They are **disabled in read-only notebooks and when the kernel is dead or disposed**. ([#33](https://github.com/almond-sh/almond-scalafmt/pull/33))
- The commands notify changes to their enabled / visible state when the current notebook, its kernel or the kernel status changes, so menus and toolbars stay in sync. ([#33](https://github.com/almond-sh/almond-scalafmt/pull/33)) Only changes to the current notebook trigger these updates now, not every busy / idle transition of background notebooks. ([#35](https://github.com/almond-sh/almond-scalafmt/pull/35))
- **Read-only cells** (`"editable": false`) are no longer sent to scalafmt. Cells made read-only while formatting is running are left untouched too. ([#33](https://github.com/almond-sh/almond-scalafmt/pull/33))

### Bugs fixed

- The commands no longer format a hidden notebook after switching to another tab (a terminal, an editor, …). Like JupyterLab's own notebook commands, they now only act on the notebook that is the current widget of the main area. ([#33](https://github.com/almond-sh/almond-scalafmt/pull/33))
- Scala notebook detection is more robust ([#33](https://github.com/almond-sh/almond-scalafmt/pull/33)):
  - Non-string language metadata no longer throws, which used to break menus and the command palette.
  - Empty languages are skipped.
  - The running kernel's spec is checked first, then the `kernelspec` metadata, then `language_info`. `language_info` is updated last when switching kernels.
- With a dead or disposed kernel, a failed format request now shows an error notification. Before, the error was thrown outside the error handling and nothing was shown. ([#33](https://github.com/almond-sh/almond-scalafmt/pull/33))
- Triggering formatting twice in a row no longer reports cells formatted by the first request as "edited while formatting". Duplicate responses are ignored. ([#33](https://github.com/almond-sh/almond-scalafmt/pull/33))
- Responses for cells deleted while formatting was running are ignored. ([#33](https://github.com/almond-sh/almond-scalafmt/pull/33))
- Malformed `format_response` messages are validated and ignored, rather than throwing. ([#33](https://github.com/almond-sh/almond-scalafmt/pull/33))
- Errors and outcomes are no longer reported once a notebook has been closed. ([#33](https://github.com/almond-sh/almond-scalafmt/pull/33)) The progress notification is also stopped and dismissed when the notebook is closed. ([#35](https://github.com/almond-sh/almond-scalafmt/pull/35))
- Notebooks opened before the extension was activated, such as restored ones, are now tracked as well. ([#35](https://github.com/almond-sh/almond-scalafmt/pull/35))

### Documentation improvements

- The README was reworked and the demo was re-recorded, now as a WebP animation. ([#36](https://github.com/almond-sh/almond-scalafmt/pull/36)) The README now:
  - lists the two commands (`almond:scalafmt-current-cell`, `almond:scalafmt-all-cells`) with their IDs, where they're available and how to bind keyboard shortcuts to them,
  - describes the features above (formatting while cells run, single-step undo, which cells are skipped, notifications),
  - documents the Almond requirement: **Almond >= 0.16.0, with scalafmt enabled** (the default).
- The README documents how to **configure scalafmt via the `scalafmt` key of the notebook metadata**, with nested or dotted keys as in `.scalafmt.conf`. ([#33](https://github.com/almond-sh/almond-scalafmt/pull/33))
- Added a PyPI badge to the README.
- CONTRIBUTING: the development setup now installs the `dev` extra. ([#33](https://github.com/almond-sh/almond-scalafmt/pull/33))
- The package's bugs URL now points to the [Almond issue tracker](https://github.com/almond-sh/almond/issues). ([#33](https://github.com/almond-sh/almond-scalafmt/pull/33))

### Maintenance and upkeep improvements

- CI no longer installs the non-existent `test` extra. ([#33](https://github.com/almond-sh/almond-scalafmt/pull/33))
- ESLint: dropped rules that were removed upstream or already off. ([#33](https://github.com/almond-sh/almond-scalafmt/pull/33))
- Removed leftovers from the extension template. ([#33](https://github.com/almond-sh/almond-scalafmt/pull/33))
- UI tests use the undo shortcut of the current platform. ([#33](https://github.com/almond-sh/almond-scalafmt/pull/33))
- New tests check that format requests complete once the kernel has replied and gone idle. ([#35](https://github.com/almond-sh/almond-scalafmt/pull/35))
- Pinned the Yarn version used by Dependabot. ([#26](https://github.com/almond-sh/almond-scalafmt/pull/26))

### Dependency updates

Dependabot bumps to `yarn.lock`, in the root project and in `ui-tests/`:

| Package                   | Update          | PRs                                                                                                                                                                                                                                                                      |
| ------------------------- | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `dompurify`               | 3.4.16 → 3.5.1  | [#27](https://github.com/almond-sh/almond-scalafmt/pull/27), [#32](https://github.com/almond-sh/almond-scalafmt/pull/32), [#22](https://github.com/almond-sh/almond-scalafmt/pull/22) (ui-tests), [#31](https://github.com/almond-sh/almond-scalafmt/pull/31) (ui-tests) |
| `ws`                      | 8.22.0 → 8.23.1 | [#34](https://github.com/almond-sh/almond-scalafmt/pull/34)                                                                                                                                                                                                              |
| `cross-spawn`             | 7.0.6 → 7.1.2   | [#30](https://github.com/almond-sh/almond-scalafmt/pull/30)                                                                                                                                                                                                              |
| `source-map-js`           | 1.2.1 → 1.2.2   | [#29](https://github.com/almond-sh/almond-scalafmt/pull/29), [#20](https://github.com/almond-sh/almond-scalafmt/pull/20) (ui-tests)                                                                                                                                      |
| `fast-uri`                | 3.1.8 → 3.1.9   | [#23](https://github.com/almond-sh/almond-scalafmt/pull/23), [#28](https://github.com/almond-sh/almond-scalafmt/pull/28) (ui-tests)                                                                                                                                      |
| `undici`                  | 8.11.2 → 8.12.3 | [#25](https://github.com/almond-sh/almond-scalafmt/pull/25)                                                                                                                                                                                                              |
| `postcss-selector-parser` | 6.1.4 → 6.1.5   | [#24](https://github.com/almond-sh/almond-scalafmt/pull/24)                                                                                                                                                                                                              |
| `handlebars`              | 4.7.9 → 4.7.10  | [#21](https://github.com/almond-sh/almond-scalafmt/pull/21)                                                                                                                                                                                                              |
| `shell-quote`             | 1.10.0 → 1.12.0 | [#19](https://github.com/almond-sh/almond-scalafmt/pull/19)                                                                                                                                                                                                              |

### Contributors to this release

The following people contributed discussions, new ideas, code and documentation contributions, and review.
See [our definition of contributors](https://github-activity.readthedocs.io/en/latest/use/#how-does-this-tool-define-contributions-in-the-reports).

([GitHub contributors page for this release](https://github.com/almond-sh/almond-scalafmt/graphs/contributors?from=2026-10-02&to=2026-12-09&type=c))

@alexarchambault ([activity](https://github.com/search?q=repo%3Aalmond-sh%2Falmond-scalafmt+involves%3Aalexarchambault+updated%3A2026-10-02..2026-12-09&type=Issues)) | @claude ([activity](https://github.com/search?q=repo%3Aalmond-sh%2Falmond-scalafmt+involves%3Aclaude+updated%3A2026-10-02..2026-12-09&type=Issues))

<!-- <END NEW CHANGELOG ENTRY> -->

## 0.2.0

([Full Changelog](https://github.com/almond-sh/almond-scalafmt/compare/v0.1.1...eb9590fb0e32e418b4cfc9302e481e838b4f3d51))

### Enhancements made

- Upgrade to JupyterLab 4 extension template [#18](https://github.com/almond-sh/almond-scalafmt/pull/18) ([@alexarchambault](https://github.com/alexarchambault), [@claude](https://github.com/claude))

### Other merged PRs

- Bump node-fetch from 2.6.1 to 2.6.7 [#8](https://github.com/almond-sh/almond-scalafmt/pull/8) ([@alexarchambault](https://github.com/alexarchambault))

### Contributors to this release

The following people contributed discussions, new ideas, code and documentation contributions, and review.
See [our definition of contributors](https://github-activity.readthedocs.io/en/latest/use/#how-does-this-tool-define-contributions-in-the-reports).

([GitHub contributors page for this release](https://github.com/almond-sh/almond-scalafmt/graphs/contributors?from=2020-09-30&to=2026-10-02&type=c))

@alexarchambault ([activity](https://github.com/search?q=repo%3Aalmond-sh%2Falmond-scalafmt+involves%3Aalexarchambault+updated%3A2020-09-30..2026-10-02&type=Issues)) | @claude ([activity](https://github.com/search?q=repo%3Aalmond-sh%2Falmond-scalafmt+involves%3Aclaude+updated%3A2020-09-30..2026-10-02&type=Issues))

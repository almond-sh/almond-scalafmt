# almond-scalafmt

[![Github Actions Status](https://github.com/almond-sh/almond-scalafmt/actions/workflows/build.yml/badge.svg)](https://github.com/almond-sh/almond-scalafmt/actions/workflows/build.yml)
[![npm version](https://img.shields.io/npm/v/@almond-sh/scalafmt)](https://www.npmjs.com/package/@almond-sh/scalafmt)
[![PyPI version](https://img.shields.io/pypi/v/almond-scalafmt)](https://pypi.org/project/almond-scalafmt)

JupyterLab extension to format the code cells of [almond](https://almond.sh) Scala notebooks with [scalafmt](https://scalameta.org/scalafmt).

<video src="https://github.com/almond-sh/almond-scalafmt/raw/main/demo.mp4" controls autoplay loop muted playsinline></video>

## Requirements

- JupyterLab >= `4.0`
- [almond](https://github.com/almond-sh/almond) >= `0.15.0` with scalafmt enabled (enabled by default; disabled when installing the kernel with `--scalafmt=false`)

## Install

```bash
pip install almond-scalafmt
```

No JupyterLab rebuild (nor Node.js) is needed: the extension ships prebuilt.

## Usage

### Commands

When a Scala notebook is active in the main area, this extension provides two commands under the **Scala** category of the command palette (<kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>C</kbd>, or <kbd>Cmd</kbd>+<kbd>Shift</kbd>+<kbd>C</kbd> on macOS; search for `scalafmt`):

| Command                                 | Command ID                     | Available in                            | Description                                                                                |
| --------------------------------------- | ------------------------------ | --------------------------------------- | ------------------------------------------------------------------------------------------ |
| **Format Selected Cells with scalafmt** | `almond:scalafmt-current-cell` | Command palette, code cell context menu | Formats the active code cell, or all selected code cells when multiple cells are selected. |
| **Format All Code Cells with scalafmt** | `almond:scalafmt-all-cells`    | Command palette                         | Formats all code cells in the current notebook.                                            |

Both commands are hidden in non-Scala notebooks and disabled when the notebook is read-only or has no running kernel.

No keyboard shortcuts are bound by default. You can assign shortcuts to either command in _Settings > Settings Editor > Keyboard Shortcuts_ (search for `scalafmt`), or via the JSON Settings Editor using the command IDs above (for example, with selector `.jp-Notebook`).

### Features

- **Format while cells are running**: formatting is handled by the almond kernel without waiting for it to become idle, so cells can be formatted even while code is executing.
- **Single-step undo and cursor preservation**: each cell is updated with a minimal edit in its own undo step, keeping your cursor and selection in place. Put the cursor in a formatted cell and press <kbd>Ctrl</kbd>+<kbd>Z</kbd> (<kbd>Cmd</kbd>+<kbd>Z</kbd> on macOS) to revert the formatting without undoing earlier edits.
- **Non-code, read-only, and concurrently edited cells are left untouched**: Markdown, raw, empty, and read-only cells (`"editable": false`) are skipped, as are cells edited or made read-only while scalafmt is running (a notification reports when edited cells were skipped).
- **Progress and error notifications**: an in-progress notification is shown if formatting takes more than a second (such as the first time almond downloads scalafmt). If scalafmt cannot format a cell (for example, due to a syntax error or an invalid configuration) or the kernel does not respond, a notification is shown and full details are logged to the browser console.

## Configuration

scalafmt can be configured via the `scalafmt` key of the notebook metadata
(_Property Inspector_ in the right sidebar, then _Advanced Tools_), whose value is a JSON object
holding [scalafmt settings](https://scalameta.org/scalafmt/docs/configuration.html).
Settings can be nested, or use dotted keys like in `.scalafmt.conf` files:

```json
{
  "scalafmt": {
    "maxColumn": 80,
    "rewrite.rules": ["RedundantBraces"],
    "align": { "preset": "more" }
  }
}
```

Unless set there (via `version` or `runner.dialect`), almond uses its default scalafmt version and
a dialect matching the Scala version of the kernel.

## Uninstall

```bash
pip uninstall almond-scalafmt
```

## Contributing

If you would like to contribute to this extension, please refer to the [Contributing Guide](CONTRIBUTING.md).

Please report issues in the [almond repository](https://github.com/almond-sh/almond/issues) rather than in the almond-scalafmt repository.

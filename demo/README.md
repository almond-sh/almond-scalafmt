# Demo recording

The demo video shown in the README (`demo.mp4` at the root of the repository, uploaded as a GitHub
user attachment for inline playback) is recorded from a real JupyterLab running this extension and
an [almond](https://almond.sh) kernel, using [`record.mjs`](record.mjs) with
[Playwright](https://playwright.dev) and ffmpeg (following the same approach as
[Almond's website demos](https://github.com/almond-sh/almond/tree/main/docs/website/demos)).

## Recording

[`record.sh`](record.sh) installs a released version of Almond in a temporary directory
(`ALMOND_VERSION`, `0.15.0` by default), runs JupyterLab with the extension from this repository,
and writes `demo.mp4` to the repository root:

```sh
demo/record.sh
```

`record.sh` requires:

- [coursier](https://get-coursier.io) (`cs`), [uv](https://docs.astral.sh/uv), and Node.js
- Chrome or Chromium (the one Playwright downloads via
  `npx playwright-core install chromium-headless-shell` from `demo/` is picked up automatically;
  pass `--chrome /path/to/chrome` otherwise)
- ffmpeg (with `libx264` for MP4 output), either on `PATH` or passed via `--ffmpeg /path/to/ffmpeg`

Arguments passed to `record.sh` are forwarded to [`record.mjs`](record.mjs). Run
`node demo/record.mjs --help` for the full list of options (such as `--formats`, `--theme`,
`--width`, `--height`, `--max-idle`, or `--keep-frames`).

You can also run `record.mjs` directly against an existing JupyterLab environment with
`almond-scalafmt` and an Almond kernel already installed:

```sh
node demo/record.mjs --jupyter-cmd "jupyter lab" --kernel scala
```

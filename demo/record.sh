#!/usr/bin/env bash
# Records the demo of almond-scalafmt (see demo/README.md) with a released version of Almond,
# whose kernel gets installed in a temporary directory, and the extension built from this
# repository. Arguments are passed to record.mjs.
#
# Requires cs (coursier), uv, Node.js, ffmpeg, and Chrome or Chromium.
set -euo pipefail

demo_dir="$(cd "$(dirname "$0")" && pwd)"
repo_root="$(cd "$demo_dir/.." && pwd)"

almond_version="${ALMOND_VERSION:-0.15.0}"
scala_version="${SCALA_VERSION:-2.13.18}"
scala_major="${scala_version%.*}"
cs="${CS:-cs}"

if ! command -v java >/dev/null 2>&1; then
  java_home="$("$cs" java-home)"
  export JAVA_HOME="$java_home"
  export PATH="$java_home/bin:$PATH"
fi

jupyter_dir="$(mktemp -d)"
trap 'rm -rf "$jupyter_dir"' EXIT

"$cs" launch --use-bootstrap "almond:$almond_version" --scala "$scala_version" -- \
  --install --force --id scala --display-name "Scala $scala_major" \
  --jupyter-path "$jupyter_dir/kernels"

[ -d "$demo_dir/node_modules" ] || (cd "$demo_dir" && npm ci --no-audit --no-fund)

JUPYTER_PATH="$jupyter_dir" node "$demo_dir/record.mjs" \
  --jupyter-cmd "uv run --no-project --with 'jupyterlab>=4.0.0,<5' --with '$repo_root' jupyter lab" \
  --kernel scala \
  "$@"

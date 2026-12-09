#!/usr/bin/env node
// Records the demo of almond-scalafmt in a real JupyterLab, driven by Playwright, following
// Almond's website demo recorder (almond/docs/website/demos/record.mjs).
//
// Frames are captured with Chrome's screencast API, along with the time they were captured at.
// Time spent waiting for the kernel with nothing changing on screen (kernel start-up, formatting,
// ...) is cut down to at most --max-idle milliseconds, so that recordings don't depend on how fast
// the machine they're made on is. Frames are then assembled with ffmpeg.
//
// Usage (see demo/README.md):
//   node demo/record.mjs --jupyter-cmd "jupyter lab"

import { chromium } from 'playwright-core';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const demoDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(demoDir, '..');

const { values: opts } = parseArgs({
  options: {
    'jupyter-cmd': { type: 'string' },
    port: { type: 'string', default: '8899' },
    kernel: { type: 'string', default: 'scala' },
    chrome: { type: 'string' },
    ffmpeg: { type: 'string', default: 'ffmpeg' },
    out: { type: 'string', default: repoRoot },
    name: { type: 'string', default: 'demo' },
    formats: { type: 'string', default: 'webp' },
    theme: { type: 'string', default: 'light' },
    width: { type: 'string', default: '760' },
    height: { type: 'string', default: '600' },
    scale: { type: 'string', default: '2' },
    fps: { type: 'string', default: '30' },
    'char-delay': { type: 'string', default: '55' },
    'max-idle': { type: 'string', default: '400' },
    'keep-frames': { type: 'boolean', default: false },
    help: { type: 'boolean', short: 'h', default: false },
  },
});

if (opts.help || !opts['jupyter-cmd']) {
  console.error(
    'Usage: node record.mjs --jupyter-cmd <shell command starting JupyterLab> [options]\n' +
      'Options: --port --kernel --chrome --ffmpeg --out --name --formats (webp,mp4,webm,gif,png)\n' +
      '         --theme (light|dark) --width --height --scale --fps --char-delay --max-idle --keep-frames'
  );
  process.exit(opts.help ? 0 : 1);
}

const width = Number(opts.width);
const height = Number(opts.height);
const scale = Number(opts.scale);
const fps = Number(opts.fps);
const charDelay = Number(opts['char-delay']);
const maxIdle = Number(opts['max-idle']);
const formats = opts.formats.split(',').filter(Boolean);
const dark = opts.theme === 'dark';
const token = 'almond-scalafmt-demo';
const baseUrl = `http://127.0.0.1:${opts.port}`;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const demoCells = [
  [
    'def  greet( name:String,times :Int=1 ): String=',
    '  List.fill(times)( s"Hello, $name!" ).mkString( " " )',
    'greet( "Scala",2 )',
  ].join('\n'),
  [
    'case  class  Point(x :Double,y: Double )',
    'val points=List(Point( 1,2),Point(3 , 4),Point( 5,6 ))',
    'val total=points.map( p=>p.x+p.y ).sum',
  ].join('\n'),
  [
    'def  fib( n:Int ): Int =',
    '  n match{',
    '    case 0|1=>n',
    '    case _=>fib( n-1 )+fib( n-2 )',
    '  }',
  ].join('\n'),
];

// JupyterLab server

function findChrome() {
  if (opts.chrome) return opts.chrome;
  const cache = path.join(os.homedir(), '.cache', 'ms-playwright');
  const candidates = fs.existsSync(cache) ? fs.readdirSync(cache).sort().reverse() : [];
  for (const dir of candidates) {
    for (const rel of [
      'chrome-headless-shell-linux64/chrome-headless-shell',
      'chrome-linux64/chrome',
      'chrome-linux/chrome',
    ]) {
      const p = path.join(cache, dir, rel);
      if (fs.existsSync(p)) return p;
    }
  }
  return undefined;
}

function writeSettings(settingsDir) {
  const settings = {
    '@jupyterlab/apputils-extension/themes': {
      theme: dark ? 'JupyterLab Dark' : 'JupyterLab Light',
      'adaptive-theme': false,
      'theme-scrollbars': true,
      overrides: { 'code-font-size': '15px', 'content-font-size1': '15px' },
    },
    '@jupyterlab/apputils-extension/notification': { checkForUpdates: false, fetchNews: 'false' },
    '@jupyterlab/completer-extension/manager': { autoCompletion: false },
    '@jupyterlab/codemirror-extension/plugin': {
      defaultConfig: { autoClosingBrackets: false, indentUnit: '2' },
    },
    '@jupyterlab/notebook-extension/tracker': {
      codeCellConfig: { autoClosingBrackets: false, lineNumbers: false, lineWrap: false },
      windowingMode: 'none',
    },
  };
  for (const [id, value] of Object.entries(settings)) {
    const file = path.join(settingsDir, `${id}.jupyterlab-settings`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(value, null, 2));
  }
}

async function startJupyter(workDir) {
  const rootDir = path.join(workDir, 'notebooks');
  const settingsDir = path.join(workDir, 'settings');
  const configDir = path.join(workDir, 'config');
  fs.mkdirSync(rootDir, { recursive: true });
  writeSettings(settingsDir);
  fs.mkdirSync(path.join(configDir, 'labconfig'), { recursive: true });
  const args = [
    '--no-browser',
    `--port=${opts.port}`,
    '--ip=127.0.0.1',
    `--IdentityProvider.token=${token}`,
    `--ServerApp.root_dir=${rootDir}`,
    '--LabApp.expose_app_in_browser=True',
    '--FileContentsManager.delete_to_trash=False',
  ];
  const logFile = path.join(workDir, 'jupyter.log');
  const log = fs.openSync(logFile, 'w');
  const proc = spawn('sh', ['-c', `${opts['jupyter-cmd']} "$@"`, 'sh', ...args], {
    env: {
      ...process.env,
      JUPYTER_CONFIG_DIR: configDir,
      JUPYTERLAB_SETTINGS_DIR: settingsDir,
      JUPYTERLAB_WORKSPACES_DIR: path.join(workDir, 'workspaces'),
    },
    stdio: ['ignore', log, log],
    detached: true,
  });
  const deadline = Date.now() + 180_000;
  for (;;) {
    if (proc.exitCode !== null) throw new Error(`JupyterLab exited, see ${logFile}`);
    try {
      const resp = await fetch(`${baseUrl}/api/status?token=${token}`);
      if (resp.ok) break;
    } catch {}
    if (Date.now() > deadline) throw new Error(`JupyterLab didn't start, see ${logFile}`);
    await sleep(500);
  }
  return {
    stop: async () => {
      const exited = new Promise((resolve) => proc.once('exit', resolve));
      const kill = (signal) => {
        try {
          process.kill(-proc.pid, signal);
        } catch {}
      };
      if (proc.exitCode === null && proc.signalCode === null) {
        kill('SIGTERM');
        if ((await Promise.race([exited, sleep(10_000).then(() => 'timeout')])) === 'timeout') {
          kill('SIGKILL');
          await exited;
        }
      }
      kill('SIGKILL');
    },
  };
}

async function api(method, p, body) {
  const resp = await fetch(`${baseUrl}/api/${p}?token=${token}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body && JSON.stringify(body),
  });
  if (!resp.ok) throw new Error(`${method} /api/${p}: ${resp.status} ${await resp.text()}`);
  return resp.status === 204 ? null : resp.json();
}

// Recording

class Recorder {
  constructor(cdp) {
    this.cdp = cdp;
    this.frames = [];
    this.idleSpans = [];
    this.lastFrameTime = 0;
    cdp.on('Page.screencastFrame', ({ data, sessionId }) => {
      cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
      if (this.frames.length && this.frames[this.frames.length - 1].data === data) return;
      const t = performance.now();
      this.frames.push({ t, data });
      this.lastFrameTime = t;
    });
  }
  async start() {
    await this.cdp.send('Page.startScreencast', {
      format: 'png',
      maxWidth: 8192,
      maxHeight: 8192,
      everyNthFrame: 1,
    });
    await this.waitForQuiet(300, 5000);
    this.t0 = performance.now();
  }
  async stop() {
    this.t1 = performance.now();
    await this.cdp.send('Page.stopScreencast');
  }
  async waitForQuiet(quiet, timeout) {
    const deadline = performance.now() + timeout;
    while (performance.now() - this.lastFrameTime < quiet && performance.now() < deadline)
      await sleep(50);
  }
  async idle(f) {
    const start = performance.now();
    try {
      return await f();
    } finally {
      this.idleSpans.push([start, performance.now()]);
    }
  }
  timeline() {
    const times = this.frames.map((f) => f.t);
    const cuts = [];
    for (const [a, b] of this.idleSpans) {
      const points = [a, ...times.filter((t) => t > a && t < b), b];
      for (let i = 1; i < points.length; i++)
        if (points[i] - points[i - 1] > maxIdle) cuts.push([points[i - 1] + maxIdle, points[i]]);
    }
    return (t) => {
      let cut = 0;
      for (const [a, b] of cuts)
        if (t >= b) cut += b - a;
        else if (t > a) cut += t - a;
      return t - this.t0 - cut;
    };
  }
  writeFrames(dir) {
    fs.mkdirSync(dir, { recursive: true });
    const warp = this.timeline();
    const startIdx = Math.max(0, this.frames.findLastIndex((f) => f.t <= this.t0));
    const frames = this.frames
      .slice(startIdx)
      .filter((f) => f.t <= this.t1)
      .map((f, i) => ({ ...f, vt: i === 0 ? 0 : warp(f.t) }));
    const end = warp(this.t1);
    const lines = ['ffconcat version 1.0'];
    frames.forEach((f, i) => {
      const file = `frame-${String(i).padStart(5, '0')}.png`;
      fs.writeFileSync(path.join(dir, file), Buffer.from(f.data, 'base64'));
      const next = i + 1 < frames.length ? frames[i + 1].vt : end;
      lines.push(`file '${file}'`, `duration ${(Math.max(next - f.vt, 0) / 1000).toFixed(4)}`);
    });
    lines.push(`file 'frame-${String(frames.length - 1).padStart(5, '0')}.png'`);
    fs.writeFileSync(path.join(dir, 'frames.ffconcat'), lines.join('\n') + '\n');
    return { count: frames.length, duration: end / 1000 };
  }
}

function encode(framesDir, duration, crop, outBase) {
  const input = [
    '-y', '-loglevel', 'error',
    '-f', 'concat', '-safe', '0', '-i', path.join(framesDir, 'frames.ffconcat'),
    '-t', duration.toFixed(3),
  ];
  const cropF = `crop=${crop.w}:${crop.h}:${crop.x}:${crop.y}`;
  const outputs = {
    webp: [
      '-vf', `${cropF},fps=15,scale=iw/2:-1:flags=lanczos`,
      '-c:v', 'libwebp_anim', '-preset', 'text', '-quality', '80', '-compression_level', '6',
      '-loop', '0',
    ],
    mp4: [
      '-vf', `${cropF},fps=${fps},format=yuv420p`,
      '-c:v', 'libx264', '-preset', 'veryslow', '-crf', '26', '-tune', 'animation',
      '-movflags', '+faststart', '-an',
    ],
    webm: [
      '-vf', `${cropF},fps=${fps},format=yuv420p`,
      '-c:v', 'libvpx-vp9', '-crf', '38', '-b:v', '0', '-row-mt', '1', '-an',
    ],
    gif: [
      '-vf',
      `${cropF},fps=15,scale=iw/2:-1:flags=lanczos,split[a][b];` +
        '[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle',
    ],
  };
  for (const format of formats) {
    const out = `${outBase}.${format}`;
    if (format === 'png') {
      const last = fs.readdirSync(framesDir).filter((f) => f.endsWith('.png')).sort().pop();
      run(opts.ffmpeg, ['-y', '-loglevel', 'error', '-i', path.join(framesDir, last), '-vf', cropF, out]);
    } else if (outputs[format]) run(opts.ffmpeg, [...input, ...outputs[format], out]);
    else throw new Error(`Unsupported format: ${format}`);
    console.error(`  wrote ${path.relative(process.cwd(), out)} (${(fs.statSync(out).size / 1024).toFixed(0)} KiB)`);
  }
}

function run(cmd, args) {
  const res = spawnSync(cmd, args, { stdio: 'inherit' });
  if (res.status !== 0) throw new Error(`${cmd} ${args.join(' ')} failed (${res.status ?? res.error})`);
}

// Mouse pointer, drawn in the page, as screencast frames don't show the one of the browser
const pointerSvg =
  '<svg xmlns="http://www.w3.org/2000/svg" width="18" height="26" viewBox="0 0 18 26">' +
  '<path d="M1 1 L1 20 L6 15.5 L9.5 23.5 L12.5 22.2 L9 14.5 L15.5 14.5 Z" ' +
  'fill="black" stroke="white" stroke-width="1.5" stroke-linejoin="round"/></svg>';

class Pointer {
  constructor(page) {
    this.page = page;
    this.pos = null;
  }
  async moveTo(x, y) {
    if (!this.pos) {
      await this.page.evaluate((svg) => {
        if (document.getElementById('demo-pointer')) return;
        const pointer = document.createElement('div');
        pointer.id = 'demo-pointer';
        pointer.innerHTML = svg;
        pointer.style.cssText =
          'position: fixed; left: 0; top: 0; z-index: 100000; pointer-events: none; ' +
          'opacity: 0; transition: opacity 300ms; filter: drop-shadow(0 1px 1px rgba(0, 0, 0, 0.3));';
        document.body.appendChild(pointer);
        const follow = (e) => {
          pointer.style.transform = `translate(${e.clientX}px, ${e.clientY}px)`;
          pointer.style.opacity = '1';
        };
        window.addEventListener('pointermove', follow, true);
        window.addEventListener('mousemove', follow, true);
        window.demoPointerRemove = () => {
          window.removeEventListener('pointermove', follow, true);
          window.removeEventListener('mousemove', follow, true);
          pointer.remove();
        };
      }, pointerSvg);
      this.pos = { x: Math.min(x + 80, width - 20), y: Math.min(y + 80, height - 20) };
      await this.page.mouse.move(this.pos.x, this.pos.y);
      await sleep(350);
    }
    const from = this.pos;
    const steps = Math.max(2, Math.round(Math.hypot(x - from.x, y - from.y) / 4));
    for (let i = 1; i <= steps; i++) {
      const t = (1 - Math.cos((Math.PI * i) / steps)) / 2;
      await this.page.mouse.move(from.x + (x - from.x) * t, from.y + (y - from.y) * t);
      await sleep(16);
    }
    this.pos = { x, y };
  }
  async click(x, y, { button = 'left', pauseBefore = 250 } = {}) {
    await this.moveTo(x, y);
    await sleep(pauseBefore);
    await this.page.mouse.down({ button });
    await sleep(100);
    await this.page.mouse.up({ button });
  }
  async hide() {
    if (!this.pos) return;
    await this.moveTo(Math.min(this.pos.x + 40, width - 20), Math.min(this.pos.y + 50, height - 20));
    await this.page.evaluate(() => {
      const el = document.getElementById('demo-pointer');
      if (el) el.style.opacity = '0';
    });
    this.pos = null;
    await sleep(300);
    await this.page.evaluate(() => window.demoPointerRemove?.());
    await this.page.mouse.move(0, 0);
  }
}

async function typeText(page, text) {
  for (const ch of text) {
    await page.keyboard.type(ch);
    await sleep(charDelay * (0.6 + 0.8 * Math.random()));
  }
}

async function getCellSource(page, idx) {
  return page.evaluate(
    (idx) => window.jupyterapp.shell.currentWidget.content.widgets[idx].model.sharedModel.getSource(),
    idx
  );
}

// Driving JupyterLab

async function openNotebook(browser, nbPath, cells) {
  const spec = (await api('GET', 'kernelspecs')).kernelspecs[opts.kernel]?.spec;
  if (!spec) throw new Error(`Kernel ${opts.kernel} not found`);
  const kernelspec = { name: opts.kernel, display_name: spec.display_name, language: spec.language };
  await api('PUT', `contents/${nbPath}`, {
    type: 'notebook',
    format: 'json',
    content: {
      cells: cells.map((source, i) => ({
        id: `cell-${i}`,
        cell_type: 'code',
        source,
        metadata: {},
        outputs: [],
        execution_count: null,
      })),
      metadata: { kernelspec },
      nbformat: 4,
      nbformat_minor: 5,
    },
  });

  const context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: scale,
    colorScheme: dark ? 'dark' : 'light',
  });
  const page = await context.newPage();
  await page.goto(`${baseUrl}/lab/tree/${nbPath}?token=${token}&reset`);
  await page.waitForFunction(
    () => {
      const w = window.jupyterapp?.shell?.currentWidget;
      const kernel = w?.sessionContext?.session?.kernel;
      return (
        w?.content?.widgets?.length > 0 &&
        w.sessionContext.isReady &&
        kernel?.status === 'idle' &&
        window.jupyterapp.commands.hasCommand('almond:scalafmt-current-cell')
      );
    },
    null,
    { timeout: 300_000, polling: 250 }
  );

  // Only keep the notebook and minimal kernel indicator on screen
  await page.evaluate(async () => {
    const app = window.jupyterapp;
    app.shell.mode = 'single-document';
    app.shell.collapseLeft();
    app.shell.collapseRight();
    if (app.shell.isTopInSimpleModeVisible()) app.shell.toggleTopInSimpleModeVisibility();
    for (const side of ['left', 'right'])
      if (app.shell.isSideTabBarVisible(side)) app.shell.toggleSideTabBarVisibility(side);
    if (app.commands.isToggled('statusbar:toggle')) await app.commands.execute('statusbar:toggle');
    const w = app.shell.currentWidget;
    w.content.activeCellIndex = 0;
    w.content.mode = 'command';
  });
  await page.addStyleTag({
    content: `
      .cm-cursorLayer { animation: none !important; }
      .jp-cell-toolbar, .jp-Notebook-footer, .lm-DockPanel-tabBar,
      .jp-Notebook-cellPlaceholder { display: none !important; }
      .jp-NotebookPanel-toolbar > .jp-Toolbar-item:not([data-jp-item-name="spacer"],
          [data-jp-item-name="kernelName"], [data-jp-item-name="executionProgress"]) {
        display: none !important;
      }
    `,
  });
  await sleep(500);
  return { context, page };
}

async function cleanupNotebook(context, nbPath) {
  await context.close();
  for (const session of await api('GET', 'sessions').catch(() => []))
    if (session.path === nbPath) await api('DELETE', `sessions/${session.id}`).catch(() => {});
  await api('DELETE', `contents/${nbPath}`).catch(() => {});
}

async function warmUpScalafmt(browser) {
  console.error('Warming up kernel and scalafmt');
  const nbPath = 'warmup.ipynb';
  const { context, page } = await openNotebook(browser, nbPath, ['val  x=1']);
  try {
    await page.evaluate(() => window.jupyterapp.commands.execute('almond:scalafmt-current-cell'));
    await page.waitForFunction(
      () =>
        window.jupyterapp.shell.currentWidget.content.widgets[0].model.sharedModel.getSource() ===
        'val x = 1',
      null,
      { timeout: 180_000, polling: 200 }
    );
  } finally {
    await cleanupNotebook(context, nbPath);
  }
}

async function recordDemo(browser, workDir) {
  const nbPath = `${opts.name}.ipynb`;
  const { context, page } = await openNotebook(browser, nbPath, demoCells);
  try {
    // Check that no cell overflows horizontally
    for (let idx = 0; idx < demoCells.length; idx++) {
      const overflow = await page.evaluate((idx) => {
        const scroller = window.jupyterapp.shell.currentWidget.content.widgets[idx].node.querySelector('.cm-scroller');
        return scroller.scrollWidth - scroller.clientWidth;
      }, idx);
      if (overflow > 1)
        throw new Error(`Cell ${idx} is ${overflow} pixels too wide for the viewport, shorten its lines`);
    }

    const even = (v) => 2 * Math.floor((v * scale) / 2);
    const crop = { x: 0, y: 0, w: even(width), h: even(height) };

    const cdp = await context.newCDPSession(page);
    const rec = new Recorder(cdp);
    await rec.start();
    await sleep(1200);

    const pointer = new Pointer(page);

    // 1. Format the first cell via the code cell context menu
    const cell0Box = await page.locator('.jp-CodeCell .jp-InputArea-editor').first().boundingBox();
    if (!cell0Box) throw new Error('Could not find first code cell');
    await pointer.click(cell0Box.x + 180, cell0Box.y + 20, {
      button: 'right',
      pauseBefore: 250,
    });

    const menuItem = page.locator('.lm-Menu [data-command="almond:scalafmt-current-cell"]');
    await menuItem.waitFor({ state: 'visible', timeout: 10_000 });
    await sleep(400);
    const itemBox = await menuItem.boundingBox();
    if (!itemBox) throw new Error('Context menu item has no bounding box');
    if (itemBox.y + itemBox.height > height)
      throw new Error(`Context menu item overflows viewport bottom (${itemBox.y + itemBox.height} > ${height})`);
    await pointer.click(itemBox.x + itemBox.width / 2, itemBox.y + itemBox.height / 2, {
      pauseBefore: 500,
    });

    await rec.idle(async () => {
      await page.waitForFunction(
        (before) =>
          window.jupyterapp.shell.currentWidget.content.widgets[0].model.sharedModel.getSource() !==
          before,
        demoCells[0],
        { timeout: 60_000, polling: 50 }
      );
      await rec.waitForQuiet(250, 5000);
    });
    console.error('  cell 0 formatted:\n' + (await getCellSource(page, 0)));
    await pointer.hide();
    await sleep(1200);

    // 2. Open the command palette and format all remaining code cells
    await page.evaluate(() => window.jupyterapp.commands.execute('apputils:activate-command-palette'));
    const palette = page.locator('#modal-command-palette');
    await palette.waitFor({ state: 'visible', timeout: 10_000 });
    await sleep(400);
    await typeText(page, 'scalafmt');

    const formatAllItem = palette.locator('[data-command="almond:scalafmt-all-cells"]');
    await formatAllItem.waitFor({ state: 'visible', timeout: 10_000 });
    await sleep(700);
    const allBox = await formatAllItem.boundingBox();
    if (!allBox) throw new Error('Command palette item has no bounding box');
    await pointer.click(allBox.x + allBox.width / 2, allBox.y + allBox.height / 2, {
      pauseBefore: 450,
    });

    await rec.idle(async () => {
      await page.waitForFunction(
        ([before1, before2]) => {
          const widgets = window.jupyterapp.shell.currentWidget.content.widgets;
          return (
            widgets[1].model.sharedModel.getSource() !== before1 &&
            widgets[2].model.sharedModel.getSource() !== before2
          );
        },
        [demoCells[1], demoCells[2]],
        { timeout: 60_000, polling: 50 }
      );
      await rec.waitForQuiet(250, 5000);
    });
    console.error('  cell 1 formatted:\n' + (await getCellSource(page, 1)));
    console.error('  cell 2 formatted:\n' + (await getCellSource(page, 2)));

    await pointer.hide();
    await sleep(2500);
    await rec.stop();

    const suffix = dark ? '-dark' : '';
    const framesDir = path.join(workDir, `frames-${opts.name}${suffix}`);
    const { count, duration } = rec.writeFrames(framesDir);
    console.error(`  ${count} frames, ${duration.toFixed(1)} s`);
    fs.mkdirSync(opts.out, { recursive: true });
    encode(framesDir, duration, crop, path.join(opts.out, `${opts.name}${suffix}`));
    if (!opts['keep-frames']) fs.rmSync(framesDir, { recursive: true, force: true });
    else console.error(`  frames kept in ${framesDir}`);
  } catch (e) {
    const screenshot = path.join(workDir, `${opts.name}-failure.png`);
    await page.screenshot({ path: screenshot }).catch(() => {});
    console.error(`  failed, screenshot of the page in ${screenshot}`);
    throw e;
  } finally {
    await cleanupNotebook(context, nbPath);
  }
}

// Main

const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'almond-scalafmt-demo-'));
console.error(`Starting JupyterLab (logs in ${workDir}/jupyter.log)`);
const server = await startJupyter(workDir);
const browser = await chromium.launch({
  executablePath: findChrome(),
  args: [`--force-device-scale-factor=${scale}`],
});
let failed = false;
try {
  await warmUpScalafmt(browser);
  console.error(`Recording ${opts.name}`);
  await recordDemo(browser, workDir);
} catch (e) {
  failed = true;
  console.error(e);
} finally {
  await browser.close();
  await server.stop();
  if (!failed && !opts['keep-frames']) fs.rmSync(workDir, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);

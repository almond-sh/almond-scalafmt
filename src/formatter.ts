import type { ICellModel } from '@jupyterlab/cells';
import type { INotebookModel } from '@jupyterlab/notebook';
import { Kernel, KernelMessage } from '@jupyterlab/services';
import type { JSONObject } from '@lumino/coreutils';

/**
 * Content of the `format_request` shell message understood by almond.
 */
export interface IFormatRequestContent extends JSONObject {
  /** Code to format, keyed by cell id. */
  cells: Record<string, string>;
  /** Scalafmt configuration, as found in the notebook metadata. */
  conf: JSONObject;
}

/**
 * Content of the `format_response` IOPub messages sent back by almond,
 * one per formatted cell.
 */
export interface IFormatResponseContent {
  key: string;
  initial_code: string;
  /** Formatted code, missing or `null` if scalafmt failed to format the cell. */
  code?: string | null;
  /** Why scalafmt failed to format the cell, if known. */
  error?: string | null;
}

/**
 * Validate the content of a `format_response` message, returning `null` if
 * it is malformed.
 */
export function parseFormatResponse(
  content: unknown
): IFormatResponseContent | null {
  if (content === null || typeof content !== 'object') {
    return null;
  }
  const { key, initial_code, code, error } = content as Record<string, unknown>;
  if (typeof key !== 'string' || typeof initial_code !== 'string') {
    return null;
  }
  return {
    key,
    initial_code,
    code: typeof code === 'string' ? code : null,
    error: typeof error === 'string' ? error : null
  };
}

/**
 * Outcome of applying a single `format_response` to a cell.
 */
export type FormatOutcome =
  'formatted' | 'unchanged' | 'failed' | 'stale' | 'unknown';

/**
 * Code cells to be formatted, keyed by cell id.
 */
export type PendingCells = Map<string, { model: ICellModel; source: string }>;

/**
 * Read the scalafmt configuration from the `scalafmt` notebook metadata.
 */
export function getScalafmtConf(model: INotebookModel): JSONObject {
  const conf = model.getMetadata('scalafmt');
  return conf && typeof conf === 'object' && !Array.isArray(conf) ? conf : {};
}

/**
 * Whether a cell can be edited, as per its `editable` metadata.
 */
export function isEditable(model: ICellModel): boolean {
  return model.getMetadata('editable') !== false;
}

/**
 * Collect the non-empty, editable code cells among `cells`.
 */
export function collectCells(cells: Iterable<ICellModel>): PendingCells {
  const pending: PendingCells = new Map();
  for (const model of cells) {
    if (model.type !== 'code' || !isEditable(model)) {
      continue;
    }
    const source = model.sharedModel.getSource();
    if (source.trim().length > 0) {
      pending.set(model.id, { model, source });
    }
  }
  return pending;
}

/**
 * Create a `format_request` shell message for `kernel`.
 */
export function createFormatRequest(
  kernel: Kernel.IKernelConnection,
  pending: PendingCells,
  conf: JSONObject
): KernelMessage.IShellMessage {
  const content: IFormatRequestContent = {
    cells: Object.fromEntries(
      Array.from(pending, ([id, { source }]) => [id, source])
    ),
    conf
  };
  // format_request is an almond-specific message type, unknown to the
  // typed overloads of createMessage.
  return KernelMessage.createMessage<any>({
    channel: 'shell',
    msgType: 'format_request',
    session: kernel.clientId,
    username: kernel.username,
    content
  });
}

/**
 * Apply a `format_response` to the matching pending cell, and remove that
 * cell from `pending`.
 *
 * The cell is left untouched if it was deleted, made read-only, or if its
 * code changed, since the request was sent.
 */
export function applyFormatResponse(
  pending: PendingCells,
  response: IFormatResponseContent
): FormatOutcome {
  const entry = pending.get(response.key);
  if (!entry || response.initial_code !== entry.source) {
    return 'unknown';
  }
  pending.delete(response.key);
  if (entry.model.isDisposed) {
    return 'unknown';
  }
  if (typeof response.code !== 'string') {
    return 'failed';
  }
  const shared = entry.model.sharedModel;
  const current = shared.getSource();
  if (current === response.code) {
    // Already formatted, possibly by an earlier request still running
    // when this one was sent
    return 'unchanged';
  }
  if (current !== entry.source || !isEditable(entry.model)) {
    return 'stale';
  }
  // Make the formatting an undo step of its own, rather than merging it with
  // edits made right before or after it. The undo manager is only exposed by
  // the actual implementation of shared cells (YBaseCell from @jupyter/ydoc).
  const { undoManager } = shared as {
    undoManager?: { stopCapturing(): void } | null;
  };
  undoManager?.stopCapturing();
  // Single transaction, so that this can be undone in one step
  replaceSource(shared, current, response.code);
  undoManager?.stopCapturing();
  return 'formatted';
}

/**
 * Replace the source of a cell, only editing the part that changed, so that
 * cursors and selections around it are kept.
 */
function replaceSource(
  shared: ICellModel['sharedModel'],
  current: string,
  updated: string
): void {
  const maxLength = Math.min(current.length, updated.length);
  let start = 0;
  while (start < maxLength && current[start] === updated[start]) {
    start++;
  }
  let end = 0;
  while (
    end < maxLength - start &&
    current[current.length - 1 - end] === updated[updated.length - 1 - end]
  ) {
    end++;
  }
  shared.updateSource(
    start,
    current.length - end,
    updated.slice(start, updated.length - end)
  );
}

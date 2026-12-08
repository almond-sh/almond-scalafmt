import { NotebookModel } from '@jupyterlab/notebook';
import type { Kernel } from '@jupyterlab/services';

import {
  applyFormatResponse,
  collectCells,
  createFormatRequest,
  getScalafmtConf,
  parseFormatResponse
} from '../formatter';

function createNotebook(): NotebookModel {
  const model = new NotebookModel();
  model.sharedModel.insertCells(0, [
    { cell_type: 'code', source: 'val  x=1' },
    { cell_type: 'markdown', source: '# Title' },
    { cell_type: 'code', source: '  \n' },
    { cell_type: 'code', source: 'def f( a:Int )=a' },
    { cell_type: 'raw', source: 'val  z=3' },
    {
      cell_type: 'code',
      source: 'val  locked=1',
      metadata: { editable: false }
    }
  ]);
  return model;
}

describe('getScalafmtConf', () => {
  it('reads the scalafmt notebook metadata', () => {
    const model = createNotebook();
    expect(getScalafmtConf(model)).toEqual({});
    model.setMetadata('scalafmt', { maxColumn: 40 });
    expect(getScalafmtConf(model)).toEqual({ maxColumn: 40 });
  });

  it('ignores non-object metadata', () => {
    const model = createNotebook();
    for (const value of [['maxColumn'], null, 'maxColumn = 40', 40, true]) {
      model.setMetadata('scalafmt', value);
      expect(getScalafmtConf(model)).toEqual({});
    }
  });
});

describe('collectCells', () => {
  it('only keeps non-empty, editable code cells', () => {
    const model = createNotebook();
    const pending = collectCells(model.cells);
    expect(Array.from(pending.values(), e => e.source)).toEqual([
      'val  x=1',
      'def f( a:Int )=a'
    ]);
  });
});

describe('createFormatRequest', () => {
  it('builds an almond format_request message', () => {
    const model = createNotebook();
    const pending = collectCells(model.cells);
    const kernel = {
      clientId: 'client-id',
      username: 'user'
    } as Kernel.IKernelConnection;

    const msg = createFormatRequest(kernel, pending, { maxColumn: 40 });

    expect(msg.channel).toBe('shell');
    expect(msg.header.msg_type).toBe('format_request');
    expect(msg.header.session).toBe('client-id');
    expect(msg.content).toEqual({
      cells: Object.fromEntries(
        Array.from(pending, ([id, { source }]) => [id, source])
      ),
      conf: { maxColumn: 40 }
    });
  });
});

describe('parseFormatResponse', () => {
  it('reads almond format_response messages', () => {
    expect(
      parseFormatResponse({ key: 'a', initial_code: 'x', code: 'y' })
    ).toEqual({ key: 'a', initial_code: 'x', code: 'y', error: null });
    // almond omits the code field on errors
    expect(
      parseFormatResponse({ key: 'a', initial_code: 'x', error: 'oops' })
    ).toEqual({ key: 'a', initial_code: 'x', code: null, error: 'oops' });
  });

  it('rejects malformed messages', () => {
    for (const content of [
      null,
      undefined,
      'a',
      {},
      { key: 'a' },
      { key: 1, initial_code: 'x' },
      { key: 'a', initial_code: null, code: 'y' }
    ]) {
      expect(parseFormatResponse(content)).toBeNull();
    }
    expect(
      parseFormatResponse({ key: 'a', initial_code: 'x', code: 2, error: {} })
    ).toEqual({ key: 'a', initial_code: 'x', code: null, error: null });
  });
});

describe('applyFormatResponse', () => {
  function setup() {
    const model = createNotebook();
    const pending = collectCells(model.cells);
    const [key, { model: cell }] = pending.entries().next().value!;
    return { pending, key, cell };
  }

  it('updates the cell with the formatted code', () => {
    const { pending, key, cell } = setup();
    expect(
      applyFormatResponse(pending, {
        key,
        initial_code: 'val  x=1',
        code: 'val x = 1'
      })
    ).toBe('formatted');
    expect(cell.sharedModel.getSource()).toBe('val x = 1');
  });

  it('only edits the part of the cell that changed', () => {
    const { pending, key, cell } = setup();
    const shared = cell.sharedModel;
    const changes: unknown[] = [];
    shared.changed.connect((_: unknown, change: { sourceChange?: unknown }) => {
      if (change.sourceChange) {
        changes.push(change.sourceChange);
      }
    });
    expect(
      applyFormatResponse(pending, {
        key,
        initial_code: 'val  x=1',
        code: 'val x = 1'
      })
    ).toBe('formatted');
    expect(shared.getSource()).toBe('val x = 1');
    expect(changes).toEqual([
      [{ retain: 4 }, { insert: 'x = ' }, { delete: 3 }]
    ]);
  });

  it('formats cells in a single undo step of its own', () => {
    const { pending, key, cell } = setup();
    const shared = cell.sharedModel;
    // Typed right before formatting
    shared.updateSource(8, 8, '0');
    pending.get(key)!.source = 'val  x=10';
    expect(
      applyFormatResponse(pending, {
        key,
        initial_code: 'val  x=10',
        code: 'val x = 10'
      })
    ).toBe('formatted');
    expect(shared.canUndo()).toBe(true);
    shared.undo();
    expect(shared.getSource()).toBe('val  x=10');
    shared.undo();
    expect(shared.getSource()).toBe('val  x=1');
  });

  it('reports cells scalafmt left as is as unchanged', () => {
    const { pending, key, cell } = setup();
    expect(
      applyFormatResponse(pending, {
        key,
        initial_code: 'val  x=1',
        code: 'val  x=1'
      })
    ).toBe('unchanged');
    expect(cell.sharedModel.getSource()).toBe('val  x=1');
  });

  it('removes handled cells from the pending ones', () => {
    const { pending, key, cell } = setup();
    const response = { key, initial_code: 'val  x=1', code: 'val x = 1' };
    expect(applyFormatResponse(pending, response)).toBe('formatted');
    expect(pending.has(key)).toBe(false);
    // A duplicate response is ignored
    expect(applyFormatResponse(pending, response)).toBe('unknown');
    expect(cell.sharedModel.getSource()).toBe('val x = 1');
  });

  it('does not report cells already formatted in the meantime as edited', () => {
    // Two overlapping requests for the same cell
    const { pending: first, key, cell } = setup();
    const second = collectCells([cell]);
    const response = { key, initial_code: 'val  x=1', code: 'val x = 1' };
    expect(applyFormatResponse(first, response)).toBe('formatted');
    expect(applyFormatResponse(second, response)).toBe('unchanged');
    expect(cell.sharedModel.getSource()).toBe('val x = 1');
  });

  it('leaves cells edited in the meantime untouched', () => {
    const { pending, key, cell } = setup();
    cell.sharedModel.setSource('val  x=2');
    expect(
      applyFormatResponse(pending, {
        key,
        initial_code: 'val  x=1',
        code: 'val x = 1'
      })
    ).toBe('stale');
    expect(cell.sharedModel.getSource()).toBe('val  x=2');
  });

  it('reports cells scalafmt failed to format', () => {
    const { pending, key, cell } = setup();
    expect(
      applyFormatResponse(pending, {
        key,
        initial_code: 'val  x=1',
        error: 'oops'
      })
    ).toBe('failed');
    expect(cell.sharedModel.getSource()).toBe('val  x=1');
  });

  it('reports cells for which code is null as failed', () => {
    const { pending, key, cell } = setup();
    expect(
      applyFormatResponse(pending, {
        key,
        initial_code: 'val  x=1',
        code: null
      })
    ).toBe('failed');
    expect(cell.sharedModel.getSource()).toBe('val  x=1');
  });

  it('ignores responses for cells formatted from another code', () => {
    const { pending, key, cell } = setup();
    expect(
      applyFormatResponse(pending, {
        key,
        initial_code: 'val  x=2',
        code: 'val x = 2'
      })
    ).toBe('unknown');
    expect(cell.sharedModel.getSource()).toBe('val  x=1');
  });

  it('leaves cells made read-only in the meantime untouched', () => {
    const { pending, key, cell } = setup();
    cell.setMetadata('editable', false);
    expect(
      applyFormatResponse(pending, {
        key,
        initial_code: 'val  x=1',
        code: 'val x = 1'
      })
    ).toBe('stale');
    expect(cell.sharedModel.getSource()).toBe('val  x=1');
  });

  it('ignores responses for cells deleted in the meantime', () => {
    const model = createNotebook();
    const pending = collectCells(model.cells);
    const [key, { model: cell }] = pending.entries().next().value!;
    model.sharedModel.deleteCell(0);
    expect(cell.isDisposed).toBe(true);
    expect(
      applyFormatResponse(pending, {
        key,
        initial_code: 'val  x=1',
        code: 'val x = 1'
      })
    ).toBe('unknown');
  });

  it('ignores responses for unknown cells', () => {
    const { pending } = setup();
    expect(
      applyFormatResponse(pending, {
        key: 'other',
        initial_code: 'val  x=1',
        code: 'val x = 1'
      })
    ).toBe('unknown');
  });
});

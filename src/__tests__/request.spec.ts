import { KernelMessage } from '@jupyterlab/services';
import type { Kernel } from '@jupyterlab/services';

import { sendFormatRequest } from '../request';

/**
 * Minimal stand-in for a kernel future, with the same `done` semantics as
 * the JupyterLab one: it resolves once both the reply and the idle status
 * were received.
 */
class FakeFuture {
  onIOPub: (msg: KernelMessage.IIOPubMessage) => void = () => undefined;
  onReply: (msg: KernelMessage.IShellMessage) => void = () => undefined;
  readonly done: Promise<unknown>;
  isDisposed = false;

  constructor() {
    this.done = new Promise((resolve, reject) => {
      this._resolve = resolve;
      this._reject = reject;
    });
  }

  dispose(): void {
    if (!this.isDisposed) {
      this.isDisposed = true;
      this.done.catch(() => undefined);
      this._reject(new Error('Canceled future'));
    }
  }

  iopub(msgType: string, content: unknown): void {
    this.onIOPub({ header: { msg_type: msgType }, content } as any);
    if (
      msgType === 'status' &&
      (content as { execution_state: string }).execution_state === 'idle'
    ) {
      this._gotIdle = true;
      this._checkDone();
    }
  }

  reply(): void {
    this.onReply({} as any);
    this._gotReply = true;
    this._checkDone();
  }

  cancel(): void {
    this._reject(new Error('Canceled future'));
  }

  private _checkDone(): void {
    if (this._gotIdle && this._gotReply) {
      this._resolve(undefined);
    }
  }

  private _gotIdle = false;
  private _gotReply = false;
  private _resolve!: (value: unknown) => void;
  private _reject!: (reason: unknown) => void;
}

function setup(cellCount: number) {
  const future = new FakeFuture();
  const kernel = {
    sendShellMessage: jest.fn(() => future)
  } as unknown as Kernel.IKernelConnection;
  const responses: unknown[] = [];
  const onResponse = (content: unknown): boolean => {
    responses.push(content);
    return responses.length === cellCount;
  };
  const msg = {} as KernelMessage.IShellMessage;
  return { future, kernel, responses, onResponse, msg };
}

async function flush(): Promise<void> {
  // Let promise callbacks run
  for (let i = 0; i < 5; i++) {
    await Promise.resolve();
  }
}

describe('sendFormatRequest', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('completes once the kernel is idle', async () => {
    const { future, kernel, responses, onResponse, msg } = setup(2);
    const result = sendFormatRequest(kernel, msg, onResponse);
    future.iopub('status', { execution_state: 'busy' });
    future.iopub('format_response', { key: 'a' });
    future.iopub('format_response', { key: 'b' });
    future.reply();
    future.iopub('status', { execution_state: 'idle' });
    await expect(result).resolves.toBe('done');
    expect(responses).toEqual([{ key: 'a' }, { key: 'b' }]);
    expect(future.isDisposed).toBe(true);
  });

  it('completes without idle status while a cell is running', async () => {
    const { future, kernel, onResponse, msg } = setup(2);
    const result = sendFormatRequest(kernel, msg, onResponse);
    future.iopub('format_response', { key: 'a' });
    future.iopub('format_response', { key: 'b' });
    future.reply();
    await expect(result).resolves.toBe('done');
    // Doesn't leak in the kernel futures
    expect(future.isDisposed).toBe(true);
  });

  it('waits for responses arriving after the reply', async () => {
    const { future, kernel, responses, onResponse, msg } = setup(2);
    let outcome: string | undefined;
    void sendFormatRequest(kernel, msg, onResponse).then(o => {
      outcome = o;
    });
    future.iopub('format_response', { key: 'a' });
    future.reply();
    await flush();
    expect(outcome).toBeUndefined();
    future.iopub('format_response', { key: 'b' });
    await flush();
    expect(outcome).toBe('done');
    expect(responses).toHaveLength(2);
  });

  it('completes after a while if some responses are missing', async () => {
    const { future, kernel, onResponse, msg } = setup(2);
    const result = sendFormatRequest(kernel, msg, onResponse, { grace: 500 });
    future.iopub('format_response', { key: 'a' });
    future.reply();
    jest.advanceTimersByTime(500);
    await expect(result).resolves.toBe('done');
    expect(future.isDisposed).toBe(true);
  });

  it('completes once the kernel replied and is idle, even if some responses are missing', async () => {
    const { future, kernel, responses, onResponse, msg } = setup(2);
    let outcome: string | undefined;
    void sendFormatRequest(kernel, msg, onResponse).then(o => {
      outcome = o;
    });
    future.iopub('status', { execution_state: 'busy' });
    future.iopub('format_response', { key: 'a' });
    future.reply();
    await flush();
    expect(outcome).toBeUndefined();
    future.iopub('status', { execution_state: 'idle' });
    // No need to wait for the grace period
    await flush();
    expect(outcome).toBe('done');
    expect(responses).toHaveLength(1);
    expect(future.isDisposed).toBe(true);
  });

  it('gives up if the kernel becomes idle without replying', async () => {
    const { future, kernel, onResponse, msg } = setup(1);
    const result = sendFormatRequest(kernel, msg, onResponse, { grace: 500 });
    future.iopub('status', { execution_state: 'busy' });
    future.iopub('status', { execution_state: 'idle' });
    jest.advanceTimersByTime(500);
    await expect(result).resolves.toBe('no-reply');
    expect(future.isDisposed).toBe(true);
  });

  it('gives up if the kernel does not answer', async () => {
    const { future, kernel, onResponse, msg } = setup(1);
    let outcome: string | undefined;
    void sendFormatRequest(kernel, msg, onResponse, { timeout: 1000 }).then(
      o => {
        outcome = o;
      }
    );
    jest.advanceTimersByTime(900);
    await flush();
    expect(outcome).toBeUndefined();
    jest.advanceTimersByTime(100);
    await flush();
    expect(outcome).toBe('no-reply');
    expect(future.isDisposed).toBe(true);
  });

  it('waits as long as the kernel sends messages', async () => {
    const { future, kernel, onResponse, msg } = setup(3);
    let outcome: string | undefined;
    void sendFormatRequest(kernel, msg, onResponse, { timeout: 1000 }).then(
      o => {
        outcome = o;
      }
    );
    jest.advanceTimersByTime(900);
    future.iopub('format_response', { key: 'a' });
    jest.advanceTimersByTime(900);
    future.iopub('format_response', { key: 'b' });
    jest.advanceTimersByTime(900);
    await flush();
    expect(outcome).toBeUndefined();
    future.iopub('format_response', { key: 'c' });
    future.reply();
    await flush();
    expect(outcome).toBe('done');
  });

  it('fails if the request is canceled', async () => {
    const { future, kernel, onResponse, msg } = setup(1);
    const result = sendFormatRequest(kernel, msg, onResponse);
    future.cancel();
    await expect(result).rejects.toThrow('Canceled future');
  });

  it('throws if the message cannot be sent', () => {
    const kernel = {
      sendShellMessage: () => {
        throw new Error('Kernel is dead');
      }
    } as unknown as Kernel.IKernelConnection;
    expect(() => sendFormatRequest(kernel, {} as any, () => true)).toThrow(
      'Kernel is dead'
    );
  });
});

import { Kernel, KernelMessage } from '@jupyterlab/services';

/**
 * Outcome of a `format_request`:
 * - `done`: the kernel replied,
 * - `no-reply`: the kernel did not reply, either because it does not handle
 *   `format_request` messages, or because it did not answer in time.
 */
export type RequestOutcome = 'done' | 'no-reply';

/**
 * Options of `sendFormatRequest`.
 */
export interface IRequestOptions {
  /**
   * Maximum time to wait for a message about the request from the kernel,
   * in milliseconds.
   */
  timeout?: number;
  /**
   * Time to wait for remaining messages once the kernel replied or became
   * idle, in milliseconds.
   */
  grace?: number;
}

/**
 * Send a `format_request` message to `kernel`, passing the content of each
 * `format_response` message to `onResponse`, that returns whether responses
 * were received for all the cells.
 *
 * Unlike the `done` promise of the kernel future, this does not wait for the
 * idle status of the kernel: almond does not send busy / idle statuses for
 * `format_request` messages while a cell is running.
 *
 * Throws if the kernel is dead or disposed. Rejects if the request is
 * canceled, e.g. if the kernel is restarted or shut down meanwhile.
 */
export function sendFormatRequest(
  kernel: Kernel.IKernelConnection,
  msg: KernelMessage.IShellMessage,
  onResponse: (content: unknown) => boolean,
  options: IRequestOptions = {}
): Promise<RequestOutcome> {
  const { timeout = 60_000, grace = 1_000 } = options;
  const future = kernel.sendShellMessage(msg, true, true);

  return new Promise((resolve, reject) => {
    let complete = false;
    let gotReply = false;
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const settle = (settler: () => void): void => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      // Stops listening to the kernel, and frees the future if it is not done
      // yet (rejecting its done promise, which is caught below).
      future.dispose();
      settler();
    };
    const finish = (outcome: RequestOutcome): void =>
      settle(() => resolve(outcome));
    const finishAfter = (delay: number, outcome: RequestOutcome): void => {
      clearTimeout(timer);
      timer = setTimeout(() => finish(outcome), delay);
    };
    const update = (gotIdle: boolean): void => {
      if (gotReply && complete) {
        finish('done');
      } else if (gotReply) {
        // The responses (IOPub channel) may arrive after the reply (shell
        // channel), wait a bit for the remaining ones
        finishAfter(grace, 'done');
      } else if (gotIdle) {
        // Likewise for the reply, which may arrive after the idle status
        finishAfter(grace, 'no-reply');
      } else {
        finishAfter(timeout, 'no-reply');
      }
    };

    future.onIOPub = msg => {
      if ((msg.header.msg_type as string) === 'format_response') {
        complete = onResponse(msg.content);
      }
      update(
        KernelMessage.isStatusMsg(msg) && msg.content.execution_state === 'idle'
      );
    };
    future.onReply = () => {
      gotReply = true;
      update(false);
    };
    future.done.then(
      () => finish('done'),
      reason => settle(() => reject(reason))
    );
    update(false);
  });
}

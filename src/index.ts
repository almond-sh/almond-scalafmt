import {
  JupyterFrontEnd,
  JupyterFrontEndPlugin
} from '@jupyterlab/application';
import { ICommandPalette, Notification } from '@jupyterlab/apputils';
import type { ICellModel } from '@jupyterlab/cells';
import { INotebookTracker, NotebookPanel } from '@jupyterlab/notebook';
import { ITranslator, nullTranslator } from '@jupyterlab/translation';

import {
  applyFormatResponse,
  collectCells,
  createFormatRequest,
  FormatOutcome,
  getScalafmtConf,
  parseFormatResponse
} from './formatter';
import { canFormat, isScalaNotebook } from './notebook';
import { RequestOutcome, sendFormatRequest } from './request';

namespace CommandIDs {
  export const formatSelectedCells = 'almond:scalafmt-current-cell';
  export const formatAllCells = 'almond:scalafmt-all-cells';
}

/**
 * Initialization data for the @almond-sh/scalafmt extension.
 */
const plugin: JupyterFrontEndPlugin<void> = {
  id: '@almond-sh/scalafmt:plugin',
  description: 'Format Scala notebook cells with scalafmt, via almond.',
  autoStart: true,
  requires: [INotebookTracker],
  optional: [ICommandPalette, ITranslator],
  activate: (
    app: JupyterFrontEnd,
    tracker: INotebookTracker,
    palette: ICommandPalette | null,
    translator: ITranslator | null
  ): void => {
    const trans = (translator ?? nullTranslator).load('almond_scalafmt');

    /**
     * The current notebook, if it is the current widget of the main area.
     */
    const getCurrentNotebook = (): NotebookPanel | null => {
      const panel = tracker.currentWidget;
      return panel !== null && panel === app.shell.currentWidget ? panel : null;
    };

    const isVisible = (): boolean => {
      const panel = getCurrentNotebook();
      return panel !== null && isScalaNotebook(panel);
    };

    const isEnabled = (): boolean => {
      const panel = getCurrentNotebook();
      return panel !== null && isScalaNotebook(panel) && canFormat(panel);
    };

    async function formatCells(
      panel: NotebookPanel,
      cells: Iterable<ICellModel>
    ): Promise<void> {
      // Commands can be executed even when disabled
      if (!panel.model || panel.model.readOnly) {
        return;
      }
      const kernel = panel.sessionContext.session?.kernel;
      if (!canFormat(panel) || !kernel) {
        Notification.warning(trans.__('No kernel available to run scalafmt'), {
          autoClose: 3000
        });
        return;
      }

      const pending = collectCells(cells);
      if (pending.size === 0) {
        return;
      }

      const counts: Record<FormatOutcome, number> = {
        formatted: 0,
        unchanged: 0,
        failed: 0,
        stale: 0,
        unknown: 0
      };
      // Why cells failed to be formatted
      const errors: string[] = [];
      // Tell users formatting is running if it takes a while, like when
      // almond downloads scalafmt the first time. The kernel keeps running
      // if the notebook is closed meanwhile, so stop telling it then.
      let progressId: string | null = null;
      const progressTimer = setTimeout(() => {
        progressId = Notification.emit(
          trans.__('Formatting with scalafmt…'),
          'in-progress',
          { autoClose: false }
        );
      }, 1000);
      const stopProgress = (): void => {
        clearTimeout(progressTimer);
        if (progressId !== null) {
          Notification.dismiss(progressId);
          progressId = null;
        }
      };
      panel.disposed.connect(stopProgress);
      let outcome: RequestOutcome;
      try {
        outcome = await sendFormatRequest(
          kernel,
          createFormatRequest(kernel, pending, getScalafmtConf(panel.model)),
          content => {
            const response = parseFormatResponse(content);
            if (!response) {
              console.warn('Ignoring malformed format_response', content);
            } else {
              const outcome = applyFormatResponse(pending, response);
              counts[outcome]++;
              if (outcome === 'failed') {
                console.warn(
                  `scalafmt could not format cell ${response.key}` +
                    (response.error ? `:\n${response.error}` : '')
                );
                errors.push(response.error ?? '');
              }
            }
            return pending.size === 0;
          }
        );
      } catch (reason) {
        if (panel.isDisposed) {
          return;
        }
        console.error('scalafmt request failed', reason);
        Notification.error(trans.__('Formatting with scalafmt failed'), {
          autoClose: 5000
        });
        return;
      } finally {
        panel.disposed.disconnect(stopProgress);
        stopProgress();
      }

      if (panel.isDisposed) {
        return;
      }
      const responseCount = Object.values(counts).reduce((a, b) => a + b, 0);
      if (outcome === 'no-reply' && responseCount === 0) {
        Notification.error(
          trans.__(
            'scalafmt did not respond in time. Formatting requires almond >= 0.15.0, with scalafmt enabled.'
          ),
          { autoClose: 10000 }
        );
        return;
      }
      // Cells that got no response (left in pending)
      counts.failed += pending.size;

      if (counts.failed > 0) {
        // Show the error if it is the same for all the cells, like when the
        // scalafmt configuration is invalid
        const error =
          errors.length === counts.failed &&
          errors.every(error => error === errors[0])
            ? errors[0].trim().split('\n')[0]
            : '';
        Notification.warning(
          error
            ? trans._n(
                'scalafmt could not format %1 cell: %2',
                'scalafmt could not format %1 cells: %2',
                counts.failed,
                error
              )
            : trans._n(
                'scalafmt could not format %1 cell',
                'scalafmt could not format %1 cells',
                counts.failed
              ),
          { autoClose: 5000 }
        );
      }
      if (counts.stale > 0) {
        Notification.info(
          trans._n(
            '%1 cell was edited while being formatted and was left untouched',
            '%1 cells were edited while being formatted and were left untouched',
            counts.stale
          ),
          { autoClose: 5000 }
        );
      }
    }

    app.commands.addCommand(CommandIDs.formatSelectedCells, {
      label: trans.__('Format Selected Cells with scalafmt'),
      caption: trans.__('Format the selected code cells with scalafmt'),
      isEnabled,
      isVisible,
      describedBy: { args: {} },
      execute: () => {
        const panel = getCurrentNotebook();
        if (!panel) {
          return;
        }
        const { content } = panel;
        const cells = content.widgets
          .filter(cell => content.isSelectedOrActive(cell))
          .map(cell => cell.model);
        return formatCells(panel, cells);
      }
    });

    app.commands.addCommand(CommandIDs.formatAllCells, {
      label: trans.__('Format All Code Cells with scalafmt'),
      caption: trans.__(
        'Format all the code cells of the notebook with scalafmt'
      ),
      isEnabled,
      isVisible,
      describedBy: { args: {} },
      execute: () => {
        const panel = getCurrentNotebook();
        if (!panel?.model) {
          return;
        }
        return formatCells(panel, panel.model.cells);
      }
    });

    // Let menus, toolbars, … update the state of the commands
    const notifyCommandsChanged = (): void => {
      app.commands.notifyCommandChanged(CommandIDs.formatSelectedCells);
      app.commands.notifyCommandChanged(CommandIDs.formatAllCells);
    };
    tracker.currentChanged.connect(notifyCommandsChanged);
    app.shell.currentChanged?.connect(notifyCommandsChanged);
    // Kernel changes of background notebooks don't affect the commands, which
    // get updated anyway when such a notebook becomes the current one
    const watchKernel = (panel: NotebookPanel): void => {
      const onKernelChanged = (): void => {
        if (panel === getCurrentNotebook()) {
          notifyCommandsChanged();
        }
      };
      panel.sessionContext.kernelChanged.connect(onKernelChanged);
      panel.sessionContext.statusChanged.connect(onKernelChanged);
    };
    tracker.forEach(watchKernel);
    tracker.widgetAdded.connect((_, panel) => watchKernel(panel));

    if (palette) {
      const category = trans.__('Scala');
      palette.addItem({ command: CommandIDs.formatSelectedCells, category });
      palette.addItem({ command: CommandIDs.formatAllCells, category });
    }
  }
};

export default plugin;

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
  IFormatResponseContent
} from './formatter';
import { canFormat, isScalaNotebook } from './notebook';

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
      try {
        // Throws if the kernel is dead or disposed
        const future = kernel.sendShellMessage(
          createFormatRequest(kernel, pending, getScalafmtConf(panel.model)),
          true,
          true
        );
        future.onIOPub = msg => {
          if ((msg.header.msg_type as string) === 'format_response') {
            const response = msg.content as unknown as IFormatResponseContent;
            counts[applyFormatResponse(pending, response)]++;
          }
        };
        await future.done;
      } catch (reason) {
        console.error('scalafmt request failed', reason);
        Notification.error(trans.__('Formatting with scalafmt failed'), {
          autoClose: 5000
        });
        return;
      }

      if (counts.failed > 0) {
        Notification.warning(
          trans._n(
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
    tracker.widgetAdded.connect((_, panel) => {
      panel.sessionContext.kernelChanged.connect(notifyCommandsChanged);
      panel.sessionContext.statusChanged.connect(notifyCommandsChanged);
    });

    if (palette) {
      const category = trans.__('Scala');
      palette.addItem({ command: CommandIDs.formatSelectedCells, category });
      palette.addItem({ command: CommandIDs.formatAllCells, category });
    }
  }
};

export default plugin;

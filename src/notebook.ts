import type { NotebookPanel } from '@jupyterlab/notebook';

/**
 * Normalize a language name, if `value` is a non-empty string.
 */
function asLanguage(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const language = value.trim().toLowerCase();
  return language.length > 0 ? language : undefined;
}

/**
 * Field `key` of `value`, if `value` is an object.
 */
function field(value: unknown, key: string): unknown {
  return value !== null && typeof value === 'object'
    ? (value as Record<string, unknown>)[key]
    : undefined;
}

/**
 * Language of the kernel of a notebook, if known.
 *
 * It is read from the spec of the notebook kernel, or from the notebook
 * metadata if that spec is not available. The `kernelspec` metadata is
 * preferred over the `language_info` one, as the latter is only updated
 * once a new kernel is started, when switching kernels.
 */
export function getKernelLanguage(panel: NotebookPanel): string | undefined {
  const { sessionContext, model } = panel;
  const kernelName = sessionContext.session?.kernel?.name;
  const spec =
    kernelName === undefined
      ? undefined
      : sessionContext.specsManager.specs?.kernelspecs[kernelName];
  return (
    asLanguage(spec?.language) ??
    asLanguage(field(model?.getMetadata('kernelspec'), 'language')) ??
    asLanguage(field(model?.getMetadata('language_info'), 'name'))
  );
}

/**
 * Whether the notebook runs a Scala kernel (or if we can't tell).
 */
export function isScalaNotebook(panel: NotebookPanel): boolean {
  const language = getKernelLanguage(panel);
  return language === undefined || language === 'scala';
}

/**
 * Whether the cells of the notebook can be formatted: it must be editable,
 * and have a kernel that is alive.
 */
export function canFormat(panel: NotebookPanel): boolean {
  const kernel = panel.sessionContext.session?.kernel;
  return (
    !!panel.model &&
    !panel.model.readOnly &&
    !!kernel &&
    !kernel.isDisposed &&
    kernel.status !== 'dead'
  );
}

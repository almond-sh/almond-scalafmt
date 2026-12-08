import { NotebookModel, NotebookPanel } from '@jupyterlab/notebook';

import { canFormat, getKernelLanguage, isScalaNotebook } from '../notebook';

function createPanel(
  metadata: Record<string, any>,
  kernel?: {
    name: string;
    language?: string;
    status?: string;
    isDisposed?: boolean;
  }
): NotebookPanel {
  const model = new NotebookModel();
  for (const [key, value] of Object.entries(metadata)) {
    model.setMetadata(key, value);
  }
  const kernelspecs: Record<string, { language?: string }> = {};
  if (kernel?.language !== undefined) {
    kernelspecs[kernel.name] = { language: kernel.language };
  }
  return {
    model,
    sessionContext: {
      session: kernel
        ? {
            kernel: {
              name: kernel.name,
              status: kernel.status ?? 'idle',
              isDisposed: kernel.isDisposed ?? false
            }
          }
        : null,
      specsManager: { specs: { default: kernel?.name ?? '', kernelspecs } }
    }
  } as unknown as NotebookPanel;
}

describe('getKernelLanguage', () => {
  it('reads the language from the notebook metadata', () => {
    expect(getKernelLanguage(createPanel({}))).toBeUndefined();
    expect(
      getKernelLanguage(createPanel({ language_info: { name: 'Scala' } }))
    ).toBe('scala');
    expect(
      getKernelLanguage(createPanel({ kernelspec: { language: 'scala' } }))
    ).toBe('scala');
  });

  it('prefers the spec of the running kernel', () => {
    const metadata = {
      kernelspec: { language: 'python' },
      language_info: { name: 'python' }
    };
    expect(
      getKernelLanguage(
        createPanel(metadata, { name: 'scala', language: 'scala' })
      )
    ).toBe('scala');
    // Spec not found
    expect(getKernelLanguage(createPanel(metadata, { name: 'other' }))).toBe(
      'python'
    );
  });

  it('prefers kernelspec over language_info, that is updated later on kernel changes', () => {
    expect(
      getKernelLanguage(
        createPanel({
          kernelspec: { language: 'scala' },
          language_info: { name: 'python' }
        })
      )
    ).toBe('scala');
  });

  it('ignores empty and non-string values', () => {
    expect(
      getKernelLanguage(
        createPanel({
          kernelspec: { language: '' },
          language_info: { name: 'scala' }
        })
      )
    ).toBe('scala');
    expect(
      getKernelLanguage(
        createPanel({
          kernelspec: { language: 123 },
          language_info: { name: {} }
        })
      )
    ).toBeUndefined();
    expect(
      getKernelLanguage(createPanel({ kernelspec: 'scala', language_info: [] }))
    ).toBeUndefined();
  });
});

describe('isScalaNotebook', () => {
  it('accepts Scala notebooks, and those whose language is unknown', () => {
    expect(isScalaNotebook(createPanel({}))).toBe(true);
    expect(
      isScalaNotebook(createPanel({ language_info: { name: 'scala' } }))
    ).toBe(true);
    expect(
      isScalaNotebook(createPanel({ language_info: { name: 'python' } }))
    ).toBe(false);
  });
});

describe('canFormat', () => {
  const kernel = { name: 'scala', language: 'scala' };

  it('requires a kernel that is alive', () => {
    expect(canFormat(createPanel({}, kernel))).toBe(true);
    expect(canFormat(createPanel({}, { ...kernel, status: 'busy' }))).toBe(
      true
    );
    expect(canFormat(createPanel({}))).toBe(false);
    expect(canFormat(createPanel({}, { ...kernel, status: 'dead' }))).toBe(
      false
    );
    expect(canFormat(createPanel({}, { ...kernel, isDisposed: true }))).toBe(
      false
    );
  });

  it('requires an editable notebook', () => {
    const panel = createPanel({}, kernel);
    panel.model!.readOnly = true;
    expect(canFormat(panel)).toBe(false);
  });
});

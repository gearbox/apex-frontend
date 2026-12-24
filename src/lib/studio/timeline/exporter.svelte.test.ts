import { describe, expect, it, vi } from 'vitest';
import { SaveActivationError } from '$lib/media/save';
import type { SaveOutcome } from '$lib/media/save';
import type { TimelineExport } from '$lib/queries/studioTimelines';
import { TimelineExporter, type TimelineExporterDeps } from './exporter.svelte';

function makeExport(overrides: Partial<TimelineExport> = {}): TimelineExport {
  return {
    timeline_id: 'timeline-a',
    format: 'lrc',
    text: '[00:01.00]Line\n',
    warnings: [{ code: 'untimed_lines', count: 2 }],
    ...overrides,
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

function setup(overrides: Partial<TimelineExporterDeps> = {}) {
  const deps: TimelineExporterDeps = {
    fetchExport: vi.fn(async () => makeExport()),
    save: vi.fn(async () => 'shared' as const),
    onsaved: vi.fn(),
    onempty: vi.fn(),
    onerror: vi.fn(),
    ...overrides,
  };
  return { deps, exporter: new TimelineExporter(deps) };
}

const request = { timelineId: 'timeline-a', format: 'lrc' as const, filename: 'Track-v2-t3.lrc' };

describe('TimelineExporter', () => {
  it('keeps the export when activation expired', async () => {
    const { deps, exporter } = setup({
      save: vi.fn().mockRejectedValue(new SaveActivationError()),
    });

    await exporter.start(request);

    expect(deps.fetchExport).toHaveBeenCalledTimes(1);
    expect(exporter.ready).toEqual({
      text: '[00:01.00]Line\n',
      filename: request.filename,
      mime: 'text/plain',
      warnings: [{ code: 'untimed_lines', count: 2 }],
    });
    expect(deps.onerror).not.toHaveBeenCalled();
  });

  it('does not keep or report an export cancelled from the first share sheet', async () => {
    const { deps, exporter } = setup({ save: vi.fn(async () => 'cancelled' as const) });

    await exporter.start(request);

    expect(exporter.ready).toBeNull();
    expect(deps.onsaved).not.toHaveBeenCalled();
    expect(deps.onerror).not.toHaveBeenCalled();
  });

  it('saves the kept export without another request', async () => {
    const { deps, exporter } = setup({
      save: vi
        .fn()
        .mockRejectedValueOnce(new SaveActivationError())
        .mockResolvedValueOnce('shared'),
    });
    await exporter.start(request);

    await exporter.saveReady();

    expect(deps.save).toHaveBeenLastCalledWith('[00:01.00]Line\n', request.filename, 'text/plain');
    expect(deps.fetchExport).toHaveBeenCalledTimes(1);
    expect(deps.onsaved).toHaveBeenCalledWith([{ code: 'untimed_lines', count: 2 }]);
    expect(exporter.ready).toBeNull();
  });

  it('calls save in the same tick as the tap', async () => {
    const pending = deferred<'shared'>();
    const save = vi
      .fn()
      .mockRejectedValueOnce(new SaveActivationError())
      .mockReturnValue(pending.promise);
    const { exporter } = setup({ save });
    await exporter.start(request);

    const saving = exporter.saveReady();
    expect(save).toHaveBeenCalledTimes(2);

    pending.resolve('shared');
    await saving;
  });

  it('ignores a second saveReady call while the share sheet is open', async () => {
    const pending = deferred<'shared'>();
    const save = vi
      .fn()
      .mockRejectedValueOnce(new SaveActivationError())
      .mockReturnValue(pending.promise);
    const { exporter } = setup({ save });
    await exporter.start(request);

    const saving = exporter.saveReady();
    await exporter.saveReady();
    expect(save).toHaveBeenCalledTimes(2);

    pending.resolve('shared');
    await saving;
  });

  it('keeps the export when the share sheet is cancelled or fails', async () => {
    for (const outcome of ['cancelled', 'failed'] as const) {
      const save = vi.fn().mockRejectedValueOnce(new SaveActivationError());
      const { deps, exporter } = setup({ save });
      await exporter.start(request);
      if (outcome === 'cancelled') save.mockResolvedValueOnce('cancelled');
      else save.mockRejectedValueOnce(new Error('share failed'));

      await exporter.saveReady();

      expect(exporter.ready?.filename).toBe(request.filename);
      expect(exporter.readyError).toBe(outcome === 'failed');
      expect(deps.onerror).not.toHaveBeenCalled();
    }
  });

  it.each([
    ['cancelled', 'cancelled' as const],
    ['failed', new Error('share failed')],
    ['activation expired', new SaveActivationError()],
  ])('saves on a later tap after a %s attempt', async (_attempt, firstRetryOutcome) => {
    const save = vi
      .fn()
      .mockRejectedValueOnce(new SaveActivationError())
      .mockImplementationOnce(async () => {
        if (firstRetryOutcome instanceof Error) throw firstRetryOutcome;
        return firstRetryOutcome;
      })
      .mockResolvedValueOnce('shared' as const);
    const { deps, exporter } = setup({ save });
    await exporter.start(request);

    await exporter.saveReady();
    expect(exporter.ready?.filename).toBe(request.filename);
    await exporter.saveReady();

    expect(deps.save).toHaveBeenCalledTimes(3);
    expect(deps.fetchExport).toHaveBeenCalledTimes(1);
    expect(deps.onsaved).toHaveBeenCalledOnce();
    expect(exporter.ready).toBeNull();
    expect(exporter.readyError).toBe(false);
  });

  it('a discarded save does not release a newer save guard', async () => {
    const firstSave = deferred<SaveOutcome>();
    const secondSave = deferred<SaveOutcome>();
    const save = vi
      .fn()
      .mockRejectedValueOnce(new SaveActivationError())
      .mockReturnValueOnce(firstSave.promise)
      .mockRejectedValueOnce(new SaveActivationError())
      .mockReturnValueOnce(secondSave.promise);
    const { deps, exporter } = setup({ save });
    await exporter.start(request);
    const savingFirst = exporter.saveReady();

    exporter.discard();
    await exporter.start(request);
    const savingSecond = exporter.saveReady();
    expect(deps.save).toHaveBeenCalledTimes(4);

    firstSave.resolve('shared');
    await savingFirst;
    await exporter.saveReady();
    expect(deps.save).toHaveBeenCalledTimes(4);

    secondSave.resolve('shared');
    await savingSecond;
    expect(deps.onsaved).toHaveBeenCalledOnce();
    expect(exporter.ready).toBeNull();
  });

  it('discard drops the export and ignores a late result', async () => {
    const lateSave = deferred<'shared'>();
    const save = vi
      .fn()
      .mockRejectedValueOnce(new SaveActivationError())
      .mockReturnValue(lateSave.promise);
    const { deps, exporter } = setup({ save });
    await exporter.start(request);
    const saving = exporter.saveReady();

    exporter.discard();
    exporter.destroy();
    lateSave.resolve('shared');
    await saving;

    expect(exporter.ready).toBeNull();
    expect(exporter.readyError).toBe(false);
    expect(deps.onsaved).not.toHaveBeenCalled();
  });

  it('reports a successful save if the page is destroyed while sharing is open', async () => {
    const lateSave = deferred<'shared'>();
    const save = vi
      .fn()
      .mockRejectedValueOnce(new SaveActivationError())
      .mockReturnValue(lateSave.promise);
    const { deps, exporter } = setup({ save });
    await exporter.start(request);
    const saving = exporter.saveReady();

    exporter.destroy();
    lateSave.resolve('shared');
    await saving;

    expect(exporter.ready).toBeNull();
    expect(deps.onsaved).toHaveBeenCalledWith([{ code: 'untimed_lines', count: 2 }]);
  });

  it('destroy aborts the request and reports nothing after a late success or failure', async () => {
    for (const outcome of ['success', 'failure'] as const) {
      const pending = deferred<TimelineExport>();
      let capturedSignal: AbortSignal | undefined;
      const fetchExport: TimelineExporterDeps['fetchExport'] = vi.fn(
        (_timelineId, _format, signal) => {
          capturedSignal = signal;
          return pending.promise;
        },
      );
      const { deps, exporter } = setup({ fetchExport });
      const started = exporter.start(request);

      exporter.destroy();
      if (outcome === 'success') pending.resolve(makeExport());
      else pending.reject(new Error('late fetch failure'));
      await started;

      expect(capturedSignal?.aborted).toBe(true);
      expect(exporter.ready).toBeNull();
      expect(deps.save).not.toHaveBeenCalled();
      expect(deps.onsaved).not.toHaveBeenCalled();
      expect(deps.onerror).not.toHaveBeenCalled();
    }
  });

  it('ignores a second start while fetching', async () => {
    const pending = deferred<TimelineExport>();
    const fetchExport = vi.fn(() => pending.promise);
    const { deps, exporter } = setup({ fetchExport });
    const first = exporter.start(request);

    await exporter.start({ ...request, format: 'srt' });
    expect(fetchExport).toHaveBeenCalledTimes(1);

    pending.resolve(makeExport());
    await first;
    expect(deps.save).toHaveBeenCalledTimes(1);
  });

  it('reports no-lyrics exports without trying to save', async () => {
    const { deps, exporter } = setup({
      fetchExport: vi.fn(async () => makeExport({ warnings: [{ code: 'no_lyrics' }] })),
    });

    await exporter.start(request);

    expect(deps.onempty).toHaveBeenCalledOnce();
    expect(deps.save).not.toHaveBeenCalled();
  });
});

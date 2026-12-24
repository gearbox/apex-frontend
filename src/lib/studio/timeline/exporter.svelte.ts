import { SaveActivationError } from '$lib/media/save';
import type { SaveOutcome } from '$lib/media/save';
import type { TimelineExport, TimelineFormat } from '$lib/queries/studioTimelines';

export interface TimelineExportRequest {
  timelineId: string;
  format: TimelineFormat;
  filename: string;
}

export interface ReadyTimelineExport {
  text: string;
  filename: string;
  mime: string;
  warnings: TimelineExport['warnings'];
}

export interface TimelineExporterDeps {
  fetchExport(
    timelineId: string,
    format: TimelineFormat,
    signal: AbortSignal,
  ): Promise<TimelineExport>;
  save(text: string, filename: string, mime: string): Promise<SaveOutcome>;
  onsaved(warnings: TimelineExport['warnings']): void;
  onempty(): void;
  onerror(error: unknown): void;
}

export class TimelineExporter {
  fetching = $state(false);
  ready = $state<ReadyTimelineExport | null>(null);
  readyError = $state(false);

  private requestController: AbortController | null = null;
  private readonly savingReady = new WeakSet<ReadyTimelineExport>();
  private readonly readySavingAtDestroy = new WeakSet<ReadyTimelineExport>();
  private destroyed = false;

  constructor(private readonly deps: TimelineExporterDeps) {}

  async start(request: TimelineExportRequest): Promise<void> {
    if (this.fetching || this.destroyed) return;

    const controller = new AbortController();
    this.requestController = controller;
    this.fetching = true;
    this.readyError = false;

    let result: TimelineExport;
    try {
      result = await this.deps.fetchExport(request.timelineId, request.format, controller.signal);
    } catch (error) {
      if (!controller.signal.aborted && !this.destroyed) this.deps.onerror(error);
      return;
    } finally {
      if (this.requestController === controller) {
        this.requestController = null;
        this.fetching = false;
      }
    }

    if (controller.signal.aborted || this.destroyed) return;
    if (result.warnings.some((warning) => warning.code === 'no_lyrics')) {
      this.deps.onempty();
      return;
    }

    const ready: ReadyTimelineExport = {
      text: result.text,
      filename: request.filename,
      mime: request.format === 'lrc' ? 'text/plain' : 'application/x-subrip',
      warnings: result.warnings,
    };

    try {
      const outcome = await this.deps.save(ready.text, ready.filename, ready.mime);
      if (outcome === 'cancelled') return;
      this.deps.onsaved(ready.warnings);
    } catch (error) {
      if (this.destroyed) return;
      if (error instanceof SaveActivationError) {
        this.ready = ready;
        this.readyError = false;
        return;
      }
      this.deps.onerror(error);
    }
  }

  async saveReady(): Promise<void> {
    const ready = this.ready;
    if (!ready || this.savingReady.has(ready) || this.destroyed) return;

    this.savingReady.add(ready);
    this.readyError = false;
    try {
      // Invoke the saver before the first await so this call uses the fresh tap.
      const pending = this.deps.save(ready.text, ready.filename, ready.mime);
      const outcome = await pending;
      if (outcome === 'cancelled') return;
      if (this.destroyed) {
        if (this.readySavingAtDestroy.has(ready)) this.deps.onsaved(ready.warnings);
        return;
      }
      if (this.ready !== ready) return;
      this.ready = null;
      this.readyError = false;
      this.deps.onsaved(ready.warnings);
    } catch (error) {
      if (this.ready !== ready || this.destroyed) return;
      if (error instanceof SaveActivationError) {
        this.readyError = false;
        return;
      }
      this.readyError = true;
    }
  }

  discard(): void {
    this.ready = null;
    this.readyError = false;
  }

  destroy(): void {
    if (this.destroyed) return;
    if (this.ready && this.savingReady.has(this.ready)) {
      this.readySavingAtDestroy.add(this.ready);
    }
    this.destroyed = true;
    this.requestController?.abort();
    this.requestController = null;
    this.fetching = false;
    this.ready = null;
    this.readyError = false;
  }
}

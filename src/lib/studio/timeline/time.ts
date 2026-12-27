/** Format timeline milliseconds as m:ss.cc, adding hours for tracks over an hour. */
export function formatTimelineMs(milliseconds: number): string {
  const safeMs = Number.isFinite(milliseconds) ? Math.max(0, Math.floor(milliseconds)) : 0;
  const centiseconds = Math.floor(safeMs / 10);
  const hundredths = centiseconds % 100;
  const totalSeconds = Math.floor(centiseconds / 100);
  const seconds = totalSeconds % 60;
  const totalMinutes = Math.floor(totalSeconds / 60);
  const minutes = totalMinutes % 60;
  const suffix = `${seconds.toString().padStart(2, '0')}.${hundredths.toString().padStart(2, '0')}`;
  return totalMinutes >= 60
    ? `${Math.floor(totalMinutes / 60)}:${minutes.toString().padStart(2, '0')}:${suffix}`
    : `${totalMinutes}:${suffix}`;
}

/** Format for editing: every millisecond, as m:ss.mmm (minutes keep counting past an hour). */
export function formatTimelineMsExact(milliseconds: number): string {
  const total = Math.max(0, Math.round(milliseconds));
  const seconds = Math.floor(total / 1000) % 60;
  return `${Math.floor(total / 60_000)}:${String(seconds).padStart(2, '0')}.${String(total % 1000).padStart(3, '0')}`;
}

/** Read a typed time: `1:02.345`, `62.345`, `1:02`, with a point or a comma. `null` when it isn't one. */
export function parseTimelineMs(text: string): number | null {
  const match = /^(?:(\d{1,3}):(?=[0-5]?\d(?:\D|$)))?(\d{1,3})(?:[.,](\d{1,3}))?$/u.exec(
    text.trim(),
  );
  if (!match) return null;
  const [, minutes = '0', seconds = '0', fraction = ''] = match;
  return Number(minutes) * 60_000 + Number(seconds) * 1000 + Number(fraction.padEnd(3, '0'));
}

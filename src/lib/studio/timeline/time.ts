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

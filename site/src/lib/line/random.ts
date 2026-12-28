/** Deterministic noise, so a drawing and a rhythm come out the same on every load. */
export function seeded(index: number): number {
  const value = Math.sin(index * 127.1 + 3.3) * 43758.5453;
  return value - Math.floor(value);
}

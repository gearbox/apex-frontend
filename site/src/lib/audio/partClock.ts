/**
 * Which part of the toy sequencer is playing. It counts the same sixteenths as the song, so
 * entering the section or jumping to a part never breaks the beat.
 */
import { PART_IDS, type PartId } from '../mix/arrangement';

const STEPS = 32;
const TOTAL = STEPS * PART_IDS.length;
const BAR = 16;
const BEAT = 4;
/** Notes are scheduled a moment ahead, so the last few marks are enough to know what is heard. */
const MARKS = 40;

export class PartClock {
  readonly #stepSeconds: number;
  #step: number;
  #jump: PartId | undefined;
  #marks: { at: number; step: number }[] = [];

  /** `songStep` is the song's own step, so that the bar lines meet. */
  constructor(stepSeconds: number, songStep: number, part: PartId) {
    this.#stepSeconds = stepSeconds;
    this.#step = PART_IDS.indexOf(part) * STEPS + (songStep % BAR);
  }

  get part(): PartId {
    return PART_IDS[Math.floor(this.#step / STEPS)]!;
  }

  /** Go to `part` on the next beat. */
  jump(part: PartId): void {
    this.#jump = part;
  }

  /** Move to the step that starts at `at`. Returns the part if it begins with this step. */
  tick(at: number, songStep: number): PartId | undefined {
    const jumps = this.#jump !== undefined && songStep % BEAT === 0;
    if (jumps) this.#step = PART_IDS.indexOf(this.#jump!) * STEPS + (songStep % BAR);
    if (jumps) this.#jump = undefined;
    const begins = jumps || this.#step % STEPS === 0;
    const part = this.part;
    this.#marks = [...this.#marks.slice(1 - MARKS), { at, step: this.#step }];
    this.#step = (this.#step + 1) % TOTAL;
    return begins ? part : undefined;
  }

  /** Position at `time`, in parts: 1.5 is the middle of the second. */
  position(time: number): number {
    const mark = this.#marks.findLast(({ at }) => at <= time) ?? this.#marks[0];
    if (!mark) return this.#step / STEPS;
    const since = Math.min(1, Math.max(0, time - mark.at) / this.#stepSeconds);
    return ((mark.step + since) % TOTAL) / STEPS;
  }
}

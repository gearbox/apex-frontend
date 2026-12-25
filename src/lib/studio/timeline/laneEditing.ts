import type { BoundaryRef } from './boundaries';

/** What the section lane reports while a timeline is edited. */
export interface SectionLaneEditing {
  selectedId: string | null;
  onselect: (sectionId: string) => void;
  ondragstart: () => void;
  ondrag: (ref: BoundaryRef, targetMs: number) => void;
  /** `keep` is false when the drag was taken away and must leave no trace. */
  ondragend: (keep: boolean) => void;
}

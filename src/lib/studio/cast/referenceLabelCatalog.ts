import * as m from '$paraglide/messages';
import type { ReferenceLabelCatalog } from './referenceLabels';

export function localizedReferenceLabels(): ReferenceLabelCatalog {
  return {
    suggestions: [
      m.studio_cast_label_face(),
      m.studio_cast_label_full_body(),
      m.studio_cast_label_profile(),
      m.studio_cast_label_outfit(),
      m.studio_cast_label_hair(),
      m.studio_cast_label_hands(),
      m.studio_cast_label_texture(),
    ],
    numbered: (index) => m.studio_cast_label_numbered({ number: String(index) }),
  };
}

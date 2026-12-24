import { resolveSaveCapabilities } from './capabilities';
import { downloadBlob, shareFile } from './savers';
import type { SaveOutcome } from './types';

/** Save a small derived text document using the platform's native file-saving preference. */
export async function saveTextFile(
  text: string,
  filename: string,
  mime: string,
): Promise<SaveOutcome> {
  const blob = new Blob([text], { type: mime });
  const capabilities = resolveSaveCapabilities();
  if (capabilities.length === 1 && capabilities[0] === 'share') {
    return shareFile(new File([blob], filename, { type: mime }));
  }
  return downloadBlob(blob, filename);
}

import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SaveCapability } from './types';

const mocks = vi.hoisted(() => ({
  capabilities: vi.fn<() => SaveCapability[]>(),
  share: vi.fn(),
  download: vi.fn(),
}));

vi.mock('./capabilities', () => ({ resolveSaveCapabilities: mocks.capabilities }));
vi.mock('./savers', () => ({ shareFile: mocks.share, downloadBlob: mocks.download }));

import { saveTextFile } from './saveTextFile';

describe('saveTextFile', () => {
  beforeEach(() => vi.clearAllMocks());

  it('uses the share sheet when it is the platform preference', async () => {
    mocks.capabilities.mockReturnValue(['share']);
    mocks.share.mockResolvedValue('shared');
    await expect(saveTextFile('[00:01.00]Hi\n', 'song.lrc', 'text/plain')).resolves.toBe('shared');
    expect(mocks.share).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'song.lrc', type: 'text/plain' }),
    );
    expect(mocks.download).not.toHaveBeenCalled();
  });

  it('downloads when the platform does not prefer sharing', async () => {
    mocks.capabilities.mockReturnValue(['share', 'download']);
    mocks.download.mockReturnValue('downloaded');
    await expect(
      saveTextFile('1\n00:00:01,000 --> 00:00:02,000\nHi\n\n', 'song.srt', 'application/x-subrip'),
    ).resolves.toBe('downloaded');
    expect(mocks.download).toHaveBeenCalledWith(expect.any(Blob), 'song.srt');
    expect(mocks.share).not.toHaveBeenCalled();
  });
});

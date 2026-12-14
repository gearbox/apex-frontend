import { describe, expect, it } from 'vitest';
import { findRelativeAssetPathIssues } from '../../../scripts/check-absolute-asset-paths.mjs';

describe('R1 built asset path checker', () => {
  it('accepts root-absolute assets and an absolute application base', () => {
    const html = '<script src="/_app/immutable/entry/start.js"></script> new URL("/", location)';

    expect(findRelativeAssetPathIssues(html)).toEqual([]);
  });

  it('rejects relative assets and a base derived from the requested nested URL', () => {
    const html = '<script src="./_app/immutable/entry/start.js"></script> new URL(".", location)';

    expect(findRelativeAssetPathIssues(html)).toEqual([
      'contains a relative _app asset path',
      'computes the application base from the current URL',
    ]);
  });
});

import type { components } from '$lib/api/types';

type LibraryAssetItem = components['schemas']['LibraryAssetItem'];

const uploadedAssets = new Map<string, LibraryAssetItem>();
const artworkHolderKinds = new Map<string, Array<{ kind: string; count: number }>>();

export function registerMockLibraryAsset(item: LibraryAssetItem): void {
  uploadedAssets.set(item.asset_ref, item);
}

export function getMockLibraryAsset(assetRef: string): LibraryAssetItem | undefined {
  return uploadedAssets.get(assetRef);
}

export function listMockUploadedAssets(): LibraryAssetItem[] {
  return [...uploadedAssets.values()];
}

export function setMockLibraryAssetHeld(
  assetRef: string,
  held: boolean,
  kind?: 'studio.track_artwork' | 'studio.project_artwork',
): void {
  const item = uploadedAssets.get(assetRef);
  if (item) uploadedAssets.set(assetRef, { ...item, held });
  if (held && kind) {
    const existing = artworkHolderKinds.get(assetRef) ?? [];
    const holder = existing.find((item) => item.kind === kind);
    artworkHolderKinds.set(
      assetRef,
      holder
        ? existing.map((item) => (item.kind === kind ? { ...item, count: item.count + 1 } : item))
        : [...existing, { kind, count: 1 }],
    );
  } else if (!held) artworkHolderKinds.delete(assetRef);
}

export function setMockLibraryAssetHolders(
  assetRef: string,
  holders: Array<{ kind: string; count: number }>,
): void {
  const item = uploadedAssets.get(assetRef);
  if (item) uploadedAssets.set(assetRef, { ...item, held: holders.length > 0 });
  if (holders.length) artworkHolderKinds.set(assetRef, holders);
  else artworkHolderKinds.delete(assetRef);
}

export function mockArtworkHolders(assetRef: string): Array<{ kind: string; count: number }> {
  const kind = artworkHolderKinds.get(assetRef);
  return kind ?? [];
}

export function resetMockLibraryAssets(): void {
  uploadedAssets.clear();
  artworkHolderKinds.clear();
}

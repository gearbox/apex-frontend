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
  const existing = artworkHolderKinds.get(assetRef) ?? [];
  if (held && kind) {
    const holder = existing.find((item) => item.kind === kind);
    const updated = holder
      ? existing.map((entry) =>
          entry.kind === kind ? { ...entry, count: entry.count + 1 } : entry,
        )
      : [...existing, { kind, count: 1 }];
    artworkHolderKinds.set(assetRef, updated);
  } else if (!held) {
    const updated = existing.filter((entry) => entry.kind === 'studio.cast_reference');
    if (updated.length) artworkHolderKinds.set(assetRef, updated);
    else artworkHolderKinds.delete(assetRef);
  }
  const hasHolders = (artworkHolderKinds.get(assetRef)?.length ?? 0) > 0;
  if (item) uploadedAssets.set(assetRef, { ...item, held: held || hasHolders });
}

export function setMockLibraryAssetHolders(
  assetRef: string,
  holders: Array<{ kind: string; count: number }>,
): void {
  const item = uploadedAssets.get(assetRef);
  const castHolders = (artworkHolderKinds.get(assetRef) ?? []).filter(
    (holder) => holder.kind === 'studio.cast_reference',
  );
  const combined = [...holders, ...castHolders];
  if (item) uploadedAssets.set(assetRef, { ...item, held: combined.length > 0 });
  if (combined.length) artworkHolderKinds.set(assetRef, combined);
  else artworkHolderKinds.delete(assetRef);
}

export function setMockLibraryAssetCastHolders(assetRef: string, count: number): void {
  const existing = (artworkHolderKinds.get(assetRef) ?? []).filter(
    (holder) => holder.kind !== 'studio.cast_reference',
  );
  if (count > 0) existing.push({ kind: 'studio.cast_reference', count });
  if (existing.length) artworkHolderKinds.set(assetRef, existing);
  else artworkHolderKinds.delete(assetRef);
  const item = uploadedAssets.get(assetRef);
  if (item) uploadedAssets.set(assetRef, { ...item, held: existing.length > 0 });
}

export function mockArtworkHolders(assetRef: string): Array<{ kind: string; count: number }> {
  const kind = artworkHolderKinds.get(assetRef);
  return kind ?? [];
}

export function resetMockLibraryAssets(): void {
  uploadedAssets.clear();
  artworkHolderKinds.clear();
}

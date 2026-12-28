import type { PrintAsset, PrintTransform, SideId } from './engine';

export interface PrintLayer {
  asset: PrintAsset;
  transform: PrintTransform;
}

export type SideMap<T> = Record<SideId, T>;

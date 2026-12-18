declare module "shpjs" {
  import type { FeatureCollection, Geometry } from "geojson";
  type ShpResult = FeatureCollection & { fileName?: string };
  export function parseShp(input: ArrayBuffer | Uint8Array): Geometry[];
  export default function shp(input: ArrayBuffer | string): Promise<ShpResult | ShpResult[]>;
}

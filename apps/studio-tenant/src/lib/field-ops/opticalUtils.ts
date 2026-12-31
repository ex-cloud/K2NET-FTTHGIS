export interface OpticalQualityMeta {
  labelKey:
    | "fieldOps.wo_optical_critical"
    | "fieldOps.wo_optical_warning"
    | "fieldOps.wo_optical_saturated"
    | "fieldOps.wo_optical_optimal";
  variant: "destructive" | "secondary" | "outline";
}

/**
 * Canonical GPON Rx optical power classification shared across
 * Field Ops PWA sheets and Desktop NOC Work Logs Drawer (mirrors gateway-export baa_pdf.go).
 */
export function getOpticalQualityMeta(dbm: number | null): OpticalQualityMeta | null {
  if (dbm === null || !Number.isFinite(dbm)) return null;
  if (dbm < -25) {
    return { labelKey: "fieldOps.wo_optical_critical", variant: "destructive" };
  }
  if (dbm < -22) {
    return { labelKey: "fieldOps.wo_optical_warning", variant: "secondary" };
  }
  if (dbm > -15) {
    return { labelKey: "fieldOps.wo_optical_saturated", variant: "secondary" };
  }
  return { labelKey: "fieldOps.wo_optical_optimal", variant: "outline" };
}

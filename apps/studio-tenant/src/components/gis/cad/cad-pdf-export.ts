import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import type { maplibregl } from "@k2net/map";
import type { CadWorkspaceRecord, OpticalBudgetSummary } from "./cad-types";

export type PdfPaperSize = "a4" | "a3";

export interface PdfMapSheetOptions {
  map: maplibregl.Map | null;
  paperSize: PdfPaperSize;
  workspace?: CadWorkspaceRecord;
  sheetTitle: string;
  byKind: Record<string, number>;
  totalMeters: number;
  totalCost: number;
  opticalBudget: OpticalBudgetSummary;
  formatCurrency: (v: number) => string;
}

function captureMapDataUrl(map: maplibregl.Map | null): string | null {
  if (!map) return null;
  try {
    return map.getCanvas().toDataURL("image/png");
  } catch {
    return null;
  }
}

function computeScaleBar(map: maplibregl.Map | null): { label: string; widthRatio: number } {
  if (!map) return { label: "100 m", widthRatio: 0.14 };
  const center = map.getCenter();
  const canvas = map.getCanvas();
  const metersPerPx = (156543.03392 * Math.cos((center.lat * Math.PI) / 180)) / Math.pow(2, map.getZoom());
  const targetMeters = metersPerPx * Math.max(80, canvas.clientWidth * 0.15);
  const niceSteps = [10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000];
  const nice = niceSteps.find((s) => s >= targetMeters) || 10000;
  const label = nice >= 1000 ? `${nice / 1000} km` : `${nice} m`;
  return { label, widthRatio: Math.min(0.22, Math.max(0.08, (nice / metersPerPx) / Math.max(1, canvas.clientWidth))) };
}

export function exportCadPdfMapSheet(opts: PdfMapSheetOptions): { usedFallback: boolean } {
  const { map, paperSize, workspace, sheetTitle, byKind, totalMeters, totalCost, opticalBudget, formatCurrency } = opts;
  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: paperSize });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 10;

  // Outer border & Header block
  doc.setDrawColor(60, 60, 60);
  doc.setLineWidth(0.4);
  doc.rect(margin, margin, pageW - margin * 2, pageH - margin * 2);

  doc.setFontSize(13);
  doc.setFont("helvetica", "bold");
  doc.text(sheetTitle || workspace?.name || "K2NET FTTH CAD Map Sheet", margin + 4, margin + 7);

  doc.setFontSize(8.5);
  doc.setFont("helvetica", "normal");
  const metaLine = `Code: ${workspace?.code || "—"}   |   Stage: ${workspace?.designStage || "HLD"}   |   Status: ${workspace?.status || "DRAFT"}   |   Surveyor: ${workspace?.surveyorName || "—"}   |   Date: ${new Date().toISOString().slice(0, 10)}`;
  doc.text(metaLine, margin + 4, margin + 12.5);

  // Map image area (left ~72%) & Right sidebar (~28%)
  const contentTop = margin + 16;
  const contentH = pageH - contentTop - margin - 4;
  const sidebarW = paperSize === "a3" ? 96 : 74;
  const mapW = pageW - margin * 2 - sidebarW - 8;
  const mapX = margin + 4;

  const imgData = captureMapDataUrl(map);
  let usedFallback = false;
  doc.setDrawColor(140, 140, 140);
  doc.rect(mapX, contentTop, mapW, contentH);
  if (imgData) {
    doc.addImage(imgData, "PNG", mapX + 0.3, contentTop + 0.3, mapW - 0.6, contentH - 0.6, undefined, "FAST");
  } else {
    usedFallback = true;
    doc.setFontSize(10);
    doc.text("Map canvas preview unavailable (CORS-restricted basemap tile).", mapX + 8, contentTop + contentH / 2);
  }

  // North arrow (top-right inside map box)
  const nx = mapX + mapW - 10;
  const ny = contentTop + 12;
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(40, 40, 40);
  doc.circle(nx, ny, 6, "FD");
  doc.setFontSize(9);
  doc.setFont("helvetica", "bold");
  doc.text("N", nx - 1.7, ny + 1);

  // Scale bar (bottom-left inside map box)
  const scale = computeScaleBar(map);
  const barW = mapW * scale.widthRatio;
  const sx = mapX + 6;
  const sy = contentTop + contentH - 8;
  doc.setFillColor(255, 255, 255);
  doc.rect(sx - 2, sy - 5.5, barW + 18, 8.5, "F");
  doc.setDrawColor(20, 20, 20);
  doc.setLineWidth(0.9);
  doc.line(sx, sy, sx + barW, sy);
  doc.line(sx, sy - 2, sx, sy + 0.5);
  doc.line(sx + barW, sy - 2, sx + barW, sy + 0.5);
  doc.setFontSize(7.5);
  doc.setFont("helvetica", "normal");
  doc.text(scale.label, sx + barW + 2, sy + 0.5);

  // Right sidebar: Legend + BOQ + Optical Budget
  const sideX = mapX + mapW + 4;
  doc.setFontSize(9.5);
  doc.setFont("helvetica", "bold");
  doc.text("FTTH Legend", sideX, contentTop + 5);

  const legendItems: Array<{ label: string; rgb: [number, number, number] }> = [
    { label: "POP / OLT", rgb: [99, 102, 241] },
    { label: "ODC Cabinet", rgb: [245, 158, 11] },
    { label: "ODP / FAT Box", rgb: [14, 165, 233] },
    { label: "Utility Pole", rgb: [107, 114, 128] },
    { label: "Joint Closure (JC)", rgb: [249, 115, 22] },
    { label: "Homepass", rgb: [34, 197, 94] },
    { label: "Fiber Cable", rgb: [37, 99, 235] },
    { label: "Coverage Zone", rgb: [56, 189, 248] },
    { label: "Survey Note / Pin", rgb: [236, 72, 153] },
  ];
  let ly = contentTop + 10;
  doc.setFontSize(8);
  doc.setFont("helvetica", "normal");
  for (const li of legendItems) {
    doc.setFillColor(li.rgb[0], li.rgb[1], li.rgb[2]);
    doc.rect(sideX, ly - 2.6, 4, 3, "F");
    doc.text(li.label, sideX + 6, ly);
    ly += 4.6;
  }

  const rows = Object.entries(byKind)
    .filter(([, count]) => count > 0)
    .map(([k, count]) => [k.toUpperCase(), String(count)]);
  rows.push(["TOTAL SPAN", `${(totalMeters / 1000).toFixed(2)} km`]);
  rows.push(["EST. BOQ", formatCurrency(totalCost)]);

  autoTable(doc, {
    startY: ly + 3,
    margin: { left: sideX, right: margin + 2 },
    tableWidth: sidebarW - 2,
    head: [["Draft Asset", "Qty / Value"]],
    body: rows,
    theme: "grid",
    styles: { fontSize: 7.5, cellPadding: 1.5 },
    headStyles: { fillColor: [30, 41, 59], textColor: 255, fontSize: 7.5 },
  });

  const finalY = (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? ly + 40;
  autoTable(doc, {
    startY: finalY + 4,
    margin: { left: sideX, right: margin + 2 },
    tableWidth: sidebarW - 2,
    head: [["Optical Budget", "Value"]],
    body: [
      ["Total Loss", `${opticalBudget.totalLossDb.toFixed(2)} dB`],
      ["Max Allowed", `${opticalBudget.maxAllowedLossDb.toFixed(1)} dB`],
      ["Est. ONT Rx", `${opticalBudget.estimatedOntRxDbm.toFixed(2)} dBm`],
      ["Verdict", opticalBudget.verdict],
    ],
    theme: "grid",
    styles: { fontSize: 7.5, cellPadding: 1.5 },
    headStyles: { fillColor: [30, 41, 59], textColor: 255, fontSize: 7.5 },
  });

  const fileStem = (workspace?.code || "k2net-map-sheet").replace(/[^a-zA-Z0-9_-]/g, "_");
  doc.save(`${fileStem}-${paperSize.toUpperCase()}.pdf`);
  return { usedFallback };
}

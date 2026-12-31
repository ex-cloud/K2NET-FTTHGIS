package exporter

import (
	"bytes"
	"encoding/base64"
	"image"
	"image/color"
	"image/png"
	"testing"
)

func makeTinyValidPngBase64(t *testing.T) string {
	t.Helper()
	img := image.NewRGBA(image.Rect(0, 0, 8, 4))
	for x := 0; x < 8; x++ {
		img.Set(x, 2, color.RGBA{R: 20, G: 20, B: 20, A: 255})
	}
	var buf bytes.Buffer
	if err := png.Encode(&buf, img); err != nil {
		t.Fatalf("failed to encode test png: %v", err)
	}
	return "data:image/png;base64," + base64.StdEncoding.EncodeToString(buf.Bytes())
}

func TestGenerateFieldBaaPDF_WithSignatureAndMaterials(t *testing.T) {
	rx := -19.4
	req := &FieldBaaPdfRequest{
		TenantName:      "PT Fiber Nusantara",
		TenantSlug:      "fiber-nusantara",
		WorkOrderRef:    "D539DD0A",
		TaskTitle:       "Instalasi Baru PSB Cluster Sukarajin",
		ProjectName:     "FTTH GIS PROJECT",
		ContractNumber:  "CTR-2026-0001",
		CustomerName:    "Budi Santoso",
		PlanName:        "Home 50 Mbps",
		OntSerialNumber: "HWTC123",
		OpticalRxDbm:    &rx,
		TechnicianLabel: "tech@ops.kdua.net",
		SignerName:      "Budi Santoso",
		SignerRelation:  "SUBSCRIBER",
		SignedAt:        "2026-12-31T07:00:00Z",
		GpsCoords:       "-6.90393, 107.63825",
		SignatureSha256: "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
		SignaturePngBase64: makeTinyValidPngBase64(t),
		Notes:           "Dropcore 85m, konektor SC/APC terpasang rapi.",
		Materials: []FieldBaaMaterialItem{
			{Sku: "DC-1C", Name: "Kabel Dropcore 1 Core", Unit: "METER", Quantity: 85, UnitCostIdr: 1500, TotalCostIdr: 127500},
			{Sku: "SC-APC", Name: "Fast Connector SC/APC", Unit: "PCS", Quantity: 2, UnitCostIdr: 12500, TotalCostIdr: 25000},
		},
		TotalMaterialCostIdr: 152500,
	}

	pdfBytes, err := GenerateFieldBaaPDF(req)
	if err != nil {
		t.Fatalf("GenerateFieldBaaPDF returned error: %v", err)
	}
	if !bytes.HasPrefix(pdfBytes, []byte("%PDF-")) {
		t.Fatalf("expected valid PDF header, got prefix %q", string(pdfBytes[:min(8, len(pdfBytes))]))
	}
	if len(pdfBytes) < 1500 {
		t.Fatalf("expected non-trivial PDF payload, got %d bytes", len(pdfBytes))
	}
}

func TestGenerateFieldBaaPDF_IgnoresInvalidSignatureGracefully(t *testing.T) {
	req := &FieldBaaPdfRequest{
		TenantName:         "K2NET Ops",
		WorkOrderRef:       "159B51D3",
		TaskTitle:          "Perbaikan Fiber Cut",
		SignerName:         "Andi",
		SignaturePngBase64: "not-valid-base64!!!",
	}
	pdfBytes, err := GenerateFieldBaaPDF(req)
	if err != nil {
		t.Fatalf("expected graceful PDF generation when signature PNG is invalid, got error: %v", err)
	}
	if !bytes.HasPrefix(pdfBytes, []byte("%PDF-")) {
		t.Fatalf("expected valid PDF header")
	}
}

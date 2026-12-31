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
	if !bytes.Contains(pdfBytes, []byte("/Count 1")) {
		t.Fatalf("expected single-page BAA PDF (/Count 1), but got multi-page PDF")
	}
	if bytes.Contains(pdfBytes, []byte("[Digital Signature Verified]")) {
		t.Fatalf("expected embedded PNG signature image, not fallback placeholder text")
	}
}

func TestGenerateFieldBaaPDF_DecodesWebpSignatureToPng(t *testing.T) {
	// Minimal valid 1x1 VP8L lossless WebP image (26 bytes)
	tinyWebp := []byte{
		0x52, 0x49, 0x46, 0x46, 0x1A, 0x00, 0x00, 0x00,
		0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x4C,
		0x0D, 0x00, 0x00, 0x00, 0x2F, 0x00, 0x00, 0x00,
		0x10, 0x07, 0x10, 0x11, 0x11, 0x88, 0x88, 0xFE,
		0x07, 0x00,
	}
	decoded := decodeSignatureToPng(base64.StdEncoding.EncodeToString(tinyWebp))
	if len(decoded) < 8 || !bytes.Equal(decoded[:8], []byte{0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A}) {
		t.Fatalf("expected WebP signature to decode into valid PNG bytes, got %d bytes", len(decoded))
	}

	req := &FieldBaaPdfRequest{
		TenantName:         "K2NET FTTH GIS",
		WorkOrderRef:       "D539DD0A",
		TaskTitle:          "Aktivasi WebP Signature",
		SignerName:         "ASEP",
		SignerRelation:     "BUILDING_PIC",
		SignaturePngBase64: base64.StdEncoding.EncodeToString(tinyWebp),
	}
	pdfBytes, err := GenerateFieldBaaPDF(req)
	if err != nil {
		t.Fatalf("GenerateFieldBaaPDF returned error for WebP signature: %v", err)
	}
	if !bytes.Contains(pdfBytes, []byte("/Count 1")) {
		t.Fatalf("expected single-page PDF for WebP signoff")
	}
	if bytes.Contains(pdfBytes, []byte("[Digital Signature Verified]")) {
		t.Fatalf("expected WebP signature to be embedded as PNG image inside PDF")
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

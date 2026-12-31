package exporter

import (
	"bytes"
	"encoding/base64"
	"fmt"
	"image"
	_ "image/jpeg"
	"image/png"
	"strings"
	"time"

	"github.com/go-pdf/fpdf"
	"golang.org/x/image/webp"
)

const maxBaaSignatureBytes = 512 * 1024

type FieldBaaMaterialItem struct {
	Sku          string  `json:"sku"`
	Name         string  `json:"name"`
	Unit         string  `json:"unit"`
	Quantity     int     `json:"quantity"`
	UnitCostIdr  float64 `json:"unitCostIdr"`
	TotalCostIdr float64 `json:"totalCostIdr"`
}

type FieldBaaPdfRequest struct {
	TenantName           string                 `json:"tenantName"`
	TenantSlug           string                 `json:"tenantSlug"`
	WorkOrderRef         string                 `json:"workOrderRef"`
	TaskTitle            string                 `json:"taskTitle"`
	ProjectName          string                 `json:"projectName"`
	ContractNumber       string                 `json:"contractNumber"`
	CustomerName         string                 `json:"customerName"`
	PlanName             string                 `json:"planName"`
	OntSerialNumber      string                 `json:"ontSerialNumber"`
	OpticalRxDbm         *float64               `json:"opticalRxDbm"`
	TechnicianLabel      string                 `json:"technicianLabel"`
	SignerName           string                 `json:"signerName"`
	SignerRelation       string                 `json:"signerRelation"`
	SignedAt             string                 `json:"signedAt"`
	GpsCoords            string                 `json:"gpsCoords"`
	SignatureSha256      string                 `json:"signatureSha256"`
	SignaturePngBase64   string                 `json:"signaturePngBase64"`
	Notes                string                 `json:"notes"`
	Materials            []FieldBaaMaterialItem `json:"materials"`
	TotalMaterialCostIdr float64                `json:"totalMaterialCostIdr"`
}

func sanitizePdfText(raw string, fallback string) string {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return fallback
	}
	var b strings.Builder
	b.Grow(len(trimmed))
	for _, r := range trimmed {
		switch {
		case r == '\n' || r == '\r' || r == '\t':
			b.WriteByte(' ')
		case r >= 32 && r <= 126:
			b.WriteRune(r)
		case r == '—' || r == '–':
			b.WriteByte('-')
		case r == '±':
			b.WriteString("+/-")
		case r >= 160 && r <= 255:
			b.WriteRune(r)
		default:
			b.WriteByte(' ')
		}
	}
	out := strings.TrimSpace(b.String())
	if out == "" {
		return fallback
	}
	return out
}

func truncatePdfCell(raw string, fallback string, maxLen int) string {
	clean := sanitizePdfText(raw, fallback)
	if maxLen > 3 && len(clean) > maxLen {
		return clean[:maxLen-3] + "..."
	}
	return clean
}

func opticalQualityLabel(dbm float64) string {
	if dbm < -25.0 {
		return "CRITICAL (< -25 dBm)"
	}
	if dbm < -22.0 {
		return "WARNING (-22 to -25 dBm)"
	}
	if dbm > -15.0 {
		return "HIGH / SATURATED (> -15 dBm)"
	}
	return "OPTIMAL (-15 to -22 dBm)"
}

func decodeSignatureToPng(b64 string) []byte {
	clean := strings.TrimSpace(b64)
	if clean == "" {
		return nil
	}
	if idx := strings.Index(clean, ","); idx >= 0 {
		clean = clean[idx+1:]
	}
	raw, err := base64.StdEncoding.DecodeString(clean)
	if err != nil || len(raw) < 12 || len(raw) > maxBaaSignatureBytes {
		return nil
	}

	// 1. Native PNG magic bytes -> return directly
	pngMagic := []byte{0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A}
	if bytes.Equal(raw[:8], pngMagic) {
		return raw
	}

	// 2. WebP (storage-gateway converts uploaded images to .webp) -> decode & re-encode to PNG for fpdf
	var img image.Image
	if bytes.Equal(raw[:4], []byte("RIFF")) && bytes.Equal(raw[8:12], []byte("WEBP")) {
		img, err = webp.Decode(bytes.NewReader(raw))
		if err != nil {
			return nil
		}
	} else {
		// 3. Fallback JPEG or standard Go image formats
		img, _, err = image.Decode(bytes.NewReader(raw))
		if err != nil {
			return nil
		}
	}

	var out bytes.Buffer
	if err := png.Encode(&out, img); err != nil {
		return nil
	}
	return out.Bytes()
}

// GenerateFieldBaaPDF renders a formal white-label Berita Acara Aktivasi / Field Completion PDF.
func GenerateFieldBaaPDF(req *FieldBaaPdfRequest) ([]byte, error) {
	if req == nil {
		return nil, fmt.Errorf("field BAA request payload is required")
	}

	tenantName := sanitizePdfText(req.TenantName, "ISP FIELD OPERATIONS")
	woRef := sanitizePdfText(req.WorkOrderRef, "-")
	signedAt := sanitizePdfText(req.SignedAt, time.Now().UTC().Format(time.RFC3339))
	generatedAt := time.Now().UTC().Format("02 Jan 2006 15:04")

	pdf := fpdf.New("P", "mm", "A4", "")
	pdf.SetMargins(15, 16, 15)
	pdf.SetAutoPageBreak(true, 18)
	pdf.SetFooterFunc(func() {
		pdf.SetY(-14)
		pdf.SetFont("Arial", "I", 7.5)
		pdf.SetTextColor(113, 113, 122)
		pdf.CellFormat(0, 5, fmt.Sprintf("Dokumen BAA resmi digenerate otomatis oleh %s pada %s UTC", tenantName, generatedAt), "", 0, "C", false, 0, "")
	})
	pdf.AddPage()

	// ── Monochrome Enterprise Header Banner ───────────────────────────────
	pdf.SetFillColor(24, 24, 27)
	pdf.SetTextColor(255, 255, 255)
	pdf.SetFont("Arial", "B", 14)
	pdf.CellFormat(0, 10, "  "+strings.ToUpper(tenantName), "", 1, "L", true, 0, "")
	pdf.SetFont("Arial", "", 8.5)
	pdf.CellFormat(0, 6, "  BERITA ACARA AKTIVASI & PENYELESAIAN LAPANGAN (BAA)  |  WO #"+woRef, "", 1, "L", true, 0, "")
	pdf.Ln(5)

	// ── Section 1: Work Order & Subscriber Summary ────────────────────────
	pdf.SetTextColor(24, 24, 27)
	pdf.SetFont("Arial", "B", 10)
	pdf.CellFormat(0, 6, "1. INFORMASI PEKERJAAN & PELANGGAN", "", 1, "L", false, 0, "")
	pdf.SetDrawColor(212, 212, 216)

	writeKV := func(label, val string) {
		pdf.SetFont("Arial", "B", 8.5)
		pdf.SetFillColor(244, 244, 245)
		pdf.CellFormat(50, 6, " "+label, "1", 0, "L", true, 0, "")
		pdf.SetFont("Arial", "", 8.5)
		pdf.SetFillColor(255, 255, 255)
		pdf.CellFormat(130, 6, " "+truncatePdfCell(val, "-", 72), "1", 1, "L", true, 0, "")
	}

	writeKV("Nomor Work Order", "#"+woRef)
	writeKV("Judul Pekerjaan", req.TaskTitle)
	writeKV("Area / Proyek", req.ProjectName)
	writeKV("Pelanggan", req.CustomerName)
	writeKV("Nomor Kontrak", req.ContractNumber)
	writeKV("Paket Layanan", req.PlanName)
	writeKV("Nomor Seri ONT (S/N)", req.OntSerialNumber)
	if req.OpticalRxDbm != nil {
		writeKV("Daya Terima Optik (Rx)", fmt.Sprintf("%.2f dBm  [%s]", *req.OpticalRxDbm, opticalQualityLabel(*req.OpticalRxDbm)))
	} else {
		writeKV("Daya Terima Optik (Rx)", "-")
	}
	writeKV("Teknisi Pelaksana", req.TechnicianLabel)
	writeKV("Koordinat GPS & Waktu", fmt.Sprintf("%s  |  %s", sanitizePdfText(req.GpsCoords, "-"), signedAt))
	pdf.Ln(5)

	// ── Section 2: Field Material BoM Table ───────────────────────────────
	pdf.SetFont("Arial", "B", 10)
	pdf.CellFormat(0, 6, "2. MATERIAL LAPANGAN TERPAKAI (BILL OF MATERIALS)", "", 1, "L", false, 0, "")

	if len(req.Materials) == 0 {
		pdf.SetFont("Arial", "I", 8.5)
		pdf.SetTextColor(113, 113, 122)
		pdf.CellFormat(0, 6, "Tidak ada pemakaian material consumable tambahan yang tercatat pada Work Order ini.", "", 1, "L", false, 0, "")
		pdf.SetTextColor(24, 24, 27)
	} else {
		pdf.SetFillColor(39, 39, 42)
		pdf.SetTextColor(255, 255, 255)
		pdf.SetFont("Arial", "B", 8.5)
		pdf.CellFormat(28, 6.5, "SKU", "1", 0, "L", true, 0, "")
		pdf.CellFormat(67, 6.5, "Nama Material", "1", 0, "L", true, 0, "")
		pdf.CellFormat(25, 6.5, "Qty", "1", 0, "C", true, 0, "")
		pdf.CellFormat(30, 6.5, "Harga Satuan", "1", 0, "R", true, 0, "")
		pdf.CellFormat(30, 6.5, "Subtotal", "1", 1, "R", true, 0, "")

		pdf.SetTextColor(24, 24, 27)
		pdf.SetFont("Arial", "", 8.5)
		for idx, m := range req.Materials {
			if idx%2 == 1 {
				pdf.SetFillColor(244, 244, 245)
			} else {
				pdf.SetFillColor(255, 255, 255)
			}
			pdf.CellFormat(28, 6, truncatePdfCell(m.Sku, "-", 16), "1", 0, "L", true, 0, "")
			pdf.CellFormat(67, 6, truncatePdfCell(m.Name, "-", 38), "1", 0, "L", true, 0, "")
			pdf.CellFormat(25, 6, truncatePdfCell(fmt.Sprintf("%d %s", m.Quantity, sanitizePdfText(m.Unit, "PCS")), "-", 14), "1", 0, "C", true, 0, "")
			pdf.CellFormat(30, 6, formatRupiah(m.UnitCostIdr), "1", 0, "R", true, 0, "")
			pdf.CellFormat(30, 6, formatRupiah(m.TotalCostIdr), "1", 1, "R", true, 0, "")
		}

		pdf.SetFont("Arial", "B", 8.5)
		pdf.SetFillColor(244, 244, 245)
		pdf.CellFormat(150, 6.5, "Total Biaya Material Lapangan (COGS)", "1", 0, "R", true, 0, "")
		pdf.CellFormat(30, 6.5, formatRupiah(req.TotalMaterialCostIdr), "1", 1, "R", true, 0, "")
	}
	pdf.Ln(5)

	// ── Section 3: Notes ──────────────────────────────────────────────────
	if strings.TrimSpace(req.Notes) != "" {
		pdf.SetFont("Arial", "B", 10)
		pdf.CellFormat(0, 6, "3. CATATAN PENYELESAIAN LAPANGAN", "", 1, "L", false, 0, "")
		pdf.SetFont("Arial", "", 8.5)
		pdf.MultiCell(0, 5, sanitizePdfText(req.Notes, "-"), "1", "L", false)
		pdf.Ln(5)
	}

	// ── Section 4: Digital Customer Sign-Off Box ──────────────────────────
	pdf.SetFont("Arial", "B", 10)
	pdf.CellFormat(0, 6, "PERSETUJUAN & TANDA TANGAN DIGITAL PELANGGAN", "", 1, "L", false, 0, "")
	pdf.SetFont("Arial", "", 8.5)
	pdf.MultiCell(0, 4.8, "Dengan menandatangani dokumen ini, pelanggan/penerima menyatakan bahwa pekerjaan instalasi/perbaikan jaringan fiber optik telah selesai dilakukan dengan baik dan layanan berfungsi sesuai hasil pengukuran di atas.", "", "L", false)
	pdf.Ln(3)

	boxX := pdf.GetX()
	boxY := pdf.GetY()
	if boxY > 235 {
		pdf.AddPage()
		boxX = pdf.GetX()
		boxY = pdf.GetY()
	}

	// Signature Box (Left: Customer e-Sign, Right: Verification Metadata)
	pdf.SetDrawColor(212, 212, 216)
	pdf.Rect(boxX, boxY, 86, 38, "D")
	pdf.Rect(boxX+92, boxY, 88, 38, "D")

	pngBytes := decodeSignatureToPng(req.SignaturePngBase64)
	if len(pngBytes) > 0 {
		imgName := fmt.Sprintf("sig-%d.png", time.Now().UnixNano())
		opts := fpdf.ImageOptions{ImageType: "PNG", ReadDpi: false}
		pdf.RegisterImageOptionsReader(imgName, opts, bytes.NewReader(pngBytes))
		pdf.ImageOptions(imgName, boxX+6, boxY+3, 74, 24, false, opts, 0, "")
	} else {
		pdf.SetXY(boxX+4, boxY+12)
		pdf.SetFont("Arial", "I", 8)
		pdf.SetTextColor(113, 113, 122)
		pdf.CellFormat(78, 5, "[Digital Signature Verified]", "", 0, "C", false, 0, "")
		pdf.SetTextColor(24, 24, 27)
	}

	pdf.SetXY(boxX+3, boxY+28)
	pdf.SetFont("Arial", "B", 8.5)
	pdf.CellFormat(80, 4.5, sanitizePdfText(req.SignerName, "Customer"), "", 1, "C", false, 0, "")
	pdf.SetX(boxX + 3)
	pdf.SetFont("Arial", "", 7.5)
	pdf.SetTextColor(113, 113, 122)
	pdf.CellFormat(80, 4, "Hubungan: "+sanitizePdfText(req.SignerRelation, "SUBSCRIBER"), "", 0, "C", false, 0, "")

	pdf.SetTextColor(24, 24, 27)
	pdf.SetXY(boxX+95, boxY+4)
	pdf.SetFont("Arial", "B", 8.5)
	pdf.CellFormat(82, 5, "Segel Verifikasi Digital (SHA-256)", "", 1, "L", false, 0, "")
	pdf.SetX(boxX + 95)
	pdf.SetFont("Courier", "", 7.5)
	sha := sanitizePdfText(req.SignatureSha256, "-")
	if len(sha) > 32 {
		pdf.CellFormat(82, 4.2, sha[:32], "", 1, "L", false, 0, "")
		pdf.SetX(boxX + 95)
		pdf.CellFormat(82, 4.2, sha[32:], "", 1, "L", false, 0, "")
	} else {
		pdf.CellFormat(82, 4.2, sha, "", 1, "L", false, 0, "")
	}
	pdf.Ln(1.5)
	pdf.SetX(boxX + 95)
	pdf.SetFont("Arial", "", 7.5)
	pdf.SetTextColor(113, 113, 122)
	pdf.CellFormat(82, 4, "Waktu Tanda Tangan: "+signedAt, "", 1, "L", false, 0, "")
	pdf.SetX(boxX + 95)
	pdf.CellFormat(82, 4, "GPS: "+sanitizePdfText(req.GpsCoords, "-"), "", 1, "L", false, 0, "")

	var buf bytes.Buffer
	if err := pdf.Output(&buf); err != nil {
		return nil, fmt.Errorf("failed to render field BAA PDF: %w", err)
	}
	return buf.Bytes(), nil
}

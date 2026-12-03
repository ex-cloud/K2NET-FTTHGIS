package exporter

import "testing"

func TestSanitizeExcelCellNeutralizesFormulas(t *testing.T) {
	cases := []struct {
		in   any
		want any
	}{
		{"=CMD|' /C calc'!A0", "'=CMD|' /C calc'!A0"},
		{"+SUM(A1:A2)", "'+SUM(A1:A2)"},
		{"-2+3", "'-2+3"},
		{"@SUM(1+1)", "'@SUM(1+1)"},
		{"Normal Customer Name", "Normal Customer Name"},
		{125000.0, 125000.0},
	}
	for _, tc := range cases {
		got := sanitizeExcelCell(tc.in)
		if got != tc.want {
			t.Errorf("sanitizeExcelCell(%v) = %v; want %v", tc.in, got, tc.want)
		}
	}
}

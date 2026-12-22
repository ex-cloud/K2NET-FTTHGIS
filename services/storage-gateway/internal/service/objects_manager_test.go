package service

import (
	"context"
	"strings"
	"testing"
	"time"
)

func TestValidateTenantObjectKey_EnforcesIsolationAndTraversalGuards(t *testing.T) {
	valid, err := ValidateTenantObjectKey("ops", "tenants/ops/documents/legal/pks-2026.pdf", false)
	if err != nil || valid != "tenants/ops/documents/legal/pks-2026.pdf" {
		t.Fatalf("expected valid tenant key, got key=%q err=%v", valid, err)
	}

	blockedCases := []struct {
		name string
		slug string
		key  string
	}{
		{"cross_tenant", "ops", "tenants/other-isp/documents/legal/secret.pdf"},
		{"prefix_collision", "ops", "tenants/ops-evil/documents/legal/secret.pdf"},
		{"dotdot_traversal", "ops", "tenants/ops/../../db-backups/dump.sql"},
		{"encoded_traversal", "ops", "tenants/ops/%2e%2e/other/file.pdf"},
		{"backslash_traversal", "ops", `tenants\ops\..\other\file.pdf`},
		{"null_byte", "ops", "tenants/ops/documents/a.pdf\x00.png"},
		{"keep_marker_protected", "ops", "tenants/ops/documents/legal/.keep"},
		{"outside_tenants_root", "ops", "db-backups/latest.sql.gz"},
	}

	for _, tc := range blockedCases {
		t.Run(tc.name, func(t *testing.T) {
			if got, err := ValidateTenantObjectKey(tc.slug, tc.key, false); err == nil {
				t.Fatalf("expected %s to be blocked, but got %q", tc.name, got)
			}
		})
	}
}

func TestValidateTenantUploadContent_BlocksDangerousTypes(t *testing.T) {
	if err := ValidateTenantUploadContent("payload.html", "text/html", []byte("<html></html>")); err == nil {
		t.Fatal("expected .html upload to be blocked")
	}
	if err := ValidateTenantUploadContent("run.sh", "application/x-sh", []byte("#!/bin/sh")); err == nil {
		t.Fatal("expected .sh upload to be blocked")
	}
	if err := ValidateTenantUploadContent("evil.svg", "image/svg+xml", []byte(`<svg onload="alert(1)"></svg>`)); err == nil {
		t.Fatal("expected active SVG upload to be blocked")
	}
	if err := ValidateTenantUploadContent("contract.pdf", "application/pdf", []byte("%PDF-1.7")); err != nil {
		t.Fatalf("expected valid PDF to be allowed, got: %v", err)
	}
	if err := ValidateTenantUploadContent("survey.gpkg", "application/octet-stream", []byte("SQLite format 3")); err != nil {
		t.Fatalf("expected valid GeoPackage to be allowed, got: %v", err)
	}
}

func TestBatchDeleteTenantObjects_RejectsOversizedAndCrossTenant(t *testing.T) {
	svc := &StorageService{localStore: true}

	tooMany := make([]string, MaxBatchDeleteKeys+1)
	for i := range tooMany {
		tooMany[i] = "tenants/ops/exports/f.csv"
	}
	if _, err := svc.BatchDeleteTenantObjects(context.Background(), "ops", tooMany); err == nil {
		t.Fatal("expected batch delete > 100 keys to fail")
	}

	if _, err := svc.BatchDeleteTenantObjects(context.Background(), "ops", []string{
		"tenants/ops/documents/legal/ok.pdf",
		"tenants/victim/documents/legal/steal.pdf",
	}); err == nil || !strings.Contains(err.Error(), "outside tenant vault") {
		t.Fatalf("expected cross-tenant key in batch to fail closed, got: %v", err)
	}

	deleted, err := svc.BatchDeleteTenantObjects(context.Background(), "ops", []string{
		"tenants/ops/documents/legal/a.pdf",
		"tenants/ops/documents/legal/a.pdf",
		"tenants/ops/documents/technical/b.pdf",
	})
	if err != nil {
		t.Fatalf("expected valid batch delete to succeed, got: %v", err)
	}
	if len(deleted) != 2 {
		t.Fatalf("expected deduplicated 2 deleted keys, got %d", len(deleted))
	}
}

func TestValidateTenantRelativeFolder_AndMoveObjectGuards(t *testing.T) {
	valid, err := ValidateTenantRelativeFolder("documents/legal/pks-2026")
	if err != nil || valid != "documents/legal/pks-2026" {
		t.Fatalf("expected valid custom subfolder, got %q err=%v", valid, err)
	}

	for _, bad := range []string{
		"",
		"../etc/passwd",
		"documents/legal/bad space",
		"documents/a/b/c/d/e/f/g",
		"db-backups/hack",
	} {
		if got, err := ValidateTenantRelativeFolder(bad); err == nil {
			t.Fatalf("expected folder %q to be rejected, got %q", bad, got)
		}
	}

	svc := &StorageService{localStore: true}
	dstKey, dstFolder, err := svc.MoveTenantObject(context.Background(), "ops", "tenants/ops/documents/legal/pks.pdf", "documents/compliance/2026")
	if err != nil {
		t.Fatalf("expected valid move to succeed, got: %v", err)
	}
	if dstKey != "tenants/ops/documents/compliance/2026/pks.pdf" || dstFolder != "documents/compliance/2026" {
		t.Fatalf("unexpected move result: key=%q folder=%q", dstKey, dstFolder)
	}

	if _, _, err := svc.MoveTenantObject(context.Background(), "ops", "tenants/victim/documents/legal/pks.pdf", "documents/legal"); err == nil {
		t.Fatal("expected cross-tenant move to fail")
	}

	// Protected system folders cannot be renamed or deleted
	if !IsProtectedSystemFolder("documents/legal") {
		t.Fatal("expected documents/legal to be protected")
	}
	if IsProtectedSystemFolder("documents/legal/pks-2026") {
		t.Fatal("expected custom subfolder documents/legal/pks-2026 to NOT be protected")
	}
	if _, _, err := svc.RenameTenantFolder(context.Background(), "ops", "documents/legal", "documents/legal-2"); err == nil {
		t.Fatal("expected error renaming protected system folder")
	}
	if _, err := svc.DeleteTenantFolder(context.Background(), "ops", "documents/legal"); err == nil {
		t.Fatal("expected error deleting protected system folder")
	}
	newFolder, _, err := svc.RenameTenantFolder(context.Background(), "ops", "documents/legal/pks-2026", "documents/legal/pks-2026-final")
	if err != nil || newFolder != "documents/legal/pks-2026-final" {
		t.Fatalf("expected custom rename success, got folder=%q err=%v", newFolder, err)
	}
	if _, err := svc.DeleteTenantFolder(context.Background(), "ops", "documents/legal/pks-2026-final"); err != nil {
		t.Fatalf("expected custom delete success, got err=%v", err)
	}
}

func TestTrashQuarantineIsolation_AndCollisionSafeRename(t *testing.T) {
	// Active object validator must reject .trash/ keys
	if _, err := ValidateTenantObjectKey("ops", "tenants/ops/.trash/12345678/secret.pdf", false); err == nil {
		t.Fatal("expected ValidateTenantObjectKey to reject quarantined .trash key")
	}

	// Trash validator accepts only tenants/<slug>/.trash/<id>/<filename>
	validTrash, err := ValidateTenantTrashKey("ops", "tenants/ops/.trash/12345678/contract.pdf")
	if err != nil || validTrash != "tenants/ops/.trash/12345678/contract.pdf" {
		t.Fatalf("expected valid trash key, got %q err=%v", validTrash, err)
	}
	for _, bad := range []string{
		"tenants/ops/documents/legal/contract.pdf",
		"tenants/other/.trash/12345678/contract.pdf",
		"tenants/ops/.trash/../../etc/passwd",
		"tenants/ops/.trash/only-one-segment",
	} {
		if got, err := ValidateTenantTrashKey("ops", bad); err == nil {
			t.Fatalf("expected trash key %q to be rejected, got %q", bad, got)
		}
	}

	svc := &StorageService{localStore: true}
	moved, err := svc.MoveTenantObjectToTrash(context.Background(), "ops", "tenants/ops/documents/legal/pks.pdf", "abcd1234efgh5678")
	if err != nil {
		t.Fatalf("expected move to trash success, got %v", err)
	}
	if moved.TrashKey != "tenants/ops/.trash/abcd1234efgh5678/pks.pdf" {
		t.Fatalf("unexpected trash key: %q", moved.TrashKey)
	}

	restored, err := svc.RestoreTenantObjectFromTrash(context.Background(), "ops", moved.TrashKey, "documents/legal", "pks.pdf", "")
	if err != nil || restored.RestoredKey != "tenants/ops/documents/legal/pks.pdf" {
		t.Fatalf("expected restore success, got %+v err=%v", restored, err)
	}

	purged, err := svc.PurgeTenantTrashObject(context.Background(), "ops", moved.TrashKey)
	if err != nil || purged != moved.TrashKey {
		t.Fatalf("expected purge success, got %q err=%v", purged, err)
	}

	fixedTime := time.Date(2026, 12, 22, 9, 30, 15, 0, time.UTC)
	renamed := BuildCollisionSafeFilename("MoU-2026.pdf", fixedTime)
	if renamed != "MoU-2026 (restored-20261222-093015).pdf" {
		t.Fatalf("unexpected collision-safe filename: %q", renamed)
	}
}

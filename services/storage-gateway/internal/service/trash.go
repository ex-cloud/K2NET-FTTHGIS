package service

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"net/url"
	"path"
	"path/filepath"
	"regexp"
	"strings"
	"time"

	"gateways/shared/logger"
	"github.com/aws/aws-sdk-go/aws"
	"github.com/aws/aws-sdk-go/service/s3"
	"go.uber.org/zap"
)

const TrashPrefixSegment = ".trash"

var validTrashIDRe = regexp.MustCompile(`^[a-zA-Z0-9_-]{8,64}$`)

type MoveToTrashResult struct {
	OriginalKey    string `json:"original_key"`
	TrashKey       string `json:"trash_key"`
	FileName       string `json:"file_name"`
	OriginalFolder string `json:"original_folder"`
	SizeBytes      int64  `json:"size_bytes"`
	ContentType    string `json:"content_type"`
	Sha256Checksum string `json:"sha256_checksum"`
}

type RestoreFromTrashResult struct {
	TrashKey       string `json:"trash_key"`
	RestoredKey    string `json:"restored_key"`
	RestoredFolder string `json:"restored_folder"`
	FileName       string `json:"file_name"`
	Sha256Checksum string `json:"sha256_checksum"`
	Sha256Verified bool   `json:"sha256_verified"`
	Renamed        bool   `json:"renamed"`
}

// ValidateTenantTrashKey enforces strict isolation strictly under tenants/<slug>/.trash/<trashId>/...
func ValidateTenantTrashKey(tenantSlug string, rawKey string) (string, error) {
	cleanSlug := strings.ToLower(strings.TrimSpace(tenantSlug))
	if cleanSlug == "" || strings.ContainsAny(cleanSlug, "/\\.\x00 ") {
		return "", errors.New("invalid tenant slug")
	}
	if strings.ContainsRune(rawKey, '\x00') {
		return "", errors.New("invalid trash key: null byte not permitted")
	}

	unescaped, err := url.QueryUnescape(rawKey)
	if err != nil {
		unescaped = rawKey
	}
	lower := strings.ToLower(unescaped)
	if strings.Contains(lower, "..") || strings.Contains(lower, "%2e") ||
		strings.Contains(lower, "\\") || strings.Contains(lower, "//") {
		return "", errors.New("invalid trash key: traversal characters not permitted")
	}
	for _, r := range unescaped {
		if r < 32 || r == 127 {
			return "", errors.New("invalid trash key: control characters not permitted")
		}
	}

	cleaned := strings.TrimPrefix(path.Clean("/"+unescaped), "/")
	expectedPrefix := fmt.Sprintf("tenants/%s/%s/", cleanSlug, TrashPrefixSegment)
	if !strings.HasPrefix(cleaned, expectedPrefix) {
		return "", fmt.Errorf("access denied: key outside tenant trash quarantine (%s)", expectedPrefix)
	}
	rel := strings.TrimPrefix(cleaned, expectedPrefix)
	if !strings.Contains(rel, "/") || strings.HasSuffix(cleaned, "/") {
		return "", errors.New("invalid trash key: missing quarantine object filename")
	}
	return cleaned, nil
}

// BuildCollisionSafeFilename appends a timestamp suffix before the file extension when destination exists.
func BuildCollisionSafeFilename(fileName string, now time.Time) string {
	ext := filepath.Ext(fileName)
	base := strings.TrimSuffix(fileName, ext)
	if base == "" {
		base = "restored"
	}
	suffix := now.UTC().Format("20060102-150405")
	return fmt.Sprintf("%s (restored-%s)%s", base, suffix, ext)
}

func (s *StorageService) computeObjectSha256AndMeta(ctx context.Context, key string) (string, int64, string, error) {
	out, err := s.s3Client.GetObjectWithContext(ctx, &s3.GetObjectInput{
		Bucket: aws.String(TenantAssetsBucket),
		Key:    aws.String(key),
	})
	if err != nil {
		return "", 0, "", err
	}
	defer out.Body.Close()

	hasher := sha256.New()
	written, err := io.Copy(hasher, out.Body)
	if err != nil {
		return "", 0, "", err
	}
	ct := aws.StringValue(out.ContentType)
	if ct == "" {
		ct = "application/octet-stream"
	}
	return hex.EncodeToString(hasher.Sum(nil)), written, ct, nil
}

func (s *StorageService) objectExists(ctx context.Context, key string) bool {
	_, err := s.s3Client.HeadObjectWithContext(ctx, &s3.HeadObjectInput{
		Bucket: aws.String(TenantAssetsBucket),
		Key:    aws.String(key),
	})
	return err == nil
}

// MoveTenantObjectToTrash computes real SHA-256, copies the object into tenants/<slug>/.trash/<trashId>/<fileName>,
// and removes the active key only after the quarantine copy succeeds.
func (s *StorageService) MoveTenantObjectToTrash(
	ctx context.Context,
	tenantSlug string,
	rawSourceKey string,
	trashID string,
) (*MoveToTrashResult, error) {
	cleanSlug := strings.ToLower(strings.TrimSpace(tenantSlug))
	cleanSourceKey, err := ValidateTenantObjectKey(cleanSlug, rawSourceKey, false)
	if err != nil {
		return nil, err
	}
	cleanTrashID := strings.TrimSpace(trashID)
	if !validTrashIDRe.MatchString(cleanTrashID) {
		return nil, errors.New("invalid trash_id: must be 8-64 alphanumeric/hyphen characters")
	}

	origFolder, fileName := extractTenantRelativeParts(cleanSlug, cleanSourceKey)
	if fileName == "" {
		return nil, errors.New("invalid source object filename")
	}
	trashKey := fmt.Sprintf("tenants/%s/%s/%s/%s", cleanSlug, TrashPrefixSegment, cleanTrashID, fileName)

	if s.localStore {
		return &MoveToTrashResult{
			OriginalKey:    cleanSourceKey,
			TrashKey:       trashKey,
			FileName:       fileName,
			OriginalFolder: origFolder,
			SizeBytes:      0,
			ContentType:    inferContentTypeFromExt(fileName),
			Sha256Checksum: "",
		}, nil
	}

	checksum, sizeBytes, ct, err := s.computeObjectSha256AndMeta(ctx, cleanSourceKey)
	if err != nil {
		logger.Error(ctx, "Failed reading object for SHA-256 before trash move", zap.String("key", cleanSourceKey), zap.Error(err))
		return nil, err
	}
	if ct == "application/octet-stream" {
		ct = inferContentTypeFromExt(fileName)
	}

	copySource := url.PathEscape(TenantAssetsBucket + "/" + cleanSourceKey)
	_, err = s.s3Client.CopyObjectWithContext(ctx, &s3.CopyObjectInput{
		Bucket:     aws.String(TenantAssetsBucket),
		CopySource: aws.String(copySource),
		Key:        aws.String(trashKey),
	})
	if err != nil {
		logger.Error(ctx, "Failed copying object to trash quarantine", zap.String("src", cleanSourceKey), zap.String("dst", trashKey), zap.Error(err))
		return nil, err
	}

	_, err = s.s3Client.DeleteObjectWithContext(ctx, &s3.DeleteObjectInput{
		Bucket: aws.String(TenantAssetsBucket),
		Key:    aws.String(cleanSourceKey),
	})
	if err != nil {
		logger.Warn(ctx, "Copied object to trash but deleting original key failed", zap.String("src", cleanSourceKey), zap.Error(err))
	}

	return &MoveToTrashResult{
		OriginalKey:    cleanSourceKey,
		TrashKey:       trashKey,
		FileName:       fileName,
		OriginalFolder: origFolder,
		SizeBytes:      sizeBytes,
		ContentType:    ct,
		Sha256Checksum: checksum,
	}, nil
}

// RestoreTenantObjectFromTrash verifies SHA-256 integrity of a quarantined object, checks for filename collisions
// in targetFolder (auto-renaming safely if occupied), copies back to active vault, and removes the trash object.
func (s *StorageService) RestoreTenantObjectFromTrash(
	ctx context.Context,
	tenantSlug string,
	rawTrashKey string,
	rawTargetFolder string,
	preferredFileName string,
	expectedSha256 string,
) (*RestoreFromTrashResult, error) {
	cleanSlug := strings.ToLower(strings.TrimSpace(tenantSlug))
	cleanTrashKey, err := ValidateTenantTrashKey(cleanSlug, rawTrashKey)
	if err != nil {
		return nil, err
	}
	cleanFolder, err := ValidateTenantRelativeFolder(rawTargetFolder)
	if err != nil {
		return nil, err
	}

	_, fallbackName := extractTenantRelativeParts(cleanSlug, cleanTrashKey)
	fileName := strings.TrimSpace(preferredFileName)
	if fileName == "" || strings.ContainsAny(fileName, "/\\\x00") || strings.Contains(fileName, "..") {
		fileName = fallbackName
	}
	if fileName == "" {
		return nil, errors.New("cannot determine restored filename")
	}

	destKey := fmt.Sprintf("tenants/%s/%s/%s", cleanSlug, cleanFolder, fileName)
	if s.localStore {
		return &RestoreFromTrashResult{
			TrashKey:       cleanTrashKey,
			RestoredKey:    destKey,
			RestoredFolder: cleanFolder,
			FileName:       fileName,
			Sha256Checksum: strings.TrimSpace(expectedSha256),
			Sha256Verified: true,
			Renamed:        false,
		}, nil
	}

	actualSha256, _, _, err := s.computeObjectSha256AndMeta(ctx, cleanTrashKey)
	if err != nil {
		logger.Error(ctx, "Failed reading quarantined object for SHA-256 verification", zap.String("trash_key", cleanTrashKey), zap.Error(err))
		return nil, err
	}
	exp := strings.ToLower(strings.TrimSpace(expectedSha256))
	if exp != "" && !strings.EqualFold(actualSha256, exp) {
		return nil, fmt.Errorf("integrity mismatch: expected SHA-256 %s but found %s", exp, actualSha256)
	}

	renamed := false
	if s.objectExists(ctx, destKey) {
		fileName = BuildCollisionSafeFilename(fileName, time.Now())
		destKey = fmt.Sprintf("tenants/%s/%s/%s", cleanSlug, cleanFolder, fileName)
		renamed = true
	}

	// Ensure destination folder exists cleanly
	_, _ = s.CreateTenantFolder(ctx, cleanSlug, cleanFolder)

	copySource := url.PathEscape(TenantAssetsBucket + "/" + cleanTrashKey)
	_, err = s.s3Client.CopyObjectWithContext(ctx, &s3.CopyObjectInput{
		Bucket:     aws.String(TenantAssetsBucket),
		CopySource: aws.String(copySource),
		Key:        aws.String(destKey),
	})
	if err != nil {
		logger.Error(ctx, "Failed restoring quarantined object to active vault", zap.String("trash_key", cleanTrashKey), zap.String("dst", destKey), zap.Error(err))
		return nil, err
	}

	_, err = s.s3Client.DeleteObjectWithContext(ctx, &s3.DeleteObjectInput{
		Bucket: aws.String(TenantAssetsBucket),
		Key:    aws.String(cleanTrashKey),
	})
	if err != nil {
		logger.Warn(ctx, "Restored object succeeded but deleting quarantine copy failed", zap.String("trash_key", cleanTrashKey), zap.Error(err))
	}

	return &RestoreFromTrashResult{
		TrashKey:       cleanTrashKey,
		RestoredKey:    destKey,
		RestoredFolder: cleanFolder,
		FileName:       fileName,
		Sha256Checksum: actualSha256,
		Sha256Verified: true,
		Renamed:        renamed,
	}, nil
}

// PurgeTenantTrashObject permanently deletes a single validated object inside tenants/<slug>/.trash/.
func (s *StorageService) PurgeTenantTrashObject(ctx context.Context, tenantSlug string, rawTrashKey string) (string, error) {
	cleanSlug := strings.ToLower(strings.TrimSpace(tenantSlug))
	cleanTrashKey, err := ValidateTenantTrashKey(cleanSlug, rawTrashKey)
	if err != nil {
		return "", err
	}
	if s.localStore {
		return cleanTrashKey, nil
	}

	_, err = s.s3Client.DeleteObjectWithContext(ctx, &s3.DeleteObjectInput{
		Bucket: aws.String(TenantAssetsBucket),
		Key:    aws.String(cleanTrashKey),
	})
	if err != nil {
		logger.Error(ctx, "Failed permanently purging trash object", zap.String("trash_key", cleanTrashKey), zap.Error(err))
		return "", err
	}
	return cleanTrashKey, nil
}

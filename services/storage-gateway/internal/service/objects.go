package service

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/url"
	"path"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"time"

	"gateways/shared/logger"
	"github.com/aws/aws-sdk-go/aws"
	"github.com/aws/aws-sdk-go/service/s3"
	"go.uber.org/zap"
)

const (
	TenantAssetsBucket       = "tenant-assets"
	MaxBatchDeleteKeys       = 100
	DefaultListObjectsLimit  = 500
	MaxListObjectsLimit      = 2000
	MaxFolderDepth           = 6
)

var (
	validFolderSegmentRe = regexp.MustCompile(`^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$`)
	allowedFolderRoots   = []string{
		"documents",
		"cad-annotations",
		"network/assets",
		"tasks/attachments",
		"exports",
		"users/avatars",
		"branding",
	}
)

var blockedTenantExts = map[string]bool{
	".html": true, ".htm": true, ".xhtml": true, ".shtml": true,
	".js": true, ".mjs": true, ".cjs": true,
	".php": true, ".jsp": true, ".asp": true, ".aspx": true,
	".exe": true, ".dll": true, ".sh": true, ".bat": true, ".ps1": true, ".cmd": true,
}

type TenantObjectItem struct {
	Key          string `json:"key"`
	FileName     string `json:"file_name"`
	Folder       string `json:"folder"`
	SizeBytes    int64  `json:"size_bytes"`
	LastModified string `json:"last_modified"`
	ETag         string `json:"etag"`
	ContentType  string `json:"content_type"`
}

// ValidateTenantObjectKey enforces strict path traversal protection and
// tenant prefix isolation (tenants/<slug>/...) for tenant-assets operations.
func ValidateTenantObjectKey(tenantSlug string, rawKey string, allowKeepMarker bool) (string, error) {
	cleanSlug := strings.ToLower(strings.TrimSpace(tenantSlug))
	if cleanSlug == "" || strings.ContainsAny(cleanSlug, "/\\.\x00 ") {
		return "", errors.New("invalid tenant slug")
	}
	if strings.ContainsRune(rawKey, '\x00') {
		return "", errors.New("invalid key: null byte not permitted")
	}

	unescaped, err := url.QueryUnescape(rawKey)
	if err != nil {
		unescaped = rawKey
	}
	lower := strings.ToLower(unescaped)
	if strings.Contains(lower, "..") || strings.Contains(lower, "%2e") ||
		strings.Contains(lower, "\\") || strings.Contains(lower, "//") {
		return "", errors.New("invalid key: directory traversal characters not permitted")
	}
	for _, r := range unescaped {
		if r < 32 || r == 127 {
			return "", errors.New("invalid key: control characters not permitted")
		}
	}

	cleaned := strings.TrimPrefix(path.Clean("/"+unescaped), "/")
	if cleaned == "" || cleaned == "." {
		return "", errors.New("invalid empty key")
	}

	expectedPrefix := "tenants/" + cleanSlug + "/"
	if !strings.HasPrefix(cleaned, expectedPrefix) {
		return "", fmt.Errorf("access denied: key outside tenant vault prefix (%s)", expectedPrefix)
	}
	if strings.HasPrefix(cleaned, expectedPrefix+TrashPrefixSegment+"/") || cleaned == expectedPrefix+TrashPrefixSegment {
		return "", errors.New("access denied: quarantined .trash objects must be managed through recycle bin API")
	}
	if !allowKeepMarker && (strings.HasSuffix(cleaned, "/.keep") || cleaned == expectedPrefix+".keep") {
		return "", errors.New("cannot delete protected vault folder marker (.keep)")
	}
	return cleaned, nil
}

// ValidateTenantUploadContent blocks executable/script/HTML uploads into tenant-assets.
func ValidateTenantUploadContent(safeFilename string, mimeType string, rawBytes []byte) error {
	ext := strings.ToLower(filepath.Ext(safeFilename))
	if blockedTenantExts[ext] {
		return fmt.Errorf("file extension %q is not permitted in tenant vault", ext)
	}
	lowerMime := strings.ToLower(strings.TrimSpace(mimeType))
	if strings.Contains(lowerMime, "text/html") ||
		strings.Contains(lowerMime, "application/xhtml") ||
		strings.Contains(lowerMime, "javascript") ||
		strings.Contains(lowerMime, "x-sh") ||
		strings.Contains(lowerMime, "x-msdownload") {
		return fmt.Errorf("MIME type %q is not permitted in tenant vault", mimeType)
	}
	if ext == ".svg" || strings.Contains(lowerMime, "image/svg") {
		if svgActiveContentRe.Match(rawBytes) {
			return errors.New("SVG contains prohibited active script/event content")
		}
	}
	return nil
}

func extractTenantRelativeParts(tenantSlug string, key string) (folder string, fileName string) {
	prefix := "tenants/" + strings.ToLower(strings.TrimSpace(tenantSlug)) + "/"
	rel := strings.TrimPrefix(key, prefix)
	lastSlash := strings.LastIndex(rel, "/")
	if lastSlash < 0 {
		return "", rel
	}
	return rel[:lastSlash], rel[lastSlash+1:]
}

func inferContentTypeFromExt(fileName string) string {
	switch strings.ToLower(filepath.Ext(fileName)) {
	case ".pdf":
		return "application/pdf"
	case ".png":
		return "image/png"
	case ".jpg", ".jpeg":
		return "image/jpeg"
	case ".webp":
		return "image/webp"
	case ".gif":
		return "image/gif"
	case ".csv":
		return "text/csv"
	case ".txt":
		return "text/plain"
	case ".md":
		return "text/markdown"
	case ".json", ".geojson":
		return "application/json"
	case ".kml":
		return "application/vnd.google-earth.kml+xml"
	case ".kmz":
		return "application/vnd.google-earth.kmz"
	case ".gpkg":
		return "application/geopackage+sqlite3"
	case ".zip":
		return "application/zip"
	case ".doc":
		return "application/msword"
	case ".docx":
		return "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
	case ".xls":
		return "application/vnd.ms-excel"
	case ".xlsx":
		return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
	default:
		return "application/octet-stream"
	}
}

// ListTenantObjects lists non-.keep objects under tenants/<slug>/ in tenant-assets.
func (s *StorageService) ListTenantObjects(ctx context.Context, tenantSlug string, folderFilter string, search string, limit int) ([]TenantObjectItem, error) {
	cleanSlug := strings.ToLower(strings.TrimSpace(tenantSlug))
	if cleanSlug == "" {
		return nil, errors.New("tenant slug cannot be empty")
	}
	if limit <= 0 {
		limit = DefaultListObjectsLimit
	}
	if limit > MaxListObjectsLimit {
		limit = MaxListObjectsLimit
	}

	prefix := fmt.Sprintf("tenants/%s/", cleanSlug)
	cleanFolder := strings.Trim(strings.TrimSpace(folderFilter), "/")
	if cleanFolder != "" {
		if strings.Contains(cleanFolder, "..") || strings.Contains(cleanFolder, "\\") {
			return nil, errors.New("invalid folder filter")
		}
		prefix = prefix + cleanFolder + "/"
	}

	if s.localStore {
		return []TenantObjectItem{}, nil
	}

	items := make([]TenantObjectItem, 0, 64)
	searchLower := strings.ToLower(strings.TrimSpace(search))

	err := s.s3Client.ListObjectsPagesWithContext(ctx, &s3.ListObjectsInput{
		Bucket: aws.String(TenantAssetsBucket),
		Prefix: aws.String(prefix),
	}, func(page *s3.ListObjectsOutput, lastPage bool) bool {
		for _, obj := range page.Contents {
			key := aws.StringValue(obj.Key)
			if key == "" || strings.HasSuffix(key, "/.keep") || strings.HasSuffix(key, "/") {
				continue
			}
			if strings.HasPrefix(key, fmt.Sprintf("tenants/%s/%s/", cleanSlug, TrashPrefixSegment)) {
				continue
			}
			folder, fileName := extractTenantRelativeParts(cleanSlug, key)
			if searchLower != "" &&
				!strings.Contains(strings.ToLower(fileName), searchLower) &&
				!strings.Contains(strings.ToLower(folder), searchLower) {
				continue
			}
			lastMod := ""
			if obj.LastModified != nil {
				lastMod = obj.LastModified.UTC().Format(time.RFC3339)
			}
			items = append(items, TenantObjectItem{
				Key:          key,
				FileName:     fileName,
				Folder:       folder,
				SizeBytes:    aws.Int64Value(obj.Size),
				LastModified: lastMod,
				ETag:         strings.Trim(aws.StringValue(obj.ETag), "\""),
				ContentType:  inferContentTypeFromExt(fileName),
			})
		}
		return true
	})
	if err != nil {
		return nil, err
	}

	// Sort newest first
	sort.Slice(items, func(i, j int) bool {
		return items[i].LastModified > items[j].LastModified
	})
	if len(items) > limit {
		items = items[:limit]
	}
	return items, nil
}

// GetTenantObjectStream returns an S3 stream for a validated tenant object in tenant-assets.
func (s *StorageService) GetTenantObjectStream(ctx context.Context, tenantSlug string, rawKey string) (io.ReadCloser, string, int64, string, error) {
	cleanKey, err := ValidateTenantObjectKey(tenantSlug, rawKey, false)
	if err != nil {
		return nil, "", 0, "", err
	}
	if s.localStore {
		return nil, "", 0, "", errors.New("S3 storage is not configured")
	}

	out, err := s.s3Client.GetObjectWithContext(ctx, &s3.GetObjectInput{
		Bucket: aws.String(TenantAssetsBucket),
		Key:    aws.String(cleanKey),
	})
	if err != nil {
		return nil, "", 0, "", err
	}

	_, fileName := extractTenantRelativeParts(tenantSlug, cleanKey)
	ct := aws.StringValue(out.ContentType)
	if ct == "" || ct == "application/octet-stream" {
		ct = inferContentTypeFromExt(fileName)
	}
	return out.Body, ct, aws.Int64Value(out.ContentLength), fileName, nil
}

// DeleteTenantObject removes a single validated object under tenants/<slug>/.
func (s *StorageService) DeleteTenantObject(ctx context.Context, tenantSlug string, rawKey string) (string, error) {
	cleanKey, err := ValidateTenantObjectKey(tenantSlug, rawKey, false)
	if err != nil {
		return "", err
	}
	if s.localStore {
		return cleanKey, nil
	}

	_, err = s.s3Client.DeleteObjectWithContext(ctx, &s3.DeleteObjectInput{
		Bucket: aws.String(TenantAssetsBucket),
		Key:    aws.String(cleanKey),
	})
	if err != nil {
		logger.Error(ctx, "Failed to delete tenant object", zap.String("key", cleanKey), zap.Error(err))
		return "", err
	}
	return cleanKey, nil
}

// BatchDeleteTenantObjects validates every key against tenant isolation before deleting up to 100 objects.
func (s *StorageService) BatchDeleteTenantObjects(ctx context.Context, tenantSlug string, rawKeys []string) ([]string, error) {
	if len(rawKeys) == 0 {
		return []string{}, nil
	}
	if len(rawKeys) > MaxBatchDeleteKeys {
		return nil, fmt.Errorf("batch delete exceeds maximum limit of %d objects", MaxBatchDeleteKeys)
	}

	cleanKeys := make([]string, 0, len(rawKeys))
	seen := make(map[string]bool, len(rawKeys))
	for _, rk := range rawKeys {
		ck, err := ValidateTenantObjectKey(tenantSlug, rk, false)
		if err != nil {
			return nil, err
		}
		if !seen[ck] {
			seen[ck] = true
			cleanKeys = append(cleanKeys, ck)
		}
	}

	if s.localStore {
		return cleanKeys, nil
	}

	identifiers := make([]*s3.ObjectIdentifier, 0, len(cleanKeys))
	for _, ck := range cleanKeys {
		identifiers = append(identifiers, &s3.ObjectIdentifier{Key: aws.String(ck)})
	}

	_, err := s.s3Client.DeleteObjectsWithContext(ctx, &s3.DeleteObjectsInput{
		Bucket: aws.String(TenantAssetsBucket),
		Delete: &s3.Delete{
			Objects: identifiers,
			Quiet:   aws.Bool(true),
		},
	})
	if err != nil {
		logger.Error(ctx, "Failed to batch delete tenant objects", zap.String("tenant", tenantSlug), zap.Error(err))
		return nil, err
	}
	logger.Info(ctx, "Batch deleted tenant objects", zap.String("tenant", tenantSlug), zap.Int("count", len(cleanKeys)))
	return cleanKeys, nil
}

// ValidateTenantRelativeFolder validates a subfolder path relative to tenants/<slug>/.
func ValidateTenantRelativeFolder(rawFolder string) (string, error) {
	trimmed := strings.TrimSpace(rawFolder)
	if trimmed == "" {
		return "", errors.New("folder path cannot be empty")
	}
	if strings.ContainsRune(trimmed, '\x00') || strings.Contains(trimmed, "\\") || strings.Contains(trimmed, "..") {
		return "", errors.New("invalid folder path: traversal or control characters not permitted")
	}
	trimmed = strings.Trim(trimmed, "/")
	if trimmed == "" || len(trimmed) > 180 {
		return "", errors.New("invalid folder path length")
	}

	segments := strings.Split(trimmed, "/")
	if len(segments) > MaxFolderDepth {
		return "", fmt.Errorf("folder nesting exceeds maximum depth of %d", MaxFolderDepth)
	}
	for _, seg := range segments {
		if !validFolderSegmentRe.MatchString(seg) {
			return "", fmt.Errorf("invalid folder segment %q: only alphanumeric, '.', '_', '-' allowed", seg)
		}
	}

	cleaned := strings.Join(segments, "/")
	lower := strings.ToLower(cleaned)
	allowed := false
	for _, root := range allowedFolderRoots {
		if lower == root || strings.HasPrefix(lower, root+"/") {
			allowed = true
			break
		}
	}
	if !allowed {
		return "", fmt.Errorf("folder %q must be inside a canonical vault root (documents, network/assets, tasks/attachments, exports, cad-annotations)", cleaned)
	}
	return cleaned, nil
}

// ListTenantFolders returns sorted unique relative folder paths inside tenants/<slug>/ (including empty .keep folders).
func (s *StorageService) ListTenantFolders(ctx context.Context, tenantSlug string) ([]string, error) {
	cleanSlug := strings.ToLower(strings.TrimSpace(tenantSlug))
	if cleanSlug == "" {
		return nil, errors.New("tenant slug cannot be empty")
	}
	folderSet := map[string]bool{
		"documents/legal":      true,
		"documents/technical":  true,
		"documents/compliance": true,
		"documents/billing":    true,
		"cad-annotations":      true,
		"network/assets":       true,
		"tasks/attachments":    true,
		"exports":              true,
	}

	if !s.localStore {
		prefix := fmt.Sprintf("tenants/%s/", cleanSlug)
		err := s.s3Client.ListObjectsPagesWithContext(ctx, &s3.ListObjectsInput{
			Bucket: aws.String(TenantAssetsBucket),
			Prefix: aws.String(prefix),
		}, func(page *s3.ListObjectsOutput, lastPage bool) bool {
			for _, obj := range page.Contents {
				key := aws.StringValue(obj.Key)
				if key == "" {
					continue
				}
				if strings.HasPrefix(key, fmt.Sprintf("tenants/%s/%s/", cleanSlug, TrashPrefixSegment)) {
					continue
				}
				folder, _ := extractTenantRelativeParts(cleanSlug, key)
				if folder != "" {
					folderSet[folder] = true
				}
			}
			return true
		})
		if err != nil {
			return nil, err
		}
	}

	out := make([]string, 0, len(folderSet))
	for f := range folderSet {
		out = append(out, f)
	}
	sort.Strings(out)
	return out, nil
}

// CreateTenantFolder creates a 0-byte .keep marker for a validated subfolder under tenants/<slug>/.
func (s *StorageService) CreateTenantFolder(ctx context.Context, tenantSlug string, rawFolder string) (string, error) {
	cleanSlug := strings.ToLower(strings.TrimSpace(tenantSlug))
	if cleanSlug == "" {
		return "", errors.New("tenant slug cannot be empty")
	}
	cleanFolder, err := ValidateTenantRelativeFolder(rawFolder)
	if err != nil {
		return "", err
	}
	keepKey := fmt.Sprintf("tenants/%s/%s/.keep", cleanSlug, cleanFolder)
	if s.localStore {
		return cleanFolder, nil
	}

	_, err = s.s3Client.PutObjectWithContext(ctx, &s3.PutObjectInput{
		Bucket:        aws.String(TenantAssetsBucket),
		Key:           aws.String(keepKey),
		Body:          strings.NewReader(""),
		ContentLength: aws.Int64(0),
		ContentType:   aws.String("application/x-directory"),
	})
	if err != nil {
		logger.Error(ctx, "Failed to create tenant subfolder marker", zap.String("key", keepKey), zap.Error(err))
		return "", err
	}
	return cleanFolder, nil
}

// MoveTenantObject atomically copies an object to a new folder within the same tenant vault and removes the old key.
func (s *StorageService) MoveTenantObject(ctx context.Context, tenantSlug string, rawSourceKey string, rawTargetFolder string) (string, string, error) {
	cleanSlug := strings.ToLower(strings.TrimSpace(tenantSlug))
	cleanSourceKey, err := ValidateTenantObjectKey(cleanSlug, rawSourceKey, false)
	if err != nil {
		return "", "", err
	}
	cleanTargetFolder, err := ValidateTenantRelativeFolder(rawTargetFolder)
	if err != nil {
		return "", "", err
	}

	_, fileName := extractTenantRelativeParts(cleanSlug, cleanSourceKey)
	if fileName == "" {
		return "", "", errors.New("invalid source object filename")
	}

	destKey := fmt.Sprintf("tenants/%s/%s/%s", cleanSlug, cleanTargetFolder, fileName)
	if destKey == cleanSourceKey {
		return destKey, cleanTargetFolder, nil
	}
	if s.localStore {
		return destKey, cleanTargetFolder, nil
	}

	// Copy first; only delete source if copy succeeded cleanly (zero data loss)
	copySource := url.PathEscape(TenantAssetsBucket + "/" + cleanSourceKey)
	_, err = s.s3Client.CopyObjectWithContext(ctx, &s3.CopyObjectInput{
		Bucket:     aws.String(TenantAssetsBucket),
		CopySource: aws.String(copySource),
		Key:        aws.String(destKey),
	})
	if err != nil {
		logger.Error(ctx, "Failed copying object during move", zap.String("src", cleanSourceKey), zap.String("dst", destKey), zap.Error(err))
		return "", "", err
	}

	_, err = s.s3Client.DeleteObjectWithContext(ctx, &s3.DeleteObjectInput{
		Bucket: aws.String(TenantAssetsBucket),
		Key:    aws.String(cleanSourceKey),
	})
	if err != nil {
		logger.Warn(ctx, "Object copied to destination but deleting old source key failed", zap.String("src", cleanSourceKey), zap.String("dst", destKey), zap.Error(err))
		return destKey, cleanTargetFolder, nil
	}
	return destKey, cleanTargetFolder, nil
}

var protectedSystemFolders = map[string]bool{
	"documents":            true,
	"documents/legal":      true,
	"documents/technical":  true,
	"documents/compliance": true,
	"documents/billing":    true,
	"cad-annotations":      true,
	"network/assets":       true,
	"tasks/attachments":    true,
	"exports":              true,
	"branding":             true,
	"users/avatars":        true,
}

// IsProtectedSystemFolder returns true if a relative vault folder is a canonical system root.
func IsProtectedSystemFolder(rawFolder string) bool {
	cleaned := strings.ToLower(strings.Trim(strings.TrimSpace(rawFolder), "/"))
	return protectedSystemFolders[cleaned]
}

// FolderMigrationEntry maps an old S3 object key to its new key after folder rename.
type FolderMigrationEntry struct {
	OldKey string `json:"old_key"`
	NewKey string `json:"new_key"`
}

// RenameTenantFolder renames a custom subfolder by copying all objects under oldFolder to newFolder and deleting old keys.
func (s *StorageService) RenameTenantFolder(ctx context.Context, tenantSlug string, rawOldFolder string, rawNewFolder string) (string, []FolderMigrationEntry, error) {
	cleanSlug := strings.ToLower(strings.TrimSpace(tenantSlug))
	if cleanSlug == "" {
		return "", nil, errors.New("tenant slug cannot be empty")
	}
	oldFolder, err := ValidateTenantRelativeFolder(rawOldFolder)
	if err != nil {
		return "", nil, err
	}
	newFolder, err := ValidateTenantRelativeFolder(rawNewFolder)
	if err != nil {
		return "", nil, err
	}
	if IsProtectedSystemFolder(oldFolder) {
		return "", nil, errors.New("protected system folder cannot be renamed")
	}
	if strings.EqualFold(oldFolder, newFolder) {
		return newFolder, []FolderMigrationEntry{}, nil
	}
	if strings.HasPrefix(strings.ToLower(newFolder)+"/", strings.ToLower(oldFolder)+"/") {
		return "", nil, errors.New("cannot move or rename a folder into itself")
	}

	if s.localStore {
		return newFolder, []FolderMigrationEntry{}, nil
	}

	oldPrefix := fmt.Sprintf("tenants/%s/%s/", cleanSlug, oldFolder)
	newPrefix := fmt.Sprintf("tenants/%s/%s/", cleanSlug, newFolder)

	var keys []string
	err = s.s3Client.ListObjectsPagesWithContext(ctx, &s3.ListObjectsInput{
		Bucket: aws.String(TenantAssetsBucket),
		Prefix: aws.String(oldPrefix),
	}, func(page *s3.ListObjectsOutput, lastPage bool) bool {
		for _, obj := range page.Contents {
			if k := aws.StringValue(obj.Key); k != "" {
				keys = append(keys, k)
			}
		}
		return true
	})
	if err != nil {
		return "", nil, err
	}

	migrations := make([]FolderMigrationEntry, 0, len(keys))
	toDelete := make([]*s3.ObjectIdentifier, 0, len(keys))
	for _, oldKey := range keys {
		suffix := strings.TrimPrefix(oldKey, oldPrefix)
		destKey := newPrefix + suffix
		copySource := url.PathEscape(fmt.Sprintf("%s/%s", TenantAssetsBucket, oldKey))
		_, copyErr := s.s3Client.CopyObjectWithContext(ctx, &s3.CopyObjectInput{
			Bucket:     aws.String(TenantAssetsBucket),
			CopySource: aws.String(copySource),
			Key:        aws.String(destKey),
		})
		if copyErr != nil {
			logger.Error(ctx, "Failed copying object during folder rename", zap.String("old_key", oldKey), zap.String("dest_key", destKey), zap.Error(copyErr))
			return "", nil, copyErr
		}
		if !strings.HasSuffix(oldKey, "/.keep") {
			migrations = append(migrations, FolderMigrationEntry{OldKey: oldKey, NewKey: destKey})
		}
		toDelete = append(toDelete, &s3.ObjectIdentifier{Key: aws.String(oldKey)})
	}

	if _, err := s.CreateTenantFolder(ctx, cleanSlug, newFolder); err != nil {
		return "", nil, err
	}

	for i := 0; i < len(toDelete); i += 1000 {
		end := i + 1000
		if end > len(toDelete) {
			end = len(toDelete)
		}
		_, delErr := s.s3Client.DeleteObjectsWithContext(ctx, &s3.DeleteObjectsInput{
			Bucket: aws.String(TenantAssetsBucket),
			Delete: &s3.Delete{Objects: toDelete[i:end], Quiet: aws.Bool(true)},
		})
		if delErr != nil {
			logger.Error(ctx, "Failed deleting old keys during folder rename", zap.Error(delErr))
			return "", nil, delErr
		}
	}

	return newFolder, migrations, nil
}

// DeleteTenantFolder removes a custom subfolder and all objects/markers inside it.
func (s *StorageService) DeleteTenantFolder(ctx context.Context, tenantSlug string, rawFolder string) ([]string, error) {
	cleanSlug := strings.ToLower(strings.TrimSpace(tenantSlug))
	if cleanSlug == "" {
		return nil, errors.New("tenant slug cannot be empty")
	}
	cleanFolder, err := ValidateTenantRelativeFolder(rawFolder)
	if err != nil {
		return nil, err
	}
	if IsProtectedSystemFolder(cleanFolder) {
		return nil, errors.New("protected system folder cannot be deleted")
	}
	if s.localStore {
		return []string{}, nil
	}

	prefix := fmt.Sprintf("tenants/%s/%s/", cleanSlug, cleanFolder)
	var keys []*s3.ObjectIdentifier
	var deletedFiles []string
	err = s.s3Client.ListObjectsPagesWithContext(ctx, &s3.ListObjectsInput{
		Bucket: aws.String(TenantAssetsBucket),
		Prefix: aws.String(prefix),
	}, func(page *s3.ListObjectsOutput, lastPage bool) bool {
		for _, obj := range page.Contents {
			if k := aws.StringValue(obj.Key); k != "" {
				keys = append(keys, &s3.ObjectIdentifier{Key: aws.String(k)})
				if !strings.HasSuffix(k, "/.keep") {
					deletedFiles = append(deletedFiles, k)
				}
			}
		}
		return true
	})
	if err != nil {
		return nil, err
	}

	for i := 0; i < len(keys); i += 1000 {
		end := i + 1000
		if end > len(keys) {
			end = len(keys)
		}
		_, delErr := s.s3Client.DeleteObjectsWithContext(ctx, &s3.DeleteObjectsInput{
			Bucket: aws.String(TenantAssetsBucket),
			Delete: &s3.Delete{Objects: keys[i:end], Quiet: aws.Bool(true)},
		})
		if delErr != nil {
			logger.Error(ctx, "Failed deleting custom folder objects", zap.String("folder", cleanFolder), zap.Error(delErr))
			return nil, delErr
		}
	}
	return deletedFiles, nil
}

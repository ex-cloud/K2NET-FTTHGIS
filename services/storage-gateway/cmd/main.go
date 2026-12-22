package main

import (
	"context"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"os/signal"
	"path"
	"strconv"
	"strings"
	"syscall"
	"time"

	"gateways/shared/auditclient"
	"gateways/shared/confighandler"
	"gateways/shared/logger"
	"gateways/shared/middleware"
	"gateways/shared/telemetry"
	"gateways/storage-gateway/internal/config"
	"gateways/storage-gateway/internal/service"
	"github.com/gin-gonic/gin"
	"go.uber.org/zap"
)

var reservedSlugs = map[string]bool{
	"tenants": true, "public": true, "system": true, "admin": true,
	"api": true, "gateway": true, "storage": true, "root": true,
	"default": true, "null": true,
}

func isReservedSlug(slug string) bool {
	return reservedSlugs[strings.ToLower(strings.TrimSpace(slug))]
}

func sanitizeStorageKey(rawKey string) (string, error) {
	unescaped, err := url.QueryUnescape(rawKey)
	if err != nil {
		unescaped = rawKey
	}
	lower := strings.ToLower(unescaped)
	if strings.Contains(lower, "..") || strings.Contains(lower, "%2e") ||
		strings.Contains(lower, "\\") || strings.Contains(lower, "//") {
		return "", fmt.Errorf("malicious key: directory traversal characters not permitted")
	}
	cleaned := path.Clean("/" + unescaped)
	cleaned = strings.TrimPrefix(cleaned, "/")
	if cleaned == "" || cleaned == "." {
		return "", fmt.Errorf("invalid empty key")
	}
	return cleaned, nil
}

func main() {
	logger.InitLogger()
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	cfg := config.LoadConfig()
	logger.Info(ctx, "Starting Storage Gateway service...", zap.String("port", cfg.Port))

	middleware.InitAuthToken()
	telemetry.InitTelemetry("storage-gateway")

	storageService := service.NewStorageService(cfg)
	audit := auditclient.NewFromEnv()

	gin.SetMode(gin.ReleaseMode)
	router := gin.New()
	router.Use(gin.Recovery())
	router.Use(middleware.CorrelationIDMiddleware())
	router.Use(middleware.TenantContextMiddleware())
	router.Use(telemetry.TelemetryMiddleware())

	router.GET("/metrics", telemetry.GetMetricsHandler())
	router.GET("/health", func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{
			"status":  "ok",
			"service": "storage-gateway",
			"version": "1.0.0",
		})
	})

	cfgHandler := confighandler.NewConfigHandler("storage-gateway")

	api := router.Group("/api/v1")
	api.Use(middleware.InternalAuthMiddleware())
	{
		api.GET("/config", middleware.RequirePlatformOrInternalMesh(), cfgHandler.GetConfig)
		api.POST("/config", middleware.RequirePlatformOrInternalMesh(), cfgHandler.UpdateConfig)
		api.GET("/gateway-status", middleware.RequirePlatformOrInternalMesh(), cfgHandler.GetGatewayStatus)
		router.MaxMultipartMemory = 150 << 20 // Max size 150MB untuk database backup

		api.POST("/upload", func(c *gin.Context) {
			// Dukung form field 'file' atau 'image' (Spring Boot legacy)
			file, header, err := c.Request.FormFile("file")
			if err != nil {
				// Fallback ke 'image'
				file, header, err = c.Request.FormFile("image")
				if err != nil {
					c.JSON(http.StatusBadRequest, gin.H{"error": "Multipart field 'file' or 'image' is required"})
					return
				}
			}
			defer file.Close()

			// Baca target bucket dinamis
			bucket := c.DefaultPostForm("bucket", "")
			if bucket == "" {
				bucket = c.DefaultQuery("bucket", "")
			}

			// Baca folder/prefix dinamis (e.g. "tasks/attachments", "tenants/isp-a/tasks")
			folder := c.DefaultPostForm("folder", "")
			if folder == "" {
				folder = c.DefaultQuery("folder", "")
			}

			// Sanitize folder path against directory traversal
			if folder != "" {
				cleanFolder, err := sanitizeStorageKey(folder)
				if err != nil {
					c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid upload folder path: " + err.Error()})
					return
				}
				folder = cleanFolder
			}

			// Multi-Tenant Isolation: Ensure uploaded folder is scoped to tenant
			if !middleware.IsPlatformScope(c) {
				callerTenant := middleware.GetTenantID(c)
				if callerTenant == "" {
					c.JSON(http.StatusForbidden, gin.H{"error": "Access denied: missing tenant identity"})
					return
				}
				if isReservedSlug(callerTenant) {
					c.JSON(http.StatusForbidden, gin.H{"error": "Access denied: reserved tenant identifier not permitted"})
					return
				}

				if !middleware.IsInternalMeshCall(c) && bucket != "" && bucket != "tenant-assets" {
					c.JSON(http.StatusForbidden, gin.H{"error": "Access denied: bucket restricted to platform administrators"})
					return
				}

				if bucket == "tenant-assets" {
					expectedPrefix := "tenants/" + callerTenant + "/"
					if folder != "" {
						cleanFolderWithSlash := strings.TrimPrefix(folder, "/") + "/"
						if !strings.HasPrefix(cleanFolderWithSlash, expectedPrefix) {
							c.JSON(http.StatusForbidden, gin.H{"error": "Access denied: cannot upload outside tenant vault folder (" + expectedPrefix + ")"})
							return
						}
					} else {
						folder = "tenants/" + callerTenant + "/general"
					}
				}
			}

			contentType := header.Header.Get("Content-Type")

			url, err := storageService.UploadFile(c.Request.Context(), file, header.Filename, header.Size, contentType, bucket, folder)
			if err != nil {
				logger.Error(c.Request.Context(), "File upload failed", zap.Error(err), zap.String("filename", header.Filename))
				audit.LogError(c.Request.Context(),
					c.GetHeader("X-Tenant-ID"), c.GetHeader("X-Actor-ID"),
					"FILE_UPLOAD_FAILED", "FILE", header.Filename,
					auditclient.GroupOperations, "storage-gateway",
					err.Error(), map[string]any{"bucket": bucket, "size": header.Size, "mime": contentType},
				)
				c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
				return
			}

			// Audit: file uploaded successfully
			audit.LogSuccess(c.Request.Context(),
				c.GetHeader("X-Tenant-ID"), c.GetHeader("X-Actor-ID"),
				"FILE_UPLOADED", "FILE", header.Filename,
				auditclient.GroupOperations, "storage-gateway",
				map[string]any{"bucket": bucket, "url": url, "size": header.Size, "mime": contentType},
			)

			// Extract final object key cleanly for callers
			objectKey := ""
			if bucket != "" && strings.Contains(url, "/"+bucket+"/") {
				objectKey = url[strings.Index(url, "/"+bucket+"/")+len(bucket)+2:]
			}

			c.JSON(http.StatusOK, gin.H{
				"status": "Success",
				"url":    url,
				"key":    objectKey,
				"name":   header.Filename,
				"size":   header.Size,
			})
		})

		// List tenant vault objects inside tenant-assets (tenants/<slug>/...)
		api.GET("/objects", func(c *gin.Context) {
			slug := strings.TrimSpace(c.Query("slug"))
			if slug == "" {
				slug = strings.TrimSpace(c.GetHeader("X-Tenant-ID"))
			}
			if slug == "" {
				c.JSON(http.StatusBadRequest, gin.H{"error": "tenant slug or X-Tenant-ID header is required"})
				return
			}
			if isReservedSlug(slug) {
				c.JSON(http.StatusForbidden, gin.H{"error": "Access denied: reserved tenant identifier not permitted"})
				return
			}
			if !middleware.EnforceTenantAccess(c, slug) {
				return
			}

			folder := c.Query("folder")
			search := c.Query("search")
			limit := service.DefaultListObjectsLimit
			if limitStr := c.Query("limit"); limitStr != "" {
				if parsed, err := strconv.Atoi(limitStr); err == nil && parsed > 0 {
					limit = parsed
				}
			}

			items, err := storageService.ListTenantObjects(c.Request.Context(), slug, folder, search, limit)
			if err != nil {
				logger.Error(c.Request.Context(), "Failed to list tenant objects", zap.Error(err), zap.String("tenant", slug))
				c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
				return
			}

			c.JSON(http.StatusOK, gin.H{
				"tenant_slug": slug,
				"bucket":      service.TenantAssetsBucket,
				"count":       len(items),
				"objects":     items,
			})
		})

		// Stream a single tenant-assets object back to internal BFF (safe authenticated download/preview)
		api.GET("/objects/content", func(c *gin.Context) {
			slug := strings.TrimSpace(c.Query("slug"))
			if slug == "" {
				slug = strings.TrimSpace(c.GetHeader("X-Tenant-ID"))
			}
			rawKey := c.Query("key")
			if slug == "" || rawKey == "" {
				c.JSON(http.StatusBadRequest, gin.H{"error": "tenant slug and key are required"})
				return
			}
			if isReservedSlug(slug) {
				c.JSON(http.StatusForbidden, gin.H{"error": "Access denied: reserved tenant identifier not permitted"})
				return
			}
			if !middleware.EnforceTenantAccess(c, slug) {
				return
			}

			body, contentType, contentLength, fileName, err := storageService.GetTenantObjectStream(c.Request.Context(), slug, rawKey)
			if err != nil {
				status := http.StatusNotFound
				if strings.Contains(strings.ToLower(err.Error()), "access denied") {
					status = http.StatusForbidden
				} else if strings.Contains(strings.ToLower(err.Error()), "invalid") {
					status = http.StatusBadRequest
				}
				c.JSON(status, gin.H{"error": err.Error()})
				return
			}
			defer body.Close()

			c.Header("X-Content-Type-Options", "nosniff")
			c.Header("X-Object-File-Name", fileName)
			c.Header("Content-Type", contentType)
			if contentLength >= 0 {
				c.Header("Content-Length", strconv.FormatInt(contentLength, 10))
			}
			c.Status(http.StatusOK)
			_, _ = io.Copy(c.Writer, body)
		})

		// Delete a single tenant-assets object
		api.DELETE("/objects", func(c *gin.Context) {
			slug := strings.TrimSpace(c.Query("slug"))
			if slug == "" {
				slug = strings.TrimSpace(c.GetHeader("X-Tenant-ID"))
			}
			rawKey := c.Query("key")
			if slug == "" || rawKey == "" {
				c.JSON(http.StatusBadRequest, gin.H{"error": "tenant slug and key are required"})
				return
			}
			if isReservedSlug(slug) {
				c.JSON(http.StatusForbidden, gin.H{"error": "Access denied: reserved tenant identifier not permitted"})
				return
			}
			if !middleware.EnforceTenantAccess(c, slug) {
				return
			}

			deletedKey, err := storageService.DeleteTenantObject(c.Request.Context(), slug, rawKey)
			if err != nil {
				status := http.StatusInternalServerError
				if strings.Contains(strings.ToLower(err.Error()), "access denied") {
					status = http.StatusForbidden
				} else if strings.Contains(strings.ToLower(err.Error()), "invalid") || strings.Contains(strings.ToLower(err.Error()), ".keep") {
					status = http.StatusBadRequest
				}
				c.JSON(status, gin.H{"error": err.Error()})
				return
			}

			audit.LogSuccess(c.Request.Context(),
				slug, c.GetHeader("X-Actor-ID"),
				"FILE_DELETED", "FILE", deletedKey,
				auditclient.GroupOperations, "storage-gateway",
				map[string]any{"bucket": service.TenantAssetsBucket, "key": deletedKey},
			)

			c.JSON(http.StatusOK, gin.H{
				"status":      "Success",
				"deleted_key": deletedKey,
			})
		})

		// Batch delete up to 100 tenant-assets objects
		api.POST("/objects/batch-delete", func(c *gin.Context) {
			slug := strings.TrimSpace(c.Query("slug"))
			if slug == "" {
				slug = strings.TrimSpace(c.GetHeader("X-Tenant-ID"))
			}
			var req struct {
				Slug string   `json:"slug"`
				Keys []string `json:"keys"`
			}
			if err := c.ShouldBindJSON(&req); err != nil {
				c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid JSON payload: keys array required"})
				return
			}
			if slug == "" {
				slug = strings.TrimSpace(req.Slug)
			}
			if slug == "" {
				c.JSON(http.StatusBadRequest, gin.H{"error": "tenant slug or X-Tenant-ID header is required"})
				return
			}
			if isReservedSlug(slug) {
				c.JSON(http.StatusForbidden, gin.H{"error": "Access denied: reserved tenant identifier not permitted"})
				return
			}
			if !middleware.EnforceTenantAccess(c, slug) {
				return
			}

			deletedKeys, err := storageService.BatchDeleteTenantObjects(c.Request.Context(), slug, req.Keys)
			if err != nil {
				status := http.StatusBadRequest
				if strings.Contains(strings.ToLower(err.Error()), "access denied") {
					status = http.StatusForbidden
				}
				c.JSON(status, gin.H{"error": err.Error()})
				return
			}

			audit.LogSuccess(c.Request.Context(),
				slug, c.GetHeader("X-Actor-ID"),
				"FILE_BULK_DELETED", "FILE", slug,
				auditclient.GroupOperations, "storage-gateway",
				map[string]any{"bucket": service.TenantAssetsBucket, "deleted_count": len(deletedKeys)},
			)

			c.JSON(http.StatusOK, gin.H{
				"status":        "Success",
				"deleted_count": len(deletedKeys),
				"deleted_keys":  deletedKeys,
			})
		})

		// List unique relative folders inside tenants/<slug>/ (including empty custom .keep folders)
		api.GET("/folders", func(c *gin.Context) {
			slug := strings.TrimSpace(c.Query("slug"))
			if slug == "" {
				slug = strings.TrimSpace(c.GetHeader("X-Tenant-ID"))
			}
			if slug == "" {
				c.JSON(http.StatusBadRequest, gin.H{"error": "tenant slug or X-Tenant-ID header is required"})
				return
			}
			if isReservedSlug(slug) {
				c.JSON(http.StatusForbidden, gin.H{"error": "Access denied: reserved tenant identifier not permitted"})
				return
			}
			if !middleware.EnforceTenantAccess(c, slug) {
				return
			}

			folders, err := storageService.ListTenantFolders(c.Request.Context(), slug)
			if err != nil {
				c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
				return
			}
			c.JSON(http.StatusOK, gin.H{
				"tenant_slug": slug,
				"folders":     folders,
			})
		})

		// Create a custom subfolder (.keep marker) inside tenants/<slug>/
		api.POST("/folders", func(c *gin.Context) {
			slug := strings.TrimSpace(c.Query("slug"))
			if slug == "" {
				slug = strings.TrimSpace(c.GetHeader("X-Tenant-ID"))
			}
			var req struct {
				Slug   string `json:"slug"`
				Folder string `json:"folder"`
			}
			if err := c.ShouldBindJSON(&req); err != nil {
				c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid JSON payload: folder is required"})
				return
			}
			if slug == "" {
				slug = strings.TrimSpace(req.Slug)
			}
			if slug == "" {
				c.JSON(http.StatusBadRequest, gin.H{"error": "tenant slug or X-Tenant-ID header is required"})
				return
			}
			if isReservedSlug(slug) {
				c.JSON(http.StatusForbidden, gin.H{"error": "Access denied: reserved tenant identifier not permitted"})
				return
			}
			if !middleware.EnforceTenantAccess(c, slug) {
				return
			}

			createdFolder, err := storageService.CreateTenantFolder(c.Request.Context(), slug, req.Folder)
			if err != nil {
				c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
				return
			}

			audit.LogSuccess(c.Request.Context(),
				slug, c.GetHeader("X-Actor-ID"),
				"FILE_FOLDER_CREATED", "FILE_FOLDER", createdFolder,
				auditclient.GroupOperations, "storage-gateway",
				map[string]any{"bucket": service.TenantAssetsBucket, "folder": createdFolder},
			)

			c.JSON(http.StatusCreated, gin.H{
				"status": "Success",
				"folder": createdFolder,
			})
		})

		// Rename a custom subfolder inside tenants/<slug>/ (copies objects & updates .keep)
		api.POST("/folders/rename", func(c *gin.Context) {
			slug := strings.TrimSpace(c.Query("slug"))
			if slug == "" {
				slug = strings.TrimSpace(c.GetHeader("X-Tenant-ID"))
			}
			var req struct {
				Slug      string `json:"slug"`
				OldFolder string `json:"old_folder"`
				NewFolder string `json:"new_folder"`
			}
			if err := c.ShouldBindJSON(&req); err != nil {
				c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid JSON payload: old_folder and new_folder are required"})
				return
			}
			if slug == "" {
				slug = strings.TrimSpace(req.Slug)
			}
			if slug == "" {
				c.JSON(http.StatusBadRequest, gin.H{"error": "tenant slug or X-Tenant-ID header is required"})
				return
			}
			if isReservedSlug(slug) {
				c.JSON(http.StatusForbidden, gin.H{"error": "Access denied: reserved tenant identifier not permitted"})
				return
			}
			if !middleware.EnforceTenantAccess(c, slug) {
				return
			}

			newFolder, migrations, err := storageService.RenameTenantFolder(c.Request.Context(), slug, req.OldFolder, req.NewFolder)
			if err != nil {
				c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
				return
			}

			audit.LogSuccess(c.Request.Context(),
				slug, c.GetHeader("X-Actor-ID"),
				"FILE_FOLDER_RENAMED", "FILE_FOLDER", newFolder,
				auditclient.GroupOperations, "storage-gateway",
				map[string]any{"old_folder": req.OldFolder, "new_folder": newFolder, "moved_files": len(migrations)},
			)

			c.JSON(http.StatusOK, gin.H{
				"status":      "Success",
				"old_folder":  req.OldFolder,
				"new_folder":  newFolder,
				"moved_files": len(migrations),
				"migrations":  migrations,
			})
		})

		// Delete a custom subfolder inside tenants/<slug>/
		api.DELETE("/folders", func(c *gin.Context) {
			slug := strings.TrimSpace(c.Query("slug"))
			if slug == "" {
				slug = strings.TrimSpace(c.GetHeader("X-Tenant-ID"))
			}
			folder := strings.TrimSpace(c.Query("folder"))
			if slug == "" || folder == "" {
				c.JSON(http.StatusBadRequest, gin.H{"error": "tenant slug and folder query param are required"})
				return
			}
			if isReservedSlug(slug) {
				c.JSON(http.StatusForbidden, gin.H{"error": "Access denied: reserved tenant identifier not permitted"})
				return
			}
			if !middleware.EnforceTenantAccess(c, slug) {
				return
			}

			deletedFiles, err := storageService.DeleteTenantFolder(c.Request.Context(), slug, folder)
			if err != nil {
				c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
				return
			}

			audit.LogSuccess(c.Request.Context(),
				slug, c.GetHeader("X-Actor-ID"),
				"FILE_FOLDER_DELETED", "FILE_FOLDER", folder,
				auditclient.GroupOperations, "storage-gateway",
				map[string]any{"folder": folder, "deleted_files": len(deletedFiles)},
			)

			c.JSON(http.StatusOK, gin.H{
				"status":        "Success",
				"folder":        folder,
				"deleted_files": len(deletedFiles),
				"deleted_keys":  deletedFiles,
			})
		})

		// Move a single object between folders within the same tenant vault (Copy + Delete)
		api.POST("/objects/move", func(c *gin.Context) {
			slug := strings.TrimSpace(c.Query("slug"))
			if slug == "" {
				slug = strings.TrimSpace(c.GetHeader("X-Tenant-ID"))
			}
			var req struct {
				Slug         string `json:"slug"`
				SourceKey    string `json:"source_key"`
				TargetFolder string `json:"target_folder"`
			}
			if err := c.ShouldBindJSON(&req); err != nil {
				c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid JSON payload: source_key and target_folder are required"})
				return
			}
			if slug == "" {
				slug = strings.TrimSpace(req.Slug)
			}
			if slug == "" {
				c.JSON(http.StatusBadRequest, gin.H{"error": "tenant slug or X-Tenant-ID header is required"})
				return
			}
			if isReservedSlug(slug) {
				c.JSON(http.StatusForbidden, gin.H{"error": "Access denied: reserved tenant identifier not permitted"})
				return
			}
			if !middleware.EnforceTenantAccess(c, slug) {
				return
			}

			destKey, destFolder, err := storageService.MoveTenantObject(c.Request.Context(), slug, req.SourceKey, req.TargetFolder)
			if err != nil {
				status := http.StatusBadRequest
				if strings.Contains(strings.ToLower(err.Error()), "access denied") {
					status = http.StatusForbidden
				}
				c.JSON(status, gin.H{"error": err.Error()})
				return
			}

			audit.LogSuccess(c.Request.Context(),
				slug, c.GetHeader("X-Actor-ID"),
				"FILE_MOVED", "FILE", destKey,
				auditclient.GroupOperations, "storage-gateway",
				map[string]any{"source_key": req.SourceKey, "dest_key": destKey, "target_folder": destFolder},
			)

			c.JSON(http.StatusOK, gin.H{
				"status":        "Success",
				"source_key":    req.SourceKey,
				"new_key":       destKey,
				"target_folder": destFolder,
			})
		})

		// Quarantine a tenant vault object into tenants/<slug>/.trash/<trashId>/<fileName> with real SHA-256
		api.POST("/trash/move", func(c *gin.Context) {
			slug := strings.TrimSpace(c.Query("slug"))
			if slug == "" {
				slug = strings.TrimSpace(c.GetHeader("X-Tenant-ID"))
			}
			var req struct {
				Slug      string `json:"slug"`
				SourceKey string `json:"source_key"`
				TrashID   string `json:"trash_id"`
			}
			if err := c.ShouldBindJSON(&req); err != nil {
				c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid JSON payload: source_key and trash_id are required"})
				return
			}
			if slug == "" {
				slug = strings.TrimSpace(req.Slug)
			}
			if slug == "" {
				c.JSON(http.StatusBadRequest, gin.H{"error": "tenant slug or X-Tenant-ID header is required"})
				return
			}
			if isReservedSlug(slug) {
				c.JSON(http.StatusForbidden, gin.H{"error": "Access denied: reserved tenant identifier not permitted"})
				return
			}
			if !middleware.EnforceTenantAccess(c, slug) {
				return
			}

			res, err := storageService.MoveTenantObjectToTrash(c.Request.Context(), slug, req.SourceKey, req.TrashID)
			if err != nil {
				status := http.StatusBadRequest
				if strings.Contains(strings.ToLower(err.Error()), "access denied") {
					status = http.StatusForbidden
				}
				c.JSON(status, gin.H{"error": err.Error()})
				return
			}

			audit.LogSuccess(c.Request.Context(),
				slug, c.GetHeader("X-Actor-ID"),
				"FILE_MOVED_TO_TRASH", "FILE", res.OriginalKey,
				auditclient.GroupOperations, "storage-gateway",
				map[string]any{"trash_key": res.TrashKey, "sha256": res.Sha256Checksum, "size_bytes": res.SizeBytes},
			)
			c.JSON(http.StatusOK, res)
		})

		// Restore a quarantined object from .trash/ back to active vault with SHA-256 verification
		api.POST("/trash/restore", func(c *gin.Context) {
			slug := strings.TrimSpace(c.Query("slug"))
			if slug == "" {
				slug = strings.TrimSpace(c.GetHeader("X-Tenant-ID"))
			}
			var req struct {
				Slug              string `json:"slug"`
				TrashKey          string `json:"trash_key"`
				TargetFolder      string `json:"target_folder"`
				PreferredFileName string `json:"preferred_file_name"`
				ExpectedSha256    string `json:"expected_sha256"`
			}
			if err := c.ShouldBindJSON(&req); err != nil {
				c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid JSON payload: trash_key and target_folder are required"})
				return
			}
			if slug == "" {
				slug = strings.TrimSpace(req.Slug)
			}
			if slug == "" {
				c.JSON(http.StatusBadRequest, gin.H{"error": "tenant slug or X-Tenant-ID header is required"})
				return
			}
			if isReservedSlug(slug) {
				c.JSON(http.StatusForbidden, gin.H{"error": "Access denied: reserved tenant identifier not permitted"})
				return
			}
			if !middleware.EnforceTenantAccess(c, slug) {
				return
			}

			res, err := storageService.RestoreTenantObjectFromTrash(
				c.Request.Context(),
				slug,
				req.TrashKey,
				req.TargetFolder,
				req.PreferredFileName,
				req.ExpectedSha256,
			)
			if err != nil {
				status := http.StatusBadRequest
				lower := strings.ToLower(err.Error())
				if strings.Contains(lower, "access denied") {
					status = http.StatusForbidden
				} else if strings.Contains(lower, "integrity mismatch") {
					status = http.StatusConflict
				}
				c.JSON(status, gin.H{"error": err.Error()})
				return
			}

			audit.LogSuccess(c.Request.Context(),
				slug, c.GetHeader("X-Actor-ID"),
				"FILE_RESTORED", "FILE", res.RestoredKey,
				auditclient.GroupOperations, "storage-gateway",
				map[string]any{"trash_key": res.TrashKey, "sha256": res.Sha256Checksum, "renamed": res.Renamed},
			)
			c.JSON(http.StatusOK, res)
		})

		// Permanently purge a single quarantined object from tenants/<slug>/.trash/
		api.DELETE("/trash/purge", func(c *gin.Context) {
			slug := strings.TrimSpace(c.Query("slug"))
			if slug == "" {
				slug = strings.TrimSpace(c.GetHeader("X-Tenant-ID"))
			}
			rawTrashKey := strings.TrimSpace(c.Query("key"))
			if slug == "" || rawTrashKey == "" {
				c.JSON(http.StatusBadRequest, gin.H{"error": "tenant slug and key query params are required"})
				return
			}
			if isReservedSlug(slug) {
				c.JSON(http.StatusForbidden, gin.H{"error": "Access denied: reserved tenant identifier not permitted"})
				return
			}
			if !middleware.EnforceTenantAccess(c, slug) {
				return
			}

			purgedKey, err := storageService.PurgeTenantTrashObject(c.Request.Context(), slug, rawTrashKey)
			if err != nil {
				status := http.StatusBadRequest
				if strings.Contains(strings.ToLower(err.Error()), "access denied") {
					status = http.StatusForbidden
				}
				c.JSON(status, gin.H{"error": err.Error()})
				return
			}

			audit.LogSuccess(c.Request.Context(),
				slug, c.GetHeader("X-Actor-ID"),
				"FILE_PURGED_PERMANENTLY", "FILE", purgedKey,
				auditclient.GroupOperations, "storage-gateway",
				map[string]any{"bucket": service.TenantAssetsBucket, "trash_key": purgedKey},
			)
			c.JSON(http.StatusOK, gin.H{
				"status":     "Success",
				"purged_key": purgedKey,
			})
		})

		api.GET("/presigned-url", func(c *gin.Context) {
			bucket := c.Query("bucket")
			rawKey := c.Query("key")
			expiryStr := c.Query("expiry_minutes")

			if bucket == "" || rawKey == "" {
				c.JSON(http.StatusBadRequest, gin.H{"error": "Params 'bucket' and 'key' are required"})
				return
			}

			// Sanitize object key against directory traversal
			cleanKey, err := sanitizeStorageKey(rawKey)
			if err != nil {
				c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid object key: " + err.Error()})
				return
			}
			key := cleanKey

			// Multi-Tenant Isolation: Enforce canonical prefix tenants/<callerTenant>/
			if !middleware.IsPlatformScope(c) {
				callerTenant := middleware.GetTenantID(c)
				if callerTenant == "" {
					c.JSON(http.StatusForbidden, gin.H{"error": "Access denied: missing tenant identity"})
					return
				}
				if isReservedSlug(callerTenant) {
					c.JSON(http.StatusForbidden, gin.H{"error": "Access denied: reserved tenant identifier not permitted"})
					return
				}

				if !middleware.IsInternalMeshCall(c) && bucket != "tenant-assets" {
					c.JSON(http.StatusForbidden, gin.H{"error": "Access denied: bucket restricted to platform administrators"})
					return
				}

				if bucket == "tenant-assets" {
					expectedPrefix := "tenants/" + callerTenant + "/"
					if !strings.HasPrefix(key, expectedPrefix) {
						logger.Warn(c.Request.Context(), "Cross-tenant presigned-url access blocked",
							zap.String("caller_tenant", callerTenant),
							zap.String("target_key", key),
						)
						c.JSON(http.StatusForbidden, gin.H{"error": "Access denied: cross-tenant storage access prohibited"})
						return
					}
				}
			}

			expiryMinutes := 15
			if expiryStr != "" {
				if val, err := strconv.Atoi(expiryStr); err == nil {
					expiryMinutes = val
				}
			}

			url, err := storageService.GeneratePresignedURL(c.Request.Context(), bucket, key, time.Duration(expiryMinutes)*time.Minute)
			if err != nil {
				logger.Error(c.Request.Context(), "Failed to generate presigned URL", zap.Error(err))
				c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
				return
			}

			c.JSON(http.StatusOK, gin.H{
				"url": url,
			})
		})

		api.POST("/init-tenant-vault", func(c *gin.Context) {
			slug := c.DefaultPostForm("slug", "")
			if slug == "" {
				slug = c.Query("slug")
			}
			if slug == "" {
				var req struct {
					Slug string `json:"slug"`
				}
				if err := c.ShouldBindJSON(&req); err == nil {
					slug = req.Slug
				}
			}

			if slug == "" {
				c.JSON(http.StatusBadRequest, gin.H{"error": "tenant slug is required"})
				return
			}

			if isReservedSlug(slug) {
				c.JSON(http.StatusBadRequest, gin.H{"error": "Reserved slug cannot be initialized as tenant vault"})
				return
			}

			if !middleware.EnforceTenantAccess(c, slug) {
				return
			}

			err := storageService.InitTenantVaultFolders(c.Request.Context(), slug)
			if err != nil {
				c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
				return
			}

			c.JSON(http.StatusOK, gin.H{
				"status":  "Success",
				"message": "Tenant vault folders initialized in MinIO S3",
				"slug":    slug,
			})
		})

		// Mengambil rincian pemakaian penyimpanan MinIO S3 terisolasi per-prefix tenant
		api.GET("/tenant-storage-usage", func(c *gin.Context) {
			slug := c.Query("slug")
			if slug == "" {
				slug = c.Query("tenant")
			}
			if slug == "" {
				slug = c.GetHeader("X-Tenant-ID")
			}
			if slug == "" {
				c.JSON(http.StatusBadRequest, gin.H{"error": "tenant slug or X-Tenant-ID header is required"})
				return
			}

			if isReservedSlug(slug) {
				c.JSON(http.StatusBadRequest, gin.H{"error": "Reserved slug cannot be accessed as tenant"})
				return
			}

			if !middleware.EnforceTenantAccess(c, slug) {
				return
			}

			usage, err := storageService.GetTenantStorageUsage(c.Request.Context(), slug)
			if err != nil {
				logger.Error(c.Request.Context(), "Failed to get tenant storage usage", zap.Error(err), zap.String("tenant", slug))
				c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
				return
			}
			c.JSON(http.StatusOK, usage)
		})

		// Memusnahkan seluruh objek dan folder vault tenant di MinIO S3 secara permanen (Nuclear Cascade Purge)
		api.DELETE("/tenant-vault", func(c *gin.Context) {
			slug := c.Query("slug")
			if slug == "" {
				slug = c.Query("tenant")
			}
			if slug == "" {
				slug = c.GetHeader("X-Tenant-ID")
			}
			if slug == "" {
				c.JSON(http.StatusBadRequest, gin.H{"error": "tenant slug or X-Tenant-ID header is required"})
				return
			}

			if isReservedSlug(slug) {
				c.JSON(http.StatusBadRequest, gin.H{"error": "Reserved slug cannot be purged as tenant"})
				return
			}

			if !middleware.EnforceTenantAccess(c, slug) {
				return
			}

			deletedCount, err := storageService.PurgeTenantVault(c.Request.Context(), slug)
			if err != nil {
				logger.Error(c.Request.Context(), "Failed to purge tenant vault from MinIO", zap.Error(err), zap.String("tenant", slug))
				c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
				return
			}

			audit.LogSuccess(c.Request.Context(),
				slug, c.GetHeader("X-Actor-ID"),
				"TENANT_VAULT_PURGED", "TENANT_VAULT", slug,
				auditclient.GroupOperations, "storage-gateway",
				map[string]any{"deleted_objects": deletedCount},
			)

			c.JSON(http.StatusOK, gin.H{
				"status":          "Success",
				"message":         "Tenant vault purged successfully from MinIO S3",
				"slug":            slug,
				"deleted_objects": deletedCount,
			})
		})

		api.GET("/bucket-stats", func(c *gin.Context) {
			// Infrastructure bucket stats restricted to platform scope
			if !middleware.IsPlatformScope(c) {
				c.JSON(http.StatusForbidden, gin.H{"error": "Access denied: bucket statistics restricted to platform administrators"})
				return
			}

			bucket := c.Query("bucket")
			if bucket == "" {
				c.JSON(http.StatusBadRequest, gin.H{"error": "bucket query parameter is required"})
				return
			}
			stats, err := storageService.GetBucketStats(c.Request.Context(), bucket)
			if err != nil {
				logger.Error(c.Request.Context(), "Failed to get bucket stats", zap.Error(err), zap.String("bucket", bucket))
				c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
				return
			}
			c.JSON(http.StatusOK, stats)
		})

		// Endpoint untuk mengambil statistik penyimpanan secara real-time
		api.GET("/stats", func(c *gin.Context) {
			// Infrastructure stats restricted to platform scope
			if !middleware.IsPlatformScope(c) {
				c.JSON(http.StatusForbidden, gin.H{"error": "Access denied: storage infrastructure statistics restricted to platform administrators"})
				return
			}
			stats, err := storageService.GetStats(c.Request.Context())
			if err != nil {
				logger.Error(c.Request.Context(), "Failed to get storage stats", zap.Error(err))
				c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
				return
			}

			// Hitung persentase penghematan ruang
			var spaceSavedPercent float64
			if stats.TotalOriginalSize > 0 {
				spaceSavedPercent = float64(stats.TotalOriginalSize-stats.TotalCompressedSize) / float64(stats.TotalOriginalSize) * 100
			}

			var failureRate float64
			totalOps := stats.SuccessCount + stats.FailureCount
			if totalOps > 0 {
				failureRate = float64(stats.FailureCount) / float64(totalOps) * 100
			}

			c.JSON(http.StatusOK, gin.H{
				"total_files":          stats.TotalFiles,
				"total_original_size":  stats.TotalOriginalSize,
				"total_compressed_size": stats.TotalCompressedSize,
				"success_count":        stats.SuccessCount,
				"failure_count":        stats.FailureCount,
				"space_saved_percent":  spaceSavedPercent,
				"failure_rate_percent": failureRate,
			})
		})
	}

	srv := &http.Server{
		Addr:              ":" + cfg.Port,
		Handler:           router,
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       60 * time.Second,
		WriteTimeout:      120 * time.Second,
		IdleTimeout:       120 * time.Second,
	}

	go func() {
		if err := srv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			logger.Error(ctx, "Listen and serve error", zap.Error(err))
			os.Exit(1)
		}
	}()

	logger.Info(ctx, "HTTP Server listening on port "+cfg.Port)

	quit := make(chan os.Signal, 1)
	signal.Notify(quit, syscall.SIGINT, syscall.SIGTERM)
	<-quit

	logger.Info(ctx, "Shutting down servers gracefully...")
	
	cancel()
	
	shutdownCtx, shutdownCancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer shutdownCancel()
	
	if err := srv.Shutdown(shutdownCtx); err != nil {
		logger.Error(ctx, "Server forced to shutdown", zap.Error(err))
	}

	logger.Info(ctx, "Storage Gateway server exited cleanly")
}

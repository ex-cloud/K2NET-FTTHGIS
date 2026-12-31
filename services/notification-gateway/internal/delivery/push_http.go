package delivery

import (
	"encoding/json"
	"net/http"
	"strings"
	"time"

	"gateways/notification-gateway/internal/provider"
	"gateways/shared/auditclient"
	"gateways/shared/logger"
	"github.com/gin-gonic/gin"
	"go.uber.org/zap"
)

func (h *HTTPHandler) SetPushDispatcher(dispatcher *provider.PushDispatcher) {
	h.pushDispatcher = dispatcher
}

// GET /api/v1/push/status
func (h *HTTPHandler) GetPushStatus(c *gin.Context) {
	if h.pushDispatcher == nil {
		c.JSON(http.StatusOK, provider.PushProviderStatus{
			Mode:           "dry-run",
			FCMConfigured:  false,
			APNSConfigured: false,
		})
		return
	}
	c.JSON(http.StatusOK, h.pushDispatcher.Status())
}

// POST /api/v1/push/send
func (h *HTTPHandler) SendMobilePush(c *gin.Context) {
	ctx := c.Request.Context()
	if h.pushDispatcher == nil {
		c.JSON(http.StatusServiceUnavailable, gin.H{"error": "Push dispatcher is not initialized"})
		return
	}

	var req provider.PushSendRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	if !req.Silent && strings.TrimSpace(req.Title) == "" && strings.TrimSpace(req.Body) == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "title or body is required for non-silent push"})
		return
	}

	tenantID := strings.TrimSpace(c.GetHeader("X-Tenant-ID"))
	if tenantID == "" {
		tenantID = strings.TrimSpace(req.TenantSlug)
	}
	if tenantID == "" {
		tenantID = "unknown"
	}
	req.TenantSlug = tenantID

	res := h.pushDispatcher.SendBatch(ctx, &req)

	// Record compact delivery summary to Redis tenant notification log
	if h.rdb != nil {
		logEntry := map[string]any{
			"id":        time.Now().UnixNano(),
			"channel":   "MOBILE_PUSH",
			"mode":      res.Mode,
			"silent":    req.Silent,
			"title":     req.Title,
			"delivered": res.DeliveredCount,
			"failed":    res.FailedCount,
			"invalid":   len(res.InvalidTokens),
			"timestamp": time.Now().UTC().Format(time.RFC3339),
		}
		if b, err := json.Marshal(logEntry); err == nil {
			key := "notif_logs:" + tenantID
			_ = h.rdb.LPush(ctx, key, string(b)).Err()
			_ = h.rdb.LTrim(ctx, key, 0, 199).Err()
		}
	}

	if h.audit != nil {
		h.audit.LogSuccess(ctx,
			tenantID, c.GetHeader("X-Actor-ID"),
			"MOBILE_PUSH_DISPATCHED", "MOBILE_PUSH", "",
			auditclient.GroupOperations, "notification-gateway",
			map[string]any{
				"mode":      res.Mode,
				"silent":    req.Silent,
				"targets":   len(req.Targets),
				"delivered": res.DeliveredCount,
				"failed":    res.FailedCount,
				"invalid":   len(res.InvalidTokens),
			},
		)
	}

	logger.Info(ctx, "Mobile push batch processed",
		zap.String("tenant", tenantID),
		zap.String("mode", res.Mode),
		zap.Int("delivered", res.DeliveredCount),
		zap.Int("failed", res.FailedCount),
		zap.Int("invalidTokens", len(res.InvalidTokens)),
	)

	c.JSON(http.StatusOK, res)
}

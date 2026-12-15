package delivery

import (
	"net/http"

	"gateways/gateway-radius/internal/radius"
	"gateways/shared/auditclient"
	"gateways/shared/middleware"
	"github.com/gin-gonic/gin"
)

type HTTPHandler struct {
	server *radius.Server
	audit  *auditclient.Client
}

func NewHTTPHandler(server *radius.Server) *HTTPHandler {
	return &HTTPHandler{
		server: server,
		audit:  auditclient.NewFromEnv(),
	}
}

// POST /api/v1/radius/coa — Executes live RFC 5176 UDP CoA or Disconnect-Request against a tenant NAS.
func (h *HTTPHandler) ExecuteCoA(c *gin.Context) {
	ctx := c.Request.Context()
	var req radius.CoARequestParams
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"success": false, "error": gin.H{"code": "BAD_REQUEST", "message": err.Error()}})
		return
	}

	result := radius.SendCoAOrDisconnect(ctx, req)
	tenantSlug := middleware.GetTenantID(c)
	actorID := c.GetHeader("X-Actor-ID")
	if result.Status == "ACK" {
		go h.audit.LogSuccess(ctx, tenantSlug, actorID, "RADIUS_COA_ACK", "RADIUS_SESSION", req.Username,
			auditclient.GroupNetwork, "gateway-radius",
			map[string]any{"targetIp": req.TargetIP, "action": req.Action, "latencyMs": result.LatencyMs})
	} else {
		go h.audit.LogError(ctx, tenantSlug, actorID, "RADIUS_COA_"+result.Status, "RADIUS_SESSION", req.Username,
			auditclient.GroupNetwork, "gateway-radius", result.ResponseMessage,
			map[string]any{"targetIp": req.TargetIP, "action": req.Action, "latencyMs": result.LatencyMs})
	}

	c.JSON(http.StatusOK, gin.H{
		"success": true,
		"data":    result,
	})
}

// POST /api/v1/radius/wireguard/keygen — Generates a real Curve25519 (X25519) WireGuard keypair.
func (h *HTTPHandler) GenerateWireGuardKeys(c *gin.Context) {
	kp, err := radius.GenerateWireGuardKeyPair()
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"success": false, "error": gin.H{"code": "KEYGEN_ERROR", "message": err.Error()}})
		return
	}
	c.JSON(http.StatusOK, gin.H{
		"success": true,
		"data":    kp,
	})
}

// GET /api/v1/radius/status — Returns live RFC 2865/2866 UDP counters.
func (h *HTTPHandler) GetStatus(c *gin.Context) {
	c.JSON(http.StatusOK, gin.H{
		"success": true,
		"data":    h.server.Stats(),
	})
}

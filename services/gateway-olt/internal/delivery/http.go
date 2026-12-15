package delivery

import (
	"net/http"
	"strings"

	"gateways/gateway-olt/internal/olt"
	"gateways/shared/auditclient"
	"gateways/shared/middleware"
	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5"
)

func enforceOltTenantScope(c *gin.Context, targetSlug string) bool {
	if middleware.IsPlatformScope(c) {
		return true
	}
	callerTenant := strings.TrimSpace(middleware.GetTenantID(c))
	if callerTenant == "" || !strings.EqualFold(callerTenant, strings.TrimSpace(targetSlug)) {
		c.JSON(http.StatusForbidden, gin.H{"success": false, "error": gin.H{"code": "FORBIDDEN", "message": "Access denied: cross-tenant OLT access prohibited"}})
		return false
	}
	return true
}

type HTTPHandler struct {
	repo  *olt.Repository
	audit *auditclient.Client
}

func NewHTTPHandler(repo *olt.Repository) *HTTPHandler {
	return &HTTPHandler{repo: repo, audit: auditclient.NewFromEnv()}
}

// GET /olt
func (h *HTTPHandler) GetOlts(c *gin.Context) {
	ctx := c.Request.Context()
	tenantSlug := c.Query("tenantSlug")
	if !middleware.IsPlatformScope(c) {
		callerTenant := strings.TrimSpace(middleware.GetTenantID(c))
		if callerTenant == "" {
			c.JSON(http.StatusForbidden, gin.H{"success": false, "error": gin.H{"code": "FORBIDDEN", "message": "Access denied: missing tenant identity"}})
			return
		}
		tenantSlug = callerTenant
	}

	var list []*olt.OLT
	var err error
	if tenantSlug != "" {
		list, err = h.repo.ListTenantOlts(ctx, tenantSlug)
	} else {
		list, err = h.repo.ListAllOlts(ctx)
	}

	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"success": false, "error": gin.H{"code": "DB_ERROR", "message": err.Error()}})
		return
	}

	c.JSON(http.StatusOK, gin.H{"success": true, "data": list})
}

// POST /olt
func (h *HTTPHandler) CreateOlt(c *gin.Context) {
	ctx := c.Request.Context()
	var req olt.CreateOLTRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"success": false, "error": gin.H{"code": "BAD_REQUEST", "message": err.Error()}})
		return
	}

	if req.Port == 0 {
		req.Port = 161
	}
	if !enforceOltTenantScope(c, req.TenantSlug) {
		return
	}
	if err := olt.ValidateOLTTarget(req.Host, req.Port); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"success": false, "error": gin.H{"code": "INVALID_TARGET", "message": err.Error()}})
		return
	}
	if err := olt.ValidateVendor(req.Vendor); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"success": false, "error": gin.H{"code": "INVALID_VENDOR", "message": err.Error()}})
		return
	}

	dbReq := &olt.CreateOltRequestInternal{
		TenantSlug:     req.TenantSlug,
		Name:           req.Name,
		Host:           req.Host,
		Port:           req.Port,
		Vendor:         req.Vendor,
		Community:      req.Community,
		WriteCommunity: req.WriteCommunity,
		Username:       req.Username,
		Password:       req.Password,
	}

	o, err := h.repo.CreateOlt(ctx, dbReq)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"success": false, "error": gin.H{"code": "DB_ERROR", "message": err.Error()}})
		return
	}

	// Audit: OLT device registered
	h.audit.LogSuccess(ctx,
		req.TenantSlug, c.GetHeader("X-Actor-ID"),
		"OLT_CREATED", "OLT", o.ID,
		auditclient.GroupNetwork, "gateway-olt",
		map[string]any{"name": req.Name, "host": req.Host, "vendor": req.Vendor},
	)

	c.JSON(http.StatusCreated, gin.H{"success": true, "data": o})
}

// GET /olt/:id/status
func (h *HTTPHandler) GetOltStatus(c *gin.Context) {
	ctx := c.Request.Context()
	id := c.Param("id")

	o, err := h.repo.GetOlt(ctx, id)
	if err != nil {
		if err == pgx.ErrNoRows {
			c.JSON(http.StatusNotFound, gin.H{"success": false, "error": gin.H{"code": "NOT_FOUND", "message": "OLT not found"}})
			return
		}
		c.JSON(http.StatusInternalServerError, gin.H{"success": false, "error": gin.H{"code": "DB_ERROR", "message": err.Error()}})
		return
	}
	if !enforceOltTenantScope(c, o.TenantSlug) {
		return
	}

	driver, err := olt.NewOLTDriver(o)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"success": false, "error": gin.H{"code": "DRIVER_ERROR", "message": err.Error()}})
		return
	}

	online, err := driver.Ping(ctx)
	statusStr := "offline"
	if online && err == nil {
		statusStr = "online"
	}

	c.JSON(http.StatusOK, gin.H{
		"success": true,
		"data": gin.H{
			"oltId":  id,
			"status": statusStr,
		},
	})
}

// GET /olt/:id/ports
func (h *HTTPHandler) GetOltPorts(c *gin.Context) {
	ctx := c.Request.Context()
	id := c.Param("id")

	o, err := h.repo.GetOlt(ctx, id)
	if err != nil {
		if err == pgx.ErrNoRows {
			c.JSON(http.StatusNotFound, gin.H{"success": false, "error": gin.H{"code": "NOT_FOUND", "message": "OLT not found"}})
			return
		}
		c.JSON(http.StatusInternalServerError, gin.H{"success": false, "error": gin.H{"code": "DB_ERROR", "message": err.Error()}})
		return
	}
	if !enforceOltTenantScope(c, o.TenantSlug) {
		return
	}

	driver, err := olt.NewOLTDriver(o)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"success": false, "error": gin.H{"code": "DRIVER_ERROR", "message": err.Error()}})
		return
	}

	ports, err := driver.GetPorts(ctx)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"success": false, "error": gin.H{"code": "SNMP_ERROR", "message": err.Error()}})
		return
	}

	c.JSON(http.StatusOK, gin.H{"success": true, "data": ports})
}

// GET /olt/:id/onts
func (h *HTTPHandler) GetOltOnts(c *gin.Context) {
	ctx := c.Request.Context()
	id := c.Param("id")

	o, err := h.repo.GetOlt(ctx, id)
	if err != nil {
		if err == pgx.ErrNoRows {
			c.JSON(http.StatusNotFound, gin.H{"success": false, "error": gin.H{"code": "NOT_FOUND", "message": "OLT not found"}})
			return
		}
		c.JSON(http.StatusInternalServerError, gin.H{"success": false, "error": gin.H{"code": "DB_ERROR", "message": err.Error()}})
		return
	}
	if !enforceOltTenantScope(c, o.TenantSlug) {
		return
	}

	driver, err := olt.NewOLTDriver(o)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"success": false, "error": gin.H{"code": "DRIVER_ERROR", "message": err.Error()}})
		return
	}

	onts, err := driver.GetOnts(ctx)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"success": false, "error": gin.H{"code": "SNMP_ERROR", "message": err.Error()}})
		return
	}

	c.JSON(http.StatusOK, gin.H{"success": true, "data": onts})
}

// GET /ont/:serial/signal
func (h *HTTPHandler) GetOntSignal(c *gin.Context) {
	ctx := c.Request.Context()
	serial := c.Param("serial")
	if err := olt.ValidateSerial(serial); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"success": false, "error": gin.H{"code": "INVALID_SERIAL", "message": err.Error()}})
		return
	}
	oltID := c.Query("oltId")
	if oltID == "" {
		c.JSON(http.StatusBadRequest, gin.H{"success": false, "error": gin.H{"code": "BAD_REQUEST", "message": "oltId query param is required"}})
		return
	}

	o, err := h.repo.GetOlt(ctx, oltID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"success": false, "error": gin.H{"code": "DB_ERROR", "message": err.Error()}})
		return
	}
	if !enforceOltTenantScope(c, o.TenantSlug) {
		return
	}

	driver, err := olt.NewOLTDriver(o)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"success": false, "error": gin.H{"code": "DRIVER_ERROR", "message": err.Error()}})
		return
	}

	sig, err := driver.GetOntSignal(ctx, serial)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"success": false, "error": gin.H{"code": "SNMP_ERROR", "message": err.Error()}})
		return
	}

	c.JSON(http.StatusOK, gin.H{"success": true, "data": sig})
}

// GET /ont/:serial/status
func (h *HTTPHandler) GetOntStatus(c *gin.Context) {
	ctx := c.Request.Context()
	serial := c.Param("serial")
	if err := olt.ValidateSerial(serial); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"success": false, "error": gin.H{"code": "INVALID_SERIAL", "message": err.Error()}})
		return
	}
	oltID := c.Query("oltId")
	if oltID == "" {
		c.JSON(http.StatusBadRequest, gin.H{"success": false, "error": gin.H{"code": "BAD_REQUEST", "message": "oltId query param is required"}})
		return
	}

	o, err := h.repo.GetOlt(ctx, oltID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"success": false, "error": gin.H{"code": "DB_ERROR", "message": err.Error()}})
		return
	}
	if !enforceOltTenantScope(c, o.TenantSlug) {
		return
	}

	driver, err := olt.NewOLTDriver(o)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"success": false, "error": gin.H{"code": "DRIVER_ERROR", "message": err.Error()}})
		return
	}

	sig, err := driver.GetOntSignal(ctx, serial)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"success": false, "error": gin.H{"code": "SNMP_ERROR", "message": err.Error()}})
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"success": true,
		"data": gin.H{
			"serial": serial,
			"status": sig.Status,
		},
	})
}

// POST /ont/:serial/reboot
func (h *HTTPHandler) RebootOnt(c *gin.Context) {
	ctx := c.Request.Context()
	serial := c.Param("serial")
	if err := olt.ValidateSerial(serial); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"success": false, "error": gin.H{"code": "INVALID_SERIAL", "message": err.Error()}})
		return
	}
	oltID := c.Query("oltId")
	if oltID == "" {
		c.JSON(http.StatusBadRequest, gin.H{"success": false, "error": gin.H{"code": "BAD_REQUEST", "message": "oltId query param is required"}})
		return
	}

	o, err := h.repo.GetOlt(ctx, oltID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"success": false, "error": gin.H{"code": "DB_ERROR", "message": err.Error()}})
		return
	}
	if !enforceOltTenantScope(c, o.TenantSlug) {
		return
	}

	driver, err := olt.NewOLTDriver(o)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"success": false, "error": gin.H{"code": "DRIVER_ERROR", "message": err.Error()}})
		return
	}

	if err := driver.RebootOnt(ctx, serial); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"success": false, "error": gin.H{"code": "SSH_ERROR", "message": err.Error()}})
		return
	}

	c.JSON(http.StatusOK, gin.H{"success": true, "message": "Reboot command sent to ONT"})
}

// GET /olt/:id/bandwidth
func (h *HTTPHandler) GetOltBandwidth(c *gin.Context) {
	ctx := c.Request.Context()
	id := c.Param("id")
	o, err := h.repo.GetOlt(ctx, id)
	if err != nil {
		if err == pgx.ErrNoRows {
			c.JSON(http.StatusNotFound, gin.H{"success": false, "error": gin.H{"code": "NOT_FOUND", "message": "OLT not found"}})
			return
		}
		c.JSON(http.StatusInternalServerError, gin.H{"success": false, "error": gin.H{"code": "DB_ERROR", "message": "Failed to lookup OLT"}})
		return
	}
	if !enforceOltTenantScope(c, o.TenantSlug) {
		return
	}

	driver, err := olt.NewOLTDriver(o)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"success": false, "error": gin.H{"code": "DRIVER_ERROR", "message": err.Error()}})
		return
	}

	metrics, err := driver.GetBandwidth(ctx)
	if err != nil {
		c.JSON(http.StatusBadGateway, gin.H{
			"success": false,
			"error": gin.H{
				"code":    "SNMP_UNREACHABLE",
				"message": "OLT SNMP telemetry unreachable or unconfigured",
			},
		})
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"success": true,
		"data":    metrics,
	})
}

// POST /olt/:id/provision
func (h *HTTPHandler) ProvisionOnt(c *gin.Context) {
	ctx := c.Request.Context()
	var req olt.ProvisionONTRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"success": false, "error": gin.H{"code": "BAD_REQUEST", "message": err.Error()}})
		return
	}

	if err := olt.ValidateProvisionRequest(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"success": false, "error": gin.H{"code": "INVALID_PROVISION_PARAMS", "message": err.Error()}})
		return
	}

	o, err := h.repo.GetOlt(ctx, req.OltID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"success": false, "error": gin.H{"code": "DB_ERROR", "message": err.Error()}})
		return
	}
	if !enforceOltTenantScope(c, o.TenantSlug) {
		return
	}

	driver, err := olt.NewOLTDriver(o)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"success": false, "error": gin.H{"code": "DRIVER_ERROR", "message": err.Error()}})
		return
	}

	cliScript := driver.BuildProvisionCLI(&req)
	if err := driver.ProvisionOnt(ctx, &req); err != nil {
		h.audit.LogError(ctx,
			c.GetHeader("X-Tenant-ID"), c.GetHeader("X-Actor-ID"),
			"ONT_PROVISION_FAILED", "ONT", req.Serial,
			auditclient.GroupNetwork, "gateway-olt",
			err.Error(), map[string]any{"olt_id": req.OltID, "pon_port": req.PONPort, "ont_index": req.ONTIndex},
		)
		c.JSON(http.StatusBadGateway, gin.H{
			"success":   false,
			"cliScript": cliScript,
			"error":     gin.H{"code": "PROVISION_UNREACHABLE", "message": err.Error()},
		})
		return
	}

	// Audit: ONT provisioned successfully (or dry-run CLI generated)
	statusMsg := "ONT provisioning executed on OLT"
	if req.DryRun {
		statusMsg = "ONT vendor CLI script generated (dry-run)"
	}
	h.audit.LogSuccess(ctx,
		c.GetHeader("X-Tenant-ID"), c.GetHeader("X-Actor-ID"),
		"ONT_PROVISIONED", "ONT", req.Serial,
		auditclient.GroupNetwork, "gateway-olt",
		map[string]any{"olt_id": req.OltID, "pon_port": req.PONPort, "ont_index": req.ONTIndex, "serial": req.Serial, "dry_run": req.DryRun},
	)

	c.JSON(http.StatusOK, gin.H{
		"success":   true,
		"message":   statusMsg,
		"cliScript": cliScript,
		"dryRun":    req.DryRun,
	})
}

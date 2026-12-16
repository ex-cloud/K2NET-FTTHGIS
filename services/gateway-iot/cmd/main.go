package main

import (
	"context"
	"crypto/subtle"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"gateways/gateway-iot/internal/probe"
	"gateways/shared/logger"
	"gateways/shared/middleware"
	"gateways/shared/telemetry"

	"github.com/gin-gonic/gin"
	"go.uber.org/zap"
)

func main() {
	logger.InitLogger()
	ctx := context.Background()

	port := strings.TrimSpace(os.Getenv("PORT"))
	if port == "" {
		port = "5016"
	}
	gatewayToken := strings.TrimSpace(os.Getenv("GATEWAY_TOKEN"))

	middleware.InitAuthToken()
	telemetry.InitTelemetry("gateway-iot")

	gin.SetMode(gin.ReleaseMode)
	r := gin.New()
	r.Use(gin.Recovery())
	r.Use(middleware.CorrelationIDMiddleware())
	r.Use(middleware.TenantContextMiddleware())
	r.Use(telemetry.TelemetryMiddleware())

	r.GET("/metrics", telemetry.GetMetricsHandler())
	r.GET("/health", func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{
			"service": "gateway-iot",
			"status":  "ok",
			"version": "1.0.0",
		})
	})

	authMiddleware := func(c *gin.Context) {
		if gatewayToken != "" {
			provided := strings.TrimSpace(c.GetHeader("X-Gateway-Token"))
			if subtle.ConstantTimeCompare([]byte(provided), []byte(gatewayToken)) != 1 {
				c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{"error": "invalid gateway token"})
				return
			}
		}
		if strings.TrimSpace(c.GetHeader("X-Tenant-ID")) == "" {
			c.AbortWithStatusJSON(http.StatusBadRequest, gin.H{"error": "X-Tenant-ID header is required"})
			return
		}
		c.Next()
	}

	api := r.Group("/api/v1/iot", authMiddleware)
	{
		api.POST("/snmp/poll", func(c *gin.Context) {
			var req probe.SnmpPowerRequest
			if err := c.ShouldBindJSON(&req); err != nil {
				c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
				return
			}
			c.JSON(http.StatusOK, probe.PollSnmpPower(req))
		})

		api.POST("/bgp/probe", func(c *gin.Context) {
			var req probe.BgpProbeRequest
			if err := c.ShouldBindJSON(&req); err != nil {
				c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
				return
			}
			c.JSON(http.StatusOK, probe.ProbeBgpPeer(req))
		})

		api.POST("/evaluate-reading", func(c *gin.Context) {
			var req probe.TelemetryReadingInput
			if err := c.ShouldBindJSON(&req); err != nil {
				c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
				return
			}
			c.JSON(http.StatusOK, probe.EvaluateTelemetryReading(req))
		})
	}

	srv := &http.Server{
		Addr:              ":" + port,
		Handler:           r,
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       15 * time.Second,
		WriteTimeout:      15 * time.Second,
		IdleTimeout:       60 * time.Second,
	}

	go func() {
		logger.Info(ctx, "gateway-iot listening", zap.String("port", port))
		if err := srv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			logger.Error(ctx, "gateway-iot server failed", zap.Error(err))
			os.Exit(1)
		}
	}()

	quit := make(chan os.Signal, 1)
	signal.Notify(quit, syscall.SIGINT, syscall.SIGTERM)
	<-quit

	shutdownCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	_ = srv.Shutdown(shutdownCtx)
}

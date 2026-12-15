package main

import (
	"context"
	"net/http"
	"os"
	"os/signal"
	"strconv"
	"syscall"
	"time"

	"gateways/gateway-radius/internal/delivery"
	"gateways/gateway-radius/internal/radius"
	"gateways/shared/confighandler"
	"gateways/shared/logger"
	"gateways/shared/middleware"
	"gateways/shared/telemetry"
	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5/pgxpool"
	"go.uber.org/zap"
)

func envOr(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}

func envInt(key string, fallback int) int {
	if v := os.Getenv(key); v != "" {
		if n, err := strconv.Atoi(v); err == nil && n > 0 {
			return n
		}
	}
	return fallback
}

func main() {
	logger.InitLogger()
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	port := envOr("PORT", "5015")
	dbURL := os.Getenv("DATABASE_URL")
	masterKey := envOr("APP_ENCRYPTION_KEY", envOr("AUTH_SECRET", ""))
	authPort := envInt("RADIUS_AUTH_PORT", 1812)
	acctPort := envInt("RADIUS_ACCT_PORT", 1813)

	logger.Info(ctx, "Starting RADIUS AAA & CoA Gateway service...",
		zap.String("http_port", port),
		zap.Int("radius_auth_udp", authPort),
		zap.Int("radius_acct_udp", acctPort),
	)

	middleware.InitAuthToken()
	telemetry.InitTelemetry("gateway-radius")

	var dbPool *pgxpool.Pool
	if dbURL != "" {
		pool, err := pgxpool.New(ctx, dbURL)
		if err != nil {
			logger.Error(ctx, "Failed to create PostgreSQL pool for gateway-radius", zap.Error(err))
			os.Exit(1)
		}
		defer pool.Close()
		if err := pool.Ping(ctx); err != nil {
			logger.Warn(ctx, "Initial PostgreSQL ping warning", zap.Error(err))
		} else {
			logger.Info(ctx, "Connected to PostgreSQL for FreeRADIUS-compatible AAA tables")
		}
		dbPool = pool
	}

	radServer := radius.NewServer(dbPool, masterKey, authPort, acctPort)
	if os.Getenv("DISABLE_RADIUS_UDP") != "true" {
		if err := radServer.Start(ctx); err != nil {
			logger.Warn(ctx, "RADIUS UDP listeners could not bind (continuing HTTP CoA mode)", zap.Error(err))
		}
	}

	gin.SetMode(gin.ReleaseMode)
	router := gin.New()
	router.Use(gin.Recovery())
	router.Use(middleware.CorrelationIDMiddleware())
	router.Use(middleware.TenantContextMiddleware())
	router.Use(telemetry.TelemetryMiddleware())

	handler := delivery.NewHTTPHandler(radServer)
	cfgHandler := confighandler.NewConfigHandler("radius-gateway")

	router.GET("/metrics", telemetry.GetMetricsHandler())
	router.GET("/health", func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{
			"status":  "ok",
			"service": "gateway-radius",
			"version": "1.0.0",
			"stats":   radServer.Stats(),
		})
	})

	api := router.Group("/api/v1")
	api.Use(middleware.InternalAuthMiddleware())
	api.Use(middleware.RequirePlatformOrInternalMesh())
	{
		api.GET("/config", cfgHandler.GetConfig)
		api.POST("/config", cfgHandler.UpdateConfig)
		api.GET("/gateway-status", cfgHandler.GetGatewayStatus)
		api.GET("/radius/status", handler.GetStatus)
		api.POST("/radius/coa", handler.ExecuteCoA)
		api.POST("/radius/wireguard/keygen", handler.GenerateWireGuardKeys)
	}

	srv := &http.Server{
		Addr:              ":" + port,
		Handler:           router,
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       30 * time.Second,
		WriteTimeout:      60 * time.Second,
		IdleTimeout:       120 * time.Second,
	}

	go func() {
		if err := srv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			logger.Error(ctx, "HTTP listen error", zap.Error(err))
			os.Exit(1)
		}
	}()

	quit := make(chan os.Signal, 1)
	signal.Notify(quit, syscall.SIGINT, syscall.SIGTERM)
	<-quit

	logger.Info(ctx, "Shutting down gateway-radius gracefully...")
	cancel()
	shutdownCtx, shutdownCancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer shutdownCancel()
	_ = srv.Shutdown(shutdownCtx)
}

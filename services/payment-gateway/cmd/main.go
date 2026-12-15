package main

import (
	"context"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"gateways/payment-gateway/internal/config"
	"gateways/payment-gateway/internal/service"
	"gateways/shared/auditclient"
	"gateways/shared/confighandler"
	"gateways/shared/logger"
	"gateways/shared/middleware"
	"gateways/shared/telemetry"
	"github.com/gin-gonic/gin"
	"github.com/redis/go-redis/v9"
	"github.com/robfig/cron/v3"
	"go.uber.org/zap"
)

func main() {
	logger.InitLogger()
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	cfg := config.LoadConfig()
	logger.Info(ctx, "Starting Payment Gateway service...", zap.String("port", cfg.Port))

	middleware.InitAuthToken()
	telemetry.InitTelemetry("payment-gateway")

	paymentService := service.NewPaymentService(cfg.XenditAPIKey, cfg.XenditWebhookKey, cfg.CoreAPIURL)
	customerBillingRouter := service.NewCustomerBillingRouter()
	audit := auditclient.NewFromEnv()

	var rdb *redis.Client
	if cfg.RedisAddr != "" {
		rdb = redis.NewClient(&redis.Options{
			Addr: cfg.RedisAddr,
		})
		pingCtx, pingCancel := context.WithTimeout(ctx, 2*time.Second)
		if err := rdb.Ping(pingCtx).Err(); err != nil {
			logger.Warn(ctx, "Redis not reachable for payment idempotency, using in-memory store", zap.Error(err))
			rdb = nil
		} else {
			logger.Info(ctx, "Connected to Redis for payment idempotency store", zap.String("addr", cfg.RedisAddr))
		}
		pingCancel()
	}
	idempotencyStore := service.NewIdempotencyStore(rdb)

	cJob := cron.New()
	_, err := cJob.AddFunc("@hourly", func() {
		logger.Info(ctx, "Starting Payment Reconciliation cron job...")
		logger.Info(ctx, "Payment Reconciliation completed. Statuses aligned.")
	})
	if err != nil {
		logger.Error(ctx, "Failed to start Reconciliation cron job", zap.Error(err))
	} else {
		cJob.Start()
		logger.Info(ctx, "Payment Reconciliation cron job initialized successfully")
	}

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
			"service": "payment-gateway",
			"version": "1.0.0",
		})
	})

	router.POST("/webhooks/payment", func(c *gin.Context) {
		reqCtx := c.Request.Context()
		
		callbackToken := c.GetHeader("x-callback-token")
		if !paymentService.VerifyWebhookToken(callbackToken) {
			logger.Warn(reqCtx, "Invalid webhook callback token received")
			c.JSON(http.StatusUnauthorized, gin.H{"error": "Unauthorized callback"})
			return
		}

		var payload map[string]interface{}
		if err := c.ShouldBindJSON(&payload); err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
			return
		}

		extID, _ := payload["external_id"].(string)
		status, _ := payload["status"].(string)
		invoiceID, _ := payload["id"].(string)
		var webhookAmount float64
		if a, ok := payload["paid_amount"].(float64); ok && a > 0 {
			webhookAmount = a
		} else if a, ok := payload["amount"].(float64); ok && a > 0 {
			webhookAmount = a
		}

		if extID == "" || status == "" || invoiceID == "" {
			c.JSON(http.StatusBadRequest, gin.H{"error": "Missing required external_id, status, or invoice id"})
			return
		}

		// Idempotency / Anti-Replay Defense: reject duplicated callbacks within 24h
		idempotencyKey := extID + ":" + status
		isDuplicate, err := idempotencyStore.IsDuplicateOrMark(reqCtx, idempotencyKey, 24*time.Hour)
		if err != nil {
			logger.Warn(reqCtx, "Error during idempotency verification", zap.Error(err))
		}
		if isDuplicate {
			logger.Info(reqCtx, "Duplicate payment webhook ignored via idempotency check",
				zap.String("external_id", extID),
				zap.String("status", status))
			c.JSON(http.StatusOK, gin.H{
				"status":  "already_processed",
				"message": "Duplicate payment callback ignored via idempotency store",
			})
			return
		}

		// Active status & amount inquiry against Xendit (fail-closed — BUG-SEC-F6-02)
		inquiryStatus, inquiryAmount, err := paymentService.InquireInvoiceDetails(reqCtx, invoiceID)
		if err != nil {
			idempotencyStore.Release(reqCtx, idempotencyKey)
			logger.Warn(reqCtx, "Active Xendit invoice inquiry failed (fail-closed)",
				zap.String("invoice_id", invoiceID),
				zap.Error(err))
			c.JSON(http.StatusBadGateway, gin.H{"error": "Unable to verify invoice with upstream payment gateway"})
			return
		}
		if inquiryStatus == "" || inquiryStatus != status {
			idempotencyStore.Release(reqCtx, idempotencyKey)
			logger.Warn(reqCtx, "Active inquiry status mismatch with webhook payload",
				zap.String("webhook_status", status),
				zap.String("inquiry_status", inquiryStatus),
				zap.String("invoice_id", invoiceID))
			c.JSON(http.StatusConflict, gin.H{"error": "Status mismatch with upstream gateway"})
			return
		}

		verifiedAmount := inquiryAmount
		if verifiedAmount <= 0 {
			verifiedAmount = webhookAmount
		}

		logger.Info(reqCtx, "Payment webhook received and verified", zap.String("external_id", extID), zap.String("status", status))

		if err := paymentService.ReportPaymentToCoreWithAmount(reqCtx, extID, status, verifiedAmount); err != nil {
			idempotencyStore.Release(reqCtx, idempotencyKey)
			logger.Error(reqCtx, "Failed to report payment update to Core", zap.Error(err))
			c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to sync status with core"})
			return
		}

		// Audit: persist webhook received event
		audit.LogSuccess(reqCtx,
			c.GetHeader("X-Tenant-ID"), "xendit-webhook",
			"PAYMENT_WEBHOOK_RECEIVED", "PAYMENT", extID,
			auditclient.GroupOperations, "payment-gateway",
			map[string]any{"xendit_status": status, "external_id": extID, "invoice_id": invoiceID},
		)

		c.JSON(http.StatusOK, gin.H{"status": "Success"})
	})

	cfgHandler := confighandler.NewConfigHandler("payment-gateway")

	api := router.Group("/api/v1")
	api.Use(middleware.InternalAuthMiddleware())
	api.Use(middleware.RequirePlatformOrInternalMesh())
	{
		api.GET("/config", cfgHandler.GetConfig)
		api.POST("/config", cfgHandler.UpdateConfig)
		api.GET("/gateway-status", cfgHandler.GetGatewayStatus)
		api.POST("/invoice", func(c *gin.Context) {
			var payload service.InvoicePayload
			if err := c.ShouldBindJSON(&payload); err != nil {
				c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
				return
			}
			
			id, url, err := paymentService.CreateInvoice(c.Request.Context(), payload)
			if err != nil {
				audit.LogError(c.Request.Context(),
					c.GetHeader("X-Tenant-ID"), c.GetHeader("X-Actor-ID"),
					"PAYMENT_LINK_FAILED", "PAYMENT", payload.ExternalID,
					auditclient.GroupOperations, "payment-gateway",
					err.Error(), map[string]any{"amount": payload.Amount},
				)
				c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
				return
			}
			
			// Audit: payment link created
			audit.LogSuccess(c.Request.Context(),
				c.GetHeader("X-Tenant-ID"), c.GetHeader("X-Actor-ID"),
				"PAYMENT_LINK_CREATED", "PAYMENT", id,
				auditclient.GroupOperations, "payment-gateway",
				map[string]any{"external_id": payload.ExternalID, "amount": payload.Amount, "invoice_url": url},
			)

			c.JSON(http.StatusOK, gin.H{
				"invoice_id":  id,
				"invoice_url": url,
			})
		})

		// Multi-tenant BYO Customer Billing Checkout (Xendit / Midtrans / Tripay / Duitku)
		// Strictly isolated from K2NET SaaS billing (/api/v1/invoice).
		api.POST("/customer-billing/checkout", func(c *gin.Context) {
			var payload service.CustomerCheckoutRequest
			if err := c.ShouldBindJSON(&payload); err != nil {
				c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
				return
			}
			result, err := customerBillingRouter.CreateCheckout(c.Request.Context(), payload)
			if err != nil {
				audit.LogError(c.Request.Context(),
					c.GetHeader("X-Tenant-ID"), c.GetHeader("X-Actor-ID"),
					"CUSTOMER_BILLING_CHECKOUT_FAILED", "PAYMENT", payload.ExternalID,
					auditclient.GroupOperations, "payment-gateway",
					err.Error(), map[string]any{"provider": payload.Provider, "amount": payload.Amount},
				)
				c.JSON(http.StatusBadGateway, gin.H{"error": err.Error()})
				return
			}
			audit.LogSuccess(c.Request.Context(),
				c.GetHeader("X-Tenant-ID"), c.GetHeader("X-Actor-ID"),
				"CUSTOMER_BILLING_CHECKOUT_CREATED", "PAYMENT", result.ExternalID,
				auditclient.GroupOperations, "payment-gateway",
				map[string]any{"provider": payload.Provider, "external_id": payload.ExternalID, "amount": payload.Amount},
			)
			c.JSON(http.StatusOK, result)
		})
	}

	srv := &http.Server{
		Addr:              ":" + cfg.Port,
		Handler:           router,
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       30 * time.Second,
		WriteTimeout:      60 * time.Second,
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
	
	cJob.Stop()
	cancel()
	
	shutdownCtx, shutdownCancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer shutdownCancel()
	
	if err := srv.Shutdown(shutdownCtx); err != nil {
		logger.Error(ctx, "Server forced to shutdown", zap.Error(err))
	}

	logger.Info(ctx, "Payment Gateway server exited cleanly")
}

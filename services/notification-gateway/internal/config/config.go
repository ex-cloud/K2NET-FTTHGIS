package config

import (
	"os"
	"strconv"
	"strings"
)

type Config struct {
	Port                  string
	RedisAddr             string
	TwilioSID             string
	TwilioAuthToken       string
	TwilioFrom            string
	SMTPHost              string
	SMTPPort              int
	SMTPUser              string
	SMTPPassword          string
	SMTPFrom              string
	SMTPSecure            bool
	PushProviderMode      string
	FCMProjectID          string
	FCMClientEmail        string
	FCMPrivateKey         string
	FCMServiceAccountJSON string
	APNSKeyID             string
	APNSTeamID            string
	APNSBundleID          string
	APNSPrivateKeyP8      string
	APNSUseSandbox        bool
}

func LoadConfig() Config {
	port := os.Getenv("PORT")
	if port == "" {
		port = "5001"
	}

	redisAddr := os.Getenv("REDIS_ADDR")
	if redisAddr == "" {
		redisAddr = "127.0.0.1:6379"
	}

	twilioSID := os.Getenv("TWILIO_ACCOUNT_SID")
	twilioAuthToken := os.Getenv("TWILIO_AUTH_TOKEN")
	twilioFrom := os.Getenv("TWILIO_FROM_NUMBER")

	smtpHost := os.Getenv("SMTP_HOST")
	smtpPortStr := os.Getenv("SMTP_PORT")
	smtpPort := 465
	if p, err := strconv.Atoi(smtpPortStr); err == nil && p > 0 {
		smtpPort = p
	}
	smtpUser := os.Getenv("SMTP_USER")
	smtpPassword := os.Getenv("SMTP_PASSWORD")
	smtpFrom := os.Getenv("SMTP_FROM")
	if smtpFrom == "" {
		smtpFrom = "K2NET Cloud Security <notify@kdua.net>"
	}
	smtpSecure := os.Getenv("SMTP_SECURE") == "true" || smtpPort == 465

	pushMode := strings.ToLower(strings.TrimSpace(os.Getenv("PUSH_PROVIDER_MODE")))
	if pushMode != "live" {
		pushMode = "dry-run"
	}
	apnsBundleID := strings.TrimSpace(os.Getenv("APNS_BUNDLE_ID"))
	if apnsBundleID == "" {
		apnsBundleID = "net.kdua.field"
	}

	return Config{
		Port:                  port,
		RedisAddr:             redisAddr,
		TwilioSID:             twilioSID,
		TwilioAuthToken:       twilioAuthToken,
		TwilioFrom:            twilioFrom,
		SMTPHost:              smtpHost,
		SMTPPort:              smtpPort,
		SMTPUser:              smtpUser,
		SMTPPassword:          smtpPassword,
		SMTPFrom:              smtpFrom,
		SMTPSecure:            smtpSecure,
		PushProviderMode:      pushMode,
		FCMProjectID:          strings.TrimSpace(os.Getenv("FCM_PROJECT_ID")),
		FCMClientEmail:        strings.TrimSpace(os.Getenv("FCM_CLIENT_EMAIL")),
		FCMPrivateKey:         strings.ReplaceAll(os.Getenv("FCM_PRIVATE_KEY"), `\n`, "\n"),
		FCMServiceAccountJSON: strings.TrimSpace(os.Getenv("FCM_SERVICE_ACCOUNT_JSON")),
		APNSKeyID:             strings.TrimSpace(os.Getenv("APNS_KEY_ID")),
		APNSTeamID:            strings.TrimSpace(os.Getenv("APNS_TEAM_ID")),
		APNSBundleID:          apnsBundleID,
		APNSPrivateKeyP8:      strings.ReplaceAll(os.Getenv("APNS_PRIVATE_KEY_P8"), `\n`, "\n"),
		APNSUseSandbox:        strings.EqualFold(strings.TrimSpace(os.Getenv("APNS_USE_SANDBOX")), "true"),
	}
}

import type { CapacitorConfig } from "@capacitor/cli";

const appId = process.env.MOBILE_APP_ID?.trim() || "net.kdua.field";
const appName = process.env.MOBILE_APP_NAME?.trim() || "K2NET Field";
const deepLinkScheme = process.env.MOBILE_DEEP_LINK_SCHEME?.trim() || "k2netfield";

const config: CapacitorConfig = {
  appId,
  appName,
  webDir: "dist",
  server: {
    androidScheme: "https",
    iosScheme: "capacitor",
    cleartext: false,
  },
  android: {
    allowMixedContent: false,
    captureInput: true,
    webContentsDebuggingEnabled: process.env.NODE_ENV !== "production",
  },
  ios: {
    contentInset: "automatic",
    preferredContentMode: "mobile",
    limitsNavigationsToAppBoundDomains: false,
  },
  plugins: {
    PushNotifications: {
      presentationOptions: ["badge", "sound", "alert"],
    },
    CapacitorSQLite: {
      iosDatabaseLocation: "Library/CapacitorDatabase",
      iosIsEncryption: true,
      iosKeychainPrefix: deepLinkScheme,
      iosBiometric: {
        biometricAuth: false,
      },
      androidIsEncryption: true,
      androidBiometric: {
        biometricAuth: false,
      },
    },
  },
};

export default config;

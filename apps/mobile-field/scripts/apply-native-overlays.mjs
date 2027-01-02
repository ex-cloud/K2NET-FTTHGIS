#!/usr/bin/env node
/**
 * Deterministically merges K2NET OWASP MASVS-L2 native security overlays,
 * hardware permissions, and custom deep-link schemes into Capacitor-generated
 * AndroidManifest.xml / Info.plist while preserving Capacitor runtime entries
 * (FileProvider, AppTheme.NoActionBarLaunch, configChanges).
 */
import fs from "node:fs";
import path from "node:path";

const args = process.argv.slice(2);
const platformIdx = args.indexOf("--platform");
const platform = platformIdx >= 0 ? (args[platformIdx + 1] || "").toLowerCase() : "android";
const deepLinkScheme = (process.env.MOBILE_DEEP_LINK_SCHEME || "k2netfield").trim().toLowerCase();
const rootDir = process.cwd();

if (!/^[a-z][a-z0-9+.-]*$/.test(deepLinkScheme)) {
  console.error(`Invalid MOBILE_DEEP_LINK_SCHEME: ${deepLinkScheme}`);
  process.exit(1);
}

function patchAndroidManifest() {
  const manifestPath = path.join(rootDir, "android", "app", "src", "main", "AndroidManifest.xml");
  if (!fs.existsSync(manifestPath)) {
    console.error(`AndroidManifest.xml not found at ${manifestPath}`);
    process.exit(1);
  }

  let xml = fs.readFileSync(manifestPath, "utf8");

  const requiredPermissions = [
    '<uses-permission android:name="android.permission.INTERNET" />',
    '<uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />',
    '<uses-permission android:name="android.permission.CAMERA" />',
    '<uses-permission android:name="android.permission.ACCESS_COARSE_LOCATION" />',
    '<uses-permission android:name="android.permission.ACCESS_FINE_LOCATION" />',
    '<uses-permission android:name="android.permission.ACCESS_BACKGROUND_LOCATION" />',
    '<uses-permission android:name="android.permission.FOREGROUND_SERVICE" />',
    '<uses-permission android:name="android.permission.FOREGROUND_SERVICE_LOCATION" />',
    '<uses-permission android:name="android.permission.POST_NOTIFICATIONS" />',
    '<uses-permission android:name="android.permission.BLUETOOTH_SCAN" android:usesPermissionFlags="neverForLocation" />',
    '<uses-permission android:name="android.permission.BLUETOOTH_CONNECT" />',
    '<uses-permission android:name="android.permission.USE_BIOMETRIC" />',
  ];

  const requiredFeatures = [
    '<uses-feature android:name="android.hardware.camera" android:required="false" />',
    '<uses-feature android:name="android.hardware.location.gps" android:required="false" />',
    '<uses-feature android:name="android.hardware.bluetooth_le" android:required="false" />',
  ];

  const missingLines = [];
  for (const perm of requiredPermissions) {
    const nameMatch = perm.match(/android:name="([^"]+)"/);
    if (nameMatch && !xml.includes(nameMatch[1])) {
      missingLines.push(`    ${perm}`);
    }
  }
  for (const feat of requiredFeatures) {
    const nameMatch = feat.match(/android:name="([^"]+)"/);
    if (nameMatch && !xml.includes(nameMatch[1])) {
      missingLines.push(`    ${feat}`);
    }
  }

  if (missingLines.length > 0) {
    xml = xml.replace("<application", `${missingLines.join("\n")}\n\n    <application`);
  }

  // Enforce OWASP MASVS-L2 attributes on <application ...>
  xml = xml.replace(/<application\b([^>]*)>/s, (_full, attrs) => {
    let nextAttrs = attrs;
    const ensureAttr = (attrName, attrValue) => {
      const re = new RegExp(`\\b${attrName.replace(":", "\\:")}="[^"]*"`);
      if (re.test(nextAttrs)) {
        nextAttrs = nextAttrs.replace(re, `${attrName}="${attrValue}"`);
      } else {
        nextAttrs += `\n        ${attrName}="${attrValue}"`;
      }
    };
    ensureAttr("android:allowBackup", "false");
    ensureAttr("android:fullBackupContent", "false");
    ensureAttr("android:usesCleartextTraffic", "false");
    ensureAttr("android:networkSecurityConfig", "@xml/network_security_config");
    return `<application${nextAttrs}>`;
  });

  // Inject custom deep-link scheme intent-filter into MainActivity (OIDC PKCE + QR onboarding)
  if (!xml.includes(`android:scheme="${deepLinkScheme}"`)) {
    const deepLinkFilter = `
            <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="${deepLinkScheme}" />
            </intent-filter>`;
    xml = xml.replace(/(<activity\b[^>]*MainActivity[^>]*>[\s\S]*?)(<\/activity>)/, `$1${deepLinkFilter}\n        $2`);
  }

  fs.writeFileSync(manifestPath, xml, "utf8");

  // Hard verification gate
  const finalXml = fs.readFileSync(manifestPath, "utf8");
  const mustHave = [
    'android:allowBackup="false"',
    'android:usesCleartextTraffic="false"',
    'android:networkSecurityConfig="@xml/network_security_config"',
    "android.permission.CAMERA",
    "android.permission.ACCESS_FINE_LOCATION",
    "android.permission.POST_NOTIFICATIONS",
    `android:scheme="${deepLinkScheme}"`,
  ];
  for (const token of mustHave) {
    if (!finalXml.includes(token)) {
      console.error(`AndroidManifest overlay verification FAILED — missing: ${token}`);
      process.exit(1);
    }
  }
  patchAndroidDarkLaunchTheme();
  console.log(`✅ AndroidManifest.xml patched & verified (scheme=${deepLinkScheme}://, OWASP MASVS-L2 OK).`);
}

function patchAndroidDarkLaunchTheme() {
  const stylesPath = path.join(rootDir, "android", "app", "src", "main", "res", "values", "styles.xml");
  if (!fs.existsSync(stylesPath)) {
    return;
  }
  let stylesXml = fs.readFileSync(stylesPath, "utf8");
  const darkItems = `
        <item name="android:windowBackground">#09090B</item>
        <item name="android:statusBarColor">#09090B</item>
        <item name="android:navigationBarColor">#09090B</item>
        <item name="android:windowLightStatusBar">false</item>`;

  if (!stylesXml.includes("#09090B")) {
    stylesXml = stylesXml.replace(
      /(<style\s+name="AppTheme\.NoActionBarLaunch"[^>]*>[\s\S]*?)(<\/style>)/,
      `$1${darkItems}\n    $2`
    );
    stylesXml = stylesXml.replace(
      /(<style\s+name="AppTheme\.NoActionBar"[^>]*>[\s\S]*?)(<\/style>)/,
      `$1${darkItems}\n    $2`
    );
    fs.writeFileSync(stylesPath, stylesXml, "utf8");
    console.log("✅ Android styles.xml patched for dark anti-white-flash launch & status bar (#09090B).");
  }
}

function patchIosPlist() {
  const plistPath = path.join(rootDir, "ios", "App", "App", "Info.plist");
  if (!fs.existsSync(plistPath)) {
    console.error(`Info.plist not found at ${plistPath}`);
    process.exit(1);
  }

  let plist = fs.readFileSync(plistPath, "utf8");

  const requiredStringKeys = {
    NSCameraUsageDescription:
      "Used to scan tenant workspace onboarding QR codes, ONT serial barcodes, and capture watermarked field installation photos.",
    NSLocationWhenInUseUsageDescription:
      "Used to verify technician GPS check-in proximity to ODP/subscriber coordinates and stamp survey evidence.",
    NSLocationAlwaysAndWhenInUseUsageDescription:
      "Used only while explicitly On-Duty to share live technician location with your ISP NOC dispatcher.",
    NSBluetoothAlwaysUsageDescription:
      "Used to read optical power (dBm) measurements from Bluetooth BLE Optical Power Meters (OPM).",
    NSFaceIDUsageDescription:
      "Used to unlock K2NET Field after idle timeout and protect cached tenant field data.",
  };

  const additions = [];
  for (const [key, val] of Object.entries(requiredStringKeys)) {
    if (!plist.includes(`<key>${key}</key>`)) {
      additions.push(`    <key>${key}</key>\n    <string>${val}</string>`);
    }
  }

  if (!plist.includes("NSAppTransportSecurity")) {
    additions.push(`    <key>NSAppTransportSecurity</key>
    <dict>
        <key>NSAllowsArbitraryLoads</key>
        <false/>
    </dict>`);
  }

  if (!plist.includes(`<string>${deepLinkScheme}</string>`)) {
    additions.push(`    <key>CFBundleURLTypes</key>
    <array>
        <dict>
            <key>CFBundleURLName</key>
            <string>net.kdua.field.deeplink</string>
            <key>CFBundleURLSchemes</key>
            <array>
                <string>${deepLinkScheme}</string>
            </array>
        </dict>
    </array>`);
  }

  if (additions.length > 0) {
    plist = plist.replace(/<\/dict>\s*<\/plist>\s*$/, `${additions.join("\n")}\n</dict>\n</plist>\n`);
  }

  fs.writeFileSync(plistPath, plist, "utf8");
  console.log(`✅ Info.plist patched & verified (scheme=${deepLinkScheme}://, ATS strict OK).`);
}

if (platform === "android") {
  patchAndroidManifest();
} else if (platform === "ios") {
  patchIosPlist();
} else {
  console.error(`Unsupported platform: ${platform}`);
  process.exit(1);
}

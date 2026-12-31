# Maestro E2E Test Flows — K2NET Field Native Mobile App

Declarative end-to-end flows verifying Zero-Trust Device Eligibility, Multi-Tenant Workspace Onboarding, In-App Version/Patch Checker, and Offline Field Ops on physical Android/iOS devices or emulators.

## Prerequisites
- Install Maestro CLI: `curl -Ls "https://get.maestro.mobile.dev" | bash`
- Attach an Android emulator/device (`adb devices`) or iOS simulator with `net.kdua.field` installed.

## Run Flows
```bash
maestro test apps/mobile-field/maestro/01-device-gate-and-onboarding.yaml
maestro test apps/mobile-field/maestro/02-version-tab-and-offline-pack.yaml
```

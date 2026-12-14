---
name: bitey-install-iphone
description: "Use when the user asks to install, reinstall or update the Bitey app on their iPhone (Release build over cable with a free Apple ID), when the app stopped opening after 7 days, or when the iOS build or code signing fails."
---

# Install Bitey on the iPhone

A Release build bundles the JS, so the app runs without the Mac and Expo Go. Signing uses a free
Apple ID ("Personal Team"), so the install lasts **7 days**; then it has to be reinstalled. The days
count from when the signing profile was created, not from the install: reinstalling with the same
profile does not extend them. Data on the phone survives a reinstall. Install only when the user asked for it.

## Before

1. `app/.env` sets `EXPO_PUBLIC_SERVER_URL` (the server's `https://….ts.net` address; copy
   `app/.env.example` if missing). It is baked into the build. A local `app/.env.development.local`
   left from web testing must not exist, or the phone will talk to 127.0.0.1.
2. `just app-check` passes. If the change needs server API changes, deploy the server first
   (`bitey-deploy-server`).
3. The iPhone is connected by cable, unlocked, trusted, with Developer Mode on. Find its id:
   `xcrun devicectl list devices`.
4. After changing `app.json` or adding a package with native code: `cd app && npx expo prebuild --platform ios`.
   `app/ios/` is generated and not committed; never edit it by hand.

## Build and install

In the background (5–10 min):
```bash
cd app && eval "$(fnm env --shell zsh)" && fnm use 24 >/dev/null && CI=1 npx expo run:ios --configuration Release --device <device-id>
```
`CI=1` stops it from waiting for input. Success ends with the app installed and launched.
After the very first install the user trusts the developer on the phone: Settings → General →
VPN & Device Management.

## When the signing profile has expired

`expo run:ios` does not renew it and fails with **"No profiles for 'dev.trakingcalories.app' were
found"** (xcodebuild code 65). Build with xcodebuild instead, which renews it through the Apple ID
signed in to Xcode, then install (in the background too; the first build is from scratch):
```bash
cd app && eval "$(fnm env --shell zsh)" && fnm use 24 >/dev/null
xcodebuild -workspace ios/Bitey.xcworkspace -scheme Bitey -configuration Release \
  -destination "id=<device-id>" -allowProvisioningUpdates -allowProvisioningDeviceRegistration \
  -derivedDataPath <temp-dir> build
xcrun devicectl device install app --device <device-id> <temp-dir>/Build/Products/Release-iphoneos/Bitey.app
xcrun devicectl device process launch --device <device-id> dev.trakingcalories.app
```
Read the real expiry date from the build and tell the user that one:
```bash
security cms -D -i <temp-dir>/Build/Products/Release-iphoneos/Bitey.app/embedded.mobileprovision | plutil -extract ExpirationDate raw -
```

## Known failures

- **Installed, but the launch is refused with "profile has not been explicitly trusted":** the user
  trusts the developer again on that phone (Settings → General → VPN & Device Management, needs
  internet). "Device is locked" only means it was not launched: the install is fine.
- **"codesign wants to access key" dialogs:** the user runs once
  `security set-key-partition-list -S apple-tool:,apple:,codesign: -s ~/Library/Keychains/login.keychain-db`
  (asks for the keychain password; never type it for them).
- **"You already have a current Development certificate", nothing gets signed:** the key is lost.
  The user revokes the greyed-out certificate in Xcode → Settings → Accounts → Manage Certificates
  and creates a new Apple Development one.
- **`ApplicationVerificationFailed` / "No code signature found":** delete
  `~/Library/Developer/Xcode/DerivedData/Bitey-*` and build again.
- **Apple ID sign-in or password prompts:** the user does them; never enter their password.

## After

Ask the user to open the app with Tailscale on and check that it syncs (a new entry appears on the
server). Report the build time, the profile's expiry date and anything the user must do on the phone.

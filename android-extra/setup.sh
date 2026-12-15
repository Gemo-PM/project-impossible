#!/usr/bin/env bash
# Run after `npx cap add android`: adds the in-app updater, sets the version, and keeps the signing key stable.
set -euo pipefail
APP=android/app/src/main
PKG=$APP/java/ph/projectimpossible/app
cp android-extra/AppUpdater.java android-extra/MainActivity.java "$PKG/"
cp android-extra/file_paths.xml "$APP/res/xml/file_paths.xml"
grep -q REQUEST_INSTALL_PACKAGES "$APP/AndroidManifest.xml" || \
  sed -i 's#</manifest>#    <uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES" />\n</manifest>#' "$APP/AndroidManifest.xml"
grep -q 'fileprovider' "$APP/AndroidManifest.xml" || { echo "FileProvider missing from the manifest" >&2; exit 1; }
VER=$(node -p "require('./package.json').version")
CODE=$(node -p "const [a,b,c]=require('./package.json').version.split('.').map(Number); a*10000+b*100+c")
sed -i -E "s/versionCode [0-9]+/versionCode $CODE/; s/versionName \"[^\"]*\"/versionName \"$VER\"/" android/app/build.gradle
grep -q "versionCode $CODE" android/app/build.gradle || { echo "Could not set versionCode" >&2; exit 1; }
if [ -n "${ANDROID_KEYSTORE_B64:-}" ]; then
  # Sign with the saved key, named explicitly so Gradle can't fall back to a fresh one.
  echo "$ANDROID_KEYSTORE_B64" | base64 -d > android/app/impossible.keystore
  keytool -list -keystore android/app/impossible.keystore -storepass android -alias androiddebugkey >/dev/null
  cat >> android/app/build.gradle <<'G'

// Project Impossible: always sign with the saved key so updates install over the old app.
android.signingConfigs.debug.storeFile = file('impossible.keystore')
android.signingConfigs.debug.storePassword = 'android'
android.signingConfigs.debug.keyAlias = 'androiddebugkey'
android.signingConfigs.debug.keyPassword = 'android'
G
  echo "Using the saved signing key"
else
  echo "::warning::ANDROID_KEYSTORE_B64 is not set; this APK will not update over the previous one"
fi

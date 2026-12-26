#!/bin/bash
# Descarga un plugin real de OBS, publicado por su autor, para las pruebas: .dll y .zip en Windows, .pkg en Mac.
set -euo pipefail
if [ "$RUNNER_OS" = Windows ]; then f=windows-x64.zip; sha=0cf3138c1e806148a1ed6c62490ce8c0e8167bfc2faef8711fe3a7c92c0ba494
else f=macos-universal.pkg; sha=625c5f4df65760cc68ba0c8f6e0be68704f769d251339789fa4e800dc4071a24; fi
mkdir -p "$RUNNER_TEMP/plugin"; cd "$RUNNER_TEMP/plugin"
curl -fsSL --retry 3 -o "$f" "https://github.com/royshil/obs-backgroundremoval/releases/download/1.3.2/obs-backgroundremoval-1.3.2-$f"
echo "$sha  $f" > suma.txt
if [ "$RUNNER_OS" = Windows ]; then
  sha256sum -c suma.txt
  mkdir x; /c/Windows/System32/tar.exe -xf "$f" -C x
  echo "CABINA_PLUGIN=$(cygpath -w "$PWD/x/obs-plugins/64bit/obs-backgroundremoval.dll")" >> "$GITHUB_ENV"
  echo "CABINA_PLUGIN2=$(cygpath -w "$PWD/$f")" >> "$GITHUB_ENV"
else
  shasum -a 256 -c suma.txt
  echo "CABINA_PLUGIN=$PWD/$f" >> "$GITHUB_ENV"
fi

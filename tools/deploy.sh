#!/usr/bin/env bash
# Copy Continuum Next to the SillyTavern host. It installs beside the original
# Continuum and touches nothing else: no server plugin, no restart.
#   bash tools/deploy.sh            install or update
#   bash tools/deploy.sh remove     uninstall (deletes only the continuum-next folder)
# Override the target with HOST=user@host ST_DIR=/path/to/SillyTavern
set -euo pipefail
# Your own target can live in tools/deploy.local.env (not part of releases):
#   HOST=user@host
#   ST_DIR=/path/to/SillyTavern   (the folder that holds data/default-user)
[[ -f "$(dirname "$0")/deploy.local.env" ]] && source "$(dirname "$0")/deploy.local.env"
: "${HOST:?Set HOST=user@host (or create tools/deploy.local.env)}"
: "${ST_DIR:?Set ST_DIR to the SillyTavern folder that holds data/default-user}"
DEST="$ST_DIR/data/default-user/extensions/continuum-next"
cd "$(dirname "$0")/.."

if [[ "${1:-}" == remove ]]; then
  ssh "$HOST" "set -e; [ -d '$DEST' ] && rm -rf -- '$DEST' && echo 'Removed $DEST' || echo 'Not installed'"
  exit
fi

for f in manifest.json index.js style.css src; do [[ -e $f ]] || { echo "Missing $f"; exit 1; }; done
# Cache-proof build: a reverse proxy may tell browsers to keep .js files for hours.
# SillyTavern re-reads manifest.json on every load, so each version gets new addresses:
# the manifest points at index.js?v=VERSION and the code lives in src-VERSION/.
VER=$(grep -o '"version": *"[^"]*"' manifest.json | grep -o '[0-9][0-9.a-z-]*')
STAGE=$(mktemp -d)
trap 'rm -rf "$STAGE"' EXIT
cp -r index.js style.css LICENSE README.md "$STAGE/"
cp -r src "$STAGE/src-$VER"
sed -i "s#'./src/#'./src-$VER/#g" "$STAGE/index.js"
grep -q "src-$VER/" "$STAGE/index.js" || { echo "Could not version index.js imports"; exit 1; }
sed -e "s#\"js\": *\"index.js\"#\"js\": \"index.js?v=$VER\"#" -e "s#\"css\": *\"style.css\"#\"css\": \"style.css?v=$VER\"#" manifest.json > "$STAGE/manifest.json"
grep -q "index.js?v=$VER" "$STAGE/manifest.json" || { echo "Could not version the manifest"; exit 1; }
echo "Uploading $VER to $HOST:$DEST"
tar -czf - -C "$STAGE" . | ssh "$HOST" "set -e
  test -d '$ST_DIR/data/default-user/extensions' || { echo 'Extensions folder not found under $ST_DIR'; exit 1; }
  tmp=\$(mktemp -d '$ST_DIR/data/default-user/extensions/.continuum-next.XXXXXX')
  tar -xzf - -C \"\$tmp\"
  chmod -R a+rX \"\$tmp\"
  ref=\$(ls -d '$ST_DIR/data/default-user/extensions' 2>/dev/null || true)
  [ -n \"\$ref\" ] && chown -R --reference=\"\$ref\" \"\$tmp\" || true
  rm -rf -- '$DEST.old'; [ -d '$DEST' ] && mv -- '$DEST' '$DEST.old'
  mv -- \"\$tmp\" '$DEST'; rm -rf -- '$DEST.old'
  echo 'Installed:'; grep -o '\"version\": *\"[^\"]*\"' '$DEST/manifest.json'"
echo "Done. Hard-refresh SillyTavern in the browser (Ctrl+Shift+R)."

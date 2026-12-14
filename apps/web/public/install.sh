#!/bin/sh
# NostrFace CLI installer — https://nostrface.co/install.sh
# Installs `nf` (CLI) and `nf-relay` (self-hostable Nostr relay) into ~/.local/bin
set -eu

TARBALL_URL="${NOSTRFACE_TARBALL_URL:-https://nostrface.co/releases/nostrface-cli.tar.gz}"
INSTALL_DIR="${NOSTRFACE_HOME:-$HOME/.local/share/nostrface}"
BIN_DIR="${NOSTRFACE_BIN:-$HOME/.local/bin}"

say() { printf '[nostrface] %s\n' "$*"; }
die() { printf '[nostrface] error: %s\n' "$*" >&2; exit 1; }

command -v node >/dev/null 2>&1 || die "Node.js >= 22 is required. Install from https://nodejs.org/"
NODE_MAJOR="$(node -p 'Number(process.versions.node.split(".")[0])')"
if [ "$NODE_MAJOR" -lt 22 ]; then
  die "Node.js >= 22 is required (found $(node -v))."
fi

TMP_TGZ="$(mktemp "${TMPDIR:-/tmp}/nostrface-cli.XXXXXX.tar.gz")"
cleanup() { rm -f "$TMP_TGZ"; }
trap cleanup EXIT

say "Downloading NostrFace CLI bundle..."
if [ -f "$TARBALL_URL" ]; then
  cp "$TARBALL_URL" "$TMP_TGZ"
else
  command -v curl >/dev/null 2>&1 || die "curl is required"
  curl -fsSL "$TARBALL_URL" -o "$TMP_TGZ"
fi

rm -rf "$INSTALL_DIR"
mkdir -p "$INSTALL_DIR" "$BIN_DIR"
tar -xzf "$TMP_TGZ" -C "$INSTALL_DIR"

say "Installing runtime dependencies in $INSTALL_DIR..."
cd "$INSTALL_DIR"
if command -v pnpm >/dev/null 2>&1; then
  PNPM_CMD="pnpm"
else
  command -v npx >/dev/null 2>&1 || die "pnpm or npx is required"
  PNPM_CMD="npx --yes pnpm@10"
fi

$PNPM_CMD install --prod --frozen-lockfile --filter @nostrface/core --filter @nostrface/relay --filter @nostrface/cli >/dev/null
$PNPM_CMD -r rebuild >/dev/null 2>&1 || true

chmod +x "$INSTALL_DIR/apps/cli/dist/cli.js" "$INSTALL_DIR/server/relay/dist/index.js"
ln -sf "$INSTALL_DIR/apps/cli/dist/cli.js" "$BIN_DIR/nf"
ln -sf "$INSTALL_DIR/server/relay/dist/index.js" "$BIN_DIR/nf-relay"

say "Installed:"
say "  $BIN_DIR/nf"
say "  $BIN_DIR/nf-relay"

case ":${PATH:-}:" in
  *":$BIN_DIR:"*) ;;
  *)
    say ""
    say "Add $BIN_DIR to your PATH:"
    say "  export PATH=\"$BIN_DIR:\$PATH\""
    ;;
esac

say ""
say "Try it now:"
say "  nf search \"qwen\""
say "  nf pledge                   # interactive autopilot seeder (capped disk + upload)"
say "  nf pull Qwen/Qwen4-35B-A3B --seed"
say "  nf serve --port 8765        # drop-in local HF_ENDPOINT proxy"

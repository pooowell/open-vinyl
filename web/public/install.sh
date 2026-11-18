#!/usr/bin/env sh
# Install ov, the Open Vinyl CLI: curl -fsSL https://openvinyl.dev/install.sh | sh
set -eu
dir="${OV_INSTALL_DIR:-$HOME/.local/bin}"
mkdir -p "$dir"
curl -fsSL https://openvinyl.dev/ov -o "$dir/ov"
chmod +x "$dir/ov"
echo "installed ov to $dir/ov"
case ":$PATH:" in *":$dir:"*) ;; *) echo "add it to your PATH: export PATH=\"$dir:\$PATH\"";; esac
echo "next: ov login <your key from https://openvinyl.dev>"

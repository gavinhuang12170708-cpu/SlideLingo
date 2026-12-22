#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
export PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
umask 077
command -v uv >/dev/null || { echo '请先安装 uv（brew install uv）'; exit 1; }
mkdir -p .local/model
uv sync --frozen --no-dev
if [[ ! -x .local/ocr || ocr.swift -nt .local/ocr ]]; then
  echo '正在编译本机文字识别工具…'
  swiftc -module-cache-path .local/swift-cache ocr.swift -o .local/ocr
fi
(
  cd .local/model
  while read -r hash file; do
    if ! echo "$hash  $file" | shasum -a 256 --check --status; then
      echo "正在下载本地翻译模型 $file"
      curl --retry 3 -fL "https://huggingface.co/ooeoeo/opus-mt-en-zh-ct2-float16/resolve/main/$file" -o "$file.part"
      echo "$hash  $file.part" | shasum -a 256 --check
      mv "$file.part" "$file"
    fi
  done < ../../model.sha256
)
exec .venv/bin/python server.py "$@"

#!/usr/bin/env bash
# Build single-file safe-prompt.html from modular sources
set -euo pipefail

DIR="$(cd "$(dirname "$0")" && pwd)"
OUT="$DIR/safe-prompt.html"

CSS="$DIR/css/style.css"
JS_FILES=(
  "$DIR/js/tokenizer.js"
  "$DIR/js/i18n.js"
  "$DIR/js/detector.js"
  "$DIR/js/editor.js"
  "$DIR/js/unmask.js"
  "$DIR/js/clipboard.js"
  "$DIR/js/app.js"
)

# Extract HTML body (everything between <head> close-related content and scripts)
# Strategy: take index.html, replace <link> with inline <style>, replace <script> tags with inline <script>

{
  # Read index.html line by line, perform replacements
  while IFS= read -r line; do
    # Replace CSS link with inline style block
    if echo "$line" | grep -q '<link rel="stylesheet" href="css/style.css">'; then
      echo "  <style>"
      cat "$CSS"
      echo "  </style>"
    # Replace first script tag with all JS inlined; skip remaining script tags
    elif echo "$line" | grep -q '<script src="js/tokenizer.js">'; then
      echo "  <script>"
      for js in "${JS_FILES[@]}"; do
        cat "$js"
        echo ""
      done
      echo "  </script>"
    elif echo "$line" | grep -q '<script src="js/.*\.js">'; then
      # Skip other individual script tags (already inlined above)
      continue
    else
      echo "$line"
    fi
  done < "$DIR/index.html"
} > "$OUT"

echo "Built: $OUT ($(wc -c < "$OUT") bytes)"

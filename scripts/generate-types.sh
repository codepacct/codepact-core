#!/usr/bin/env bash
#
# Generate TypeScript definitions from JSDoc comments.
# Run after modifying src/*.js to keep .d.ts files in sync.
#

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(dirname "$SCRIPT_DIR")"

cd "$PROJECT_DIR"

# Check if typescript is available
if ! command -v npx &> /dev/null; then
    echo "Error: npx is required but not installed."
    exit 1
fi

echo "Generating TypeScript definitions..."

# Generate .d.ts from JSDoc
npx -y typescript \
    --allowJs \
    --declaration \
    --emitDeclarationOnly \
    --outDir ./dist \
    --module es2022 \
    --moduleResolution bundler \
    --target es2022 \
    --strict \
    src/index.js

echo "Generated types in ./dist/"
echo "Don't forget to update src/index.d.ts manually if the API changed."

#!/usr/bin/env bash
set -euo pipefail

TMP_DOC="$(mktemp)"
trap 'rm -f "$TMP_DOC"' EXIT

echo "Original Mortgage Closing Disclosures & Lien Check" > "$TMP_DOC"
ORIGINAL_HASH=$(shasum -a 256 "$TMP_DOC" | awk '{print $1}')
echo "Original Anchored SHA-256 : $ORIGINAL_HASH"

echo "TAMPERED-INTEREST-RATE" >> "$TMP_DOC"
TAMPERED_HASH=$(shasum -a 256 "$TMP_DOC" | awk '{print $1}')
echo "Tampered File SHA-256     : $TAMPERED_HASH"

if [ "$ORIGINAL_HASH" = "$TAMPERED_HASH" ]; then
  echo "ERROR: Expected hash mismatch"
  exit 1
fi
echo "PASS: Ledger hash mismatch detected cleanly on tampered document."

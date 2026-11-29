#!/usr/bin/env bash
# ═══════════════════════════════════════════════════════════════════
# 🛡️with-emulator.sh — esegue un comando contro l'EMULATORE Firebase
#
#   Mai scrivere sui dati reali del ristorante per fare una prova.
#   Questo wrapper forza l'app a puntare all'emulatore locale:
#
#     scripts/with-emulator.sh npx vite --mode emulator --port 3111
#     scripts/with-emulator.sh npm run build -- --mode emulator
#     scripts/with-emulator.sh python3 tests/tests_smoke_all_screens.py
#
#   Dopo una build, verifica che il bundle NON contenga l'URL di
#   produzione (se lo contiene, la build è pericolosa).
# ═══════════════════════════════════════════════════════════════════
set -euo pipefail

EMULATOR_DB_URL="http://127.0.0.1:9000?ns=demo-sea-pos-default-rtdb"
PRODUCTION_MARKER="sea-restaurant-default-rtdb"

export VITE_FIREBASE_DATABASE_URL="$EMULATOR_DB_URL"
export FIREBASE_DATABASE_EMULATOR_HOST="127.0.0.1:9000"
export FIREBASE_AUTH_EMULATOR_HOST="127.0.0.1:9099"

echo "🛡️  MODALITÀ EMULATORE: $EMULATOR_DB_URL"
echo "    (mai il cloud di produzione)"

if [[ "${1:-}" == "npm" && "${2:-}" == "run" && "${3:-}" == "build" ]]; then
  # aggiunge --mode emulator se non presente (il "--" serve a npm)
  if [[ "$*" != *"--mode emulator"* ]]; then
    set -- npm run build -- --mode emulator "${@:4}"
  fi
fi

"$@"
STATUS=$?

# dopo una build: controllo di sicurezza sul bundle
if [[ "${1:-}" == "npm" && "${2:-}" == "run" && "${3:-}" == "build" ]]; then
  if grep -rls "$PRODUCTION_MARKER" dist/ >/dev/null 2>&1; then
    echo "❌ ATTENZIONE: il bundle contiene l'URL di PRODUZIONE ($PRODUCTION_MARKER)."
    echo "   Non usarlo per le prove: i dati del ristorante verrebbero toccati."
    exit 3
  fi
  echo "✅ Bundle verificato: nessun riferimento al cloud di produzione."
fi

exit $STATUS

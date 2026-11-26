#!/usr/bin/env bash
# Επιτρέπει σε browsers να καλούν τις callable functions. Η πρόσβαση ελέγχεται μέσα στον κώδικα
# (Firebase Auth + ρόλος admin), αλλά το Cloud Run πρέπει να αφήνει το αίτημα να φτάσει ως εκεί.
#
# Κανονικά το `firebase deploy` προσθέτει μόνο του τον allUsers ως invoker. Σε οργανισμούς με την
# πολιτική «Domain restricted sharing» (iam.allowedPolicyMemberDomains) αυτό απαγορεύεται, και τα
# αιτήματα απορρίπτονται με 403 χωρίς CORS headers (ο browser δείχνει «internal»).
#
# Χρήση:
#   scripts/allow-public-callables.sh <project-id>            # προσθέτει allUsers ως invoker
#   scripts/allow-public-callables.sh <project-id> --no-iam   # απενεργοποιεί τον έλεγχο IAM του Cloud Run
#                                                             # (λύση όταν η πολιτική οργανισμού μπλοκάρει το allUsers)
set -euo pipefail

PROJECT_ID="${1:?Χρήση: $0 <project-id> [--no-iam]}"
MODE="${2:-}"
REGION=europe-west1
CALLABLES=(importEffisLayer setAdminRole listAdmins runMonitorsNow getMonitorConfig)

for fn in "${CALLABLES[@]}"; do
  service="$(echo "$fn" | tr '[:upper:]' '[:lower:]')"   # οι υπηρεσίες Cloud Run έχουν πεζά ονόματα
  echo "→ $fn"
  if [[ "$MODE" == "--no-iam" ]]; then
    gcloud run services update "$service" --project="$PROJECT_ID" --region="$REGION" --no-invoker-iam-check --quiet >/dev/null
  else
    gcloud run services add-iam-policy-binding "$service" --project="$PROJECT_ID" --region="$REGION" \
      --member=allUsers --role=roles/run.invoker --quiet >/dev/null
  fi
done
echo "✓ Έτοιμο. Ανανεώστε τη σελίδα της εφαρμογής."

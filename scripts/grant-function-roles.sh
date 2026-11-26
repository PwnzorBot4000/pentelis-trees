#!/usr/bin/env bash
# Δίνει στον default compute service account τους ρόλους που χρειάζονται οι Cloud Functions (2nd gen)
# για build και εκτέλεση. Χρειάζεται σε νέα projects, όπου η Google δεν δίνει πλέον αυτόματα τον ρόλο
# Editor στον λογαριασμό αυτό (πολιτική iam.automaticIamGrantsForDefaultServiceAccounts).
#
# Χρήση: scripts/grant-function-roles.sh <project-id>
set -euo pipefail

PROJECT_ID="${1:?Χρήση: $0 <project-id>}"
PROJECT_NUMBER="$(gcloud projects describe "$PROJECT_ID" --format='value(projectNumber)')"
SA="${PROJECT_NUMBER}-compute@developer.gserviceaccount.com"

ROLES=(
  roles/cloudbuild.builds.builder   # build: ανάγνωση πηγαίου κώδικα, Artifact Registry, logs
  roles/logging.logWriter           # logs των functions
  roles/datastore.user              # Firestore
  roles/storage.objectAdmin         # Storage: επίπεδα, αντιγραφή φωτογραφιών
  roles/firebaseauth.admin          # ρόλοι διαχειριστών (custom claims, λίστα χρηστών)
  roles/eventarc.eventReceiver      # Firestore triggers
  roles/run.invoker                 # κλήση των προγραμματισμένων functions από τον Cloud Scheduler
  roles/aiplatform.user             # ανάλυση εγγράφων με Gemini (Vertex AI)
)

echo "Service account: $SA"
for role in "${ROLES[@]}"; do
  echo "→ $role"
  gcloud projects add-iam-policy-binding "$PROJECT_ID" \
    --member="serviceAccount:$SA" --role="$role" --condition=None --quiet >/dev/null
done
echo "✓ Έτοιμο. Περιμένετε 1–2 λεπτά να διαδοθούν τα δικαιώματα και ξανατρέξτε: npx firebase deploy --only functions"

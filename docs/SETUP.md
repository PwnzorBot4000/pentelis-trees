# Εγκατάσταση στο Google Cloud / Firebase

Εκτιμώμενο κόστος για αυτόν τον όγκο: πρακτικά 0 € (δωρεάν όρια Firestore, Functions, Hosting, Maps).
Χρειάζεται όμως λογαριασμός χρέωσης (πλάνο Blaze) για Functions, Cloud Scheduler και Storage.

## 1. Project

1. https://console.firebase.google.com → **Add project** (π.χ. `pentelis-trees`). Το Google Analytics δεν χρειάζεται.
2. **Upgrade → Blaze** και σύνδεση λογαριασμού χρέωσης.
3. Google Cloud Console → **Billing → Budgets & alerts**: προϋπολογισμός π.χ. 5 € με ειδοποιήσεις στο 50/90/100%.

## 2. Υπηρεσίες Firebase

1. **Firestore Database → Create database**, production mode, τοποθεσία **`europe-west1`** (ίδια με τις
   Functions — απαραίτητο για τους triggers).
2. **Storage → Get started**, ίδια τοποθεσία. Μετά ρυθμίστε CORS, ώστε ο browser να μπορεί να διαβάσει τα
   GeoJSON των επιπέδων (χωρίς αυτό οι περίμετροι πυρκαγιών δεν εμφανίζονται στον χάρτη). Αν το project ή
   το domain σας έχει άλλο όνομα, διορθώστε πρώτα τα origins στο `storage-cors.json`:
   ```sh
   gcloud storage buckets update gs://<project-id>.firebasestorage.app --cors-file=storage-cors.json
   ```
3. **Authentication → Sign-in method → Google → Enable**. Στα *Authorized domains* προσθέστε το δικό σας
   domain αν χρησιμοποιήσετε άλλο από `<project>.web.app`.
4. **Project settings → Your apps → Web app (</>)**: καταχωρίστε εφαρμογή και αντιγράψτε τις τιμές στο
   `web/.env.production.local` (`VITE_FIREBASE_*`), με `VITE_USE_EMULATORS=false`. Αυτό το αρχείο διαβάζει
   μόνο το build (άρα και το deploy)· για τοπική ανάπτυξη με emulators υπάρχει το `web/.env.development.local`
   (βλ. `web/.env.example`). Όχι σκέτο `web/.env.local`: το διαβάζουν και οι δύο λειτουργίες.

## 3. Google Maps

1. Google Cloud Console (ίδιο project) → **APIs & Services → Library → Maps JavaScript API → Enable**.
2. **Credentials → Create credentials → API key**, και μετά **Edit**:
   - *Application restrictions*: Websites → `https://<project>.web.app/*`, `https://<project>.firebaseapp.com/*`,
     `http://localhost:5173/*`
   - *API restrictions*: μόνο Maps JavaScript API
3. **APIs & Services → Maps JavaScript API → Quotas**: ημερήσιο όριο φορτώσεων χάρτη (π.χ. 300/ημέρα),
   ώστε να μην ξεπεραστεί ποτέ το δωρεάν μηνιαίο όριο.
4. Το κλειδί μπαίνει στο `web/.env.production.local` ως `VITE_GOOGLE_MAPS_API_KEY` (και στο
   `web/.env.development.local`, αν θέλετε χάρτη Google και τοπικά). Είναι δημόσιο (φαίνεται στον
   browser)· η προστασία είναι οι περιορισμοί του βήματος 2.

## 4. Ανάπτυξη

```sh
npm run install:all
npx firebase login
npx firebase use --add          # διαλέξτε το project, alias: default
npx firebase deploy             # rules, indexes, functions, hosting
```

Η πρώτη ανάπτυξη Functions ενεργοποιεί αυτόματα τα APIs που χρειάζονται (Cloud Build, Artifact Registry,
Cloud Scheduler, Eventarc). Αν αποτύχει με μήνυμα για δικαιώματα Eventarc/Pub/Sub, περιμένετε λίγα λεπτά
και ξανατρέξτε το.

### Σφάλμα «Access to bucket gcf-v2-sources-… denied»

Σε νέα projects η Google δεν δίνει πλέον αυτόματα ρόλους στον default compute service account
(`<PROJECT_NUMBER>-compute@developer.gserviceaccount.com`). Αυτός ο λογαριασμός κάνει το build των
Functions, και τις εκτελεί. Ελέγξτε τι ρόλους έχει:

```sh
gcloud projects get-iam-policy <project-id> --flatten="bindings[].members" \
  --filter="bindings.members:serviceAccount:<PROJECT_NUMBER>-compute@developer.gserviceaccount.com" \
  --format="value(bindings.role)"
```

Αν δεν εμφανίζεται κανένας ρόλος (ή μόνο λίγοι), δώστε τους απαραίτητους και ξανατρέξτε το deploy:

```sh
gcloud auth login
scripts/grant-function-roles.sh <project-id>
npx firebase deploy --only functions
```

### Σφάλμα «internal» στην εφαρμογή / CORS 403 στην κονσόλα

Αν οι κλήσεις προς `https://europe-west1-<project>.cloudfunctions.net/...` αποτυγχάνουν με 403 και
«CORS header missing», το Cloud Run απορρίπτει το αίτημα πριν φτάσει στον κώδικα: λείπει ο `allUsers`
ως invoker. (Δεν είναι κενό ασφαλείας· οι functions ελέγχουν μόνες τους σύνδεση και ρόλο.)

```sh
gcloud run services get-iam-policy importeffislayer --region europe-west1 --project <project-id>
scripts/allow-public-callables.sh <project-id>
```

Αν το script αποτύχει με «…do not belong to a permitted customer», ο οργανισμός σας (Google Workspace)
επιβάλλει την πολιτική *Domain restricted sharing*. Δύο λύσεις:

- **Χωρίς διαχειριστή οργανισμού:** `scripts/allow-public-callables.sh <project-id> --no-iam`
  (απενεργοποιεί τον έλεγχο IAM του Cloud Run μόνο για αυτές τις 5 functions). Ελέγξτε μετά από κάθε
  `firebase deploy --only functions` ότι η εφαρμογή λειτουργεί· αν όχι, ξανατρέξτε το.
- **Με διαχειριστή οργανισμού:** IAM & Admin → Organization Policies → *Domain restricted sharing*
  (`iam.allowedPolicyMemberDomains`) → override για το project με «Allow all», και μετά το script χωρίς `--no-iam`.

## 5. Πρώτος διαχειριστής

1. Ανοίξτε την εφαρμογή και συνδεθείτε μία φορά με τον λογαριασμό Google σας.
2. Από το τερματικό:
   ```sh
   gcloud auth application-default login
   npm run set-admin -- you@example.com --project <project-id>
   ```
3. Αποσύνδεση και σύνδεση στην εφαρμογή. Οι επόμενοι διαχειριστές ορίζονται από **Ρυθμίσεις → Διαχειριστές**.

## 6. Αρχικά δεδομένα (μέσα από την εφαρμογή)

1. **Ρυθμίσεις → Επίπεδα → Εισαγωγή από EFFIS**: έτος 2024 → αναζήτηση → επιλέξτε την πυρκαγιά της
   11/08/2024 (~10.971 ha) → εισαγωγή.
2. Προαιρετικά: παλαιότερες πυρκαγιές (EFFIS από 2016, ή αρχεία για παλαιότερες) για να φαίνονται οι
   επανειλημμένα καμένες εκτάσεις.
3. **Λίστα δράσεων → Έλεγχος πηγών τώρα**.

## 7. Προαιρετικά

### NDVI μέσω Google Earth Engine (δωρεάν για μη εμπορική χρήση)

1. https://code.earthengine.google.com/register → καταχώριση του **ίδιου** Cloud project για μη εμπορική χρήση.
2. Ενεργοποίηση **Earth Engine API** στο project.
3. IAM: στον service account των Functions (`<PROJECT_NUMBER>-compute@developer.gserviceaccount.com`)
   δώστε τους ρόλους **Earth Engine Resource Viewer** και **Service Usage Consumer**.
4. `functions/.env`: `NDVI_ENABLED=true` και `npx firebase deploy --only functions`.

Υπολογίζεται μόνο για εκτάσεις με **ακριβή όρια** (πολύγωνο). Ο μηνιαίος υπολογισμός τρέχει τη 2η κάθε
μήνα· για μια νέα έκταση υπάρχει κουμπί «Υπολογισμός NDVI τώρα» στη σελίδα της (διαχειριστές). Χειροκίνητη
εκτέλεση για όλες: Cloud Scheduler → `firebase-schedule-monthlyNdvi-europe-west1` → Force run· στα logs της
`monthlyNdvi` εμφανίζεται «NDVI ενημερώθηκε» με τον αριθμό εκτάσεων (0 = καμία έκταση με όρια).

Τοπικά (emulators): `gcloud auth application-default login` και `CLOUD_PROJECT=<project-id>` στο
`functions/.env.local`.

### Ανάλυση εγγράφων με AI (Gemini μέσω Vertex AI)

Διαβάζει το PDF κάθε νέας εργασίας από τη Διαύγεια (ή το άρθρο, για ειδήσεις) και προτείνει καταχώριση:
κατηγορία (φύτευση, έγκριση εθελοντικής αναδάσωσης, κήρυξη αναδασωτέας κ.λπ.), φορέα, εμβαδόν, επόμενο βήμα,
και όρια από πίνακες συντεταγμένων ΕΓΣΑ87 (ακόμα και σε σκαναρισμένα τοπογραφικά). Τα όρια ελέγχονται
αυτόματα με το εμβαδόν της απόφασης. Κόστος: λίγα σεντς ανά έγγραφο.

1. Ο λογαριασμός χρέωσης πρέπει να είναι πλήρης (όχι δωρεάν δοκιμή): Billing → *Activate full account*.
2. Ενεργοποίηση API και ρόλος στον service account των Functions:
   ```sh
   gcloud services enable aiplatform.googleapis.com --project <project-id>
   gcloud projects add-iam-policy-binding <project-id> \
     --member=serviceAccount:<PROJECT_NUMBER>-compute@developer.gserviceaccount.com --role=roles/aiplatform.user
   ```
   (Το `scripts/grant-function-roles.sh` περιλαμβάνει πλέον αυτόν τον ρόλο.)
3. `npx firebase deploy --only functions,firestore:rules,hosting`
4. Στην εφαρμογή: **Ρυθμίσεις → Ανάλυση με AI → Αυτόματη ανάλυση νέων εργασιών**. Για υπάρχουσες εργασίες,
   κουμπί «Ανάλυση με AI» στη Λίστα δράσεων.

Τα μοντέλα καλούνται από το *global* endpoint του Vertex AI, γιατί τα νεότερα Gemini δεν διατίθενται στο
`europe-west1`. Αυτό σημαίνει ότι η επεξεργασία μπορεί να γίνει εκτός ΕΕ· τα έγγραφα είναι ούτως ή άλλως
δημόσια (Διαύγεια, ειδήσεις).

Τοπική δοκιμή με πραγματικό Gemini: `gcloud auth application-default login`, `CLOUD_PROJECT=<project-id>`
στο `functions/.env.local`, emulators σε λειτουργία, και `npm run test:ai`.

### Sentinel-2 ανά μήνα (Copernicus Data Space)

1. Λογαριασμός στο https://dataspace.copernicus.eu.
2. Sentinel Hub Dashboard → **Configuration Utility → New configuration** (π.χ. από το πρότυπο
   «Simple Sentinel-2 L2A»), με layer `TRUE_COLOR`.
3. Το *Instance ID* μπαίνει στο `web/.env.production.local` ως `VITE_CDSE_INSTANCE_ID` (και `VITE_CDSE_LAYER` αν
   το layer έχει άλλο όνομα). Μετά: `npx firebase deploy --only hosting`.

Το υπόβαθρο εμφανίζεται ως «Sentinel-2 ανά μήνα» με επιλογή μήνα. Δεν έχει δοκιμαστεί με πραγματικό instance.

### Google Alerts

https://www.google.com/alerts → π.χ. «αναδάσωση Πεντέλη» → *Εμφάνιση επιλογών* → *Παράδοση σε: Ροή RSS*.
Επικολλήστε τον σύνδεσμο της ροής στις **Ρυθμίσεις → Ροές ειδήσεων**.

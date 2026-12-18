---
name: emulator-tests
description: Τοπικές δοκιμές της εφαρμογής στους Firebase emulators (unit, e2e, προαιρετικά AI). Χρήση όταν ζητείται να δοκιμαστεί/επαληθευτεί μια αλλαγή σε functions, κανόνες ασφαλείας ή ροές της εφαρμογής.
---

# Δοκιμές στους Firebase emulators

Χρειάζονται Node 22 και Java. Όλες οι εντολές από τη ρίζα του repo.

## 1. Unit tests και τύποι (πάντα)

```sh
npm --prefix functions test          # build + node:test
npx --prefix web tsc -b              # τύποι web
```

## 2. Emulators — ΧΩΡΙΣ τα δεδομένα του χρήστη

Μην τρέξετε `npm run emulators`: φορτώνει και **αντικαθιστά** το `emulator-data/` του χρήστη. Ξεκινήστε καθαρά,
στο παρασκήνιο, με έξοδο σε αρχείο:

```sh
npm --prefix functions run build
npx firebase emulators:start --project demo-pentelis-trees --only auth,firestore,storage,functions > <log> 2>&1
```

Περιμένετε το `All emulators ready` στο log (until-loop, όχι σκέτο sleep). Αν το log ζητά τιμή για
παράμετρο (π.χ. `Enter a boolean value for NDVI_ENABLED`), λείπει το `functions/.env`.

Μετά από αλλαγές στις functions: `npm --prefix functions run build` — ο emulator φορτώνει ξανά μόνος του. Αν
αλλάξει περιοχή/όνομα function, επανεκκινήστε τους emulators (οι παλιές διαδρομές μένουν).

## 3. Δεδομένα και δοκιμή από άκρη σε άκρη

```sh
npm run seed -- --demo      # πυρκαγιά από EFFIS (διαδίκτυο), δείγμα εκτάσεων, δοκιμαστική πολυγωνική έκταση
npm run seed -- --fire 2022-07-19   # προαιρετικά: και παλαιότερη πυρκαγιά (σταυρωτή διαγράμμιση όπου επικαλύπτονται)
npm run test:e2e            # κανόνες, ρόλοι, EFFIS, Διαύγεια, αναζήτηση προς τα πίσω, έγκριση αναφορών
```

Το `test:e2e` απενεργοποιεί την ανάλυση AI στην αρχή (καμία χρέωση). Χρειάζεται διαδίκτυο (EFFIS, Διαύγεια).
Αν αποτύχει μόνο ο έλεγχος triggers (γεγονός/summary), δείτε το log για καθυστερημένες εκτελέσεις πριν
υποθέσετε bug.

## 4. AI με πραγματικό Gemini (μόνο αν το ζητήσει ο χρήστης — κοστίζει λίγα σεντς)

Προϋποθέσεις: `gcloud auth application-default login`, και `CLOUD_PROJECT=<project>` στο
`functions/.env.local` (δεν μπαίνει στο git). Μετά: `npm run test:ai` (3 πραγματικές αποφάσεις).
Το ίδιο ισχύει για τον NDVI (Earth Engine, δωρεάν για μη εμπορική χρήση): ένα script που καλεί
`computeAreaNdvi` από το `functions/lib/ndvi.js` με `FIRESTORE_EMULATOR_HOST` γράφει στον emulator.

## 5. Οπτικός έλεγχος (προαιρετικά)

Το `web/.env.local` του χρήστη έχει συνήθως τη ρύθμιση **παραγωγής** — μην το αλλάζετε. Δώστε τις ρυθμίσεις
των emulators ως μεταβλητές περιβάλλοντος (υπερισχύουν του `.env.local` στο Vite):

```sh
cd web && VITE_USE_EMULATORS=true VITE_FIREBASE_PROJECT_ID=demo-pentelis-trees \
  VITE_FIREBASE_STORAGE_BUCKET=demo-pentelis-trees.appspot.com VITE_FIREBASE_AUTH_DOMAIN=demo-pentelis-trees.firebaseapp.com \
  npx vite --port 5173 --strictPort
```

στο παρασκήνιο, και στιγμιότυπο με headless chromium (σκοτεινό θέμα: `--blink-settings=preferredColorScheme=0`), π.χ.
`chromium --headless=new --no-sandbox --window-size=1400,900 --virtual-time-budget=25000 --screenshot=<png> "http://localhost:5173/#/area/demo-polygon"`.
Χωρίς έγκυρο `VITE_GOOGLE_MAPS_API_KEY` ο χάρτης είναι σε λειτουργία ανάπτυξης (σκοτεινός) — αναμενόμενο. Σελίδες
διαχειριστή δεν φαίνονται έτσι (χρειάζονται σύνδεση Google).

## 6. Τερματισμός

Μην χρησιμοποιείτε `pkill -f <μοτίβο>` — ταιριάζει και το ίδιο το shell. Σταματήστε ανά PID:

```sh
for p in $(pgrep -f "[f]irebase emulators:start|[c]loud-firestore-emulator|[c]loud-storage-rules|[n]ode_modules/.bin/vite"); do kill $p; done
```

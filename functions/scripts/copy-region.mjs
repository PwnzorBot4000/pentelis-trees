// Αντιγράφει το region.json της ρίζας στο lib/, ώστε να ανεβαίνει μαζί με τις functions.
// Στο build του Cloud Build η ρίζα δεν υπάρχει· εκεί χρησιμοποιείται το αντίγραφο που ανέβηκε.
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';

const src = new URL('../../region.json', import.meta.url);
const dest = new URL('../lib/region.json', import.meta.url);
mkdirSync(new URL('../lib/', import.meta.url), { recursive: true });
if (existsSync(src)) copyFileSync(src, dest);
else if (!existsSync(dest)) {
  console.error('Δεν βρέθηκε το region.json');
  process.exit(1);
}

import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.GCLOUD_PROJECT ??= 'demo-test';
const { isRelevant } = await import('./diavgeia.js');
const { parseFeed } = await import('./feeds.js');
const { DEFAULT_CONFIG } = await import('./config.js');

test('Διαύγεια: κρατά σχετικές αποφάσεις', () => {
  const cfg = DEFAULT_CONFIG.diavgeia;
  assert.ok(isRelevant('Κήρυξη ως αναδασωτέας δασικού χαρακτήρα έκτασης ... Νέας Πεντέλης και Πεντέλης', cfg));
  assert.ok(isRelevant('Έγκριση 8ης Αναλυτικής Επιμέτρησης του έργου «ΕΘΝΙΚΟ ΣΧΕΔΙΟ ΑΝΑΔΑΣΩΣΗΣ – ΤΜΗΜΑ 2»', cfg));
  assert.ok(!isRelevant('Προμήθεια ειδών καθαριότητας Δήμου Πεντέλης', cfg));
  assert.ok(!isRelevant('Αναδάσωση στη Θάσο', cfg));
  assert.ok(isRelevant('Θεώρηση και Έγκριση Τεχνικής Έκθεσης Εθελοντικών εργασιών αναδάσωσης σε δημόσια έκταση στη θέση Διώνη Δήμου Πεντέλης', cfg));
  assert.ok(!isRelevant('Παραχώρηση της αίθουσας «Ιωάννης Καποδίστριας» Δ.Κ. Πεντέλης στον Σύλλογο Γονέων', cfg));
  assert.ok(!isRelevant('Μελέτη Αποκατάστασης βατότητας Δασικού Οδικού Δικτύου στην περιοχή αρμοδιότητας Δασαρχείου Πεντέλης', cfg));
  // Πραγματικές αποφάσεις από την αναζήτηση προς τα πίσω
  assert.ok(isRelevant('Κήρυξη ως αναδασωτέας έκτασης συνολικού εμβαδού 10.569 τ.μ. λόγω εκχέρσωσης, στη θέση «Αγία Μαρίνα», των Δ.Ε. Νέας Πεντέλης και Δ.Ε. Μελισσίων', cfg));
  assert.ok(isRelevant('ΠΡΑΞΗ ΟΡΙΣΜΟΥ ΑΝΑΔΟΧΟΥ ΑΠΟΚΑΤΑΣΤΑΣΗΣ & ΑΝΑΔΑΣΩΣΗΣ της HELLENiQ ENERGY ως Ανάδοχος Αποκατάστασης στη θέση «Μπύρζα» του Δήμου Πεντέλης', cfg));
  assert.ok(!isRelevant('Χρηματικό Ενταλμα Πληρωμής Α-2698 για :ΔΙΑΜΟΝΗ ΠΥΡΟΠΛΗΚΤΩΝ ΔΗΜΟΤΩΝ ΔΗΜΟΥ ΠΕΝΤΕΛΗΣ ΚΑΤΆ ΤΗΝ ΠΥΡΚΑΓΙΑ ΑΥΓΟΥΣΤΟΥ 2024', cfg));
  assert.ok(!isRelevant('Κήρυξη ως αναδασωτέας έκτασης, λόγω πυρκαγιάς (23 Μαϊου 2025), συνολικού εμβαδού 15.150,18 τμ. στη θέση «Μελίσσια» περιφέρειας Δήμου Ασπροπύργου', cfg));
});

test('ροές: RSS και Atom (Google Alerts)', () => {
  const rss = `<?xml version="1.0"?><rss><channel><item><title>Δενδροφύτευση στο Αστεροσκοπείο</title>
    <link>https://penteli.gov.gr/a</link><description><![CDATA[<p>Εθελοντές</p>]]></description></item></channel></rss>`;
  assert.deepEqual(parseFeed(rss)[0], { title: 'Δενδροφύτευση στο Αστεροσκοπείο', link: 'https://penteli.gov.gr/a', summary: 'Εθελοντές', date: null });
  const atom = `<feed xmlns="http://www.w3.org/2005/Atom"><entry><title type="html">Αναδάσωση &lt;b&gt;Πεντέλη&lt;/b&gt;</title>
    <link href="https://www.google.com/url?rct=j&amp;url=https://example.gr/x&amp;ct=ga"/><content type="html">κείμενο</content>
    <published>2026-11-01T00:00:00Z</published></entry></feed>`;
  const [item] = parseFeed(atom);
  assert.equal(item.link, 'https://example.gr/x');
  assert.equal(item.title, 'Αναδάσωση Πεντέλη');
});

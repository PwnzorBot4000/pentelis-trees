import { setGlobalOptions } from 'firebase-functions/v2';

// Πρέπει να εκτελεστεί πριν οριστεί οποιαδήποτε function: εισάγεται πρώτο στο index.ts και στο admin.ts.
setGlobalOptions({ region: 'europe-west1', maxInstances: 3 });

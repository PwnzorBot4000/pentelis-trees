import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validatePolygons, type ExtractedPolygon } from './geometry.js';

// Απόφαση 96ΨΩ4653Π8-ΕΘΙ (Αγία Μαρίνα, Πεντέλη): 10.569 τ.μ., 19 κορυφές ΕΓΣΑ87
const xy = [[486370.7687,4211292.1889],[486341.6587,4211326.6369],[486373,4211359],[486441,4211385],[486484.5979,4211395.0503],[486579,4211403],[486596,4211391],[486643,4211384],[486667,4211390],[486707,4211388],[486730,4211411],[486741.1542,4211403.1542],[486713,4211375],[486671,4211377],[486624.4592,4211373.336],[486566,4211378],[486521,4211381],[486486,4211369],[486416,4211326]];
const fill = [[486558.9929,4211381],[486550.2087,4211393.6171],[486542.9062,4211394.5696],[486528.7245,4211393.8288],[486509.6667,4211391.4571],[486508.3192,4211394.9149],[486527,4211397],[486540,4211398],[486550,4211398],[486553.1721,4211398.4854],[486558,4211389],[486562.1103,4211383.5196]];
const poly = (label: string, pts: number[][]): ExtractedPolygon => ({ label, vertices: pts.map(([x, y], i) => ({ id: String(i + 1), x, y })) });
const BBOX: [number, number, number, number] = [23.7, 37.95, 24.1, 38.25];

test('σωστή μεταγραφή: επιλέγεται το πολύγωνο που συμφωνεί με το εμβαδόν', () => {
  const v = validatePolygons([poly('επιχωμάτωση', fill), poly('κύριο', xy)], 10569, BBOX);
  assert.equal(v.verified, true);
  assert.equal(v.chosen, 1);
  const ring = JSON.parse(v.geometry!).coordinates[0];
  assert.equal(ring.length, 20);
  assert.ok(Math.abs(ring[0][1] - 38.05186) < 1e-4 && Math.abs(ring[0][0] - 23.84636) < 1e-4);
});

test('ένα λάθος ψηφίο εντοπίζεται', () => {
  const bad = xy.map((p) => [...p]);
  bad[6][1] = 4211491; // 4211391 → 4211491
  const v = validatePolygons([poly('κύριο', bad)], 10569, BBOX);
  assert.equal(v.verified, false);
  assert.match(v.message, /ΔΕΝ συμφωνούν/);
});

test('αντεστραμμένα x/y διορθώνονται', () => {
  const v = validatePolygons([poly('κύριο', xy.map(([x, y]) => [y, x]))], 10569, BBOX);
  assert.equal(v.verified, true);
});

test('χωρίς συντεταγμένες', () => {
  const v = validatePolygons([], 15000, BBOX);
  assert.equal(v.geometry, null);
  assert.equal(v.verified, false);
});

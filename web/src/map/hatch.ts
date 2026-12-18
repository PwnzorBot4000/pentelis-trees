import type { FeatureCollection, Position } from 'geojson';

/** Ένα επίπεδο προς διαγράμμιση: τα πολύγωνά του και το χρώμα της ρίγας «/». */
export interface HatchLayer {
  data: FeatureCollection;
  color: string;
}

export interface HatchOverlay {
  /** Επίπεδα από το παλαιότερο στο νεότερο (το νεότερο σχεδιάζεται από πάνω). */
  setLayers(layers: HatchLayer[]): void;
  setMap(map: google.maps.Map | null): void;
}

const SPACING = 8; // πλευρά του πλακιδίου σε pixel οθόνης· οι ρίγες απέχουν κάθετα SPACING/√2
const LINE_WIDTH = SPACING / Math.SQRT2 / 3; // ρίγα = 1/3 της απόστασης
const OPACITY = 0.75;

type Rings = google.maps.LatLng[][];

function toRings(fc: FeatureCollection): Rings[] {
  const toLatLngs = (ring: Position[]) => ring.map(([lng, lat]) => new google.maps.LatLng(lat, lng));
  const out: Rings[] = [];
  for (const f of fc.features) {
    const g = f.geometry;
    if (g?.type === 'Polygon') out.push(g.coordinates.map(toLatLngs));
    else if (g?.type === 'MultiPolygon') g.coordinates.forEach((p) => out.push(p.map(toLatLngs)));
  }
  return out;
}

/** Πλακίδιο μοτίβου με διαγώνια γραμμή: «/» ή «\». */
function hatchTile(color: string, dir: 1 | -1, size: number, width: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.beginPath();
  // Και τα γειτονικά αντίγραφα, ώστε οι γωνίες να ενώνονται χωρίς κενά
  for (const k of [-1, 0, 1]) {
    if (dir === 1) { ctx.moveTo(k * size, size); ctx.lineTo(k * size + size, 0); }
    else { ctx.moveTo(k * size, 0); ctx.lineTo(k * size + size, size); }
  }
  ctx.stroke();
  return c;
}

/**
 * Διαγράμμιση πυρκαγιών σε canvas κάτω από τα υπόλοιπα επίπεδα (το google.maps.Data δεν έχει μοτίβα).
 * Κάθε επίπεδο παίρνει ρίγες «/» στο χρώμα του· όπου επικαλύπτονται δύο ή περισσότερα, προστίθενται
 * ρίγες «\» στο `overlapColor`, ώστε τα σημεία που κάηκαν πολλές φορές να φαίνονται σταυρωτά.
 */
export function createHatchOverlay(overlapColor: string): HatchOverlay {
  class Overlay extends google.maps.OverlayView {
    private canvas = document.createElement('canvas');
    // Βοηθητικά canvas: ένωση των μέχρι τώρα επιπέδων, επικαλύψεις, τρέχον επίπεδο, πρόχειρο
    private union = document.createElement('canvas');
    private overlap = document.createElement('canvas');
    private current = document.createElement('canvas');
    private scratch = document.createElement('canvas');
    private layers: { rings: Rings[]; color: string }[] = [];
    private listener: google.maps.MapsEventListener | null = null;
    private frame = 0;

    onAdd() {
      Object.assign(this.canvas.style, { position: 'absolute', pointerEvents: 'none', opacity: String(OPACITY) });
      // mapPane: πάνω από τα πλακίδια, κάτω από τα πολύγωνα των εκτάσεων
      this.getPanes()?.mapPane.appendChild(this.canvas);
      // Κατά το σύρσιμο η Maps δεν καλεί draw(), αλλά νέο κομμάτι του χάρτη μπαίνει στην οθόνη
      this.listener = (this.getMap() as google.maps.Map).addListener('bounds_changed', () => this.schedule());
    }

    onRemove() {
      this.listener?.remove();
      cancelAnimationFrame(this.frame);
      this.frame = 0;
      this.canvas.remove();
    }

    setLayers(layers: HatchLayer[]) {
      this.layers = layers.map((l) => ({ rings: toRings(l.data), color: l.color }));
      this.schedule();
    }

    private schedule() {
      if (this.frame) return;
      this.frame = requestAnimationFrame(() => {
        this.frame = 0;
        this.draw();
      });
    }

    draw() {
      const map = this.getMap() as google.maps.Map | null;
      const proj = this.getProjection();
      if (!map || !proj) return;
      const div = map.getDiv();
      const dpr = window.devicePixelRatio || 1;
      const w = Math.ceil(div.clientWidth * dpr);
      const h = Math.ceil(div.clientHeight * dpr);
      const corner = proj.fromContainerPixelToLatLng(new google.maps.Point(0, 0));
      if (!corner || !w || !h) return;
      // Το canvas καλύπτει ακριβώς την ορατή περιοχή
      const origin = proj.fromLatLngToDivPixel(corner)!;
      Object.assign(this.canvas.style, {
        left: `${origin.x}px`, top: `${origin.y}px`, width: `${div.clientWidth}px`, height: `${div.clientHeight}px`,
      });
      for (const c of [this.canvas, this.union, this.overlap, this.current, this.scratch]) {
        if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
      }
      const main = this.canvas.getContext('2d')!;
      const union = this.union.getContext('2d')!;
      const overlap = this.overlap.getContext('2d')!;
      const current = this.current.getContext('2d')!;
      const scratch = this.scratch.getContext('2d')!;
      for (const ctx of [main, union, overlap]) ctx.clearRect(0, 0, w, h);

      // Οι ρίγες «κολλάνε» στον χάρτη και δεν γλιστρούν όταν ξανασχεδιάζεται σε άλλη θέση
      const shift = new DOMMatrix().translate(-origin.x * dpr, -origin.y * dpr);
      const pattern = (color: string, dir: 1 | -1) => {
        const p = main.createPattern(hatchTile(color, dir, Math.round(SPACING * dpr), LINE_WIDTH * dpr), 'repeat')!;
        p.setTransform(shift);
        return p;
      };
      // Μοτίβο μόνο μέσα στη μάσκα `mask`, πάνω στο κύριο canvas
      const paintMasked = (fill: CanvasPattern, mask: HTMLCanvasElement) => {
        scratch.globalCompositeOperation = 'source-over';
        scratch.clearRect(0, 0, w, h);
        scratch.fillStyle = fill;
        scratch.fillRect(0, 0, w, h);
        scratch.globalCompositeOperation = 'destination-in';
        scratch.drawImage(mask, 0, 0);
        main.drawImage(this.scratch, 0, 0);
      };

      for (const layer of this.layers) {
        // Μάσκα του επιπέδου (evenodd ανά πολύγωνο για τις τρύπες· τα πολύγωνα μεταξύ τους ενώνονται)
        current.clearRect(0, 0, w, h);
        current.fillStyle = '#000';
        for (const polygon of layer.rings) {
          current.beginPath();
          for (const ring of polygon) {
            ring.forEach((ll, i) => {
              const p = proj.fromLatLngToContainerPixel(ll)!;
              if (i === 0) current.moveTo(p.x * dpr, p.y * dpr);
              else current.lineTo(p.x * dpr, p.y * dpr);
            });
            current.closePath();
          }
          current.fill('evenodd');
        }
        // επικαλύψεις |= τρέχον ∩ ένωση
        scratch.globalCompositeOperation = 'source-over';
        scratch.clearRect(0, 0, w, h);
        scratch.drawImage(this.current, 0, 0);
        scratch.globalCompositeOperation = 'destination-in';
        scratch.drawImage(this.union, 0, 0);
        overlap.drawImage(this.scratch, 0, 0);
        union.drawImage(this.current, 0, 0);

        paintMasked(pattern(layer.color, 1), this.current);
      }
      paintMasked(pattern(overlapColor, -1), this.overlap);
    }
  }
  return new Overlay();
}

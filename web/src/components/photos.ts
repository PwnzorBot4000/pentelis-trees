import exifr from 'exifr';

/**
 * Συντεταγμένες GPS από τα EXIF της φωτογραφίας, αν υπάρχουν. Σημείωση: ορισμένοι
 * browsers κινητών αφαιρούν τη θέση όταν επιλέγεται φωτογραφία από τη συλλογή.
 */
export async function readPhotoLocation(file: File): Promise<{ lat: number; lng: number } | null> {
  try {
    const gps = await exifr.gps(file);
    if (gps && Number.isFinite(gps.latitude) && Number.isFinite(gps.longitude)) return { lat: gps.latitude, lng: gps.longitude };
  } catch {
    /* χωρίς EXIF */
  }
  return null;
}

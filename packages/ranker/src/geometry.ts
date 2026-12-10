import type { LatLng } from "./types.js";

export function centroid(points: LatLng[]): LatLng {
  if (points.length === 0) throw new Error("centroid() needs at least one point");
  const sum = points.reduce(
    (acc, p) => ({ lat: acc.lat + p.lat, lng: acc.lng + p.lng }),
    { lat: 0, lng: 0 },
  );
  return { lat: sum.lat / points.length, lng: sum.lng / points.length };
}

export function bounds(points: LatLng[]): { minLat: number; maxLat: number; minLng: number; maxLng: number } {
  const lats = points.map((p) => p.lat);
  const lngs = points.map((p) => p.lng);
  return {
    minLat: Math.min(...lats),
    maxLat: Math.max(...lats),
    minLng: Math.min(...lngs),
    maxLng: Math.max(...lngs),
  };
}

/**
 * Candidate midpoint locations: the members themselves, the plain centroid,
 * every pairwise midpoint, plus a coarse lattice over the bounding box so the
 * minimax search is not limited to a handful of points.
 *
 * The lattice is deliberately coarse (a 7x7 box is 49 points). The minimax
 * objective is flat near the optimum, so a finer grid buys nothing but more
 * coordinates in the router request — and the public OSRM demo rejects or
 * throttles large tables.
 */
export function midpointCandidates(points: LatLng[], gridPoints = 49): LatLng[] {
  const out: LatLng[] = [...points, centroid(points)];
  for (let i = 0; i < points.length; i += 1) {
    for (let j = i + 1; j < points.length; j += 1) {
      out.push({
        lat: (points[i].lat + points[j].lat) / 2,
        lng: (points[i].lng + points[j].lng) / 2,
      });
    }
  }

  const box = bounds(points);
  const spanLat = Math.max(box.maxLat - box.minLat, 0.006) * 1.15;
  const spanLng = Math.max(box.maxLng - box.minLng, 0.006) * 1.15;
  const center = centroid(points);
  const side = Math.max(3, Math.floor(Math.sqrt(gridPoints)));
  for (let i = 0; i < side; i += 1) {
    for (let j = 0; j < side; j += 1) {
      out.push({
        lat: center.lat - spanLat / 2 + (spanLat * i) / (side - 1),
        lng: center.lng - spanLng / 2 + (spanLng * j) / (side - 1),
      });
    }
  }
  return out;
}

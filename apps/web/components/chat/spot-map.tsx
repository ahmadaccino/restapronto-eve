"use client";

import "maplibre-gl/dist/maplibre-gl.css";
import "./spot-map.css";

import * as React from "react";
import type { FindSpotsResult } from "@rp/ranker";
import { AttributionControl, LngLatBounds, Map as MapLibre, Marker, NavigationControl } from "maplibre-gl";

import { originLabel } from "@/components/chat/types";

/**
 * OpenFreeMap's light style: no key and no request limit. CARTO's free tiles,
 * the usual choice for this look, now come back stamped "API key required".
 */
const STYLE = "https://tiles.openfreemap.org/styles/positron";
const SPOT_ZOOM = 13;

/** Names come from the open web, so they are set as text and never as HTML. */
function pin(tag: "button" | "span", className: string, text = ""): HTMLElement {
  const element = document.createElement(tag);
  element.className = className;
  // MapLibre positions the outer element, so ours can scale without moving.
  const face = document.createElement("span");
  face.textContent = text;
  element.append(face);
  return element;
}

const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Missing on locked-down and very old browsers. */
function hasWebGL(): boolean {
  return document.createElement("canvas").getContext("webgl2") !== null;
}

export default function SpotMap({
  result,
  selectedSpot,
  onSelect,
  bottomInset,
  creditCorner,
}: {
  result: FindSpotsResult;
  selectedSpot: string | null;
  onSelect: (spotId: string) => void;
  /** Pixels at the bottom that cards sit on top of. */
  bottomInset: number;
  /** Where the map credit goes, clear of any cards. */
  creditCorner: "bottom-right" | "top-left";
}) {
  const container = React.useRef<HTMLDivElement>(null);
  const mapRef = React.useRef<MapLibre | null>(null);
  const pins = React.useRef(new Map<string, HTMLElement>());
  const [supported] = React.useState(hasWebGL);
  const select = React.useEffectEvent(onSelect);
  const inset = React.useEffectEvent(() => bottomInset);
  const credit = React.useEffectEvent(() => creditCorner);

  React.useEffect(() => {
    if (!container.current) return;
    const spotPins = pins.current;
    const bounds = new LngLatBounds();
    for (const point of [...result.origins, ...result.spots]) bounds.extend([point.lng, point.lat]);

    const map = new MapLibre({
      container: container.current,
      style: STYLE,
      bounds,
      fitBoundsOptions: { padding: { top: 90, left: 70, right: 70, bottom: inset() }, maxZoom: 14 },
      attributionControl: false,
      dragRotate: false,
      pitchWithRotate: false,
    });
    mapRef.current = map;
    map.touchZoomRotate.disableRotation();
    map.addControl(new NavigationControl({ showCompass: false }), "top-left");
    map.addControl(new AttributionControl({ compact: true }), credit());

    const place = (element: HTMLElement, point: { lat: number; lng: number }) =>
      new Marker({ element }).setLngLat([point.lng, point.lat]).addTo(map);

    if (result.origins.length > 1) place(pin("span", "rp-pin rp-pin-midpoint"), result.midpoint);
    for (const origin of result.origins) place(pin("span", "rp-pin rp-pin-origin", originLabel(origin)), origin);
    // Placed last to first, so the best spot ends up on top.
    for (const spot of [...result.spots].reverse()) {
      const element = pin("button", "rp-pin rp-pin-spot", String(spot.rank));
      element.addEventListener("click", () => select(spot.id));
      place(element, spot);
      element.setAttribute("aria-label", `${spot.rank}. ${spot.name}`);
      spotPins.set(spot.id, element);
    }

    return () => {
      spotPins.clear();
      mapRef.current = null;
      map.remove();
    };
  }, [result]);

  React.useEffect(() => {
    for (const [id, element] of pins.current) element.toggleAttribute("data-active", id === selectedSpot);
    const map = mapRef.current;
    const spot = result.spots.find((entry) => entry.id === selectedSpot);
    if (!map || !spot) return;
    map.flyTo({
      center: [spot.lng, spot.lat],
      zoom: Math.max(map.getZoom(), SPOT_ZOOM),
      // Centre it in the part of the map that no card covers.
      offset: [0, -inset() / 2],
      duration: reducedMotion() ? 0 : 900,
    });
  }, [selectedSpot, result]);

  if (!supported) {
    return (
      <p className="grid size-full place-items-center bg-black/4 p-8 text-center text-[15px] text-black/60">
        This browser can’t draw the map. The Directions links still work.
      </p>
    );
  }
  return <div ref={container} data-testid="spot-map" className="size-full bg-[#f2f3f0]" />;
}

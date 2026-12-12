"use client";

import "mapbox-gl/dist/mapbox-gl.css";

import { MapTerrainLayers } from "@actiontokens/map/terrain";
import { useTheme } from "next-themes";
import type { IControl } from "mapbox-gl";
import { forwardRef, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import MapGL, { useControl, useMap, type MapProps, type MapRef } from "react-map-gl/mapbox";

import { mapStylePath, type DesignRef } from "@actiontokens/map-style";
import { cn } from "@actiontokens/ui/lib/cn";

import { MAPBOX_TOKEN } from "../mapbox";
import { DrawNotes } from "./draw-notes";
import { OverlayDrawings } from "./overlay-drawings";
import { MapControlStack } from "./map-control-stack";
import { MapControlStackContext } from "./map-control-stack-context";
import {
  isStandardStyle,
  mapStyleFor,
  useIsClient,
  useMapBase,
  useMapMode,
  useMapTerrain,
  type MapMode,
} from "./map-mode";
import { DEFAULT_PREVIEW, MapStylePanel, type PreviewView } from "./map-style-panel";
import { UserLocationLayer } from "./user-location";

type Corner = "top-left" | "top-right" | "bottom-left" | "bottom-right";

export const WORLD_VIEW = { latitude: 22.55, longitude: 0, zoom: 2.4 };

/** How far the 3D map is tilted by default, and the most it can be tilted. */
const TILT_3D = 45;
const MAX_PITCH_3D = 62;

/** Lucide's "layers" icon, for the Layers button (plain HTML). */
const LAYERS_ICON =
  '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="margin:auto"><path d="M12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83z"/><path d="M2 12a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 12"/><path d="M2 17a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 17"/></svg>';

/**
 * Mapbox only resizes its canvas with the window. Keep it filling its box when
 * the box itself changes size (layout settling, panels opening), or part of the
 * map stays blank.
 */
function FollowContainerSize() {
  const { current } = useMap();
  useEffect(() => {
    const map = current?.getMap();
    if (!map) return;
    const observer = new ResizeObserver(() => map.resize());
    observer.observe(map.getContainer());
    return () => observer.disconnect();
  }, [current]);
  return null;
}

/** Tilts the map for 3D and lays it flat for 2D when the mode is switched. */
function ApplyMapMode({ mode }: { mode: MapMode }) {
  const { current } = useMap();
  const first = useRef(true);
  useEffect(() => {
    // The first run is the initial mode, which the map was created with.
    if (first.current) {
      first.current = false;
      return;
    }
    const map = current?.getMap();
    if (!map) return;
    // The maxPitch prop only catches up after this effect, and a flat map clamps any tilt to 0:
    // raise the limit first.
    map.setMaxPitch(mode === "3d" ? MAX_PITCH_3D : 0);
    map.easeTo({ pitch: mode === "3d" ? TILT_3D : 0, duration: 500 });
  }, [current, mode]);
  return null;
}

/** Terrain on the portal's maps: on when switched on in the Layers panel, or `force`d. */
function MapTerrain({ force }: { force: boolean }) {
  const on = useMapTerrain() || force;
  const standard = isStandardStyle(useMapMode(), useMapBase());
  return <MapTerrainLayers on={on} standard={standard} />;
}

/**
 * The corner buttons as one box: [locate, from a child layer] zoom in, zoom out. The Layers
 * button is its own box beside it. `children` are rendered with the stack available through
 * `useMapControlStack`.
 */
function MapControls({ position, children }: { position: Corner; children?: ReactNode }) {
  const { current } = useMap();
  const stack = useControl<MapControlStack>(() => new MapControlStack(), { position });

  useEffect(() => {
    const map = current?.getMap();
    const icon = '<span class="mapboxgl-ctrl-icon" aria-hidden="true"></span>';
    const update = () => {
      stack.set("zoomIn", {
        label: "Zoom in",
        html: icon,
        className: "mapboxgl-ctrl-zoom-in",
        onPress: () => map?.zoomIn(),
        disabled: map ? map.getZoom() >= map.getMaxZoom() : false,
      });
      stack.set("zoomOut", {
        label: "Zoom out",
        html: icon,
        className: "mapboxgl-ctrl-zoom-out",
        onPress: () => map?.zoomOut(),
        disabled: map ? map.getZoom() <= map.getMinZoom() : false,
      });
    };
    update();
    // Zoom buttons switch off at the ends of the zoom range, as Mapbox's own do.
    map?.on("zoomend", update);
    return () => void map?.off("zoomend", update);
  }, [stack, current]);

  return (
    <MapControlStackContext.Provider value={stack}>{children}</MapControlStackContext.Provider>
  );
}

/** The Layers button: its own box, next to (above, in a bottom corner) the zoom buttons. */
class LayersControl implements IControl {
  private el?: HTMLDivElement;
  constructor(private readonly press: { current: () => void }) {}
  onAdd() {
    const el = document.createElement("div");
    el.className = "mapboxgl-ctrl mapboxgl-ctrl-group";
    const button = document.createElement("button");
    button.type = "button";
    button.title = "Map layers";
    button.setAttribute("aria-label", "Map layers");
    button.setAttribute("data-layers-button", "");
    button.innerHTML = LAYERS_ICON;
    // Laid out and coloured like the zoom buttons (see MapControlStack).
    button.style.display = "flex";
    button.style.alignItems = "center";
    button.style.justifyContent = "center";
    button.style.color = "#111";
    button.addEventListener("click", () => this.press.current());
    el.appendChild(button);
    this.el = el;
    return el;
  }
  onRemove() {
    this.el?.remove();
  }
}

function LayersButton({ position, onPress }: { position: Corner; onPress: () => void }) {
  const press = useRef(onPress);
  useEffect(() => {
    press.current = onPress;
  });
  useControl(() => new LayersControl(press), { position });
  return null;
}

/**
 * The portal's one map, as in Wadzzo: Mapbox, themed, with the same token everywhere. Flat 2D (day /
 * night) by default; the Layers button by the zoom buttons picks the map type (Default, Streets,
 * Outdoors, Satellite, Light, Dark), 2D / 3D and terrain for every map. Children are react-map-gl
 * layers, markers and controls.
 *
 * `controls`: `true` is the full set (Locate, Zoom in, Zoom out and Layers); `"zoom"` only the zoom
 * buttons, for small pickers; `false` none. `locate` adds the blue puck and Locate button (on with
 * the full set).
 */
export const BaseMap = forwardRef<
  MapRef,
  Omit<MapProps, "mapboxAccessToken" | "mapStyle"> & {
    children?: ReactNode;
    className?: string;
    controls?: boolean | "zoom";
    /** The blue puck at your position and a Locate button; on by default with the full controls. */
    locate?: boolean;
    controlsPosition?: Corner;
    /** Lifts the bottom corners' buttons by this much (a CSS length), to sit above a button of the page's own. */
    controlsInset?: string;
    /** Show terrain whatever the Layers choice. */
    forceTerrain?: boolean;
    /**
     * The organization's live custom map (Map designs): its style replaces the map type, and the
     * Layers button and terrain are hidden. The map is made again when the version changes.
     */
    customMap?: { id: string; version: number; name: string } | null;
    /** Other layer designs whose drawings go on top of the look. */
    overlays?: readonly DesignRef[];
    /** False while the page is still finding out which style to show: nothing is drawn yet. */
    styleReady?: boolean;
  }
>(function BaseMap(
  {
    children,
    className,
    controls = true,
    locate,
    controlsPosition = "bottom-right",
    controlsInset,
    forceTerrain = false,
    customMap,
    overlays,
    styleReady = true,
    ...props
  },
  ref,
) {
  const { resolvedTheme } = useTheme();
  const mode = useMapMode();
  const base = useMapBase();
  // The Layers panel, opened at the current view (its previews show this place).
  const [layersAt, setLayersAt] = useState<PreviewView | null>(null);
  // A custom map imports Mapbox Standard; until its style has loaded, adding a source throws, so
  // children wait for `load`.
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const styleKey = customMap ? `${customMap.id}@${customMap.version}` : "base";
  const inner = useRef<MapRef | null>(null);
  // A new style remounts the map where the camera is now (swapping one under live layers throws).
  const keyed = useRef<{ key: string; view?: MapProps["initialViewState"] }>({ key: styleKey });
  if (keyed.current.key !== styleKey) {
    // A new style means a new map that hasn't loaded yet, even one that was loaded before
    // (switching away and back before the other finished).
    setLoadedKey(null);
    const m = inner.current;
    const c = m?.getCenter();
    keyed.current = {
      key: styleKey,
      view:
        m && c
          ? {
              longitude: c.lng,
              latitude: c.lat,
              zoom: m.getZoom(),
              bearing: m.getBearing(),
              pitch: m.getPitch(),
            }
          : undefined,
    };
  }
  const setRef = (m: MapRef | null) => {
    inner.current = m;
    if (typeof ref === "function") ref(m);
    else if (ref) ref.current = m;
  };
  const toggleLayers = () =>
    setLayersAt((open) => {
      if (open) return null;
      const m = inner.current;
      const c = m?.getCenter();
      return c ? { lng: c.lng, lat: c.lat, zoom: m!.getZoom() } : DEFAULT_PREVIEW;
    });
  // Wait for the browser so the map is created with the real theme and mode;
  // swapping the style while it loads breaks Mapbox Standard.
  const mounted = useIsClient();
  if (!mounted || !resolvedTheme || !styleReady)
    return <div className={cn("relative size-full", className)} />;

  const is3d = mode === "3d";
  const full = controls === true;
  const withLocate = locate ?? full;
  const { initialViewState: given, maxPitch, onLoad, ...rest } = props;
  const initialViewState = keyed.current.view ?? given;
  const theme = resolvedTheme === "dark" ? "dark" : "light";
  // Layers added before the style has loaded throw "Style is not done loading".
  const ready = loadedKey === styleKey;
  return (
    <div
      className={cn(
        "relative size-full",
        controlsInset &&
          "[&_.mapboxgl-ctrl-bottom-left]:pb-(--ctrl-inset) [&_.mapboxgl-ctrl-bottom-right]:pb-(--ctrl-inset)",
        className,
      )}
      style={controlsInset ? ({ "--ctrl-inset": controlsInset } as CSSProperties) : undefined}
    >
      <MapGL
        key={styleKey}
        ref={setRef}
        mapboxAccessToken={MAPBOX_TOKEN}
        mapStyle={
          customMap
            ? window.location.origin + mapStylePath(customMap.id, theme, customMap.version)
            : mapStyleFor(mode, theme, base)
        }
        style={{ width: "100%", height: "100%" }}
        attributionControl={false}
        fadeDuration={0}
        minZoom={1.5}
        maxZoom={20}
        initialViewState={
          initialViewState
            ? is3d
              ? { pitch: TILT_3D, ...initialViewState }
              : { ...initialViewState, pitch: 0 }
            : undefined
        }
        maxPitch={is3d ? (maxPitch ?? MAX_PITCH_3D) : 0}
        onLoad={(e) => {
          setLoadedKey(styleKey);
          onLoad?.(e);
        }}
        {...rest}
      >
        <FollowContainerSize />
        <ApplyMapMode mode={mode} />
        {(!customMap || forceTerrain) && <MapTerrain force={forceTerrain} />}
        {/* Keyed by corner: Mapbox only places a control when it is added, so a new corner needs new controls. */}
        {controls ? (
          <>
            <MapControls key={`zoom-${controlsPosition}`} position={controlsPosition}>
              {withLocate && ready && <UserLocationLayer />}
            </MapControls>
            {full && !customMap && (
              <LayersButton
                key={`layers-${controlsPosition}`}
                position={controlsPosition}
                onPress={toggleLayers}
              />
            )}
          </>
        ) : (
          withLocate && ready && <UserLocationLayer />
        )}
        {ready && overlays && overlays.length > 0 && (
          <OverlayDrawings overlays={overlays} theme={theme} />
        )}
        {(customMap || (overlays && overlays.length > 0)) && ready && <DrawNotes />}
        {ready && children}
      </MapGL>
      {layersAt && (
        <MapStylePanel
          theme={resolvedTheme === "dark" ? "dark" : "light"}
          view={layersAt}
          onClose={() => setLayersAt(null)}
          className={cn(
            "absolute",
            controlsPosition.startsWith("top")
              ? "top-3"
              : "bottom-[calc(0.75rem+var(--ctrl-inset,0px))]",
            controlsPosition.endsWith("left") ? "left-16" : "right-16",
          )}
        />
      )}
    </div>
  );
});

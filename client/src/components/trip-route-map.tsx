// ---------------------------------------------------------------------------
// Rutekart for ett reiseforslag (reiseplanlegger).
//
// Tegner leggenes faktiske geometri (fra Entur `pointsOnLink`) over
// OpenStreetMap-fliser med Leaflet — samme kartstack som forsinkelseskartet
// (`delay-map.tsx`). Gange vises stiplet grått. Kollektiv-legg fargelegges
// SEGMENTVIS etter median historisk forsinkelse (samme fargeskala som
// forsinkelseskartet), og hvert stopp langs ruten vises som en prikk i samme
// farge. Har vi ikke forsinkelsesdata for et legg, tegnes det i én nøytral
// modusfarge (som før).
//
// Ingen ekstra kartbibliotek eller API-nøkkel: geometrien og stoppkoordinatene
// kommer fra Entur, og react-leaflet/leaflet er allerede avhengigheter.
//
// Turn-by-turn-instruksjoner finnes IKKE i Entur-dataene — vi tegner ruten og
// lar «Gå X min til Y»-tekstene i kortet stå for beskrivelsen. Gå-legg kan
// vises alene (walk-directions) ved å sende et mønster med bare det ene legget.
//
// `TripMapPanel` (nederst) er det reiseplanleggeren bruker: på desktop ligger
// kartet i kortet som før, på mobil (< 768 px) åpnes det som et bunnark som
// dekker nederste del av skjermen. Gangkartene viser brukerens posisjon.
// ---------------------------------------------------------------------------

import { useCallback, useEffect, useMemo, useState } from "react";
import { Circle, CircleMarker, Tooltip, useMap, useMapEvents } from "react-leaflet";
import type { Map as LeafletMap } from "leaflet";
import { Drawer as DrawerPrimitive } from "vaul";
import { DrawerClose, DrawerOverlay, DrawerPortal, DrawerTitle } from "@/components/ui/drawer";
import { Button } from "@/components/ui/button";
import { useIsMobile } from "@/hooks/use-mobile";
import { useWatchPosition, positionMessage, type WatchedPosition } from "@/hooks/use-watch-position";
import { formatStopName } from "@/lib/utils";
import { decodePolyline, type LatLng } from "@/lib/decode-polyline";
import { legStops, type TripPattern, type DuckDelayRow } from "@/lib/trip-shared";
import { MODES_WITH_DELAY_DATA } from "@/components/mode-icon";
import {
  RouteMapCanvas, delayColor, modeColor, nearestIndex, makeBoundsAccumulator,
  MIN_OBS_FOR_COLOR, type Segment, type StopDot,
} from "@/components/route-map-canvas";

// Klassisk «her er du»-blå; primærfargen (mørk fjordblå) er for mørk til en prikk.
const ME_BLUE = "#1a73e8";

/** Blå prikk + nøyaktighetsring. Melder fra når prikken er utenfor utsnittet. */
function UserLocationLayer({
  pos,
  onInViewChange,
}: {
  pos: WatchedPosition;
  onInViewChange: (inView: boolean) => void;
}) {
  const map = useMap();
  const has = pos.status === "ok" && pos.lat != null && pos.lng != null;
  const check = useCallback(() => {
    if (!has) return;
    onInViewChange(map.getBounds().contains([pos.lat!, pos.lng!]));
  }, [has, map, pos.lat, pos.lng, onInViewChange]);
  useMapEvents({ moveend: check, zoomend: check });
  useEffect(check, [check]);
  if (!has) return null;
  const c: [number, number] = [pos.lat!, pos.lng!];
  return (
    <>
      {pos.accuracy != null && pos.accuracy > 0 && pos.accuracy < 5000 && (
        <Circle
          center={c}
          radius={pos.accuracy}
          interactive={false}
          pathOptions={{ color: ME_BLUE, weight: 1, opacity: 0.5, fillColor: ME_BLUE, fillOpacity: 0.12 }}
        />
      )}
      <CircleMarker
        center={c}
        radius={7}
        pathOptions={{ color: "#ffffff", weight: 2.5, fillColor: ME_BLUE, fillOpacity: 1 }}
      >
        <Tooltip>Du er her</Tooltip>
      </CircleMarker>
    </>
  );
}

export function TripRouteMap({
  pattern,
  stats,
  showUserLocation = false,
  fill = false,
}: {
  pattern: TripPattern;
  /** Per-stopp forsinkelse, nøkkel `${stopRef}|${lineRef}` (samme som
   *  useTripDelayDistribution). Utelates for rene gå-kart. */
  stats?: Map<string, DuckDelayRow>;
  /** Vis brukerens posisjon (gangkartene). Posisjonen følges bare mens
   *  kartet er åpent — komponenten finnes bare da. */
  showUserLocation?: boolean;
  /** Fyll forelderens høyde (bunnarket på mobil). */
  fill?: boolean;
}) {
  const pos = useWatchPosition(showUserLocation);
  const [map, setMap] = useState<LeafletMap | null>(null);
  const [meInView, setMeInView] = useState(true);

  const { segments, stops, bounds, origin, dest, anyDelayData } = useMemo(() => {
    const segments: Segment[] = [];
    const stops: StopDot[] = [];
    const box = makeBoundsAccumulator();
    const grow = (lat: number, lng: number) => box.grow(lat, lng);
    let anyDelayData = false;
    let origin: LatLng | null = null;
    let dest: LatLng | null = null;

    for (const leg of pattern.legs) {
      const coords = leg.pointsOnLink ? decodePolyline(leg.pointsOnLink.points) : [];
      if (coords.length < 2) continue;
      for (const [lat, lng] of coords) grow(lat, lng);
      if (!origin) origin = coords[0];
      dest = coords[coords.length - 1];

      // Gå-legg: alltid stiplet grått.
      if (leg.mode === "foot") {
        segments.push({ coords, color: "#6b7280", dashed: true, label: "Gange" });
        continue;
      }

      const lineRef = leg.line?.id ?? "";
      const canColor = MODES_WITH_DELAY_DATA.has(leg.mode) && !!lineRef && !!stats;

      // Stopp langs legget med koordinat + median forsinkelse.
      //
      // MIN_OBS: et stopp fargelegges bare når vi har nok observasjoner for
      // akkurat (stopp, linje). Uten en slik terskel kunne ÉN enkelt
      // observasjon gi et selvsikkert rødt punkt midt i en ellers grå rute —
      // som så ut som en påstand om at nettopp det stoppet er dårlig, når
      // grunnlaget i praksis var tilfeldig støy. (Rapportert av bruker:
      // Bergen busstasjon lyste rødt på en NOR-WAY-avgang der resten av ruten
      // manglet data.) Under terskelen behandles stoppet som «ingen data».
      const legStopList = legStops(leg);
      const anchored = legStopList
        .map((s, i) => {
          const row = canColor ? stats!.get(`${s.id}|${lineRef}`) : undefined;
          const isLast = i === legStopList.length - 1;
          const n = row?.n ?? 0;
          const raw = (isLast ? row?.p50_arr : row?.p50_dep) ?? null;
          const delay = n >= MIN_OBS_FOR_COLOR ? raw : null;
          const idx = s.lat != null && s.lng != null ? nearestIndex(coords, s.lat, s.lng) : null;
          return { name: s.name, lat: s.lat, lng: s.lng, delay, n, idx };
        })
        .filter((a): a is typeof a & { idx: number; lat: number; lng: number } => a.idx != null)
        .sort((a, b) => a.idx - b.idx);

      // Stoppprikker (farget etter forsinkelse; grå hvis for lite/ingen data).
      for (const a of anchored) {
        if (a.delay != null) anyDelayData = true;
        stops.push({
          pos: [a.lat, a.lng],
          color: a.delay != null ? delayColor(a.delay) : "#9ca3af",
          name: a.name,
          delay: a.delay,
          n: a.n,
        });
      }

      const label = leg.line?.publicCode ? `Linje ${leg.line.publicCode}` : leg.mode;

      // Segmentvis fargelegging mellom stopp (gradient etter forsinkelse).
      // Krever minst to forankrede stopp MED forsinkelsesdata; ellers én
      // nøytral modusfarget linje.
      const haveDelay = anchored.some((a) => a.delay != null);
      if (canColor && anchored.length >= 2 && haveDelay) {
        for (let j = 0; j < anchored.length - 1; j++) {
          const sub = coords.slice(anchored[j].idx, anchored[j + 1].idx + 1);
          if (sub.length < 2) continue;
          // Fargen for et segment = forsinkelsen når du NÅR neste stopp
          // (fallback til forrige stopp, ellers modusfarge).
          const d = anchored[j + 1].delay ?? anchored[j].delay;
          segments.push({
            coords: sub,
            color: d != null ? delayColor(d) : modeColor(leg.mode),
            dashed: false,
            label,
          });
        }
      } else {
        segments.push({ coords, color: modeColor(leg.mode), dashed: false, label });
      }
    }

    return { segments, stops, bounds: box.bounds(), origin, dest, anyDelayData };
  }, [pattern, stats]);

  const showMe = () => {
    if (!map || !bounds || pos.lat == null || pos.lng == null) return;
    map.fitBounds([bounds[0], bounds[1], [pos.lat, pos.lng]], { padding: [32, 32], maxZoom: 17 });
  };

  const locationLine = showUserLocation && pos.status !== "idle" && (
    <div
      className="flex flex-wrap items-center gap-x-2 gap-y-1 px-2 pt-1.5 text-xs text-muted-foreground"
      data-testid="map-location-status"
    >
      <span className="inline-flex items-center gap-1.5">
        {pos.status === "ok" && (
          <span className="inline-block h-2.5 w-2.5 rounded-full border-2 border-white" style={{ background: ME_BLUE }} />
        )}
        {positionMessage(pos)}
      </span>
      {pos.status === "ok" && !meInView && map && (
        <button
          type="button"
          className="underline decoration-dotted underline-offset-2 hover:text-foreground"
          onClick={showMe}
        >
          Du er utenfor kartet — vis meg
        </button>
      )}
    </div>
  );

  const footer = (
    <>
    {locationLine}
    <p className="text-[9px] text-muted-foreground/60 italic px-2 py-1 leading-snug">
      Rutegeometri fra Entur på OpenStreetMap. Stiplet grå = gange.
      {anyDelayData
        ? " Kollektiv-legg og stopp er farget etter median historisk forsinkelse (grønn = i rute → mørk rød = svært forsinket), samme skala som forsinkelseskartet."
        : " Kollektiv-legg er farget per transportmiddel (ingen forsinkelsesdata for denne ruten ennå)."}{" "}
      {fill
        ? "Zoom: to fingre eller +/−."
        : "Zoom: to fingre, +/−, dobbeltklikk, eller klikk i kartet og bruk rullehjulet."}{" "}
      Ikke sving-for-sving-veibeskrivelse.
    </p>
    </>
  );

  return (
    <RouteMapCanvas
      segments={segments}
      stops={stops}
      bounds={bounds}
      origin={origin}
      dest={dest}
      footer={footer}
      emptyMessage="Ingen kartgeometri tilgjengelig for denne reisen."
      fill={fill}
      wheelZoom={fill ? "always" : "click"}
      onMap={showUserLocation ? setMap : undefined}
    >
      {showUserLocation && <UserLocationLayer pos={pos} onInViewChange={setMeInView} />}
    </RouteMapCanvas>
  );
}

/**
 * Kartet bak «Vis kart» i reiseplanleggeren.
 *
 * Desktop: kartet ligger i kortet (som før). Mobil (< 768 px): bunnark som
 * dekker nederste ~88 % av skjermen (Emilie 11.12: «kart fint bli en popup
 * vindu som fyller hele bunnen av skjermen»). Arket lukkes med «Lukk», ved å
 * dra i toppen eller ved å trykke utenfor, og siden bak ruller ikke mens det
 * er åpent (vaul/Radix låser scroll). Selve kartflaten er `data-vaul-no-drag`,
 * så å dra i kartet panorerer kartet og lukker ikke arket.
 */
export function TripMapPanel({
  open,
  onOpenChange,
  pattern,
  stats,
  walk = false,
  inlineClassName,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  pattern: TripPattern;
  stats?: Map<string, DuckDelayRow>;
  /** Gangkart: viser brukerens posisjon. */
  walk?: boolean;
  /** Innpakning rundt kartet på desktop (der det ligger i kortet). */
  inlineClassName?: string;
}) {
  const isMobile = useIsMobile();
  const title = walk
    ? `Gå til ${formatStopName(pattern.legs[0]?.toPlace?.name ?? "") || "neste stopp"}`
    : "Rutekart";

  if (!isMobile) {
    if (!open) return null;
    const m = <TripRouteMap pattern={pattern} stats={stats} showUserLocation={walk} />;
    return inlineClassName ? <div className={inlineClassName}>{m}</div> : m;
  }

  return (
    <DrawerPrimitive.Root open={open} onOpenChange={onOpenChange} shouldScaleBackground={false}>
      <DrawerPortal>
        {/* z-[60]: over den klebrige toppmenyen (aside, z-50), så hele siden
            bak arket dempes. */}
        <DrawerOverlay className="z-[60] bg-black/40" />
        <DrawerPrimitive.Content
          aria-describedby={undefined}
          className="fixed inset-x-0 bottom-0 z-[60] flex h-[88dvh] flex-col rounded-t-xl border-t border-border bg-background outline-none"
          data-testid="map-sheet"
        >
          <div className="flex justify-center pt-2 pb-1">
            <DrawerPrimitive.Handle className="!h-1.5 !w-12 !bg-muted-foreground/30" />
          </div>
          <div className="flex items-center gap-2 px-3 pb-2">
            <DrawerTitle className="min-w-0 flex-1 truncate text-base">{title}</DrawerTitle>
            <DrawerClose asChild>
              <Button variant="outline" size="sm" className="h-8">Lukk</Button>
            </DrawerClose>
          </div>
          <div
            className="min-h-0 flex-1 px-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]"
            data-vaul-no-drag
          >
            {/* Innholdet finnes bare mens arket er åpent (og under lukke-
                animasjonen), så posisjonen følges ikke etter at det er lukket. */}
            <TripRouteMap pattern={pattern} stats={stats} showUserLocation={walk} fill />
          </div>
        </DrawerPrimitive.Content>
      </DrawerPortal>
    </DrawerPrimitive.Root>
  );
}

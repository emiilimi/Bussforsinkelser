import { Bus, TramFront, Train, Ship, Plane } from "lucide-react";
import { cn } from "@/lib/utils";

// Båt er det ENE tilfellet der sanntidsfeeden og Entur Journey Planner sier
// ulike ting om samme transportmiddel: feeden sier 'ferry', Entur sier
// 'water'. Begge må finnes her, ellers ser båt ut som «ingen data» selv når
// dataene er der.
//
// Fly bruker SIRI-standardens 'air' i BEGGE ender (se AIR_MODE i
// pipeline/ingest.py), nettopp for å slippe et alias-par til.
export type VehicleMode =
  | "bus" | "coach" | "tram" | "metro" | "rail" | "water" | "ferry" | "air"
  // Buss for tog: buss-rader på toglinjer (pipeline/line_modes.py). Bare i våre
  // egne data — Entur sier «bus» med undertypen railReplacementBus.
  | "railReplacementBus";

const ICONS: Record<VehicleMode, typeof Bus> = {
  bus: Bus,
  coach: Bus,
  tram: TramFront,
  metro: TramFront,
  rail: Train,
  water: Ship,
  ferry: Ship,
  air: Plane,
  railReplacementBus: Bus,
};

const LABELS: Record<VehicleMode, string> = {
  bus: "Buss",
  coach: "Flybuss",
  tram: "Trikk",
  metro: "T-bane",
  rail: "Tog",
  water: "Båt",
  ferry: "Ferje",
  air: "Fly",
  railReplacementBus: "Buss for tog",
};

/**
 * Modes we actually have historic delay statistics for.
 *
 * Målt på R2 (uke 31–32 2026): bus 14,4 mill. rader, rail 150 793,
 * ferry 98 741, tram 14 940 — altså har tog, båt og bybane ekte tall, bare
 * langt færre enn buss. Settet sa tidligere {bus, coach, ferry} og skjulte
 * dermed statistikk vi faktisk hadde.
 *
 * BEGGE båt-navnene må stå her: sanntidsfeeden (og parqueten) bruker `ferry`,
 * mens Entur Journey Planner returnerer `water` for de samme rutene. Dette
 * settet sammenliknes mot Enturs `leg.mode`, så uten `water` ble båt vist som
 * «ingen data» selv når dataene fantes.
 *
 * `coach` beholdes fordi Entur bruker den for ekspressbuss; i våre egne data
 * ligger de under `bus`.
 *
 * `metro` manglet fram til 2026-10-26, så ALLE T-bane-legg ble behandlet som
 * «ingen data»: ingen P80, ingen forsinkelsesgraf, og overgangsanalysen sa
 * «Mangler forsinkelsesdata» mens «Vis data» viste 22 dager med målte tider
 * (tabellen slår opp på linje/stopp, uten å se på transportmiddel). Dataene
 * finnes — Ruter sender ikke vehicleMode, så T-banen (RUT:Line:1–5, ~60 000
 * rader per linje på to uker) ligger hos oss som `bus`. Entur kaller den
 * `metro`. Samme alias-felle som `ferry`/`water` over.
 */
// Typed as ReadonlySet<string> (not VehicleMode) because callers compare
// against Entur's leg.mode, which is a free-form string, not our own enum.
export const MODES_WITH_DELAY_DATA: ReadonlySet<string> = new Set<VehicleMode>([
  "bus", "coach", "ferry", "water", "rail", "tram", "metro", "air",
]);

export function modeLabel(mode: string | null | undefined): string {
  if (!mode) return LABELS.bus;
  return LABELS[mode as VehicleMode] ?? LABELS.bus;
}

export function ModeIcon({
  mode,
  className,
  size = 16,
}: {
  mode: string | null | undefined;
  className?: string;
  size?: number;
}) {
  const key = (mode ?? "bus") as VehicleMode;
  const Icon = ICONS[key] ?? Bus;
  return (
    <Icon
      className={cn("inline-block shrink-0", className)}
      size={size}
      aria-label={modeLabel(key)}
    />
  );
}

/**
 * Linjebrikke i transportmiddelets farge (stil «Lesbar», 2026-12-08): buss
 * rød, T-bane oransje, trikk blå, tog marine, båt petrol, fly lilla. Fargen
 * forteller hva du skal se etter på holdeplassen — den er ikke pynt.
 * Tokenene står i index.css (--mode-*). Ukjent/annet: dempet blågrå.
 */
export function modeChipClass(mode: string | null | undefined): string {
  switch (mode) {
    case "bus":
    case "coach":
    case "railReplacementBus":
    case "trolleybus":
      return "bg-mode-bus text-white";
    case "metro":
      return "bg-mode-metro text-white";
    case "tram":
      return "bg-mode-tram text-white";
    case "rail":
      return "bg-mode-rail text-white";
    case "water":
    case "ferry":
      return "bg-mode-water text-white";
    case "air":
      return "bg-mode-air text-white";
    default:
      return "bg-mode-other text-white";
  }
}

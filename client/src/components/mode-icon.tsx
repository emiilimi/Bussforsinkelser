import type { CSSProperties } from "react";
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

/**
 * Bussfarge per operatør (prefikset i linje-id-en, «SKY:Line:20» → SKY),
 * for operatører der Entur IKKE oppgir linjefarge. Kilder (Emilie 8.12):
 * Skyss profilmanual (rød-oransje #D2492A), Brakar profilering (gul, RAL
 * 1012 / #FCDF3D — også Kongsberg), Kolumbus profilmanual (grønn RAL 6010),
 * AtB profildokument (Pantone 383), VKT anbud 2026 (grønn NCS S 2060-G, fra
 * 1.7.2026; de gamle bussene var hvite), AKT designmanual (Pantone 340 —
 * Entur oppgir svart/gul for AKT, men det er ikke bussfargen). Operatører med
 * hvite busser (Innlandstrafikk m.fl.) eller ukjent farge beholder --mode-bus.
 */
const OPERATOR_BUS_COLOURS: Record<string, string> = {
  SKY: "D2492A",
  SOF: "D2492A",
  BRA: "FCDF3D",
  KOL: "35682D",
  ATB: "A2AD00",
  VKT: "00855A",
  AKT: "00A070",
};

/** Trikk i operatørens farge: Bybanen (SKY) i Skyss' rød-oransje (Emilie
 *  8.12). Oslo-trikken (RUT) beholder --mode-tram, som er blå som vognene. */
const OPERATOR_TRAM_COLOURS: Record<string, string> = {
  SKY: "D2492A",
};

const BUS_MODES = new Set(["bus", "coach", "railReplacementBus", "trolleybus"]);

function relLuminance(hex: string): number {
  const c = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}

/** Hvit tekst som på bussene selv, svart bare når hvitt blir for svakt
 *  (< 4,0:1 — Ruters regiongrønne, AKT, Brakar-gul, AtB, Flix). Skyss'
 *  rød-oransje gir 4,4:1 med hvitt og beholder det, som i Skyss' profil. */
function textOn(hex: string): string {
  const l = relLuminance(hex);
  return 1.05 / (l + 0.05) >= 4.0 ? "#fff" : "#000";
}

/**
 * Linjebrikke: busser i operatørens egen farge (Ruter rød/grønn, Skyss
 * rød-oransje, Brakar gul …) og Bybanen i Skyss-farge, alt annet i transportmiddelets farge
 * (modeChipClass). Rekkefølge for buss: egen tabell → Enturs linjefarge
 * (line.presentation.colour: Ruter per linje, Vy, NOR-WAY, FlixBus) →
 * --mode-bus. Teksten er hvit, eller svart der hvitt blir for svakt (textOn),
 * uansett hva Entur oppgir (Ruters grønne med hvitt er bare 3,0:1).
 */
export function lineChip(
  mode: string | null | undefined,
  lineId: string | null | undefined,
  enturColour?: string | null,
): { className: string; style?: CSSProperties } {
  const op = lineId?.split(":")[0] ?? "";
  const isBus = !!mode && BUS_MODES.has(mode);
  if (isBus || (mode === "tram" && OPERATOR_TRAM_COLOURS[op])) {
    const raw = isBus ? (OPERATOR_BUS_COLOURS[op] ?? enturColour ?? null) : OPERATOR_TRAM_COLOURS[op];
    const hex = raw?.replace(/^#/, "").toUpperCase();
    if (hex && /^[0-9A-F]{6}$/.test(hex)) {
      return { className: "", style: { backgroundColor: `#${hex}`, color: textOn(hex) } };
    }
  }
  return { className: modeChipClass(mode) };
}

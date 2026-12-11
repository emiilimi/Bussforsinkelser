// ---------------------------------------------------------------------------
// Brukerens posisjon for gangkartene i reiseplanleggeren.
//
// `watchPosition` startes først når `active` blir true (kartet åpnes) og
// stoppes når det blir false eller komponenten forsvinner (kartet lukkes) —
// vi spør aldri om posisjon før brukeren selv har bedt om et kart.
//
// Hver vei ut gir en status med en kort forklaring, slik at kartet aldri står
// uten prikk uten at brukeren får vite hvorfor (avslått, ikke tilgjengelig,
// tidsavbrudd, nettleseren kan ikke, eller usikker tilkobling).
// ---------------------------------------------------------------------------

import { useEffect, useState } from "react";

export type WatchStatus =
  | "idle"
  | "waiting"
  | "ok"
  | "denied"
  | "unavailable"
  | "timeout"
  | "unsupported"
  | "insecure";

export type WatchedPosition = {
  status: WatchStatus;
  lat?: number;
  lng?: number;
  /** Nøyaktighet i meter (radius). */
  accuracy?: number;
};

export function useWatchPosition(active: boolean): WatchedPosition {
  const [state, setState] = useState<WatchedPosition>({ status: "idle" });

  useEffect(() => {
    if (!active) {
      setState({ status: "idle" });
      return;
    }
    if (typeof window !== "undefined" && window.isSecureContext === false) {
      setState({ status: "insecure" });
      return;
    }
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setState({ status: "unsupported" });
      return;
    }
    setState({ status: "waiting" });
    let id: number | null = null;
    try {
      id = navigator.geolocation.watchPosition(
        (p) =>
          setState({
            status: "ok",
            lat: p.coords.latitude,
            lng: p.coords.longitude,
            accuracy: p.coords.accuracy,
          }),
        (err) =>
          setState((prev) => {
            const status: WatchStatus =
              err.code === 1 ? "denied" : err.code === 3 ? "timeout" : "unavailable";
            // Et tidsavbrudd etter at vi alt har en posisjon: behold prikken.
            if (prev.status === "ok" && status === "timeout") return prev;
            return { status };
          }),
        { enableHighAccuracy: true, maximumAge: 10_000, timeout: 20_000 },
      );
    } catch {
      setState({ status: "unavailable" });
    }
    return () => {
      if (id != null) navigator.geolocation.clearWatch(id);
    };
  }, [active]);

  return state;
}

/** Kort tekst om hvorfor prikken mangler (eller hva den er). */
export function positionMessage(p: WatchedPosition): string {
  switch (p.status) {
    case "ok":
      return `Den blå prikken er deg${p.accuracy != null ? ` (±${Math.max(1, Math.round(p.accuracy))} m)` : ""}.`;
    case "waiting":
      return "Henter posisjonen din …";
    case "denied":
      return "Posisjonen din vises ikke fordi nettleseren ikke har fått lov. Du kan gi tilgang i nettleserens innstillinger for denne siden.";
    case "unavailable":
      return "Posisjonen din vises ikke: enheten din fant den ikke akkurat nå.";
    case "timeout":
      return "Posisjonen din har ikke kommet ennå — prøver fortsatt.";
    case "unsupported":
      return "Posisjonen din vises ikke: nettleseren kan ikke dele posisjon.";
    case "insecure":
      return "Posisjonen din vises ikke: det krever en sikker (https) tilkobling.";
    default:
      return "";
  }
}

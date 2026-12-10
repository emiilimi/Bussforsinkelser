/**
 * Innstillinger for reiseplanleggeren (2026-11-30): personlige valg som huskes
 * i nettleseren — i motsetning til «Flere filtre», som gjelder ett søk.
 *
 * Skillet: hører valget til DEG (om du kan løpe for å rekke en buss, hvor lang
 * tid du vil ha til å bytte), står det her. Hører det til REISEN
 * (transportmidler, maks overganger, gangfart, statistikkperiode), står det i
 * filtrene — gangfart flyttet tilbake dit 9.12 (Emilie).
 * Framtidige valg av samme slag (vekting: få bytter / kortest reisetid /
 * kortest gange, sykkel på T-banen) hører også hjemme her.
 */
import { Slider } from "@/components/ui/slider";
import { InfoTip } from "@/components/info-tip";
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

function Choice<T extends string>({ label, value, options, onChange, help }: {
  label: string;
  value: T;
  options: readonly (readonly [T, string, string])[];
  onChange: (v: T) => void;
  help?: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <div className="text-sm font-medium flex items-center gap-1">
        {label}
        {help && <InfoTip>{help}</InfoTip>}
      </div>
      <div className="grid grid-cols-2 gap-1 rounded-md border p-1" role="group" aria-label={label}>
        {options.map(([v, title, sub]) => (
          <button
            key={v}
            type="button"
            aria-pressed={value === v}
            onClick={() => onChange(v)}
            className={cn(
              "rounded px-2 py-1.5 text-sm leading-tight flex flex-col items-center",
              value === v ? "bg-primary text-primary-foreground" : "hover:bg-muted text-muted-foreground",
            )}
          >
            <span className="font-medium">{title}</span>
            <span className="text-[11px] opacity-80">{sub}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

export function TripSettings(props: {
  /** «Tid til å bytte», 0–10 min. 0 = også knappe bytter, 2 = Enturs standard. */
  byttetid: number; setByttetid: (v: number) => void; onByttetidCommit: () => void;
  /** «Løp hvis du må»: byttene regnes med løping, spurt vises i overgangsanalysen. */
  runIfNeeded: boolean; setRunIfNeeded: (on: boolean) => void;
  wheelchair: boolean; setWheelchair: (on: boolean) => void;
  hasResults: boolean;
  onClose: () => void;
}) {
  const p = props;
  return (
    <section aria-label="Innstillinger" className="border-l-[6px] border-foreground bg-card pl-4 pr-3 py-4 space-y-5">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="text-lg font-semibold">Innstillinger</h3>
        <button type="button" onClick={p.onClose}
          className="text-sm underline underline-offset-4 decoration-foreground/30 hover:decoration-foreground">
          Lukk
        </button>
      </div>

      <div className="grid gap-5 md:grid-cols-2">
        <div className="space-y-1.5">
          <div className="text-sm font-medium flex items-center gap-1">
            Tid til å bytte: <span className="font-mono">{p.byttetid} min</span>
            <InfoTip>
              Minste tid fra du er fremme til neste avgang går, når Entur setter sammen
              reiseforslag. <strong>0 min</strong> tar også med de knappe byttene: Entur søker
              med sine vanlige 2 min, og vi søker i tillegg med 0 min og viser hvor tidlig du
              er fremme hvis du rekker et knapt bytte («med flaks»). <strong>2 min</strong> er
              Enturs standard alene. Høyere tall gir færre, men romsligere bytter.
            </InfoTip>
          </div>
          <div className="pt-1 px-1">
            <Slider
              value={[p.byttetid]}
              onValueChange={(v) => p.setByttetid(v[0])}
              onValueCommit={() => p.onByttetidCommit()}
              min={0} max={10} step={1}
              aria-label="Tid til å bytte i minutter"
            />
            {/* Merkene står der verdien står på glideren (knotten er 16 px,
                så midten går fra 8 px til bredden − 8 px). */}
            <div className="relative mt-1 h-4 font-mono text-[11px] text-muted-foreground" aria-hidden>
              {[0, 2, 5, 10].map((v) => (
                <span key={v} className="absolute -translate-x-1/2 whitespace-nowrap"
                  style={{ left: `calc(8px + (100% - 16px) * ${v / 10})` }}>
                  {v}
                </span>
              ))}
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            {p.byttetid === 0
              ? "Også knappe bytter (vist «med flaks»)."
              : p.byttetid === 2
                ? "Enturs standard, uten de knappe byttene."
                : p.byttetid === 1
                  ? "Minst 1 min til å bytte."
                  : `Minst ${p.byttetid} min til å bytte.`}
            {p.hasResults && " Søker på nytt når du slipper."}
          </p>
        </div>
        <div className="space-y-1.5">
          {/* Én knapp med teksten inni, som «Viktig avtale» (Emilie 9.12:
              «Løp hvis du må» i stedet for en glider for løpefart). */}
          <button
            type="button"
            role="checkbox"
            aria-checked={p.runIfNeeded}
            onClick={() => p.setRunIfNeeded(!p.runIfNeeded)}
            className="inline-flex items-center gap-2 text-sm font-medium"
          >
            <span
              aria-hidden
              className={cn(
                "grid size-5 shrink-0 place-content-center rounded-sm border border-primary",
                p.runIfNeeded && "bg-primary text-primary-foreground",
              )}
            >
              {p.runIfNeeded && <Check className="h-4 w-4" />}
            </span>
            Løp hvis du må
          </button>
          <p className="text-xs text-muted-foreground">
            {p.runIfNeeded
              ? "Et bytte teller som rukket hvis du rekker det ved å løpe (ca. 12 km/t). Gjelder med en gang."
              : "Byttene regnes med vanlig gange. Kryss av hvis du kan løpe for å rekke en buss."}
          </p>
        </div>
        <Choice
          label="Universell utforming"
          value={p.wheelchair ? "on" : "off"}
          options={[["off", "Ikke nødvendig", "alle reiser"], ["on", "Påkrevd", "bare tilrettelagte"]] as const}
          onChange={(v) => p.setWheelchair(v === "on")}
        />
      </div>

      <p className="text-xs text-muted-foreground border-t pt-2">
        Huskes i denne nettleseren.
        {p.hasResults && " Universell utforming gjelder fra neste søk."} Gangfart står under Filtre.
      </p>
    </section>
  );
}

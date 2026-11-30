/**
 * Innstillinger for reiseplanleggeren (2026-11-30): personlige valg som huskes
 * i nettleseren — i motsetning til «Flere filtre», som gjelder ett søk.
 *
 * Skillet: hører valget til DEG (hvor fort du går, om du heller løper enn
 * venter, om du vil ha svaret i tekst), står det her. Hører det til REISEN
 * (transportmidler, maks overganger, statistikkperiode), står det i filtrene.
 * Framtidige valg av samme slag (vekting: få bytter / kortest reisetid /
 * kortest gange, sykkel på T-banen) hører også hjemme her.
 */
import { Slider } from "@/components/ui/slider";
import { InfoTip } from "@/components/info-tip";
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

function Speed({ label, value, min, max, step, unit, onChange, help }: {
  label: string; value: number; min: number; max: number; step: number; unit: string;
  onChange: (v: number) => void; help?: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <div className="text-sm font-medium flex items-center gap-1">
        {label}: <span className="font-mono">{step < 1 ? value.toFixed(1) : value}</span> {unit}
        {help && <InfoTip>{help}</InfoTip>}
      </div>
      <div className="pt-1 px-1">
        <Slider value={[value]} onValueChange={(v) => onChange(v[0])} min={min} max={max} step={step} aria-label={label} />
      </div>
    </div>
  );
}

export function TripSettings(props: {
  answerText: boolean; setAnswerText: (on: boolean) => void;
  risky: boolean; setRisky: (on: boolean) => void;
  walkSpeedKmh: number; setWalkSpeedKmh: (v: number) => void;
  sprintSpeedKmh: number; setSprintSpeedKmh: (v: number) => void;
  transferMarginMin: number; setTransferMarginMin: (v: number) => void;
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
        <Choice
          label="Svaret"
          value={p.answerText ? "text" : "cards"}
          options={[["text", "Tekst og kort", "«Dra kl. …» med forklaring"], ["cards", "Bare kortene", "det anbefalte øverst"]] as const}
          onChange={(v) => p.setAnswerText(v === "text")}
        />
        <Choice
          label="Knappe bytter"
          value={p.risky ? "on" : "off"}
          options={[["on", "Vis dem", "også under 2 min"], ["off", "Skjul dem", "bare Enturs 2 min"]] as const}
          onChange={(v) => p.setRisky(v === "on")}
          help={<>Tar med bytter med under 2 min margin når vår statistikk sier at de holder, og
            viser hvor tidlig du er fremme hvis du rekker et usikkert bytte («med flaks»).
            I testene våre ga det 2–6 min senere avreise på hver sjette reise. Koster ett
            ekstra søk hos Entur.</>}
        />
        <Speed label="Gangfart" value={p.walkSpeedKmh} min={2} max={8} step={0.1} unit="km/t"
          onChange={p.setWalkSpeedKmh}
          help="Brukes av Entur for gangen mellom holdeplasser, og av oss for å regne på byttene. Vanlig gange er rundt 5 km/t." />
        <Speed label="Når du må løpe" value={p.sprintSpeedKmh} min={Math.ceil(p.walkSpeedKmh)} max={20} step={0.5} unit="km/t"
          onChange={p.setSprintSpeedKmh}
          help="Farten i «spurt»-tallet i full visning: hvor ofte du rekker byttet hvis du løper." />
        <Speed label="Ekstra tid ved bytte" value={p.transferMarginMin} min={0} max={15} step={1} unit="min"
          onChange={p.setTransferMarginMin}
          help="Hvor mye tid du vil ha utover ren gangtid når du bytter. Påvirker bare tallet «med N min margin» i full visning — ikke hvilke reiser du får." />
        <Choice
          label="Universell utforming"
          value={p.wheelchair ? "on" : "off"}
          options={[["off", "Ikke nødvendig", "alle reiser"], ["on", "Påkrevd", "bare tilrettelagte"]] as const}
          onChange={(v) => p.setWheelchair(v === "on")}
        />
      </div>

      <p className="text-xs text-muted-foreground border-t pt-2">
        Huskes i denne nettleseren.
        {p.hasResults && " Gangfart og universell utforming gjelder fra neste søk."}
      </p>
    </section>
  );
}

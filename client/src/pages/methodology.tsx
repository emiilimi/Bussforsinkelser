import { useEffect } from "react";
import Layout from "@/components/layout";
import { Card, CardContent } from "@/components/ui/card";
import { IS_REISE } from "@/lib/app-mode";
import {
  BookOpen,
  Calculator,
  Database,
  Info,
  Clock,
  AlertTriangle,
  ExternalLink,
  ListChecks,
} from "lucide-react";

/**
 * Metode-side: hva nettsiden viser, hvordan tallene beregnes, og hvilke
 * forbehold som gjelder. Andre sider lenker til ankerne
 * (#hva-vises, #persentiler, #dwell-time, #overgang, #plan-b, #begrensninger).
 */
export default function Methodology() {
  // «Les mer →»-lenkene (InfoTip) peker hit med et anker, f.eks.
  // /metode#punktlighet. Wouter navigerer med pushState, og da scroller ikke
  // nettleseren til ankeret selv: lenken landet øverst på siden, 5 000 px over
  // seksjonen den lovet (målt i knapp-auditen 2026-10-19). setTimeout, ikke
  // requestAnimationFrame: rAF fyrer ikke i bakgrunnsfaner.
  useEffect(() => {
    const scrollToHash = () => {
      const id = decodeURIComponent(window.location.hash.slice(1));
      if (!id) return;
      setTimeout(() => document.getElementById(id)?.scrollIntoView({ block: "start" }), 0);
    };
    scrollToHash();
    window.addEventListener("hashchange", scrollToHash);
    return () => window.removeEventListener("hashchange", scrollToHash);
  }, []);

  return (
    <Layout>
      <div className="max-w-3xl mx-auto space-y-8">
        <header className="space-y-2">
          <div className="flex items-center gap-3">
            <div className="bg-primary/10 text-primary p-2.5 rounded-lg">
              <BookOpen className="w-6 h-6" />
            </div>
            <h1 className="text-3xl font-bold tracking-tight">Metode og datagrunnlag</h1>
          </div>
          <p className="text-muted-foreground">
            Hvor tallene kommer fra, hvordan de er regnet ut, og hva de ikke kan
            fortelle deg. Starter enkelt, blir mer teknisk nedover.
          </p>
        </header>

        {/* Innholdsfortegnelse */}
        <Card>
          <CardContent className="pt-6">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground mb-3">
              På denne siden
            </h2>
            <ol className="space-y-1.5 text-sm">
              <li>
                <a href="#hva-vises" className="text-primary hover:underline">
                  1. Hva viser nettsiden?
                </a>
              </li>
              <li>
                <a href="#endringer" className="text-primary hover:underline">
                  2. Det vi legger til Enturs reiseplanlegger
                </a>
                <span className="text-muted-foreground"> — og hvor sikre antagelsene er</span>
              </li>
              <li>
                <a href="#hvordan-beregnes" className="text-primary hover:underline">
                  3. Hvordan beregnes tallene?
                </a>
              </li>
              <li>
                <a href="#detaljert-metodikk" className="text-primary hover:underline">
                  4. Detaljert metodikk
                </a>
              </li>
              <li>
                <a href="#begrensninger" className="text-primary hover:underline">
                  5. Begrensninger og kjente svakheter
                </a>
              </li>
              <li>
                <a href="#teknisk" className="text-primary hover:underline">
                  6. Teknisk referanse
                </a>
                <span className="text-muted-foreground"> — formler, datakjede, feller</span>
              </li>
            </ol>
          </CardContent>
        </Card>

        {/* === Nivå 1 === */}
        <section id="hva-vises" className="scroll-mt-8 space-y-4">
          <div className="flex items-center gap-2">
            <Info className="w-5 h-5 text-primary" />
            <h2 className="text-2xl font-bold">1. Hva viser nettsiden?</h2>
          </div>

          <p className="text-muted-foreground leading-relaxed">
            {IS_REISE ? (
              <>
                Dette er en reiseplanlegger som legger historikk oppå reisesøket.
                Selve reiseforslagene kommer fra Entur. I tillegg viser vi hva som
                faktisk har skjedd med de samme avgangene tidligere: hver gang en buss
                rapporterer faktisk tid via sanntidssystemet, sammenlikner vi med
                ruteplanen. Differansen — <strong>forsinkelsen</strong>, målt i
                minutter — er grunnlaget for estimerte tider,
                overgangssannsynligheter og plan B-forslagene.
              </>
            ) : (
              <>
                Denne siden viser <strong>historisk forsinkelsesstatistikk</strong> for offentlig
                transport i Norge. Når en buss eller annet kollektivkjøretøy rapporterer sin
                faktiske posisjon og tid via sanntidssystemet, sammenlikner vi det med ruteplanen.
                Differansen kalles <strong>forsinkelse</strong> (i minutter).
              </>
            )}
          </p>

          <div className="grid sm:grid-cols-2 gap-3">
            <div className="p-4 rounded-lg bg-muted/40 border border-border space-y-1">
              <div className="text-xs font-semibold uppercase text-muted-foreground">Kilde</div>
              <p className="text-sm">
                Sanntidsdata fra <a href="https://entur.no" target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">Entur</a>{" "}
                (SIRI ET) — Norges nasjonale knutepunkt for offentlig transportdata.
              </p>
            </div>
            <div className="p-4 rounded-lg bg-muted/40 border border-border space-y-1">
              <div className="text-xs font-semibold uppercase text-muted-foreground">Lisens</div>
              <p className="text-sm">
                Norsk lisens for offentlige data (<a href="https://data.norge.no/nlod/no/2.0" target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">NLOD 2.0</a>). Data er bearbeidet og aggregert til statistikk.
              </p>
            </div>
            <div className="p-4 rounded-lg bg-muted/40 border border-border space-y-1">
              <div className="text-xs font-semibold uppercase text-muted-foreground">Operatører</div>
              <p className="text-sm">
                {IS_REISE
                  ? "Forsinkelsesstatistikken dekker 19 norske operatører med sanntid i SIRI ET-feeden (Skyss, Ruter, AtB, Kolumbus, Brakar m.fl.). Reisesøket dekker hele Norge via Entur."
                  : "19 operatører over hele Norge (Skyss, Ruter, AtB, Kolumbus, Brakar m.fl.). Velg i sidemenyen."}
              </p>
            </div>
            <div className="p-4 rounded-lg bg-muted/40 border border-border space-y-1">
              <div className="text-xs font-semibold uppercase text-muted-foreground">Tidsvindu</div>
              <p className="text-sm">
                {IS_REISE
                  ? "Rådataene dekker inntil 14 uker tilbake i tid (rullende). Innsamlingen er relativt ny, så vinduet vokser til det er fullt — antall dager bak et tall vises alltid."
                  : "Standard er siste 30 dager. Noen visninger har egne tidsvelgere."}
              </p>
            </div>
          </div>

          <div className="space-y-3 pt-2">
            <h3 className="text-lg font-semibold">Hva betyr de viktigste tallene?</h3>

            <Term name="Forsinkelse (minutter)">
              Faktisk tid minus planlagt tid ved et stopp. Positiv = bussen var sen,
              negativ = bussen var tidlig. Vi bruker avgangstiden der den er
              rapportert; mangler den, brukes ankomsttiden.
            </Term>

            <Term name="Snitt forsinkelse">
              Gjennomsnittet av alle observerte forsinkelser i tidsvinduet, regnet per
              stopp-passering. <em>2,1 min</em> betyr at bussene i snitt var 2 minutter
              og 6 sekunder sene ved stoppene sine.
            </Term>

            <Term name="Andel i rute (%)">
              Andel stopp-passeringer med <em>høyst 2 minutter forsinkelse</em>. Tidlige
              passeringer regnes også som i rute i dette målet. Beregnes per
              stopp-passering (ikke per avgang) — en avgang som er sen på 3 av 30 stopp
              bidrar med 90 % i rute.
            </Term>

            <Term name="Andel mer enn 2/10 min sen">
              Andel stopp-passeringer med forsinkelse over den oppgitte grensen. Brukes
              på topplistene for å fange opp problematiske stopp og linjer.
            </Term>
          </div>
        </section>

        {/* === Endringer mot Entur (se CHANGE_GROUPS nederst) === */}
        <section id="endringer" className="scroll-mt-8 space-y-4 pt-4 border-t border-border">
          <div className="flex items-center gap-2">
            <ListChecks className="w-5 h-5 text-primary" />
            <h2 className="text-2xl font-bold">2. Det vi legger til Enturs reiseplanlegger</h2>
          </div>
          <p className="text-muted-foreground leading-relaxed">
            Alle reiseforslagene kommer fra Enturs reiseplanlegger. Den finner raskeste vei med
            rutetidene, gangtid og, når bussen er underveis, en forventet tid fra sanntid. Et bytte
            er enten mulig eller ikke: det må være minst 2 minutter ekstra i tillegg til gangtiden.
            Entur sier ikke noe om hvor ofte en reise holder.
          </p>
          <p className="text-muted-foreground leading-relaxed">
            Det er det vi legger til: hvor ofte reisen faktisk holder, hva som skjer om du mister
            et bytte, og hvilken avgang vi anbefaler. Der vi bygger på en antagelse eller et valg,
            står det hvor sikre vi er:
          </p>
          <dl className="grid gap-2 sm:grid-cols-2 text-sm">
            {CERTAINTY_ORDER.map((c) => (
              <div key={c} className="flex flex-col gap-0.5">
                <dt><CertaintyMark c={c} /></dt>
                <dd className="text-muted-foreground">{CERTAINTY[c].help}</dd>
              </div>
            ))}
          </dl>
          {CHANGE_GROUPS.map((g) => (
            <div key={g.title} className="space-y-3 pt-2">
              <h3 className="text-lg font-semibold">{g.title}</h3>
              {g.items.map((it) => <ChangeItem key={it.title} item={it} />)}
            </div>
          ))}
          <p className="text-xs text-muted-foreground">
            Sist gjennomgått 30. november 2026. Om tallene holder over tid, er ennå ikke kontrollert
            på mange reiser; se <a href="#begrensninger" className="text-primary hover:underline">begrensninger</a>.
          </p>
        </section>

        {/* === Nivå 2 === */}
        <section id="hvordan-beregnes" className="scroll-mt-8 space-y-4 pt-4 border-t border-border">
          <div className="flex items-center gap-2">
            <Calculator className="w-5 h-5 text-primary" />
            <h2 className="text-2xl font-bold">3. Hvordan beregnes tallene?</h2>
          </div>

          <div id="persentiler" className="scroll-mt-8 space-y-3">
            <h3 className="text-lg font-semibold">Persentiler: P50, P80 og P95</h3>
            <p className="text-muted-foreground leading-relaxed">
              Gjennomsnitt skjuler variasjon. En linje kan ha 1 minutt i snittforsinkelse
              og likevel være kvarteret for sen hver tiende tur — og det er den turen du
              husker. Derfor viser vi persentiler i tillegg:
            </p>
            <div className="grid sm:grid-cols-3 gap-3">
              <div className="p-4 rounded-lg bg-emerald-50 border border-emerald-200 space-y-1">
                <div className="font-bold text-emerald-900">P50 (median)</div>
                <p className="text-xs text-emerald-900/80">
                  Halvparten av observasjonene er bedre, halvparten dårligere. En typisk dag.
                </p>
              </div>
              <div className="p-4 rounded-lg bg-amber-50 border border-amber-200 space-y-1">
                <div className="font-bold text-amber-900">P80</div>
                <p className="text-xs text-amber-900/80">
                  4 av 5 observasjoner er bedre enn dette. En ganske dårlig dag.
                </p>
              </div>
              <div className="p-4 rounded-lg bg-rose-50 border border-rose-200 space-y-1">
                <div className="font-bold text-rose-900">P95</div>
                <p className="text-xs text-rose-900/80">
                  19 av 20 er bedre enn dette. Så ille kan det bli uten at noe ekstraordinært skjer.
                </p>
              </div>
            </div>
            <p className="text-sm text-muted-foreground">
              Står det «P80 = 7 min» for en avgang, betyr det at rundt 80 % av de
              historiske turene var mindre enn 7 minutter sene.
            </p>
            <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-800 text-sm text-amber-900 dark:text-amber-200 space-y-2">
              <p className="font-semibold flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4" />
                Persentiler med lite data
              </p>
              <p>
                Persentiler beregnes med <code>PERCENTILE_CONT</code> (kontinuerlig
                interpolasjon): observasjonene sorteres, og persentilen leses av på posisjon{" "}
                <code>p × (n − 1)</code> i den sorterte listen. Havner posisjonen mellom to
                observasjoner, interpoleres det lineært mellom dem — persentilen er
                altså ikke nødvendigvis en verdi som faktisk er observert.
              </p>
              <div className="p-2.5 rounded bg-amber-100/60 dark:bg-amber-900/30 font-mono text-xs space-y-1">
                <p className="font-sans font-semibold">Regneeksempel med bare 2 dager (1,0 min og 5,0 min forsinkelse):</p>
                <p>P50 = 1,0 + 0,50 × (5,0 − 1,0) = <strong>3,0 min</strong> — midtpunktet</p>
                <p>P80 = 1,0 + 0,80 × (5,0 − 1,0) = <strong>4,2 min</strong> — 80 % av veien mot verste dag</p>
                <p>P95 = 1,0 + 0,95 × (5,0 − 1,0) = <strong>4,8 min</strong> — nesten lik verste dag</p>
              </div>
              <p>
                Med 2 datapunkter er «P80» bare et punkt på linjen mellom beste og verste
                dag. Tallet ser presist ut (4,2 min!), men en tredje dag kan flytte alt.
                Først med noen titalls dager begynner persentilene å beskrive en faktisk
                fordeling. Vi viser derfor alltid hvor mange observasjoner et tall bygger
                på — under 5 dager bør du lese det som en anekdote, ikke statistikk.
              </p>
            </div>
          </div>

          <div id="dwell-time" className="scroll-mt-8 space-y-3 pt-2">
            <h3 className="text-lg font-semibold flex items-center gap-2">
              <Clock className="w-4 h-4 text-muted-foreground" />
              Dwell time (stoppetid)
            </h3>
            <p className="text-muted-foreground leading-relaxed">
              <strong>Dwell time</strong> er hvor lenge bussen står stille på et stoppested —
              fra den ankommer til den kjører videre, målt i sekunder. Høy dwell time kan
              bety to ganske ulike ting: mange på- og avstigninger (rushtid, knutepunkt),
              eller at bussen ligger <em>foran</em> ruten og venter på planlagt avgangstid
              (regulering). Tallet skiller ikke mellom de to.
            </p>
          </div>

          <div id="day-type" className="scroll-mt-8 space-y-3 pt-2">
            <h3 className="text-lg font-semibold">Dagtype-segmentering</h3>
            <p className="text-muted-foreground leading-relaxed">
              Hverdager, lørdager og søndager har ulikt rutemønster og trafikkmengde. For
              at ikke lørdagstall skal blandes inn i hverdagsstatistikken, får hver dag en{" "}
              <strong>dagtype</strong>:
            </p>
            <ul className="text-sm text-muted-foreground space-y-1 ml-4 list-disc">
              <li><strong>Hverdag</strong> — mandag til fredag (ekskl. helligdager)</li>
              <li><strong>Lørdag</strong></li>
              <li><strong>Søndag</strong></li>
              <li><strong>Helligdag</strong> — norske offentlige helligdager (1. mai, jul, påske, Kristi himmelfart m.fl.)</li>
            </ul>
            <p className="text-sm text-muted-foreground">
              17. mai skilles i tillegg ut som egen kategori i datagrunnlaget —
              paradedagen har et så avvikende kjøremønster at den ville forstyrret
              helligdagstallene.
            </p>
            <p className="text-sm text-muted-foreground">
              Statistikk for en avgang beregnes fra historiske dager med samme dagtype
              som datoen du ser på.
            </p>
          </div>

          <div id="overgang" className="scroll-mt-8 space-y-3 pt-2">
            <h3 className="text-lg font-semibold">Empirisk overgangssannsynlighet</h3>
            <p className="text-muted-foreground leading-relaxed">
              I reiseplanleggeren viser vi sannsynligheten for at du faktisk{" "}
              <strong>rekker en overgang</strong> mellom to busser. Dette er ikke regnet
              ut fra snittforsinkelser, men telt opp dag for dag i historikken:
            </p>
            <ol className="text-sm text-muted-foreground space-y-2 ml-4 list-decimal">
              <li>
                Vi finner alle historiske dager (med samme dagtype) der både den ankomne
                avgangen og den påfølgende avgangen faktisk gikk.
              </li>
              <li>
                For hver av disse dagene måler vi den faktiske avstanden mellom ankomst og
                neste avgang.
              </li>
              <li>
                Vi teller hvor mange av dagene som hadde nok tid til å rekke overgangen
                (inkl. din valgte gangtid + sikkerhetsmargin).
              </li>
              <li>
                Andelen blir sannsynligheten. <em>«Snitt over 47 dager: 82 %»</em> betyr at
                samme overgang har gått 82 % av historiske dager.
              </li>
            </ol>
            <h4 className="text-base font-semibold pt-2">To tall, side om side</h4>
            <p className="text-sm text-muted-foreground">
              I overgangsanalysen viser vi begge grunnlagene samtidig, med antall dager over hver
              kolonne, slik at du alltid ser hvor tynt eller tykt datagrunnlaget for{" "}
              <em>din</em> avgang er:
            </p>
            <ul className="text-sm text-muted-foreground space-y-2 ml-4 list-disc">
              <li>
                <strong>Din avgang</strong> — dagene der begge dine faktiske avganger gikk.
                Her sammenliknes faktisk ankomst mot faktisk avgang, og vi kan vise ekte
                klokkeslett per dag.
              </li>
              <li>
                <strong>Sammenlignbare</strong> — nærmeste avgang innen ±60 min samme dag
                (samme linje, stopp, retning, dagtype). Her sammenlikner vi{" "}
                <strong>forsinkelser</strong>, ikke absolutte klokkeslett:{" "}
                <code className="text-xs bg-muted px-1 rounded">
                  gap = planlagt gap + (avgangsforsinkelse − ankomstforsinkelse)
                </code>
                . En naboavgang kan ligge en halvtime unna i ruteplanen, så klokkeslettet
                dens måler gapet til en annen buss enn den du skal rekke. Det eneste som lar
                seg overføre er forsinkelsen — derfor viser vi ingen klokkeslett for denne
                kilden.
              </li>
            </ul>
            <p className="text-sm text-muted-foreground">
              Retningen leses fra hvordan den planlagte avgangen selv er registrert i dataene,
              siden noen plattformer trafikkeres i begge retninger av samme linje.
            </p>

            <h4 className="text-base font-semibold pt-2">
              Er «sammenlignbare» bedre fordi den har flere dager?
            </h4>
            <p className="text-sm text-muted-foreground">
              Vi har testet det, ikke gjettet. Med{" "}
              <em>leave-one-day-out</em>-kryssvalidering på ekte overgangspar (vanlige stopp
              underveis på ruta, startavganger fjernet, ~250 000 evalueringer) predikerer hver
              metode én utelatt dag om gangen og scores mot det som faktisk skjedde:
            </p>
            <div className="overflow-x-auto">
              <table className="text-xs border-collapse">
                <thead>
                  <tr className="text-left border-b border-border">
                    <th className="py-1 pr-4 font-medium">Dager for din avgang</th>
                    <th className="py-1 pr-4 font-medium">Kun din avgang</th>
                    <th className="py-1 pr-4 font-medium">Sammenlignbare</th>
                    <th className="py-1 pr-4 font-medium">Gammel regel</th>
                    <th className="py-1 pr-4 font-medium">Veid snitt (brukes)</th>
                  </tr>
                </thead>
                <tbody className="font-mono">
                  {[["1", "0.2050", "0.1116", "0.1116", "0.1111"],
                    ["3", "0.1375", "0.1116", "0.1116", "0.1105"],
                    ["5", "0.1232", "0.1116", "0.1232", "0.1097"],
                    ["10", "0.1136", "0.1116", "0.1136", "0.1087"],
                    ["20", "0.1078", "0.1114", "0.1078", "0.1066"],
                    ["30", "0.1048", "0.1095", "0.1048", "0.1045"]].map((r) => (
                    <tr key={r[0]} className="border-b border-border/50">
                      <td className="py-1 pr-4">{r[0]}</td>
                      <td className="py-1 pr-4">{r[1]}</td>
                      <td className="py-1 pr-4">{r[2]}</td>
                      <td className="py-1 pr-4">{r[3]}</td>
                      <td className="py-1 pr-4 font-semibold">{r[4]}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="text-xs text-muted-foreground/80">
              Brier-score, lavere er bedre (0,25 = å alltid gjette 50 %). Test oktober 2026: 146 602
              utelatte dager for 4 082 ekte overgangspar ved 21 knutepunkter (Bergen, Stavanger/Sandnes,
              Tromsø, Fredrikstad), hverdager, 3 minutters buffer. «Gammel regel» = din avgang fra 5
              dager, ellers sammenlignbare. Samme rangering med 2 og 5 minutters buffer.
            </p>
            <p className="text-sm text-muted-foreground">
              Derfor bruker vi nå et <strong>veid snitt</strong>: (k × din andel + 10 × andelen for
              de sammenlignbare) / (k + 10), der k er antall dager vi har sett dine to avganger sammen. Har din avgang bare et par dager, er tallet nesten bare
              de sammenlignbare. Har den 30, er det nesten bare dine egne. Det vant eller delte
              førsteplassen for alle antall dager vi testet, og slo den gamle regelen med mest akkurat
              der den byttet kilde (5–10 dager).
            </p>
            <p className="text-sm text-muted-foreground">
              To ting er verdt å merke seg. For det første: forskjellen er nesten utelukkende en{" "}
              <strong>utvalgsstørrelse-effekt</strong>, ikke en bedre modell — kurven for din
              egen avgang nærmer seg jevnt de sammenlignbare etter hvert som du får flere dager.
              For det andre, og mer overraskende: «sammenlignbare» plukker faktisk{" "}
              <strong>din egen avgang i 99,4 % av dagene</strong>, fordi den velger den nærmeste
              rutetiden og din egen ligger på null minutters avstand. De to tallene er altså
              stort sett samme data — forskjellen er de få ekstra dagene der din avgang ikke gikk.
            </p>
            <p className="text-sm text-muted-foreground">
              Vi testet også en <em>rikere</em> pool som bruker alle naboavganger i vinduet
              (~168 observasjoner i stedet for ~22). Den ble litt <strong>dårligere</strong>{" "}
              (målt på nytt 1.12.2026 på 4 500 bytter: 0,1148 mot 0,1128, og dårligere i alle 2 000 tilfeldige omtrekninger, så det er ikke flaks): avganger på andre tider av døgnet har systematisk andre
              forsinkelsesmønstre, og den skjevheten spiser opp gevinsten av flere observasjoner.
              Mer data er altså ikke automatisk bedre — derfor holder vi oss til nærmeste avgang.
            </p>
            <p className="text-sm text-muted-foreground">
              <strong>Kjent begrensning:</strong> sammenlikningen skjer per <em>plattform</em>{" "}
              (NSR-quay). Går samme linje i samme retning fra en annen plattform enkelte
              dager (typisk sporendringer for tog), faller de dagene ut av grunnlaget —
              det gir færre dager med data, men aldri feil tall. Busser har normalt fast
              plattform, så dette rammer i praksis mest skinnegående transport.
            </p>
            <p className="text-sm text-muted-foreground">
              I overgangsanalysen vises de to sporene også hver for seg. Med 1–2
              observasjoner blir et enkelt spor enten 0 % eller 100 % — det finnes
              ingen mellomting når man teller binært over én dag. Det kan se rart ut
              (0 % med margin, men 100 % med spurt når «Løp hvis du må» er på), men er
              korrekt: den ene dagen var gapet stort nok til å rekke ved å løpe, men
              ikke med vanlig gangfart + margin. Merket på kortet er det veide snittet, og blir ikke ekstremt av
              noen få dager. Antall dager vises alltid, så du kan vurdere
              påliteligheten selv.
            </p>
          </div>

          {IS_REISE && (
            <div id="plan-b" className="scroll-mt-8 space-y-3 pt-2">
              <h3 className="text-lg font-semibold">Plan B/C/D: hva skjer hvis du mister overgangen?</h3>
              <p className="text-muted-foreground leading-relaxed">
                Er sannsynligheten for å miste en overgang 5 % eller mer, viser
                reiseplanleggeren hva alternativet ditt er. Slik beregnes det:
              </p>
              <ol className="text-sm text-muted-foreground space-y-2 ml-4 list-decimal">
                <li>
                  Vi anslår når du realistisk står på overgangsstoppet hvis bussen er sen:{" "}
                  <em>planlagt ankomst + P80-ankomstforsinkelse + gangtid</em>. Mangler vi
                  P80-data antas 5 minutter (dette merkes i visningen).
                </li>
                <li>
                  Fra det tidspunktet søker vi en ny reise fra overgangsstoppet til
                  destinasjonen via Entur — tidligst 1 minutt etter avgangen du mistet,
                  og aldri samme avgang (serviceJourney) som en plan vi allerede har
                  regnet med. Første brukbare forslag blir <strong>plan B</strong>.
                </li>
                <li>
                  <strong>Ren gange vurderes alltid</strong>: er det raskere å gå til
                  destinasjonen enn å vente på neste buss, blir gange planen (gange
                  påvirkes ikke av forsinkelser, så kjeden slutter der). Neste buss vises
                  likevel som alternativ for de som heller vil vente — men den teller
                  ikke med i forventet ankomst. Gåtiden beregnes av Entur langs faktisk
                  gangnett med ganghastigheten du selv har valgt i filtrene; tilbyr ikke
                  hovedsøket gange, gjør vi et eget rent gangesøk.
                </li>
                <li>
                  Plan B får sin egen empiriske overgangssannsynlighet (samme metode som
                  hovedreisen). Er sjansen for at du trenger enda et alternativ fortsatt
                  minst 5 % — dvs. P(miste opprinnelig) × P(miste plan B) ≥ 5 % — henter vi{" "}
                  <strong>plan C</strong> (første avgang etter plan B), og så videre.
                </li>
                <li>
                  <strong>Ankomsten</strong> regnes som en blanding, ikke et snitt: sjansen for å være
                  fremme innen et klokkeslett er{" "}
                  <code className="text-xs bg-muted px-1 rounded">
                    P(rekker) × P(plan A fremme) + P(mister) × P(plan B fremme)
                  </code>
                  . Ankomsttiden vi viser, er klokkeslettet der den sjansen når 80 % (95 % med
                  «Viktig avtale»). For når plan B er fremme, bruker vi forsinkelsen plan A pleier å
                  ha på siste strekning, lagt på plan Bs rutetid.
                </li>
              </ol>
              <p className="text-sm text-muted-foreground">
                <strong>Forenkling du bør kjenne til:</strong> plan C søkes fra <em>samme</em>{" "}
                overgangsstopp som plan B (neste avgang derfra) — ikke fra plan Bs eventuelle
                egne overgangsstopp. Det dekker det vanlige tilfellet der alternativene er
                påfølgende avganger fra stoppet du står på, men er ikke en full sannsynlighetsmodell
                over alle mulige forgreninger.
              </p>
              <h4 className="text-base font-semibold pt-1">Bytte av avgang på et enkelt legg</h4>
              <p className="text-sm text-muted-foreground">
                Du kan bytte en enkelt del av reisen til en tidligere eller senere avgang av
                samme linje («Bytt avgang»). Da antar vi at kjøretiden er identisk med den
                opprinnelige avgangen, og skyver hele legget tilsvarende. Bytter du et legg
                midt i reisen slik at gapet til neste buss blir mindre enn gangtiden, flagges
                overgangen som brutt i rødt — vi skjuler den ikke.
              </p>
            </div>
          )}

          <div id="punktlighet" className="scroll-mt-8 space-y-3 pt-2">
            <h3 className="text-lg font-semibold">Definisjonen av «punktlig»</h3>
            <p className="text-muted-foreground leading-relaxed">
              Vi regner en stopp-passering som <strong>punktlig</strong> når forsinkelsen er{" "}
              <strong>høyst 2 minutter</strong> (avgangstid der den finnes, ellers ankomsttid).
              Tidlige passeringer regnes som i rute i dette målet. Bransjen har ingen
              universell definisjon — mange operatører bruker vinduer som −1 til +3 eller
              −1 til +5 minutter og teller per avgang. Våre tall er derfor ikke direkte
              sammenliknbare med operatørenes egne punktlighetsrapporter, og vil typisk
              se strengere ut.
            </p>
            <p className="text-muted-foreground leading-relaxed">
              Nettopp fordi tidlige passeringer teller som punktlige, viser vi{" "}
              <strong>«gikk for tidlig»</strong> som et eget tall ved siden av: andelen som
              passerte <strong>mer enn ett minutt før rutetid</strong>. En avgang som går
              for tidlig kan du ikke rekke, uansett hvor presis du selv er — men i
              punktlighetstallet ser den prikkfri ut. Grensen på ett minutt er satt fordi
              alt under stort sett er avrundingsstøy: av 12,2 millioner observasjoner er
              7,7 % negative i det hele tatt, men bare 2,8 % ligger under −1 minutt.
            </p>
            <p className="text-muted-foreground leading-relaxed">
              Andelen varierer kraftig med transportmiddel (målt uke 33–34 2026):
            </p>
            <div className="overflow-x-auto">
              <table className="text-sm border-collapse">
                <tbody>
                  {[["Fly", "61,6 %"], ["Båt/ferje", "9,4 %"], ["Buss", "2,7 %"],
                    ["Tog", "1,2 %"], ["Bybane", "0,1 %"]].map(([k, v]) => (
                    <tr key={k} className="border-b border-border/50 last:border-0">
                      <td className="py-1 pr-6">{k}</td>
                      <td className="py-1 font-mono">{v}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="text-muted-foreground leading-relaxed text-sm">
              At fly ligger så høyt er ventet: et fly trykker fra så snart ombordstigningen
              er ferdig, i stedet for å vente på oppsatt minutt. «For tidlig» betyr derfor
              ikke det samme for fly som for buss, og tallene bør ikke leses side om side
              uten det forbeholdet.
            </p>
          </div>
        </section>

        {/* === Nivå 3 === */}
        <section id="detaljert-metodikk" className="scroll-mt-8 space-y-4 pt-4 border-t border-border">
          <div className="flex items-center gap-2">
            <Database className="w-5 h-5 text-primary" />
            <h2 className="text-2xl font-bold">4. Detaljert metodikk</h2>
          </div>

          <div className="space-y-3">
            <h3 className="text-lg font-semibold">Datakjede</h3>
            {IS_REISE ? (
              <p className="text-muted-foreground leading-relaxed text-sm">
                Hver natt hentes forrige dags rådata fra Enturs BigQuery-tabell{" "}
                <code className="text-xs bg-muted px-1.5 py-0.5 rounded">
                  realtime_siri_et.realtime_siri_et_last_recorded
                </code>{" "}
                (SIRI ET = Service Interface for Real time Information / Estimated Timetable).
                Faktisk avgangs-/ankomsttid sammenliknes med planlagt tid, dataene
                kvalitetssikres, og observasjonene per (avgang, stopp, dag) skrives til
                ukentlige Parquet-filer som lastes opp til Cloudflare R2. De siste 14
                ukene beholdes der. <strong>All statistikk beregnes i nettleseren
                din</strong> med DuckDB-WASM direkte mot Parquet-filene — det finnes
                ingen statistikk-server.
              </p>
            ) : (
              <p className="text-muted-foreground leading-relaxed text-sm">
                Hver natt henter vi forrige dags rådata fra Enturs BigQuery-tabell{" "}
                <code className="text-xs bg-muted px-1.5 py-0.5 rounded">
                  realtime_siri_et.realtime_siri_et_last_recorded
                </code>{" "}
                (SIRI ET = Service Interface for Real time Information / Estimated Timetable).
                Vi sammenlikner faktisk avgangs-/ankomsttid med planlagt tid, kvalitetssikrer
                dataene, og lagrer i en SQLite-database. Aggregerte data eksporteres til
                Parquet-filer for klient-side persentilberegning via DuckDB-WASM i nettleseren.
              </p>
            )}
          </div>

          <div className="space-y-3 pt-2">
            <h3 className="text-lg font-semibold">{IS_REISE ? "Datagrunnlag" : "Aggregeringsnivåer"}</h3>
            <div className="space-y-2 text-sm">
              <div className="p-3 rounded bg-muted/40 border border-border">
                <div className="font-mono text-xs text-primary">journey_stop_daily</div>
                <p className="text-muted-foreground mt-1">
                  {IS_REISE
                    ? "Rå observasjon per avgang per stopp per dag. Lagres som ukentlige Parquet-filer på R2; de siste 14 ukene beholdes."
                    : "Rå observasjon per avgang per stopp. Beholdes i 90 dager. Eksporteres til ukentlige Parquet-filer for klient-side persentilberegning."}
                </p>
              </div>
              {!IS_REISE && (
                <>
                  <div className="p-3 rounded bg-muted/40 border border-border">
                    <div className="font-mono text-xs text-primary">journey_stop_weekly</div>
                    <p className="text-muted-foreground mt-1">
                      13-ukers rullende vindu, vektet snitt per (avgang, stopp). Brukes til
                      reiseprofil og dagsvise grafer.
                    </p>
                  </div>
                  <div className="p-3 rounded bg-muted/40 border border-border">
                    <div className="font-mono text-xs text-primary">line_hourly_profile, stop_hourly_profile</div>
                    <p className="text-muted-foreground mt-1">
                      30-dagers rullende snitt per time. Brukes til timesgrafene på linje- og
                      stoppanalysesidene.
                    </p>
                  </div>
                  <div className="p-3 rounded bg-muted/40 border border-border">
                    <div className="font-mono text-xs text-primary">line_daily, stop_daily, daily_summary</div>
                    <p className="text-muted-foreground mt-1">
                      Per-dag aggregat. Ubegrenset historikk. Brukes til topplister, kart og
                      trendgrafer.
                    </p>
                  </div>
                </>
              )}
              {IS_REISE && (
                <p className="text-muted-foreground text-xs">
                  Dette er det eneste datagrunnlaget — alle persentiler,
                  overgangssannsynligheter og plan B-beregninger går tilbake til disse rå
                  observasjonene. I tillegg forhåndsberegnes noen små oppsummeringsfiler
                  hver natt fra de samme rådataene (dagstall, topplister, kartdata,
                  linjenavn), slik at oversikts- og kartsidene slipper å skanne Parquet
                  ved hvert besøk. Analysevinduene der er 7, 30 og 90 dager.
                </p>
              )}
            </div>
          </div>

          <div className="space-y-3 pt-2">
            <h3 className="text-lg font-semibold">Filtrering og kvalitetssikring</h3>
            <ul className="text-sm text-muted-foreground space-y-1.5 ml-4 list-disc">
              <li>
                Bare data fra NSR-registrerte stopp (<code className="text-xs bg-muted px-1 rounded">NSR:Quay:*</code>) inkluderes
                — fjerner stoppdata uten kobling til nasjonalt stopperegister.
              </li>
              <li>
                Dwell time begrenset til [0, 600] sekunder — verdier utenfor antas å være
                feilrapporteringer.
              </li>
              <li>
                {IS_REISE ? (
                  <>
                    Ekstreme forsinkelser (over ±2 timer) kappes ikke, men inkluderes som
                    de er — de er ofte reelle hendelser (streik, snøstorm,
                    infrastrukturproblemer), men kan også være klokke- eller GPS-feil.
                  </>
                ) : (
                  <>
                    Forsinkelser over ±120 minutter logges som <em>outliers</em> i en egen
                    kvalitetslogg, men inkluderes fortsatt i statistikken (de er ofte reelle
                    hendelser som streik, snøstorm eller infrastrukturproblemer).
                  </>
                )}
              </li>
              <li>
                Avlyste avganger telles separat (ikke som «veldig sen»).
              </li>
            </ul>
          </div>

          {IS_REISE && (
            <div className="space-y-3 pt-2">
              <h3 className="text-lg font-semibold">Sanntidsdekning</h3>
              <p className="text-muted-foreground leading-relaxed text-sm">
                Dekningsprosenten på oversikten måles ved innhenting: av alle
                (avgang, stopp)-passeringer i Enturs SIRI ET-feed for dagen, hvor stor andel
                hadde faktisk rapportert tid. <strong>Avlyste avganger holdes utenfor</strong>{" "}
                dekningsmålet — en avlyst buss har naturlig nok ingen sanntid, og det er ikke
                «manglende data». Avlysninger telles i stedet separat (som unike avganger)
                og vises i egne kolonner. <strong>Viktig forbehold:</strong> nevneren er
                passeringer som finnes i sanntids-feeden — en buss som aldri sender noe som
                helst, er usynlig også i nevneren. Tallet er dermed et{" "}
                <em>øvre estimat</em>: «av det som ble rapportert inn, hvor mye hadde
                tidsdata». Full dekning mot ruteplanen ville krevd sammenlikning med
                planlagte rutetider (NeTEx), som ikke gjøres i dag. Dekning måles fra
                5. juli 2026 og avlysninger fra 6. juli 2026 — eldre dager har ingen verdi.
              </p>
            </div>
          )}

          <div className="space-y-3 pt-2">
            <h3 className="text-lg font-semibold">Klient-side persentiler (DuckDB-WASM)</h3>
            <p className="text-muted-foreground leading-relaxed text-sm">
              Persentiler og overgangsstatistikk beregnes med <strong>DuckDB-WASM</strong> —
              en SQL-motor som kjører i nettleseren og spør direkte mot Parquet-filene på
              R2. Den henter bare de delene av filene den faktisk trenger, via HTTP range
              requests. Motoren (~7 MB) lastes først når du gjør noe som trenger den —
              velger et stoppested, starter et søk — slik at selve sidelasten forblir
              lett.
            </p>
          </div>

          <div className="space-y-3 pt-2">
            <h3 className="text-lg font-semibold">Kildekode og kontakt</h3>
            <p className="text-muted-foreground leading-relaxed text-sm">
              Dette er et personlig prosjekt under aktiv utvikling. Spørsmål, tilbakemeldinger
              eller forslag mottas gjerne — kontakt:{" "}
              <a
                href="https://emoldestad.no"
                target="_blank"
                rel="noopener noreferrer"
                className="text-primary hover:underline"
              >
                emoldestad.no
              </a>
              .
            </p>
          </div>
        </section>

        {/* === Nivå 4 — begrensninger === */}
        <section id="begrensninger" className="scroll-mt-8 space-y-4 pt-4 border-t border-border">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-5 h-5 text-amber-600" />
            <h2 className="text-2xl font-bold">5. Begrensninger og kjente svakheter</h2>
          </div>

          <div className="space-y-3 text-sm text-muted-foreground">
            <Limitation title="Dekningen varierer per operatør og transportmiddel">
              Vi har sanntidsdata fra de aller fleste norske operatører i SIRI ET-feeden,
              men hvor komplett rapporteringen er varierer — per operatør, transportmiddel
              og linje. Sanntidsdekningen på oversikten viser dette per dag. Statistikk for
              kombinasjoner med tynn rapportering bygger på færre observasjoner (antall
              vises alltid).
            </Limitation>

            <Limitation title="Ikke alle avganger rapporteres">
              Selv om en avgang står i rutetabellen, kan den mangle sanntidsdata (defekt sensor,
              nedetid hos operatøren, kjøretøy uten kommunikasjon). Disse «manglende» avgangene
              kan ikke skilles fra avlyste avganger med full sikkerhet.
            </Limitation>

            <Limitation title="Forsinkelse måles primært ved avgang fra stopp">
              Der bussen rapporterer avgangstid, er det den som telles — en buss som står
              3 minutter ekstra på terminalen regnes som sen ved avgang, selv om kjøretiden
              mellom stoppene var normal. Mangler avgangstiden, brukes ankomsttiden i
              stedet. Overgangsanalysen bruker derimot alltid ankomsttid for bussen du
              kommer med og avgangstid for bussen du skal rekke — det er de tidspunktene
              som avgjør om du rekker byttet.
            </Limitation>

            <Limitation title="Datatilgjengelighet kan variere">
              {IS_REISE
                ? "Pipelinen kjøres hver natt, men kan feile pga. nettverk eller endringer i Enturs API. Da mangler de nyeste dagene i statistikken til den kjøres igjen — reisesøket påvirkes ikke (det går direkte mot Entur)."
                : "Pipelinen kjøres hver natt, men kan feile pga. nettverk eller endringer i Enturs API. Hvis du ser en oransje varselbjelke i sidemenyen, er data eldre enn 2 dager."}
            </Limitation>

            {IS_REISE && (
              <Limitation title="Plan B-kjeden er en forenklet modell">
                Fallback-alternativene (plan B/C/D) antar at du står på det opprinnelige
                overgangsstoppet, og at alternativene er påfølgende avganger derfra. Kjeden
                modellerer ikke forgreninger der plan B har sitt eget overgangsstopp et annet
                sted. Forventet ankomst er derfor et estimat med kjente forenklinger — hele
                regnestykket vises åpent slik at du kan vurdere det selv.
              </Limitation>
            )}

            <Limitation title="Persentiler og sannsynligheter trenger nok observasjoner">
              For sjeldne kombinasjoner (avgang om natten, sjelden linje, lite trafikkert
              stopp) kan persentiler og overgangssannsynligheter være basert på få
              observasjoner. Vi skjuler ikke tallene, men viser alltid antall observasjoner
              de er basert på, og en advarsel når det er under 5. Se{" "}
              <a href="#persentiler" className="text-primary hover:underline">seksjonen om persentiler</a>{" "}
              for hvorfor tallene kan se merkelige ut med lite data.
            </Limitation>
          </div>
        </section>

        {/* === Nivå 5 — teknisk referanse === */}
        <section id="teknisk" className="scroll-mt-8 space-y-6 pt-4 border-t border-border">
          <div className="flex items-center gap-2">
            <Calculator className="w-5 h-5 text-primary" />
            <h2 className="text-2xl font-bold">6. Teknisk referanse</h2>
          </div>
          <p className="text-muted-foreground leading-relaxed">
            Alt regnestykket, uten forenkling: hver formel som brukes på tallene,
            hvilken spørring som driver hvilket tall på skjermen, og fellene i
            datagrunnlaget som har gitt feil svar før. Ment for deg som vil
            etterprøve tallene — eller finne feil i dem.
          </p>

          {/* ---- 5.1 Formler ---- */}
          <div id="formler" className="scroll-mt-8 space-y-3">
            <h3 className="text-lg font-semibold">6.1 Formelsamling</h3>

            <Formula
              name="Forsinkelse"
              expr="forsinkelse_min = (faktisk_tid − planlagt_tid) / 60"
              where={[
                ["faktisk_tid", "departureTime / arrivalTime fra SIRI ET"],
                ["planlagt_tid", "aimedDepartureTime / aimedArrivalTime"],
              ]}
            >
              Regnes separat for ankomst og avgang ved hvert stopp. Negativ verdi =
              før rutetid. Der begge finnes, er det avgangsforsinkelsen som brukes
              som «forsinkelsen ved stoppet», siden det er den som påvirker deg som
              står og venter.
            </Formula>

            <Formula
              name="Persentil (PERCENTILE_CONT)"
              expr={"sorter observasjonene stigende\nposisjon = p × (n − 1)\nP = v[⌊posisjon⌋] + (posisjon − ⌊posisjon⌋) × (v[⌈posisjon⌉] − v[⌊posisjon⌋])"}
              where={[
                ["p", "0,50 / 0,80 / 0,95"],
                ["n", "antall observasjoner"],
                ["v", "sortert liste med forsinkelser"],
              ]}
            >
              Lineær interpolasjon mellom nabo-observasjoner — persentilen er derfor
              ikke nødvendigvis en verdi som faktisk er målt. Med få observasjoner
              blir tallet ustabilt; se{" "}
              <a href="#persentiler" className="text-primary hover:underline">seksjonen om persentiler</a>{" "}
              for et regneeksempel.
            </Formula>

            <Formula
              name="Overgangssannsynlighet (empirisk)"
              expr="P(rekker) = |{ d ∈ D : gap_d ≥ gangtid + margin }| / |D|"
              where={[
                ["D", "historiske dager der BEGGE avgangene faktisk gikk"],
                ["gap_d", "faktisk avgang − faktisk ankomst, den dagen"],
                ["margin", "1 min: du må være på holdeplassen minst ett minutt før bussen går. 0 min for T-bane til T-bane uten gange"],
              ]}
            >
              Ren opptelling, ikke en modell: vi antar ingen fordeling, teller bare
              hvor ofte marginen faktisk holdt. Derfor er antall dager avgjørende for
              hvor mye tallet er verdt, og vises alltid ved siden av.
            </Formula>

            <Formula
              name="Gap over midnatt"
              expr="gap = (gap < −720) ? gap + 1440 : gap"
            >
              En overgang som krysser midnatt gir et stort negativt gap (f.eks. −1380
              min når du bytter 23:55 → 00:15). Grensen på −720 min (12 timer) skiller
              det fra en ekte negativ margin.
            </Formula>

            <Formula
              name="Naboavgang-proxy (nivå 3, «pool»)"
              expr="gap_d = planlagt_gap + (avgangsforsinkelse_d − ankomstforsinkelse_d)"
              where={[
                ["planlagt_gap", "differansen i RUTETABELLEN for din reise"],
                ["_d", "målt på nærmeste avgang innen ±60 min den dagen"],
              ]}
            >
              Brukes når din egen avgang har for få dager. Merk at vi beholder{" "}
              <em>ditt</em> planlagte gap og kun låner forsinkelsene fra naboavgangen.
              Å sammenlikne naboavgangenes klokkeslett direkte ville målt gapet til en
              helt annen avgang enn den du skal rekke. Derfor vises heller ikke
              klokkeslett for denne kilden.
            </Formula>

            <Formula
              name="«Løp hvis du må»"
              expr={"løpetid = gangtid × gangfart / 12 km/t\nkrav = min(gangtid + margin, løpetid + 10 sek)\nP(rekker) = P(gap ≥ krav)"}
            >
              Et valg under Innstillinger, av som standard. Er det av, regnes hvert
              bytte med vanlig gange pluss margin. Er det på, teller et bytte som
              rukket hvis du rekker det ved å løpe: kravet blir det minste av
              gange + margin og løpetid + 10 sek, og det tallet brukes på kortet, i
              totalen og i anbefalingen. Gangtiden er Enturs (ved gangfarten du har
              valgt under Filtre); løpetiden er den samme strekningen skalert til
              12 km/t, den måles ikke på nytt. Raden «Spurt» i overgangsanalysen
              vises bare når valget er på.
            </Formula>

            <Formula
              name="Samlet sannsynlighet for hele reisen"
              expr="P(hele reisen) = ∏ P(rekker overgang i)"
            >
              Produktet av alle overgangene i reiseforslaget. Dette forutsetter at
              overgangene er <strong>uavhengige</strong>, noe de strengt tatt ikke er:
              er du først forsinket, slår det gjerne ut på flere bytter samtidig.
              Tallet er derfor et forsiktig anslag — se{" "}
              <a href="#begrensninger" className="text-primary hover:underline">begrensninger</a>.
              Brutte overganger (gap kortere enn ren gangtid) teller som 0.
            </Formula>

            <Formula
              name="Sannsynlighet for å trenge plan B, C, D …"
              expr={"P(trenger plan 1) = 1 − P(rekker overgangen)\nP(trenger plan k+1) = P(trenger plan k) × (1 − P(rekker plan k))"}
            >
              Kjeden kuttes når sannsynligheten faller under 5 %, etter maksimalt 4
              ledd, eller når ren gange er raskest (gange er deterministisk og
              avslutter kjeden).
            </Formula>

            <Formula
              name="Estimert tid"
              expr="estimert_tid = rutetid + P50(forsinkelse for denne avgangen ved dette stoppet)"
            >
              Vises som «~HH:MM». P80/P95 bruker samme uttrykk med annen persentil.
              Finnes ikke tall for akkurat din avgang, faller vi tilbake på det
              aggregerte tallet for (stopp, linje) — det merkes med «~» foran.
            </Formula>

            <Formula
              name="Dwell time (stoppetid)"
              expr="dwell_sek = avgangstid − ankomsttid,  beholdes kun når 0 ≤ dwell_sek ≤ 600"
            >
              Negative verdier og alt over 10 minutter forkastes som målefeil eller
              regulering/pause, ikke ordinær av- og påstigning.
            </Formula>

            <Formula
              name="Markørstørrelse på forsinkelseskartet"
              expr="radius = min(10, 0,8 + log₁₀(antall_avganger) × 3,1)"
            >
              Logaritmisk, ellers ville noen få knutepunkter med titusenvis av
              avganger dekket hele kartet. Rent visuelt — påvirker ingen statistikk.
            </Formula>
          </div>

          {/* ---- 6.2 Hva driver hvilket tall ---- */}
          <div id="kobling" className="scroll-mt-8 space-y-3 pt-2">
            <h3 className="text-lg font-semibold">6.2 Hva driver hvilket tall</h3>
            <p className="text-muted-foreground leading-relaxed text-sm">
              Alle spørringene kjører i nettleseren mot Parquet-filene. Én tabellrad
              per tall du ser på skjermen:
            </p>
            <div className="overflow-x-auto">
              <table className="w-full text-sm border-collapse">
                <thead>
                  <tr className="border-b border-border text-left">
                    <th className="py-2 pr-3 font-semibold">Tallet på skjermen</th>
                    <th className="py-2 pr-3 font-semibold">Hvor det kommer fra</th>
                    <th className="py-2 font-semibold">Kode</th>
                  </tr>
                </thead>
                <tbody>
                  <WiringRow
                    ui="~P50 / P80 / P95 per stopp"
                    source="Persentiler per (stopp, linje) over alle dager i valgt periode"
                    file="useTripDelayDistribution()"
                  />
                  <WiringRow
                    ui="Estimert avgang/ankomst øverst på kortet"
                    source="Per-avgang-persentil matchet på stabil avgangs-ID; så samme linje og rutetid (±3 min) når ID-en er ny; så ±1t, ±2t og aggregatet"
                    file="legTimingSql()"
                  />
                  <WiringRow
                    ui="Sannsynlighet for å rekke bytte"
                    source="Dag-for-dag-opptelling, tre matchenivåer (stabil ID → eksakt rutetid → naboavganger ±60 min)"
                    file="sjGapSql() / aimedGapSql() / poolGapSql()"
                  />
                  <WiringRow
                    ui="Plan B/C/D-treet"
                    source="Nytt Entur-søk fra byttestoppet, med samme overgangsberegning på hvert ledd"
                    file="useFallbackChain()"
                  />
                  <WiringRow
                    ui="Antall dager i datagrunnlaget"
                    source="COUNT(DISTINCT date) over hele det registrerte datasettet"
                    file="«duck-data-range»"
                  />
                </tbody>
              </table>
            </div>
            <p className="text-xs text-muted-foreground leading-relaxed">
              Rekkefølgen er ikke tilfeldig: reiseforslagene vises så snart Entur har
              svart, og forsinkelsestallene fylles inn etterpå. Tidligere ventet hele
              siden på statistikken før noe som helst kom på skjermen.
            </p>
          </div>

          {/* ---- 6.3 Datakjeden ---- */}
          <div id="datakjede-teknisk" className="scroll-mt-8 space-y-3 pt-2">
            <h3 className="text-lg font-semibold">6.3 Datakjeden, teknisk</h3>
            <pre className="overflow-x-auto rounded-lg border border-border bg-muted/30 px-3 py-3 text-[11px] font-mono leading-relaxed whitespace-pre">
{`SIRI ET (sanntid, Entur)
  └─ BigQuery: realtime_siri_et_last_recorded
      └─ nattlig jobb: beregner forsinkelse + dagtype per stopp-passering
          └─ SQLite: journey_stop_daily   (rå observasjoner, 90 dager)
              └─ ukentlige Parquet-filer (ZSTD), skrevet i TO sorteringer:
                   …-by-line.parquet   sortert på line_ref  → linjespørringer
                   …-by-stop.parquet   sortert på stop_ref  → stopp-/reisespørringer
                  └─ Cloudflare R2 (offentlig, HTTP range requests)
                      └─ DuckDB-WASM i nettleseren din
                          └─ tallene på skjermen`}
            </pre>
            <p className="text-muted-foreground leading-relaxed text-sm">
              De to sorteringene er ikke duplisering for moro skyld. Parquet lagrer
              min/max per radgruppe, og en spørring kan bare hoppe over radgrupper
              langs kolonnen filen faktisk er sortert på. Med feil sortering må
              nesten hele filen lastes ned.
            </p>
            <p className="text-muted-foreground leading-relaxed text-sm">
              Ingenting av det du søker på sendes til en server: reiseforslagene hentes
              fra Entur, og all forsinkelsesstatistikk regnes ut lokalt i nettleseren
              din mot filer som ligger åpent tilgjengelig.
            </p>
          </div>

          {/* ---- 6.4 Feller i datagrunnlaget ---- */}
          <div id="feller" className="scroll-mt-8 space-y-3 pt-2">
            <h3 className="text-lg font-semibold">6.4 Feller i datagrunnlaget</h3>
            <p className="text-muted-foreground leading-relaxed text-sm">
              Egenskaper ved dataene som har gitt feil svar før, og som er verdt å
              kjenne til hvis du bruker de samme kildene:
            </p>

            <Gotcha title="Avgangs-IDen er ikke stabil over tid">
              <p>
                Skyss' <code>serviceJourneyId</code> har formen{" "}
                <code>SKY:ServiceJourney:&#123;linje&#125;-&#123;versjon&#125;-&#123;avgang&#125;</code>,
                og det midterste leddet endres nesten daglig når ruteplanen
                republiseres. Samme 10:00-avgang hadde <strong>23 ulike IDer på 35
                dager</strong>, og 38,9 % av alle IDer finnes på bare én dato.
              </p>
              <p>
                Matcher man på hele IDen, får man ~1 dags data og tror man har målt
                noe. Vi matcher derfor på det siste leddet, som bare endres ved en
                ekte ruteendring.
              </p>
            </Gotcha>

            <Gotcha title="Dagtypen ble regnet feil for alle andre dager enn hverdag">
              <p>
                Funksjonen som bestemmer dagtype tolket et fullt tidsstempel som en
                ugyldig dato, og falt stille tilbake på «hverdag». Resultatet var at
                lørdags-, søndags- og 17. mai-reiser ble sammenliknet med{" "}
                <strong>hverdagsstatistikk</strong> — uten noen feilmelding.
              </p>
              <p>
                Rettet august 2026. Funksjonen kaster nå heller en feil enn å gjette,
                nettopp fordi den stille gjetningen var det som skjulte problemet.
              </p>
            </Gotcha>

            <Gotcha title="Stoppesteds-IDer slås sammen og gjenbrukes">
              <p>
                Nasjonal stoppestedsregister-IDer (<code>NSR:StopPlace:…</code>) er
                ikke evige: steder slås sammen og får nye IDer. Et søk kan derfor peke
                på en ID vår historikk ikke kjenner, selv om dataene finnes under den
                gamle. Da vises «ingen data» selv om det finnes.
              </p>
            </Gotcha>

            <Gotcha title="Manglende sanntid kan ikke skilles fra innstilte avganger">
              <p>
                En avgang uten sanntidsdata kan være innstilt, eller den kan ha kjørt
                med defekt utstyr. Vi teller den ikke som «forsinket», men vi kan heller
                ikke telle den som «kjørte». Overgangssannsynligheten regnes derfor
                kun over dager der begge avgangene <em>faktisk rapporterte</em>.
              </p>
            </Gotcha>

            <Gotcha title="Transportmiddelet heter ikke det samme overalt">
              <p>
                Sanntidsfeeden og reiseplanleggeren bruker ulike ord om samme
                ting. Båtruter kommer som <code>ferry</code> i sanntidsdataene,
                men som <code>water</code> fra Entur Journey Planner. Matcher man
                bare det ene, ser båt ut som «ingen data» selv om dataene finnes —
                og det er nettopp båt vi har mest av utenom buss.
              </p>
              <p>
                Er <code>vehicleMode</code> tom, tolkes den som buss. Det gjør at
                ekspressbusser og lignende havner i buss-sekken framfor å få egen
                merkelapp.
              </p>
            </Gotcha>

            <Gotcha title="Hvor mye data finnes per transportmiddel">
              <p>
                Vi henter fra <strong>alle operatørene</strong> i SIRI ET-feeden —
                23 av dem i skrivende stund, der Ruter er størst, ikke Skyss.
                Fordelingen er likevel skjev: målt over to uker i august 2026 var
                det ca. 14,4 millioner buss-observasjoner mot 151 000 tog,
                99 000 båt og 15 000 bybane.
              </p>
              <p>
                Tog, båt og bybane har altså ekte tall, men fra langt færre linjer
                og avganger. Antall observasjoner står alltid ved siden av tallet —
                det er den beste pekepinnen på hvor mye vekt du bør legge på det.
              </p>
            </Gotcha>
          </div>
        </section>

        <footer className="pt-6 border-t border-border text-xs text-muted-foreground space-y-2">
          <p className="flex items-center gap-1.5">
            <ExternalLink className="w-3 h-3" />
            <a
              href="https://data.entur.no/domain/public-transport-data/product/realtime_siri_et"
              target="_blank"
              rel="noopener noreferrer"
              className="hover:underline"
            >
              Datakatalog hos Entur — SIRI ET
            </a>
          </p>
          {IS_REISE && (
            <p className="flex items-center gap-1.5">
              <ExternalLink className="w-3 h-3" />
              <a
                href="https://developer.entur.org/pages-journeyplanner-journeyplanner"
                target="_blank"
                rel="noopener noreferrer"
                className="hover:underline"
              >
                Enturs dokumentasjon — Journey Planner API
              </a>
            </p>
          )}
          <p>
            Inneholder data under Norsk lisens for offentlige data (NLOD 2.0), distribuert av
            Entur AS. Statistikken er bearbeidet og aggregert av denne tjenesten — Entur står
            ikke ansvarlig for tolkning eller fremstilling av tallene.
          </p>
        </footer>
      </div>
    </Layout>
  );
}

// ---------------------------------------------------------------------------
// «Det vi legger til Enturs reiseplanlegger» (2026-11-30, Emilies ønske): én
// oversikt over hver endring, antagelsen den hviler på, og hvor sikker den er.
// Hold den i takt med lib/trip-model.ts og simpleAnswer i trip-planner.tsx —
// endrer du en konstant eller regel, endre teksten her.
// ---------------------------------------------------------------------------

type Certainty = "tested" | "partly" | "assumed" | "choice";
const CERTAINTY: Record<Certainty, { label: string; help: string; dot: string }> = {
  tested: { label: "Målt og testet", help: "Målt i dataene våre og sjekket mot hva som faktisk skjedde.", dot: "bg-foreground" },
  partly: { label: "Delvis målt", help: "Bygger på målinger, men grunnlaget er tynt, kort eller ikke testet på alle typer reiser.", dot: "bg-foreground/50" },
  assumed: { label: "Antagelse", help: "Rimelig og forsiktig, men ikke målt av oss.", dot: "border-2 border-foreground/70" },
  choice: { label: "Valg", help: "En avveining (hva er det verdt å dra tidligere?), ikke noe som kan være sant eller usant.", dot: "border-2 border-dashed border-foreground/70" },
};
const CERTAINTY_ORDER: Certainty[] = ["tested", "partly", "assumed", "choice"];

function CertaintyMark({ c }: { c: Certainty }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.06em] whitespace-nowrap">
      <span aria-hidden className={`inline-block h-2.5 w-2.5 rounded-full ${CERTAINTY[c].dot}`} />
      {CERTAINTY[c].label}
    </span>
  );
}

type Change = {
  title: string;
  /** Hva Entur gjør, og hva vi gjør i tillegg — konkret. */
  what: React.ReactNode;
  /** Antagelsen endringen hviler på. Utelates for rene feilrettinger. */
  assumption?: React.ReactNode;
  /** Utelates når punktet ikke hviler på noe som kan være usant. */
  certainty?: Certainty;
  /** Hva sikkerheten bygger på (målinger, tester, kilder). */
  basis?: React.ReactNode;
  href?: string;
};

function ChangeItem({ item }: { item: Change }) {
  return (
    <div className="border-l-2 border-foreground/25 pl-3 py-1 space-y-1.5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <div className="font-semibold">{item.title}</div>
        {item.certainty && <CertaintyMark c={item.certainty} />}
      </div>
      <div className="text-sm leading-relaxed space-y-1.5">{item.what}</div>
      {item.assumption && (
        <p className="text-sm text-muted-foreground leading-relaxed">
          <span className="font-medium text-foreground">Antar: </span>{item.assumption}
        </p>
      )}
      {(item.basis || item.href) && (
        <p className="text-sm text-muted-foreground leading-relaxed">
          {item.basis && <><span className="font-medium text-foreground">Grunnlag: </span>{item.basis}</>}
          {item.href && <> <a href={item.href} className="text-primary hover:underline whitespace-nowrap">Les mer →</a></>}
        </p>
      )}
    </div>
  );
}

/** Lite regneeksempel inne i et endringspunkt. */
function Example({ children }: { children: React.ReactNode }) {
  return (
    <div className="rounded bg-muted/50 border border-border/60 px-3 py-2 text-[13px] text-muted-foreground leading-relaxed space-y-1">
      {children}
    </div>
  );
}

const CHANGE_GROUPS: { title: string; items: Change[] }[] = [
  {
    title: "Når bør du dra?",
    items: [
      {
        title: "«Vanlig dag» og «Viktig avtale»",
        what: <p>Du velger hvor viktig det er å rekke fram: «Vanlig dag» betyr fremme i tide minst
          fire av fem dager, «Viktig avtale» nesten alltid. Valget styrer også ankomsttiden vi viser
          (tiden du er fremme innen fire av fem dager, eller nesten alltid).</p>,
        certainty: "choice",
        basis: <>brukertester i november 2026.</>,
      },
      {
        title: "Seneste avgang som holder",
        what: <>
          <p>Entur sorterer etter tid. Vi anbefaler den seneste avgangen som er fremme før fristen
            minst fire av fem dager («Vanlig dag») eller nesten alltid, 19 av 20 dager («Viktig
            avtale»). Holder ingen av forslagene, sier vi det og viser det beste.</p>
          <p>Finnes det en avgang høyst 10 min tidligere som er fremme nesten alltid, nevner vi den
            som et råd («Vil du være sikrere: …»). Den endrer ikke valget.</p>
          <p>Ofte ryker byttet, men du kommer likevel fram i tide med plan B. Da sier svaret rett
            ut at du bør regne med plan B.</p>
        </>,
        certainty: "choice",
        basis: <>«Fire av fem» og «nesten alltid» er de samme ordene vi bruker i svaret, så det vi
          anbefaler og det vi sier, stemmer alltid. Tidligere veide vi venting mot risiko med flere
          innstilte tall; den regelen ble byttet ut 1. desember 2026 fordi den var vanskelig å
          forklare.</>,
      },
      {
        title: "Linjer vi ikke har målinger for",
        what: <>
          <p>Mangler vi historikk for en linje, bruker vi hvor forsinket linjer av samme type og
            omtrent samme lengde pleier å være: vanlige busser, flybusser, ekspressbusser,
            langdistansebusser, tog, trikk og T-bane, eller båt. Typen kommer fra Enturs
            linjeregister. Forslaget får da en vanlig «N av 10», merket «anslått».</p>
          <Example>
            <p>Vanlig buss under 40 min: 4 av 5 turer er høyst 4,7 min forsinket.</p>
            <p>Ekspressbuss over 90 min: 4 av 5 er høyst 13,6 min forsinket.</p>
          </Example>
        </>,
        assumption: <>at linjene vi mangler data for, er omtrent like ofte forsinket som de vi har
          målt av samme type.</>,
        certainty: "partly",
        basis: <>målt på 1,4 mill. turer på alle linjer med data, 2.–29. november 2026, ved nest siste
          stopp. Flybussene og ekspressbussene vi mangler data for (f.eks. Flybussen Bergen,
          Nor-Way, Vy) har vi ikke kunnet måle selv. Fly uten data regnes fortsatt etter
          rutetiden.</>,
      },
    ],
  },
  {
    title: "Hvor ofte er du fremme i tide?",
    items: [
      {
        title: "Historikk for akkurat din avgang",
        what: <p>Entur viser rutetiden. Vi legger til hvordan den samme avgangen faktisk har gått de
          siste 30 dagene, bare på samme type dag (hverdag, lørdag, søndag, helligdag).</p>,
        assumption: <>at de siste ukene sier noe om neste tur, og at ruten eller veien ikke er lagt
          om siden.</>,
        certainty: "partly",
        basis: <>tallene er telt rett fra Enturs sanntidsdata. At de treffer framover, er bare sjekket
          på et lite utvalg reiser. En større kontroll er planlagt.</>,
        href: "#persentiler",
      },
      {
        title: "Når bussen allerede er underveis",
        what: <>
          <p>Når Entur har sanntid for en buss, viser Entur en forventet tid i stedet for
            rutetiden. Da bruker vi Enturs forventede tid, og legger til hvor mye slike
            forventede tider pleier å bomme. Hvor mye de bommer, avhenger av transportmiddelet, av om
            Entur allerede sier at avgangen er sen, og av hvor lenge det er til avgang: ti minutter
            før er de sikrere enn en time før.</p>
          <p>Avgangens egen forsinkelse fra andre dager legger vi ikke oppå Enturs tid. Det ville
            telt forsinkelsen to ganger. Men for en buss Entur viser i rute eller under 2 min sen,
            ser vi på hvor sen akkurat den avgangen pleier å være. «I rute» en halvtime før fanger
            ikke opp at en buss pleier å bli sen underveis: en avgang som vanligvis er 6 min sen,
            kommer som oftest omtrent 6 min sent selv om skjermen sier «i rute». Da regner vi med
            det. En avgang som pleier å være presis, får tilsvarende mindre slingringsmonn enn før.
            Uten sanntid bruker vi historikken, regnet fra rutetiden.</p>
          <p>For et bytte bruker vi likevel de dagene vi har målt akkurat det byttet, flyttet til
            dagens tider. De viser om de to avgangene pleier å være sene samtidig, for eksempel to
            T-baner som går etter hverandre på samme spor. Det vet ikke Enturs tider.</p>
        </>,
        assumption: <>at bommen vi målte, er typisk også andre dager. Dagene varierer mye.</>,
        certainty: "partly",
        basis: <>målt på 60 plattformer i Oslo, Bergen, Trondheim, Stavanger og Kristiansand, seks
          dager (24.–30. november 2026), 35 000 prognoser. T-banen traff innen 1 min 78 % av
          gangene. En buss Entur sa var i rute, gikk mer enn 1 min før den forventede tiden 2 % av
          gangene; en buss som alt var minst 2 min sen, 22 %. Tog og båt er ikke målt og regnes
          som buss. Avgangens vanlige forsinkelse (fra 12. desember 2026): tilpasset på halvparten av
          dagene og testet på resten. For busser i rute som pleier å være minst 5 min sene, holdt
          tiden vi sier fire av fem ganger skal holde, 50–99 % av gangene mot 22–37 % før; for
          presise busser 75–85 % mot 89–96 % før.</>,
      },
      {
        title: "Reiser med bytte",
        what: <>
          <p>Har reisen et bytte, regner vi ut sjansen for å være fremme før fristen slik:</p>
          <Example>
            <p>sjanse = P(rekker byttet) × P(plan A er fremme i tide)
              + P(mister byttet) × P(plan B er fremme i tide)</p>
          </Example>
          <p>Vi regner altså ikke ut en gjennomsnittlig reisetid. Et snitt av «fremme 08:50» og
            «fremme 09:20» sier lite om du rekker et møte kl. 09:00; sjansen gjør det.</p>
        </>,
      },
      {
        title: "Plan B",
        what: <>
          <p>Entur sier ikke hva som skjer om du mister et bytte. Vi søker neste mulighet fra
            byttestedet (neste buss, en annen linje eller å gå), og regner med begge utfallene:
            rekker du byttet, kommer du fram med plan A; ellers med plan B.</p>
          <p>Når plan B kommer fram, slår vi ikke opp i plan B-avgangens egen historikk. Vi tar i
            stedet forsinkelsen plan A pleier å ha på siste strekning, og legger den på plan Bs
            rutetid. Det er en forenkling som sparer mye regnetid. Ofte er siste strekning samme
            linje i begge planene, og da er den rimelig.</p>
        </>,
        assumption: <>at plan B er omtrent like forsinket som plan A på siste strekning. Går plan B
          med en annen linje som er mer eller mindre punktlig, bommer anslaget tilsvarende.</>,
        certainty: "assumed",
        basis: <>å bruke ren rutetid for plan B ble prøvd og ga dårligere svar i brukertest. Plan Bs
          egen historikk er ikke prøvd.</>,
        href: "#plan-b",
      },
      {
        title: "Bybanen i Bergen",
        what: <p>Sanntidsdataene for Bybanen er rutetider, ikke målinger. Vi bruker i stedet Bybanen AS
          sine egne tall (99,3 % og 99,7 % i rute, 2023).</p>,
        assumption: <>at tallene fra 2023 gjelder fortsatt.</>,
        certainty: "assumed",
        basis: <>operatørens egen rapport, ikke målt av oss.</>,
      },
    ],
  },
  {
    title: "Rekker du byttet?",
    items: [
      {
        title: "Sjansen for å rekke byttet",
        what: <>
          <p>Hos Entur er et bytte enten mulig eller ikke: det må være minst 2 min ekstra i tillegg
            til gangtiden. Vi teller i stedet dagene der den faktiske ankomsten og den faktiske
            avgangen ga deg gangtiden pluss 1 minutt (T-bane til T-bane uten gange: bare at du var
            der før toget gikk, se under).</p>
          <p>Har vi sett de to avgangene dine bare få dager, blir en ren opptelling for usikker
            (1 av 1 dag er «100 %»). Da blander vi inn et bredere utvalg: nærmeste avgang av hver
            linje samme dag, innen en time. Som regel er det dine egne avganger, men utvalget tar
            også med dager der vi bare har målt den ene av dem. Det bredere utvalget teller som 10
            dager:</p>
          <Example>
            <p>sjanse = (k × din andel + 10 × andel i det bredere utvalget) / (k + 10),
              der k er antall dager vi har sett dine to avganger sammen.</p>
            <p>3 dager, holdt alle 3 (100 %), bredere utvalg 80 %:
              (3 × 100 + 10 × 80) / 13 = <strong>85 %</strong>.</p>
            <p>Med 30 egne dager teller dine egne dager tre fjerdedeler, med 3 dager under en
              fjerdedel.</p>
          </Example>
        </>,
        assumption: <>at dagene vi har sett, ligner på den neste.</>,
        certainty: "tested",
        basis: <>vi har latt som om én dag om gangen var ukjent og spådd den, 146 602 ganger for 4 082
          ekte bytter. Denne blandingen var best eller delt best uansett hvor mange dager vi hadde.</>,
        href: "#overgang",
      },
      {
        title: "T-bane til T-bane uten gange",
        what: <p>Bytter du mellom to T-baner uten å gå (samme plattform eller rett over), regner vi
          byttet som rukket så lenge du er der før toget går. Vi krever ikke 1 minutt ekstra, som vi
          gjør ellers. Du går rett av det ene toget og på det andre.</p>,
        assumption: <>at du rekker over plattformen på den tiden toget står med åpne dører.</>,
        certainty: "assumed",
        basis: <>et valg (7. desember 2026), ikke målt. Det gjelder bare når Entur ikke har noe
          gangledd mellom de to T-banene.</>,
        href: "#overgang",
      },
      {
        title: "Bytter vi nesten ikke har sett",
        what: <p>Har vi nesten ingen dager med begge avgangene, anslår vi byttet ut fra hvordan hver
          av dem pleier å gå for seg selv, og blander det med de dagene vi har. Under 10 dager med
          begge vises et lite ⓘ ved byttet.</p>,
        assumption: <>at forsinkelsene på de to bussene ikke henger sammen. Det er forsiktig: busser i
          samme kø er ofte sene samtidig, og da holder byttet oftere.</>,
        certainty: "partly",
        basis: <>blandingen er valgt ut fra en tilbaketest. At forsinkelsene ikke henger sammen, er en
          antagelse.</>,
      },
      {
        title: "Knappe bytter",
        what: <p>Entur viser ikke bytter med mindre enn 2 min ekstra. Vi søker også uten den grensen,
          og viser slike bytter når historikken sier at de pleier å holde.</p>,
        assumption: <>at historikken for byttet sier mer enn en fast grense.</>,
        certainty: "partly",
        basis: <>i testreisene våre ga det 2–6 min senere avreise på hver sjette reise. Styres av «Tid til å
          bytte» i Innstillinger: 0 min (standard) tar dem med, 2 min eller mer slår dem av.</>,
      },
      {
        title: "Bussen før, hvis din er sen",
        what: <p>Under «Bytt avgang» viser vi også de nærmeste avgangene som går før du er der etter
          rutetiden, med hvor ofte du likevel rakk dem: dagene den avgangen var så sen at den ikke
          hadde gått da du kom (gangtiden, eller løping med «Løp hvis du må», pluss 10 sek). Velger
          du en av dem, regnes byttet som usikkert, ikke umulig. Har avgangen sanntid, regner vi
          fra tiden på skjermen, slik som i reiseforslaget (fra 12. desember 2026): står den 11 min
          sen nå, er sjansen høy selv om den pleier å gå presist.</p>,
        assumption: <>at de siste ukene sier noe om i dag, eller at skjermtiden bommer som den
          pleier.</>,
        certainty: "partly",
        basis: <>målt 11. desember 2026 på 28 mill. par av busser etter hverandre: forsinkelsene henger
          sammen (korrelasjon rundt 0,5), så når din buss er sen, er ofte bussen før det også. Med
          10 min mellom avgangene hadde bussen før ennå ikke gått 4 min etter sin rutetid 31 % av
          dagene, og 73 % når din buss var minst 10 min sen.</>,
      },
      {
        title: "Ringlinjer",
        what: <p>Noen linjer passerer samme plattform to ganger på samme tur (T-bane 4 og 5 i Oslo).
          Vi bruker den passeringen Entur sitt reiseforslag peker på, som normalt er den første.
          Før dette kunne vi regne på feil passering.</p>,
      },
    ],
  },
  {
    title: "Når må du stå på holdeplassen?",
    items: [
      {
        title: "Busser som går før tiden",
        what: <p>Entur sier når bussen skal gå. Har den første bussen gått før rutetid minst 1 av 20
          dager (1 av 50 med «Viktig avtale»), ber vi deg stå på holdeplassen så mange minutter
          tidligere, og sier fra om det. Har Entur sanntid for bussen, bruker vi hvor ofte bussene
          går før den forventede tiden i stedet.</p>,
        assumption: <>at en buss som har gått tidlig før, kan gjøre det igjen.</>,
        certainty: "partly",
        basis: <>telt for hver avgang i historikken. Minst 15 dager kreves (40 med «Viktig avtale»).</>,
      },
    ],
  },
  {
    title: "Ekstra opplysninger",
    items: [
      {
        title: "Hvor full er bussen?",
        what: <p>For Kolumbus, Østfold, Svipper og Vy viser vi hvor mange som pleier å reise med
          avgangen.</p>,
        assumption: <>at forrige måneds tellinger sier noe om i dag.</>,
        certainty: "partly",
        basis: <>Enturs månedlige passasjertellinger (samferdselsdata.no), med kildens egne
          forbehold.</>,
      },
    ],
  },
];

function Term({ name, children }: { name: string; children: React.ReactNode }) {
  return (
    <div className="border-l-2 border-primary/30 pl-3 py-1">
      <div className="font-semibold text-sm">{name}</div>
      <p className="text-sm text-muted-foreground mt-0.5 leading-relaxed">{children}</p>
    </div>
  );
}

/** Én formel med navn, uttrykk og forklaring av hvert ledd. */
function Formula({
  name,
  expr,
  children,
  where,
}: {
  name: string;
  expr: string;
  children: React.ReactNode;
  where?: Array<[string, string]>;
}) {
  return (
    <div className="rounded-lg border border-border bg-muted/30 p-3 space-y-2">
      <div className="font-semibold text-sm">{name}</div>
      <pre className="overflow-x-auto rounded bg-background/70 border border-border/60 px-3 py-2 text-xs font-mono leading-relaxed whitespace-pre">
        {expr}
      </pre>
      <p className="text-xs text-muted-foreground leading-relaxed">{children}</p>
      {where && where.length > 0 && (
        <dl className="text-xs space-y-1 pt-1">
          {where.map(([sym, desc]) => (
            <div key={sym} className="flex gap-2">
              <dt className="font-mono text-primary shrink-0">{sym}</dt>
              <dd className="text-muted-foreground">{desc}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}

/** Rad i «hva driver hvilket tall»-tabellen. */
function WiringRow({
  ui,
  source,
  file,
}: {
  ui: string;
  source: string;
  file: string;
}) {
  return (
    <tr className="border-b border-border/50 last:border-0 align-top">
      <td className="py-2 pr-3 font-medium">{ui}</td>
      <td className="py-2 pr-3 text-muted-foreground">{source}</td>
      <td className="py-2 font-mono text-[11px] text-muted-foreground break-all">{file}</td>
    </tr>
  );
}

/** Et kjent felt / en fallgruve, med hva som faktisk skjedde. */
function Gotcha({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="p-3 rounded-lg bg-muted/40 border border-border">
      <div className="font-semibold text-sm">{title}</div>
      <div className="text-sm text-muted-foreground mt-1 leading-relaxed space-y-2">{children}</div>
    </div>
  );
}

function Limitation({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="p-3 rounded-lg bg-amber-50/50 border border-amber-200/60">
      <div className="font-semibold text-sm text-amber-950">{title}</div>
      <p className="text-sm text-amber-900/80 mt-1 leading-relaxed">{children}</p>
    </div>
  );
}

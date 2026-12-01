// GENERERT av pipeline/analysis/type_delay_table.py — ikke rediger for hånd.
// Forsinkelse (min) for legg der vi ikke har historikk for linja: målt på alle
// linjer av samme type (Enturs linjeregister) og omtrent samme lengde, 2.–29.11.2026,
// ved nest siste stopp. 20 kvantiler, nivå 0,025, 0,075 … 0,975. Se docs/forenkling.md M1.

export type TypeGroup = "bus" | "airportBus" | "expressBus" | "coach" | "tramMetro" | "rail" | "water";

export const TYPE_DELAY: ReadonlyArray<{ group: TypeGroup; maxDurMin: number; trips: number; lines: number; q: readonly number[] }> = [
  { group: "airportBus", maxDurMin: 40, trips: 456, lines: 5, q: [-7.1, -3.8, -2.1, -1.0, 0.0, 0.9, 2.0, 2.6, 3.3, 3.9, 4.4, 5.0, 5.9, 7.1, 8.0, 9.5, 12.2, 16.2, 22.7, 35.5] },
  { group: "airportBus", maxDurMin: 90, trips: 3892, lines: 4, q: [-6.8, -4.1, -2.0, -0.3, 0.2, 0.6, 1.1, 1.6, 2.3, 2.9, 3.6, 4.4, 5.1, 6.1, 7.1, 8.2, 9.7, 11.5, 14.6, 22.5] },
  { group: "bus", maxDurMin: 40, trips: 904012, lines: 3014, q: [-2.2, -0.7, -0.0, 0.2, 0.5, 0.8, 1.0, 1.3, 1.6, 2.0, 2.3, 2.7, 3.0, 3.5, 4.0, 4.7, 5.5, 6.6, 8.3, 12.8] },
  { group: "bus", maxDurMin: 90, trips: 437722, lines: 1607, q: [-2.5, -0.6, 0.0, 0.3, 0.8, 1.1, 1.5, 2.0, 2.4, 2.9, 3.4, 3.9, 4.5, 5.1, 5.8, 6.7, 7.8, 9.3, 11.7, 17.7] },
  { group: "bus", maxDurMin: 9999, trips: 21032, lines: 178, q: [-3.9, -1.5, -0.4, 0.0, 0.5, 1.0, 1.6, 2.1, 2.6, 3.2, 3.7, 4.3, 5.1, 5.8, 6.8, 7.9, 9.3, 11.2, 14.2, 21.7] },
  { group: "coach", maxDurMin: 9999, trips: 944, lines: 6, q: [0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.8, 1.9, 4.1, 6.3, 9.3, 12.7, 15.9, 20.4, 25.7, 33.9, 52.7] },
  { group: "expressBus", maxDurMin: 40, trips: 7072, lines: 19, q: [0.1, 0.5, 0.9, 1.2, 1.6, 2.0, 2.3, 2.7, 3.2, 3.5, 4.0, 4.5, 5.1, 5.8, 6.6, 7.4, 8.6, 10.1, 12.4, 17.6] },
  { group: "expressBus", maxDurMin: 90, trips: 4817, lines: 15, q: [-2.5, 0.0, 0.0, 0.0, 0.0, 0.7, 1.5, 2.1, 2.7, 3.3, 4.0, 4.7, 5.5, 6.3, 7.3, 8.6, 10.1, 11.7, 14.9, 21.5] },
  { group: "expressBus", maxDurMin: 9999, trips: 624, lines: 7, q: [-3.4, -2.2, -0.6, 0.3, 1.0, 1.9, 2.8, 3.9, 4.8, 5.5, 6.4, 7.5, 8.7, 10.2, 11.6, 13.6, 16.0, 19.3, 23.6, 32.6] },
  { group: "rail", maxDurMin: 40, trips: 794, lines: 14, q: [-12.1, -6.7, -2.5, 0.0, 0.0, 0.0, 0.7, 1.5, 1.9, 2.1, 2.5, 2.8, 3.1, 3.5, 3.8, 4.2, 4.9, 6.0, 8.1, 14.7] },
  { group: "rail", maxDurMin: 90, trips: 4314, lines: 20, q: [-6.0, -1.1, 0.0, 0.0, 0.2, 0.4, 0.6, 0.8, 1.1, 1.6, 2.1, 2.6, 3.2, 3.9, 4.9, 6.1, 7.7, 9.9, 13.6, 23.5] },
  { group: "rail", maxDurMin: 9999, trips: 957, lines: 16, q: [-29.1, -19.0, -16.1, -13.9, -11.9, -10.4, -9.2, -7.6, -6.2, -4.2, -1.4, 0.0, 0.5, 0.9, 3.0, 5.7, 10.9, 18.2, 30.4, 67.6] },
  { group: "tramMetro", maxDurMin: 40, trips: 28073, lines: 13, q: [-0.2, 0.1, 0.4, 0.7, 0.9, 1.2, 1.4, 1.7, 2.0, 2.3, 2.7, 3.0, 3.4, 3.8, 4.3, 4.8, 5.5, 6.5, 8.3, 15.4] },
  { group: "tramMetro", maxDurMin: 90, trips: 29112, lines: 8, q: [0.0, 0.0, 0.1, 0.4, 0.7, 1.0, 1.2, 1.5, 1.8, 2.1, 2.4, 2.8, 3.2, 3.6, 4.2, 4.8, 5.5, 6.6, 8.6, 15.0] },
  { group: "water", maxDurMin: 9999, trips: 1533, lines: 30, q: [-5.1, -1.4, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.4, 0.9, 1.3, 1.7, 2.2, 2.8, 3.6, 4.7, 5.8, 7.0, 10.5, 17.9] },
];

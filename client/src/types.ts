export interface StateSummary {
  state: string;
  population: number;
  counties: number;
  detail: string;
}

export interface County {
  county: string;
  population: number;
}

export interface StateDetail {
  state: string;
  population: number;
  countyCount: number;
  countyPopulationTotal: number;
  populationMatches: boolean;
  populationDiff: number;
  counties: County[];
}

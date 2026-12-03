import { CITY_SIZE, DISTRICT_SIZE, LOCAL_SIZE, type Plot, toWorld } from "./layout";

/**
 * The names of places on the map. Districts are named after Martian regions, cities after its
 * craters, and local areas are lettered inside their city. Names come from the grid position
 * alone, so a place keeps its name on every visit and for every visitor.
 */

export const COUNTY = "Tharsis County";

const DISTRICTS = [
  "Elysium",
  "Arabia",
  "Hellas",
  "Utopia",
  "Syrtis",
  "Noachis",
  "Amazonis",
  "Chryse",
  "Isidis",
  "Argyre",
  "Acidalia",
  "Arcadia",
  "Memnonia",
  "Tempe",
  "Lunae",
  "Sirenum",
];
const CITIES = [
  "Gale",
  "Jezero",
  "Gusev",
  "Holden",
  "Eberswalde",
  "Huygens",
  "Schiaparelli",
  "Herschel",
  "Lowell",
  "Kepler",
  "Newton",
  "Copernicus",
  "Galle",
  "Hale",
  "Lyot",
  "Mie",
  "Bradbury",
  "Sagan",
  "Endurance",
  "Victoria",
  "Spirit",
  "Opportunity",
  "Zunil",
  "Moreux",
];

/**
 * A name from a list for a place at (a, b) on its level's grid. Stepping across the grid steps
 * through the list by different strides, so neighbouring places never share a name.
 */
const pick = (list: string[], a: number, b: number, ka: number, kb: number) =>
  list[(((a * ka + b * kb) % list.length) + list.length) % list.length]!;

export type Place = { id: string; name: string };
export type Places = { county: Place; district: Place; city: Place; local: Place };

const div = (n: number, size: number) => Math.floor(n / size);

/** Every level of place a grid cell is in. */
export function placesOf(gridX: number, gridY: number): Places {
  const d = [div(gridX, DISTRICT_SIZE), div(gridY, DISTRICT_SIZE)] as const;
  const c = [div(gridX, CITY_SIZE), div(gridY, CITY_SIZE)] as const;
  const l = [div(gridX, LOCAL_SIZE), div(gridY, LOCAL_SIZE)] as const;
  // Which local area of its city (A–D), read left to right, top to bottom.
  const letter = "ABCD"[(l[1] - c[1] * 2) * 2 + (l[0] - c[0] * 2)] ?? "A";
  const area = ((Math.abs(l[0]) + Math.abs(l[1])) % 9) + 1;
  return {
    county: { id: "county", name: COUNTY },
    district: {
      id: `d${d[0]},${d[1]}`,
      name: `${pick(DISTRICTS, d[0], d[1], 1, 4)} District`,
    },
    city: { id: `c${c[0]},${c[1]}`, name: `${pick(CITIES, c[0], c[1], 1, 4)} City` },
    local: { id: `l${l[0]},${l[1]}`, name: `Area ${letter}${area}` },
  };
}

export type Region = {
  id: string;
  name: string;
  level: "district" | "city" | "local";
  /** Centre and extent in metres. */
  x: number;
  z: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  plots: number;
};

/** Every district, city and local area that has plots, with where it lies, for labels and pads. */
export function regionsOf(plots: Pick<Plot, "gridX" | "gridY">[], pad: number): Region[] {
  const regions = new Map<string, Region>();
  for (const plot of plots) {
    const { x, z } = toWorld(plot.gridX, plot.gridY);
    const places = placesOf(plot.gridX, plot.gridY);
    for (const level of ["district", "city", "local"] as const) {
      const place = places[level];
      const r = regions.get(place.id) ?? {
        id: place.id,
        name: place.name,
        level,
        x: 0,
        z: 0,
        minX: Infinity,
        maxX: -Infinity,
        minZ: Infinity,
        maxZ: -Infinity,
        plots: 0,
      };
      r.minX = Math.min(r.minX, x - pad);
      r.maxX = Math.max(r.maxX, x + pad);
      r.minZ = Math.min(r.minZ, z - pad);
      r.maxZ = Math.max(r.maxZ, z + pad);
      r.plots++;
      regions.set(place.id, r);
    }
  }
  for (const r of regions.values()) {
    r.x = (r.minX + r.maxX) / 2;
    r.z = (r.minZ + r.maxZ) / 2;
  }
  return [...regions.values()];
}

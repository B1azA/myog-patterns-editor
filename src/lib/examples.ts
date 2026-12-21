export interface ExampleDef {
  slug: string;
  title: string;
  description: string;
  /** Path relative to the public base URL. */
  file: string;
}

export const EXAMPLES: ExampleDef[] = [
  {
    slug: "stuff-sack",
    title: "Beginner stuff sack",
    description: "Finished project from the beginner guide: variables, points, rounded corners, double-fold hem, notches, sheet and fabric layout.",
    file: "examples/stuff-sack.myogproj",
  },
  {
    slug: "feature-playground",
    title: "Feature playground",
    description: "Curved tarp panel with catenary, spline and parabola edges plus a patch pocket with a fold edge, window hole, dart and annotations.",
    file: "examples/feature-playground.myogproj",
  },
];

export function findExample(slug: string | null | undefined): ExampleDef | undefined {
  if (!slug) return undefined;
  return EXAMPLES.find((example) => example.slug === slug);
}

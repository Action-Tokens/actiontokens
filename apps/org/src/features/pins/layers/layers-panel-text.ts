/** Words for the Layers panel, kept apart from the UI so they can be tested. */

/** "3 pins · 1 hotspot" (what's left out is zero); empty when there's nothing. */
export function countLine(c: { pins: number; hotspots: number }): string {
  const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
  return [c.pins > 0 && plural(c.pins, "pin"), c.hotspots > 0 && plural(c.hotspots, "hotspot")]
    .filter(Boolean)
    .join(" · ");
}

/** "Food stalls'" / "Hospital's". */
const possessive = (name: string) => (name.endsWith("s") ? `${name}'` : `${name}'s`);

/**
 * The design button's visible word, and a name that says which layer it is for (every row has
 * one, so "Design" alone can't be told apart by a screen reader). `base`: the regular pins' row,
 * whose design is the base look.
 */
export function designButtonText({
  name,
  design,
  base = false,
}: {
  name: string;
  design: { published: boolean } | null;
  base?: boolean;
}): { label: string; ariaLabel: string } {
  if (base)
    return design
      ? { label: design.published ? "Base look" : "Draft", ariaLabel: "Open the base look" }
      : {
          label: "Base look",
          ariaLabel: "Make the base look: how the map looks when no designed layer is on",
        };
  if (!design) return { label: "Design", ariaLabel: `Give ${name} its own map design` };
  return design.published
    ? { label: "Design", ariaLabel: `Open ${possessive(name)} map design` }
    : {
        label: "Draft",
        ariaLabel: `Open ${possessive(name)} map design (a draft: it doesn't change the map yet)`,
      };
}

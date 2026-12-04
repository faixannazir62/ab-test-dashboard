/**
 * One colour per variant, used by the chart and the dots in the table headers.
 *
 * - The colour follows the variant's place in the test (Control first), not
 *   the filters: hiding a variant or changing "Compare with" never repaints
 *   the others.
 * - The first variant (usually Control) is the dashboard's ink colour.
 * - Green and red are left out: on this dashboard they mean better and worse.
 * - The six hues were checked for colour blindness (worst neighbouring pair
 *   ΔE 11.8, target 8). Past seven variants the hues repeat with a pattern
 *   (dashed lines, striped bars), so no two variants look the same.
 */

export const VARIANT_HUES = ["#14302a", "#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#6a4ce2"] as const;

export interface VariantStyle {
  color: string;
  /** True for the 8th variant onwards: dashed line, striped bar. */
  patterned: boolean;
}

export function variantStyle(allVariants: string[], variant: string): VariantStyle {
  const i = Math.max(0, allVariants.indexOf(variant));
  if (i < VARIANT_HUES.length) return { color: VARIANT_HUES[i], patterned: false };
  const others = VARIANT_HUES.length - 1;
  return { color: VARIANT_HUES[1 + ((i - VARIANT_HUES.length) % others)], patterned: true };
}

/** Style for every variant of a test, by name. */
export function variantStyles(allVariants: string[]): Record<string, VariantStyle> {
  return Object.fromEntries(allVariants.map((v) => [v, variantStyle(allVariants, v)]));
}

/**
 * Every count people see, in one place (audit E08, design-system.md "Copy"):
 *
 *   formatCount   1,824            thousands separators, whatever the browser's language
 *   countNoun     "1,824 schools"  "1 school"
 *
 * Two display rules sit on top and stay as they are:
 *   countText          a count that may not be recorded: "—" when blank, never 0 (docs/numbers.md R15)
 *   studentCountText   a SIUE student count under 5 reads "fewer than 5" (R16)
 *
 * Display only: nothing here changes how a figure is worked out.
 * npm run verify:copy fails if a number is formatted anywhere else.
 */

/** "1,824". */
export const formatCount = (n: number): string => n.toLocaleString('en-US');

/** "1 school", "1,824 schools"; `many` for irregular plurals ("activities"). */
export const countNoun = (n: number, one: string, many = `${one}s`): string =>
  `${formatCount(n)} ${n === 1 ? one : many}`;

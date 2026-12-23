// Gentle motion stops for anyone who asks their device for less of it (DESIGN.md, Accessibility). CSS handles its own
// animations and transitions (src/styles/global.css); this is for scrolling that a script starts.

export const prefersReducedMotion = (): boolean =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** 'smooth' for a script-started scroll, unless the visitor asked for less motion. */
export const scrollBehavior = (): ScrollBehavior => (prefersReducedMotion() ? 'auto' : 'smooth');

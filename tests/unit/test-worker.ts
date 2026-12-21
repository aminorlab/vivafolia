// The unit tests exercise our code directly, not through the real Worker (src/worker.ts, which needs Astro's
// build). This stand-in is the Worker the test runner starts.
export default {
  fetch: () => new Response('unit-test worker'),
};

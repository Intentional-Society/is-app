// d3-force for tests of a map: inert, so no timer runs and nodes stay at their
// seeded positions. Use with vi.mock("d3-force", () => import("./fakes/d3-force")).
const chain: Record<string, unknown> = new Proxy({}, { get: () => () => chain });
const inert = () => chain;

export { inert as forceCollide, inert as forceLink, inert as forceManyBody, inert as forceSimulation };

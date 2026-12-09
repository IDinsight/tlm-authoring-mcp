/*
 * Module: kg-store · stageAdditions
 *
 * Add to a draft the nodes and edges of a prepared graph that the draft does not
 * hold yet, and leave everything it does hold exactly as it is. This is how a
 * whole new subtree reaches a graph experts are already editing — a new edition
 * of the CI reading guide, as its own course — without a re-import erasing their
 * edits: an id already present is skipped even when its content differs.
 *
 * Script-only (scripts/stage-kg-additions.mjs), not an MCP tool. It runs through
 * runGraphMutation like every edit, so it is a draft edit with a token, an audit
 * record and an undo. See docs/design-notes/ci-reading-from-guide.md.
 */
import type { GraphMutation } from "./mutations.js";
import type { MutationEdge, MutationGraph, MutationNode } from "./types.js";

export type StageAdditionsArgs = {
  namespace: string;
  nodes: MutationNode[];
  edges: MutationEdge[];
};

const idsOf = (items: { id: string }[]) => new Set(items.map((item) => item.id));

/** What the draft lacks: the nodes and edges whose ids it does not hold. */
export function missingFrom(base: MutationGraph, nodes: MutationNode[], edges: MutationEdge[]) {
  const baseNodeIds = idsOf(base.nodes);
  const baseEdgeIds = idsOf(base.edges);
  return {
    nodes: nodes.filter((node) => !baseNodeIds.has(node.id)),
    edges: edges.filter((edge) => !baseEdgeIds.has(edge.id)),
  };
}

export const stageAdditions: GraphMutation<StageAdditionsArgs> = {
  name: "stageAdditions",

  describe: (args) => `add ${args.nodes.length} node(s) and ${args.edges.length} edge(s) the graph does not hold yet`,

  apply: (base, args) => {
    const missing = missingFrom(base, args.nodes, args.edges);
    return { nodes: [...base.nodes, ...missing.nodes], edges: [...base.edges, ...missing.edges] };
  },

  // An edge must join two nodes that exist once this edit lands; one that does
  // not would be a dangling reference no read can follow.
  validate: (base, after, args) => {
    const nodeIds = idsOf(after.nodes);
    const added = missingFrom(base, args.nodes, args.edges).edges;
    const dangling = added.filter((edge) => !nodeIds.has(edge.from) || !nodeIds.has(edge.to));
    const errors = dangling.slice(0, 10).map((edge) =>
      `stageAdditions: edge '${edge.id}' (${edge.type}) joins a node the graph does not hold (${nodeIds.has(edge.from) ? edge.to : edge.from}).`);
    if (dangling.length > 10) errors.push(`stageAdditions: … and ${dangling.length - 10} more dangling edge(s).`);
    return { errors, warnings: [] };
  },
};

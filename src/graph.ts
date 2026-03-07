/**
 * graph.ts — Knowledge Graph + BFS/DFS
 *
 * A directed knowledge graph modelling agent memory concepts from the article
 * "Vector Databases vs Graph RAG for Agent Memory — When to Use Which".
 *
 * Exports pure graph data, BFS, DFS, and a helper to write linked JSON files
 * that an agent can traverse by reading them one by one.
 */

import { writeFileSync, mkdirSync } from "fs";
import path from "path";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface Node {
  id: string;
  label: string;
  description: string;
}

export interface Edge {
  from: string;
  to: string;
  relationship: string;
}

export interface TraversalStep {
  nodeId: string;
  label: string;
  depth: number;
  via?: string;
}

export interface Graph {
  nodes: Map<string, Node>;
  adjacency: Map<string, Array<{ to: string; relationship: string }>>;
}

// ---------------------------------------------------------------------------
// Knowledge graph data
// Two paths from "Agent Memory":
//   - Vector path  : vector-db → embeddings → semantic-search → similarity
//   - Graph path   : graph-rag → knowledge-graph → graph-traversal → bfs/dfs
//   - Shared       : multi-hop (enabled by graph-rag, uses graph-traversal)
// ---------------------------------------------------------------------------

export const NODES: Node[] = [
  {
    id: "agent-memory",
    label: "Agent Memory",
    description:
      "How AI agents store and retrieve information across interactions to maintain context and knowledge.",
  },
  {
    id: "vector-db",
    label: "Vector Database",
    description:
      "Stores high-dimensional embeddings for fast approximate nearest-neighbour search.",
  },
  {
    id: "graph-rag",
    label: "Graph RAG",
    description:
      "Retrieval-augmented generation that traverses a knowledge graph to answer multi-hop questions.",
  },
  {
    id: "knowledge-graph",
    label: "Knowledge Graph",
    description:
      "Explicit representation of entities as nodes and their relationships as directed edges.",
  },
  {
    id: "embeddings",
    label: "Embeddings",
    description:
      "Dense vector representations that capture semantic meaning in high-dimensional space.",
  },
  {
    id: "semantic-search",
    label: "Semantic Search",
    description:
      "Finding relevant content by meaning and context rather than exact keyword matching.",
  },
  {
    id: "graph-traversal",
    label: "Graph Traversal",
    description:
      "Algorithms that systematically visit every node in a graph: BFS explores level-by-level, DFS goes deep first.",
  },
  {
    id: "bfs",
    label: "BFS",
    description:
      "Breadth-First Search: explores all neighbours at depth d before moving to depth d+1.",
  },
  {
    id: "dfs",
    label: "DFS",
    description:
      "Depth-First Search: follows each branch as deep as possible before backtracking.",
  },
  {
    id: "multi-hop",
    label: "Multi-hop Reasoning",
    description:
      "Answering questions that require chaining multiple facts or relationships across the graph.",
  },
  {
    id: "similarity",
    label: "Similarity Search",
    description:
      "Finding the k nearest neighbours in embedding space using cosine or Euclidean distance.",
  },
];

export const EDGES: Edge[] = [
  { from: "agent-memory", to: "vector-db", relationship: "can use" },
  { from: "agent-memory", to: "graph-rag", relationship: "can use" },
  { from: "vector-db", to: "embeddings", relationship: "relies on" },
  { from: "vector-db", to: "semantic-search", relationship: "enables" },
  { from: "semantic-search", to: "similarity", relationship: "implements" },
  { from: "graph-rag", to: "knowledge-graph", relationship: "relies on" },
  { from: "graph-rag", to: "multi-hop", relationship: "enables" },
  { from: "knowledge-graph", to: "graph-traversal", relationship: "requires" },
  { from: "graph-traversal", to: "bfs", relationship: "includes" },
  { from: "graph-traversal", to: "dfs", relationship: "includes" },
  { from: "multi-hop", to: "graph-traversal", relationship: "uses" },
];

// ---------------------------------------------------------------------------
// Graph builder
// ---------------------------------------------------------------------------

export function buildGraph(): Graph {
  const nodes = new Map<string, Node>();
  const adjacency = new Map<string, Array<{ to: string; relationship: string }>>();

  for (const node of NODES) {
    nodes.set(node.id, node);
    adjacency.set(node.id, []);
  }
  for (const edge of EDGES) {
    adjacency.get(edge.from)!.push({ to: edge.to, relationship: edge.relationship });
  }

  return { nodes, adjacency };
}

// ---------------------------------------------------------------------------
// BFS
// ---------------------------------------------------------------------------

export function bfs(graph: Graph, startId: string): TraversalStep[] {
  const visited = new Set<string>();
  const result: TraversalStep[] = [];
  const queue: Array<{ id: string; depth: number; via?: string }> = [
    { id: startId, depth: 0 },
  ];

  while (queue.length > 0) {
    const { id, depth, via } = queue.shift()!;
    if (visited.has(id)) continue;
    visited.add(id);

    const node = graph.nodes.get(id);
    if (!node) continue;

    result.push({ nodeId: id, label: node.label, depth, via });

    for (const { to, relationship } of graph.adjacency.get(id) ?? []) {
      if (!visited.has(to)) {
        queue.push({ id: to, depth: depth + 1, via: relationship });
      }
    }
  }

  return result;
}

// ---------------------------------------------------------------------------
// DFS
// ---------------------------------------------------------------------------

export function dfs(graph: Graph, startId: string): TraversalStep[] {
  const visited = new Set<string>();
  const result: TraversalStep[] = [];

  function visit(id: string, depth: number, via?: string) {
    if (visited.has(id)) return;
    visited.add(id);

    const node = graph.nodes.get(id);
    if (!node) return;

    result.push({ nodeId: id, label: node.label, depth, via });

    for (const { to, relationship } of graph.adjacency.get(id) ?? []) {
      visit(to, depth + 1, relationship);
    }
  }

  visit(startId, 0);
  return result;
}

// ---------------------------------------------------------------------------
// Write graph as linked JSON files so an agent can traverse by reading them
// ---------------------------------------------------------------------------

export function writeGraphFiles(dir = "data/nodes"): void {
  mkdirSync(dir, { recursive: true });
  const graph = buildGraph();

  for (const [id, node] of graph.nodes) {
    const connections = (graph.adjacency.get(id) ?? []).map(({ to, relationship }) => ({
      to,
      relationship,
    }));
    writeFileSync(
      path.join(dir, `${id}.json`),
      JSON.stringify({ ...node, connections }, null, 2),
      "utf-8"
    );
  }
}

/**
 * generate-graph-pages.ts
 *
 * Builds the GitHub Pages site for the graph traversal demo:
 *   1. Writes the knowledge graph as linked JSON files (data/nodes/)
 *   2. Runs BFS and DFS programmatically
 *   3. Optionally runs the Claude Agent SDK to narrate the traversal
 *   4. Renders everything as pages/index.html
 *
 * If ANTHROPIC_API_KEY is not set, the agent commentary section is
 * replaced with setup instructions — the rest of the page still works.
 */

import { writeFileSync, mkdirSync } from "fs";
import { buildGraph, bfs, dfs, writeGraphFiles, NODES, EDGES, TraversalStep } from "./graph";
import { query } from "@anthropic-ai/claude-agent-sdk";

// ---------------------------------------------------------------------------
// SVG layout constants
// ---------------------------------------------------------------------------

const NODE_POS: Record<string, { x: number; y: number }> = {
  "agent-memory":    { x: 480, y: 60 },
  "vector-db":       { x: 230, y: 200 },
  "graph-rag":       { x: 730, y: 200 },
  "embeddings":      { x: 80,  y: 360 },
  "semantic-search": { x: 290, y: 360 },
  "knowledge-graph": { x: 590, y: 360 },
  "multi-hop":       { x: 870, y: 360 },
  "similarity":      { x: 145, y: 510 },
  "graph-traversal": { x: 680, y: 510 },
  "bfs":             { x: 565, y: 645 },
  "dfs":             { x: 795, y: 645 },
};

// Color by path: blue=root, orange=vector path, green=graph path, purple=shared
const NODE_COLOR: Record<string, string> = {
  "agent-memory":    "#58a6ff",
  "vector-db":       "#d29922",
  "embeddings":      "#d29922",
  "semantic-search": "#d29922",
  "similarity":      "#d29922",
  "graph-rag":       "#3fb950",
  "knowledge-graph": "#3fb950",
  "graph-traversal": "#3fb950",
  "bfs":             "#3fb950",
  "dfs":             "#3fb950",
  "multi-hop":       "#bc8cff",
};

// Short display labels for SVG circles (radius 38 px)
const SVG_LABEL: Record<string, string[]> = {
  "agent-memory":    ["Agent", "Memory"],
  "vector-db":       ["Vector", "DB"],
  "graph-rag":       ["Graph", "RAG"],
  "knowledge-graph": ["Knowledge", "Graph"],
  "embeddings":      ["Embeddings"],
  "semantic-search": ["Semantic", "Search"],
  "graph-traversal": ["Graph", "Traversal"],
  "bfs":             ["BFS"],
  "dfs":             ["DFS"],
  "multi-hop":       ["Multi-hop", "Reasoning"],
  "similarity":      ["Similarity"],
};

// ---------------------------------------------------------------------------
// SVG helpers
// ---------------------------------------------------------------------------

function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function svgEdge(fromId: string, toId: string, label: string): string {
  const from = NODE_POS[fromId];
  const to = NODE_POS[toId];
  if (!from || !to) return "";

  const r = 38;
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dist = Math.sqrt(dx * dx + dy * dy);

  const x1 = (from.x + (dx / dist) * r).toFixed(1);
  const y1 = (from.y + (dy / dist) * r).toFixed(1);
  const x2 = (to.x - (dx / dist) * (r + 12)).toFixed(1);
  const y2 = (to.y - (dy / dist) * (r + 12)).toFixed(1);
  const mx = ((+x1 + +x2) / 2).toFixed(1);
  const my = ((+y1 + +y2) / 2 - 5).toFixed(1);

  return `  <line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#30363d" stroke-width="1.5" marker-end="url(#arrow)" opacity="0.9"/>
  <text x="${mx}" y="${my}" fill="#8b949e" font-size="8.5" text-anchor="middle" font-family="monospace" opacity="0.85">${esc(label)}</text>`;
}

function svgNode(id: string): string {
  const pos = NODE_POS[id];
  const color = NODE_COLOR[id] ?? "#8b949e";
  const lines = SVG_LABEL[id] ?? [id];
  if (!pos) return "";

  const textLines = lines.length === 1
    ? `<tspan x="${pos.x}" dy="4">${esc(lines[0])}</tspan>`
    : `<tspan x="${pos.x}" dy="-5">${esc(lines[0])}</tspan><tspan x="${pos.x}" dy="15">${esc(lines[1])}</tspan>`;

  return `  <circle cx="${pos.x}" cy="${pos.y}" r="38" fill="${color}1a" stroke="${color}" stroke-width="2"/>
  <text x="${pos.x}" y="${pos.y}" fill="${color}" font-size="11" text-anchor="middle" font-weight="600" font-family="-apple-system,sans-serif">${textLines}</text>`;
}

function buildSvg(): string {
  const edgeSvg = EDGES.map((e) => svgEdge(e.from, e.to, e.relationship)).join("\n");
  const nodeSvg = NODES.map((n) => svgNode(n.id)).join("\n");

  return `<svg viewBox="0 0 960 700" xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:960px;display:block;margin:0 auto;">
  <defs>
    <marker id="arrow" markerWidth="8" markerHeight="6" refX="7" refY="3" orient="auto">
      <polygon points="0 0, 8 3, 0 6" fill="#58a6ff" opacity="0.6"/>
    </marker>
  </defs>
${edgeSvg}
${nodeSvg}
</svg>`;
}

// ---------------------------------------------------------------------------
// Agent types + runner
// ---------------------------------------------------------------------------

type AgentEvent =
  | { type: "text"; text: string }
  | { type: "tool_use"; name: string; file?: string }
  | { type: "result"; subtype: string };

const AGENT_PROMPT = `You are generating an explanation for a GitHub Pages site about graph traversal for agent memory systems.

The knowledge graph has already been written as linked JSON files in data/nodes/.
Start by reading data/nodes/agent-memory.json, then follow its connections to explore all reachable nodes.

After exploring the full graph, write 3 concise paragraphs:
1. What graph traversal is and why it matters for agent memory (mention BFS and DFS)
2. The Vector Database path vs the Graph RAG path — trade-offs of each
3. A practical rule of thumb: when to pick one over the other

Be technical but accessible. Under 300 words total.`;

async function runAgent(): Promise<AgentEvent[]> {
  const events: AgentEvent[] = [];

  for await (const message of query({
    prompt: AGENT_PROMPT,
    options: {
      allowedTools: ["Read"],
      permissionMode: "bypassPermissions",
    },
  })) {
    const msg = message as any;

    if (msg.type === "assistant") {
      for (const block of msg.message?.content ?? []) {
        if ("text" in block && block.text) {
          events.push({ type: "text", text: block.text as string });
          process.stdout.write(block.text);
        } else if ("name" in block) {
          const file = (block.input as any)?.file_path ?? "";
          const short = file.split("/").pop() ?? "";
          events.push({ type: "tool_use", name: block.name as string, file: short });
          process.stdout.write(`\n[Read: ${short}]\n`);
        }
      }
    } else if (msg.type === "result") {
      events.push({ type: "result", subtype: msg.subtype ?? "success" });
    }
  }

  return events;
}

// ---------------------------------------------------------------------------
// HTML builders
// ---------------------------------------------------------------------------

function renderTraversalTable(steps: TraversalStep[], id: string): string {
  const rows = steps
    .map(
      (s, i) => `
      <tr>
        <td class="step-num">${i + 1}</td>
        <td><span class="node-chip ${s.nodeId}">${esc(s.label)}</span></td>
        <td class="depth">${s.depth}</td>
        <td class="via">${s.via ? esc(s.via) : "—"}</td>
      </tr>`
    )
    .join("");

  return `<table id="${id}">
    <thead><tr><th>#</th><th>Node</th><th>Depth</th><th>Via</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>`;
}

function renderAgentEvents(events: AgentEvent[]): string {
  return events
    .map((ev) => {
      if (ev.type === "text") {
        return `<div class="event"><div class="event-icon text-icon">💬</div>
        <div class="event-body"><div class="event-label">Claude</div>
        <div class="event-text">${esc(ev.text)}</div></div></div>`;
      }
      if (ev.type === "tool_use") {
        return `<div class="event"><div class="event-icon tool-icon">📄</div>
        <div class="event-body"><div class="event-label">Read</div>
        <code class="tool-name">${esc(ev.file ?? ev.name)}</code></div></div>`;
      }
      if (ev.type === "result") {
        const ok = ev.subtype === "success";
        return `<div class="event"><div class="event-icon" style="background:rgba(${ok ? "63,185,80" : "248,81,73"},.1);border-color:rgba(${ok ? "63,185,80" : "248,81,73"},.3);">${ok ? "✅" : "❌"}</div>
        <div class="event-body"><div class="event-label">Result</div>
        <span class="${ok ? "ok" : "err"}">${esc(ev.subtype)}</span></div></div>`;
      }
      return "";
    })
    .join("\n");
}

function buildPage(
  bfsSteps: TraversalStep[],
  dfsSteps: TraversalStep[],
  agentEvents: AgentEvent[],
  runAt: Date
): string {
  const maxDepth = Math.max(...bfsSteps.map((s) => s.depth));
  const svgContent = buildSvg();
  const bfsTable = renderTraversalTable(bfsSteps, "bfs-table");
  const dfsTable = renderTraversalTable(dfsSteps, "dfs-table");

  const agentSection =
    agentEvents.length > 0
      ? `<div class="card">
    <div class="card-title">Agent Commentary — Claude traversed the graph</div>
    ${renderAgentEvents(agentEvents)}
  </div>`
      : `<div class="card">
    <div class="card-title">Agent Commentary</div>
    <p class="dim">Add <code>ANTHROPIC_API_KEY</code> as a repository secret to see Claude traverse the graph and explain the concepts.</p>
  </div>`;

  // Chip colors in CSS
  const chipStyles = Object.entries(NODE_COLOR)
    .map(([id, color]) => `.node-chip.${id} { background: ${color}22; color: ${color}; border-color: ${color}55; }`)
    .join("\n    ");

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8"/>
  <meta name="viewport" content="width=device-width, initial-scale=1.0"/>
  <title>Graph Traversal — Hello World</title>
  <style>
    :root {
      --bg: #0d1117; --surface: #161b22; --border: #30363d;
      --text: #c9d1d9; --dim: #8b949e; --accent: #58a6ff;
      --green: #3fb950; --orange: #d29922; --purple: #bc8cff; --red: #f85149;
    }
    *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
    body { background: var(--bg); color: var(--text); font-family: -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif; line-height: 1.6; padding: 2rem 1rem; }
    .container { max-width: 960px; margin: 0 auto; }
    header { text-align: center; margin-bottom: 2.5rem; }
    h1 { font-size: 2.2rem; color: var(--accent); margin-bottom: .35rem; }
    .subtitle { color: var(--dim); font-size: 1rem; }
    .badges { margin-top: .75rem; }
    .badge { display: inline-block; padding: .2rem .65rem; border-radius: 9999px; font-size: .72rem; font-weight: 600; margin: .15rem; }
    .badge-blue   { background: rgba(88,166,255,.12); color: var(--accent); border: 1px solid rgba(88,166,255,.3); }
    .badge-orange { background: rgba(210,153,34,.12); color: var(--orange); border: 1px solid rgba(210,153,34,.3); }
    .badge-green  { background: rgba(63,185,80,.12);  color: var(--green);  border: 1px solid rgba(63,185,80,.3); }
    .badge-purple { background: rgba(188,140,255,.12);color: var(--purple); border: 1px solid rgba(188,140,255,.3); }
    .stats { display: grid; grid-template-columns: repeat(auto-fit,minmax(130px,1fr)); gap: 1rem; margin-bottom: 1.5rem; }
    .stat { background: var(--surface); border: 1px solid var(--border); border-radius: .75rem; padding: 1rem; text-align: center; }
    .stat-val { font-size: 1.9rem; font-weight: 700; color: var(--accent); }
    .stat-lbl { font-size: .72rem; color: var(--dim); margin-top: .2rem; }
    .card { background: var(--surface); border: 1px solid var(--border); border-radius: .75rem; padding: 1.5rem; margin-bottom: 1.5rem; }
    .card-title { font-size: .78rem; font-weight: 600; text-transform: uppercase; letter-spacing: .06em; color: var(--dim); margin-bottom: 1rem; }
    .legend { display: flex; flex-wrap: wrap; gap: .5rem; margin-bottom: 1rem; font-size: .78rem; }
    .legend-item { display: flex; align-items: center; gap: .35rem; }
    .legend-dot { width: 10px; height: 10px; border-radius: 50%; }
    .traversals { display: grid; grid-template-columns: 1fr 1fr; gap: 1.5rem; margin-bottom: 1.5rem; }
    @media (max-width: 640px) { .traversals { grid-template-columns: 1fr; } }
    table { width: 100%; border-collapse: collapse; font-size: .85rem; }
    th { color: var(--dim); font-size: .7rem; text-transform: uppercase; letter-spacing: .05em; padding: .4rem .6rem; border-bottom: 1px solid var(--border); text-align: left; }
    td { padding: .4rem .6rem; border-bottom: 1px solid rgba(48,54,61,.5); vertical-align: middle; }
    tr:last-child td { border-bottom: none; }
    .step-num { color: var(--dim); font-size: .75rem; font-family: monospace; width: 2rem; }
    .depth { color: var(--dim); font-family: monospace; font-size: .82rem; }
    .via { color: var(--dim); font-style: italic; font-size: .78rem; }
    .node-chip { display: inline-block; padding: .15rem .55rem; border-radius: .3rem; font-size: .8rem; font-weight: 500; border: 1px solid; }
    ${chipStyles}
    .dim { color: var(--dim); font-size: .9rem; }
    code { background: #010409; border: 1px solid var(--border); border-radius: .3rem; padding: .1rem .4rem; font-family: "Courier New",monospace; font-size: .82rem; color: var(--purple); }
    .code-block { background: #010409; border: 1px solid var(--border); border-radius: .5rem; padding: 1rem 1.25rem; overflow-x: auto; margin-top: .75rem; }
    pre { font-family: "Courier New",monospace; font-size: .8rem; line-height: 1.7; color: #e6edf3; }
    .event { display: flex; gap: 1rem; margin-bottom: 1.2rem; align-items: flex-start; }
    .event-icon { width: 2rem; height: 2rem; border-radius: 50%; border: 1px solid var(--border); display: flex; align-items: center; justify-content: center; font-size: .85rem; flex-shrink: 0; }
    .text-icon { background: rgba(88,166,255,.08); border-color: rgba(88,166,255,.3); }
    .tool-icon { background: rgba(188,140,255,.08); border-color: rgba(188,140,255,.3); }
    .event-body { flex: 1; min-width: 0; }
    .event-label { font-size: .68rem; color: var(--dim); text-transform: uppercase; letter-spacing: .05em; margin-bottom: .2rem; }
    .event-text { white-space: pre-wrap; font-size: .9rem; overflow-wrap: break-word; }
    .tool-name { color: var(--purple); font-family: "Courier New",monospace; font-size: .88rem; }
    .ok { color: var(--green); font-weight: 600; }
    .err { color: var(--red); font-weight: 600; }
    footer { text-align: center; margin-top: 3rem; padding-top: 2rem; border-top: 1px solid var(--border); color: var(--dim); font-size: .875rem; }
    footer a { color: var(--accent); text-decoration: none; }
    footer a:hover { text-decoration: underline; }
  </style>
</head>
<body>
<div class="container">

  <header>
    <h1>Graph Traversal — Hello World</h1>
    <p class="subtitle">A knowledge graph of agent memory systems explored with BFS &amp; DFS</p>
    <div class="badges">
      <span class="badge badge-blue">TypeScript</span>
      <span class="badge badge-green">GitHub Actions</span>
      <span class="badge badge-orange">GitHub Pages</span>
      <span class="badge badge-purple">BFS</span>
      <span class="badge badge-purple">DFS</span>
      <span class="badge badge-green">Graph RAG</span>
    </div>
  </header>

  <div class="stats">
    <div class="stat"><div class="stat-val">${NODES.length}</div><div class="stat-lbl">Nodes</div></div>
    <div class="stat"><div class="stat-val">${EDGES.length}</div><div class="stat-lbl">Edges</div></div>
    <div class="stat"><div class="stat-val">${maxDepth}</div><div class="stat-lbl">Max depth</div></div>
    <div class="stat"><div class="stat-val">${bfsSteps.length}</div><div class="stat-lbl">Visited (BFS)</div></div>
  </div>

  <div class="card">
    <div class="card-title">Knowledge Graph</div>
    <div class="legend">
      <span class="legend-item"><span class="legend-dot" style="background:#58a6ff"></span>Root</span>
      <span class="legend-item"><span class="legend-dot" style="background:#d29922"></span>Vector DB path</span>
      <span class="legend-item"><span class="legend-dot" style="background:#3fb950"></span>Graph RAG path</span>
      <span class="legend-item"><span class="legend-dot" style="background:#bc8cff"></span>Shared concept</span>
    </div>
    ${svgContent}
  </div>

  <div class="traversals">
    <div class="card">
      <div class="card-title">BFS — Breadth-First Search</div>
      <p class="dim" style="margin-bottom:.75rem;font-size:.8rem;">Explores all neighbours at depth <em>d</em> before moving to depth <em>d+1</em></p>
      ${bfsTable}
    </div>
    <div class="card">
      <div class="card-title">DFS — Depth-First Search</div>
      <p class="dim" style="margin-bottom:.75rem;font-size:.8rem;">Follows each branch as deep as possible before backtracking</p>
      ${dfsTable}
    </div>
  </div>

  ${agentSection}

  <div class="card">
    <div class="card-title">How it works</div>
    <p>The knowledge graph is defined in <code>src/graph.ts</code> as typed nodes and edges. On each push, <strong>GitHub Actions</strong> runs the BFS and DFS traversals, then optionally sends the Claude Agent SDK to explore the graph by reading the linked JSON files in <code>data/nodes/</code>. Results are rendered to this <strong>GitHub Pages</strong> site.</p>
    <div class="code-block"><pre><span style="color:#79c0ff">import</span> <span style="color:#e6edf3">{ buildGraph, bfs, dfs }</span> <span style="color:#79c0ff">from</span> <span style="color:#a5d6ff">"./graph"</span>;

<span style="color:#79c0ff">const</span> <span style="color:#e6edf3">graph</span> = <span style="color:#d2a8ff">buildGraph</span>();
<span style="color:#79c0ff">const</span> <span style="color:#e6edf3">bfsOrder</span> = <span style="color:#d2a8ff">bfs</span>(graph, <span style="color:#a5d6ff">"agent-memory"</span>);
<span style="color:#79c0ff">const</span> <span style="color:#e6edf3">dfsOrder</span> = <span style="color:#d2a8ff">dfs</span>(graph, <span style="color:#a5d6ff">"agent-memory"</span>);

<span style="color:#8b949e">// Agent traverses the same graph by reading linked JSON files</span>
<span style="color:#d2a8ff">writeGraphFiles</span>(<span style="color:#a5d6ff">"data/nodes"</span>);
<span style="color:#79c0ff">for await</span> (<span style="color:#79c0ff">const</span> <span style="color:#e6edf3">msg</span> <span style="color:#79c0ff">of</span> <span style="color:#d2a8ff">query</span>({ prompt, options: { allowedTools: [<span style="color:#a5d6ff">"Read"</span>] } })) {
  <span style="color:#8b949e">// agent reads data/nodes/agent-memory.json, follows connections…</span>
}</pre></div>
  </div>

  <footer>
    <p>Last run: <strong>${runAt.toUTCString()}</strong></p>
    <p style="margin-top:.5rem">
      <a href="https://github.com/MPParsley/hello-agent-sdk" target="_blank">Source on GitHub</a>
      &nbsp;·&nbsp;
      <a href="agent.html">Agent SDK demo</a>
      &nbsp;·&nbsp;
      <a href="https://platform.claude.com/docs/en/agent-sdk/overview" target="_blank">Agent SDK docs</a>
    </p>
  </footer>

</div>
</body>
</html>`;
}

function buildSetupPage(): string {
  const graph = buildGraph();
  const bfsSteps = bfs(graph, "agent-memory");
  const dfsSteps = dfs(graph, "agent-memory");
  return buildPage(bfsSteps, dfsSteps, [], new Date());
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

async function main() {
  mkdirSync("pages", { recursive: true });

  console.log("Graph Traversal — Page Generator\n");
  console.log(`Graph: ${NODES.length} nodes, ${EDGES.length} edges`);
  console.log("Writing linked JSON files to data/nodes/…");
  writeGraphFiles();

  const graph = buildGraph();
  const bfsSteps = bfs(graph, "agent-memory");
  const dfsSteps = dfs(graph, "agent-memory");

  console.log(`BFS order: ${bfsSteps.map((s) => s.label).join(" → ")}`);
  console.log(`DFS order: ${dfsSteps.map((s) => s.label).join(" → ")}\n`);

  let agentEvents: AgentEvent[] = [];

  if (!process.env.ANTHROPIC_API_KEY) {
    console.log("ANTHROPIC_API_KEY not set — skipping agent commentary.");
  } else {
    console.log("Running Agent SDK — Claude will traverse the graph…\n");
    console.log("─".repeat(60) + "\n");
    agentEvents = await runAgent();
    console.log("\n" + "─".repeat(60) + "\n");
  }

  const html = buildPage(bfsSteps, dfsSteps, agentEvents, new Date());
  writeFileSync("pages/index.html", html, "utf-8");
  console.log("pages/index.html written.");
}

main().catch((err) => {
  console.error("Fatal:", err.message);
  process.exit(1);
});

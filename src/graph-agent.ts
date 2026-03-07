/**
 * graph-agent.ts — Hello World Graph Traversal via Agent SDK
 *
 * Demonstrates graph traversal through the Claude Agent SDK.
 * The knowledge graph is written as linked JSON files; Claude
 * explores it by reading files one by one — performing a natural
 * graph traversal using only the built-in Read tool.
 *
 * Run with:
 *   ANTHROPIC_API_KEY=your-key npm run graph
 */

import { query } from "@anthropic-ai/claude-agent-sdk";
import { writeGraphFiles, NODES, EDGES } from "./graph";

const PROMPT = `You are exploring a knowledge graph about agent memory systems — inspired by the article "Vector Databases vs Graph RAG for Agent Memory".

The graph is stored as linked JSON files in data/nodes/. Each file is a concept node with connections to related concepts.

Your task:
1. Start by reading data/nodes/agent-memory.json (the root node)
2. Follow the connections to discover all reachable nodes, reading each file
3. Briefly explain each concept you find and how it connects to agent memory
4. After exploring everything, give a 2-sentence conclusion: when should you choose Vector Databases vs Graph RAG?

Each node file has this structure:
{ "id": "...", "label": "...", "description": "...", "connections": [{ "to": "...", "relationship": "..." }] }`;

async function main() {
  console.log("Graph Traversal — Hello World\n");
  console.log(`Graph: ${NODES.length} nodes, ${EDGES.length} edges`);
  console.log("Writing graph to data/nodes/…\n");

  writeGraphFiles();

  console.log("─".repeat(60));
  console.log("\nAgent is traversing the graph using the Read tool…\n");
  console.log("─".repeat(60) + "\n");

  for await (const message of query({
    prompt: PROMPT,
    options: {
      allowedTools: ["Read"],
      permissionMode: "bypassPermissions",
    },
  })) {
    const msg = message as any;

    if (msg.type === "assistant") {
      for (const block of msg.message?.content ?? []) {
        if ("text" in block && block.text) {
          process.stdout.write(block.text);
        } else if ("name" in block) {
          process.stdout.write(`\n[Read: data/nodes/${block.input?.file_path?.split("/").pop() ?? "…"}]\n`);
        }
      }
    } else if (msg.type === "result") {
      console.log(`\n\n${"─".repeat(60)}`);
      console.log(`Traversal complete (${msg.subtype})`);
    }
  }
}

main().catch((err) => {
  console.error("Error:", err.message);
  process.exit(1);
});

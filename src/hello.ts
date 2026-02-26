/**
 * Hello World — Claude Agent SDK
 *
 * The simplest possible agent: ask Claude to explore this project
 * and explain what it does.
 *
 * Run with:
 *   ANTHROPIC_API_KEY=your-key npm start
 */

import { query } from "@anthropic-ai/claude-agent-sdk";

const PROMPT =
  "Say hello, then use Glob to list the project files and briefly explain what each one does.";

async function main() {
  console.log("🤖 Hello Agent SDK\n");
  console.log(`Prompt: "${PROMPT}"\n`);
  console.log("─".repeat(60) + "\n");

  for await (const message of query({
    prompt: PROMPT,
    options: {
      allowedTools: ["Glob", "Read"],
      permissionMode: "bypassPermissions",
    },
  })) {
    const msg = message as any;

    if (msg.type === "assistant") {
      for (const block of msg.message?.content ?? []) {
        if ("text" in block && block.text) {
          process.stdout.write(block.text);
        } else if ("name" in block) {
          process.stdout.write(`\n[Tool: ${block.name}]\n`);
        }
      }
    } else if (msg.type === "result") {
      console.log(`\n\n${"─".repeat(60)}`);
      console.log(`✅ Agent finished (${msg.subtype})`);
    }
  }
}

main().catch((err) => {
  console.error("Error:", err.message);
  process.exit(1);
});

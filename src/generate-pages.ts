/**
 * generate-pages.ts
 *
 * Runs a Claude Agent SDK demo and produces a GitHub Pages site
 * showing the agent's live execution log.
 *
 * Outputs: pages/index.html
 */

import { query } from "@anthropic-ai/claude-agent-sdk";
import { writeFileSync, mkdirSync } from "fs";

// ---------------------------------------------------------------------------
// Prompt
// ---------------------------------------------------------------------------

const PROMPT = `You are demonstrating the Claude Agent SDK on a GitHub Pages site.

Please:
1. Welcome visitors and explain in 2–3 sentences what the Claude Agent SDK is.
2. Use Glob to discover all files in this project.
3. Read src/hello.ts so you can describe how the hello-world agent works.
4. Summarise the project and explain what makes the Agent SDK powerful.

Be concise, friendly, and technically accurate.`;

// ---------------------------------------------------------------------------
// Event types captured from the agent stream
// ---------------------------------------------------------------------------

type AgentEvent =
  | { type: "text"; text: string }
  | { type: "tool_use"; name: string }
  | { type: "result"; subtype: string };

// ---------------------------------------------------------------------------
// Run the agent and collect events
// ---------------------------------------------------------------------------

async function runAgent(): Promise<AgentEvent[]> {
  const events: AgentEvent[] = [];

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
          events.push({ type: "text", text: block.text as string });
          process.stdout.write(block.text);
        } else if ("name" in block) {
          events.push({ type: "tool_use", name: block.name as string });
          process.stdout.write(`\n[Tool: ${block.name}]\n`);
        }
      }
    } else if (msg.type === "result") {
      events.push({ type: "result", subtype: msg.subtype ?? "success" });
    }
  }

  return events;
}

// ---------------------------------------------------------------------------
// HTML helpers
// ---------------------------------------------------------------------------

function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderEvents(events: AgentEvent[]): string {
  return events
    .map((ev) => {
      if (ev.type === "text") {
        return `
      <div class="event">
        <div class="event-icon text-icon">💬</div>
        <div class="event-body">
          <div class="event-label">Claude</div>
          <div class="event-text">${esc(ev.text)}</div>
        </div>
      </div>`;
      }
      if (ev.type === "tool_use") {
        return `
      <div class="event">
        <div class="event-icon tool-icon">🔧</div>
        <div class="event-body">
          <div class="event-label">Tool call</div>
          <code class="tool-name">${esc(ev.name)}</code>
        </div>
      </div>`;
      }
      if (ev.type === "result") {
        const ok = ev.subtype === "success";
        return `
      <div class="event">
        <div class="event-icon" style="background:rgba(${ok ? "63,185,80" : "248,81,73"},.1);border-color:rgba(${ok ? "63,185,80" : "248,81,73"},.3);">${ok ? "✅" : "❌"}</div>
        <div class="event-body">
          <div class="event-label">Result</div>
          <span class="${ok ? "ok" : "err"}">${esc(ev.subtype)}</span>
        </div>
      </div>`;
      }
      return "";
    })
    .join("");
}

// ---------------------------------------------------------------------------
// Full HTML page
// ---------------------------------------------------------------------------

function buildPage(events: AgentEvent[], runAt: Date): string {
  const textCount = events.filter((e) => e.type === "text").length;
  const toolEvents = events.filter(
    (e): e is { type: "tool_use"; name: string } => e.type === "tool_use"
  );
  const toolCount = toolEvents.length;
  const uniqueTools = [...new Set(toolEvents.map((e) => e.name))];

  const badgePurple = (label: string) =>
    `<span class="badge badge-purple">${esc(label)}</span>`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Hello Agent SDK</title>
  <style>
    :root {
      --bg: #0d1117;
      --surface: #161b22;
      --border: #30363d;
      --text: #c9d1d9;
      --dim: #8b949e;
      --accent: #58a6ff;
      --green: #3fb950;
      --orange: #d29922;
      --purple: #bc8cff;
      --red: #f85149;
    }
    *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      background: var(--bg);
      color: var(--text);
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      line-height: 1.6;
      padding: 2rem 1rem;
    }
    .container { max-width: 860px; margin: 0 auto; }

    /* Header */
    header { text-align: center; margin-bottom: 3rem; }
    h1 { font-size: 2.5rem; color: var(--accent); margin-bottom: .4rem; }
    .subtitle { color: var(--dim); font-size: 1.05rem; }
    .badges { margin-top: .9rem; }
    .badge {
      display: inline-block; padding: .25rem .7rem;
      border-radius: 9999px; font-size: .75rem; font-weight: 600; margin: .2rem;
    }
    .badge-blue   { background: rgba(88,166,255,.12); color: var(--accent);  border: 1px solid rgba(88,166,255,.3); }
    .badge-green  { background: rgba(63,185,80,.12);  color: var(--green);   border: 1px solid rgba(63,185,80,.3); }
    .badge-orange { background: rgba(210,153,34,.12); color: var(--orange);  border: 1px solid rgba(210,153,34,.3); }
    .badge-purple { background: rgba(188,140,255,.12);color: var(--purple);  border: 1px solid rgba(188,140,255,.3); }

    /* Stats */
    .stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(140px,1fr)); gap: 1rem; margin-bottom: 1.5rem; }
    .stat { background: var(--surface); border: 1px solid var(--border); border-radius: .75rem; padding: 1rem; text-align: center; }
    .stat-val { font-size: 2rem; font-weight: 700; color: var(--accent); }
    .stat-lbl { font-size: .75rem; color: var(--dim); margin-top: .2rem; }

    /* Cards */
    .card { background: var(--surface); border: 1px solid var(--border); border-radius: .75rem; padding: 1.5rem; margin-bottom: 1.5rem; }
    .card-title { font-size: .8rem; font-weight: 600; text-transform: uppercase; letter-spacing: .06em; color: var(--dim); margin-bottom: 1rem; }
    .prompt-text { font-style: italic; border-left: 3px solid var(--accent); padding-left: 1rem; white-space: pre-wrap; font-size: .95rem; }

    /* Event log */
    .event { display: flex; gap: 1rem; margin-bottom: 1.2rem; align-items: flex-start; }
    .event-icon {
      width: 2rem; height: 2rem; border-radius: 50%; border: 1px solid var(--border);
      display: flex; align-items: center; justify-content: center; font-size: .85rem; flex-shrink: 0;
    }
    .text-icon { background: rgba(88,166,255,.08); border-color: rgba(88,166,255,.3); }
    .tool-icon { background: rgba(188,140,255,.08); border-color: rgba(188,140,255,.3); }
    .event-body { flex: 1; min-width: 0; }
    .event-label { font-size: .7rem; color: var(--dim); text-transform: uppercase; letter-spacing: .05em; margin-bottom: .2rem; }
    .event-text { white-space: pre-wrap; font-size: .93rem; overflow-wrap: break-word; }
    .tool-name { color: var(--purple); font-family: "Courier New", monospace; font-size: .9rem; }
    .ok  { color: var(--green);  font-weight: 600; }
    .err { color: var(--red);    font-weight: 600; }

    /* How it works */
    .code-block {
      background: #010409; border: 1px solid var(--border); border-radius: .5rem;
      padding: 1.1rem 1.25rem; overflow-x: auto; margin-top: .75rem;
    }
    pre { font-family: "Courier New", monospace; font-size: .82rem; line-height: 1.7; color: #e6edf3; }

    /* Footer */
    footer { text-align: center; margin-top: 3rem; padding-top: 2rem; border-top: 1px solid var(--border); color: var(--dim); font-size: .875rem; }
    footer a { color: var(--accent); text-decoration: none; }
    footer a:hover { text-decoration: underline; }
  </style>
</head>
<body>
<div class="container">

  <header>
    <h1>🤖 Hello Agent SDK</h1>
    <p class="subtitle">A live demonstration of the <strong>Claude Agent SDK</strong></p>
    <div class="badges">
      <span class="badge badge-blue">TypeScript</span>
      <span class="badge badge-green">GitHub Actions</span>
      <span class="badge badge-orange">GitHub Pages</span>
      ${uniqueTools.map(badgePurple).join("\n      ")}
    </div>
  </header>

  <div class="stats">
    <div class="stat">
      <div class="stat-val">${textCount}</div>
      <div class="stat-lbl">Text blocks</div>
    </div>
    <div class="stat">
      <div class="stat-val">${toolCount}</div>
      <div class="stat-lbl">Tool calls</div>
    </div>
    <div class="stat">
      <div class="stat-val">${uniqueTools.length}</div>
      <div class="stat-lbl">Unique tools</div>
    </div>
  </div>

  <div class="card">
    <div class="card-title">Prompt</div>
    <p class="prompt-text">${esc(PROMPT)}</p>
  </div>

  <div class="card">
    <div class="card-title">Execution log</div>
    ${renderEvents(events)}
  </div>

  <div class="card">
    <div class="card-title">How it works</div>
    <p>The agent runs inside a <strong>GitHub Actions</strong> workflow on every push to <code>main</code>.
    It calls the Claude Agent SDK, streams the response, then writes this page to <code>pages/index.html</code>
    which is deployed to GitHub Pages automatically.</p>
    <div class="code-block">
      <pre><span style="color:#79c0ff">import</span> <span style="color:#e6edf3">{ query }</span> <span style="color:#79c0ff">from</span> <span style="color:#a5d6ff">"@anthropic-ai/claude-agent-sdk"</span>;

<span style="color:#79c0ff">for await</span> (<span style="color:#79c0ff">const</span> <span style="color:#e6edf3">message</span> <span style="color:#79c0ff">of</span> <span style="color:#d2a8ff">query</span>({
  prompt: <span style="color:#a5d6ff">"Say hello, then list and explain the project files."</span>,
  options: { allowedTools: [<span style="color:#a5d6ff">"Glob"</span>, <span style="color:#a5d6ff">"Read"</span>], permissionMode: <span style="color:#a5d6ff">"bypassPermissions"</span> },
})) {
  <span style="color:#8b949e">// handle streaming messages…</span>
}</pre>
    </div>
  </div>

  <footer>
    <p>Last run: <strong>${runAt.toUTCString()}</strong></p>
    <p style="margin-top:.5rem">
      <a href="https://github.com/MPParsley/hello-agent-sdk" target="_blank">Source on GitHub</a>
      &nbsp;·&nbsp;
      <a href="https://platform.claude.com/docs/en/agent-sdk/overview" target="_blank">Agent SDK docs</a>
    </p>
  </footer>

</div>
</body>
</html>`;
}

// ---------------------------------------------------------------------------
// Setup-instructions fallback (no API key)
// ---------------------------------------------------------------------------

function buildSetupPage(): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Hello Agent SDK — Setup</title>
  <style>
    body { background:#0d1117; color:#c9d1d9; font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif; display:flex; align-items:center; justify-content:center; min-height:100vh; margin:0; padding:1rem; }
    .box { max-width:560px; text-align:center; }
    h1 { color:#58a6ff; font-size:2rem; margin-bottom:.5rem; }
    p  { color:#8b949e; margin-bottom:1.2rem; }
    code { background:#161b22; border:1px solid #30363d; border-radius:.4rem; padding:.2rem .5rem; font-family:"Courier New",monospace; color:#bc8cff; }
    a { color:#58a6ff; }
  </style>
</head>
<body>
<div class="box">
  <h1>🤖 Hello Agent SDK</h1>
  <p>Add your Anthropic API key as a repository secret to see the live demo.</p>
  <p>Go to <strong>Settings → Secrets → Actions</strong> and create a secret named <code>ANTHROPIC_API_KEY</code>.</p>
  <p>Then re-run the <em>Agent SDK Demo</em> workflow — this page will be replaced with the live agent output.</p>
  <p><a href="https://platform.claude.com/docs/en/agent-sdk/overview" target="_blank">Agent SDK docs →</a></p>
</div>
</body>
</html>`;
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

async function main() {
  mkdirSync("pages", { recursive: true });

  if (!process.env.ANTHROPIC_API_KEY) {
    console.log("ANTHROPIC_API_KEY not set — writing setup instructions page.");
    writeFileSync("pages/index.html", buildSetupPage(), "utf-8");
    console.log("✅ pages/index.html written (setup instructions).");
    return;
  }

  console.log("Running Claude Agent SDK demo…\n");
  console.log("─".repeat(60) + "\n");

  const events = await runAgent();

  console.log("\n" + "─".repeat(60));
  console.log("\nGenerating HTML report…");

  const html = buildPage(events, new Date());
  writeFileSync("pages/index.html", html, "utf-8");
  console.log("✅ pages/index.html written.");
}

main().catch((err) => {
  console.error("Fatal:", err.message);
  process.exit(1);
});

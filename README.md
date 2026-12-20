# Agent mesh

A live visualizer of multiple AI agents working one task together.

Six agents, each on a different agentic framework, sit on a ring around a conductor.
MCP servers sit on the outer ring. Skills hang off the agents that own them.
When a scenario plays, every exchange travels the mesh as a pulse:

- **A2A** (amber): agent-to-agent messages, labelled with the A2A method (`message/send`, `task/artifact`, `task/status`, `tasks/get`).
- **MCP** (blue): tool calls and resource reads from an agent to an MCP server, and the results coming back.
- **Skill** (violet): an agent loading a skill on demand.

Click any node to inspect it: model, protocols spoken, peers, MCP servers used, skills, and its recent activity in the run.

## The cast

| Agent | Framework | Vendor |
| --- | --- | --- |
| Conductor | Claude Agent SDK | Anthropic |
| Planner | Google ADK | Google |
| Researcher | LangGraph | LangChain |
| Reviewer | AutoGen | Microsoft |
| Writer | CrewAI | CrewAI |
| Analyst | OpenAI Agents SDK | OpenAI |

MCP servers: GitHub, Postgres, Slack, Filesystem, Browser.

The framework marks are hand-drawn monograms in each project's brand colour, not official logo assets. To use official logos, replace the matching function in `src/glyphs.js` with a `Path2D` built from the SVG.

## Run it

No build step and no dependencies. It is plain HTML, CSS and ES modules, so it needs to be served over HTTP (modules do not load from `file://`).

```sh
npx serve .
# or
python3 -m http.server 8000
```

Then open the printed URL.

## Controls

| Action | Control |
| --- | --- |
| Pause / play | Button or `Space` |
| Step one event while paused | Button or `→` |
| Speed | ½×, 1×, 2× |
| Switch scenario | Dropdown, or keys `1` `2` `3`, or the URL hash (`#incident`) |
| Inspect a node | Click it. `Esc` closes the panel |

## Scenarios

Scenarios are plain data in `src/data/scenarios.js`. Each step says what travels where and how long after the previous step it fires:

```js
{ wait: 900, type: 'a2a', from: 'conductor', to: 'planner', label: 'message/send', detail: 'Decompose the request' }
{ wait: 1300, type: 'mcp', from: 'researcher', to: 'github', label: 'tools/call list_pull_requests', detail: '{ since: "v2.3" }' }
{ wait: 600, type: 'skill', agent: 'analyst', skill: 'data-viz', detail: 'Loads data-viz' }
```

Add agents or MCP servers in `src/data/agents.js`. The edges of the mesh are derived from the scenarios, so a new connection appears as soon as a step uses it.

## Project layout

```
index.html              page shell and HUD
src/styles.css          design tokens and layout
src/main.js             player, controls, log, detail panel
src/scene.js            canvas layout, drawing, pulses, hit testing
src/glyphs.js           framework marks
src/data/agents.js      agents and MCP servers
src/data/scenarios.js   scripted runs
```

## Deploy

Pushing to `main` deploys the site to GitHub Pages through `.github/workflows/pages.yml`.

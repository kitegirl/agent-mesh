import { AGENTS, SERVERS } from './data/agents.js';
import { SCENARIOS } from './data/scenarios.js';
import { Scene } from './scene.js';
import { drawGlyph } from './glyphs.js';

const $ = (id) => document.getElementById(id);
const css = getComputedStyle(document.documentElement);
const tok = (n) => css.getPropertyValue(n).trim();

const colors = {
  ink: tok('--ink'),
  surface: tok('--surface'),
  line: tok('--line'),
  lineStrong: tok('--line-strong'),
  text: tok('--text'),
  muted: tok('--muted'),
  mcp: tok('--mcp'),
  a2a: tok('--a2a'),
  skill: tok('--skill'),
};
const MONO = '"IBM Plex Mono", ui-monospace, SFMono-Regular, Menlo, monospace';
const fonts = {
  name: `500 11px ${MONO}`,
  small: `400 10px ${MONO}`,
  label: `500 10.5px ${MONO}`,
  abbr: `500 11px ${MONO}`,
};
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// Topology is derived from the scenarios: an edge exists wherever any run sends something.
const edgeSet = new Set();
for (const sc of SCENARIOS) for (const st of sc.steps) if (st.from && st.to) edgeSet.add([st.from, st.to].sort().join('|'));
const edges = [...edgeSet].map((k) => k.split('|'));

const canvas = $('scene');
const scene = new Scene(canvas, { agents: AGENTS, servers: SERVERS, edges, colors, fonts, reducedMotion });

// ----- player ---------------------------------------------------------------

const state = { scenario: 0, speed: 1, playing: true, run: 1 };
let steps = [];
let idx = 0;
let simNow = 0;
let lastFrame = 0;
let counts = { mcp: 0, a2a: 0, skill: 0 };
let log = [];

function loadScenario(i, { keepRun = false } = {}) {
  state.scenario = i;
  const sc = SCENARIOS[i];
  let t = 0;
  steps = sc.steps.map((s) => ((t += s.wait), { ...s, at: t }));
  idx = 0;
  simNow = 0;
  counts = { mcp: 0, a2a: 0, skill: 0 };
  log = [];
  if (!keepRun) state.run = 1;
  scene.reset();
  $('log-list').innerHTML = '';
  $('scenario').value = String(i);
  if (location.hash.slice(1) !== sc.id) history.replaceState(null, '', '#' + sc.id);
  renderCounts();
  renderDetail();
}

function nodeName(id) {
  return scene.nodes.get(id)?.name ?? id;
}

function fmt(ms) {
  const s = ms / 1000;
  const m = Math.floor(s / 60);
  return `${String(m).padStart(2, '0')}:${(s % 60).toFixed(1).padStart(4, '0')}`;
}

function fire(step) {
  const now = simNow;
  const entry = { t: now, type: step.type, from: step.from, to: step.to, agent: step.agent, skill: step.skill, label: step.label, detail: step.detail };

  if (step.type === 'user') {
    const c = scene.nodes.get('conductor');
    c.activeUntil = now + 1200;
    c.busy = true;
    scene.burst('conductor', colors.a2a, now);
  } else if (step.type === 'a2a') {
    const from = scene.nodes.get(step.from);
    from.activeUntil = now + 900;
    if (step.label !== 'message/send' && step.label !== 'tasks/get') from.busy = false;
    counts.a2a++;
    scene.pulse({
      from: step.from, to: step.to, color: colors.a2a, label: `A2A · ${step.label}`, now,
      onArrive: () => {
        const to = scene.nodes.get(step.to);
        to.activeUntil = simNow + 1000;
        if (step.label === 'message/send' || step.label === 'tasks/get') to.busy = true;
      },
    });
  } else if (step.type === 'mcp') {
    const from = scene.nodes.get(step.from);
    from.activeUntil = now + 800;
    const isRequest = from.kind !== 'server';
    if (isRequest) counts.mcp++;
    scene.pulse({
      from: step.from, to: step.to, color: colors.mcp, label: isRequest ? `MCP · ${step.label}` : 'MCP · result', now,
      onArrive: () => {
        scene.nodes.get(step.to).activeUntil = simNow + 900;
      },
    });
  } else if (step.type === 'skill') {
    const s = scene.skills.find((k) => k.agentId === step.agent && k.name === step.skill);
    if (s) s.activeUntil = now + 2500;
    const a = scene.nodes.get(step.agent);
    a.activeUntil = now + 900;
    scene.burst(step.agent, colors.skill, now);
    counts.skill++;
  } else if (step.type === 'done') {
    for (const n of scene.nodes.values()) n.busy = false;
    scene.nodes.get('conductor').activeUntil = now + 1500;
    scene.burst('conductor', colors.a2a, now);
  }

  log.push(entry);
  if (log.length > 80) log.shift();
  appendLog(entry);
  renderCounts();
  if (selected) renderDetail();
}

function tick(ts) {
  const dt = Math.min(64, ts - (lastFrame || ts));
  lastFrame = ts;
  if (state.playing) simNow += dt * state.speed;

  while (idx < steps.length && steps[idx].at <= simNow) fire(steps[idx++]);
  if (idx >= steps.length && simNow > steps[steps.length - 1].at + 3200) {
    state.run++;
    loadScenario(state.scenario, { keepRun: true });
  }

  scene.update(simNow);
  scene.draw(simNow);
  $('status').textContent = fmt(simNow);
  requestAnimationFrame(tick);
}

function stepOnce() {
  if (idx >= steps.length) {
    state.run++;
    loadScenario(state.scenario, { keepRun: true });
  }
  simNow = steps[idx].at;
  fire(steps[idx++]);
}

// ----- UI -------------------------------------------------------------------

function renderCounts() {
  $('c-mcp').textContent = counts.mcp;
  $('c-a2a').textContent = counts.a2a;
  $('c-skill').textContent = counts.skill;
  $('run').textContent = `run ${state.run}`;
}

function tag(type) {
  return `<i class="tag ${type}">${type}</i>`;
}

function routeText(e) {
  if (e.type === 'user') return `You <span class="arrow">→</span> Conductor`;
  if (e.type === 'skill') return `${nodeName(e.agent)} <span class="arrow">loads</span> ${e.skill}`;
  if (e.type === 'done') return `Run complete`;
  return `${nodeName(e.from)} <span class="arrow">→</span> ${nodeName(e.to)}`;
}

function appendLog(e) {
  const li = document.createElement('li');
  const what = e.type === 'a2a' || e.type === 'mcp' ? ` <span class="what">${esc(e.label)}</span>` : '';
  li.innerHTML = `<span class="t">${fmt(e.t)}</span>${tag(e.type)}<span class="body"><span class="route">${routeText(e)}</span>${what}<span class="note">${esc(e.detail)}</span></span>`;
  const list = $('log-list');
  list.appendChild(li);
  while (list.children.length > 40) list.removeChild(list.firstChild);
  list.scrollTop = list.scrollHeight;
}

function esc(s) {
  return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

let selected = null;

function select(target) {
  selected = target;
  scene.selected = target;
  renderDetail();
}

function renderDetail() {
  const panel = $('detail');
  if (!selected) {
    panel.hidden = true;
    return;
  }
  panel.hidden = false;
  const g = $('detail-glyph').getContext('2d');
  g.setTransform(2, 0, 0, 2, 0, 0);
  g.clearRect(0, 0, 48, 48);

  const facts = [];
  let events = [];

  if (selected.kind === 'skill') {
    const owner = scene.nodes.get(selected.agentId);
    g.save();
    g.translate(24, 24);
    g.rotate(Math.PI / 4);
    g.fillStyle = colors.skill;
    g.fillRect(-7, -7, 14, 14);
    g.restore();
    $('d-name').textContent = selected.name;
    $('d-sub').textContent = `Skill · used by ${owner.name}`;
    $('d-role').textContent = 'A packaged set of instructions and references an agent loads on demand for a specific kind of task. It changes how the agent works without changing which tools it can reach.';
    facts.push(['Owner', `<span class="chip">${esc(owner.name)}</span>`]);
    facts.push(['Loaded', `${log.filter((e) => e.type === 'skill' && e.skill === selected.name && e.agent === selected.agentId).length}× this run`]);
    events = log.filter((e) => e.type === 'skill' && e.skill === selected.name && e.agent === selected.agentId);
  } else if (selected.kind === 'server') {
    const n = selected;
    g.font = `500 14px ${MONO}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = colors.mcp;
    g.fillText(n.abbr, 24, 25);
    $('d-name').textContent = n.name;
    $('d-sub').textContent = 'MCP server';
    $('d-role').textContent = `Exposes ${n.name} to any agent through the Model Context Protocol: tools to call, resources to read, prompts to reuse.`;
    const callers = [...new Set(log.filter((e) => e.type === 'mcp' && e.to === n.id).map((e) => nodeName(e.from)))];
    facts.push(['Protocol', `<span class="chip mcp">MCP</span>`]);
    facts.push(['Tools', n.tools.map((t) => `<span class="chip">${esc(t)}</span>`).join('')]);
    facts.push(['Called by', callers.length ? callers.map((c) => `<span class="chip">${esc(c)}</span>`).join('') : '<span class="empty">no calls yet</span>']);
    events = log.filter((e) => e.from === n.id || e.to === n.id);
  } else {
    const n = selected;
    drawGlyph(g, n.glyph, 24, 24, 13, n.color);
    $('d-name').textContent = n.name;
    $('d-sub').textContent = `${n.framework} · ${n.vendor}`;
    $('d-role').textContent = n.role;
    const servers = [...new Set(log.filter((e) => e.type === 'mcp' && e.from === n.id).map((e) => nodeName(e.to)))];
    const peers = [...new Set(log.filter((e) => e.type === 'a2a' && (e.from === n.id || e.to === n.id)).map((e) => nodeName(e.from === n.id ? e.to : e.from)))];
    facts.push(['Model', `<code>${esc(n.model)}</code>`]);
    facts.push(['Speaks', `<span class="chip a2a">A2A</span><span class="chip mcp">MCP</span>`]);
    facts.push(['Skills', n.skills.length ? n.skills.map((s) => `<span class="chip skill">${esc(s)}</span>`).join('') : '<span class="empty">none</span>']);
    facts.push(['Peers', peers.length ? peers.map((p) => `<span class="chip">${esc(p)}</span>`).join('') : '<span class="empty">none yet</span>']);
    facts.push(['MCP servers', servers.length ? servers.map((s) => `<span class="chip mcp">${esc(s)}</span>`).join('') : '<span class="empty">none yet</span>']);
    facts.push(['State', n.busy ? 'working on a task' : 'idle']);
    events = log.filter((e) => e.from === n.id || e.to === n.id || e.agent === n.id);
  }

  $('d-facts').innerHTML = facts.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('');
  const recent = events.slice(-6).reverse();
  $('d-events').innerHTML = recent.length
    ? recent.map((e) => `<li>${tag(e.type)}<span><em>${routeText(e)}</em>${e.label && e.type !== 'user' ? ' · ' + esc(e.label) : ''}<br>${esc(e.detail)}</span></li>`).join('')
    : '<li class="empty">Nothing yet this run.</li>';
}

// Controls
const scenarioSel = $('scenario');
SCENARIOS.forEach((sc, i) => {
  const o = document.createElement('option');
  o.value = String(i);
  o.textContent = sc.name;
  scenarioSel.appendChild(o);
});
scenarioSel.addEventListener('change', () => loadScenario(Number(scenarioSel.value)));

function setPlaying(p) {
  state.playing = p;
  $('play').textContent = p ? 'Pause' : 'Play';
  $('play').setAttribute('aria-pressed', String(p));
  $('step').disabled = p;
  $('live').classList.toggle('paused', !p);
}
$('play').addEventListener('click', () => setPlaying(!state.playing));
$('step').addEventListener('click', stepOnce);

for (const b of document.querySelectorAll('.seg button')) {
  b.addEventListener('click', () => {
    state.speed = Number(b.dataset.speed);
    for (const o of document.querySelectorAll('.seg button')) o.setAttribute('aria-pressed', String(o === b));
  });
}

$('detail-close').addEventListener('click', () => select(null));

// Canvas interaction
function canvasPoint(ev) {
  const r = canvas.getBoundingClientRect();
  return { x: ev.clientX - r.left, y: ev.clientY - r.top };
}
canvas.addEventListener('pointermove', (ev) => {
  const { x, y } = canvasPoint(ev);
  const h = scene.hit(x, y);
  scene.hover = h;
  canvas.classList.toggle('hover', !!h);
});
canvas.addEventListener('pointerdown', (ev) => {
  const { x, y } = canvasPoint(ev);
  const h = scene.hit(x, y);
  select(h && h !== selected ? h : null);
});

window.addEventListener('keydown', (ev) => {
  if (ev.target.matches('select, input, textarea')) return;
  if (ev.code === 'Space') {
    ev.preventDefault();
    setPlaying(!state.playing);
  } else if (ev.key === 'ArrowRight' && !state.playing) {
    stepOnce();
  } else if (ev.key === 'Escape') {
    select(null);
  } else if (ev.key >= '1' && ev.key <= String(SCENARIOS.length)) {
    loadScenario(Number(ev.key) - 1);
  }
});

window.addEventListener('resize', () => scene.resize());
window.addEventListener('hashchange', () => {
  const i = SCENARIOS.findIndex((s) => s.id === location.hash.slice(1));
  if (i >= 0 && i !== state.scenario) loadScenario(i);
});

// Boot
const initial = Math.max(0, SCENARIOS.findIndex((s) => s.id === location.hash.slice(1)));
loadScenario(initial);
setPlaying(true);
// ?t=12 fast-forwards the run to 12 s, for screenshots and shared links.
const seek = Number(new URLSearchParams(location.search).get('t'));
if (seek > 0) {
  while (idx < steps.length && steps[idx].at <= seek * 1000) stepOnce();
  simNow = seek * 1000;
}
document.fonts?.ready.then(() => scene.layout());
requestAnimationFrame(tick);

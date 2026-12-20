// The canvas scene: layout, drawing, pulses, hit testing.
// Everything is positioned in CSS pixels; `draw(now)` takes simulation time in ms.

import { drawGlyph, roundRect } from './glyphs.js';

const TAU = Math.PI * 2;
const rad = (deg) => (deg * Math.PI) / 180;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const lerp = (a, b, t) => a + (b - a) * t;

export function withAlpha(hex, a) {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.replace(/./g, (c) => c + c) : h, 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}

export class Scene {
  constructor(canvas, { agents, servers, edges, colors, fonts, reducedMotion }) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.colors = colors;
    this.fonts = fonts;
    this.rm = reducedMotion;

    this.nodes = new Map();
    for (const a of agents) {
      this.nodes.set(a.id, { ...a, kind: a.id === 'conductor' ? 'conductor' : 'agent', x: 0, y: 0, r: 0, activeUntil: 0, busy: false });
    }
    for (const s of servers) {
      this.nodes.set(s.id, { ...s, kind: 'server', color: colors.mcp, x: 0, y: 0, r: 0, activeUntil: 0 });
    }

    this.skills = [];
    for (const a of agents) {
      for (const name of a.skills) {
        this.skills.push({ id: `${a.id}/${name}`, kind: 'skill', agentId: a.id, name, x: 0, y: 0, w: 0, h: 0, activeUntil: 0 });
      }
    }

    this.edges = edges.map(([a, b]) => ({ a, b, key: [a, b].sort().join('|'), lastActive: 0, lastColor: null }));
    this.edgeByKey = new Map(this.edges.map((e) => [e.key, e]));

    this.pulses = [];
    this.bursts = [];
    this.selected = null;
    this.hover = null;
    this.compact = false;
    this.resize();
  }

  // ----- layout -----------------------------------------------------------

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.dpr = dpr;
    this.W = w;
    this.H = h;
    this.layout();
  }

  layout() {
    const { W, H } = this;
    const compact = (this.compact = W < 720);
    const base = Math.min(W, H);
    const cx = W / 2;
    const cy = compact ? H / 2 - 20 : H / 2 + 10;

    const R2 = Math.max(90, Math.min(W / 2 - (compact ? 48 : 150), H / 2 - (compact ? 170 : 140), base * 0.47));
    const R1 = R2 * 0.56;
    this.rings = { cx, cy, R1, R2 };

    const c = this.nodes.get('conductor');
    c.x = cx;
    c.y = cy;
    c.r = clamp(base * 0.052, 22, 36);

    for (const n of this.nodes.values()) {
      if (n.kind === 'agent') {
        const a = rad(n.angle);
        n.x = cx + R1 * Math.cos(a);
        n.y = cy + R1 * Math.sin(a);
        n.r = clamp(base * 0.04, 17, 28);
      } else if (n.kind === 'server') {
        const a = rad(n.angle);
        n.x = cx + R2 * Math.cos(a);
        n.y = cy + R2 * Math.sin(a);
        n.r = clamp(base * 0.026, 12, 18);
      }
    }

    // Skills stack under their owner's label, one pill per row.
    this.ctx.font = this.fonts.small;
    const byAgent = new Map();
    for (const s of this.skills) {
      const arr = byAgent.get(s.agentId) || [];
      arr.push(s);
      byAgent.set(s.agentId, arr);
    }
    for (const [agentId, arr] of byAgent) {
      const n = this.nodes.get(agentId);
      const top = compact ? n.y + n.r + 24 : n.y + n.r + 44;
      arr.forEach((s, i) => {
        s.h = compact ? 10 : 18;
        s.w = compact ? 10 : Math.ceil(this.ctx.measureText(s.name).width) + 26;
        s.x = compact ? n.x + (i - (arr.length - 1) / 2) * 14 : n.x;
        s.y = compact ? top : top + i * 22;
      });
    }
  }

  // ----- geometry ----------------------------------------------------------

  geom(e) {
    const A = this.nodes.get(e.a);
    const B = this.nodes.get(e.b);
    const [p, q] = e.a < e.b ? [A, B] : [B, A];
    const dx = q.x - p.x;
    const dy = q.y - p.y;
    const len = Math.hypot(dx, dy) || 1;
    const bow = len * 0.12;
    const mx = (p.x + q.x) / 2;
    const my = (p.y + q.y) / 2;
    return { p, q, cx: mx + (-dy / len) * bow, cy: my + (dx / len) * bow, len };
  }

  pointAt(g, t, fromId) {
    const s = fromId === g.p.id ? t : 1 - t;
    const u = 1 - s;
    return {
      x: u * u * g.p.x + 2 * u * s * g.cx + s * s * g.q.x,
      y: u * u * g.p.y + 2 * u * s * g.cy + s * s * g.q.y,
    };
  }

  // ----- events ------------------------------------------------------------

  pulse({ from, to, color, label, now, onArrive }) {
    const e = this.edgeByKey.get([from, to].sort().join('|'));
    if (!e) return;
    const g = this.geom(e);
    const dur = this.rm ? 700 : clamp(700 + g.len * 2.2, 900, 1700);
    this.pulses.push({ from, to, edge: e, t0: now, dur, color, label, onArrive, done: false });
    e.lastActive = now;
    e.lastColor = color;
  }

  burst(id, color, now) {
    const n = this.nodes.get(id);
    if (!n) return;
    this.bursts.push({ x: n.x, y: n.y, r0: n.r, t0: now, dur: 900, color });
  }

  update(now) {
    for (const p of this.pulses) {
      if (!p.done && now >= p.t0 + p.dur) {
        p.done = true;
        p.edge.lastActive = now;
        p.onArrive?.();
      }
    }
    this.pulses = this.pulses.filter((p) => now < p.t0 + p.dur + 200);
    this.bursts = this.bursts.filter((b) => now < b.t0 + b.dur);
  }

  reset() {
    this.pulses = [];
    this.bursts = [];
    for (const n of this.nodes.values()) {
      n.activeUntil = 0;
      n.busy = false;
    }
    for (const s of this.skills) s.activeUntil = 0;
    for (const e of this.edges) e.lastActive = 0;
  }

  hit(x, y) {
    for (const s of this.skills) {
      if (Math.abs(x - s.x) <= s.w / 2 + 4 && Math.abs(y - s.y) <= s.h / 2 + 4) return s;
    }
    for (const n of this.nodes.values()) {
      if (Math.hypot(x - n.x, y - n.y) <= n.r + 6) return n;
    }
    return null;
  }

  // ----- drawing -----------------------------------------------------------

  draw(now) {
    const { ctx, W, H, dpr, colors, fonts } = this;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);

    // Ambient centre glow and the two ring guides.
    const { cx, cy, R1, R2 } = this.rings;
    const bg = ctx.createRadialGradient(cx, cy, 0, cx, cy, R2 * 1.6);
    bg.addColorStop(0, 'rgba(255,255,255,0.035)');
    bg.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    ctx.setLineDash([2, 6]);
    ctx.strokeStyle = colors.line;
    ctx.lineWidth = 1;
    for (const R of [R1, R2]) {
      ctx.beginPath();
      ctx.arc(cx, cy, R, 0, TAU);
      ctx.stroke();
    }
    ctx.setLineDash([]);

    // Edges.
    for (const e of this.edges) {
      const g = this.geom(e);
      const age = now - e.lastActive;
      const hot = e.lastActive > 0 && age < 1400 ? 1 - age / 1400 : 0;
      ctx.beginPath();
      ctx.moveTo(g.p.x, g.p.y);
      ctx.quadraticCurveTo(g.cx, g.cy, g.q.x, g.q.y);
      ctx.lineWidth = 1;
      ctx.strokeStyle = colors.lineStrong;
      ctx.globalAlpha = 0.7;
      ctx.stroke();
      if (hot > 0 && e.lastColor) {
        ctx.strokeStyle = e.lastColor;
        ctx.globalAlpha = 0.5 * hot;
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }

    // Bursts (skill loads, request arrival, completion).
    for (const b of this.bursts) {
      const t = clamp((now - b.t0) / b.dur, 0, 1);
      const ease = 1 - Math.pow(1 - t, 3);
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r0 + ease * b.r0 * 1.6, 0, TAU);
      ctx.strokeStyle = withAlpha(b.color, (1 - t) * 0.9);
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    for (const s of this.skills) this.drawSkill(s, now);
    for (const n of this.nodes.values()) if (n.kind === 'server') this.drawServer(n, now);
    for (const n of this.nodes.values()) if (n.kind !== 'server') this.drawAgent(n, now);

    // Pulses and their labels, on top of everything.
    const labels = [];
    for (const p of this.pulses) {
      const t = clamp((now - p.t0) / p.dur, 0, 1);
      const g = this.geom(p.edge);
      if (this.rm) {
        ctx.beginPath();
        ctx.moveTo(g.p.x, g.p.y);
        ctx.quadraticCurveTo(g.cx, g.cy, g.q.x, g.q.y);
        ctx.strokeStyle = p.color;
        ctx.lineWidth = 2;
        ctx.globalAlpha = 1 - t;
        ctx.stroke();
        ctx.globalAlpha = 1;
        const m = this.pointAt(g, 0.5, p.from);
        labels.push({ x: m.x, y: m.y, text: p.label, color: p.color, alpha: 1 - t });
        continue;
      }
      if (t >= 1) continue;
      const t0 = Math.max(0, t - 0.16);
      const head = this.pointAt(g, t, p.from);
      const tail = this.pointAt(g, t0, p.from);
      ctx.beginPath();
      for (let i = 0; i <= 10; i++) {
        const pt = this.pointAt(g, lerp(t0, t, i / 10), p.from);
        if (i) ctx.lineTo(pt.x, pt.y);
        else ctx.moveTo(pt.x, pt.y);
      }
      const grad = ctx.createLinearGradient(tail.x, tail.y, head.x, head.y);
      grad.addColorStop(0, withAlpha(p.color, 0));
      grad.addColorStop(1, p.color);
      ctx.strokeStyle = grad;
      ctx.lineWidth = 2;
      ctx.lineCap = 'round';
      ctx.stroke();

      ctx.save();
      ctx.shadowColor = p.color;
      ctx.shadowBlur = 14;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(head.x, head.y, 3.2, 0, TAU);
      ctx.fill();
      ctx.restore();

      const fade = Math.min(1, t / 0.12, (1 - t) / 0.12);
      labels.push({ x: head.x, y: head.y, text: p.label, color: p.color, alpha: fade });
    }

    ctx.font = fonts.label;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    for (const l of labels) {
      const w = ctx.measureText(l.text).width;
      let x = l.x + 10;
      const y = l.y - 13;
      if (x + w + 10 > W - 8) x = l.x - w - 10;
      ctx.globalAlpha = clamp(l.alpha, 0, 1);
      ctx.fillStyle = withAlpha(colors.ink, 0.82);
      roundRect(ctx, x - 6, y - 9, w + 12, 18, 5);
      ctx.fill();
      ctx.fillStyle = l.color;
      ctx.fillText(l.text, x, y);
      ctx.globalAlpha = 1;
    }

    // Selection ring.
    if (this.selected) {
      const s = this.selected;
      ctx.setLineDash([3, 4]);
      ctx.strokeStyle = colors.text;
      ctx.lineWidth = 1;
      ctx.globalAlpha = 0.8;
      if (s.kind === 'skill') {
        roundRect(ctx, s.x - s.w / 2 - 5, s.y - s.h / 2 - 5, s.w + 10, s.h + 10, 12);
      } else {
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r + 9, 0, TAU);
      }
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
    }
  }

  drawAgent(n, now) {
    const { ctx, colors, fonts } = this;
    const act = n.activeUntil > now ? clamp((n.activeUntil - now) / 1000, 0, 1) : 0;

    if (act > 0) {
      const g = ctx.createRadialGradient(n.x, n.y, n.r * 0.6, n.x, n.y, n.r * 2.4);
      g.addColorStop(0, withAlpha(n.color, 0.3 * act));
      g.addColorStop(1, withAlpha(n.color, 0));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(n.x, n.y, n.r * 2.4, 0, TAU);
      ctx.fill();
    }

    ctx.beginPath();
    ctx.arc(n.x, n.y, n.r, 0, TAU);
    ctx.fillStyle = colors.surface;
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = act > 0 ? withAlpha(n.color, 0.35 + 0.65 * act) : colors.lineStrong;
    ctx.stroke();

    if (n.busy) {
      ctx.save();
      ctx.translate(n.x, n.y);
      ctx.rotate(this.rm ? 0 : (now / 900) % TAU);
      ctx.beginPath();
      ctx.arc(0, 0, n.r + 5, 0, TAU * 0.3);
      ctx.strokeStyle = withAlpha(n.color, 0.9);
      ctx.lineWidth = 1.5;
      ctx.lineCap = 'round';
      ctx.stroke();
      ctx.restore();
    }

    drawGlyph(ctx, n.glyph, n.x, n.y, n.r * 0.48, n.color);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.font = fonts.name;
    ctx.fillStyle = colors.text;
    ctx.fillText(n.name, n.x, n.y + n.r + 8);
    if (!this.compact) {
      ctx.font = fonts.small;
      ctx.fillStyle = colors.muted;
      ctx.fillText(n.framework, n.x, n.y + n.r + 23);
    }
  }

  drawServer(n, now) {
    const { ctx, colors, fonts } = this;
    const act = n.activeUntil > now ? clamp((n.activeUntil - now) / 900, 0, 1) : 0;
    const s = n.r;

    if (act > 0) {
      const g = ctx.createRadialGradient(n.x, n.y, s * 0.5, n.x, n.y, s * 2.6);
      g.addColorStop(0, withAlpha(colors.mcp, 0.28 * act));
      g.addColorStop(1, withAlpha(colors.mcp, 0));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(n.x, n.y, s * 2.6, 0, TAU);
      ctx.fill();
    }

    roundRect(ctx, n.x - s, n.y - s, s * 2, s * 2, s * 0.32);
    ctx.fillStyle = colors.surface;
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = act > 0 ? withAlpha(colors.mcp, 0.4 + 0.6 * act) : colors.lineStrong;
    ctx.stroke();

    ctx.font = fonts.abbr;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = act > 0 ? colors.mcp : colors.text;
    ctx.fillText(n.abbr, n.x, n.y + 0.5);

    ctx.font = fonts.small;
    ctx.textBaseline = 'top';
    ctx.fillStyle = colors.muted;
    ctx.fillText(n.name, n.x, n.y + s + 7);
    if (!this.compact) {
      ctx.fillStyle = withAlpha(colors.mcp, 0.75);
      ctx.fillText('MCP', n.x, n.y + s + 20);
    }
  }

  drawSkill(s, now) {
    const { ctx, colors, fonts } = this;
    const act = s.activeUntil > now ? clamp((s.activeUntil - now) / 2500, 0, 1) : 0;
    const glow = Math.min(1, act * 1.6);

    if (this.compact) {
      ctx.save();
      ctx.translate(s.x, s.y);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = glow > 0 ? withAlpha(colors.skill, 0.4 + 0.6 * glow) : colors.lineStrong;
      ctx.fillRect(-3.5, -3.5, 7, 7);
      ctx.restore();
      return;
    }

    if (glow > 0) {
      ctx.save();
      ctx.shadowColor = colors.skill;
      ctx.shadowBlur = 16 * glow;
      roundRect(ctx, s.x - s.w / 2, s.y - s.h / 2, s.w, s.h, s.h / 2);
      ctx.fillStyle = colors.surface;
      ctx.fill();
      ctx.restore();
    }
    roundRect(ctx, s.x - s.w / 2, s.y - s.h / 2, s.w, s.h, s.h / 2);
    ctx.fillStyle = colors.surface;
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = glow > 0 ? withAlpha(colors.skill, 0.4 + 0.6 * glow) : colors.line;
    ctx.stroke();

    // diamond marker
    ctx.save();
    ctx.translate(s.x - s.w / 2 + 10, s.y);
    ctx.rotate(Math.PI / 4);
    ctx.fillStyle = glow > 0 ? colors.skill : withAlpha(colors.skill, 0.45);
    ctx.fillRect(-2.5, -2.5, 5, 5);
    ctx.restore();

    ctx.font = fonts.small;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = glow > 0 ? colors.text : colors.muted;
    ctx.fillText(s.name, s.x - s.w / 2 + 19, s.y + 0.5);
  }
}

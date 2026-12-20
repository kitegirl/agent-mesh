// Stylised framework marks, drawn with the 2D canvas API around (0,0) within radius r.
// They are hand-drawn monograms in each project's brand colour, not official logo assets.
// To use an official logo, replace a function here with a Path2D built from its SVG path.

export function roundRect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

export const GLYPHS = {
  // Claude: an eight-ray starburst with uneven rays.
  claude(ctx, r, c) {
    ctx.strokeStyle = c;
    ctx.lineCap = 'round';
    ctx.lineWidth = r * 0.26;
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      const len = i % 2 ? r * 0.74 : r;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * r * 0.2, Math.sin(a) * r * 0.2);
      ctx.lineTo(Math.cos(a) * len, Math.sin(a) * len);
      ctx.stroke();
    }
  },

  // OpenAI: six interlaced petals around a hexagonal core.
  openai(ctx, r, c) {
    ctx.strokeStyle = c;
    ctx.lineWidth = r * 0.15;
    ctx.lineJoin = 'round';
    for (let i = 0; i < 6; i++) {
      ctx.save();
      ctx.rotate((i * Math.PI) / 3);
      roundRect(ctx, -r * 0.22, -r, r * 0.44, r * 0.86, r * 0.22);
      ctx.stroke();
      ctx.restore();
    }
  },

  // Google (Gemini / ADK): a four-point spark with a blue-to-violet gradient.
  gemini(ctx, r) {
    const g = ctx.createLinearGradient(-r, -r, r, r);
    g.addColorStop(0, '#4e8df5');
    g.addColorStop(1, '#c084fc');
    ctx.fillStyle = g;
    const k = r * 0.07;
    ctx.beginPath();
    ctx.moveTo(0, -r);
    ctx.quadraticCurveTo(k, -k, r, 0);
    ctx.quadraticCurveTo(k, k, 0, r);
    ctx.quadraticCurveTo(-k, k, -r, 0);
    ctx.quadraticCurveTo(-k, -k, 0, -r);
    ctx.fill();
  },

  // LangGraph: three nodes joined in a graph.
  langgraph(ctx, r, c) {
    const pts = [
      [0, -r * 0.72],
      [-r * 0.78, r * 0.5],
      [r * 0.78, r * 0.5],
    ];
    ctx.strokeStyle = c;
    ctx.lineWidth = r * 0.14;
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    ctx.lineTo(pts[1][0], pts[1][1]);
    ctx.lineTo(pts[2][0], pts[2][1]);
    ctx.closePath();
    ctx.stroke();
    ctx.fillStyle = c;
    for (const [x, y] of pts) {
      ctx.beginPath();
      ctx.arc(x, y, r * 0.26, 0, Math.PI * 2);
      ctx.fill();
    }
  },

  // CrewAI: a ship's wheel.
  crewai(ctx, r, c) {
    ctx.strokeStyle = c;
    ctx.lineWidth = r * 0.16;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.62, 0, Math.PI * 2);
    ctx.stroke();
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * r * 0.3, Math.sin(a) * r * 0.3);
      ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      ctx.stroke();
    }
    ctx.fillStyle = c;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.2, 0, Math.PI * 2);
    ctx.fill();
  },

  // AutoGen: a geometric A.
  autogen(ctx, r, c) {
    ctx.strokeStyle = c;
    ctx.lineWidth = r * 0.26;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(-r * 0.82, r * 0.78);
    ctx.lineTo(0, -r * 0.82);
    ctx.lineTo(r * 0.82, r * 0.78);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-r * 0.42, r * 0.22);
    ctx.lineTo(r * 0.42, r * 0.22);
    ctx.stroke();
  },
};

export function drawGlyph(ctx, name, x, y, r, color) {
  const fn = GLYPHS[name];
  if (!fn) return;
  ctx.save();
  ctx.translate(x, y);
  fn(ctx, r, color);
  ctx.restore();
}

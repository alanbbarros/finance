#!/usr/bin/env node
/**
 * Gera docs/arquitetura.excalidraw: o mapa visual da arquitetura e da
 * infraestrutura do Finance (abre em excalidraw.com e na extensão do VS Code).
 *
 *   node scripts/docs/arquitetura-excalidraw.mjs           gera o arquivo
 *   node scripts/docs/arquitetura-excalidraw.mjs --check   só valida o layout
 *
 * O layout é calculado aqui (alturas das caixas pelo texto, setas pelas bordas)
 * para continuar consistente quando o conteúdo muda. Editar no Excalidraw também
 * funciona, mas rodar o script de novo sobrescreve essas edições: mude o texto
 * aqui quando a mudança for de conteúdo.
 *
 * Fontes do conteúdo: docs/adr/, docs/roadmap.md, docs/ci.md, docker-compose.yml,
 * Dockerfile, .github/workflows/, lefthook.yml, backend/ e frontend/.
 * Repositório público: nada de dado pessoal, valor real ou segredo aqui.
 */
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'docs', 'arquitetura.excalidraw');
const CHECK_ONLY = process.argv.includes('--check');

// ─── Métricas de texto (Helvetica/Arial, largura por 1000 unidades de em) ─────
// O Excalidraw mede o texto de novo ao abrir; quebramos as linhas aqui com
// folga para que a medida real nunca passe da caixa.
const AFM = {
  ' ': 278, '!': 278, '"': 355, '#': 556, $: 556, '%': 889, '&': 667, "'": 191, '(': 333, ')': 333,
  '*': 389, '+': 584, ',': 278, '-': 333, '.': 278, '/': 278, ':': 278, ';': 278, '<': 584, '=': 584,
  '>': 584, '?': 556, '@': 1015, '[': 278, '\\': 278, ']': 278, '^': 469, _: 556, '`': 333, '{': 334,
  '|': 260, '}': 334, '~': 584, '•': 350, '·': 278, '—': 1000, '–': 556, '→': 1000, '←': 1000,
  '↔': 1000, '≤': 549, '≥': 549, '×': 584, '…': 1000, 'º': 365, 'ª': 370, '“': 333, '”': 333,
  '‘': 222, '’': 222, '≈': 549, '✅': 1300, '🔄': 1300, '⬜': 1300,
};
const UPPER = 'A667B667C722D722E667F611G778H722I278J500K667L556M833N722O778P667Q778R722S667T611U722V667W944X667Y667Z611';
const LOWER = 'a556b556c500d556e556f278g556h556i222j222k500l222m833n556o556p556q556r333s500t278u556v500w722x500y500z500';
for (const table of [UPPER, LOWER]) for (const [, c, w] of table.matchAll(/([A-Za-z])(\d+)/g)) AFM[c] = Number(w);
for (const d of '0123456789') AFM[d] = 556;

const SAFETY = 1.06; // a medida real pode ser um pouco maior que a da tabela
function charWidth(ch) {
  if (AFM[ch] !== undefined) return AFM[ch];
  const base = ch.normalize('NFD').replace(/[̀-ͯ]/g, '');
  if (base.length === 1 && AFM[base] !== undefined) return AFM[base];
  return 650;
}
const textWidth = (s, size) => ([...s].reduce((sum, ch) => sum + charWidth(ch), 0) * size * SAFETY) / 1000;
const LINE_HEIGHT = 1.15; // fontFamily 2 (Helvetica) no Excalidraw

function wrap(str, maxW, size) {
  const out = [];
  for (const para of str.split('\n')) {
    const lead = /^(• |\d+\. |- )/.exec(para);
    const indent = lead ? ' '.repeat(Math.round(textWidth(lead[0], size) / textWidth(' ', size))) : '';
    let cur = '';
    for (const word of para.split(' ')) {
      const cand = cur ? `${cur} ${word}` : word;
      if (!cur || textWidth(cand, size) <= maxW) cur = cand;
      else {
        out.push(cur);
        cur = indent + word;
      }
    }
    out.push(cur);
  }
  return out;
}

// ─── Cores (paleta do Excalidraw) ─────────────────────────────────────────────
const T = {
  dev: { s: '#1971c2', b: '#e7f5ff', r: '#f5faff' },
  gh: { s: '#6741d9', b: '#f3f0ff', r: '#faf9ff' },
  prod: { s: '#2f9e44', b: '#ebfbee', r: '#f6fdf7' },
  db: { s: '#0c8599', b: '#e3fafc', r: '#f4fdfe' },
  ops: { s: '#e8590c', b: '#fff4e6', r: '#fffaf4' },
  sec: { s: '#c92a2a', b: '#fff5f5', r: '#fffafa' },
  web: { s: '#c2255c', b: '#fff0f6', r: '#fff8fb' },
  api: { s: '#3b5bdb', b: '#edf2ff', r: '#f7f9ff' },
  neutral: { s: '#495057', b: '#f1f3f5', r: '#fafafa' },
  dark: { s: '#343a40', b: '#f1f3f5', r: '#fbfbfb' },
  note: { s: '#f08c00', b: '#fff3bf' },
};
const INK = '#1e1e1e';
const MUTED = '#495057';

// ─── Elementos ────────────────────────────────────────────────────────────────
const els = []; // itens ou placeholders (arrays) preenchidos depois, para a ordem de desenho
const B = {}; // geometria de tudo que pode receber seta: { x, y, w, h, kind }
const arrows = [];
const trackers = [];
let seq = 1;

function base(type, id, x, y, w, h, o = {}) {
  seq += 1;
  return {
    id,
    type,
    x: round(x),
    y: round(y),
    width: round(w),
    height: round(h),
    angle: 0,
    strokeColor: o.stroke ?? INK,
    backgroundColor: o.bg ?? 'transparent',
    fillStyle: 'solid',
    strokeWidth: o.sw ?? 2,
    strokeStyle: o.style ?? 'solid',
    roughness: o.rough ?? 0,
    opacity: 100,
    groupIds: o.groupIds ?? [],
    frameId: null,
    roundness: o.round === false ? null : { type: 3 },
    seed: seq * 7919,
    version: 1,
    versionNonce: seq * 104729,
    isDeleted: false,
    boundElements: [],
    updated: 1765238400000,
    link: null,
    locked: o.locked ?? false,
  };
}
const round = (n) => Math.round(n * 100) / 100;

function track(x, y, w, h) {
  for (const t of trackers) {
    t.maxX = Math.max(t.maxX, x + w);
    t.maxY = Math.max(t.maxY, y + h);
  }
}

/** Texto livre já quebrado em linhas. Retorna o elemento (com width/height). */
function text(id, x, y, str, o = {}) {
  const size = o.size ?? 16;
  const lines = o.maxW ? wrap(str, o.maxW, size) : str.split('\n');
  const content = lines.join('\n');
  const w = Math.max(...lines.map((l) => textWidth(l, size)));
  const h = lines.length * size * LINE_HEIGHT;
  const el = {
    ...base('text', id, x, y, w, h, { stroke: o.color ?? INK, groupIds: o.groupIds, locked: o.locked, round: false }),
    text: content,
    originalText: content,
    fontSize: size,
    fontFamily: 2,
    textAlign: o.align ?? 'left',
    verticalAlign: 'top',
    containerId: null,
    autoResize: true,
    lineHeight: LINE_HEIGHT,
  };
  if (o.align === 'center') el.x = round(x - w / 2);
  return el;
}

function rect(id, x, y, w, h, o = {}) {
  return base('rectangle', id, x, y, w, h, o);
}

/**
 * Caixa com título, etiqueta opcional no canto e corpo.
 * status: ok (existe na main) | pr (em PR aberto) | plan (planejado) | note (porquê)
 */
function box(id, x, y, w, o) {
  const th = T[o.theme ?? 'neutral'];
  const st = o.status ?? 'ok';
  const g = `g_${id}`;
  const pad = 16;
  let stroke = th.s;
  let bg = th.b;
  let style = 'solid';
  let sw = 2;
  if (st === 'pr') style = 'dashed';
  if (st === 'plan') {
    style = 'dotted';
    bg = '#ffffff';
  }
  if (st === 'note') {
    stroke = T.note.s;
    bg = T.note.b;
    sw = 1;
  }
  const titleSize = o.titleSize ?? 20;
  const bodySize = o.bodySize ?? 16;
  const parts = [];
  let tagW = 0;
  if (o.tag) {
    const tagEl = text(`${id}_tag`, 0, y + 17, o.tag, { size: 14, color: st === 'note' ? '#e67700' : stroke, groupIds: [g] });
    tagW = tagEl.width;
    tagEl.x = round(x + w - pad - tagW);
    parts.push(tagEl);
  }
  let cy = y + 14;
  if (o.title) {
    const titleColor = st === 'note' ? '#7a4a00' : o.titleColor ?? th.s;
    const t = text(`${id}_title`, x + pad, cy, o.title, {
      size: titleSize,
      color: titleColor,
      maxW: w - 2 * pad - (tagW ? tagW + 14 : 0),
      groupIds: [g],
    });
    parts.push(t);
    cy += t.height + 8;
  }
  if (o.body) {
    const body = Array.isArray(o.body) ? o.body.join('\n') : o.body;
    const t = text(`${id}_body`, x + pad, cy, body, { size: bodySize, color: o.bodyColor ?? INK, maxW: w - 2 * pad, groupIds: [g] });
    parts.push(t);
    cy += t.height;
  }
  const h = Math.max(o.minH ?? 0, cy + 16 - y);
  const r = rect(id, x, y, w, h, { stroke, bg, style, sw, groupIds: [g], rough: st === 'note' ? 1 : 0 });
  els.push(r, ...parts);
  B[id] = { x, y, w, h, kind: 'box', el: r };
  track(x, y, w, h);
  return B[id];
}

/** Moldura com título que agrupa caixas (ex.: o compose, o Render, o Neon). */
function enclosure(id, x, y, w, o, build) {
  const th = T[o.theme ?? 'neutral'];
  const st = o.status ?? 'ok';
  const ph = [];
  els.push(ph);
  const title = text(`${id}_title`, x + 24, y + 18, o.title, { size: 24, color: th.s, maxW: w - 48 - (o.tag ? 200 : 0) });
  const parts = [title];
  if (o.tag) {
    const tag = text(`${id}_tag`, 0, y + 22, o.tag, { size: 14, color: th.s });
    tag.x = round(x + w - 24 - tag.width);
    parts.push(tag);
  }
  let cy = y + 18 + title.height + 8;
  if (o.subtitle) {
    const sub = text(`${id}_sub`, x + 24, cy, o.subtitle, { size: 16, color: MUTED, maxW: w - 48 });
    parts.push(sub);
    cy += sub.height;
  }
  const tracker = { maxX: x, maxY: cy };
  trackers.push(tracker);
  build(x + 24, cy + 20, w - 48);
  trackers.pop();
  if (tracker.maxX > x + w - 20) console.warn(`! ${id}: conteúdo passa da largura (${Math.round(tracker.maxX - x)} > ${w})`);
  const h = tracker.maxY + 24 - y;
  const style = st === 'pr' ? 'dashed' : st === 'plan' ? 'dotted' : 'solid';
  const r = rect(id, x, y, w, h, { stroke: th.s, bg: o.bg ?? '#ffffff', style, sw: 2 });
  ph.push(r, ...parts);
  B[id] = { x, y, w, h, kind: 'enclosure', el: r };
  track(x, y, w, h);
  return B[id];
}

/** Região numerada: faixa colorida com título, subtítulo e fundo levemente tingido. */
function region(id, x, y, w, o, build) {
  const th = T[o.theme];
  const ph = [];
  els.push(ph);
  const bandH = 88;
  const title = text(`${id}_title`, x + 36, y + 20, o.title, { size: 40, color: '#ffffff', locked: true });
  const sub = text(`${id}_sub`, x + 36, y + bandH + 22, o.subtitle, { size: 22, color: MUTED, maxW: w - 72, locked: true });
  const contentY = y + bandH + 22 + sub.height + (o.channel ?? 44);
  const tracker = { maxX: x, maxY: contentY };
  trackers.push(tracker);
  build(x + 40, contentY);
  trackers.pop();
  if (tracker.maxX > x + w - 30) console.warn(`! ${id}: conteúdo passa da largura (${Math.round(tracker.maxX - x)} > ${w})`);
  const h = Math.max(o.minH ?? 0, tracker.maxY + 50 - y);
  ph.push(
    rect(id, x, y, w, h, { stroke: th.s, bg: th.r, sw: 4, round: false, locked: true }),
    rect(`${id}_band`, x, y, w, bandH, { stroke: th.s, bg: th.s, sw: 4, round: false, locked: true }),
    title,
    sub,
  );
  B[id] = { x, y, w, h, kind: 'region' };
  track(x, y, w, h);
  return B[id];
}

// ─── Setas ────────────────────────────────────────────────────────────────────
const GAP = 8;
function anchor(id, side, t = 0.5) {
  const b = B[id];
  if (!b) throw new Error(`seta para caixa inexistente: ${id}`);
  if (side === 'l') return [b.x - GAP, b.y + t * b.h];
  if (side === 'r') return [b.x + b.w + GAP, b.y + t * b.h];
  if (side === 't') return [b.x + t * b.w, b.y - GAP];
  return [b.x + t * b.w, b.y + b.h + GAP];
}

/**
 * from/to: [id, lado (l|r|t|b), posição 0..1 ao longo do lado]
 * o.route: straight | hvh | vhv | hv | vh;  o.mx / o.my: coordenada do trecho do meio
 * o.status: ok | pr | plan (traço);  o.color
 */
function arrow(from, to, label, o = {}) {
  const [fid, fs, ft = 0.5] = from;
  const [tid, ts, tt = 0.5] = to;
  const p0 = anchor(fid, fs, ft);
  const p1 = anchor(tid, ts, tt);
  let pts;
  const route = o.route ?? 'straight';
  if (route === 'hvh') {
    const mx = o.mx ?? (p0[0] + p1[0]) / 2;
    pts = [p0, [mx, p0[1]], [mx, p1[1]], p1];
  } else if (route === 'vhv') {
    const my = o.my ?? (p0[1] + p1[1]) / 2;
    pts = [p0, [p0[0], my], [p1[0], my], p1];
  } else if (route === 'hv') pts = [p0, [p1[0], p0[1]], p1];
  else if (route === 'vh') pts = [p0, [p0[0], p1[1]], p1];
  else pts = [p0, ...(o.via ?? []), p1];
  arrows.push({ id: o.id ?? `a${arrows.length + 1}_${fid}_${tid}`, fid, tid, pts, label, o });
}

/** Liga a lateral de a à lateral de b numa reta horizontal, se as alturas se cruzam. */
function hlink(a, b, label, o = {}) {
  const A = B[a];
  const C = B[b];
  const ltr = A.x < C.x;
  const top = Math.max(A.y, C.y);
  const bottom = Math.min(A.y + A.h, C.y + C.h);
  const [sa, sb] = ltr ? ['r', 'l'] : ['l', 'r'];
  if (bottom - top > 20) {
    const y = o.y ?? (top + bottom) / 2;
    arrow([a, sa, (y - A.y) / A.h], [b, sb, (y - C.y) / C.h], label, o);
  } else arrow([a, sa, o.ft ?? 0.5], [b, sb, o.tt ?? 0.5], label, { route: 'hvh', ...o });
}

/** Liga a base de a ao topo de b (ou o contrário) numa reta vertical, se as larguras se cruzam. */
function vlink(a, b, label, o = {}) {
  const A = B[a];
  const C = B[b];
  const down = A.y < C.y;
  const left = Math.max(A.x, C.x);
  const right = Math.min(A.x + A.w, C.x + C.w);
  const [sa, sb] = down ? ['b', 't'] : ['t', 'b'];
  if (right - left > 20) {
    const x = o.x ?? (left + right) / 2;
    arrow([a, sa, (x - A.x) / A.w], [b, sb, (x - C.x) / C.w], label, o);
  } else arrow([a, sa, o.ft ?? 0.5], [b, sb, o.tt ?? 0.5], label, { route: 'vhv', ...o });
}

function buildArrow(a) {
  const { id, pts, label, o } = a;
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  const w = Math.max(...xs) - minX;
  const h = Math.max(...ys) - minY;
  const style = o.status === 'pr' ? 'dashed' : o.status === 'plan' ? 'dotted' : 'solid';
  const el = {
    ...base('arrow', id, pts[0][0], pts[0][1], w, h, { stroke: o.color ?? MUTED, style, sw: 2, round: false }),
    points: pts.map((p) => [round(p[0] - pts[0][0]), round(p[1] - pts[0][1])]),
    lastCommittedPoint: null,
    startBinding: o.free ? null : { elementId: a.fid, focus: 0, gap: GAP },
    endBinding: o.free ? null : { elementId: a.tid, focus: 0, gap: GAP },
    startArrowhead: o.both ? 'arrow' : null,
    endArrowhead: 'arrow',
    elbowed: false,
  };
  const out = [el];
  if (!o.free) {
    B[a.fid].el?.boundElements.push({ type: 'arrow', id });
    B[a.tid].el?.boundElements.push({ type: 'arrow', id });
  }
  if (label) {
    // Mesma regra do Excalidraw: rótulo no ponto do meio (nº ímpar de pontos)
    // ou no meio do segmento central (nº par); largura máx. = 70% da seta ou 11 × fonte.
    const size = 16;
    const maxW = Math.max(0.7 * w, 11 * size) - 6;
    const lines = wrap(label, maxW, size);
    const content = lines.join('\n');
    const tw = Math.max(...lines.map((l) => textWidth(l, size)));
    const th = lines.length * size * LINE_HEIGHT;
    let c;
    if (pts.length % 2 === 1) c = pts[Math.floor(pts.length / 2)];
    else {
      const i = pts.length / 2 - 1;
      c = [(pts[i][0] + pts[i + 1][0]) / 2, (pts[i][1] + pts[i + 1][1]) / 2];
    }
    const t = {
      ...base('text', `${id}_label`, c[0] - tw / 2, c[1] - th / 2, tw, th, { stroke: o.labelColor ?? INK, round: false }),
      text: content,
      originalText: content,
      fontSize: size,
      fontFamily: 2,
      textAlign: 'center',
      verticalAlign: 'middle',
      containerId: id,
      autoResize: true,
      lineHeight: LINE_HEIGHT,
    };
    el.boundElements.push({ type: 'text', id: t.id });
    out.push(t);
    a.labelBox = { x: t.x, y: t.y, w: tw, h: th };
  }
  return out;
}

// ─── Layout: colunas ──────────────────────────────────────────────────────────
const GAP_Y = 36;
/** Empilha caixas numa coluna. items: [id, opções] ou { gap } para espaço extra. */
function stack(x, y, w, items, gap = GAP_Y) {
  let cy = y;
  for (const it of items) {
    if (!Array.isArray(it)) {
      cy += it.gap ?? 0;
      continue;
    }
    const [id, o] = it;
    const b = box(id, x, o.alignTo ? Math.max(cy, B[o.alignTo].y + (o.dy ?? 0)) : cy, o.w ?? w, o);
    cy = b.y + b.h + gap;
  }
  return cy - gap;
}

// ═════════════════════════════════════════════════════════════════════════════
//  CONTEÚDO
// ═════════════════════════════════════════════════════════════════════════════
const FULL_W = 5560;

// ─── Cabeçalho ────────────────────────────────────────────────────────────────
els.push(text('h_title', 0, 0, 'Finance · arquitetura e infraestrutura de ponta a ponta', { size: 72, color: INK }));
const hSub = text(
  'h_sub',
  0,
  110,
  'App pessoal de finanças usado como laboratório de deploy antes de um SaaS. Meta: custo R$ 0 e nenhum cartão de crédito cadastrado (ADR 0016). Retrato de 2026-12-09: Fases 0 e 1 prontas, Fases 2 e 4 em PRs abertos, Fases 3 e 5 a 9 planejadas: produção ainda não está no ar.',
  { size: 26, color: MUTED, maxW: 3300 },
);
els.push(hSub);
const hY = 110 + hSub.height + 50;
box('h_read', 0, hY, 1600, {
  theme: 'dark',
  title: 'Como ler (10 minutos)',
  titleSize: 26,
  bodySize: 20,
  body: [
    '1. Comece pela Visão de 30 segundos e pela tabela de serviços, logo abaixo.',
    '2. Veja na linha das fases o que já existe e o que vem depois.',
    '3. Dê zoom numa região numerada (1 a 5) quando quiser o detalhe de uma parte.',
    '4. O texto em cima de cada seta diz o que passa por ela: protocolo, dado ou gatilho.',
    '5. Notas amarelas trazem o porquê e o número do ADR (docs/adr/NNNN-*.md).',
  ],
});
box('h_map', 1660, hY, 1640, {
  theme: 'dark',
  title: 'Mapa das regiões',
  titleSize: 26,
  bodySize: 20,
  body: [
    '• Topo: Visão de 30 segundos · Serviços e planos · Fases do roadmap',
    '• 1 Dev local (notebook, compose, sandbox, hooks) → 2 GitHub e CI/CD',
    '• 5 Por dentro do container (Angular → Spring → Postgres) · 3 Produção (Render + Neon) · 4 Operação (monitores e backup)',
    '• Base: fluxos de ponta a ponta (uma mudança, uma requisição, um dia, quando dá errado)',
  ],
});

// Legenda
enclosure('legend', 3700, 0, FULL_W - 3700, { theme: 'dark', title: 'Legenda' }, (x, y, w) => {
  const cw = (w - 40) / 2;
  let ly = stack(x, y, cw, [
    ['lg_ok', { theme: 'neutral', title: 'Existe na main', body: 'Traço contínuo e fundo colorido: já está no código.' }],
    ['lg_pr', { theme: 'neutral', status: 'pr', title: 'Em PR aberto', tag: 'PR #NN', body: 'Tracejado: pronto, aguardando merge (Fases 2 e 4).' }],
  ], 20);
  stack(x + cw + 40, y, cw, [
    ['lg_plan', { theme: 'neutral', status: 'plan', title: 'Planejado', tag: 'Fase N', body: 'Pontilhado e fundo branco: fase futura ou ADR proposto.' }],
    ['lg_note', { status: 'note', title: 'Por quê?', tag: 'ADR NNNN', body: 'Nota amarela: o motivo da decisão e onde ler mais.' }],
  ], 20);
  ly = Math.max(ly, B.lg_note.y + B.lg_note.h) + 30;
  const sw = [
    ['dev', 'Dev local'], ['gh', 'GitHub e CI/CD'], ['prod', 'Render (produção)'], ['db', 'Banco (Neon, Postgres)'],
    ['ops', 'Operação e monitores'], ['sec', 'Segredos e chaves'], ['web', 'Angular (frontend)'], ['api', 'Spring (backend)'],
  ];
  sw.forEach(([k, label], i) => {
    const sx = x + (i % 4) * (w / 4);
    const sy = ly + Math.floor(i / 4) * 44;
    els.push(rect(`lg_sw_${k}`, sx, sy, 36, 26, { stroke: T[k].s, bg: T[k].b, sw: 2 }));
    els.push(text(`lg_swt_${k}`, sx + 46, sy + 3, label, { size: 16, color: INK }));
    track(sx, sy, 200, 26);
  });
  const ay = ly + 2 * 44 + 20;
  B.lg_a1 = { x, y: ay, w: 1, h: 1 };
  B.lg_a2 = { x: x + 300, y: ay, w: 1, h: 1 };
  arrow(['lg_a1', 'r'], ['lg_a2', 'l'], 'o que passa', { free: true, id: 'lg_arrow1' });
  B.lg_a3 = { x: x + 420, y: ay, w: 1, h: 1 };
  B.lg_a4 = { x: x + 720, y: ay, w: 1, h: 1 };
  arrow(['lg_a3', 'r'], ['lg_a4', 'l'], 'fluxo em PR', { free: true, status: 'pr', id: 'lg_arrow2' });
  B.lg_a5 = { x: x + 840, y: ay, w: 1, h: 1 };
  B.lg_a6 = { x: x + 1140, y: ay, w: 1, h: 1 };
  arrow(['lg_a5', 'r'], ['lg_a6', 'l'], 'fluxo planejado', { free: true, status: 'plan', id: 'lg_arrow3' });
  track(x, ay, 1200, 30);
});

const headerBottom = Math.max(B.h_read.y + B.h_read.h, B.h_map.y + B.h_map.h, B.legend.y + B.legend.h);

// ─── Visão de 30 segundos ─────────────────────────────────────────────────────
const yA = headerBottom + 160;
const OV_W = 3500;
region('r0', 0, yA, OV_W, {
  theme: 'dark',
  title: 'Visão de 30 segundos',
  subtitle: 'O código nasce no notebook, vira imagem testada no GitHub e roda num container no Render; o Neon guarda os dados; monitores e backup vigiam de fora. Tudo em produção fica na Virgínia (EUA), app e banco juntos.',
}, (x, y) => {
  const W = 400;
  const col = [x, x + 640, x + 1280, x + 1920, x + 2720];
  const big = { titleSize: 24, bodySize: 18 };
  box('ov_browser', col[3], y, 560, { ...big, theme: 'neutral', title: 'Navegador', body: 'Você, do Brasil, por HTTPS. Login com Google a partir da Fase 3.' });
  box('ov_google', col[4], y, W, { ...big, theme: 'neutral', status: 'plan', title: 'Google OAuth', tag: 'Fase 3', body: 'Login OIDC. Projeto GCP sem faturamento.' });
  const r1 = Math.max(B.ov_browser.y + B.ov_browser.h, B.ov_google.y + B.ov_google.h) + 140;
  box('ov_dev', col[0], r1, W, { ...big, theme: 'dev', title: 'Seu notebook', tag: 'Região 1', body: 'Código, docker compose, sandbox com dados fictícios, hooks do Git.' });
  box('ov_gh', col[1], r1, W, { ...big, theme: 'gh', title: 'GitHub', tag: 'Região 2', body: 'Repo público, PR + CI, release-please, segredos do pipeline.' });
  box('ov_ghcr', col[2], r1, W, { ...big, theme: 'gh', status: 'plan', title: 'GHCR', tag: 'Fases 5–6', body: 'Registro da imagem única (Spring + Angular). Tags por SHA e versão.' });
  box('ov_render', col[3], r1, 560, { ...big, theme: 'prod', status: 'plan', title: 'Render Free · Virgínia', tag: 'Região 3', body: '1 container sempre acordado: serve o Angular em / e a API em /api. 512 MB, 0,1 CPU.' });
  box('ov_neon', col[4], r1, W, { ...big, theme: 'db', status: 'plan', title: 'Neon Postgres', tag: 'Região 3', body: 'us-east-1. Banco só de produção. Dorme após 5 min sem consultas.' });
  const r2 = Math.max(...['ov_dev', 'ov_gh', 'ov_ghcr', 'ov_render', 'ov_neon'].map((k) => B[k].y + B[k].h)) + 150;
  box('ov_mon', col[3], r2, 560, { ...big, theme: 'ops', status: 'plan', title: 'Monitores', tag: 'Região 4', body: 'UptimeRobot (keep-alive e queda), Healthchecks.io (rotina que não rodou), Sentry (erros).' });
  box('ov_mail', col[2], r2, W, { ...big, theme: 'neutral', status: 'plan', title: 'Seu e-mail', body: 'Recebe os alertas: app fora do ar, rotina ou backup que não rodou, erro novo.' });
  const r3 = Math.max(B.ov_mon.y + B.ov_mon.h, B.ov_mail.y + B.ov_mail.h) + 110;
  box('ov_backup', col[2], r3, W, { ...big, theme: 'ops', status: 'plan', title: 'Backup diário', tag: 'Região 4', body: 'GitHub Actions: pg_dump só leitura, cifrado com age.' });
  box('ov_b2', x + 3020, r3, 380, { ...big, theme: 'ops', status: 'plan', title: 'Backblaze B2', tag: 'Região 4', body: 'Bucket privado, cerca de 30 cópias diárias.' });

  hlink('ov_dev', 'ov_gh', 'git push · PR');
  hlink('ov_gh', 'ov_ghcr', 'release: imagem testada', { status: 'plan' });
  hlink('ov_ghcr', 'ov_render', 'deploy hook com a tag', { status: 'plan' });
  hlink('ov_render', 'ov_neon', 'JDBC/TLS', { status: 'plan' });
  vlink('ov_browser', 'ov_render', 'HTTPS');
  hlink('ov_browser', 'ov_google', 'login', { status: 'plan' });
  arrow(['ov_mon', 't', 0.3], ['ov_render', 'b', 0.3], 'liveness a cada 5 min', { status: 'plan' });
  arrow(['ov_render', 'b', 0.72], ['ov_mon', 't', 0.72], 'erros e pings', { status: 'plan' });
  hlink('ov_mon', 'ov_mail', 'alertas', { status: 'plan' });
  arrow(['ov_gh', 'b', 0.5], ['ov_backup', 'l', 0.5], 'cron diário', { route: 'vh', status: 'plan' });
  arrow(['ov_backup', 'r', 0.3], ['ov_neon', 'b', 0.5], 'pg_dump', { route: 'hv', status: 'plan' });
  hlink('ov_backup', 'ov_b2', 'dump cifrado', { status: 'plan', y: B.ov_backup.y + 0.75 * Math.min(B.ov_backup.h, B.ov_b2.h) });
});

// ─── Serviços e planos ────────────────────────────────────────────────────────
region('rcat', OV_W + 140, yA, FULL_W - OV_W - 140, {
  theme: 'dark',
  title: 'Serviços e planos (custo zero)',
  subtitle: 'Cada função tem um provedor com plano gratuito que funciona sem cartão. Os limites de cada cota viram regra de configuração.',
}, (x, y) => {
  box('cat_rule', x, y, 1840, {
    theme: 'sec',
    title: 'Regra do ADR 0016: nenhum serviço com cartão de crédito',
    body: 'Se um cadastro pedir cartão, parar e reavaliar. Pior caso de um erro = serviço suspenso até o mês virar, nunca uma fatura. Gastar até R$ 20/mês, no futuro, só com ADR novo.',
  });
  const cols = [
    [0, 250],
    [270, 400],
    [690, 860],
    [1570, 250],
  ];
  const rows = [
    ['Serviço', 'Para quê', 'Plano e o limite que importa', 'ADR · quando'],
    ['GitHub', 'Código, PR, CI/CD, Environments, imagens (GHCR)', 'Free. Repo público: proteção da main, Environments, CodeQL e Actions ilimitado', '0014 · existe', 'ok'],
    ['Render', 'Rodar o container', 'Free: 512 MB, 0,1 CPU, 750 h/mês por workspace, hiberna após 15 min, sem região no Brasil', '0017 · Fase 5', 'plan'],
    ['Neon', 'Postgres de produção', 'Free: 100 CU-h/mês por projeto; suspende após 5 min sem atividade', '0018 · Fase 5', 'plan'],
    ['GHCR', 'Imagens do container', 'Pacote público não cobra armazenamento', '0020 · Fases 5–6', 'plan'],
    ['Google OAuth', 'Login (OIDC)', 'Projeto GCP sem conta de faturamento; tela de consentimento em modo Testing', '0008 · Fase 3', 'plan'],
    ['UptimeRobot', 'Keep-alive e queda', 'Free, intervalo de 5 min', '0023 · Fases 7–8', 'plan'],
    ['Healthchecks.io', 'Rotina ou backup que não rodou', 'Hobbyist (gratuito)', '0023 · Fase 8', 'plan'],
    ['Sentry', 'Erros do back e do front', 'Developer (gratuito)', '0023 · Fase 8', 'plan'],
    ['Backblaze B2', 'Backup cifrado', '10 GB grátis; saída até 3× o armazenado por mês', '0024 · Fase 8', 'plan'],
  ];
  let ry = B.cat_rule.y + B.cat_rule.h + 24;
  rows.forEach((row, i) => {
    const head = i === 0;
    const st = row[4] ?? 'ok';
    const g = `g_cat${i}`;
    const cells = row.slice(0, 4).map((c, j) =>
      text(`cat${i}_${j}`, x + 16 + cols[j][0], ry + 12, c, { size: head ? 18 : 17, color: head ? MUTED : j === 0 ? INK : INK, maxW: cols[j][1] - 10, groupIds: [g] }),
    );
    const h = Math.max(...cells.map((c) => c.height)) + 24;
    const r = rect(`cat${i}`, x, ry, 1840, h, {
      stroke: head ? T.dark.s : T.dark.s,
      bg: head ? '#e9ecef' : st === 'plan' ? '#ffffff' : '#f1f3f5',
      style: st === 'plan' ? 'dotted' : 'solid',
      sw: head ? 2 : 1,
      groupIds: [g],
      round: false,
    });
    els.push(r, ...cells);
    track(x, ry, 1840, h);
    ry += h + 6;
  });
  box('cat_note', x, ry + 18, 1840, {
    status: 'note',
    title: 'Planos gratuitos mudam sem aviso',
    tag: 'ADR 0016',
    body: 'Conferir o limite na fonte oficial antes de criar cada recurso e reconferir uma vez por ano. Com receita, o primeiro gasto que vale a pena é máquina sem hibernação e banco sem suspensão.',
  });
});

// ─── Fases ────────────────────────────────────────────────────────────────────
const yF = Math.max(B.r0.y + B.r0.h, B.rcat.y + B.rcat.h) + 160;
region('rphase', 0, yF, FULL_W, {
  theme: 'dark',
  title: 'Fases até produção (docs/roadmap.md)',
  subtitle: '✅ feita · 🔄 em andamento (PRs abertos) · ⬜ não iniciada. A Fase 4 (CI) corre em paralelo às Fases 2 e 3; cada PR de etapa marca a sua linha no roadmap.',
}, (x, y) => {
  const phases = [
    ['0 · Preparação ✅', 'ok', 'ADRs e pré-requisitos; varredura do histórico; repo público a partir de uma foto limpa.'],
    ['1 · Base do repositório ✅', 'ok', 'Formatadores, lint, lefthook, testes de integração, sandbox em 1 comando, smoke com Playwright.'],
    ['2 · App pronto p/ produção 🔄', 'pr', 'Perfil prod e logs JSON (#33), fuso e Clock (#39), UNIQUE da recorrência (#41), imagem única e JVM (#42). Faltam: Hikari minimumIdle=0 e limpeza diária de sessão.'],
    ['3 · Autenticação ⬜', 'plan', 'Login Google (OIDC) no padrão BFF, sessão no Postgres, CSRF, allowlist do dono.'],
    ['4 · CI 🔄', 'pr', 'Workflow de PR (#34), CodeQL e Trivy (#35), Dependabot (#36), checks obrigatórios (#37), release-please com GitHub App (#38).'],
    ['5 · Infraestrutura ⬜', 'plan', 'Contas Render, Neon e GHCR, criadas pelo dono com guia passo a passo.'],
    ['6 · CD e releases ⬜', 'plan', 'Deploy automático a partir da release, com smoke na imagem final e aprovação manual.'],
    ['7 · Go-live ⬜', 'plan', 'Primeiro deploy em produção; migração dos dados reais (só com OK do dono).'],
    ['8 · Operação ⬜', 'plan', 'Sentry, UptimeRobot, Healthchecks.io, backup no B2 com teste de restauração.'],
    ['9 · Playbook SaaS ⬜', 'plan', 'Roteiro para repetir tudo isso num SaaS de verdade.'],
  ];
  const w = (FULL_W - 80 - 9 * 44) / 10;
  phases.forEach(([title, st, body], i) => {
    box(`ph${i}`, x + i * (w + 44), y, w, { theme: 'dark', status: st, title, body, titleSize: 19, minH: 250 });
  });
  for (let i = 0; i < 9; i += 1) hlink(`ph${i}`, `ph${i + 1}`, '', {});
});

// ─── Região 1: dev local ─────────────────────────────────────────────────────
const yB = B.rphase.y + B.rphase.h + 200;
const R1_W = 2540;
region('r1', 0, yB, R1_W, {
  theme: 'dev',
  title: '1 · Dev local: seu notebook',
  subtitle: 'Onde o código nasce e é testado. Dois ambientes isolados no Docker: o de desenvolvimento (com os seus dados reais) e o sandbox (com dados fictícios). Fases 0 e 1: tudo aqui já existe.',
  channel: 110,
}, (x, y) => {
  stack(x, y, 460, [
    ['d_laptop', {
      theme: 'dev', title: 'Notebook (Windows 11)',
      body: ['• Git e GitHub CLI', '• Java 21 (Temurin) e Maven 3.9', '• Node 20 → subir para 24 (.nvmrc chega na Fase 4)', '• Docker Desktop: compose, Testcontainers e gitleaks', '• age: instalar na Fase 8 (backup)'],
    }],
    ['d_hooks', {
      theme: 'dev', title: 'Hooks do Git · lefthook', tag: 'ADR 0015',
      body: ['pre-commit, em paralelo, só no que está em stage:', '• Prettier e ESLint (frontend)', '• Spotless, palantir-java-format (backend)', '• gitleaks (segredos)', 'commit-msg: commitlint (Conventional Commits).', 'LEFTHOOK=0 pula tudo; o CI repete.'],
    }],
    ['d_tests', {
      theme: 'dev', title: 'Testes locais',
      body: ['• mvn test: unitários (JUnit 5, Mockito)', '• mvn verify: Spotless + *IT com Postgres real (Testcontainers)', '• npm test: Vitest nos cálculos de frontend/src/app/data', '• npm run e2e: smoke Playwright no sandbox', '• npm run verify: tudo, menos o E2E'],
    }],
    ['d_0027', {
      theme: 'dev', status: 'plan', title: 'Ambiente local fechado', tag: 'ADR 0027 proposto',
      body: ['• Portas do compose só em 127.0.0.1 (hoje: todas as interfaces, com dados reais e sem login)', '• Hook de segredos falha fechado: sem gitleaks nem Docker, ou com erro do gitleaks (ex.: em worktree), o commit é bloqueado'],
    }],
  ]);
  enclosure('d_compose', x + 640, y, 540, {
    theme: 'dev',
    title: 'docker compose · projeto finance',
    subtitle: 'Ambiente de dev, com os seus dados reais.',
  }, (ex, ey, ew) => {
    stack(ex, ey, ew, [
      ['d_web', { theme: 'web', title: 'web · nginx + Angular', body: 'localhost:4200. Serve o build do Angular e repassa /api/ para api:8080.' }],
      ['d_api', { theme: 'api', title: 'api · Spring Boot', body: 'localhost:8080/api. Imagem de backend/Dockerfile, perfil padrão.' }],
      ['d_pg', { theme: 'db', title: 'postgres:17-alpine', body: 'localhost:5432. Volume postgres-data; usuário e senha do .env (padrão de dev).' }],
    ], 70);
  });
  box('d_pr42', x + 640, B.d_compose.y + B.d_compose.h + 36, 540, {
    theme: 'dev', status: 'pr', title: 'Imagem única no compose', tag: 'PR #42',
    body: 'api e web viram um serviço só, com o Dockerfile da raiz: o Spring serve o Angular, o nginx sai. A mesma imagem roda no sandbox, no CI e em produção.',
  });
  stack(x + 1340, y, 460, [
    ['d_n1', { status: 'note', title: 'Por que sandbox, e não staging?', tag: 'ADR 0019', body: 'No Render Free as 750 h são do workspace, e a produção sempre acordada usa até 744 h. O "staging" vira: sandbox local + smoke da imagem final no CI.' }],
    ['d_n2', { status: 'note', title: 'Dados reais nunca saem do dev', tag: 'ADR 0014', body: 'Sandbox, CI e E2E usam seed fictício. O repositório é público: fixtures sem valores reais.' }],
  ]);
  box('d_hot', x + 1340, Math.max(B.d_pg.y - 40, B.d_n2.y + B.d_n2.h + 36), 460, {
    theme: 'dev', title: 'Modo hot reload', tag: 'start-dev.ps1',
    body: ['• docker compose up postgres', '• mvn spring-boot:run → :8080/api', '• ng serve → :4200, chama a API em localhost:8080', 'Mesmo banco do compose (dados reais).'],
  });
  enclosure('d_sandbox', x + 1960, y, 500, {
    theme: 'dev',
    title: 'Sandbox · npm run sandbox',
    subtitle: 'Projeto Docker finance-sandbox: volume e portas próprios. sandbox:down apaga o banco.',
  }, (ex, ey, ew) => {
    stack(ex, ey, ew, [
      ['d_sbx', { theme: 'dev', title: 'Mesmo compose, isolado', body: 'web :14200 · api :18080 · postgres :55432. Variáveis do .env.example (fictícias), nunca do seu .env.' }],
      ['d_seed', { theme: 'dev', title: 'scripts/seed-dev.mjs', body: 'Popula com dados fictícios via REST, para o backend gerar parcelas e agregados. Idempotente.' }],
      ['d_pw', { theme: 'dev', title: 'Playwright · frontend/e2e', body: 'Abre as 6 telas no Chromium; falha com erro de JavaScript ou chamada /api sem resposta.' }],
    ], 70);
  });

  hlink('d_laptop', 'd_compose', 'docker compose up', { y: B.d_compose.y + 60 });
  vlink('d_web', 'd_api', 'HTTP /api (proxy)');
  vlink('d_api', 'd_pg', 'JDBC :5432');
  hlink('d_hot', 'd_pg', 'JDBC :5432');
  vlink('d_seed', 'd_sbx', 'REST: POST /api/*');
  arrow(['d_pw', 'r', 0.5], ['d_sbx', 'r', 0.5], 'HTTP :14200', { route: 'hvh', mx: B.d_sandbox.x + B.d_sandbox.w + 40 });
});

// ─── Região 2: GitHub e CI/CD ────────────────────────────────────────────────
const R2_X = R1_W + 160;
region('r2', R2_X, yB, FULL_W - R2_X, {
  theme: 'gh',
  title: '2 · GitHub: repositório e CI/CD',
  subtitle: 'Como uma mudança vira uma versão e uma imagem pronta para produção. PR → checks → main → release-please → release → imagem testada → GHCR → deploy hook.',
  channel: 110,
}, (x, y) => {
  const W = 480;
  const c = [x, x + 710, x + 1420, x + 2130];
  stack(c[0], y, W, [
    ['g_repo', {
      theme: 'gh', title: 'Repositório público', tag: 'ADR 0013 · 0014',
      body: ['• Começa de uma foto limpa (dez/2026); o histórico antigo fica num repo privado e arquivado', '• main protegida: só entra por PR, merge por squash', '• Título do PR = Conventional Commit = linha do changelog'],
    }],
    ['g_rules', {
      theme: 'gh', status: 'pr', title: 'Ruleset da main', tag: 'PR #37',
      body: 'Checks obrigatórios: backend, frontend, gitleaks e commitlint. O check é o nome do job: renomear um job sem mudar o ruleset trava todos os merges.',
    }],
    ['g_n_hyg', { status: 'note', title: 'Higiene das Actions', tag: 'docs/ci.md', body: 'Ações fixadas por SHA (tag é mutável), permissões mínimas por job, persist-credentials: false e o título do PR nunca interpolado direto num run:.' }],
    ['g_n_planb', { status: 'note', title: 'Plano B', tag: 'ADR 0026', body: 'Se o Render Free não aceitar imagem pronta, ele faz o build do Dockerfile pela tag. Aí um smoke test só de leitura roda no serviço publicado (liveness, readiness, página, versão); falhou, rollback.' }],
  ], 60);
  stack(c[1], y, W, [
    ['g_ci', { theme: 'gh', status: 'pr', title: 'Workflow CI', tag: 'PR #34', body: ['Em todo PR e push na main:', '• backend: mvn verify (Java 21, Testcontainers)', '• frontend: format, lint, Vitest, build', '• gitleaks: no histórico inteiro'] }],
    ['g_lint', { theme: 'gh', status: 'pr', title: 'commitlint', tag: 'PR #34', body: 'Título do PR e commits. Roda também quando o título é editado.' }],
    ['g_sec', { theme: 'gh', status: 'pr', title: 'Segurança', tag: 'PR #35', body: '• CodeQL (Java e TypeScript)\n• Trivy (vulnerabilidades e configuração)' }],
    ['g_dep', { theme: 'gh', status: 'pr', title: 'Dependabot agrupado', tag: 'PR #36', body: 'Atualizações em grupos, com SHA e versão juntos. Depois: fechar os PRs soltos do Dependabot.' }],
    ['g_e2e', { theme: 'gh', status: 'pr', title: 'e2e (opcional)', tag: 'PR #34', body: 'Rótulo e2e no PR: sobe o sandbox e roda o Playwright. Na Fase 6 roda na imagem do GHCR e pode virar obrigatório.' }],
  ]);
  stack(c[2], y, W, [
    ['g_rp', { theme: 'gh', title: 'release-please', tag: 'ADR 0013', body: ['A cada push na main, lê os commits e abre ou atualiza o PR de release (CHANGELOG + versão SemVer).', 'Merge do PR de release → tag vX.Y.Z + GitHub Release.'] }],
    ['g_app', { theme: 'gh', status: 'pr', title: 'Token de um GitHub App', tag: 'PR #38', body: 'Token de 1 h, só neste repo, gerado a cada execução. A chave fica no environment release, que só a main usa.' }],
    ['g_n_app', { status: 'note', title: 'Por que GitHub App?', tag: 'ADR 0020', body: 'O que o GITHUB_TOKEN cria não dispara outros workflows: o PR de release ficaria sem CI (e preso nos checks) e a release não dispararia o deploy. PAT age como você e vale meses.' }],
    ['g_n_hook', { status: 'note', title: 'Deploy hook, e não API key', tag: 'ADR 0020', body: 'O hook só dispara deploy; a API key do Render abriria a conta inteira. É credencial de longa duração: vazou, gera outro hook e troca o secret.' }],
    ['g_n_img', { status: 'note', title: 'Por que promover a imagem?', tag: 'ADR 0019 · 0020', body: 'Vai para produção exatamente a imagem que passou no smoke test; só a configuração muda (12-factor). Build pelo Render ficaria fora do CI que roda os testes.' }],
  ], 70);
  stack(c[3], y, W, [
    ['g_envs', {
      theme: 'sec', title: 'GitHub Environments', tag: 'ADR 0021',
      body: ['Segredos do pipeline, cada um num cofre:', '• release: client ID e chave do App (PR #38)', '• production: URL do deploy hook; aprovação manual (Fase 6)', '• backup: URL do role finance_backup, chave do B2, chave pública age (Fase 8)'],
    }],
    ['g_rel', {
      theme: 'gh', status: 'plan', title: 'Workflow de release → deploy', tag: 'Fase 6',
      body: ['1. Build da imagem única (Dockerfile da raiz)', '2. Sobe com seed fictício, limitada a 0,1 CPU e 512 MB, e roda o smoke E2E', '3. Push no GHCR (packages: write só neste job)', '4. Pausa: aprovação manual no environment production', '5. Chama o deploy hook do Render com a tag'],
    }],
    ['g_ghcr', { theme: 'gh', status: 'plan', title: 'GHCR · ghcr.io/<dono>/finance', tag: 'Fases 5–6', body: ['• Imagem pública e sem segredos: a configuração vem do ambiente', '• Tags imutáveis: SHA do commit e vX.Y.Z', '• Limpeza: sem tag SemVer e com mais de 90 dias'] }],
  ], 90);

  hlink('g_repo', 'g_ci', 'pull_request');
  arrow(['g_ci', 'l', 0.85], ['g_rules', 'r', 0.3], 'status checks', { status: 'pr' });
  arrow(['g_repo', 't', 0.7], ['g_rp', 't', 0.5], 'push na main (merge por squash)', { route: 'vhv', my: y - 40 });
  vlink('g_app', 'g_rp', 'token', { status: 'pr' });
  hlink('g_rp', 'g_rel', 'release criada (com o token do App)', { status: 'plan' });
  vlink('g_envs', 'g_rel', 'secrets do production', { status: 'plan' });
  vlink('g_rel', 'g_ghcr', 'docker push :sha e :vX.Y.Z', { status: 'plan' });
});

// Do notebook para o GitHub
arrow(['d_laptop', 't', 0.5], ['g_repo', 't', 0.3], 'git push da branch → abre o PR', { route: 'vhv', my: B.d_laptop.y - 70, color: T.dev.s });

// ─── Linha C: região 5 (por dentro do container), 3 (produção) e 4 (operação) ─
const yC = Math.max(B.r1.y + B.r1.h, B.r2.y + B.r2.h) + 220;
const R5_W = 1460;
region('r5', 0, yC, R5_W, {
  theme: 'api',
  title: '5 · Por dentro do container',
  subtitle: 'O que roda dentro da imagem única da Região 3, de cima (o que você vê) para baixo (onde o dado fica). O mesmo código roda no dev, no sandbox e em produção.',
  channel: 50,
}, (x, y) => {
  const W = 640;
  stack(x, y, W, [
    ['l_ng', { theme: 'web', title: 'Angular 21 · SPA', tag: 'frontend/src/app', body: ['Componentes standalone e signals. Rotas carregadas sob demanda: Visão (/), Lançamentos, Orçamento, Cartões, Dívidas e Acerto.', 'Em produção o próprio Spring serve os arquivos (PR #42); no compose de dev, o nginx.'] }],
    ['l_state', { theme: 'web', title: 'Estado e cálculos no navegador', body: 'finance-store.service guarda o estado das telas; data/ tem funções puras testadas com Vitest: projeções 30/60/90 dias, linha do tempo, orçamento, salário.' }],
    ['l_http', { theme: 'web', title: 'Clientes HTTP · services/api/', body: 'Um serviço por recurso: transactions, cards, debts, recurring, budget-plans, categories, settlements, cash-balance, salary.' }],
    { gap: 40 },
    ['l_secu', { theme: 'api', status: 'plan', title: 'Spring Security', tag: 'Fase 3 · ADR 0008', body: 'oauth2Login com Google; sessão no Postgres (Spring Session JDBC, limpeza 1×/dia); CSRF com cookie XSRF-TOKEN; só a conta do dono, as outras recebem 403.' }],
    ['l_ctrl', { theme: 'api', title: 'Controllers REST · context-path /api', body: 'Transaction, Card, Debt, RecurringTransaction, BudgetPlan, Category, Settlement, CashBalance e SalaryProfile. DTOs em */dto; erros pelo ApiExceptionHandler.' }],
    ['l_svc', { theme: 'api', title: 'Serviços de domínio', body: 'CardBillingService (ciclo e fatura), CardPaymentService, SettlementService (acerto do mês), PayrollDebtService (consignado), RecurringMaterializationService (recorrências).' }],
    ['l_repo', { theme: 'api', title: 'Repositórios · Spring Data JPA (Hibernate)', body: 'ddl-auto=validate: quem manda no schema é o Flyway; open-in-view=false. transactions é o livro-caixa: cartões, dívidas e acerto geram lançamentos nele.' }],
    ['l_pool', { theme: 'api', status: 'plan', title: 'Pool JDBC · HikariCP', tag: 'Fase 2 · ADR 0018', body: 'Hoje com o padrão. Em produção: minimumIdle=0, idleTimeout ~60 s e poucas conexões, para o Neon poder dormir.' }],
    ['l_pg', { theme: 'db', title: 'PostgreSQL 17 (dev) · Neon (produção)', body: 'transactions, recurring_transactions, cards, card_installments, card_paid_invoices, debts, debt_installments, categories, budget_plans (+ receitas, fixos, categorias, metas), settlements, settlement_items, cash_balance_reference, salary_profile e flyway_schema_history.' }],
  ], 64);
  const c2 = x + W + 200;
  const W2 = 540;
  stack(c2, y, W2, [
    ['l_n2', { status: 'note', title: 'Mesma imagem em todo lugar', tag: 'ADR 0019', body: 'Sandbox, CI e produção rodam a mesma imagem; só mudam as variáveis de ambiente (perfil prod, URL do banco).' }],
    ['l_n_origin', { status: 'note', title: 'Por que o Spring serve o Angular?', tag: 'ADR 0017', body: 'Uma URL só: a API fica na mesma origem que as telas, sem CORS, e o cookie de sessão do login (Fase 3) funciona sem configuração extra.' }],
    ['l_n_calc', { status: 'note', title: 'Cálculo no navegador', body: 'Saldos e projeções são recalculados no Angular a partir dos dados da API: menos idas e voltas até a Virgínia (~120 ms cada).' }],
    ['l_act', { theme: 'api', title: 'Actuator', alignTo: 'l_ctrl', dy: -40, body: ['• /api/actuator/health/liveness: não consulta o banco (UptimeRobot e Render)', '• /readiness: inclui o banco (smoke test)', '• Expostos só health e info; nunca env nem configprops'] }],
    ['l_jobs', {
      theme: 'api', title: 'Rotinas diárias', tag: 'ADR 0022', alignTo: 'l_svc', dy: 10,
      body: ['@Scheduled no próprio app:', '• 00:05 recorrências: gera lançamentos de hoje até +90 dias', '• 00:10 consignado: baixa das parcelas vencidas', 'Também rodam na subida (ApplicationReadyEvent): se o app estava fora no horário, recupera. Ping no Healthchecks ao fim (Fase 8).'],
    }],
    ['l_clock', { theme: 'api', status: 'pr', title: 'Fuso e relógio injetado', tag: 'PR #39 · ADR 0009', body: '"Hoje" vem de um Clock em America/Sao_Paulo, também no cron. O Render roda em UTC: sem isso, entre 21h e meia-noite o "hoje" seria amanhã.' }],
    ['l_n3', { status: 'note', title: 'Mais de uma instância?', tag: 'ADR 0022', body: 'No SaaS, @Scheduled rodaria em todas as instâncias: usar lock distribuído (ShedLock) ou fila.' }],
    ['l_fly', { theme: 'db', title: 'Flyway · db/migration', alignTo: 'l_pg', dy: -60, body: 'V1 a V8 na main. Roda na subida, antes de o app atender. Única forma de mudar o schema.' }],
    ['l_v9', { theme: 'db', status: 'pr', title: 'V9: UNIQUE (recurring_id, date)', tag: 'PR #41', body: 'Deduplica e impede lançamento repetido se a rotina rodar duas vezes. Será reescrita pelo ADR 0025.' }],
    ['l_0025', { theme: 'db', status: 'plan', title: 'Recorrência por competência', tag: 'ADR 0025 proposto', body: 'Identidade = (regra, mês). Mover vira exceção; excluir vira skipped (fora dos totais, restaurável); materialized_through recupera paradas de mais de 90 dias.' }],
    ['l_n1', { status: 'note', title: 'Expand/contract', tag: 'ADR 0026', body: 'Migration compatível com a versão anterior por pelo menos 1 release: primeiro acrescenta, depois aperta. Ex.: a V5 tornou debts.original_amount obrigatório.' }],
  ], 70);

  vlink('l_ng', 'l_state', 'signals');
  vlink('l_state', 'l_http', 'chamadas');
  vlink('l_http', 'l_secu', 'HTTP JSON /api/* · mesma origem, sem CORS');
  vlink('l_secu', 'l_ctrl', 'requisição autenticada', { status: 'plan' });
  vlink('l_ctrl', 'l_svc', 'regras');
  vlink('l_svc', 'l_repo', 'entidades');
  vlink('l_repo', 'l_pool', 'SQL');
  vlink('l_pool', 'l_pg', 'JDBC (TLS em produção)');
  hlink('l_jobs', 'l_svc', 'chama todo dia');
  vlink('l_clock', 'l_jobs', 'fornece o "hoje"', { status: 'pr' });
  hlink('l_fly', 'l_pg', 'migra na subida');
  hlink('l_act', 'l_ctrl', 'mesma porta :8080');
});

const R3_X = R5_W + 160;
const R3_W = 2040;
region('r3', R3_X, yC, R3_W, {
  theme: 'prod',
  title: '3 · Produção: Render + Neon',
  subtitle: 'Um container sempre acordado no Render, falando com um Postgres serverless no Neon, os dois na Virgínia. Fases 5 a 7: ainda não existe, mas a imagem e o perfil prod já estão em PR.',
  channel: 50,
}, (x, y) => {
  stack(x, y, 460, [
    ['p_browser', { theme: 'neutral', title: 'Navegador (você, no Brasil)', body: 'HTTPS para <app>.onrender.com ou domínio próprio. ~120 ms por ida e volta até a Virgínia: as telas evitam requisições em cascata.' }],
    ['p_google', { theme: 'neutral', status: 'plan', title: 'Google OAuth', tag: 'Fase 3 · ADR 0008', body: 'Login OIDC no padrão BFF: o backend faz o fluxo e guarda os tokens; o navegador só recebe o cookie de sessão (HttpOnly, Secure, SameSite). Projeto GCP sem faturamento, tela em modo Testing.' }],
    ['p_n_render', { status: 'note', title: 'Por que Render?', tag: 'ADR 0016 · 0017', body: 'Roda container Docker de graça e sem cartão. O Cloud Run exigia pré-pagamento de ~R$ 170; Azure e AWS exigem cartão.' }],
    ['p_n_awake', { status: 'note', title: 'Sempre acordado', tag: 'ADR 0017 · 0019', body: 'O UptimeRobot chama o liveness a cada 5 min. 31 dias = 744 h, dentro das 750 h do workspace; por isso não cabe um 2º serviço Free (sem staging).' }],
    ['p_n_rb', { status: 'note', title: 'Rollback', tag: 'ADR 0019 · 0026', body: 'Painel do Render (deploy anterior) ou deploy hook com a tag anterior. O banco não volta junto: só é seguro com migrations expand/contract, ensaiadas num branch do Neon.' }],
    ['p_n_rot', { status: 'note', title: 'Trocar um segredo sem queda', tag: 'ADR 0021', body: 'Criar o novo (ex.: um 2º role no banco) → trocar no Environment Group → deploy (o restart não relê a configuração) → confirmar → só então revogar o antigo.' }],
 ], 70);
  const ex = x + 640;
  const EW = 1300;
  enclosure('p_render', ex, y, EW, {
    theme: 'prod', status: 'plan', tag: 'Fase 5 · ADR 0017',
    title: 'Render Free · Web Service · Virgínia (US East)',
    subtitle: '512 MB de RAM · 0,1 CPU · disco efêmero · hiberna após 15 min sem tráfego · 750 h/mês por workspace · pode reiniciar a qualquer hora',
  }, (ix, iy, iw) => {
    const IG = 200;
    box('p_edge', ix, iy, iw, { theme: 'prod', status: 'plan', title: 'Borda do Render', body: 'Termina o HTTPS (certificado grátis) e repassa ao container com X-Forwarded-Proto e Host. O health check do Render usa o liveness.' });
    const cw = (iw - IG) / 2;
    const r2y = B.p_edge.y + B.p_edge.h + 90;
    stack(ix, r2y, cw, [
      ['p_cont', { theme: 'prod', status: 'pr', title: 'Container único', tag: 'PR #42', body: ['eclipse-temurin:21-jre-alpine, usuário não root, TZ=America/Sao_Paulo.', 'JVM para 512 MB / 0,1 CPU: SerialGC, MaxRAMPercentage=60, Xss512k, só o compilador C1 e cache CDS.', 'Meta: subir em até 3 min e sem OutOfMemoryError.'] }],
      ['p_env', { theme: 'sec', status: 'plan', title: 'Environment Group finance-prod', tag: 'ADR 0021', body: ['• SPRING_PROFILES_ACTIVE=prod', '• SPRING_DATASOURCE_URL, USERNAME, PASSWORD', '• OAuth client ID e secret (Fase 3)', '• SENTRY_DSN e URL de ping do Healthchecks (Fase 8)', 'Só o dono vê (2FA). O app nunca loga variáveis.'] }],
    ], 70);
    box('p_spring', ix + cw + IG, r2y, cw, {
      theme: 'api', status: 'pr', title: 'Spring Boot 4 · perfil prod', tag: 'PR #33',
      body: ['• / → Angular (arquivos estáticos)', '• /api/* → controllers REST', '• /api/actuator/health/liveness (sem banco) e /readiness (com banco)', '• Logs JSON (ECS) no stdout', '• Flyway migra na subida; rotinas 00:05 e 00:10', 'Por dentro: Região 5.'],
    });
  });
  const ny = B.p_render.y + B.p_render.h + 130;
  enclosure('p_neon', ex, ny, EW, {
    theme: 'db', status: 'plan', tag: 'Fase 5 · ADR 0018',
    title: 'Neon Postgres Free · AWS us-east-1 (N. Virginia)',
    subtitle: 'Postgres serverless: o compute liga com a primeira consulta e desliga sozinho. Um projeto, um banco: o de produção.',
  }, (ix, iy, iw) => {
    const IG = 200;
    const cw = (iw - IG) / 2;
    stack(ix, iy, cw, [
      ['p_cu', { theme: 'db', status: 'plan', title: 'Compute', body: ['• Mínimo de 0,25 CU', '• Suspende após 5 min sem consultas; acorda em menos de 1 s', '• Cota: 100 CU-h por mês por projeto'] }],
      ['p_branch', { theme: 'db', status: 'plan', title: 'Branch efêmero', tag: 'ADR 0026', body: 'Cópia da produção criada antes de uma release que muda o schema: aplica as migrations novas, sobe a imagem anterior, grava e apaga um lançamento. Depois é apagado.' }],
    ], 70);
    stack(ix + cw + IG, iy, cw, [
      ['p_db', { theme: 'db', status: 'plan', title: 'Banco de produção', body: ['• Schema só pelo Flyway, na subida do app', '• TLS obrigatório (sslmode=require na URL)', '• Restauração a um ponto no tempo, com janela curta no Free'] }],
      ['p_roles', { theme: 'sec', status: 'plan', title: 'Roles', tag: 'ADR 0021', body: ['• Role do app: lê e escreve; a senha só existe no Render', '• finance_backup: só SELECT; usado pelo backup (Região 4)'] }],
    ], 70);
  });
  const n2y = B.p_neon.y + B.p_neon.h + 50;
  box('p_n_gold', ex, n2y, 760, {
    status: 'note', title: 'A regra de ouro da cota do Neon', tag: 'ADR 0018', titleSize: 24,
    body: ['O que mantém o Neon ligado é consulta periódica, não conexão ociosa. Ligado 24 h ≈ 186 CU-h, acima das 100 da cota. Por isso:', '• Hikari com minimumIdle=0 e idleTimeout ~60 s', '• liveness não toca no banco', '• nenhuma tarefa no banco mais de 1×/dia', '• limpeza do Spring Session 1×/dia (o padrão é a cada minuto)', 'Consumo alto? Procure atividade periódica e veja no painel se o compute chega a suspender.'],
  });
  box('p_n_va', ex + 800, n2y, EW - 800, { status: 'note', title: 'Por que o banco na Virgínia?', tag: 'ADR 0018', body: 'O app roda na Virgínia. Com o banco em São Paulo, cada consulta somaria ~120 ms; numa tela com várias consultas, pior que ter o app inteiro longe.' });

  hlink('p_browser', 'p_edge', 'HTTPS (TLS) · cookie de sessão');
  vlink('p_browser', 'p_google', 'login com Google (redirect)', { status: 'plan' });
  vlink('p_edge', 'p_spring', 'HTTP :8080 + X-Forwarded-*', { status: 'plan' });
  hlink('p_cont', 'p_spring', 'java -jar (PID 1)', { status: 'pr' });
  vlink('p_env', 'p_cont', 'variáveis de ambiente na subida', { status: 'plan' });
  vlink('p_spring', 'p_db', 'JDBC/TLS · pool Hikari de 0 a poucas conexões', { status: 'plan' });
  arrow(['p_db', 'b', 0.15], ['p_branch', 't', 0.5], 'branch a partir da produção', { route: 'vhv', status: 'plan' });
});

// Do GitHub (GHCR) para o Render
{
  const g = B.g_ghcr;
  const p0 = [g.x + g.w + GAP, g.y + g.h / 2];
  const mx = g.x + g.w + 70;
  const my = yC - 110;
  const tx = B.p_render.x + 0.8 * B.p_render.w;
  arrow(['g_ghcr', 'r', 0.5], ['p_render', 't', 0.8], 'deploy hook com a tag → o Render baixa a imagem do GHCR', {
    via: [[mx, p0[1]], [mx, my], [tx, my], [tx, (my + B.p_render.y) / 2]],
    status: 'plan',
    color: T.gh.s,
  });
}

const R4_X = R3_X + R3_W + 160;
region('r4', R4_X, yC, FULL_W - R4_X, {
  theme: 'ops',
  title: '4 · Operação: monitores e backup',
  subtitle: 'Quem vigia a produção de fora e onde fica a cópia dos dados. Fases 7 e 8: tudo planejado.',
  channel: 50,
}, (x, y) => {
  const W = 600;
  const c2 = x + W + 220;
  stack(x, y, W, [
    ['o_uptime', { theme: 'ops', status: 'plan', title: 'UptimeRobot (Free)', alignTo: 'p_spring', dy: -60, body: 'GET no liveness a cada 5 min. Dois papéis: mantém o container acordado e avisa por e-mail se ele cair.' }],
    ['o_hc', { theme: 'ops', status: 'plan', title: 'Healthchecks.io (Hobbyist)', body: 'Dead man\'s switch: as rotinas e o backup avisam quando terminam. Sem aviso no prazo → e-mail.' }],
    ['o_sentry', { theme: 'ops', status: 'plan', title: 'Sentry (Developer)', body: 'Erros do backend e do frontend. O beforeSend remove valores financeiros e dados pessoais.' }],
    ['o_logs', { theme: 'ops', status: 'pr', title: 'Logs no painel do Render', tag: 'PR #33', body: 'JSON (ECS), uma linha por evento, retenção curta. Nada de dado financeiro em log.' }],
    ['o_backup', {
      theme: 'ops', status: 'plan', title: 'Workflow de backup (cron diário)', tag: 'ADR 0024', alignTo: 'p_roles', dy: -30,
      body: ['GitHub Actions:', '1. pg_dump com o role finance_backup (só leitura, TLS)', '2. Cifra com age usando só a chave pública, ainda no runner', '3. Envia ao B2', '4. Avisa o Healthchecks.io'],
    }],
  ]);
  stack(c2, y, W, [
    ['o_mail', { theme: 'neutral', status: 'plan', title: 'E-mail do dono', alignTo: 'o_hc', body: 'Destino de todos os alertas.' }],
    ['o_b2', { theme: 'ops', status: 'plan', title: 'Backblaze B2 · bucket privado', alignTo: 'o_backup', body: '10 GB grátis. Chave do B2 restrita ao bucket (escrever e listar). Ciclo de vida: ~30 cópias diárias.' }],
    ['o_restore', { theme: 'ops', status: 'plan', title: 'Teste de restauração', tag: 'trimestral', body: 'B2 → age -d → pg_restore num banco descartável. Backup que nunca foi restaurado não conta.' }],
    ['o_key', { theme: 'sec', status: 'plan', title: 'Chave privada age', body: 'Só no gerenciador de senhas do dono, nunca no GitHub nem no Render. Perder a chave = perder todos os backups.' }],
  ], 70);
  const ny = Math.max(B.o_backup.y + B.o_backup.h, B.o_key.y + B.o_key.h) + 60;
  stack(x, ny, W * 2 + 220, [
    ['o_n_dms', { status: 'note', title: 'Por que um dead man\'s switch?', tag: 'ADR 0023 · 0024', body: 'Cobre a falha mais silenciosa: a rotina que simplesmente não roda. Também pega o GitHub desligando o cron de repo público após 60 dias sem commit.' }],
    ['o_n_b2', { status: 'note', title: 'Por que B2?', tag: 'ADR 0024', body: 'O R2 pode pedir forma de pagamento (fere o ADR 0016). Só o Neon = um fornecedor, ponto único de falha. Artifacts do Actions: 90 dias e visíveis num repo público.' }],
    ['o_n_down', { status: 'note', title: 'Se o UptimeRobot parar', tag: 'ADR 0023', body: 'O app volta a hibernar: fica lento (1 a 3 min na primeira visita), mas não perde dado.' }],
  ]);

  hlink('o_hc', 'o_mail', 'sem ping no prazo', { status: 'plan' });
  arrow(['o_uptime', 'r', 0.5], ['o_mail', 'l', 0.2], 'app caiu', { status: 'plan' });
  arrow(['o_sentry', 'r', 0.5], ['o_mail', 'l', 0.85], 'erro novo', { status: 'plan' });
  hlink('o_backup', 'o_b2', 'dump.age (cifrado)', { status: 'plan' });
  vlink('o_b2', 'o_restore', 'baixa o dump', { status: 'plan' });
  vlink('o_key', 'o_restore', 'decifra', { status: 'plan' });
});

// Entre produção e operação
arrow(['o_uptime', 'l', 0.5], ['p_spring', 'r', 0.2], 'GET no liveness a cada 5 min', { status: 'plan', color: T.ops.s });
arrow(['p_spring', 'r', 0.55], ['o_hc', 'l', 0.5], 'ping ao fim de cada rotina', { status: 'plan', color: T.ops.s });
arrow(['p_spring', 'r', 0.85], ['o_sentry', 'l', 0.5], 'exceções (HTTPS)', { status: 'plan', color: T.ops.s });
arrow(['p_spring', 'b', 0.85], ['o_logs', 'l', 0.5], 'stdout', { route: 'vh', status: 'pr', color: T.ops.s });
hlink('o_backup', 'p_neon', 'pg_dump (só leitura, TLS)', { status: 'plan', color: T.ops.s });

// ─── Fluxos de ponta a ponta ─────────────────────────────────────────────────
const yD = Math.max(B.r5.y + B.r5.h, B.r3.y + B.r3.h, B.r4.y + B.r4.h) + 220;
region('rflow', 0, yD, FULL_W, {
  theme: 'dark',
  title: 'Fluxos de ponta a ponta',
  subtitle: 'As mesmas peças, agora na ordem em que acontecem. Leia de cima para baixo.',
  channel: 50,
}, (x, y) => {
  const W = 1230;
  const G = 80;
  const chain = (prefix, cx, title, steps) => {
    const t = text(`${prefix}_h`, cx, y, title, { size: 28, color: T.dark.s, maxW: W });
    els.push(t);
    track(cx, y, W, t.height);
    let cy = y + t.height + 24;
    steps.forEach(([st, body, theme], i) => {
      const b = box(`${prefix}${i}`, cx, cy, W, { theme: theme ?? 'dark', status: st, body: `${i + 1}. ${body}`, bodySize: 20 });
      cy = b.y + b.h + 44;
      if (i > 0) vlink(`${prefix}${i - 1}`, `${prefix}${i}`, '', {});
    });
  };
  chain('f1', x, 'Uma mudança, do commit à produção', [
    ['ok', 'Commit na branch: os hooks rodam (Prettier, ESLint, Spotless, gitleaks, commitlint).', 'dev'],
    ['ok', 'git push e PR com título Conventional (feat:, fix:, chore:…).', 'gh'],
    ['pr', 'CI no PR: backend, frontend, gitleaks e commitlint; checks verdes obrigatórios.', 'gh'],
    ['ok', 'Merge por squash na main: o título do PR vira o commit.', 'gh'],
    ['ok', 'release-please abre ou atualiza o PR de release (versão + CHANGELOG).', 'gh'],
    ['ok', 'Merge do PR de release → tag vX.Y.Z e GitHub Release.', 'gh'],
    ['plan', 'Workflow de release: build da imagem única e smoke E2E com seed fictício, em 0,1 CPU e 512 MB.', 'gh'],
    ['plan', 'Push no GHCR com as tags do SHA e da versão.', 'gh'],
    ['plan', 'Aprovação manual no environment production.', 'sec'],
    ['plan', 'Deploy hook com a tag: o Render baixa a imagem e troca o container.', 'prod'],
    ['plan', 'Spring sobe: Flyway migra (só expand), rotinas recuperam, liveness responde.', 'prod'],
    ['plan', 'Deu errado? Rollback no painel do Render ou hook com a tag anterior.', 'prod'],
  ]);
  chain('f2', x + W + G, 'Uma requisição, do clique ao banco', [
    ['ok', 'Você abre uma tela (ex.: Lançamentos); o Angular pede os dados a /api.', 'web'],
    ['plan', 'HTTPS até o Render, na Virgínia (~120 ms ida e volta).', 'prod'],
    ['plan', 'A borda do Render termina o TLS e repassa ao container na porta 8080.', 'prod'],
    ['plan', 'Spring Security confere o cookie de sessão e o token CSRF (Fase 3).', 'api'],
    ['ok', 'Controller → serviço de domínio → repositório JPA.', 'api'],
    ['plan', 'O Hikari abre (ou reaproveita) uma conexão TLS com o Neon.', 'db'],
    ['plan', 'Se o Neon dormia (5 min sem consultas), o compute acorda em menos de 1 s.', 'db'],
    ['ok', 'O JSON volta e o Angular recalcula saldos e projeções no navegador.', 'web'],
    ['plan', '60 s sem uso: o pool esvazia. Mais 5 min: o Neon dorme de novo.', 'db'],
  ]);
  chain('f3', x + 2 * (W + G), 'Um dia em produção (horário de Brasília)', [
    ['plan', 'A cada 5 min: o UptimeRobot chama o liveness (sem banco). O container não hiberna.', 'ops'],
    ['ok', '00:05: rotina de recorrências gera os lançamentos até +90 dias.', 'api'],
    ['ok', '00:10: baixa das parcelas de consignado vencidas.', 'api'],
    ['plan', 'Ao fim de cada rotina: ping no Healthchecks.io.', 'ops'],
    ['plan', 'Madrugada: o backup roda no GitHub Actions (o cron do Actions é em UTC): pg_dump → age → B2 → ping.', 'ops'],
    ['plan', 'Durante o dia: você usa o app; o Neon acorda e dorme conforme o uso.', 'db'],
    ['plan', 'Faltou um ping no prazo? O Healthchecks manda e-mail.', 'ops'],
    ['ok', 'O Render reiniciou o container? Na subida as rotinas rodam de novo, sem duplicar.', 'api'],
  ]);
  // Quando algo dá errado: problema → ação
  const cx = x + 3 * (W + G);
  const t = text('f4_h', cx, y, 'Quando algo dá errado', { size: 28, color: T.dark.s });
  els.push(t);
  let cy = y + t.height + 24;
  const PW = 400;
  const AW = W - PW - 100;
  const problems = [
    ['App fora do ar', 'E-mail do UptimeRobot → logs JSON no painel do Render e erros no Sentry.'],
    ['Rotina não rodou', 'E-mail do Healthchecks → reiniciar ou fazer deploy: a subida recupera a rotina.'],
    ['Deploy ruim', 'Rollback no Render ou hook com a tag anterior; seguro graças ao expand/contract.'],
    ['Cota do Neon subindo', 'Achar a atividade periódica (keepalive do Hikari, @Scheduled, health que toca no banco).'],
    ['Segredo vazou', 'Gerar o novo, deploy, confirmar e só então revogar o antigo. Deploy hook: gerar outro no Render.'],
    ['Dado perdido ou corrompido', 'Restauração a um ponto no tempo do Neon (janela curta) ou o backup do B2 + chave age.'],
    ['Provedor pediu cartão ou mudou o plano', 'Parar e reabrir a decisão (ADRs 0016 e 0017).'],
  ];
  problems.forEach(([p, a], i) => {
    const pb = box(`f4p${i}`, cx, cy, PW, { theme: 'sec', status: 'plan', title: p, titleSize: 20 });
    const ab = box(`f4a${i}`, cx + PW + 100, cy, AW, { theme: 'neutral', status: 'plan', body: a, bodySize: 20 });
    const h = Math.max(pb.h, ab.h);
    pb.h = h;
    ab.h = h;
    pb.el.height = h;
    ab.el.height = h;
    hlink(`f4p${i}`, `f4a${i}`, '');
    cy += h + 30;
  });
});

// ═════════════════════════════════════════════════════════════════════════════
//  Montagem, validação e escrita
// ═════════════════════════════════════════════════════════════════════════════
const arrowEls = arrows.flatMap(buildArrow);
const elements = [...els.flat(), ...arrowEls];

// 1) ids únicos
const ids = new Set();
for (const e of elements) {
  if (ids.has(e.id)) throw new Error(`id repetido: ${e.id}`);
  ids.add(e.id);
}

// 2) caixas não se sobrepõem; setas não atravessam caixas; rótulos não cobrem caixas
const problems = [];
const leaves = Object.entries(B).filter(([, b]) => b.kind === 'box');
const inter = (a, b, pad = 0) => a.x < b.x + b.w - pad && b.x < a.x + a.w - pad && a.y < b.y + b.h - pad && b.y < a.y + a.h - pad;
for (let i = 0; i < leaves.length; i += 1)
  for (let j = i + 1; j < leaves.length; j += 1)
    if (inter(leaves[i][1], leaves[j][1], 1)) problems.push(`caixas sobrepostas: ${leaves[i][0]} × ${leaves[j][0]}`);

function segHitsBox(p, q, b) {
  // amostragem simples ao longo do segmento
  const n = Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / 4);
  for (let k = 0; k <= n; k += 1) {
    const x = p[0] + ((q[0] - p[0]) * k) / n;
    const y = p[1] + ((q[1] - p[1]) * k) / n;
    if (x > b.x + 2 && x < b.x + b.w - 2 && y > b.y + 2 && y < b.y + b.h - 2) return true;
  }
  return false;
}
for (const a of arrows) {
  for (const [name, b] of leaves) {
    if (name === a.fid || name === a.tid) continue;
    for (let k = 0; k < a.pts.length - 1; k += 1)
      if (segHitsBox(a.pts[k], a.pts[k + 1], b)) {
        problems.push(`seta ${a.id} atravessa ${name}`);
        break;
      }
    if (a.labelBox && inter(a.labelBox, b, 0)) problems.push(`rótulo de ${a.id} cobre ${name}`);
  }
}
const labeled = arrows.filter((a) => a.labelBox);
for (let i = 0; i < labeled.length; i += 1)
  for (let j = i + 1; j < labeled.length; j += 1)
    if (inter(labeled[i].labelBox, labeled[j].labelBox)) problems.push(`rótulos sobrepostos: ${labeled[i].id} × ${labeled[j].id}`);
// rótulo mais largo que a seta que o carrega (fica feio e cobre as pontas)
for (const a of labeled) {
  const segLen = Math.max(...a.pts.slice(1).map((p, k) => Math.hypot(p[0] - a.pts[k][0], p[1] - a.pts[k][1])));
  if (segLen < 40) problems.push(`seta ${a.id} curta demais para rótulo (${Math.round(segLen)} px)`);
}

for (const p of problems) console.warn(`! ${p}`);

const doc = {
  type: 'excalidraw',
  version: 2,
  source: 'https://excalidraw.com',
  elements,
  appState: { viewBackgroundColor: '#ffffff', gridSize: 20, gridStep: 5 },
  files: {},
};
const json = `${JSON.stringify(doc, null, 2)}\n`;
JSON.parse(json);
const minX = Math.min(...elements.filter((e) => e.type !== 'arrow').map((e) => e.x));
const maxX = Math.max(...elements.filter((e) => e.type !== 'arrow').map((e) => e.x + e.width));
const maxY = Math.max(...elements.filter((e) => e.type !== 'arrow').map((e) => e.y + e.height));
console.log(`${elements.length} elementos, ${arrows.length} setas, tela ${Math.round(maxX - minX)} × ${Math.round(maxY)} px, ${problems.length} avisos`);
if (!CHECK_ONLY) {
  writeFileSync(OUT, json);
  console.log(`escrito: ${OUT}`);
}
if (problems.length && CHECK_ONLY) process.exit(1);

// 칠판 롤링페이퍼. 쪽지 목록을 2048x768 캔버스에 그리고, 같은 캔버스를 3D 칠판과 편집 창이 함께 쓴다.
import { BOARD, CHALK, NOTE_SIZES, LIMITS } from './shared.js';

const CHALK_FONT = 'Gaegu, "Malgun Gothic", sans-serif';
const BG = '#2e5a48';

export class Board {
  constructor(onChange) {
    this.notes = new Map(); // id → { id, body, by, mine, bb(그려진 영역) }
    this.canvas = document.createElement('canvas');
    this.canvas.width = BOARD.W;
    this.canvas.height = BOARD.H;
    this.onChange = onChange;
    this.loadedText = '';
    this.render();
  }

  set(list) {
    this.notes.clear();
    for (const n of list) this.notes.set(n.id, n);
    this.render();
  }

  add(note) { this.notes.set(note.id, note); this.render(); }
  remove(id) { if (this.notes.delete(id)) this.render(); }
  clear() { this.notes.clear(); this.render(); }

  render() {
    const ctx = this.canvas.getContext('2d');
    drawBackground(ctx);
    let text = '';
    for (const n of this.notes.values()) {
      drawNote(ctx, n);
      if (n.body.k === 't') text += n.body.text + (n.by || '');
    }
    this.onChange?.();
    // 손글씨 글꼴은 글자 묶음별로 나뉘어 있어서, 필요한 묶음을 받은 뒤 한 번 더 그린다.
    if (text && text !== this.loadedText && document.fonts?.load) {
      this.loadedText = text;
      document.fonts.load(`40px Gaegu`, text).then(() => this.render(), () => {});
    }
  }

  /** 좌표에 있는 쪽지 중 맨 위 것. filter로 지울 수 있는 것만 고른다. */
  hit(x, y, filter = () => true) {
    const list = [...this.notes.values()].reverse();
    return list.find((n) => n.bb && filter(n) && x >= n.bb.x0 && x <= n.bb.x1 && y >= n.bb.y0 && y <= n.bb.y1) ?? null;
  }

  /** 나무 테두리와 아래 글귀를 붙인 저장용 그림 */
  exportCanvas(caption) {
    const pad = 36;
    const foot = 64;
    const out = document.createElement('canvas');
    out.width = BOARD.W + pad * 2;
    out.height = BOARD.H + pad * 2 + foot;
    const ctx = out.getContext('2d');
    ctx.fillStyle = '#8a6238';
    ctx.fillRect(0, 0, out.width, out.height - foot);
    ctx.drawImage(this.canvas, pad, pad);
    ctx.fillStyle = '#f7f2e8';
    ctx.fillRect(0, out.height - foot, out.width, foot);
    ctx.fillStyle = '#22302b';
    ctx.font = `36px ${CHALK_FONT}`;
    ctx.textBaseline = 'middle';
    ctx.fillText(caption.left, pad, out.height - foot / 2 + 2);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#55635d';
    ctx.fillText(caption.right, out.width - pad, out.height - foot / 2 + 2);
    return out;
  }
}

function drawBackground(ctx) {
  ctx.globalAlpha = 1;
  ctx.fillStyle = BG;
  ctx.fillRect(0, 0, BOARD.W, BOARD.H);
  // 분필 지운 자국. 매번 같은 자리에 그려지도록 난수 대신 고정된 수열을 쓴다.
  ctx.lineCap = 'round';
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let i = 0; i < 26; i++) {
    ctx.strokeStyle = `rgba(255,255,255,${0.012 + rnd() * 0.02})`;
    ctx.lineWidth = 40 + rnd() * 70;
    const x = rnd() * BOARD.W;
    const y = rnd() * BOARD.H;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + 200 + rnd() * 400, y + (rnd() - 0.5) * 60);
    ctx.stroke();
  }
}

export function drawStrokes(ctx, strokes, palette) {
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const s of strokes) {
    ctx.strokeStyle = palette[s.c] || palette[0];
    ctx.lineWidth = s.w;
    ctx.beginPath();
    ctx.moveTo(s.p[0], s.p[1]);
    if (s.p.length === 2) ctx.lineTo(s.p[0] + 0.1, s.p[1]);
    for (let i = 2; i < s.p.length; i += 2) ctx.lineTo(s.p[i], s.p[i + 1]);
    ctx.stroke();
  }
}

function drawNote(ctx, n) {
  const b = n.body;
  ctx.globalAlpha = 0.94;
  if (b.k === 'd') {
    drawStrokes(ctx, b.strokes, CHALK);
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const s of b.strokes) for (let i = 0; i < s.p.length; i += 2) {
      x0 = Math.min(x0, s.p[i] - s.w); x1 = Math.max(x1, s.p[i] + s.w);
      y0 = Math.min(y0, s.p[i + 1] - s.w); y1 = Math.max(y1, s.p[i + 1] + s.w);
    }
    n.bb = { x0, y0, x1, y1 };
  } else {
    const size = NOTE_SIZES[b.s] ?? NOTE_SIZES[1];
    ctx.font = `${size}px ${CHALK_FONT}`;
    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';
    // 너무 길면 두 줄 이상으로 나눈다
    const maxW = 960;
    const lines = [''];
    for (const ch of Array.from(b.text)) {
      const cur = lines[lines.length - 1];
      if (cur && ctx.measureText(cur + ch).width > maxW) lines.push(ch.trim());
      else lines[lines.length - 1] = cur + ch;
    }
    const sign = b.sign && n.by ? `- ${n.by}` : '';
    const signSize = Math.round(size * 0.6);
    let w = Math.max(...lines.map((l) => ctx.measureText(l).width));
    if (sign) { ctx.font = `${signSize}px ${CHALK_FONT}`; w = Math.max(w, ctx.measureText(sign).width); }
    const h = lines.length * size * 1.15 + (sign ? signSize * 1.3 : 0);
    const x = Math.max(12, Math.min(b.x, BOARD.W - w - 12));
    const y = Math.max(8, Math.min(b.y, BOARD.H - h - 8));
    ctx.fillStyle = CHALK[b.c] || CHALK[0];
    ctx.font = `${size}px ${CHALK_FONT}`;
    lines.forEach((l, i) => ctx.fillText(l, x, y + i * size * 1.15));
    if (sign) {
      ctx.globalAlpha = 0.75;
      ctx.font = `${signSize}px ${CHALK_FONT}`;
      ctx.fillText(sign, x + 4, y + lines.length * size * 1.15);
    }
    n.bb = { x0: x - 8, y0: y - 6, x1: x + w + 8, y1: y + h + 6 };
  }
  ctx.globalAlpha = 1;
}

/** 칠판 편집 창. 글쓰기, 그리기, 지우기. */
export class BoardEditor {
  /**
   * @param board Board
   * @param api { send(note), del(id), isHost(), toast(msg) }
   */
  constructor(board, api) {
    this.board = board;
    this.api = api;
    this.tool = 'text';
    this.color = 0;
    this.size = 1;
    this.pending = [];   // 아직 올리지 않은 획
    this.stroke = null;
    this.points = 0;
    const $ = (id) => document.getElementById(id);
    this.el = {
      dialog: $('board-dialog'), canvas: $('board-canvas'), wrap: $('board-wrap'), hint: $('board-hint'),
      form: $('board-text-form'), input: $('board-text'), sign: $('board-sign'), chalks: $('board-chalks'),
      drawActions: $('board-draw-actions'),
    };
    this.ctx = this.el.canvas.getContext('2d');
    this.textAt = null;

    CHALK.forEach((c, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'swatch';
      b.style.background = c;
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-label', ['흰색', '노란색', '분홍색', '하늘색', '연두색'][i] + ' 분필');
      b.setAttribute('aria-checked', String(i === 0));
      b.addEventListener('click', () => {
        this.color = i;
        [...this.el.chalks.children].forEach((x, k) => x.setAttribute('aria-checked', String(k === i)));
      });
      this.el.chalks.append(b);
    });
    this.el.dialog.querySelectorAll('[data-tool]').forEach((b) => b.addEventListener('click', () => this.setTool(b.dataset.tool)));
    this.el.dialog.querySelectorAll('[data-size]').forEach((b) => b.addEventListener('click', () => {
      this.size = Number(b.dataset.size);
      this.el.dialog.querySelectorAll('[data-size]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    }));

    const c = this.el.canvas;
    c.addEventListener('pointerdown', (e) => this.down(e));
    c.addEventListener('pointermove', (e) => this.move(e));
    c.addEventListener('pointerup', (e) => this.up(e));
    c.addEventListener('pointercancel', (e) => this.up(e));
    this.el.form.addEventListener('submit', (e) => { e.preventDefault(); this.submitText(); });
    this.el.input.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); this.hideText(); } });
    $('board-draw-commit').addEventListener('click', () => this.commitDrawing());
    $('board-draw-undo').addEventListener('click', () => { this.pending.pop(); this.recount(); this.paint(); });
    this.el.dialog.addEventListener('close', () => { this.hideText(); });
    this.setTool('text');
  }

  open() {
    this.paint();
    if (!this.el.dialog.open) this.el.dialog.showModal();
  }

  setTool(tool) {
    this.tool = tool;
    this.hideText();
    this.el.dialog.querySelectorAll('[data-tool]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.tool === tool)));
    this.el.canvas.className = tool === 'text' ? '' : tool;
    this.el.drawActions.hidden = tool !== 'draw';
    this.el.hint.textContent = {
      text: '칠판에서 글을 남길 자리를 누르세요.',
      draw: '칠판에 그린 뒤 그림 올리기를 누르면 모두에게 보여요.',
      erase: this.api.isHost() ? '지울 글이나 그림을 누르세요. 방장은 모두 지울 수 있어요.' : '내가 남긴 글이나 그림을 누르면 지워져요.',
    }[tool];
    this.paint();
  }

  /** 화면 좌표를 칠판 좌표로 */
  pos(e) {
    const r = this.el.canvas.getBoundingClientRect();
    return {
      x: Math.round(Math.max(0, Math.min(BOARD.W, ((e.clientX - r.left) / r.width) * BOARD.W))),
      y: Math.round(Math.max(0, Math.min(BOARD.H, ((e.clientY - r.top) / r.height) * BOARD.H))),
    };
  }

  canErase = (n) => n.mine || this.api.isHost();

  paint() {
    const ctx = this.ctx;
    ctx.globalAlpha = 1;
    ctx.drawImage(this.board.canvas, 0, 0);
    if (this.pending.length || this.stroke) {
      ctx.globalAlpha = 0.94;
      drawStrokes(ctx, this.stroke ? [...this.pending, this.stroke] : this.pending, CHALK);
      ctx.globalAlpha = 1;
    }
    if (this.tool === 'erase') {
      ctx.setLineDash([14, 10]);
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(255,255,255,0.75)';
      for (const n of this.board.notes.values()) {
        if (n.bb && this.canErase(n)) ctx.strokeRect(n.bb.x0, n.bb.y0, n.bb.x1 - n.bb.x0, n.bb.y1 - n.bb.y0);
      }
      ctx.setLineDash([]);
    }
  }

  recount() {
    this.points = this.pending.reduce((n, s) => n + s.p.length / 2, 0);
  }

  down(e) {
    const p = this.pos(e);
    if (this.tool === 'text') {
      this.textAt = p;
      const r = this.el.wrap.getBoundingClientRect();
      const c = this.el.canvas.getBoundingClientRect();
      const left = Math.min(Math.max(0, e.clientX - r.left), r.width - 368);
      const top = Math.min(e.clientY - c.top + 12, c.height - 72);
      this.el.form.style.left = `${Math.max(0, left)}px`;
      this.el.form.style.top = `${Math.max(0, top)}px`;
      this.el.form.hidden = false;
      e.preventDefault();
      this.el.input.focus();
    } else if (this.tool === 'erase') {
      const n = this.board.hit(p.x, p.y, this.canErase);
      if (n) this.api.del(n.id);
      else this.api.toast('여기에는 지울 수 있는 것이 없어요.');
    } else {
      if (this.points >= LIMITS.NOTE_POINTS) return this.api.toast('그림이 가득 찼어요. 먼저 그림 올리기를 눌러 주세요.');
      this.el.canvas.setPointerCapture(e.pointerId);
      this.stroke = { c: this.color, w: [5, 9, 16][this.size], p: [p.x, p.y] };
      this.points++;
      this.paint();
    }
  }

  move(e) {
    if (!this.stroke) return;
    const p = this.pos(e);
    const s = this.stroke.p;
    const dx = p.x - s[s.length - 2];
    const dy = p.y - s[s.length - 1];
    if (dx * dx + dy * dy < 16 || this.points >= LIMITS.NOTE_POINTS) return;
    s.push(p.x, p.y);
    this.points++;
    this.paint();
  }

  up() {
    if (!this.stroke) return;
    this.pending.push(this.stroke);
    this.stroke = null;
    this.paint();
  }

  commitDrawing() {
    if (!this.pending.length) return this.api.toast('먼저 칠판에 그려 주세요.');
    this.api.send({ k: 'd', strokes: this.pending });
    this.pending = [];
    this.points = 0;
    this.paint();
  }

  hideText() {
    this.el.form.hidden = true;
    this.el.input.value = '';
    this.textAt = null;
  }

  submitText() {
    const text = this.el.input.value.trim();
    if (!text || !this.textAt) return this.hideText();
    this.api.send({ k: 't', x: this.textAt.x, y: this.textAt.y, s: this.size, c: this.color, text, sign: this.el.sign.checked });
    this.hideText();
  }
}

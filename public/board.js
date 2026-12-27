// Draws a position with move highlights, a classification badge and arrows.
import { pieceSvg } from './pieces.js';

const SVG = 'http://www.w3.org/2000/svg';
const FILES = 'abcdefgh';
const PEN = '#17b890'; // the user's own arrows, unlike any the engine draws

export class Board {
  constructor(root) {
    this.root = root;
    this.flipped = false;
    this.pieces = new Map(); // square -> { el, type }
    this.squares = document.createElement('div');
    this.marks = document.createElement('div');
    this.pieceLayer = document.createElement('div');
    this.arrows = document.createElementNS(SVG, 'svg');
    this.arrows.setAttribute('viewBox', '0 0 8 8');
    this.arrows.classList.add('arrows');
    this.pen = this.arrows.cloneNode();
    this.drawn = new Map(); // the user's arrows and squares: 'e2e4' or 'e4'
    this.badgeLayer = document.createElement('div');
    this.hints = document.createElement('div');
    root.append(this.squares, this.marks, this.hints, this.pieceLayer, this.arrows, this.badgeLayer, this.pen);
    this.drawSquares();
    this.setUpPen();
    this.setUpInput();
  }

  xy(square) {
    const f = FILES.indexOf(square[0]);
    const r = Number(square[1]) - 1;
    return this.flipped ? [7 - f, r] : [f, 7 - r];
  }

  place(el, square) {
    const [x, y] = this.xy(square);
    el.style.transform = `translate(${x * 100}%, ${y * 100}%)`;
  }

  drawSquares() {
    this.squares.replaceChildren();
    for (const f of FILES) {
      for (let r = 1; r <= 8; r++) {
        const el = document.createElement('div');
        const [x, y] = this.xy(f + r);
        el.className = 'square' + ((x + y) % 2 ? '' : ' light');
        this.place(el, f + r);
        if (x === 0) el.append(coord('rank', r));
        if (y === 7) el.append(coord('file', f));
        this.squares.append(el);
      }
    }
  }

  // ---------- Playing moves ----------

  /**
   * Lets the user move pieces by click or drag.
   * @param legalMoves (square) => [{ to, captured, promotion }] for the piece there, or []
   * @param onMove     (from, to, promotion) => void
   */
  enableMoves(legalMoves, onMove) {
    this.legalMoves = legalMoves;
    this.onMove = onMove;
  }

  squareAt(event) {
    const r = this.root.getBoundingClientRect();
    const x = Math.floor(((event.clientX - r.left) / r.width) * 8);
    const y = Math.floor(((event.clientY - r.top) / r.height) * 8);
    if (x < 0 || x > 7 || y < 0 || y > 7) return null;
    return this.flipped ? FILES[7 - x] + (y + 1) : FILES[x] + (8 - y);
  }

  /** Right-click and drag draws an arrow, a right-click marks a square, and a normal click clears them. */
  setUpPen() {
    let from = null;
    let to = null;
    const isPen = (e) => e.button === 2 || (e.button === 0 && e.ctrlKey); // Control-click is a right-click on a Mac
    this.root.addEventListener('contextmenu', (e) => e.preventDefault());
    this.root.addEventListener('pointerdown', (e) => {
      if (!isPen(e)) { if (!e.button) this.clearPen(); return; }
      if (this.drag) return;
      from = to = this.squareAt(e);
      this.root.setPointerCapture(e.pointerId);
    });
    this.root.addEventListener('pointermove', (e) => {
      if (!from || this.squareAt(e) === to) return;
      to = this.squareAt(e);
      this.drawPen(to && to !== from ? from + to : null);
    });
    this.root.addEventListener('pointerup', () => {
      if (from && to) {
        const key = from === to ? from : from + to;
        if (!this.drawn.delete(key)) this.drawn.set(key, true);
      }
      from = to = null;
      this.drawPen();
    });
    this.root.addEventListener('pointercancel', () => { from = to = null; this.drawPen(); });
  }

  drawPen(unfinished) {
    this.pen.replaceChildren();
    for (const key of [...this.drawn.keys(), unfinished].filter(Boolean)) {
      if (key.length === 4) { this.drawArrow({ from: key.slice(0, 2), to: key.slice(2), color: PEN }, this.pen); continue; }
      const [x, y] = this.xy(key);
      const el = document.createElementNS(SVG, 'rect');
      for (const [name, value] of Object.entries({ x, y, width: 1, height: 1, fill: PEN, opacity: 0.45 })) el.setAttribute(name, value);
      this.pen.append(el);
    }
  }

  clearPen() {
    if (!this.drawn.size) return;
    this.drawn.clear();
    this.drawPen();
  }

  setUpInput() {
    this.root.addEventListener('pointerdown', (e) => {
      if (e.button || e.ctrlKey || !this.legalMoves || e.target.closest('.promotion')) return;
      this.closePromotion();
      const square = this.squareAt(e);
      if (this.selected && this.targets.some((t) => t.to === square)) {
        this.finish(square);
        return;
      }
      const again = this.selected === square;
      this.select(square);
      if (!this.selected) return;
      e.preventDefault();
      this.drag = { el: this.pieces.get(square).el, square, again, moved: false, x: e.clientX, y: e.clientY };
      this.root.setPointerCapture(e.pointerId);
    });
    this.root.addEventListener('pointermove', (e) => {
      const d = this.drag;
      if (!d) {
        const square = this.legalMoves && this.squareAt(e);
        this.root.classList.toggle('grab', Boolean(square && this.pieces.has(square) && this.legalMoves(square).length));
        return;
      }
      if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 5) return;
      d.moved = true;
      d.el.classList.add('dragging');
      const r = this.root.getBoundingClientRect();
      const size = r.width / 8;
      d.el.style.transform = `translate(${e.clientX - r.left - size / 2}px, ${e.clientY - r.top - size / 2}px)`;
    });
    const drop = (e) => {
      const d = this.drag;
      if (!d) return;
      this.drag = null;
      d.el.classList.remove('dragging');
      const target = e.type === 'pointerup' ? this.squareAt(e) : null;
      if (d.moved && this.targets.some((t) => t.to === target)) {
        this.finish(target);
        return;
      }
      this.place(d.el, d.square);
      if (d.moved || d.again) this.select(null);
    };
    this.root.addEventListener('pointerup', drop);
    this.root.addEventListener('pointercancel', drop);
  }

  select(square) {
    this.targets = square && this.pieces.has(square) ? this.legalMoves(square) : [];
    this.selected = this.targets.length ? square : null;
    this.hints.replaceChildren();
    if (!this.selected) return;
    const mark = (at, className) => {
      const el = document.createElement('div');
      el.className = className;
      this.place(el, at);
      this.hints.append(el);
    };
    mark(square, 'hint selected');
    for (const to of new Set(this.targets.map((t) => t.to))) {
      mark(to, `hint ${this.targets.find((t) => t.to === to).captured ? 'capture' : 'quiet'}`);
    }
  }

  finish(to) {
    const from = this.selected;
    const promotes = this.targets.some((t) => t.to === to && t.promotion);
    const { el } = this.pieces.get(from);
    this.select(null);
    this.place(el, promotes ? from : to);
    if (promotes) this.askPromotion(from, to);
    else this.onMove(from, to);
  }

  askPromotion(from, to) {
    const color = this.pieces.get(from).type[0];
    const [x, y] = this.xy(to);
    this.promotion = document.createElement('div');
    this.promotion.className = 'promotion';
    this.promotion.style.left = `${x * 12.5}%`;
    this.promotion.style[y === 0 ? 'top' : 'bottom'] = '0';
    for (const [type, name] of [['q', 'queen'], ['n', 'knight'], ['r', 'rook'], ['b', 'bishop']]) {
      const button = document.createElement('button');
      button.setAttribute('aria-label', `Promote to ${name}`);
      button.innerHTML = pieceSvg(color + type);
      button.addEventListener('click', () => {
        this.closePromotion();
        this.onMove(from, to, type);
      });
      this.promotion.append(button);
    }
    this.root.append(this.promotion);
    this.promotion.firstChild.focus();
  }

  closePromotion() {
    this.promotion?.remove();
    this.promotion = null;
  }

  // ---------- Drawing ----------

  flip() {
    this.select(null);
    this.closePromotion();
    this.flipped = !this.flipped;
    this.drawSquares();
    this.pieces.forEach(({ el }, square) => this.place(el, square));
    this.decorate(this.decoration);
    this.drawPen();
  }

  setPosition(fen) {
    if (fen !== this.fen) {
      this.closePromotion();
      if (this.selected) this.select(null);
      this.clearPen();
      if (this.fen) this.onPosition?.(this.fen, fen);
    }
    this.fen = fen;
    const target = new Map();
    fen.split(' ')[0].split('/').forEach((row, i) => {
      let f = 0;
      for (const ch of row) {
        if (/\d/.test(ch)) { f += Number(ch); continue; }
        target.set(FILES[f++] + (8 - i), (ch === ch.toLowerCase() ? 'b' : 'w') + ch.toLowerCase());
      }
    });
    const spare = [];
    for (const [square, piece] of this.pieces) {
      if (target.get(square) !== piece.type) {
        spare.push({ ...piece, square });
        this.pieces.delete(square);
      }
    }
    for (const [square, type] of target) {
      if (this.pieces.has(square)) continue;
      // Reuse an element that left another square so the move animates.
      const i = spare.findIndex((p) => p.type === type);
      const el = i >= 0 ? spare.splice(i, 1)[0].el : this.createPiece(type);
      this.place(el, square);
      this.pieces.set(square, { el, type });
    }
    spare.forEach((p) => p.el.remove());
  }

  createPiece(type) {
    const el = document.createElement('div');
    el.className = 'piece';
    el.innerHTML = pieceSvg(type);
    this.pieceLayer.append(el);
    return el;
  }

  /** @param {{from, to, cls, glyph, arrows: [{from, to, color, width, opacity}], marks: [square]}} d */
  decorate(d = {}) {
    this.decoration = d;
    this.marks.replaceChildren();
    this.badgeLayer.replaceChildren();
    this.arrows.replaceChildren();
    for (const square of [d.from, d.to].filter(Boolean)) {
      const el = document.createElement('div');
      el.className = `tint ${d.cls || 'inaccuracy'}`;
      this.place(el, square);
      this.marks.append(el);
    }
    if (d.glyph) {
      const [x, y] = this.xy(d.to);
      const el = document.createElement('div');
      el.className = `badge board-badge ${d.cls}`;
      el.textContent = d.glyph;
      // Nudged in from the edges so the board's rounded clip never cuts it.
      el.style.left = `${Math.min(97, (x + 0.95) * 12.5)}%`;
      el.style.top = `${Math.max(3, (y + 0.05) * 12.5)}%`;
      this.badgeLayer.append(el);
    }
    for (const square of d.marks || []) {
      const el = document.createElement('div');
      el.className = 'ring';
      this.place(el, square);
      this.marks.append(el);
    }
    (d.arrows || []).forEach((a) => this.drawArrow(a));
  }

  drawArrow({ from, to, color, width = 1, opacity = 0.85 }, layer = this.arrows) {
    const [x1, y1] = this.xy(from).map((v) => v + 0.5);
    const [x2, y2] = this.xy(to).map((v) => v + 0.5);
    const length = Math.hypot(x2 - x1, y2 - y1);
    const w = 0.1 * width;
    const el = document.createElementNS(SVG, 'path');
    el.setAttribute('d', `M.3 ${-w}H${length - 0.38 * width}V${-2.6 * w}L${length} 0L${length - 0.38 * width} ${2.6 * w}V${w}H.3z`);
    el.setAttribute('transform', `translate(${x1} ${y1}) rotate(${Math.atan2(y2 - y1, x2 - x1) * 180 / Math.PI})`);
    el.setAttribute('fill', color);
    el.setAttribute('opacity', opacity);
    layer.append(el);
  }
}

function coord(kind, text) {
  const el = document.createElement('span');
  el.className = `coord ${kind}`;
  el.textContent = text;
  return el;
}

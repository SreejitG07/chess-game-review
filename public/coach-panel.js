// The Coach in games against the computer: explains the plan in words, with arrows on the board, and reads it aloud.
import { speakable } from './coach.js';
import { advise } from './strategy.js';
import { h, icon } from './ui.js';
import * as voice from './voice.js';

const read = (key) => { try { return localStorage.getItem(key); } catch { return null; } };
const save = (key, value) => { try { localStorage.setItem(key, value); } catch { /* private mode */ } };

export class CoachPanel {
  /**
   * @param think    () => Promise of engine lines for every legal move
   * @param onChange called whenever there is something new to draw
   */
  constructor({ think, onChange }) {
    Object.assign(this, { think, onChange, open: null, request: 0 });
    window.addEventListener('pagehide', voice.stop);
  }

  async start(fen, prev) {
    const request = ++this.request;
    this.open = { plans: null };
    this.onChange();
    try {
      const plans = advise(fen, await this.think(), prev);
      if (request !== this.request) return;
      if (!plans.length) throw new Error('No moves to advise on');
      this.open = { plans, at: 0, part: 0, revealed: new Set(), speaking: false };
      if (read('muted') !== 'yes') this.speak(0);
      else this.select(1); // without the voice, start with the arrows of the plan on show
    } catch (e) {
      if (request !== this.request) return;
      console.error(e);
      this.open = { plans: null, failed: true };
      this.onChange();
    }
  }

  /** Puts the coach away without redrawing. */
  close() {
    this.request++;
    this.open = null;
    voice.stop();
  }

  dismiss() {
    this.close();
    this.onChange();
  }

  plan() { return this.open.plans[this.open.at]; }

  parts() {
    const { parts, move } = this.plan();
    return this.open.revealed.has(this.open.at) ? [...parts, move] : parts;
  }

  select(part) {
    this.open.part = part;
    this.moved = true; // bring it into view once
    this.onChange();
  }

  /** Reads from this part on, moving the arrows along with the voice. */
  speak(part) {
    const { open } = this;
    const all = voice.voices();
    open.speaking = true;
    this.select(part);
    voice.say(speakable(this.parts()[part].text), { voice: all.find((v) => v.name === read('voice')) || all[0] }, () => {
      if (this.open !== open || !open.speaking) return;
      if (part + 1 < this.parts().length) this.speak(part + 1);
      else this.hush();
    });
  }

  hush() {
    voice.stop();
    this.open.speaking = false;
    this.onChange();
  }

  choose(part) {
    if (this.open.speaking) this.speak(part);
    else this.select(part);
  }

  toggleVoice() {
    const { speaking, part } = this.open;
    save('muted', speaking ? 'yes' : 'no');
    if (speaking) this.hush();
    else this.speak(part === this.parts().length - 1 ? 0 : part);
  }

  nextPlan() {
    const { open } = this;
    open.at = (open.at + 1) % open.plans.length;
    this.choose(open.speaking ? 0 : 1);
  }

  reveal() {
    this.open.revealed.add(this.open.at);
    this.choose(this.parts().length - 1);
  }

  /** Arrows and rings for the board. */
  drawing() {
    if (!this.open.plans) return {};
    const { arrows, marks } = this.parts()[this.open.part];
    return { arrows, marks };
  }

  view() {
    const { open } = this;
    const close = h('button', { class: 'secondary', onclick: () => this.dismiss() }, 'Back to the game');
    if (!open.plans) {
      return h('div', { class: 'coach' },
        h('p', { class: open.failed ? 'error' : 'reading' }, open.failed ? 'The coach could not read this position. Try again.' : 'Reading the position'),
        h('div', { class: 'actions' }, close));
    }
    const shown = open.revealed.has(open.at);
    const parts = this.parts().map(({ label, text }, i) => {
      const button = h('button', { class: 'part', onclick: () => this.choose(i) }, h('b', {}, label), h('span', {}, text));
      if (i === open.part) button.setAttribute('aria-current', 'true');
      return button;
    });
    return h('div', { class: 'coach' },
      h('div', { class: 'coach-text' },
        h('h2', { class: 'with-ico' }, icon('hint'), this.plan().title),
        ...parts,
        open.speaking && (voice.silent || !voice.voices().length)
          && h('p', { class: 'small' }, 'No sound is coming from this browser window. Open the page in Chrome or Safari to hear it.')),
      h('div', { class: 'actions' },
        !shown && h('button', { class: 'primary', onclick: () => this.reveal() }, 'Show me a move'),
        open.plans.length > 1 && h('button', { class: 'secondary', onclick: () => this.nextPlan() }, `Another plan (${open.at + 1} of ${open.plans.length})`),
        h('button', { class: 'secondary', onclick: () => this.toggleVoice() }, open.speaking ? 'Stop the voice' : 'Read aloud'),
        close));
  }

  /** Keeps the scroll place after a redraw, and shows the part that was just picked. */
  settle(el, scroll) {
    if (!el) return; // still reading the position
    el.scrollTop = scroll;
    if (!this.moved) return;
    this.moved = false;
    // Only the text scrolls. Scrolling the page would push the board away on a phone.
    const box = el.getBoundingClientRect();
    const part = el.querySelector('[aria-current]').getBoundingClientRect();
    if (part.bottom > box.bottom) el.scrollTop += Math.min(part.bottom - box.bottom + 8, part.top - box.top);
    else if (part.top < box.top) el.scrollTop -= box.top - part.top + 8;
  }
}

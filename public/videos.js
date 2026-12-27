// The video library. Videos stay on YouTube, and its player loads only once someone picks a video.
import { h, icon } from './ui.js';
import { SECTIONS } from './video-list.js';

const $ = (id) => document.getElementById(id);

function watch([id, topic, channel]) {
  const player = h('iframe', { title: topic, allow: 'autoplay; encrypted-media; fullscreen; picture-in-picture', allowFullscreen: true });
  player.referrerPolicy = 'strict-origin-when-cross-origin'; // YouTube refuses to play without knowing the site
  player.src = `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0`;
  const heading = h('h2', { tabIndex: -1 }, topic);
  $('stage').replaceChildren(
    h('div', { class: 'screen' }, player),
    h('div', { class: 'screen-foot' },
      h('div', {}, heading, h('p', {}, channel)),
      h('a', { class: 'secondary', href: `https://www.youtube.com/watch?v=${id}`, target: '_blank', rel: 'noopener' }, 'Open on YouTube'),
      h('button', { class: 'secondary', onclick: close }, 'Close')));
  $('stage').hidden = false;
  mark(id);
  heading.focus({ preventScroll: true });
  $('stage').scrollIntoView({ block: 'start' });
}

function close() {
  const playing = document.querySelector('.video[aria-current]');
  $('stage').hidden = true;
  $('stage').replaceChildren(); // stops the sound
  mark(null);
  playing?.focus();
}

function mark(id) {
  for (const card of document.querySelectorAll('.video')) {
    if (card.dataset.id === id) card.setAttribute('aria-current', 'true'); else card.removeAttribute('aria-current');
  }
}

function card(video) {
  const [id, topic, channel, minutes] = video;
  const el = h('button', { class: 'video', onclick: () => watch(video) },
    h('span', { class: 'thumb' },
      h('img', { alt: '', loading: 'lazy', width: 320, height: 180, referrerPolicy: 'no-referrer', onerror() { this.remove(); }, src: `https://i.ytimg.com/vi/${id}/mqdefault.jpg` }),
      h('span', { class: 'length' }, `${minutes} min`)),
    h('b', {}, topic), h('small', {}, channel));
  el.dataset.id = id;
  return el;
}

function show() {
  const key = SECTIONS[location.hash.slice(1)] ? location.hash.slice(1) : 'openings';
  close();
  $('tabs').replaceChildren(...Object.entries(SECTIONS).map(([k, { label }]) => {
    const a = h('a', { href: `#${k}` }, icon({ openings: 'openings', middlegames: 'middle', endgames: 'flag' }[k]), label);
    if (k === key) a.setAttribute('aria-current', 'true');
    return a;
  }));
  $('videos').replaceChildren(...Object.entries(SECTIONS[key].topics).map(([topic, videos]) => h('section', {},
    h('h2', {}, topic), h('ul', {}, ...videos.map((v) => h('li', {}, card(v)))))));
}

window.addEventListener('hashchange', show);
show();

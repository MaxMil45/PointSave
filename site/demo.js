const picture = document.querySelector('#picture');
const controls = document.querySelector('.controls');
const button = controls.querySelector('button');
const result = document.querySelector('.result');
let pending, reset;
controls.hidden = false;

function clearDemo() {
  clearTimeout(pending);
  clearTimeout(reset);
  result.replaceChildren();
  button.querySelector('span').textContent = 'Try demo';
}

function simulate() {
  clearDemo();
  const thumbnail = new Image();
  thumbnail.src = picture.src;
  thumbnail.alt = '';

  const message = document.createElement('span');
  const label = document.createElement('small');
  label.textContent = 'Simulated save';
  const filename = document.createElement('strong');
  filename.textContent = picture.alt + '.png';
  message.append(label, ' ', filename, ' Downloads\\Saved Images');

  const tick = document.createElement('span');
  tick.setAttribute('aria-hidden', 'true');
  tick.textContent = '✓';
  result.replaceChildren(thumbnail, message, tick);
  button.querySelector('span').textContent = 'Try again';
  reset = setTimeout(clearDemo, 6000);
}

button.addEventListener('click', simulate);

// Leave Alt+S uncancelled. If both the page and an installed extension get
// the key, give its progress or result popover priority over the simulation.
window.addEventListener('keydown', event => {
  if (event.defaultPrevented || event.repeat || event.isComposing ||
      !event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
      event.code !== 'KeyS' || !picture.matches(':hover')) return;
  clearTimeout(pending);
  pending = setTimeout(simulate, 850);
});

document.addEventListener('beforetoggle', event => {
  if (event.newState === 'open' && event.target.hasAttribute('popover')) clearDemo();
}, true);

const WORDS = {
  en: { title: 'Shopping', label: 'What do you need?', add: 'Add', empty: 'Nothing to buy. Enjoy the day.', remove: 'Remove', undo: 'Put it back' },
  fr: { title: 'Courses', label: 'De quoi avez-vous besoin ?', add: 'Ajouter', empty: 'Rien à acheter. Bonne journée.', remove: 'Retirer', undo: 'Remettre' },
};
const words = WORDS[navigator.language.slice(0, 2)] ?? WORDS.en;
const $ = (id) => document.getElementById(id);
let items = JSON.parse(localStorage.getItem('items') ?? '[]');
let removed = null;

function draw() {
  localStorage.setItem('items', JSON.stringify(items));
  $('title').textContent = words.title;
  $('new-label').textContent = words.label;
  $('add-button').textContent = words.add;
  $('undo').textContent = words.undo;
  $('undo').hidden = !removed;
  $('empty').textContent = items.length ? '' : words.empty;
  $('list').replaceChildren(...items.map((item, i) => {
    const li = document.createElement('li');
    li.className = item.done ? 'done' : '';
    const tick = Object.assign(document.createElement('input'), { type: 'checkbox', id: `item-${i}`, checked: item.done });
    tick.onchange = () => { item.done = tick.checked; draw(); };
    const label = Object.assign(document.createElement('label'), { htmlFor: tick.id, textContent: item.name });
    const remove = Object.assign(document.createElement('button'), { type: 'button', textContent: words.remove });
    remove.setAttribute('aria-label', `${words.remove} ${item.name}`);
    remove.onclick = () => { removed = { item, i }; items.splice(i, 1); draw(); };
    li.append(tick, label, remove);
    return li;
  }));
}
$('add').onsubmit = (e) => {
  e.preventDefault();
  const name = $('new').value.trim();
  if (!name) return;
  items.push({ name, done: false });
  $('new').value = '';
  draw();
};
$('undo').onclick = () => { items.splice(removed.i, 0, removed.item); removed = null; draw(); };
draw();

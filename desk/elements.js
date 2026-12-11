let next = 1;
export function elm(tag, attrs = {}, ...values) {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs)) {
    if (value === null || value === undefined || value === false) continue;
    if (name.startsWith('on')) element.addEventListener(name.slice(2).toLowerCase(), value);
    else element.setAttribute(name, value === true ? '' : value);
  }
  for (const value of values.flat(Infinity)) {
    if (value !== null && value !== undefined && value !== false) element.append(value);
  }
  return element;
}

export function button(name, handle, attrs) {
  return elm('button', {type: 'button', onClick: handle, ...attrs}, name);
}

export function titled(name, ...children) {
  return elm('section', {class: 'view'}, elm('h2', {}, name), children);
}

export function labeled(label, control) {
  const id = 'label-' + next++;
  control.setAttribute('aria-labelledby', id);
  return elm('label', {class: 'field'}, elm('span', {id}, label), control);
}

export function field(label, name, attrs) {
  return labeled(label, elm('input', {name, required: true, ...attrs}));
}

export function choices(label, name, options, selected = '') {
  const select = elm('select', {name, required: true},
    elm('option', {disabled: true, value: ''}, '请选择'),
    options.map(item => elm('option', {value: item.id}, item.name)));
  select.value = String(selected);
  return labeled(label, select);
}

export function submit(label, run, fields) {
  const form = elm('form', {onSubmit: event => {
    event.preventDefault();
    run(Object.fromEntries(new FormData(form)));
  }}, fields, elm('button', {class: 'primary', type: 'submit'}, label));
  return form;
}

export function list(title, columns, items) {
  return elm('div', {class: 'scroll', role: 'region', 'aria-label': title, tabindex: 0},
    elm('table', {}, elm('caption', {}, title), elm('thead', {}, elm('tr', {},
      columns.map(heading => elm('th', {scope: 'col'}, heading)))),
    elm('tbody', {}, items.map(row => elm('tr', {}, row.map(value => elm('td', {}, value)))))));
}

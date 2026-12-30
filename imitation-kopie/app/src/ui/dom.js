/** Small page helpers shared by the input panels and the score. */
import { getLang } from './i18n.js';

export function uiText(de,en) { return getLang()==='de' ? de : en; }
export function element(type, text, cls) {
  const node = document.createElement(type);
  if (text != null) node.textContent = text;
  if (cls) node.className = cls;
  return node;
}
export function action(text, handler) {
  const button = element('button', text, 'btn-sm');
  button.type = 'button';
  button.onclick = handler;
  return button;
}

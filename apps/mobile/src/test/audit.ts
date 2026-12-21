// What is wrong with a rendered screen for someone who doesn't see it (ADR 0014), the phones'
// counterpart of the audit Rune gives the desktop.

import type { TestInstance } from 'test-renderer';

type Node = TestInstance | string;

const hidden = ({ props }: TestInstance): boolean =>
  props['aria-hidden'] === true ||
  props.accessibilityElementsHidden === true ||
  props.importantForAccessibility === 'no-hide-descendants';

/** What a screen reader says of a node: its label, else the words in it. */
export function nameOf(node: Node): string {
  if (!(node instanceof Object)) return node;

  if (hidden(node)) return '';

  if (node.props.accessibilityLabel) return node.props.accessibilityLabel;

  return node.children
    .map(nameOf)
    .filter((words) => words.trim() !== '')
    .join(node.type === 'Text' ? '' : ', ');
}

const role = ({ props }: TestInstance): string | undefined => props.role ?? props.accessibilityRole;

/** A view a finger or a screen reader does something with. */
function isControl(node: TestInstance): boolean {
  if (node.type === 'TextInput') return true;
  const { props } = node;

  return (
    // Android stops at whatever takes focus, `accessible` or not.
    (props.accessible !== false || props.focusable === true) &&
    (props.onClick instanceof Function ||
      props.onAccessibilityTap instanceof Function ||
      (node.type === 'Text' && props.onPress instanceof Function))
  );
}

/** The one element a screen reader stops at instead of what is in it. */
const isWhole = (node: TestInstance): boolean =>
  node.type !== 'Text' && node.props.accessible === true;

/** What is wrong under `root`, each problem once, with the element it is about. */
export function audit(root: TestInstance): string[] {
  const found = new Set<string>();

  const visit = (node: Node, inside: TestInstance | null) => {
    if (!(node instanceof Object) || hidden(node)) return;
    const called = `${node.type} ${node.props.testID ?? ''} "${nameOf(node).slice(0, 60)}"`;

    const { props } = node;

    if (isControl(node)) {
      if (nameOf(node).trim() === '') found.add(`${called} has no name`);

      if (node.type !== 'TextInput' && !role(node)) found.add(`${called} has no role`);

      if (props.accessibilityState?.busy !== undefined && !props.accessibilityLabel)
        found.add(`${called} is called only "busy" on Android while it is`);

      if (inside)
        found.add(
          `${called} can't be reached inside ${role(inside) ?? 'a view'} "${nameOf(inside).slice(0, 60)}"`,
        );
    }

    // An emoji in a box of its own is a picture; words have to grow.
    const words = nameOf(node).replace(/\p{Emoji}/gu, '');

    if (node.props.allowFontScaling === false && /\p{L}/u.test(words))
      found.add(`${called} keeps its size whatever text size the user chose`);

    for (const child of node.children) visit(child, inside ?? (isWhole(node) ? node : null));
  };

  visit(root, null);

  return [...found];
}

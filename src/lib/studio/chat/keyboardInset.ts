/** Keeps a pinned composer above the iOS standalone keyboard. */
export function keyboardInset(node: HTMLElement): { destroy: () => void } {
  let focused = false;
  const viewport = window.visualViewport;

  const update = () => {
    if (!focused || !viewport) return;
    const inset = Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop);
    node.style.setProperty('--keyboard-inset', `${inset}px`);
  };
  const onFocusIn = (event: FocusEvent) => {
    if (!(event.target instanceof HTMLTextAreaElement)) return;
    focused = true;
    update();
  };
  const onFocusOut = (event: FocusEvent) => {
    if (!(event.target instanceof HTMLTextAreaElement)) return;
    focused = false;
    node.style.setProperty('--keyboard-inset', '0px');
  };

  node.addEventListener('focusin', onFocusIn);
  node.addEventListener('focusout', onFocusOut);
  viewport?.addEventListener('resize', update);
  viewport?.addEventListener('scroll', update);

  return {
    destroy() {
      node.removeEventListener('focusin', onFocusIn);
      node.removeEventListener('focusout', onFocusOut);
      viewport?.removeEventListener('resize', update);
      viewport?.removeEventListener('scroll', update);
      node.style.removeProperty('--keyboard-inset');
    },
  };
}

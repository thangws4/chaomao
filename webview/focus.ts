export function reportFocus(send: (message: { type: 'focus'; focused: boolean }) => void) {
  const update = () => send({ type: 'focus', focused: document.hasFocus() })
  window.addEventListener('focus', update)
  window.addEventListener('blur', update)
  update()
}

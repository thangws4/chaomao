const assert = require('node:assert/strict')

exports.palette = {
  'menu.background': '#e2f1fc', 'menu.foreground': '#1e3246', 'menu.border': '#4278aa',
  'menu.selectionBackground': '#174575', 'menu.selectionForeground': '#f2faff', 'menu.selectionBorder': '#69aacf'
}

exports.checkMenu = async (read, send, trigger, custom) => {
  await read(`document.querySelector('${trigger}').focus(); document.querySelector('${trigger}').click()`)
  for (const type of ['keyDown', 'keyUp']) {
    await send('Input.dispatchKeyEvent', { type, key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 })
  }
  assert.ok(await read(`document.activeElement.matches('.action-menu > button:first-child:focus-visible') &&
    getComputedStyle(document.activeElement).outlineWidth !== '0px' &&
    [...document.querySelectorAll('.action-menu > button')].every(b =>
      getComputedStyle(b).borderWidth === '0px' && !b.matches(':enabled[title]') && b.scrollWidth <= b.clientWidth)`),
  'Menu rows must be flat, with a visible keyboard focus indicator')
  if (custom) assert.deepEqual(await read(`(() => {
    const menu = getComputedStyle(document.querySelector('.action-menu'))
    const item = getComputedStyle(document.activeElement)
    return [menu.backgroundColor, menu.color, menu.borderColor, item.backgroundColor, item.color, item.outlineColor]
  })()`), ['rgb(226, 241, 252)', 'rgb(30, 50, 70)', 'rgb(66, 120, 170)',
    'rgb(23, 69, 117)', 'rgb(242, 250, 255)', 'rgb(105, 170, 207)'], 'Incorrect VS Code menu colors')
}

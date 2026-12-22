import type { ChangesMessage } from '../src/chat/changes'

let flock: { agent: string; slot: number }[] = []

/** The birds that stay keep their slot, and so their flight. */
function gather(agents: string[]) {
  const wanted = agents.length ? [...agents] : ['idle']
  flock = flock.filter(({ agent }) => {
    const i = wanted.indexOf(agent)
    if (i >= 0) wanted.splice(i, 1)
    return i >= 0
  })
  for (const agent of wanted) {
    let slot = 0
    while (flock.some(bird => bird.slot === slot)) slot++
    flock.push({ agent, slot })
  }
  return flock
}

/** A red-whiskered bulbul, "chào mào" in Vietnamese: pointed crest, red cheek and pale breast. */
function Resting() {
  return <svg viewBox="0 0 34 30" fill="currentColor">
    <path d="M14.9 21.5V25.5M13.5 25.5H16.1M19.2 21V25.5M17.8 25.5H20.4" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linecap="round"/>
    <path d="M11 15.5L2.6 23.6L5.4 24.8L14 20Z"/>
    <path d="M18.2 7.4C17.9 4.6 17 2.4 15 .6C19.2 1 22.6 2.4 24.4 5C25.4 5.8 26 6.8 26.1 7.9L29.6 9.3L26 10.5C25.8 11.8 25.7 12.6 25.6 13.8C25.2 19 21.4 22.6 16.6 22.6C12.4 22.6 9.6 20.4 10 17.2C10.5 13 17.6 12 18.2 7.4Z"/>
    <path opacity=".75" fill="var(--vscode-sideBar-background)" d="M25.6 13.8C25.2 19 21.4 22.6 16.6 22.6C15.6 22.6 14.7 22.5 13.9 22.2C18.6 21.4 21.2 17.6 21.2 12.4C22.6 13.6 24.2 14 25.6 13.8Z"/>
    <path stroke="var(--vscode-sideBar-background)" stroke-width=".8" d="M18.6 12.6C20 16.6 15.4 20.6 7.6 20.4C9 16.4 13 13 18.6 12.6Z"/>
    <circle cx="23.3" cy="7.4" r=".95" fill="var(--vscode-sideBar-background)"/>
    <ellipse cx="21.9" cy="10.3" rx="1.7" ry="1.25" fill="var(--vscode-charts-red)"/>
  </svg>
}

/** One flying bird for each running agent. */
export function Birds({ birds, running }: Pick<ChangesMessage, 'birds' | 'running'>) {
  return <header><div title={running}>{running}</div><div class="sky" aria-hidden="true">{gather(birds).map(({ agent, slot }) => {
    // These steps spread any number of birds over the sky.
    const at = (slot * .618 + .15) % 1, time = 11 + slot * 1.7 % 6
    return <div key={agent + slot} class={'bird ' + agent}
      style={{ '--at': at, '--lane': (slot * .755 + .3) % 1, '--time': time + 's', '--delay': -at * time + 's' }}>
      {agent === 'idle' ? <Resting/> : <svg viewBox="0 0 34 30" fill="currentColor">
        <path class="wing far" opacity=".55" d="M20 14C20 8 17 3 12 1C12 6 12 10 14 15Z"/>
        <path d="M1 14.5L10 14C13 11 17 10.5 20.5 10.5C20.5 8 20 5.5 18.5 3.5C22 4.5 24 6 25.3 8.2C27 8.8 28 10 28.3 11.3L33 13L28.2 14.2C27 18.5 22.5 20.5 18 20.5C14 20.5 11 19 9 17.2L2 18.5L4 16.3Z"/>
        <circle cx="25" cy="11.4" r="1.1" fill="var(--vscode-sideBar-background)"/>
        <circle cx="23.2" cy="14.4" r="1.5" fill="var(--vscode-charts-red)"/>
        <path class="wing" stroke="var(--vscode-sideBar-background)" stroke-width=".8" d="M19 14.5C18 8 13 3 6 1.5C7 7 8.5 12 12.5 15.5Z"/>
      </svg>}
    </div>
  })}</div></header>
}

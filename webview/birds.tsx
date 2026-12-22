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

/** One flying bird for each running agent. */
export function Birds({ birds, running }: Pick<ChangesMessage, 'birds' | 'running'>) {
  return <header><div title={running}>{running}</div><div class="sky" aria-hidden="true">{gather(birds).map(({ agent, slot }) => {
    // These steps spread any number of birds over the sky.
    const at = (slot * .618 + .15) % 1, time = 11 + slot * 1.7 % 6
    return <div key={agent + slot} class={'bird ' + agent}
      style={{ '--at': at, '--lane': (slot * .755 + .3) % 1, '--time': time + 's', '--delay': -at * time + 's' }}>
      <svg viewBox="0 0 34 30" fill="currentColor">
        {agent === 'idle' && <path d="M15 19l-1 6.5h3m4-6.5-1 6.5h3" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>}
        <path class="wing far" opacity=".55" d="M20 14C20 8 17 3 12 1C12 6 12 10 14 15Z"/>
        <path d="M1 14.5L10 14C13 11 17 10.5 20.5 10.5C20.5 8 20 5.5 18.5 3.5C22 4.5 24 6 25.3 8.2C27 8.8 28 10 28.3 11.3L33 13L28.2 14.2C27 18.5 22.5 20.5 18 20.5C14 20.5 11 19 9 17.2L2 18.5L4 16.3Z"/>
        <circle cx="25" cy="11.4" r="1.1" fill="var(--vscode-sideBar-background)"/>
        <circle cx="23.2" cy="14.4" r="1.5" fill="var(--vscode-charts-red)"/>
        <path class="wing" stroke="var(--vscode-sideBar-background)" stroke-width=".8" d="M19 14.5C18 8 13 3 6 1.5C7 7 8.5 12 12.5 15.5Z"/>
      </svg>
    </div>
  })}</div></header>
}

export function Icon({ name }: { name: string }) {
  return <i class={'codicon codicon-' + name} aria-hidden="true"/>
}
interface Props {
  icon: string
  label: string
  run(shift: boolean): void
  expanded?: boolean
}
export function Button({ icon, label, run, expanded }: Props) {
  return <button class="action" type="button" title={label} aria-label={label} aria-expanded={expanded}
    onClick={event => run(event.shiftKey)}><Icon name={icon}/></button>
}

import { render } from 'preact'
import '@vscode/codicons/dist/codicon.css'
import './styles.css'

const root = document.getElementById('root')!
const message = root.textContent
root.replaceChildren()
render(<main>
  <span class="codicon codicon-organization" aria-hidden="true" />
  <p>{message}</p>
</main>, root)

export const diagramRequest = 'agent-accounts:diagram:render'
export const diagramResult = 'agent-accounts:diagram:result'
export const svgDataPrefix = 'data:image/svg+xml;charset=utf-8,'
export const maxDiagramLength = 12_000
export const maxSvgLength = 256_000

export interface DiagramRequest {
  type: typeof diagramRequest
  id: number
  text: string
  dark: boolean
}

export interface DiagramResult {
  type: typeof diagramResult
  id: number
  image: string | null
}

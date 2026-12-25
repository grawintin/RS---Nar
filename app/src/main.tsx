import { Component, StrictMode, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'

type EBProps = { children: ReactNode }
type EBState = { msg: string | null; stack: string }

/** Ловит ошибки отрисовки 3D и показывает их текстом (в HTML-просмотрщиках сообщение может маскироваться). */
class ErrorBoundary extends Component<EBProps, EBState> {
  state: EBState = { msg: null, stack: '' }
  static getDerivedStateFromError(e: unknown): EBState {
    return { msg: e instanceof Error ? e.message : String(e), stack: '' }
  }
  componentDidCatch(e: unknown, info: { componentStack?: string }) {
    const stack = (e instanceof Error && e.stack ? e.stack : '') + '\n' + (info?.componentStack ?? '')
    this.setState({ stack })
    const w = window as unknown as { __nvFail?: (m: string) => void }
    if (w.__nvFail) w.__nvFail((e instanceof Error ? e.message : String(e)) + '\n' + stack.slice(0, 600))
  }
  render() {
    if (this.state.msg) return null
    return this.props.children
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
)

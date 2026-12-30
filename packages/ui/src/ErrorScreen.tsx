import { Component, type ReactNode } from 'react'
import { keepPlace } from './keep-place.js'

/** React only offers this as a class. It never keeps the error, which could hold text from a log. */
class Catcher extends Component<{ children: ReactNode }, { broken: boolean }> {
  override state = { broken: false }
  static getDerivedStateFromError() { return { broken: true } }
  override render() {
    if (!this.state.broken) return this.props.children
    return (
      <div className="empty" role="alert">
        <p>Something went wrong on this screen.</p>
        <button type="button" ref={keepPlace} onClick={() => this.setState({ broken: false })}>Show it again</button>
      </div>
    )
  }
}

/** Shows what is in it. When that breaks, it says so and offers to start it anew. */
export function ErrorScreen({ children }: { children: ReactNode }) { return <Catcher>{children}</Catcher> }

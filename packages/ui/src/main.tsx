import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App.js'
import { ErrorScreen } from './ErrorScreen.js'

createRoot(document.getElementById('root')!).render(<StrictMode><ErrorScreen><App bridge={window.dashboard} /></ErrorScreen></StrictMode>)

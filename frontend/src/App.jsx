import { useEffect, useState } from 'react'
import EntrySlip from './EntrySlip.jsx'
import Login from './Login.jsx'
import BinaryHabitView from './BinaryHabitView.jsx'
import MilestoneGrid from './MilestoneGrid.jsx'
import QuantityChart from './QuantityChart.jsx'
import { missingSettings, supabase } from './supabase.js'

// The signed-in screen. More charts and the entry slip are added here later.
function Home({ session }) {
  const [refresh, setRefresh] = useState(0) // bumped after a save so the views reload
  return (
    <main className="page">
      <header>
        <h1>Goals tracker</h1>
        <p>
          Signed in as {session.user.email}{' '}
          <button onClick={() => supabase.auth.signOut()}>Sign out</button>
        </p>
      </header>
      <div className="layout">
        <div className="views">
          <QuantityChart refreshKey={refresh} />
          <BinaryHabitView refreshKey={refresh} />
          <MilestoneGrid refreshKey={refresh} />
        </div>
        <EntrySlip onSaved={() => setRefresh((n) => n + 1)} />
      </div>
    </main>
  )
}

export default function App() {
  // undefined = still checking, null = signed out, object = signed in
  const [session, setSession] = useState(undefined)

  useEffect(() => {
    if (!supabase) return
    supabase.auth.getSession().then(({ data }) => setSession(data.session))
    const { data } = supabase.auth.onAuthStateChange((_event, newSession) => {
      setSession(newSession)
    })
    return () => data.subscription.unsubscribe()
  }, [])

  if (missingSettings.length > 0) {
    return (
      <main className="card">
        <h1>Goals tracker</h1>
        <p role="alert" className="error">
          Missing settings: {missingSettings.join(', ')}. Add them to frontend/.env.local and
          restart the dev server.
        </p>
      </main>
    )
  }
  if (session === undefined) return <main className="card"><p>Loading…</p></main>
  if (session === null) return <Login />
  return <Home session={session} />
}

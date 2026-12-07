// Authentication behind one interface, mirroring the backend: Supabase sign-in when a project
// is configured, otherwise the local development login (no sign-in screen).

import { createClient, type Session } from '@supabase/supabase-js'
import { Link } from '@tanstack/react-router'
import { LogOut, Users } from 'lucide-react'
import posthog from 'posthog-js'
import { useEffect, useState, type ReactNode } from 'react'
import { Button, Card, CardContent, Field, Input, NativeSelect, Spinner } from '@/components/ui'
import { setOrgGetter, setTokenGetter, type Me } from './api'

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL as string | undefined
const SUPABASE_KEY = import.meta.env.VITE_SUPABASE_KEY as string | undefined
export const authMode: 'supabase' | 'dev' = SUPABASE_URL && SUPABASE_KEY ? 'supabase' : 'dev'

const supabase = authMode === 'supabase' ? createClient(SUPABASE_URL!, SUPABASE_KEY!) : null

const ORG_KEY = 'kwil.org'
function storedOrg(): string | null {
  try {
    return localStorage.getItem(ORG_KEY)
  } catch {
    return null
  }
}

function SignIn() {
  const [mode, setMode] = useState<'in' | 'up'>('in')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    setNotice(null)
    if (mode === 'in') {
      const { error } = await supabase!.auth.signInWithPassword({ email, password })
      if (error) setError(error.message === 'Email not confirmed' ? 'Confirm your email first: open the link we sent you, then sign in.' : error.message)
    } else {
      const { data, error } = await supabase!.auth.signUp({ email, password, options: { emailRedirectTo: window.location.origin } })
      if (error) setError(error.message)
      else if (!data.session) {
        setNotice('Check your email for a confirmation link, then come back and sign in.')
        setMode('in')
      }
    }
    setBusy(false)
  }

  return (
    <div className="flex min-h-full items-center justify-center p-4">
      <Card className="w-full max-w-sm">
        <CardContent className="flex flex-col gap-5 pt-6">
          <div className="flex items-center gap-2">
            <img src="/favicon.svg" alt="" className="h-8 w-8" />
            <span className="text-xl font-semibold tracking-tight">Kwil</span>
          </div>
          <div>
            <h1 className="text-lg font-semibold">{mode === 'in' ? 'Sign in' : 'Create your account'}</h1>
            <p className="text-sm text-muted-foreground">SEO content written from what your company actually knows.</p>
          </div>
          <form className="flex flex-col gap-4" onSubmit={submit}>
            <Field label="Email">
              <Input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
            </Field>
            <Field label="Password" hint={mode === 'up' ? 'At least 8 characters.' : undefined}>
              <Input type="password" autoComplete={mode === 'in' ? 'current-password' : 'new-password'} minLength={mode === 'up' ? 8 : undefined} value={password} onChange={(e) => setPassword(e.target.value)} required />
            </Field>
            {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
            {notice && <p className="text-sm text-success" role="status">{notice}</p>}
            <Button type="submit" loading={busy}>{mode === 'in' ? 'Sign in' : 'Create account'}</Button>
          </form>
          <button type="button" className="text-sm text-primary hover:underline" onClick={() => { setMode(mode === 'in' ? 'up' : 'in'); setError(null) }}>
            {mode === 'in' ? 'New here? Create an account' : 'Already have an account? Sign in'}
          </button>
        </CardContent>
      </Card>
    </div>
  )
}

function SupabaseGate({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null | undefined>(undefined)
  useEffect(() => {
    setTokenGetter(async () => (await supabase!.auth.getSession()).data.session?.access_token ?? null)
    setOrgGetter(storedOrg)
    supabase!.auth.getSession().then(({ data }) => setSession(data.session))
    const { data } = supabase!.auth.onAuthStateChange((_event, s) => setSession(s))
    return () => data.subscription.unsubscribe()
  }, [])
  const userId = session?.user.id
  useEffect(() => {
    if (userId) posthog.identify(userId)
  }, [userId])
  if (session === undefined) return <div className="flex min-h-full items-center justify-center"><Spinner /></div>
  if (!session) return <SignIn />
  // Remount the app when the signed-in user changes, so nothing from the last user lingers.
  return <div key={session.user.id} className="contents">{children}</div>
}

export function AuthProvider({ children }: { children: ReactNode }) {
  return authMode === 'supabase' ? <SupabaseGate>{children}</SupabaseGate> : <>{children}</>
}

/** Organization name (a switcher when you belong to several) and sign-out. */
export function AccountControls({ me }: { me?: Me }) {
  if (authMode === 'dev') {
    return (
      <div className="flex items-center gap-2 text-sm">
        <span className="truncate font-medium">{me?.org_name ?? 'Dev Organization'}</span>
        <span className="rounded-full bg-warning/20 px-2 py-0.5 text-xs font-medium text-[oklch(0.5_0.13_70)] dark:text-warning">dev login</span>
      </div>
    )
  }
  const orgs = me?.orgs ?? []
  return (
    <div className="flex min-w-0 items-center gap-1.5 text-sm">
      {orgs.length > 1 ? (
        <NativeSelect
          aria-label="Organization"
          className="h-8 max-w-44"
          value={me?.org_id}
          onChange={(e) => {
            localStorage.setItem(ORG_KEY, e.target.value)
            window.location.assign('/')
          }}
        >
          {orgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
        </NativeSelect>
      ) : (
        <span className="truncate font-medium">{me?.org_name}</span>
      )}
      <Button variant="ghost" size="icon" asChild>
        <Link to="/organization" aria-label="Organization and members" title="Organization and members"><Users /></Link>
      </Button>
      <Button variant="ghost" size="icon" aria-label="Sign out" title={`Sign out ${me?.email ?? ''}`} onClick={() => { posthog.reset(); supabase!.auth.signOut() }}>
        <LogOut />
      </Button>
    </div>
  )
}

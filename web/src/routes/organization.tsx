import { useQuery } from '@tanstack/react-query'
import { Trash2, UserPlus } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Field, Input, NativeSelect, PageHeader, Spinner } from '@/components/ui'
import { api, type Org } from '@/lib/api'
import { useAction } from '@/lib/hooks'

export function OrganizationPage() {
  const q = useQuery({ queryKey: ['org'], queryFn: () => api.get<Org>('/api/org') })
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [role, setRole] = useState('member')
  useEffect(() => { if (q.data) setName(q.data.name) }, [q.data])
  const rename = useAction(() => api.patch('/api/org', { name }), { success: 'Name saved' })
  const add = useAction(() => api.post('/api/org/members', { email, role }), { success: 'Member added', onSuccess: () => setEmail('') })
  const remove = useAction((id: string) => api.del(`/api/org/members/${id}`), { success: 'Member removed' })
  if (q.isLoading || !q.data) return <Spinner />
  const org = q.data
  const owner = org.role === 'owner'
  return (
    <div className="max-w-2xl">
      <PageHeader title="Organization" description="An organization holds your sites. Everyone in it can work on all of them." />
      <div className="flex flex-col gap-5">
        <Card>
          <CardContent className="pt-5">
            <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); rename.mutate() }}>
              <Field label="Name" className="flex-1"><Input value={name} onChange={(e) => setName(e.target.value)} disabled={!owner} /></Field>
              {owner && <Button type="submit" loading={rename.isPending} disabled={!name.trim() || name === org.name}>Save</Button>}
            </form>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Members</CardTitle>
            <CardDescription>Owners can change settings, budgets and members. To add someone, they need to have signed in to Kwil once.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            {org.members.map((m) => (
              <div key={m.user_id} className="flex items-center justify-between gap-2 rounded-md border p-2.5 text-sm" data-testid="member">
                <div className="min-w-0">
                  <div className="truncate font-medium">{m.email ?? m.name ?? 'Unknown'} {m.you && <span className="font-normal text-muted-foreground">(you)</span>}</div>
                </div>
                <div className="flex items-center gap-1">
                  <Badge variant={m.role === 'owner' ? 'default' : 'muted'}>{m.role}</Badge>
                  {owner && !m.you && <Button size="sm" variant="ghost" onClick={() => remove.mutate(m.user_id)} aria-label={`Remove ${m.email ?? 'member'}`}><Trash2 /></Button>}
                </div>
              </div>
            ))}
            {owner && (
              <form className="flex flex-col gap-2 sm:flex-row" onSubmit={(e) => { e.preventDefault(); add.mutate() }}>
                <Input type="email" placeholder="teammate@company.com" value={email} onChange={(e) => setEmail(e.target.value)} aria-label="Member email" required />
                <NativeSelect value={role} onChange={(e) => setRole(e.target.value)} className="sm:w-32" aria-label="Role">
                  <option value="member">Member</option>
                  <option value="owner">Owner</option>
                </NativeSelect>
                <Button type="submit" loading={add.isPending}><UserPlus /> Add</Button>
              </form>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  )
}

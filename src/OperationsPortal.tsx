import { FormEvent, useEffect, useMemo, useState } from 'react';
import { supabase } from './lib/supabase';

type Branch = { id: string; organization_id: string; name: string; capacity: number | null };
type Member = { id: string; member_number: string; first_name: string; last_name: string; status: string };
type Trainer = { id: string; display_name: string; branch_id: string };
type Payment = { id: string; member_id: string; membership_id: string | null; amount_minor: number; currency: string; payment_method: string; status: string; external_reference: string | null; notes: string | null; received_at: string };
type SessionRow = { id: string; member_id: string; trainer_id: string; scheduled_at: string; duration_minutes: number; price_minor: number; currency: string; status: string; notes: string | null };
type Membership = { id: string; member_id: string; plan_id: string; status: string; starts_at: string; ends_at: string; freeze_from: string | null; freeze_until: string | null };

const money = (minor: number, currency = 'EGP') => new Intl.NumberFormat(undefined, { style: 'currency', currency, maximumFractionDigits: 2 }).format(Number(minor || 0) / 100);
const dateTime = (value: string) => new Date(value).toLocaleString();

export default function OperationsPortal({ branches, members, trainers, plans, userId }: { branches: Branch[]; members: Member[]; trainers: Trainer[]; plans: { id: string; name: string }[]; userId: string }) {
  const [branchId, setBranchId] = useState(branches[0]?.id || '');
  const [tab, setTab] = useState<'memberships' | 'finance' | 'training'>('memberships');
  const [payments, setPayments] = useState<Payment[]>([]);
  const [sessions, setSessions] = useState<SessionRow[]>([]);
  const [memberships, setMemberships] = useState<Membership[]>([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [paymentForm, setPaymentForm] = useState({ member_id: '', membership_id: '', amount: '', method: 'cash', status: 'paid', reference: '', notes: '' });
  const [sessionForm, setSessionForm] = useState({ member_id: '', trainer_id: '', scheduled_at: '', duration: '60', price: '0', notes: '' });
  const branch = branches.find(item => item.id === branchId) || branches[0];
  const branchTrainers = useMemo(() => trainers.filter(item => item.branch_id === branch?.id), [trainers, branch?.id]);
  const branchMembers = useMemo(() => members.filter(item => item.status === 'active'), [members]);

  async function load() {
    if (!branch) return;
    setBusy(true); setError('');
    const [p, s, m] = await Promise.all([
      supabase.from('payments').select('*').eq('branch_id', branch.id).order('received_at', { ascending: false }).limit(200),
      supabase.from('personal_training_sessions').select('*').eq('branch_id', branch.id).order('scheduled_at', { ascending: true }).limit(200),
      supabase.from('memberships').select('id,member_id,plan_id,status,starts_at,ends_at,freeze_from,freeze_until').eq('branch_id', branch.id).order('created_at', { ascending: false }).limit(300),
    ]);
    const failed = p.error || s.error || m.error;
    if (failed) setError(failed.message);
    setPayments((p.data || []) as Payment[]);
    setSessions((s.data || []) as SessionRow[]);
    setMemberships((m.data || []) as Membership[]);
    setBusy(false);
  }

  useEffect(() => { void load(); }, [branchId, branches.length]);

  useEffect(() => {
    if (paymentForm.member_id) {
      const match = memberships.find(item => item.member_id === paymentForm.member_id && item.status === 'active');
      setPaymentForm(value => ({ ...value, membership_id: match?.id || '' }));
    }
  }, [paymentForm.member_id, memberships]);

  async function recordPayment(event: FormEvent) {
    event.preventDefault();
    if (!branch || !paymentForm.member_id || Number(paymentForm.amount) <= 0) return;
    setBusy(true); setNotice(''); setError('');
    const { error: insertError } = await supabase.from('payments').insert({
      organization_id: branch.organization_id, branch_id: branch.id, member_id: paymentForm.member_id,
      membership_id: paymentForm.membership_id || null, amount_minor: Math.round(Number(paymentForm.amount) * 100),
      currency: 'EGP', payment_method: paymentForm.method, status: paymentForm.status,
      external_reference: paymentForm.reference.trim() || null, notes: paymentForm.notes.trim() || null, received_by: userId,
    });
    setBusy(false);
    if (insertError) { setError(insertError.message); return; }
    setNotice('Payment recorded.');
    setPaymentForm({ member_id: '', membership_id: '', amount: '', method: 'cash', status: 'paid', reference: '', notes: '' });
    await load();
  }

  async function createSession(event: FormEvent) {
    event.preventDefault();
    if (!branch || !sessionForm.member_id || !sessionForm.trainer_id || !sessionForm.scheduled_at) return;
    setBusy(true); setNotice(''); setError('');
    const { error: insertError } = await supabase.from('personal_training_sessions').insert({
      organization_id: branch.organization_id, branch_id: branch.id, member_id: sessionForm.member_id,
      trainer_id: sessionForm.trainer_id, scheduled_at: new Date(sessionForm.scheduled_at).toISOString(),
      duration_minutes: Number(sessionForm.duration), price_minor: Math.round(Number(sessionForm.price || 0) * 100),
      currency: 'EGP', notes: sessionForm.notes.trim() || null, created_by: userId,
    });
    setBusy(false);
    if (insertError) { setError(insertError.message); return; }
    setNotice('Personal training session scheduled.');
    setSessionForm({ member_id: '', trainer_id: '', scheduled_at: '', duration: '60', price: '0', notes: '' });
    await load();
  }

  async function updateSession(id: string, status: string) {
    setBusy(true); setNotice(''); setError('');
    const { error: updateError } = await supabase.from('personal_training_sessions').update({ status, updated_at: new Date().toISOString() }).eq('id', id);
    setBusy(false);
    if (updateError) setError(updateError.message); else { setNotice('Session status updated.'); await load(); }
  }

  async function updateMembership(item: Membership, action: 'extend' | 'freeze' | 'resume' | 'cancel') {
    if (!branch) return;
    const now = new Date();
    const currentEnd = new Date(item.ends_at);
    let patch: Record<string, any> = { updated_at: now.toISOString() };
    if (action === 'extend') {
      const base = currentEnd > now ? currentEnd : now;
      base.setDate(base.getDate() + 30);
      patch = { ...patch, status: 'active', ends_at: base.toISOString() };
    } else if (action === 'freeze') {
      const base = currentEnd > now ? currentEnd : now;
      base.setDate(base.getDate() + 7);
      patch = { ...patch, status: 'frozen', ends_at: base.toISOString(), freeze_from: now.toISOString(), freeze_until: new Date(now.getTime() + 7 * 86400000).toISOString() };
    } else if (action === 'resume') {
      const freezeStart = item.freeze_from ? new Date(item.freeze_from) : null;
      const freezeEnd = item.freeze_until ? new Date(item.freeze_until) : null;
      const plannedDays = freezeStart && freezeEnd
        ? Math.max(1, Math.ceil((freezeEnd.getTime() - freezeStart.getTime()) / 86400000))
        : 0;
      const elapsedDays = freezeStart && plannedDays
        ? Math.min(plannedDays, Math.max(1, Math.ceil((now.getTime() - freezeStart.getTime()) / 86400000)))
        : plannedDays;
      const unusedDays = Math.max(0, plannedDays - elapsedDays);
      const resumedEnd = new Date(item.ends_at);
      resumedEnd.setDate(resumedEnd.getDate() - unusedDays);
      patch = { ...patch, status: 'active', ends_at: resumedEnd.toISOString(), freeze_from: null, freeze_until: null };
    } else {
      patch.status = 'cancelled';
    }
    setBusy(true); setNotice(''); setError('');
    const { error: updateError } = await supabase.from('memberships').update(patch).eq('id', item.id).eq('branch_id', branch.id);
    if (updateError) { setBusy(false); setError(updateError.message); return; }
    const { error: eventError } = await supabase.from('membership_events').insert({
      organization_id: branch.organization_id, membership_id: item.id, event_type: action === 'extend' ? 'renewed' : action === 'freeze' ? 'frozen' : action === 'resume' ? 'resumed' : 'cancelled',
      actor_user_id: userId, reason: action === 'extend' ? 'Admin extended membership by 30 days' : 'Admin updated membership status',
      metadata: { action, days: action === 'extend' ? 30 : action === 'freeze' ? 7 : null }
    });
    setBusy(false);
    setNotice(eventError ? 'Membership updated; event history could not be recorded: ' + eventError.message : 'Membership updated successfully.');
    await load();
  }

  async function updatePayment(id: string, status: string) {
    setBusy(true); setNotice(''); setError('');
    const { error: updateError } = await supabase.from('payments').update({ status }).eq('id', id);
    setBusy(false);
    if (updateError) setError(updateError.message); else { setNotice('Payment status updated.'); await load(); }
  }

  const memberName = (id: string) => {
    const item = members.find(row => row.id === id);
    return item ? item.first_name + ' ' + item.last_name + ' · ' + item.member_number : 'Member';
  };
  const trainerName = (id: string) => branchTrainers.find(row => row.id === id)?.display_name || 'Trainer';
  const revenue = payments.filter(item => item.status === 'paid').reduce((sum, item) => sum + Number(item.amount_minor), 0);

  if (!branches.length) return <section className="panel table-panel"><h2>Operations</h2><p>No branch is available for your account.</p></section>;

  return <div className="settings-grid">
    <section className="panel table-panel" style={{ gridColumn: '1 / -1' }}>
      <div className="panel-heading"><div><h2>Gym operations</h2><p>Record payments and manage personal training sessions by branch.</p></div><div style={{ display: 'flex', gap: 8, alignItems: 'center' }}><select aria-label="Branch" value={branch?.id || ''} onChange={e => setBranchId(e.target.value)}>{branches.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select><button className="button secondary" onClick={() => void load()} disabled={busy}>Refresh</button></div></div>
      <div style={{ display: 'flex', gap: 8, margin: '14px 0' }}><button className={tab === 'memberships' ? 'button primary' : 'button secondary'} onClick={() => setTab('memberships')}>Memberships</button><button className={tab === 'finance' ? 'button primary' : 'button secondary'} onClick={() => setTab('finance')}>Payments & finance</button><button className={tab === 'training' ? 'button primary' : 'button secondary'} onClick={() => setTab('training')}>Personal training</button></div>
      {notice && <p className="notice good">{notice}</p>}{error && <p className="notice bad">{error}</p>}
      {tab === 'memberships' && <>
        <div className="stats"><article className="panel stat"><span>Membership records</span><strong>{memberships.length}</strong><small>For the selected branch</small></article><article className="panel stat"><span>Active</span><strong>{memberships.filter(item => item.status === 'active').length}</strong><small>Current active memberships</small></article><article className="panel stat"><span>Expiring in 30 days</span><strong>{memberships.filter(item => item.status === 'active' && new Date(item.ends_at) <= new Date(Date.now() + 30 * 86400000) && new Date(item.ends_at) >= new Date()).length}</strong><small>Renewal follow-up needed</small></article></div>
        <h3>Membership lifecycle</h3><div className="table-wrap"><table><thead><tr><th>MEMBER</th><th>PLAN</th><th>STARTS</th><th>ENDS</th><th>STATUS</th><th>MANAGEMENT</th></tr></thead><tbody>{memberships.map(item => <tr key={item.id}><td>{memberName(item.member_id)}</td><td>{plans.find(plan => plan.id === item.plan_id)?.name || 'Membership plan'}</td><td>{new Date(item.starts_at).toLocaleDateString()}</td><td>{new Date(item.ends_at).toLocaleDateString()}</td><td>{item.status}</td><td>{item.status !== 'cancelled' && item.status !== 'expired' && <><button className="text-button" disabled={busy} onClick={() => void updateMembership(item, 'extend')}>+30 days</button>{item.status === 'frozen' ? <button className="text-button" disabled={busy} onClick={() => void updateMembership(item, 'resume')}>Resume</button> : <button className="text-button" disabled={busy} onClick={() => void updateMembership(item, 'freeze')}>Freeze 7 days</button>}<button className="text-button" disabled={busy} onClick={() => { if (window.confirm('Cancel this membership?')) void updateMembership(item, 'cancel'); }}>Cancel</button></>}</td></tr>)}{!memberships.length && <tr><td colSpan={6} className="empty">No membership records for this branch.</td></tr>}</tbody></table></div>
      </>}
      {tab === 'finance' && <>
        <div className="stats"><article className="panel stat"><span>Paid revenue · this loaded period</span><strong>{money(revenue)}</strong><small>Recorded paid transactions in the latest 200 rows</small></article><article className="panel stat"><span>Transactions</span><strong>{payments.length}</strong><small>Latest 200 payment records</small></article><article className="panel stat"><span>Pending</span><strong>{payments.filter(item => item.status === 'pending').length}</strong><small>Awaiting confirmation</small></article></div>
        <h3>Record a payment</h3>
        <form onSubmit={recordPayment} className="form-grid">
          <label>Member<select required value={paymentForm.member_id} onChange={e => setPaymentForm(v => ({ ...v, member_id: e.target.value }))}><option value="">Choose member</option>{branchMembers.map(item => <option key={item.id} value={item.id}>{item.first_name} {item.last_name} · {item.member_number}</option>)}</select></label>
          <label>Related membership<select value={paymentForm.membership_id} onChange={e => setPaymentForm(v => ({ ...v, membership_id: e.target.value }))}><option value="">Not linked</option>{memberships.filter(item => item.member_id === paymentForm.member_id).map(item => <option key={item.id} value={item.id}>{item.status} · {new Date(item.starts_at).toLocaleDateString()} – {new Date(item.ends_at).toLocaleDateString()}</option>)}</select></label>
          <label>Amount (EGP)<input required type="number" min="0.01" step="0.01" value={paymentForm.amount} onChange={e => setPaymentForm(v => ({ ...v, amount: e.target.value }))} /></label>
          <label>Method<select value={paymentForm.method} onChange={e => setPaymentForm(v => ({ ...v, method: e.target.value }))}><option value="cash">Cash</option><option value="card">Card / Visa</option><option value="instapay">Instapay</option><option value="bank_transfer">Bank transfer</option><option value="other">Other</option></select></label>
          <label>Status<select value={paymentForm.status} onChange={e => setPaymentForm(v => ({ ...v, status: e.target.value }))}><option value="paid">Paid</option><option value="pending">Pending</option></select></label>
          <label>Reference<input maxLength={160} value={paymentForm.reference} onChange={e => setPaymentForm(v => ({ ...v, reference: e.target.value }))} placeholder="Transaction / receipt reference" /></label>
          <label style={{ gridColumn: '1 / -1' }}>Notes<textarea rows={2} maxLength={1000} value={paymentForm.notes} onChange={e => setPaymentForm(v => ({ ...v, notes: e.target.value }))} /></label>
          <button className="button primary" disabled={busy || !paymentForm.member_id}>{busy ? 'Saving…' : 'Record payment'}</button>
        </form>
        <h3>Recent transactions</h3><div className="table-wrap"><table><thead><tr><th>DATE</th><th>MEMBER</th><th>AMOUNT</th><th>METHOD</th><th>REFERENCE</th><th>STATUS</th><th>ACTION</th></tr></thead><tbody>{payments.map(item => <tr key={item.id}><td>{dateTime(item.received_at)}</td><td>{memberName(item.member_id)}</td><td>{money(item.amount_minor, item.currency)}</td><td>{item.payment_method}</td><td>{item.external_reference || '—'}</td><td>{item.status}</td><td>{item.status === 'paid' ? <button className="text-button" disabled={busy} onClick={() => void updatePayment(item.id, 'refunded')}>Mark refunded</button> : item.status === 'pending' ? <button className="text-button" disabled={busy} onClick={() => void updatePayment(item.id, 'paid')}>Confirm paid</button> : '—'}</td></tr>)}{!payments.length && <tr><td colSpan={7} className="empty">No payment records yet.</td></tr>}</tbody></table></div>
      </>}
      {tab === 'training' && <>
        <h3>Schedule a personal training session</h3>
        <form onSubmit={createSession} className="form-grid">
          <label>Member<select required value={sessionForm.member_id} onChange={e => setSessionForm(v => ({ ...v, member_id: e.target.value }))}><option value="">Choose member</option>{branchMembers.map(item => <option key={item.id} value={item.id}>{item.first_name} {item.last_name} · {item.member_number}</option>)}</select></label>
          <label>Trainer<select required value={sessionForm.trainer_id} onChange={e => setSessionForm(v => ({ ...v, trainer_id: e.target.value }))}><option value="">Choose trainer</option>{branchTrainers.map(item => <option key={item.id} value={item.id}>{item.display_name}</option>)}</select></label>
          <label>Date & time<input required type="datetime-local" value={sessionForm.scheduled_at} onChange={e => setSessionForm(v => ({ ...v, scheduled_at: e.target.value }))} /></label>
          <label>Duration (minutes)<input required type="number" min="15" max="240" step="15" value={sessionForm.duration} onChange={e => setSessionForm(v => ({ ...v, duration: e.target.value }))} /></label>
          <label>Price (EGP)<input type="number" min="0" step="0.01" value={sessionForm.price} onChange={e => setSessionForm(v => ({ ...v, price: e.target.value }))} /></label>
          <label>Notes<input maxLength={1000} value={sessionForm.notes} onChange={e => setSessionForm(v => ({ ...v, notes: e.target.value }))} /></label>
          <button className="button primary" disabled={busy || !branchTrainers.length || !sessionForm.member_id}>{busy ? 'Saving…' : 'Schedule session'}</button>
        </form>
        <h3>Training schedule</h3><div className="table-wrap"><table><thead><tr><th>DATE</th><th>MEMBER</th><th>TRAINER</th><th>DURATION</th><th>PRICE</th><th>STATUS</th><th>UPDATE</th></tr></thead><tbody>{sessions.map(item => <tr key={item.id}><td>{dateTime(item.scheduled_at)}</td><td>{memberName(item.member_id)}</td><td>{trainerName(item.trainer_id)}</td><td>{item.duration_minutes} min</td><td>{money(item.price_minor, item.currency)}</td><td>{item.status}</td><td>{item.status === 'booked' ? <><button className="text-button" disabled={busy} onClick={() => void updateSession(item.id, 'completed')}>Complete</button><button className="text-button" disabled={busy} onClick={() => void updateSession(item.id, 'cancelled')}>Cancel</button><button className="text-button" disabled={busy} onClick={() => void updateSession(item.id, 'no_show')}>No-show</button></> : '—'}</td></tr>)}{!sessions.length && <tr><td colSpan={7} className="empty">No personal training sessions scheduled.</td></tr>}</tbody></table></div>
      </>}
    </section>
  </div>;
}

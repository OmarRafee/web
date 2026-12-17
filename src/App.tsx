import { useEffect, useState, type FormEvent } from 'react';
import type { Session } from '@supabase/supabase-js';
import AdminPortal from './AdminPortal';
import MemberPortal from './MemberPortal';
import { supabase } from './lib/supabase';
import './member.css';

type Access = 'checking' | 'staff' | 'member' | 'both' | 'unlinked';

function PasswordScreen({ mode, onComplete }: { mode: 'recovery' | 'forced'; onComplete: () => void }) {
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  async function submit(event: FormEvent) {
    event.preventDefault();
    setError(''); setSuccess('');
    if (password.length < 10) { setError('Use at least 10 characters for your new password.'); return; }
    if (password !== confirm) { setError('The passwords do not match.'); return; }
    setBusy(true);
    try {
      const changed = await supabase.auth.updateUser({ password });
      if (changed.error) { setError(changed.error.message); return; }
      const completed = await supabase.functions.invoke('complete-member-password-change');
      if (completed.error || completed.data?.error) {
        setError(completed.data?.error || completed.error?.message || 'Could not complete the password update. Please try again.');
        return;
      }
      const refreshed = await supabase.auth.refreshSession();
      if (refreshed.error) { setError(refreshed.error.message); return; }
      setSuccess('Your password has been updated.');
      onComplete();
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Could not update your password. Please try again.');
    } finally {
      setBusy(false);
    }
  }
  async function signOut(){const {error}=await supabase.auth.signOut({scope:'local'});if(error)setError(error.message);}
  return <main className="center"><form className="auth-card" onSubmit={submit}>
    <div className="brand-mark">G</div><p className="eyebrow">GYMOS ACCOUNT SECURITY</p>
    <h1>{mode === 'forced' ? 'Change your temporary password' : 'Choose a new password'}</h1>
    <p className="muted">{mode === 'forced' ? 'Your gym administrator reset your password. Set a private password now before continuing to GymOS.' : 'Choose a new password to finish recovering your GymOS account.'}</p>
    {error && <p className="notice bad">{error}</p>}{success && <p className="notice good">{success}</p>}
    <label>New password<input type="password" autoComplete="new-password" minLength={10} required value={password} onChange={e => setPassword(e.target.value)} /></label>
    <label>Confirm new password<input type="password" autoComplete="new-password" minLength={10} required value={confirm} onChange={e => setConfirm(e.target.value)} /></label>
    <button className="button primary" disabled={busy}>{busy ? 'Updating password…' : 'Save new password'}</button>
    <button type="button" className="text-button" onClick={() => void signOut()}>Sign out</button>
  </form></main>;
}

export default function App() {
  const [session,setSession]=useState<Session|null>(null);
  const [access,setAccess]=useState<Access>('checking');
  const [choice,setChoice]=useState<'staff'|'member'|null>(null);
  const [isOwner,setIsOwner]=useState(false);
  const [recoveryMode,setRecoveryMode]=useState(false);
  const [securityRefresh,setSecurityRefresh]=useState(0);
  async function signOut(){
    const {error}=await supabase.auth.signOut({scope:'local'});
    if(error) console.error('GymOS sign out failed:',error.message);
    setSession(null);setChoice(null);setAccess('checking');setRecoveryMode(false);
  }
  useEffect(()=>{
    const {data:{subscription}}=supabase.auth.onAuthStateChange((event,current)=>{
      setSession(current);
      if(event==='PASSWORD_RECOVERY') setRecoveryMode(true);
      if(event==='SIGNED_IN' && window.sessionStorage.getItem('gymos-phone-password-recovery') === '1') {
        window.sessionStorage.removeItem('gymos-phone-password-recovery');
        setRecoveryMode(true);
      }
      if(event==='SIGNED_OUT') setRecoveryMode(false);
    });
    return ()=>subscription.unsubscribe();
  },[]);
  useEffect(()=>{
    let alive=true;
    async function check(){
      if(!session){setAccess('checking');return;}
      setAccess('checking');
      const [staff,member]=await Promise.all([
        supabase.from('organization_users').select('id,role').eq('user_id',session.user.id).eq('status','active').limit(10),
        supabase.from('member_user_links').select('member_id').eq('user_id',session.user.id).is('revoked_at',null).limit(1)
      ]);
      if(!alive)return;
      const hasStaff=Boolean(staff.data?.length),hasMember=Boolean(member.data?.length);
      const owner=Boolean(staff.data?.some(row=>row.role==='owner'));
      setIsOwner(owner);
      setAccess(hasStaff&&hasMember?'both':hasStaff?'staff':hasMember?'member':'unlinked');
      setChoice(null);
    }
    void check();
    return ()=>{alive=false;};
  },[session?.user.id,securityRefresh]);
  if(recoveryMode && session) return <PasswordScreen mode="recovery" onComplete={()=>{setRecoveryMode(false);setSecurityRefresh(v=>v+1);}}/>;
  if(session?.user.app_metadata?.force_password_change === true) return <PasswordScreen mode="forced" onComplete={()=>setSecurityRefresh(v=>v+1)}/>;
  if(!session)return <AdminPortal/>;
  if(access==='checking')return <div className="center"><div className="auth-card">Loading your GymOS workspace…</div></div>;
  if(access==='member'||access==='unlinked')return <MemberPortal session={session}/>;
  // Non-owner staff and members never receive a workspace selector.
  if(access==='staff' && !isOwner)return <AdminPortal/>;
  if(access==='both' && !isOwner)return <MemberPortal session={session}/>;
  if((access==='both'||access==='staff') && isOwner && choice==='staff')return <><button className="portal-switch" onClick={()=>setChoice(null)}>← Switch workspace</button><AdminPortal/></>;
  if((access==='both'||access==='staff') && isOwner && choice==='member')return <><button className="portal-switch" onClick={()=>setChoice(null)}>← Switch workspace</button><MemberPortal session={session}/></>;
  if((access==='both'||access==='staff') && isOwner)return <div className="portal-choice"><div className="portal-choice-card"><div className="brand-mark">G</div><p className="eyebrow">GYMOS ADMIN</p><h1>Choose your workspace</h1><p className="muted">Select Gym Management or the Member Experience.</p><button className="button primary" onClick={()=>setChoice('staff')}>Gym management</button><button className="button secondary" onClick={()=>setChoice('member')}>Member experience</button><button className="text-button" onClick={()=>void signOut()}>Sign out</button></div></div>;
}

import { useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import AdminPortal from './AdminPortal';
import MemberPortal from './MemberPortal';
import { supabase } from './lib/supabase';
import './member.css';

type Access = 'checking' | 'staff' | 'member' | 'both' | 'unlinked';
export default function App() {
  const [session,setSession]=useState<Session|null>(null);
  const [access,setAccess]=useState<Access>('checking');
  const [choice,setChoice]=useState<'staff'|'member'|null>(null);
  useEffect(()=>{
    supabase.auth.getSession().then(({data})=>setSession(data.session));
    const {data:{subscription}}=supabase.auth.onAuthStateChange((_event,current)=>setSession(current));
    return ()=>subscription.unsubscribe();
  },[]);
  useEffect(()=>{
    let alive=true;
    async function check(){
      if(!session){setAccess('checking');return;}
      setAccess('checking');
      const [staff,member]=await Promise.all([
        supabase.from('organization_users').select('id').eq('user_id',session.user.id).eq('status','active').limit(1),
        supabase.from('member_user_links').select('member_id').eq('user_id',session.user.id).is('revoked_at',null).limit(1)
      ]);
      if(!alive)return;
      const hasStaff=Boolean(staff.data?.length),hasMember=Boolean(member.data?.length);
      setAccess(hasStaff&&hasMember?'both':hasStaff?'staff':hasMember?'member':'unlinked');
      setChoice(null);
    }
    void check();
    return ()=>{alive=false;};
  },[session?.user.id]);
  if(!session)return <AdminPortal/>;
  if(access==='checking')return <div className="center"><div className="auth-card">Loading your GymOS workspace…</div></div>;
  if(access==='staff')return <AdminPortal/>;
  if(access==='member'||access==='unlinked')return <MemberPortal session={session}/>;
  if(choice==='staff')return <><button className="portal-switch" onClick={()=>setChoice(null)}>← Switch workspace</button><AdminPortal/></>;
  if(choice==='member')return <><button className="portal-switch" onClick={()=>setChoice(null)}>← Switch workspace</button><MemberPortal session={session}/></>;
  return <div className="portal-choice"><div className="portal-choice-card"><div className="brand-mark">G</div><p className="eyebrow">GYMOS WORKSPACE</p><h1>Where would you like to go?</h1><p className="muted">This account has both staff and member access.</p><button className="button primary" onClick={()=>setChoice('staff')}>Gym management</button><button className="button secondary" onClick={()=>setChoice('member')}>Member experience</button><button className="text-button" onClick={()=>void supabase.auth.signOut()}>Sign out</button></div></div>;
}

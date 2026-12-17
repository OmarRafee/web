import { useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from './lib/supabase';
import { QRCodeSVG } from 'qrcode.react';

type Member={id:string;organization_id:string;first_name:string;last_name:string;member_number:string;status:string;home_branch_id:string|null};
type Page='Home'|'Membership'|'Classes'|'Progress'|'InBody'|'My Pass'|'Goals'|'Guests'|'Updates'|'Feedback'|'Profile';
const pages:Page[]=['Home','My Pass','Membership','Classes','Progress','InBody','Goals','Guests','Updates','Feedback','Profile'];
const box:any={background:'#fff',border:'1px solid #e7eee8',borderRadius:17,padding:20,boxShadow:'0 8px 30px #17251b08'};
const field:any={width:'100%',height:43,border:'1px solid #dfe8e1',borderRadius:10,padding:'0 12px',background:'#fbfdfb',color:'#18231f',marginTop:7};
const button:any={border:0,borderRadius:10,padding:'11px 15px',background:'#182b20',color:'#fff',fontWeight:700,cursor:'pointer'};
const secondary:any={...button,background:'#edf4ed',color:'#294d35'};
const muted:any={color:'#78877e',fontSize:13,lineHeight:1.6};
const small:any={fontSize:10,letterSpacing:1.1,fontWeight:800,color:'#7b8b80'};
const date=(v:string)=>new Date(v).toLocaleDateString(undefined,{day:'numeric',month:'short',year:'numeric'});
const displayEgyptianPhone=(value?:string|null)=>{if(!value)return '—';const d=value.replace(/\D/g,'');return /^201[0125]\d{8}$/.test(d)?'0'+d.slice(2):value;};
export default function MemberPortal({session}:{session:Session}){
 const [page,setPage]=useState<Page>('Home'),[member,setMember]=useState<Member|null>(null),[gym,setGym]=useState('GymOS'),[currency,setCurrency]=useState('EGP'),[navOpen,setNavOpen]=useState(false),[accountState,setAccountState]=useState<'pending'|'rejected'|null>(null);
 const [occupancy,setOccupancy]=useState<any>(null),[memberships,setMemberships]=useState<any[]>([]),[plans,setPlans]=useState<any[]>([]),[classes,setClasses]=useState<any[]>([]),[bookings,setBookings]=useState<any[]>([]),[portalDataReady,setPortalDataReady]=useState(false);
 const [workouts,setWorkouts]=useState<any[]>([]),[exercises,setExercises]=useState<any[]>([]),[attendance,setAttendance]=useState<any[]>([]),[inbody,setInbody]=useState<any[]>([]),[goals,setGoals]=useState<any[]>([]),[guests,setGuests]=useState<any[]>([]),[updates,setUpdates]=useState<any[]>([]);
 const [notice,setNotice]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false),[pass,setPass]=useState(''),[passExpiresAt,setPassExpiresAt]=useState<number|null>(null),[passSecondsLeft,setPassSecondsLeft]=useState(0);
 const [guest,setGuest]=useState({name:'',phone:'',date:new Date().toISOString().slice(0,10)}),[goal,setGoal]=useState({title:'',type:'attendance',current:'0',target:'',unit:'days',date:''}),[feedback,setFeedback]=useState({category:'app',rating:5,message:''}),[workout,setWorkout]=useState({id:'',weight:'',reps:'',sets:'3'}),[freezeDays,setFreezeDays]=useState(7);
 const [newPassword,setNewPassword]=useState(''),[confirmPassword,setConfirmPassword]=useState(''),[passwordBusy,setPasswordBusy]=useState(false);
 useEffect(()=>{void load();},[session.user.id]);
 useEffect(()=>{
  if(page!=='My Pass'||!member||!portalDataReady)return;
  setPass('');setPassExpiresAt(null);setPassSecondsLeft(0);
  void generatePass();
 },[page,member?.id,member?.status,portalDataReady,active?.id,attendance[0]?.id]);
 useEffect(()=>{if(!passExpiresAt)return;const timer=window.setInterval(()=>setPassSecondsLeft(Math.max(0,Math.ceil((passExpiresAt-Date.now())/1000))),500);return()=>window.clearInterval(timer);},[passExpiresAt]);
 async function load(){
  setPortalDataReady(false);
  setError('');
  setAccountState(null);
  let linkedMemberId: string | null = null;
  const approved = await supabase.rpc('claim_approved_member_account');
  if (!approved.error && approved.data) {
   linkedMemberId = approved.data as string;
  } else {
   const {data:request}=await supabase.from('member_account_requests').select('status,rejection_reason').eq('user_id',session.user.id).order('created_at',{ascending:false}).limit(1).maybeSingle();
   if(request?.status==='pending'){setMember(null);setAccountState('pending');return;}
   if(request?.status==='rejected'){setMember(null);setAccountState('rejected');setError(request.rejection_reason||'Your registration was not approved. Please contact the gym reception.');return;}
   const {data:legacyMemberId,error:linkError}=await supabase.rpc('link_member_by_verified_phone');
   if(linkError){
    setMember(null);
    const message=linkError.message||'Automatic member linking failed.';
    if(message.includes('NO_ACTIVE_MEMBER_FOR_PHONE')) setError('No active GymOS member record matches this mobile number. Ask the gym to check the phone number saved on your membership.');
    else if(message.includes('PHONE_MATCHES_MULTIPLE_GYMS')) setError('This mobile number matches more than one gym record. Contact the gym administrator to resolve the duplicate before signing in.');
    else if(message.includes('MEMBER_ALREADY_LINKED_TO_ANOTHER_ACCOUNT')) setError('This gym membership is already linked to another account. Contact the gym administrator if you believe this is a mistake.');
    else if(message.includes('PHONE_NOT_VERIFIED')) setError('Your account has not been approved yet, or the gym has not linked it to a membership.');
    else setError(message);
    return;
   }
   linkedMemberId = legacyMemberId as string;
  }
  if(!linkedMemberId){setMember(null);setError('Your approved gym membership could not be loaded. Contact the gym reception.');return;}
  const {data:link,error:le}=await supabase.from('member_user_links').select('member_id').eq('user_id',session.user.id).eq('member_id',linkedMemberId).is('revoked_at',null).maybeSingle();
  if(le){setError(le.message);return;} if(!link){setMember(null);setError('Gym membership linking could not be confirmed. Please sign out and try again.');return;}
  const {data:m,error:me}=await supabase.from('members').select('id,organization_id,first_name,last_name,member_number,status,home_branch_id').eq('id',link.member_id).maybeSingle();
  if(me||!m){setError(me?.message||'Member record not found.');return;} setMember(m);
  const [org,ms,pl,cs,bs,ex,wl,at,ib,gs,gl,an]=await Promise.all([
   supabase.from('organizations').select('name,currency,settings').eq('id',m.organization_id).maybeSingle(),
   supabase.from('memberships').select('id,status,starts_at,ends_at,freeze_until,membership_plans(name,guest_passes_per_period,freeze_days_per_period)').eq('member_id',m.id).order('starts_at',{ascending:false}),
   supabase.from('membership_plans').select('id,name,description,duration_days,price_minor,currency,guest_passes_per_period,freeze_days_per_period').eq('organization_id',m.organization_id).eq('is_active',true).order('price_minor'),
   supabase.from('classes').select('id,title,starts_at,ends_at,capacity,branches(name),trainers(display_name),class_types(name,description)').eq('organization_id',m.organization_id).eq('status','scheduled').gte('starts_at',new Date().toISOString()).order('starts_at').limit(40),
   supabase.from('class_bookings').select('id,status,classes(id,title,starts_at,ends_at)').eq('member_id',m.id).eq('status','booked').order('booked_at',{ascending:false}),
   supabase.from('workout_exercises').select('id,name,muscle_group').eq('organization_id',m.organization_id).eq('is_active',true).order('name'),
   supabase.from('workout_logs').select('id,exercise_id,performed_at,weight_kg,reps,sets,workout_exercises(name)').eq('member_id',m.id).order('performed_at',{ascending:false}).limit(100),
   supabase.from('attendance_events').select('id,event_type,occurred_at,source').eq('member_id',m.id).order('occurred_at',{ascending:false}).limit(150),
   supabase.from('inbody_measurements').select('*').eq('member_id',m.id).eq('member_visible',true).order('measured_at',{ascending:false}).limit(30),
   supabase.from('member_invitations').select('id,guest_name,guest_phone,visit_on,status,membership_id').eq('member_id',m.id).order('visit_on',{ascending:false}).limit(100),
   supabase.from('member_goals').select('id,title,goal_type,target_value,current_value,unit,target_date,status').eq('member_id',m.id).order('created_at',{ascending:false}),
   supabase.from('gym_announcements').select('id,title,body,starts_at,ends_at').eq('organization_id',m.organization_id).lte('starts_at',new Date().toISOString()).order('starts_at',{ascending:false}).limit(30)
  ]);
  if(org.data){setGym(String((org.data.settings as any)?.app_name||org.data.name||'GymOS'));setCurrency(org.data.currency||'EGP');}
  setMemberships(ms.data||[]);setPlans(pl.data||[]);setClasses(cs.data||[]);setBookings(bs.data||[]);setExercises(ex.data||[]);setWorkouts(wl.data||[]);setAttendance(at.data||[]);setInbody(ib.data||[]);setGuests(gs.data||[]);setGoals(gl.data||[]);setUpdates((an.data||[]).filter((x:any)=>!x.ends_at||new Date(x.ends_at)>new Date()));setPortalDataReady(true);
  if(m.home_branch_id){const {data}=await supabase.rpc('get_branch_occupancy',{p_branch_id:m.home_branch_id});setOccupancy((data||[])[0]||null);}
  if(ex.data?.length)setWorkout(v=>({...v,id:v.id||ex.data[0].id}));
 }
 const active=memberships.find(x=>x.status==='active'&&new Date(x.starts_at)<=new Date()&&new Date(x.ends_at)>=new Date());
 const attendanceDays=new Set(attendance.filter(x=>x.event_type==='check_in').map(x=>new Date(x.occurred_at).toDateString()));
 const pct=occupancy?.capacity?Math.min(100,Math.round(occupancy.inside_count/occupancy.capacity*100)):null;
 function msg(s:string,e=false){setNotice(e?'':s);setError(e?s:'');}
 async function generatePass(){
  if(!member)return;
  const currentlyInside=attendance[0]?.event_type==='check_in';
  if(member.status!=='active'&&!currentlyInside){msg('Your gym member record is inactive. Contact the gym reception for help.',true);return;}
  if(!active&&!currentlyInside){msg('An active subscription is required to generate an entry pass. Ask the gym reception to add or renew your plan.',true);return;}
  setBusy(true);setPass('');
  try{
   const r=await supabase.functions.invoke('member-qr');
   if(r.error){msg(r.error.message,true);return;}
   const qr=r.data?.qr;
   if(!qr){msg(r.data?.error||'The pass service did not return a QR credential.',true);return;}
   setPass(qr);setPassExpiresAt(Date.now()+30_000);setPassSecondsLeft(30);msg('Your secure one-time pass is ready.');
  }catch(error){
   msg(error instanceof Error?error.message:'Could not generate your pass. Please try again.',true);
  }finally{setBusy(false);}
 }
 async function run(fn:()=>any,success:string){
  setBusy(true);msg('');
  try{
   const r=await fn();
   if(r?.error)msg(r.error.message,true);
   else{msg(success);await load();}
  }catch(error){
   msg(error instanceof Error?error.message:'The request failed. Please try again.',true);
  }finally{setBusy(false);}
 }
 async function signOut(){
  if(busy)return;
  setBusy(true);
  try{
   const { error } = await supabase.auth.signOut({ scope: 'local' });
   if(error)throw error;
   setMember(null);setAccountState(null);setError('');setNotice('');
  }catch(error){setError(`Could not sign out: ${error instanceof Error?error.message:'Please try again.'}`);}
  finally{setBusy(false);}
 }
 async function changePassword(event:React.FormEvent<HTMLFormElement>){
  event.preventDefault();
  msg('');
  if(newPassword.length<10){msg('Use at least 10 characters for your new password.',true);return;}
  if(newPassword!==confirmPassword){msg('The new passwords do not match.',true);return;}
  setPasswordBusy(true);
  try{
   const {error:passwordError}=await supabase.auth.updateUser({password:newPassword});
   if(passwordError){msg(passwordError.message,true);return;}
   // Clear the one-time password-reset requirement after Supabase confirms the new password.
   const {data:completion,error:completionError}=await supabase.functions.invoke('complete-member-password-change');
   if(completionError||completion?.error){
    setNewPassword('');setConfirmPassword('');
    msg('Your password was updated, but the temporary-password requirement could not be cleared. Please try saving the new password again in a moment.',true);
    return;
   }
   const {error:refreshError}=await supabase.auth.refreshSession();
   setNewPassword('');setConfirmPassword('');
   if(refreshError){
    msg('Your password was changed. Please sign out and sign in again to refresh your account security status.',true);
    return;
   }
   msg('Your password has been changed successfully.');
  }catch(error){
   msg(error instanceof Error?error.message:'Could not update the password. Please try again.',true);
  }finally{setPasswordBusy(false);}
 }
 const card=(title:string,children:any)=><section style={box}><h2 style={{fontSize:18,margin:'0 0 14px',color:'#203329'}}>{title}</h2>{children}</section>;
 const input=(title:string,value:string,change:(v:string)=>void,placeholder:string,type='text')=><label style={{display:'block',fontSize:12,fontWeight:700,color:'#526158',marginBottom:10}}>{title}<input style={field} type={type} inputMode={type==='tel'?'tel':type==='number'?'decimal':undefined} autoComplete={type==='tel'?'tel':undefined} value={value} onChange={e=>change(e.target.value)} placeholder={placeholder}/></label>;
 const action=(title:string,fn:()=>void,secondaryMode=false)=><button style={secondaryMode?secondary:button} disabled={busy} onClick={fn}>{busy?'Please wait…':title}</button>;
 const money=(v:number,c:string)=>new Intl.NumberFormat(undefined,{style:'currency',currency:c||currency,maximumFractionDigits:0}).format(v/100);
 if(session.user.app_metadata?.force_password_change===true) return <main style={{minHeight:'100vh',display:'grid',placeItems:'center',padding:24,background:'#f4f7f3'}}><section style={{...box,maxWidth:460,width:'100%'}}><div style={{fontSize:38,marginBottom:12,textAlign:'center'}}>G</div><p style={small}>GYMOS ACCOUNT SECURITY</p><h1 style={{color:'#182b20'}}>Choose a new password</h1><p style={muted}>Your gym issued a temporary password. You must set your own password before continuing to the member portal.</p>{notice&&<p style={{color:'#315d37'}}>{notice}</p>}{error&&<p style={{color:'#a33'}}>{error}</p>}<form onSubmit={changePassword}><label style={{display:'block',fontSize:12,fontWeight:700,color:'#526158',marginBottom:10}}>New password<input style={field} type="password" autoComplete="new-password" minLength={10} required value={newPassword} onChange={e=>setNewPassword(e.target.value)} placeholder="At least 10 characters"/></label><label style={{display:'block',fontSize:12,fontWeight:700,color:'#526158',marginBottom:10}}>Confirm new password<input style={field} type="password" autoComplete="new-password" minLength={10} required value={confirmPassword} onChange={e=>setConfirmPassword(e.target.value)} placeholder="Enter the new password again"/></label><button style={button} type="submit" disabled={passwordBusy}>{passwordBusy?'Updating password…':'Save new password'}</button></form><p style={muted}>You cannot skip this step. Your new password is private and is never shown to gym staff.</p></section></main>;
 if(accountState) return <main style={{minHeight:'100vh',display:'grid',placeItems:'center',padding:24,background:'#f4f7f3'}}><section style={{...box,maxWidth:460,width:'100%',textAlign:'center'}}><div style={{fontSize:38,marginBottom:12}}>G</div><p style={small}>GYMOS MEMBER ACCESS</p><h1 style={{color:'#182b20'}}>{accountState==='pending'?'Registration awaiting approval':'Registration not approved'}</h1><p style={muted}>{accountState==='pending'?'Your account has been created successfully. A gym administrator must approve your membership before any personal gym information or features become available.':'Your registration was rejected or could not be matched. Please contact the gym reception for help.'}</p>{error&&<p style={{...muted,color:'#a33'}}>{error}</p>}<div style={{display:'flex',gap:10,justifyContent:'center',marginTop:18}}><button style={secondary} onClick={()=>void load()}>Check approval</button><button style={button} disabled={busy} onClick={()=>void signOut()}>Sign out</button></div></section></main>;
 if(!member)return <div style={{maxWidth:500,margin:'60px auto',padding:24,...box}}><h1 style={{color:'#203329'}}>Gym membership not linked</h1><p style={muted}>Your account must be approved by the gym and linked to an active membership before you can access the member portal.</p>{error&&<p style={{color:'#b33'}}>{error}</p>}<button style={secondary} onClick={()=>void signOut()}>Sign out</button></div>;
 
 return <div className="member-shell">{navOpen&&<button type="button" className="member-nav-scrim" aria-label="Close navigation" onClick={()=>setNavOpen(false)}/>}<aside className={`member-sidebar ${navOpen?'open':''}`}><div className="member-brand"><span className="member-mark">G</span><span>{gym}<small>MEMBER SPACE</small></span></div><div className="member-identity"><b>{member.first_name} {member.last_name}</b><small>MEMBER · {member.member_number}</small></div><nav>{pages.map(p=><button key={p} className={page===p?'member-nav active':'member-nav'} onClick={()=>{setPage(p);setNavOpen(false);}}>{p}</button>)}</nav><button className="member-signout" onClick={()=>void signOut()}>Sign out</button></aside>
 <main className="member-main"><header className="member-top"><button type="button" className="member-menu-button" aria-label="Open navigation" aria-expanded={navOpen} onClick={()=>setNavOpen(v=>!v)}>{navOpen?'×':'☰'}</button><div><span style={small}>{gym.toUpperCase()} · MEMBER PORTAL</span><h1>{page}</h1></div><span>{displayEgyptianPhone(session.user.phone)}</span></header><div className="member-content">{notice&&<div className="member-message">{notice}</div>}{error&&<div className="member-error">{error}</div>}
 {page==='Home'&&<><div className="member-welcome"><div><span style={small}>YOUR TRAINING STARTS HERE</span><h2>Welcome back, {member.first_name}.</h2><p>Here’s your gym at a glance.</p></div><b>LIVE GYM DATA</b></div><div className="member-stats"><div style={box}><small>ACTIVE MEMBERSHIP</small><strong>{active?.membership_plans?.name||'No active plan'}</strong><p>{active?'Ends '+date(active.ends_at):'Contact your gym team'}</p></div><div style={box}><small>INSIDE RIGHT NOW</small><strong>{occupancy?.inside_count??'—'}{occupancy?.capacity?' / '+occupancy.capacity:''}</strong><p>{pct===null?'Capacity not configured':pct+'% of branch capacity'}</p></div><div style={box}><small>VISIT DAYS</small><strong>{attendanceDays.size}</strong><p>Recorded attendance days</p></div></div><div className="member-grid"><div style={{display:'grid',gap:16}}>{card('Gym updates',updates.slice(0,3).map(x=><div className="member-list-row" key={x.id}><b>{x.title}</b><p>{x.body}</p></div>))}{card('Upcoming classes',classes.slice(0,3).map(x=><div className="member-list-row" key={x.id}><b>{x.title}</b><p style={muted}>{date(x.starts_at)} · {x.branches?.name||gym}</p></div>))}</div><div style={{display:'grid',gap:16}}>{card('Your membership',active?<><b>{active.membership_plans?.name}</b><p style={muted}>Valid through {date(active.ends_at)}</p></>:<p style={muted}>No active membership.</p>)}{card('Quick access',pages.slice(1).map(p=><button key={p} style={{...secondary,margin:'4px'}} onClick={()=>setPage(p)}>{p}</button>))}</div></div></>}
 {page==='Membership'&&<div className="member-grid"><div>{card('Membership history',memberships.map(m=><div className="member-list-row" key={m.id}><b>{m.membership_plans?.name||'Gym plan'} · {m.status}</b><p style={muted}>{date(m.starts_at)} – {date(m.ends_at)}</p>{m.status==='active'&&<><select style={field} value={freezeDays} onChange={e=>setFreezeDays(Number(e.target.value))}><option value={7}>7 days</option><option value={14}>14 days</option><option value={30}>30 days</option></select>{action('Freeze plan',()=>void run(()=>supabase.rpc('freeze_my_membership',{p_membership_id:m.id,p_days:freezeDays}),'Membership frozen.'))}</>}{m.status==='frozen'&&action('Resume membership',()=>void run(()=>supabase.rpc('resume_my_membership',{p_membership_id:m.id}),'Membership resumed.'))}</div>))}</div><div>{card('Available plans',plans.map(p=><div className="member-list-row" key={p.id}><b>{p.name} · {money(p.price_minor,p.currency)}</b><p style={muted}>{p.duration_days} days · {p.guest_passes_per_period} guest passes · {p.freeze_days_per_period} freeze days</p><p style={muted}>{p.description}</p></div>))}<p style={muted}>To purchase or change a plan, contact your gym front desk. Online payments are not enabled in this pilot.</p></div></div>}
 {page==='Classes'&&<div className="member-grid"><div>{card('Your bookings',bookings.map(b=><div className="member-list-row" key={b.id}><b>{b.classes?.title||'Class'}</b><p style={muted}>{b.classes?.starts_at?date(b.classes.starts_at):'Schedule unavailable'}</p>{action('Cancel booking',()=>void run(()=>supabase.rpc('cancel_class_booking',{p_booking_id:b.id}),'Booking cancelled.'),true)}</div>))}</div><div>{card('Upcoming sessions',classes.map(c=><div className="member-list-row" key={c.id}><b>{c.title}</b><p style={muted}>{date(c.starts_at)} · {c.class_types?.name||'Session'}</p><p style={muted}>Coach: {c.trainers?.display_name||'Gym team'} · {c.branches?.name||gym}</p>{action('Book a spot',()=>void run(()=>supabase.rpc('book_class',{p_class_id:c.id}),'Class booked.'))}</div>))}</div></div>}
 {page==='Progress'&&<div className="member-grid"><div>{card('Log a workout',<>{<label style={small}>EXERCISE<select style={field} value={workout.id} onChange={e=>setWorkout(v=>({...v,id:e.target.value}))}>{exercises.map(x=><option key={x.id} value={x.id}>{x.name} · {x.muscle_group}</option>)}</select></label>}{input('Weight (kg)',workout.weight,v=>setWorkout(x=>({...x,weight:v})),'40','number')}{input('Reps',workout.reps,v=>setWorkout(x=>({...x,reps:v})),'10','number')}{input('Sets',workout.sets,v=>setWorkout(x=>({...x,sets:v})),'3','number')}{action('Save workout',()=>void run(()=>supabase.from('workout_logs').insert({organization_id:member.organization_id,member_id:member.id,exercise_id:workout.id,weight_kg:Number(workout.weight),reps:Number(workout.reps),sets:Number(workout.sets)}),'Workout saved.'))}</>)}{card('Workout history',workouts.map(w=><div className="member-list-row" key={w.id}><b>{w.workout_exercises?.name||'Exercise'}</b><p style={muted}>{date(w.performed_at)} · {w.weight_kg} kg × {w.reps} reps × {w.sets} sets</p></div>))}</div><div>{card('Attendance history',<><div className="member-stats compact"><div><strong>{attendanceDays.size}</strong><small>VISIT DAYS</small></div><div><strong>{attendance.filter(x=>x.event_type==='check_in').length}</strong><small>CHECK-INS</small></div></div>{attendance.slice(0,40).map(x=><div className="member-list-row" key={x.id}><b>{x.event_type.replace('_',' ')}</b><p style={muted}>{new Date(x.occurred_at).toLocaleString()}</p></div>)}</>)}</div></div>}
 {page==='InBody'&&card('Your shared InBody scans',inbody.map(r=><div className="member-list-row" key={r.id}><b>{date(r.measured_at)} {r.inbody_score?'· '+r.inbody_score+' pts':''}</b><div className="member-metrics">{[['Weight',r.weight_kg,'kg'],['BMI',r.bmi,''],['Body fat',r.body_fat_percent,'%'],['Fat mass',r.body_fat_mass_kg,'kg'],['Skeletal muscle',r.skeletal_muscle_mass_kg,'kg'],['Body water',r.total_body_water_l,'L'],['Visceral fat',r.visceral_fat_level,''],['BMR',r.basal_metabolic_rate_kcal,'kcal']].filter(x=>x[1]!=null).map(x=><div key={String(x[0])}><small>{x[0]}</small><b>{x[1]} {x[2]}</b></div>)}</div>{r.report_notes&&<p style={muted}>{r.report_notes}</p>}</div>))}
 {page==='My Pass'&&card('Your secure gym entry pass',<><p style={muted}>Your pass is generated automatically when you open this screen. It is single-use and expires after 30 seconds.</p><div className="member-pass">{pass?<QRCodeSVG value={pass} size={220} level="M"/>:busy?'Preparing your secure pass…':'Your pass is unavailable.'}</div><p style={{...muted,fontWeight:800,color:passSecondsLeft>0?'#315d37':'#a13c2d'}}>{passSecondsLeft>0?`Expires in ${passSecondsLeft} seconds`:pass?'This pass has expired. Generate a new one before entering.':'A pass will be generated when this screen opens.'}</p>{action('Generate a new pass',()=>void generatePass())}</>)}
 {page==='Goals'&&<div className="member-grid"><div>{card('Create a goal',<>{input('Goal name',goal.title,v=>setGoal(x=>({...x,title:v})),'Visit gym 12 times')}<label style={small}>GOAL TYPE<select style={field} value={goal.type} onChange={e=>setGoal(x=>({...x,type:e.target.value}))}><option value="attendance">Gym days</option><option value="weight">Weight</option><option value="strength">Strength</option><option value="custom">Custom</option></select></label>{input('Current progress',goal.current,v=>setGoal(x=>({...x,current:v})),'0','number')}{input('Target',goal.target,v=>setGoal(x=>({...x,target:v})),'12','number')}{input('Unit',goal.unit,v=>setGoal(x=>({...x,unit:v})),'days')}{input('Target date',goal.date,v=>setGoal(x=>({...x,date:v})),'','date')}{action('Save goal',()=>void run(()=>supabase.from('member_goals').insert({organization_id:member.organization_id,member_id:member.id,title:goal.title,goal_type:goal.type,current_value:Number(goal.current),target_value:goal.target?Number(goal.target):null,unit:goal.unit,target_date:goal.date||null}),'Goal saved.'))}</>)} </div><div>{card('Your goals',goals.map(g=><div className="member-list-row" key={g.id}><b>{g.title} · {g.status}</b><p style={muted}>{g.current_value||0} / {g.target_value||'—'} {g.unit}</p><div className="member-progress"><span style={{width:(g.target_value?Math.min(100,Number(g.current_value||0)/Number(g.target_value)*100):0)+'%'}}/></div><button style={secondary} onClick={()=>void run(()=>supabase.from('member_goals').update({status:g.status==='completed'?'active':'completed',updated_at:new Date().toISOString()}).eq('id',g.id),'Goal updated.')}>{g.status==='completed'?'Reopen':'Mark complete'}</button></div>))}</div></div>}
 {page==='Guests'&&<div className="member-grid"><div>{card('Invite a guest',<><p style={muted}>{active?.membership_plans?.guest_passes_per_period ?? 0} guest passes per subscription · {guests.filter(g=>g.membership_id===active?.id&&g.status!=='cancelled').length} used on this subscription.</p>{input('Guest name',guest.name,v=>setGuest(x=>({...x,name:v})),'Friend name')}{input('Mobile number',guest.phone,v=>setGuest(x=>({...x,phone:v})),'010XXXXXXXX','tel')}{input('Visit date',guest.date,v=>setGuest(x=>({...x,date:v})),'','date')}{action('Register guest',()=>void run(()=>supabase.rpc('register_member_invitation',{p_guest_name:guest.name,p_guest_email:null,p_guest_phone:guest.phone||null,p_visit_on:guest.date}),'Guest registered.'))}</>)}</div><div>{card('Guest history',guests.map(g=><div className="member-list-row" key={g.id}><b>{g.guest_name}</b><p style={muted}>{date(g.visit_on)} · {g.status}</p></div>))}</div></div>}
 {page==='Updates'&&card('Gym announcements',updates.map(x=><div className="member-list-row" key={x.id}><b>{x.title}</b><p>{x.body}</p><small style={muted}>{date(x.starts_at)}</small></div>))}
 {page==='Feedback'&&card('Send feedback',<>{<label style={small}>TOPIC<select style={field} value={feedback.category} onChange={e=>setFeedback(v=>({...v,category:e.target.value}))}>{['app','classes','facilities','staff','other'].map(x=><option key={x}>{x}</option>)}</select></label>}<label style={small}>RATING<select style={field} value={feedback.rating} onChange={e=>setFeedback(v=>({...v,rating:Number(e.target.value)}))}>{[5,4,3,2,1].map(x=><option key={x}>{x}</option>)}</select></label><textarea style={{...field,height:120,padding:12}} value={feedback.message} onChange={e=>setFeedback(v=>({...v,message:e.target.value}))} placeholder="What should we know?"/><div style={{marginTop:12}}>{action('Send feedback',()=>void run(()=>supabase.from('member_feedback').insert({organization_id:member.organization_id,member_id:member.id,branch_id:member.home_branch_id,category:feedback.category,rating:feedback.rating,message:feedback.message}),'Feedback sent.'))}</div></>)}
 {page==='Profile'&&<div style={{display:'grid',gap:16}}>{card('Your account',<><h3>{member.first_name} {member.last_name}</h3><p style={muted}>{displayEgyptianPhone(session.user.phone)==='—'?'Mobile account':displayEgyptianPhone(session.user.phone)}</p><p style={muted}>Member number · {member.member_number}</p><p style={muted}>Account status · {member.status}</p></>)}{card('Change password',<form onSubmit={changePassword}><p style={muted}>Choose a strong password with at least 10 characters. Your password is private and is never shown to gym staff.</p><label style={{display:'block',fontSize:12,fontWeight:700,color:'#526158',marginBottom:10}}>New password<input style={field} type="password" autoComplete="new-password" minLength={10} required value={newPassword} onChange={e=>setNewPassword(e.target.value)} placeholder="At least 10 characters"/></label><label style={{display:'block',fontSize:12,fontWeight:700,color:'#526158',marginBottom:10}}>Confirm new password<input style={field} type="password" autoComplete="new-password" minLength={10} required value={confirmPassword} onChange={e=>setConfirmPassword(e.target.value)} placeholder="Enter the new password again"/></label><button style={button} type="submit" disabled={passwordBusy}>{passwordBusy?'Updating password…':'Save new password'}</button></form>)}{card('Account session',<button style={secondary} onClick={()=>void signOut()}>Sign out</button>)}</div>}
 </div></main></div>;
}

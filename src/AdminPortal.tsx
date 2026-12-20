'use client';

import { FormEvent, useEffect, useState } from 'react';
import { supabase } from './lib/supabase';
import OperationsPortal from './OperationsPortal';

type Member = { id: string; member_number: string; first_name: string; last_name: string; phone?: string | null; external_member_id?: string | null; status: string; home_branch_id: string | null };
type AccountRequest = { id: string; user_id: string; phone_normalized: string; first_name: string | null; last_name: string | null; status: string; created_at: string };
type Branch = { id: string; organization_id: string; name: string; capacity: number | null };
type Plan = { id: string; name: string; duration_days: number; price_minor: number; currency: string; description: string | null; is_active: boolean; guest_passes_per_period: number; freeze_days_per_period: number };
type Visit = { id: string; member_id: string; branch_id: string; event_type: string; source: string; occurred_at: string; members: { first_name: string; last_name: string; member_number: string } | null; branches: { name: string } | null };
type Invitation = { id: string; guest_name: string; guest_phone: string | null; visit_on: string; status: string; members: { first_name: string; last_name: string; member_number: string } | null };
type Feedback = { id: string; category: string; rating: number; message: string; status: string; created_at: string; members: { first_name: string; last_name: string; member_number: string } | null };
type ClassItem = { id: string; title: string; class_type_id: string; trainer_id: string | null; branch_id: string; starts_at: string; ends_at: string; status: string; capacity: number };
type ClassType = { id: string; name: string };
type Trainer = { id: string; display_name: string; branch_id: string; status?: string; bio?: string | null; qualifications?: string | null; specialties?: string[] };
type Notice = { kind: 'good' | 'bad'; text: string } | null;

export default function Dashboard() {
  const [session, setSession] = useState<any>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [accountRequests, setAccountRequests] = useState<AccountRequest[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [visits, setVisits] = useState<Visit[]>([]);
  const [invitations, setInvitations] = useState<Invitation[]>([]);
  const [feedbackRows, setFeedbackRows] = useState<Feedback[]>([]);
  const [classes, setClasses] = useState<ClassItem[]>([]);
  const [classTypes, setClassTypes] = useState<ClassType[]>([]);
  const [trainers, setTrainers] = useState<Trainer[]>([]);
  const [stats, setStats] = useState({ activeMemberships: 0, todayCheckins: 0, totalVisits: 0, inside: null as number | null, capacity: null as number | null, occupancyUpdated: '' });
  const [activePage, setActivePage] = useState<'overview' | 'members' | 'attendance' | 'classes' | 'inbody' | 'invitations' | 'feedback' | 'entry' | 'capacity' | 'member-settings' | 'announcements' | 'plans' | 'admins' | 'operations' | 'coaches'>('overview');
  const [notice, setNotice] = useState<Notice>(null);
  const [busy, setBusy] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [search, setSearch] = useState('');
  const [adminAccess, setAdminAccess] = useState<'checking' | 'owner' | 'denied'>('checking');
  const [newAdminPhone, setNewAdminPhone] = useState('01060166400');
  const [newAdminPassword, setNewAdminPassword] = useState('');
  const [newPlan, setNewPlan] = useState({ name: '', description: '', duration_days: 30, price: 0, guest_passes_per_period: 0, freeze_days_per_period: 0 });
  const [guestInvitesEnabled, setGuestInvitesEnabled] = useState(false);
  const [guestInviteLimit, setGuestInviteLimit] = useState(1);
  const [passMode, setPassMode] = useState<'qr' | 'nfc' | 'both'>('qr');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [isSignup, setIsSignup] = useState(false);
  const [signupFirstName, setSignupFirstName] = useState('');
  const [signupLastName, setSignupLastName] = useState('');
  const [resetTarget, setResetTarget] = useState<Member | null>(null);
  const [subscriptionTarget, setSubscriptionTarget] = useState<Member | null>(null);
  const [subscriptionForm, setSubscriptionForm] = useState({ plan_id: '', starts_on: new Date().toISOString().slice(0, 10), payment_method: 'cash', payment_status: 'paid' as 'paid' | 'pending' });
  const [temporaryPassword, setTemporaryPassword] = useState('');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [form, setForm] = useState({ first_name: '', last_name: '', phone: '', initial_password: '', member_number: '', external_member_id: '', plan_id: '' });
  const [inbodyMode, setInbodyMode] = useState<'manual' | 'import' | 'integration'>('manual');
  const [inbodyImportSummary, setInbodyImportSummary] = useState('');
  const [inbodyForm, setInbodyForm] = useState({ member_id: '', weight: '', height: '', bmi: '', bodyFat: '', fatMass: '', muscle: '', skeletalMuscle: '', water: '', protein: '', minerals: '', waistHip: '', visceral: '', ecw: '', bmr: '', score: '', targetWeight: '', weightControl: '', fatControl: '', muscleControl: '', leanRightArm: '', leanLeftArm: '', leanTrunk: '', leanRightLeg: '', leanLeftLeg: '', fatRightArm: '', fatLeftArm: '', fatTrunk: '', fatRightLeg: '', fatLeftLeg: '', reportNotes: '', visible: true });
  const [classForm, setClassForm] = useState({ title: '', class_type_id: '', trainer_id: '', starts_at: '', ends_at: '', capacity: 16 });
  const [coachForm, setCoachForm] = useState({ display_name: '', branch_id: '', bio: '', qualifications: '', specialties: '' });
  const [editingClassId, setEditingClassId] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState({ title: '', body: '' });
  const [announcementHours, setAnnouncementHours] = useState(24);

  useEffect(() => {
    if (!supabase) return;
    const { data } = supabase.auth.onAuthStateChange((_event, current) => setSession(current));
    return () => data.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!session) return;
    let active = true;
    setAdminAccess('checking');
    void supabase?.from('organization_users').select('organization_id')
      .eq('user_id', session.user.id).in('role', ['owner','manager','branch_manager','receptionist','trainer','nutritionist','accountant']).eq('status', 'active').limit(1)
      .then(({ data }) => { if (active) setAdminAccess(data?.length ? 'owner' : 'denied'); });
    return () => { active = false; };
  }, [session]);

  useEffect(() => {
    if (!session || adminAccess !== 'owner' || !supabase) return;
    void refresh();
    const channel = supabase.channel('gymos-admin-attendance-live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'attendance_events' }, () => { void refresh(); })
      .subscribe();
    const fallback = window.setInterval(() => void refresh(), 30_000);
    return () => {
      window.clearInterval(fallback);
      void supabase.removeChannel(channel);
    };
  }, [session?.user.id, adminAccess]);

  useEffect(() => {
    const branchId = branches[0]?.id;
    if (!session || adminAccess !== 'owner' || !supabase || !branchId) return;
    let active = true;
    const refreshOccupancy = async () => {
      const { data, error } = await supabase.rpc('get_branch_occupancy', { p_branch_id: branchId });
      if (!active || error) return;
      const latest = ((data ?? []) as { inside_count: number; capacity: number | null; refreshed_at: string }[])[0];
      if (latest) setStats(current => ({ ...current, inside: latest.inside_count, capacity: latest.capacity, occupancyUpdated: latest.refreshed_at }));
    };
    void refreshOccupancy();
    const channel = supabase.channel('gymos-admin-occupancy-live-' + branchId)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'attendance_events', filter: 'branch_id=eq.' + branchId }, () => { void refreshOccupancy(); })
      .subscribe();
    const fallback = window.setInterval(() => { void refreshOccupancy(); }, 5_000);
    return () => {
      active = false;
      window.clearInterval(fallback);
      void supabase.removeChannel(channel);
    };
  }, [session?.user.id, adminAccess, branches[0]?.id]);

  async function refresh() {
    if (!supabase) return;
    setBusy(true);
    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);
    const [memberResult, branchResult, planResult, membershipCount, checkinCount, visitCount, visitResult, classResult, invitationResult, typeResult, trainerResult, feedbackResult] = await Promise.all([
      supabase.from('members').select('id,member_number,first_name,last_name,phone,external_member_id,status,home_branch_id').order('created_at', { ascending: false }).limit(100),
      supabase.from('branches').select('id,organization_id,name,capacity').eq('is_active', true).order('name'),
      supabase.from('membership_plans').select('id,name,description,duration_days,price_minor,currency,is_active,guest_passes_per_period,freeze_days_per_period').order('name'),
      supabase.from('memberships').select('id', { count: 'exact', head: true }).eq('status', 'active').lte('starts_at', new Date().toISOString()).gte('ends_at', new Date().toISOString()),
      supabase.from('attendance_events').select('id', { count: 'exact', head: true }).eq('event_type', 'check_in').gte('occurred_at', startOfDay.toISOString()),
      supabase.from('attendance_events').select('id', { count: 'exact', head: true }).eq('event_type', 'check_in'),
      supabase.from('attendance_events').select('id,member_id,branch_id,event_type,source,occurred_at,members(first_name,last_name,member_number),branches(name)').order('occurred_at', { ascending: false }).limit(20),
      supabase.from('classes').select('id,title,class_type_id,trainer_id,branch_id,starts_at,ends_at,status,capacity').order('starts_at', { ascending: false }).limit(100),
      supabase.from('member_invitations').select('id,guest_name,guest_phone,visit_on,status,members(first_name,last_name,member_number)').gte('visit_on', new Date().toISOString().slice(0,10)).order('visit_on').limit(100),
      supabase.from('class_types').select('id,name').order('name'),
      supabase.from('trainers').select('id,display_name,branch_id,status,bio,qualifications,specialties').eq('status', 'active').order('display_name'),
      supabase.from('member_feedback').select('id,category,rating,message,status,created_at,members(first_name,last_name,member_number)').order('created_at',{ascending:false}).limit(100),
    ]);
    const accountRequestResult = branchResult.data?.[0]
      ? await supabase.from('member_account_requests').select('id,user_id,phone_normalized,first_name,last_name,status,created_at').eq('organization_id', branchResult.data[0].organization_id).eq('status', 'pending').order('created_at', { ascending: false })
      : { data: [] as AccountRequest[] };
    const occupancyResult = branchResult.data?.[0]
      ? await supabase.rpc('get_branch_occupancy', { p_branch_id: branchResult.data[0].id })
      : { data: null };
    const occupancy = ((occupancyResult.data ?? []) as { inside_count: number; capacity: number | null; refreshed_at: string }[])[0];
    const featureResult = branchResult.data?.[0]
      ? await supabase.from('member_app_features').select('allow_guest_invitations,max_guest_invites_per_day,member_pass_mode').eq('organization_id', branchResult.data[0].organization_id).maybeSingle()
      : { data: null };
    setMembers(memberResult.data ?? []);
    setAccountRequests((accountRequestResult.data ?? []) as AccountRequest[]);
    setBranches(branchResult.data ?? []);
    setPlans(planResult.data ?? []);
    setVisits((visitResult.data ?? []).map(visit => ({
      ...visit,
      members: Array.isArray(visit.members) ? visit.members[0] ?? null : visit.members,
      branches: Array.isArray(visit.branches) ? visit.branches[0] ?? null : visit.branches,
    })) as Visit[]);
    setClasses(classResult.data ?? []);
    setClassTypes(typeResult.data ?? []);
    setTrainers((trainerResult.data ?? []) as Trainer[]);
    setGuestInvitesEnabled(Boolean(featureResult.data?.allow_guest_invitations));
    setGuestInviteLimit(featureResult.data?.max_guest_invites_per_day ?? 1);
    setPassMode((featureResult.data?.member_pass_mode ?? 'qr') as 'qr' | 'nfc' | 'both');
    setInvitations((invitationResult.data ?? []).map(invite => ({
      ...invite,
      members: Array.isArray(invite.members) ? invite.members[0] ?? null : invite.members,
    })) as Invitation[]);
    setFeedbackRows((feedbackResult.data ?? []).map(item => ({ ...item, members: Array.isArray(item.members) ? item.members[0] ?? null : item.members })) as unknown as Feedback[]);
    setStats({ activeMemberships: membershipCount.count ?? 0, todayCheckins: checkinCount.count ?? 0, totalVisits: visitCount.count ?? 0, inside: occupancy?.inside_count ?? null, capacity: occupancy?.capacity ?? null, occupancyUpdated: occupancy?.refreshed_at ?? '' });
    if (memberResult.error) setNotice({ kind: 'bad', text: memberResult.error.message });
    setBusy(false);
  }

  async function reviewMemberAccount(request: AccountRequest, action: 'approve' | 'reject') {
    if (!supabase) return;
    setBusy(true);
    const { data, error } = await supabase.functions.invoke('manage-member-account-request', { body: { request_id: request.id, action } });
    setBusy(false);
    if (error || data?.error) {
      let detail = data?.message || data?.error;
      if (!detail && error) {
        const response = (error as any).context as Response | undefined;
        if (response && typeof response.clone === 'function') {
          const payload = await response.clone().json().catch(() => null);
          detail = payload?.message || payload?.error;
        }
      }
      const messages: Record<string, string> = {
        NO_MEMBER_MATCH_FOR_PHONE: 'No gym member record exists for this mobile number yet. Add the member in Members first, using the same mobile number, then approve this account request.',
        MEMBER_RECORD_NOT_ACTIVE: 'The matching gym member record is inactive. Activate the member record before approving this account.',
        PHONE_MATCHES_MULTIPLE_MEMBERS: 'This mobile number matches more than one gym member. Correct the duplicate member records before approving.',
        MEMBER_OR_ACCOUNT_ALREADY_LINKED: 'This member or login is already linked to another account. Use the account recovery process instead.',
        REQUEST_NOT_FOUND: 'This account request could not be found. Refresh the pending requests and try again.',
        REQUEST_ALREADY_REVIEWED: 'This account request has already been reviewed. Refresh the page to see its current status.',
        OWNER_OR_MANAGER_REQUIRED: 'Your signed-in account does not have permission to approve member requests.',
      };
      const code = typeof detail === 'string' ? detail : '';
      setNotice({ kind: 'bad', text: messages[code] || (detail || error?.message || 'Could not update this account request.') });
      return;
    }
    setNotice({ kind: 'good', text: action === 'approve' ? `Approved ${displayEgyptianPhone(request.phone_normalized)}. The member can now sign in.` : `Rejected ${displayEgyptianPhone(request.phone_normalized)}.` });
    await refresh();
  }

  async function saveGuestSettings(event: FormEvent) {
    event.preventDefault();
    if (!supabase || !branches[0]) return;
    setBusy(true);
    const { error } = await supabase.from('member_app_features').upsert({
      organization_id: branches[0].organization_id,
      allow_guest_invitations: guestInvitesEnabled,
      max_guest_invites_per_day: guestInviteLimit,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'organization_id' });
    setBusy(false);
    setNotice(error ? { kind: 'bad', text: error.message } : { kind: 'good', text: 'Member guest invitation settings saved.' });
  }

  async function saveEntrySettings() {
    if (!supabase || !branches[0]) return;
    setBusy(true);
    const { error } = await supabase.from('member_app_features').upsert({
      organization_id: branches[0].organization_id,
      member_pass_mode: passMode,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'organization_id' });
    setBusy(false);
    setNotice(error ? { kind: 'bad', text: error.message } : { kind: 'good', text: 'Entry settings saved.' });
  }

  async function grantAdmin(event: FormEvent) {
    event.preventDefault();
    if (!supabase || !branches[0] || !newAdminPhone.trim()) return;
    setBusy(true);
    const { error } = await supabase.rpc('grant_gym_admin_by_phone', { p_organization_id: branches[0].organization_id, p_phone: newAdminPhone.trim().replace(/[\s()-]/g, '') });
    setBusy(false);
    setNotice(error ? { kind: 'bad', text: error.message.includes('ACCOUNT_NOT_FOUND') ? 'That mobile number must create a GymOS account first.' : error.message } : { kind: 'good', text: 'Owner access granted to the existing account.' });
    if (!error) setNewAdminPhone('');
  }


  async function createOwnerPhoneLogin(event: FormEvent) {
    event.preventDefault();
    if (!supabase || !newAdminPhone.trim() || !newAdminPassword) return;
    setBusy(true);
    const { data, error } = await supabase.functions.invoke('create-owner-phone-login', {
      body: { phone: normalizeEgyptianPhone(newAdminPhone), password: newAdminPassword },
    });
    setBusy(false);
    if (error || data?.error) {
      setNotice({ kind: 'bad', text: data?.message || data?.error || error?.message || 'Could not create the owner login.' });
      return;
    }
    setNotice({ kind: 'good', text: `Owner phone login created for ${data.phone}. You can now sign in with that number and the password you set.` });
    setNewAdminPassword('');
  }

  async function savePlan(plan: Plan) {
    if (!supabase) return;
    setBusy(true);
    const { error } = await supabase.from('membership_plans').update({ price_minor: plan.price_minor, duration_days: plan.duration_days, description: plan.description, guest_passes_per_period: plan.guest_passes_per_period, freeze_days_per_period: plan.freeze_days_per_period, is_active: plan.is_active }).eq('id', plan.id);
    setBusy(false);
    setNotice(error ? { kind: 'bad', text: error.message } : { kind: 'good', text: `${plan.name} updated.` });
    if (!error) void refresh();
  }

  async function createPlan(event: FormEvent) {
    event.preventDefault();
    if (!supabase || !branches[0]?.organization_id || !newPlan.name.trim()) return;
    setBusy(true);
    const { error } = await supabase.from('membership_plans').insert({ organization_id: branches[0].organization_id, name: newPlan.name.trim(), description: newPlan.description.trim() || null, duration_days: newPlan.duration_days, price_minor: Math.round(newPlan.price * 100), currency: 'EGP', guest_passes_per_period: newPlan.guest_passes_per_period, freeze_days_per_period: newPlan.freeze_days_per_period, is_active: true });
    setBusy(false);
    if (error) setNotice({ kind: 'bad', text: error.message });
    else { setNotice({ kind: 'good', text: `${newPlan.name} created.` }); setNewPlan({ name: '', description: '', duration_days: 30, price: 0, guest_passes_per_period: 0, freeze_days_per_period: 0 }); void refresh(); }
  }


  async function createMemberSubscription(event: FormEvent) {
    event.preventDefault();
    if (!supabase || !subscriptionTarget || !branches[0]) return;
    const plan = plans.find(item => item.id === subscriptionForm.plan_id && item.is_active);
    if (!plan) { setNotice({ kind: 'bad', text: 'Choose an active subscription plan.' }); return; }
    const startsAt = new Date(`${subscriptionForm.starts_on}T00:00:00`);
    if (!Number.isFinite(startsAt.getTime())) { setNotice({ kind: 'bad', text: 'Choose a valid subscription start date.' }); return; }
    const endsAt = new Date(startsAt);
    endsAt.setDate(endsAt.getDate() + plan.duration_days);
    setBusy(true);
    const created = await supabase.from('memberships').insert({
      organization_id: branches[0].organization_id,
      member_id: subscriptionTarget.id,
      plan_id: plan.id,
      branch_id: subscriptionTarget.home_branch_id || branches[0].id,
      starts_at: startsAt.toISOString(),
      ends_at: endsAt.toISOString(),
      status: 'active',
      created_by: session.user.id,
    }).select('id').single();
    if (created.error || !created.data) {
      setBusy(false);
      setNotice({ kind: 'bad', text: created.error?.message || 'Could not create the subscription.' });
      return;
    }
    if (plan.price_minor > 0) {
      const payment = await supabase.from('payments').insert({
        organization_id: branches[0].organization_id,
        branch_id: subscriptionTarget.home_branch_id || branches[0].id,
        member_id: subscriptionTarget.id,
        membership_id: created.data.id,
        amount_minor: plan.price_minor,
        currency: plan.currency || 'EGP',
        payment_method: subscriptionForm.payment_method,
        status: subscriptionForm.payment_status,
        received_by: session.user.id,
        notes: `Subscription: ${plan.name}`,
      });
      if (payment.error) {
        setBusy(false);
        setSubscriptionTarget(null);
        setNotice({ kind: 'bad', text: `Subscription created, but payment recording failed: ${payment.error.message}` });
        await refresh();
        return;
      }
    }
    setBusy(false);
    setSubscriptionTarget(null);
    setNotice({ kind: 'good', text: `${plan.name} subscription created for ${subscriptionTarget.first_name} ${subscriptionTarget.last_name} until ${endsAt.toLocaleDateString()}.` });
    await refresh();
  }

  async function saveBranchCapacity(branch: Branch, capacity: number) {
    if (!supabase || !Number.isInteger(capacity) || capacity < 1) return;
    setBusy(true);
    const { error } = await supabase.from('branches').update({ capacity }).eq('id', branch.id);
    setBusy(false);
    setNotice(error ? { kind: 'bad', text: error.message } : { kind: 'good', text: `${branch.name} capacity updated.` });
    if (!error) setBranches(rows => rows.map(row => row.id === branch.id ? { ...row, capacity } : row));
  }

  async function updateFeedbackStatus(row: Feedback, status: string) {
    if (!supabase) return;
    setBusy(true); const { error } = await supabase.from('member_feedback').update({ status }).eq('id',row.id); setBusy(false);
    setNotice(error ? {kind:'bad',text:error.message} : {kind:'good',text:'Feedback status updated.'});
    if (!error) setFeedbackRows(rows => rows.map(item => item.id===row.id ? {...item,status} : item));
  }

  async function publishAnnouncement(event: FormEvent) {
    event.preventDefault();
    const branch = branches[0];
    if (!supabase || !branch || !announcement.title.trim() || !announcement.body.trim()) return;
    setBusy(true);
    const { error } = await supabase.from('gym_announcements').insert({ organization_id: branch.organization_id, title: announcement.title.trim(), body: announcement.body.trim(), created_by: session.user.id, ends_at: new Date(Date.now() + announcementHours * 60 * 60 * 1000).toISOString() });
    setBusy(false);
    setNotice(error ? { kind: 'bad', text: error.message } : { kind: 'good', text: 'Gym announcement published to member accounts.' });
    if (!error) setAnnouncement({ title: '', body: '' });
  }

  async function saveClass(event: FormEvent) {
    event.preventDefault();
    const branch = branches[0];
    const start = new Date(classForm.starts_at);
    const end = new Date(classForm.ends_at);
    if (!supabase || !branch || !classForm.class_type_id || !classForm.title.trim() || !Number.isFinite(+start) || !Number.isFinite(+end) || end <= start || !Number.isInteger(Number(classForm.capacity)) || Number(classForm.capacity) < 1) {
      setNotice({ kind: 'bad', text: 'Choose a class type, title, valid start/end times, and capacity.' }); return;
    }
    setBusy(true);
    const values = {
      class_type_id: classForm.class_type_id, trainer_id: classForm.trainer_id || null,
      title: classForm.title.trim(), starts_at: start.toISOString(), ends_at: end.toISOString(),
      capacity: Math.max(1, Math.round(classForm.capacity)),
    };
    const result = editingClassId
      ? await supabase.from('classes').update(values).eq('id', editingClassId)
      : await supabase.from('classes').insert({
          organization_id: branch.organization_id, branch_id: branch.id, ...values,
          booking_opens_at: new Date().toISOString(), booking_closes_at: start.toISOString(),
        });
    setBusy(false);
    if (result.error) { setNotice({ kind: 'bad', text: result.error.message }); return; }
    setNotice({ kind: 'good', text: editingClassId ? 'Class updated.' : 'Class scheduled and available for member reservations.' });
    setEditingClassId(null);
    setClassForm({ title: '', class_type_id: '', trainer_id: '', starts_at: '', ends_at: '', capacity: 16 });
    await refresh();
  }

  function editClass(item: ClassItem) {
    const localDateTime = (value: string) => {
      const date = new Date(value);
      const offset = date.getTimezoneOffset();
      return new Date(date.getTime() - offset * 60_000).toISOString().slice(0, 16);
    };
    setEditingClassId(item.id);
    setClassForm({
      title: item.title, class_type_id: item.class_type_id, trainer_id: item.trainer_id || '',
      starts_at: localDateTime(item.starts_at), ends_at: localDateTime(item.ends_at), capacity: item.capacity,
    });
    setNotice(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function deleteClass(item: ClassItem) {
    if (!supabase || !window.confirm(`Cancel “${item.title}”? It will be hidden from member class listings while its history is retained.`)) return;
    setBusy(true);
    const { error } = await supabase.from('classes').update({ status: 'cancelled' }).eq('id', item.id);
    setBusy(false);
    setNotice(error
      ? { kind: 'bad', text: error.message }
      : { kind: 'good', text: 'Class cancelled. Its booking history has been retained.' });
    if (!error) {
      if (editingClassId === item.id) {
        setEditingClassId(null);
        setClassForm({ title: '', class_type_id: '', trainer_id: '', starts_at: '', ends_at: '', capacity: 16 });
      }
      await refresh();
    }
  }

  function normalizeEgyptianPhone(value: string) {
    const compact = value.trim().replace(/[\s()-]/g, '');
    if (/^01[0125]\d{8}$/.test(compact)) return '+20' + compact.slice(1);
    if (/^201[0125]\d{8}$/.test(compact)) return '+' + compact;
    if (/^\+201[0125]\d{8}$/.test(compact)) return compact;
    return compact.replace(/[^\d+]/g, '');
  }

  function memberLoginEmail(normalizedPhone: string) {
    const digits = normalizedPhone.replace(/\D/g, '');
    return `phone-${digits}@members.gymos.invalid`;
  }

  function displayEgyptianPhone(value?: string | null) {
    if (!value) return '—';
    const digits = value.replace(/\D/g, '');
    if (/^201[0125]\d{8}$/.test(digits)) return '0' + digits.slice(2);
    return value;
  }

  async function signIn(event: FormEvent) {
    event.preventDefault();
    if (!supabase || busy) return;
    setBusy(true);
    setNotice(null);
    try {
      if (isSignup) {
        const normalizedPhone = normalizeEgyptianPhone(phone);
        if (!signupFirstName.trim() || !signupLastName.trim()) {
          setNotice({ kind: 'bad', text: 'Enter your first and last name to create your member account.' });
          return;
        }
        if (signupFirstName.trim().length > 80 || signupLastName.trim().length > 80) {
          setNotice({ kind: 'bad', text: 'Names must be 80 characters or fewer.' });
          return;
        }
        if (!/^\+201[0125]\d{8}$/.test(normalizedPhone)) {
          setNotice({ kind: 'bad', text: 'Enter a valid Egyptian mobile number, e.g. 01012345678.' });
          return;
        }
        if (password.length < 8 || password.length > 72) {
          setNotice({ kind: 'bad', text: 'Use a password between 8 and 72 characters.' });
          return;
        }
        const created = await supabase.functions.invoke('member-self-signup', { body: { phone: normalizedPhone, password, first_name: signupFirstName.trim(), last_name: signupLastName.trim() } });
        if (created.error || created.data?.error) {
          let detail = created.data?.message || created.data?.error;
          if (!detail && created.error) {
            const response = (created.error as any).context as Response | undefined;
            if (response && typeof response.clone === 'function') {
              const payload = await response.clone().json().catch(() => null);
              detail = payload?.message || payload?.error;
            }
          }
          setNotice({ kind: 'bad', text: detail || created.error?.message || 'Could not create the account.' });
        } else {
          setNotice({ kind: 'good', text: 'Your account request was created. Gym staff must approve it before you can sign in.' });
          setIsSignup(false);
          setPassword('');
          setSignupFirstName('');
          setSignupLastName('');
        }
        return;
      }
      if (phone.includes('@')) {
        const emailLogin = await supabase.auth.signInWithPassword({ email: phone.trim(), password });
        if (emailLogin.error) setNotice({ kind: 'bad', text: 'Incorrect email or password.' });
        return;
      }
      const normalizedPhone = normalizeEgyptianPhone(phone);
      if (!/^\+[1-9]\d{7,14}$/.test(normalizedPhone)) {
        setNotice({ kind: 'bad', text: 'Enter a valid Egyptian mobile number or your existing admin email address.' });
        return;
      }
      const emailLogin = await supabase.auth.signInWithPassword({
        email: memberLoginEmail(normalizedPhone),
        password,
      });
      if (emailLogin.error) {
        const legacyLogin = await supabase.auth.signInWithPassword({ phone: normalizedPhone, password });
        if (legacyLogin.error) {
          setNotice({ kind: 'bad', text: 'Incorrect mobile number or password. New member accounts must be created by gym staff and approved by an administrator.' });
          return;
        }
      }
    } catch (error) {
      setNotice({ kind: 'bad', text: error instanceof Error ? error.message : 'Login failed. Please try again.' });
    } finally {
      setBusy(false);
    }
  }

  async function startPasswordRecovery() {
    setNotice({ kind: 'bad', text: 'Password reset does not use SMS. Please contact gym reception or an administrator to issue a temporary password.' });
  }

  async function updateMemberPhone(member: Member) {
    if (!supabase) return;
    const entered = window.prompt('Set the login mobile number for ' + member.first_name + ' ' + member.last_name + '. Enter an Egyptian number such as 01012345678:', displayEgyptianPhone(member.phone));
    if (entered === null) return;
    const phone = normalizeEgyptianPhone(entered);
    const normalized = phone.replace(/\D/g, '');
    if (!/^201[0125]\d{8}$/.test(normalized)) {
      setNotice({ kind: 'bad', text: 'Enter a valid Egyptian mobile number, for example 01012345678.' });
      return;
    }
    setBusy(true);
    const { error } = await supabase.from('members').update({ phone }).eq('id', member.id);
    setBusy(false);
    setNotice(error
      ? { kind: 'bad', text: error.message.includes('members_org_phone_normalized_unique') ? 'This mobile number is already assigned to another member in this gym.' : error.message }
      : { kind: 'good', text: 'Mobile number saved for ' + member.first_name + ' ' + member.last_name + '. You can now create the member login.' });
    if (!error) await refresh();
  }
  async function createMemberLogin(member: Member) {
    if (!supabase || !member.phone) {
      setNotice({ kind: 'bad', text: 'Add a valid mobile number to this member first.' });
      return;
    }
    setBusy(true);
    const { data, error } = await supabase.functions.invoke('create-member-login', { body: { member_id: member.id } });
    setBusy(false);
    if (error || data?.error) {
      setNotice({ kind: 'bad', text: data?.message || data?.error || error?.message || 'Could not create this member login.' });
      return;
    }
    setNotice({ kind: 'good', text: `Login created for ${member.first_name} ${member.last_name}. Mobile: ${displayEgyptianPhone(data.phone)} · Password: ${data.password || data.temporary_password}. Give it to the member privately.` });
    await refresh();
  }

  async function addMember(event: FormEvent) {
    event.preventDefault();
    if (!supabase || !branches[0]) {
      setNotice({ kind: 'bad', text: 'No active branch is available. Refresh the page and try again.' });
      return;
    }
    const memberPhone = normalizeEgyptianPhone(form.phone);
    const normalizedDigits = memberPhone.replace(/\D/g, '');
    if (!/^201[0125]\d{8}$/.test(normalizedDigits)) {
      setNotice({ kind: 'bad', text: 'Enter a valid Egyptian mobile number starting with 01, for example 01012345678.' });
      return;
    }
    if (form.initial_password.length < 8 || form.initial_password.length > 72) {
      setNotice({ kind: 'bad', text: 'Set a member password between 8 and 72 characters.' });
      return;
    }
    if (!form.first_name.trim() || !form.last_name.trim()) {
      setNotice({ kind: 'bad', text: 'Enter the member first and last name.' });
      return;
    }
    const selectedPlan = form.plan_id
      ? plans.find(plan => plan.id === form.plan_id && plan.is_active)
      : plans.find(plan => plan.is_active);
    if (form.plan_id && !selectedPlan) {
      setNotice({ kind: 'bad', text: 'The selected plan is no longer active. Refresh plans or choose another plan.' });
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      const memberNumber = form.member_number.trim() || `GYM-${Date.now().toString().slice(-7)}`;
      const externalMemberId = form.external_member_id.trim() || null;
      let memberId: string;
      if (selectedPlan) {
        const result = await supabase.rpc('create_member_with_membership', {
          p_branch_id: branches[0].id,
          p_member_number: memberNumber,
          p_first_name: form.first_name.trim(),
          p_last_name: form.last_name.trim(),
          p_email: null,
          p_plan_id: selectedPlan.id,
        });
        if (result.error || !result.data) throw new Error(result.error?.message || 'Could not create the member and subscription.');
        memberId = result.data as string;
        const contactUpdate = await supabase.from('members').update({
          phone: memberPhone,
          external_member_id: externalMemberId,
        }).eq('id', memberId);
        if (contactUpdate.error) throw new Error(`Member was created but saving the mobile number failed: ${contactUpdate.error.message}`);
      } else {
        const result = await supabase.from('members').insert({
          organization_id: branches[0].organization_id,
          home_branch_id: branches[0].id,
          member_number: memberNumber,
          first_name: form.first_name.trim(),
          last_name: form.last_name.trim(),
          phone: memberPhone,
          external_member_id: externalMemberId,
          status: 'active',
        }).select('id').single();
        if (result.error || !result.data) throw new Error(result.error?.message || 'Could not create the member record.');
        memberId = result.data.id;
      }
      const existingRequest = await supabase.from('member_account_requests')
        .select('id,status')
        .eq('organization_id', branches[0].organization_id)
        .eq('phone_normalized', normalizedDigits)
        .maybeSingle();
      if (existingRequest.error) {
        throw new Error(`Member record ${memberNumber} was created, but its account request could not be checked: ${existingRequest.error.message}`);
      }
      if (existingRequest.data?.status === 'pending') {
        setNotice({ kind: 'good', text: `Member created. An account request already exists for ${displayEgyptianPhone(memberPhone)}. Approve it in Pending account approvals so the client can sign in.` });
        setForm({ first_name: '', last_name: '', phone: '', initial_password: '', member_number: '', external_member_id: '', plan_id: '' });
        setShowForm(false);
        await refresh();
        return;
      }
      if (existingRequest.data?.status === 'approved') {
        setNotice({ kind: 'good', text: `Member created. The account for ${displayEgyptianPhone(memberPhone)} is already approved and can sign in.` });
        setForm({ first_name: '', last_name: '', phone: '', initial_password: '', member_number: '', external_member_id: '', plan_id: '' });
        setShowForm(false);
        await refresh();
        return;
      }
      if (existingRequest.data?.status === 'rejected') {
        throw new Error(`Member record ${memberNumber} was created, but a previous account request for this number was rejected. Review the request before creating another login.`);
      }
      const account = await supabase.functions.invoke('create-member-login', {
        body: { member_id: memberId, password: form.initial_password },
      });
      if (account.error || account.data?.error) {
        let detail = account.data?.message || account.data?.error;
        if (!detail && account.error) {
          const response = (account.error as any).context as Response | undefined;
          if (response && typeof response.clone === 'function') {
            const payload = await response.clone().json().catch(() => null);
            detail = payload?.message || payload?.error;
          }
        }
        throw new Error(`Member record ${memberNumber} was created, but login creation failed: ${detail || account.error?.message || 'Unknown error'}. Open Members and use Create login to retry.`);
      }
      setNotice({
        kind: 'good',
        text: `Member created successfully. Mobile: ${displayEgyptianPhone(memberPhone)} · Password: ${account.data.password || form.initial_password}. ${selectedPlan ? 'Subscription assigned: ' + selectedPlan.name + '.' : 'No subscription assigned yet; add one from the Members page when ready.'}`,
      });
      setForm({ first_name: '', last_name: '', phone: '', initial_password: '', member_number: '', external_member_id: '', plan_id: '' });
      setShowForm(false);
      await refresh();
    } catch (error) {
      setNotice({ kind: 'bad', text: error instanceof Error ? error.message : 'Could not create the member. Please try again.' });
      await refresh();
    } finally {
      setBusy(false);
    }
  }
  async function importInBodyCsv(file: File) {
    if (!supabase || !branches[0]) return;
    setBusy(true); setInbodyImportSummary('');
    try {
      const text = await file.text();
      const matrix: string[][] = [];
      let row: string[] = [], cell = '', quoted = false;
      for (let i = 0; i < text.length; i++) {
        const ch = text[i];
        if (ch === '"' && quoted && text[i + 1] === '"') { cell += '"'; i++; }
        else if (ch === '"') quoted = !quoted;
        else if (ch === ',' && !quoted) { row.push(cell); cell = ''; }
        else if ((ch === '\n' || ch === '\r') && !quoted) {
          if (ch === '\r' && text[i + 1] === '\n') i++;
          row.push(cell); if (row.some(value => value.trim())) matrix.push(row);
          row = []; cell = '';
        } else cell += ch;
      }
      row.push(cell); if (row.some(value => value.trim())) matrix.push(row);
      if (matrix.length < 2) throw new Error('The CSV must contain a header row and at least one measurement.');
      const headers = matrix[0].map(value => value.trim().toLowerCase().replace(/[\s-]+/g, '_'));
      const aliases: Record<string,string> = {
        member_id:'member_number', member_no:'member_number', id:'member_number',
        external_id:'external_member_id', measured_date:'measured_at', date:'measured_at',
        weight:'weight_kg', height:'height_cm', body_fat:'body_fat_percent',
        fat_mass:'body_fat_mass_kg', muscle_mass:'muscle_mass_kg',
        skeletal_muscle:'skeletal_muscle_mass_kg', body_water:'total_body_water_l',
        total_body_water:'total_body_water_l', visceral_fat:'visceral_fat_level',
        bmr:'basal_metabolic_rate_kcal', score:'inbody_score'
      };
      const mapped = headers.map(header => aliases[header] || header);
      const numericFields = ['weight_kg','height_cm','bmi','body_fat_percent','body_fat_mass_kg','muscle_mass_kg','skeletal_muscle_mass_kg','total_body_water_l','protein_kg','minerals_kg','waist_hip_ratio','visceral_fat_level','ecw_tbw_ratio','basal_metabolic_rate_kcal','inbody_score'];
      const allowed = new Set([...numericFields,'measured_at','report_notes','member_number','external_member_id']);
      const inserts: any[] = [];
      const skipped: string[] = [];
      for (const cells of matrix.slice(1)) {
        const record: Record<string,string> = {};
        mapped.forEach((key,index) => { if (key) record[key] = (cells[index] || '').trim(); });
        const member = members.find(item =>
          (record.member_number && item.member_number.toLowerCase() === record.member_number.toLowerCase()) ||
          (record.external_member_id && (item.external_member_id || '').toLowerCase() === record.external_member_id.toLowerCase())
        );
        if (!member) { skipped.push(record.member_number || record.external_member_id || 'Unknown member'); continue; }
        const values: Record<string,any> = {};
        for (const key of numericFields) {
          if (record[key] !== undefined && record[key] !== '') {
            const value = Number(record[key].replace(',', '.'));
            if (!Number.isFinite(value)) throw new Error('Invalid number in column ' + key + '.');
            values[key] = value;
          }
        }
        if (!Object.keys(values).length) { skipped.push(record.member_number || member.member_number); continue; }
        for (const key of Object.keys(record)) if (!allowed.has(key)) delete record[key];
        inserts.push({
          organization_id: branches[0].organization_id, member_id: member.id,
          measured_at: record.measured_at ? new Date(record.measured_at).toISOString() : new Date().toISOString(),
          ...values, report_notes: record.report_notes || 'Imported from device/system CSV',
          source: 'inbody_import', member_visible: true, created_by: session.user.id
        });
      }
      if (!inserts.length) throw new Error('No rows could be imported. Include member_number or external_member_id and at least one measurement column.');
      const { error } = await supabase.from('inbody_measurements').insert(inserts);
      if (error) throw error;
      setInbodyImportSummary(`Imported ${inserts.length} measurement(s). Skipped ${skipped.length} row(s) without a matching member or measurements.${skipped.length ? ' Unmatched: ' + skipped.slice(0,8).join(', ') : ''}`);
      setNotice({ kind: 'good', text: `Imported ${inserts.length} InBody measurement(s) from ${file.name}.` });
    } catch (error: any) {
      setNotice({ kind: 'bad', text: error?.message || 'Could not import this CSV file.' });
    } finally { setBusy(false); }
  }

  async function saveInBody(event: FormEvent) {
    event.preventDefault();
    if (!supabase || !branches[0] || !inbodyForm.member_id) return;
    const selected = members.find(member => member.id === inbodyForm.member_id);
    if (!selected) { setNotice({ kind: 'bad', text: 'Select a member from your permitted branch.' }); return; }
    setBusy(true);
    const number = (value: string) => value.trim() ? Number(value) : null;
    const segment = (keys: [string,string][]) => Object.fromEntries(keys.map(([name,key]) => [name,number(inbodyForm[key as keyof typeof inbodyForm] as string)]).filter(([,value]) => value !== null));
    const segmental_lean_mass = segment([['right_arm','leanRightArm'],['left_arm','leanLeftArm'],['trunk','leanTrunk'],['right_leg','leanRightLeg'],['left_leg','leanLeftLeg']]);
    const segmental_fat_mass = segment([['right_arm','fatRightArm'],['left_arm','fatLeftArm'],['trunk','fatTrunk'],['right_leg','fatRightLeg'],['left_leg','fatLeftLeg']]);
    const measurementValues = [inbodyForm.weight,inbodyForm.height,inbodyForm.bmi,inbodyForm.bodyFat,inbodyForm.fatMass,inbodyForm.muscle,inbodyForm.skeletalMuscle,inbodyForm.water,inbodyForm.protein,inbodyForm.minerals,inbodyForm.waistHip,inbodyForm.visceral,inbodyForm.ecw,inbodyForm.bmr,inbodyForm.score,inbodyForm.targetWeight,inbodyForm.weightControl,inbodyForm.fatControl,inbodyForm.muscleControl,inbodyForm.leanRightArm,inbodyForm.leanLeftArm,inbodyForm.leanTrunk,inbodyForm.leanRightLeg,inbodyForm.leanLeftLeg,inbodyForm.fatRightArm,inbodyForm.fatLeftArm,inbodyForm.fatTrunk,inbodyForm.fatRightLeg,inbodyForm.fatLeftLeg];
    const payload = { organization_id: branches[0].organization_id, member_id: selected.id, measured_at: new Date().toISOString(), weight_kg: number(inbodyForm.weight), height_cm: number(inbodyForm.height), bmi: number(inbodyForm.bmi), body_fat_percent: number(inbodyForm.bodyFat), body_fat_mass_kg: number(inbodyForm.fatMass), muscle_mass_kg: number(inbodyForm.muscle), skeletal_muscle_mass_kg: number(inbodyForm.skeletalMuscle), total_body_water_l: number(inbodyForm.water), protein_kg: number(inbodyForm.protein), minerals_kg: number(inbodyForm.minerals), waist_hip_ratio: number(inbodyForm.waistHip), visceral_fat_level: number(inbodyForm.visceral), ecw_tbw_ratio: number(inbodyForm.ecw), basal_metabolic_rate_kcal: number(inbodyForm.bmr), inbody_score: number(inbodyForm.score), target_weight_kg: number(inbodyForm.targetWeight), weight_control_kg: number(inbodyForm.weightControl), fat_control_kg: number(inbodyForm.fatControl), muscle_control_kg: number(inbodyForm.muscleControl), segmental_lean_mass, segmental_fat_mass, report_notes: inbodyForm.reportNotes.trim() || null, source: 'manual', member_visible: inbodyForm.visible, created_by: session.user.id };
    if (measurementValues.every(value => value.trim() === '')) { setNotice({ kind: 'bad', text: 'Enter at least one measurement.' }); setBusy(false); return; }
    const { error } = await supabase.from('inbody_measurements').insert(payload);
    setNotice(error ? { kind: 'bad', text: error.message } : { kind: 'good', text: `Measurement saved for ${selected.first_name} ${selected.last_name}.` });
    if (!error) setInbodyForm({ member_id: '', weight: '', height: '', bmi: '', bodyFat: '', fatMass: '', muscle: '', skeletalMuscle: '', water: '', protein: '', minerals: '', waistHip: '', visceral: '', ecw: '', bmr: '', score: '', targetWeight: '', weightControl: '', fatControl: '', muscleControl: '', leanRightArm: '', leanLeftArm: '', leanTrunk: '', leanRightLeg: '', leanLeftLeg: '', fatRightArm: '', fatLeftArm: '', fatTrunk: '', fatRightLeg: '', fatLeftLeg: '', reportNotes: '', visible: true });
    setBusy(false);
  }

  async function signOut() {
    if (!supabase || busy) return;
    setBusy(true);
    try {
      const { error } = await supabase.auth.signOut({ scope: 'local' });
      if (error) throw error;
      setMembers([]);
      setSession(null);
      setNotice(null);
    } catch (error) {
      setNotice({ kind: 'bad', text: `Could not sign out: ${error instanceof Error ? error.message : 'Please try again.'}` });
    } finally {
      setBusy(false);
    }
  }

  async function manageMemberAccess(member: Member, action: 'disable' | 'block' | 'enable' | 'unblock') {
    if (!supabase) return;
    const verb = action === 'disable' ? 'disable' : action === 'block' ? 'block' : 'restore';
    const reason = window.prompt(`Reason to ${verb} ${member.first_name} ${member.last_name} (optional):`, '');
    if (reason === null) return;
    setBusy(true);
    const { data, error } = await supabase.functions.invoke('manage-member-access', {
      body: { member_id: member.id, action, reason },
    });
    setBusy(false);
    if (error) {
      setNotice({ kind: 'bad', text: error.message });
      return;
    }
    setNotice({ kind: 'good', text: `${member.first_name} ${member.last_name}: access status is now ${data.status}. Existing app links were revoked when access was disabled. After restoring access, the member can verify the same mobile number again to reconnect automatically.` });
    await refresh();
  }
  async function resetMemberPassword(member: Member, nextPassword: string) {
    if (!supabase || nextPassword.length < 10) { setNotice({ kind: 'bad', text: 'Temporary password must contain at least 10 characters.' }); return; }
    setBusy(true);
    const { data, error } = await supabase.functions.invoke('admin-reset-member-password', {
      body: { member_id: member.id, temporary_password: nextPassword },
    });
    setBusy(false);
    if (error || data?.error) {
      const message = data?.message || error?.message || data?.error || 'Could not reset this member password.';
      setNotice({ kind: 'bad', text: message });
      return;
    }
    setResetTarget(null); setTemporaryPassword('');
    setNotice({ kind: 'good', text: `Temporary password set for ${member.first_name} ${member.last_name}. They will be required to choose a new password immediately after their next sign-in.` });
  }

  async function saveCoach(event: FormEvent) {
    event.preventDefault();
    if (!supabase || !coachForm.branch_id || !coachForm.display_name.trim()) return;
    setBusy(true);
    const { data, error } = await supabase.functions.invoke('manage-coaches', {
      body: {
        action: 'add',
        branch_id: coachForm.branch_id,
        display_name: coachForm.display_name.trim(),
        bio: coachForm.bio.trim(),
        qualifications: coachForm.qualifications.trim(),
        specialties: coachForm.specialties.split(',').map(value => value.trim()).filter(Boolean),
      },
    });
    setBusy(false);
    if (error || data?.error) {
      setNotice({ kind: 'bad', text: data?.error || error?.message || 'Could not add coach.' });
      return;
    }
    setCoachForm({ display_name: '', branch_id: '', bio: '', qualifications: '', specialties: '' });
    setNotice({ kind: 'good', text: `${data.coach.display_name} added as an active coach.` });
    await refresh();
  }

  async function removeCoach(coach: Trainer) {
    if (!supabase || !window.confirm(`Remove ${coach.display_name} from active coaches? Existing classes and training history will be retained.`)) return;
    setBusy(true);
    const { data, error } = await supabase.functions.invoke('manage-coaches', { body: { action: 'remove', trainer_id: coach.id } });
    setBusy(false);
    if (error || data?.error) {
      setNotice({ kind: 'bad', text: data?.error || error?.message || 'Could not remove coach.' });
      return;
    }
    setNotice({ kind: 'good', text: `${coach.display_name} was removed from the active coach list. Historical records were kept.` });
    await refresh();
  }

  async function recordManualCheckIn(member: Member) {
    if (!supabase || !member.home_branch_id) {
      setNotice({ kind: 'bad', text: 'This member has no assigned home branch. Set the member branch before checking in.' });
      return;
    }
    setBusy(true);
    try {
      const now = new Date().toISOString();
      const { data: membership, error: membershipError } = await supabase.from('memberships')
        .select('id')
        .eq('member_id', member.id)
        .eq('status', 'active')
        .lte('starts_at', now)
        .gte('ends_at', now)
        .limit(1)
        .maybeSingle();
      if (membershipError) {
        setNotice({ kind: 'bad', text: 'Could not verify this member subscription: ' + membershipError.message });
        return;
      }
      if (!membership) {
        setNotice({ kind: 'bad', text: 'This member record is active, but it has no current subscription. Use “Add subscription” on this member first; check-in is blocked until a valid plan is active.' });
        return;
      }
      const reason = window.prompt(`Manual check-in for ${member.first_name} ${member.last_name}. Add a note (optional):`, 'Front desk check-in');
      if (reason === null) return;
      const { error } = await supabase.rpc('record_manual_check_in', {
        p_member_id: member.id,
        p_branch_id: member.home_branch_id,
        p_reason: reason,
      });
      if (error) {
        const message = error.message.includes('MEMBER_ALREADY_CHECKED_IN')
          ? 'This member is already checked in. Use Manual check-out first.'
          : error.message.includes('MEMBER_CHECKED_IN_AT_ANOTHER_BRANCH')
            ? 'This member is currently checked in at another branch.'
            : error.message.includes('ACTIVE_MEMBERSHIP_REQUIRED')
              ? 'This member has no current active subscription. Add or renew a plan before check-in.'
              : error.message.includes('BRANCH_CAPACITY_REACHED')
                ? 'The branch has reached its capacity. Check someone out before admitting another member.'
                : error.message;
        setNotice({ kind: 'bad', text: message });
        return;
      }
      setNotice({ kind: 'good', text: `Manual check-in recorded for ${member.first_name} ${member.last_name}.` });
      await refresh();
    } catch (error) {
      setNotice({ kind: 'bad', text: error instanceof Error ? error.message : 'Manual check-in failed. Please try again.' });
    } finally {
      setBusy(false);
    }
  }

  async function recordManualCheckOut(member: Member) {
    if (!supabase || !member.home_branch_id) {
      setNotice({ kind: 'bad', text: 'This member has no assigned home branch.' });
      return;
    }
    const reason = window.prompt(`Manual check-out for ${member.first_name} ${member.last_name}. Add a note (optional):`, 'Front desk check-out');
    if (reason === null) return;
    setBusy(true);
    try {
      const { error } = await supabase.rpc('record_manual_check_out', {
        p_member_id: member.id,
        p_branch_id: member.home_branch_id,
        p_reason: reason,
      });
      if (error) {
        const message = error.message.includes('MEMBER_NOT_CHECKED_IN')
          ? 'This member is not currently checked in.'
          : error.message.includes('MEMBER_CHECKED_IN_AT_ANOTHER_BRANCH')
            ? 'This member is checked in at another branch. Check them out at that branch.'
            : error.message;
        setNotice({ kind: 'bad', text: message });
        return;
      }
      setNotice({ kind: 'good', text: `Manual check-out recorded for ${member.first_name} ${member.last_name}.` });
      await refresh();
    } catch (error) {
      setNotice({ kind: 'bad', text: error instanceof Error ? error.message : 'Manual check-out failed. Please try again.' });
    } finally {
      setBusy(false);
    }
  }

  if (!supabase) return <main className="center"><section className="auth-card"><div className="brand-mark">G</div><h1>Connect GymOS</h1><p>Copy <code>apps/admin/.env.example</code> to <code>apps/admin/.env.local</code> and add your Supabase URL and publishable key.</p></section></main>;

  if (!session) return <main className="center"><form className="auth-card" onSubmit={signIn}>
    <div className="brand-mark">G</div><p className="eyebrow">LOCAL GYM OPERATIONS</p>
    <h1>Welcome back</h1>
    <p className="muted">{isSignup ? 'Create an account with your Egyptian mobile number. Gym staff must approve it; if your member record is not created yet, staff will add it before approval. No SMS code is sent.' : 'Sign in with your mobile number and password. The existing admin email also works.'}</p>
    {notice && <p className={`notice ${notice.kind}`}>{notice.text}</p>}
    {isSignup && <>
      <label>First name<input type="text" autoComplete="given-name" maxLength={80} required value={signupFirstName} onChange={e => setSignupFirstName(e.target.value)} /></label>
      <label>Last name<input type="text" autoComplete="family-name" maxLength={80} required value={signupLastName} onChange={e => setSignupLastName(e.target.value)} /></label>
    </>}
    <label>{isSignup ? 'Mobile number' : 'Mobile number or admin email'}
      <input type="text" inputMode={isSignup ? 'tel' : 'text'} autoComplete="username" required value={phone} onChange={e => setPhone(e.target.value)} placeholder={isSignup ? '010XXXXXXXX' : '010XXXXXXXX or admin email'} />
    </label>
    <label>Password<input type="password" autoComplete={isSignup ? 'new-password' : 'current-password'} minLength={isSignup ? 8 : undefined} required value={password} onChange={e => setPassword(e.target.value)} /></label>
    <button type="submit" className="button primary" disabled={busy} aria-disabled={busy}>{busy ? 'Please wait…' : isSignup ? 'Create member account' : 'Sign in'}</button>
    {!isSignup && <button type="button" className="text-button" disabled={busy} onClick={() => void startPasswordRecovery()}>Forgot password?</button>}
    <button type="button" className="text-button" disabled={busy} onClick={() => { setIsSignup(value => !value); setPassword(''); setNotice(null); }}>{isSignup ? 'Back to sign in' : 'Create a member account'}</button>
  </form></main>;

  if (adminAccess === 'checking') return <main className="center"><section className="auth-card"><h1>Checking admin access</h1><p className="muted">GymOS verifies your owner role before loading private gym records.</p></section></main>;
  if (adminAccess !== 'owner') return <main className="center"><section className="auth-card"><h1>Admin access only</h1><p className="muted">This dashboard is restricted to active gym owners. Sign in with an owner account or ask the current owner to grant access.</p><button className="button secondary" onClick={signOut}>Sign out</button></section></main>;

  const pendingAccountPanel = accountRequests.length ? <section className="panel table-panel" style={{ marginBottom: 18 }}><div className="panel-heading"><div><h2>Pending account approvals ({accountRequests.length})</h2><p>Confirm the person's identity. If they signed up before a member record existed, add the member with the same mobile number first, then approve.</p></div><button className="button secondary" disabled={busy} onClick={() => void refresh()}>Refresh</button></div><div className="table-wrap"><table><thead><tr><th>MEMBER NAME</th><th>MOBILE NUMBER</th><th>REGISTERED</th><th>STATUS</th><th>REVIEW</th></tr></thead><tbody>{accountRequests.map(request => <tr key={request.id}><td>{[request.first_name, request.last_name].filter(Boolean).join(' ') || 'Name not provided'}</td><td>{displayEgyptianPhone(request.phone_normalized)}</td><td>{new Date(request.created_at).toLocaleString()}</td><td><span className="status pending">Pending</span></td><td><button className="text-button" disabled={busy} onClick={() => void reviewMemberAccount(request, 'approve')}>Approve</button><button className="text-button" disabled={busy} onClick={() => void reviewMemberAccount(request, 'reject')}>Reject</button></td></tr>)}</tbody></table></div></section> : null;
  const visibleMembers = members.filter(m => `${m.first_name} ${m.last_name} ${m.member_number} ${m.phone ?? ''} ${m.external_member_id ?? ''}`.toLowerCase().includes(search.toLowerCase()));
  const activeCount = stats.activeMemberships;
  const nav = (id: typeof activePage, label: string, icon: string) => <a className={`nav-item ${activePage === id ? 'selected' : ''}`} href={`#${id}`} onClick={(event) => { event.preventDefault(); setActivePage(id); setMobileNavOpen(false); }}><span>{icon}</span><span>{label}</span>{id === 'members' && <b>{members.length}</b>}</a>;
  const liveOccupancy = stats.inside === null ? 'No feed' : stats.capacity
    ? `${Math.max(0, Math.min(100, Math.round((stats.inside / stats.capacity) * 100)))}%`
    : 'No capacity data';
  return <main className="layout">
    {mobileNavOpen && <button type="button" aria-label="Close navigation" className="mobile-nav-scrim" onClick={() => setMobileNavOpen(false)} />}<aside className={`sidebar ${mobileNavOpen ? 'open' : ''}`}><a className="brand" href="#"><span className="brand-mark">G</span><span>gymOS<small>FITNESS CLUB</small></span></a><p className="nav-title">WORKSPACE</p>{nav('overview','Overview','◫')}{nav('members','Members','♙')}{nav('attendance','Attendance','◷')}{nav('classes','Classes','▦')}{nav('coaches','Coaches','♟')}{nav('operations','Finance & PT','£')}{nav('invitations','Guest invitations','♧')}{nav('feedback','Member feedback','✎')}{nav('inbody','InBody','◈')}<p className="nav-title">SETTINGS</p>{nav('entry','Entry settings','▣')}{nav('capacity','Branch capacity','▤')}{nav('member-settings','Guest settings','♧')}{nav('announcements','Announcements','✎')}{nav('plans','Membership plans','▧')}{nav('admins','Admin access','♙')}<div className="sidebar-bottom"><p>Running locally on your computer. Member data stays in your Supabase project.</p><button className="text-button" onClick={signOut}>Sign out</button></div></aside>
    <section className="main"><header className="topbar"><button type="button" className="mobile-menu-button" aria-label="Open navigation" aria-expanded={mobileNavOpen} onClick={() => setMobileNavOpen(v => !v)}>{mobileNavOpen ? '×' : '☰'}</button><span>Workspace <b>/</b> Overview</span><span className="profile">{displayEgyptianPhone(session.user.phone) === '—' ? 'Gym administrator' : displayEgyptianPhone(session.user.phone)}</span></header><div className="content"><div className="heading"><div><p className="eyebrow">YOUR GYM, AT A GLANCE</p><h1>Good day 👋</h1><p className="muted">A clear view of your members and daily operations.</p></div><button className="button primary" onClick={() => { setNotice(null); setShowForm(!showForm); }}>＋ Add member</button></div>
    {notice && <p className={`notice ${notice.kind}`}>{notice.text}</p>}
    {showForm && <section className="panel member-form"><div className="panel-heading"><div><h2>Add a member</h2><p>Create the member and set their password now. You can assign a subscription now or add one later from the Members page. Use Egyptian mobile numbers starting with 01.</p></div><button type="button" className="button secondary" onClick={() => setShowForm(false)}>Close</button></div><form onSubmit={addMember} className="form-grid"><label>First name<input required maxLength={80} value={form.first_name} onChange={e => setForm({ ...form, first_name: e.target.value })} /></label><label>Last name<input required maxLength={80} value={form.last_name} onChange={e => setForm({ ...form, last_name: e.target.value })} /></label><label>Mobile number<input type="tel" inputMode="tel" autoComplete="tel" required value={form.phone} onChange={e => setForm({ ...form, phone: e.target.value })} placeholder="01012345678" /></label><label>Initial password<input type="password" autoComplete="new-password" minLength={8} maxLength={72} required value={form.initial_password} onChange={e => setForm({ ...form, initial_password: e.target.value })} placeholder="Set the member's login password" /></label><label>GymOS member number (optional)<input maxLength={64} value={form.member_number} onChange={e => setForm({ ...form, member_number: e.target.value })} placeholder="Auto-generated if empty" /></label><label>External system member ID (optional)<input maxLength={120} value={form.external_member_id} onChange={e => setForm({ ...form, external_member_id: e.target.value })} placeholder="ID from your existing gym software" /></label><label>Membership plan<select value={form.plan_id} onChange={e => setForm({ ...form, plan_id: e.target.value })}><option value="">{plans.some(plan => plan.is_active) ? 'Use first active plan' : 'No subscription yet — add one later'}</option>{plans.filter(plan => plan.is_active).map(plan => <option key={plan.id} value={plan.id}>{plan.name} · {(plan.price_minor / 100).toFixed(2)} {plan.currency}</option>)}</select></label><button className="button primary" disabled={busy || !branches.length}>{busy ? 'Creating member…' : 'Create member'}</button></form></section>}
    {subscriptionTarget && <div className="modal-backdrop"><section className="panel reset-modal"><div className="panel-heading"><div><h2>Create subscription</h2><p>{subscriptionTarget.first_name} {subscriptionTarget.last_name} · {subscriptionTarget.member_number}</p></div><button type="button" className="button secondary" onClick={() => setSubscriptionTarget(null)}>Close</button></div><form onSubmit={createMemberSubscription} className="form-grid"><label>Plan<select required value={subscriptionForm.plan_id} onChange={e => setSubscriptionForm(v => ({ ...v, plan_id: e.target.value }))}><option value="">Choose a plan</option>{plans.filter(plan => plan.is_active).map(plan => <option key={plan.id} value={plan.id}>{plan.name} · {(plan.price_minor / 100).toFixed(2)} {plan.currency} · {plan.duration_days} days · {plan.guest_passes_per_period} guests</option>)}</select></label><label>Starts on<input type="date" required value={subscriptionForm.starts_on} onChange={e => setSubscriptionForm(v => ({ ...v, starts_on: e.target.value }))} /></label><label>Payment method<select value={subscriptionForm.payment_method} onChange={e => setSubscriptionForm(v => ({ ...v, payment_method: e.target.value }))}><option value="cash">Cash</option><option value="instapay">Instapay</option><option value="card">Card</option><option value="bank_transfer">Bank transfer</option><option value="other">Other</option></select></label><label>Payment status<select value={subscriptionForm.payment_status} onChange={e => setSubscriptionForm(v => ({ ...v, payment_status: e.target.value as 'paid' | 'pending' }))}><option value="paid">Paid</option><option value="pending">Pending</option></select></label><button className="button primary" disabled={busy || !plans.some(plan => plan.is_active)}>{busy ? 'Creating…' : 'Create subscription'}</button></form></section></div>}
    {resetTarget && <div className="modal-backdrop"><section className="panel reset-modal"><div className="panel-heading"><div><h2>Reset member password</h2><p>{resetTarget.first_name} {resetTarget.last_name} · {resetTarget.member_number}</p></div><button type="button" className="button secondary" onClick={() => setResetTarget(null)}>Close</button></div><p className="muted">Set a temporary password. The member must replace it before they can enter the website.</p><form onSubmit={event => { event.preventDefault(); void resetMemberPassword(resetTarget, temporaryPassword); }} className="form-grid"><label style={{ gridColumn: '1 / -1' }}>Temporary password<input type="password" autoComplete="new-password" minLength={10} maxLength={72} required value={temporaryPassword} onChange={e => setTemporaryPassword(e.target.value)} placeholder="At least 10 characters" /></label><button className="button primary" disabled={busy || temporaryPassword.length < 10}>{busy ? 'Resetting…' : 'Set temporary password'}</button></form></section></div>}
    {activePage === 'overview' && <><div className="stats"><article className="panel stat"><span>Members</span><strong>{members.length}</strong><small>Database records visible to your role</small></article><article className="panel stat"><span>Active memberships</span><strong>{activeCount}</strong><small>Active on today’s date</small></article><article className="panel stat"><span>Total visits</span><strong>{stats.totalVisits}</strong><small>All recorded member check-ins</small></article><article className="panel stat"><span>Check-ins today</span><strong>{stats.todayCheckins}</strong><small>Attendance events recorded today</small></article><article className="panel stat"><span>Latest occupancy</span><strong>{liveOccupancy}</strong><small>{stats.occupancyUpdated ? `Feed updated ${new Date(stats.occupancyUpdated).toLocaleTimeString()}` : 'Awaiting the first occupancy snapshot'}</small></article></div><div className="overview-grid"><section className="panel table-panel"><div className="panel-heading"><div><h2>Recent attendance</h2><p>Latest records read from the database.</p></div><button className="button secondary" onClick={() => setActivePage('attendance')}>View all</button></div><div className="table-wrap"><table><thead><tr><th>MEMBER</th><th>BRANCH</th><th>EVENT</th><th>SOURCE</th><th>TIME</th></tr></thead><tbody>{visits.slice(0,5).map(v=><tr key={v.id}><td>{v.members ? `${v.members.first_name} ${v.members.last_name} · ${v.members.member_number}` : v.member_id.slice(0,8)}</td><td>{v.branches?.name ?? v.branch_id.slice(0,8)}</td><td>{v.event_type}</td><td>{v.source}</td><td>{new Date(v.occurred_at).toLocaleString()}</td></tr>)}{!visits.length&&<tr><td colSpan={5} className="empty">No attendance events yet.</td></tr>}</tbody></table></div></section><section className="panel table-panel"><div className="panel-heading"><div><h2>Upcoming classes</h2><p>Scheduled in your permitted organization.</p></div><button className="button secondary" onClick={() => setActivePage('classes')}>View all</button></div>{classes.slice(0,4).map(c=><div className="mini-row" key={c.id}><span><strong>{c.title}</strong><small>{new Date(c.starts_at).toLocaleString()}</small></span><b>{c.capacity} spots</b></div>)}{!classes.length&&<p className="empty">No upcoming classes.</p>}</section></div></>}
    {activePage === 'members' && <>{pendingAccountPanel}<section className="panel table-panel"><div className="panel-heading"><div><h2>Members</h2><p>Search the member records you are allowed to view.</p></div><button className="button secondary" onClick={() => void refresh()}>{busy ? 'Refreshing…' : 'Refresh'}</button></div><label className="search">⌕ <input placeholder="Search name, mobile number or member number" value={search} onChange={e => setSearch(e.target.value)} /></label><div className="table-wrap"><table><thead><tr><th>MEMBER</th><th>MEMBER NUMBER</th><th>GYMOS ID</th><th>EXTERNAL ID</th><th>STATUS</th><th>MOBILE NUMBER</th><th>MEMBER ACTIONS</th></tr></thead><tbody>{visibleMembers.map(m => <tr key={m.id}><td>{m.first_name} {m.last_name}</td><td>{m.member_number}</td><td title={m.id}><code>{m.id.slice(0, 8)}…</code></td><td>{m.external_member_id || '—'}</td><td><span className={`status ${m.status}`}>{m.status}</span></td><td>{displayEgyptianPhone(m.phone)}</td><td><span className="muted">Phone + password login</span><button className="text-button" disabled={busy} onClick={() => void updateMemberPhone(m)}>{m.phone ? 'Update mobile' : 'Add mobile number'}</button><button className="text-button" disabled={busy || !m.phone} onClick={() => void createMemberLogin(m)}>Create login</button><button className="text-button" disabled={busy || !plans.some(plan => plan.is_active)} onClick={() => { setSubscriptionTarget(m); setSubscriptionForm({ plan_id: plans.find(plan => plan.is_active)?.id || '', starts_on: new Date().toISOString().slice(0, 10), payment_method: 'cash', payment_status: 'paid' }); }}>Add subscription</button><button className="text-button" disabled={busy} onClick={() => { setResetTarget(m); setTemporaryPassword(''); }}>Set temporary password</button><button className="text-button" disabled={busy || m.status !== 'active'} onClick={() => void recordManualCheckIn(m)}>Manual check-in</button><button className="text-button" disabled={busy} onClick={() => void recordManualCheckOut(m)}>Manual check-out</button>{m.status === 'active' ? <><button className="text-button" disabled={busy} onClick={() => void manageMemberAccess(m, 'disable')}>Disable</button><button className="text-button" disabled={busy} onClick={() => void manageMemberAccess(m, 'block')}>Block</button></> : <button className="text-button" disabled={busy} onClick={() => void manageMemberAccess(m, m.status === 'suspended' ? 'unblock' : 'enable')}>Restore</button>}</td></tr>)}{!visibleMembers.length && <tr><td colSpan={7} className="empty">{busy ? 'Loading members…' : 'No member records yet. Add one to begin.'}</td></tr>}</tbody></table></div></section></>}
    {activePage === 'attendance' && <section className="panel table-panel"><div className="panel-heading"><div><h2>Attendance</h2><p>Live attendance feed. Each QR scan checks in or checks out; staff can also record either action manually.</p></div><button className="button secondary" onClick={() => void refresh()}>Refresh</button></div><div className="table-wrap"><table><thead><tr><th>MEMBER ID</th><th>BRANCH ID</th><th>EVENT</th><th>SOURCE</th><th>TIME</th></tr></thead><tbody>{visits.map(v=><tr key={v.id}><td>{v.members ? `${v.members.first_name} ${v.members.last_name} · ${v.members.member_number}` : v.member_id}</td><td>{v.branches?.name ?? v.branch_id}</td><td>{v.event_type}</td><td>{v.source}</td><td>{new Date(v.occurred_at).toLocaleString()}</td></tr>)}{!visits.length&&<tr><td colSpan={5} className="empty">No attendance events yet.</td></tr>}</tbody></table></div></section>}
    {activePage === 'invitations' && <section className="panel table-panel"><div className="panel-heading"><div><h2>Guest invitations</h2><p>Upcoming guests registered by members, subject to each gym’s invitation setting.</p></div><button className="button secondary" onClick={() => void refresh()}>Refresh</button></div><div className="table-wrap"><table><thead><tr><th>GUEST</th><th>CONTACT</th><th>MEMBER HOST</th><th>VISIT DATE</th><th>STATUS</th></tr></thead><tbody>{invitations.map(invite=><tr key={invite.id}><td>{invite.guest_name}</td><td>{invite.guest_phone ?? '—'}</td><td>{invite.members ? `${invite.members.first_name} ${invite.members.last_name} · ${invite.members.member_number}` : 'Member'}</td><td>{new Date(`${invite.visit_on}T12:00:00`).toLocaleDateString()}</td><td>{invite.status}</td></tr>)}{!invitations.length&&<tr><td colSpan={5} className="empty">No upcoming guest invitations.</td></tr>}</tbody></table></div></section>}
    {activePage === 'feedback' && <section className="panel table-panel"><div className="panel-heading"><div><h2>Member feedback</h2><p>Ratings and comments submitted in the member app.</p></div><button className="button secondary" onClick={() => void refresh()}>Refresh</button></div><div className="table-wrap"><table><thead><tr><th>MEMBER</th><th>TOPIC</th><th>RATING</th><th>COMMENT</th><th>RECEIVED</th><th>STATUS</th></tr></thead><tbody>{feedbackRows.map(row=><tr key={row.id}><td>{row.members ? `${row.members.first_name} ${row.members.last_name} · ${row.members.member_number}` : 'Member'}</td><td>{row.category}</td><td>{'★'.repeat(row.rating)}</td><td>{row.message}</td><td>{new Date(row.created_at).toLocaleString()}</td><td><select aria-label="Feedback status" value={row.status} onChange={e => void updateFeedbackStatus(row,e.target.value)}><option value="new">New</option><option value="reviewed">Reviewed</option><option value="closed">Closed</option></select></td></tr>)}{!feedbackRows.length&&<tr><td colSpan={6} className="empty">No member feedback received yet.</td></tr>}</tbody></table></div></section>}
    {activePage === 'classes' && <section className="panel table-panel">
      <div className="panel-heading"><div><h2>Classes and reservations</h2><p>Publish a schedule; members can reserve from their app.</p></div><button className="button secondary" onClick={() => void refresh()}>Refresh</button></div>
      <form onSubmit={saveClass} className="form-grid">
        <label>Class name<input required value={classForm.title} onChange={e => setClassForm({ ...classForm, title: e.target.value })} placeholder="Strength & Conditioning" /></label>
        <label>Class type<select required value={classForm.class_type_id} onChange={e => setClassForm({ ...classForm, class_type_id: e.target.value })}><option value="">Choose type</option>{classTypes.map(type => <option key={type.id} value={type.id}>{type.name}</option>)}</select></label>
        <label>Coach<select value={classForm.trainer_id} onChange={e => setClassForm({ ...classForm, trainer_id: e.target.value })}><option value="">No coach selected</option>{trainers.filter(trainer => trainer.branch_id === branches[0]?.id).map(trainer => <option key={trainer.id} value={trainer.id}>{trainer.display_name}</option>)}</select></label>
        <label>Starts at<input type="datetime-local" required value={classForm.starts_at} onChange={e => setClassForm({ ...classForm, starts_at: e.target.value })} /></label>
        <label>Ends at<input type="datetime-local" required value={classForm.ends_at} onChange={e => setClassForm({ ...classForm, ends_at: e.target.value })} /></label>
        <label>Capacity<input type="number" min="1" max="500" required value={classForm.capacity} onChange={e => setClassForm({ ...classForm, capacity: Number(e.target.value) })} /></label>
        <button className="button primary" disabled={busy || !branches.length || !classTypes.length}>{busy ? 'Saving…' : editingClassId ? 'Save class changes' : 'Publish class'}</button>{editingClassId && <button type="button" className="button secondary" disabled={busy} onClick={() => { setEditingClassId(null); setClassForm({ title: '', class_type_id: '', trainer_id: '', starts_at: '', ends_at: '', capacity: 16 }); }}>Cancel edit</button>}
      </form>
      <div className="table-wrap"><table><thead><tr><th>CLASS</th><th>STARTS AT</th><th>ENDS AT</th><th>CAPACITY</th><th>STATUS</th><th>ADMIN ACTIONS</th></tr></thead><tbody>{classes.map(c=><tr key={c.id}><td>{c.title}</td><td>{new Date(c.starts_at).toLocaleString()}</td><td>{new Date(c.ends_at).toLocaleTimeString()}</td><td>{c.capacity}</td><td>{c.status}</td><td><button className="text-button" disabled={busy || c.status !== 'scheduled'} onClick={() => editClass(c)}>Edit</button><button className="text-button" disabled={busy || c.status !== 'scheduled'} onClick={() => void deleteClass(c)}>Delete</button></td></tr>)}{!classes.length&&<tr><td colSpan={6} className="empty">No classes have been created yet.</td></tr>}</tbody></table></div>
    </section>}
    {activePage === 'coaches' && <section className="panel table-panel">
      <div className="panel-heading"><div><h2>Coach management</h2><p>Add coaches to a branch or deactivate them. Deactivation keeps class and personal-training history intact.</p></div><button className="button secondary" onClick={() => void refresh()}>Refresh</button></div>
      <form onSubmit={saveCoach} className="form-grid">
        <label>Coach name<input required maxLength={120} value={coachForm.display_name} onChange={e => setCoachForm({ ...coachForm, display_name: e.target.value })} placeholder="Coach full name" /></label>
        <label>Branch<select required value={coachForm.branch_id} onChange={e => setCoachForm({ ...coachForm, branch_id: e.target.value })}><option value="">Choose branch</option>{branches.map(branch => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select></label>
        <label>Qualifications<input maxLength={500} value={coachForm.qualifications} onChange={e => setCoachForm({ ...coachForm, qualifications: e.target.value })} placeholder="Certificates / experience" /></label>
        <label>Specialties<input maxLength={500} value={coachForm.specialties} onChange={e => setCoachForm({ ...coachForm, specialties: e.target.value })} placeholder="Strength, HIIT, bodybuilding" /></label>
        <label style={{ gridColumn: '1 / -1' }}>Bio<textarea rows={3} maxLength={1000} value={coachForm.bio} onChange={e => setCoachForm({ ...coachForm, bio: e.target.value })} /></label>
        <button className="button primary" disabled={busy || !branches.length}>{busy ? 'Saving…' : 'Add coach'}</button>
      </form>
      <h3>Active coaches</h3>
      <div className="table-wrap"><table><thead><tr><th>COACH</th><th>BRANCH</th><th>QUALIFICATIONS</th><th>SPECIALTIES</th><th>ACTION</th></tr></thead><tbody>
        {trainers.map(coach => <tr key={coach.id}><td><strong>{coach.display_name}</strong>{coach.bio && <small>{coach.bio}</small>}</td><td>{branches.find(branch => branch.id === coach.branch_id)?.name || '—'}</td><td>{coach.qualifications || '—'}</td><td>{coach.specialties?.join(', ') || '—'}</td><td><button className="text-button" disabled={busy} onClick={() => void removeCoach(coach)}>Remove</button></td></tr>)}
        {!trainers.length && <tr><td colSpan={5} className="empty">No active coaches yet. Add the first coach above.</td></tr>}
      </tbody></table></div>
    </section>}
    {activePage === 'inbody' && <div className="settings-grid">
      <section className="panel table-panel"><h2>InBody measurements</h2><p>Choose how measurements enter GymOS. All imported and manually entered results use the existing InBody records and appear in the member portal when shared.</p>
        <div className="form-grid">
          <button type="button" className={inbodyMode === 'manual' ? 'button primary' : 'button secondary'} onClick={() => setInbodyMode('manual')}>Manual entry</button>
          <button type="button" className={inbodyMode === 'import' ? 'button primary' : 'button secondary'} onClick={() => setInbodyMode('import')}>Import device/system CSV</button>
          <button type="button" className={inbodyMode === 'integration' ? 'button primary' : 'button secondary'} onClick={() => setInbodyMode('integration')}>Connect device / system</button>
        </div>
        {inbodyMode === 'manual' && <><h3>Record a measurement manually</h3><form onSubmit={saveInBody} className="form-grid"><label>Member<select required value={inbodyForm.member_id} onChange={e => setInbodyForm({ ...inbodyForm, member_id: e.target.value })}><option value="">Choose member</option>{members.map(m => <option key={m.id} value={m.id}>{m.first_name} {m.last_name} · {m.member_number}</option>)}</select></label>{([
          ['weight','Weight (kg)'],['height','Height (cm)'],['bmi','BMI'],['bodyFat','Body fat (%)'],['fatMass','Fat mass (kg)'],['muscle','Muscle mass (kg)'],['skeletalMuscle','Skeletal muscle mass (kg)'],['water','Total body water (L)'],['protein','Protein (kg)'],['minerals','Minerals (kg)'],['waistHip','Waist / hip ratio'],['visceral','Visceral fat level'],['ecw','ECW / TBW ratio'],['bmr','Basal metabolic rate (kcal)'],['score','InBody score'],['targetWeight','Target weight (kg)'],['weightControl','Weight control (kg)'],['fatControl','Fat control (kg)'],['muscleControl','Muscle control (kg)'],
        ] as const).map(([key,label]) => <label key={key}>{label}<input type="number" step="0.01" value={inbodyForm[key]} onChange={e => setInbodyForm({ ...inbodyForm, [key]: e.target.value })} /></label>)}<h3>Segmental lean mass · kg</h3>{([['leanRightArm','Right arm'],['leanLeftArm','Left arm'],['leanTrunk','Trunk'],['leanRightLeg','Right leg'],['leanLeftLeg','Left leg']] as const).map(([key,label])=><label key={key}>{label}<input type="number" min="0" step="0.01" value={inbodyForm[key]} onChange={e=>setInbodyForm({...inbodyForm,[key]:e.target.value})}/></label>)}<h3>Segmental fat mass · kg</h3>{([['fatRightArm','Right arm'],['fatLeftArm','Left arm'],['fatTrunk','Trunk'],['fatRightLeg','Right leg'],['fatLeftLeg','Left leg']] as const).map(([key,label])=><label key={key}>{label}<input type="number" min="0" step="0.01" value={inbodyForm[key]} onChange={e=>setInbodyForm({...inbodyForm,[key]:e.target.value})}/></label>)}<label>Gym notes<textarea maxLength={2000} rows={3} value={inbodyForm.reportNotes} onChange={e=>setInbodyForm({...inbodyForm,reportNotes:e.target.value})}/></label><label className="check-label"><input type="checkbox" checked={inbodyForm.visible} onChange={e => setInbodyForm({ ...inbodyForm, visible: e.target.checked })} /> Share result with member portal</label><button className="button primary" disabled={busy || !inbodyForm.member_id}>{busy ? 'Saving…' : 'Save measurement'}</button></form></>}
        {inbodyMode === 'import' && <><h3>Import a device or gym-system export</h3><p>Export the scan results as a CSV file from the InBody device software or your existing gym system, then upload it here. Match members using GymOS member number or external system member ID.</p><label>Choose CSV file<input type="file" accept=".csv,text/csv" disabled={busy} onChange={e => { const file=e.currentTarget.files?.[0]; if(file) void importInBodyCsv(file); e.currentTarget.value=''; }} /></label><p className="muted">Supported headers include member_number, external_member_id, measured_at, weight_kg, height_cm, bmi, body_fat_percent, body_fat_mass_kg, skeletal_muscle_mass_kg, total_body_water_l, visceral_fat_level, basal_metabolic_rate_kcal and inbody_score. Common short labels such as Weight, Body Fat and Score are also recognized.</p><div className="mini-row"><span><strong>Import status</strong><small>{inbodyImportSummary || 'Waiting for a CSV export.'}</small></span><b>{busy ? 'Importing…' : 'Ready'}</b></div></>}
        {inbodyMode === 'integration' && <><h3>Direct device / system connection</h3><p>GymOS is ready to store imported InBody results, but a live connection requires the exact device model or gym software and its supported API, export protocol, or integration credentials.</p><div className="mini-row"><span><strong>InBody device software export</strong><small>Available now through the CSV import option.</small></span><b>Supported</b></div><div className="mini-row"><span><strong>Live API / automatic sync</strong><small>Not connected yet. No device credentials or external system endpoints are configured.</small></span><b>Setup required</b></div><p>To activate automatic sync, provide the InBody model (for example, the exact machine series), the software name/version used by the gym, and its API or integration documentation. Never paste passwords or secret API keys into this page.</p><button type="button" className="button secondary" onClick={() => setInbodyMode('import')}>Use CSV import for now</button></>}
      </section>
      <section className="panel table-panel"><h2>How results reach members</h2><p>Manual entry is saved as a manual scan. CSV uploads are labeled as device/system imports. Members only see results when the measurement is marked visible. The website does not claim a device is connected until its actual integration is configured and tested.</p><p className="muted">Existing records and the mobile app's InBody screen remain unchanged.</p></section>
    </div>}
{activePage === 'entry' && <div className="settings-grid"><section className="panel table-panel"><h2>Gym entry pass</h2><p>Select the system your gym actually uses. QR is supported in Expo Go; NFC requires compatible hardware and a native iOS build.</p>
        <label>Member pass mode<select value={passMode} onChange={e => setPassMode(e.target.value as 'qr' | 'nfc' | 'both')}><option value="qr">QR code</option><option value="nfc">NFC</option><option value="both">QR and NFC</option></select></label>
        <div className="mini-row"><span><strong>Staff check-in</strong><small>Manual fallback is available for authorized staff.</small></span><b>Ready</b></div>
        <button className="button primary" disabled={busy || !branches.length} onClick={() => void saveEntrySettings()}>{busy ? 'Saving…' : 'Save entry settings'}</button>
      </section></div>}
    {activePage === 'member-settings' && <div className="settings-grid"><section className="panel table-panel"><h2>Guest invitations</h2><p>Members can register guests only when this gym setting is enabled.</p>
        <form onSubmit={saveGuestSettings} className="form-grid"><label className="check-label"><input type="checkbox" checked={guestInvitesEnabled} onChange={e => setGuestInvitesEnabled(e.target.checked)} /> Allow member guest invitations</label><label>Maximum guests per member per day<input type="number" min="1" max="20" value={guestInviteLimit} onChange={e => setGuestInviteLimit(Number(e.target.value))} /></label><button className="button primary" disabled={busy || !branches.length}>{busy ? 'Saving…' : 'Save gym settings'}</button></form>
      </section></div>}
    {activePage === 'announcements' && <div className="settings-grid"><section className="panel table-panel"><h2>Gym announcement</h2><p>Publish an update that appears in the member app for this gym.</p>
        <form onSubmit={publishAnnouncement} className="form-grid"><label>Title<input required maxLength={120} value={announcement.title} onChange={e => setAnnouncement({ ...announcement, title: e.target.value })} /></label><label>Message<textarea required maxLength={4000} rows={4} value={announcement.body} onChange={e => setAnnouncement({ ...announcement, body: e.target.value })} /></label><label>Show for<select value={announcementHours} onChange={e => setAnnouncementHours(Number(e.target.value))}><option value={1}>1 hour</option><option value={6}>6 hours</option><option value={12}>12 hours</option><option value={24}>1 day</option><option value={72}>3 days</option><option value={168}>7 days</option><option value={720}>30 days</option></select></label><button className="button primary" disabled={busy || !branches.length}>{busy ? 'Publishing…' : 'Publish announcement'}</button></form>
      </section></div>}
    {activePage === 'capacity' && <div className="settings-grid"><section className="panel table-panel"><h2>Branch capacity</h2><p>Member occupancy is calculated against each location’s configured capacity.</p>
        {branches.map(branch => <div className="mini-row" key={branch.id}><span><strong>{branch.name}</strong><small>Maximum people inside</small></span><label>Capacity<input aria-label={`${branch.name} capacity`} type="number" min="1" max="10000" value={branch.capacity ?? ''} onChange={e => setBranches(rows => rows.map(row => row.id === branch.id ? { ...row, capacity: Number(e.target.value) || null } : row))} /></label><button className="button secondary" disabled={busy || !branch.capacity} onClick={() => branch.capacity && void saveBranchCapacity(branch, branch.capacity)}>Save</button></div>)}
      </section></div>}
    {activePage === 'plans' && <div className="settings-grid"><section className="panel table-panel"><h2>Membership plans</h2><p>Create and manage subscription prices, duration, guest passes and freeze days. Guest allowances are per membership period.</p>
        {plans.map(plan => <div className="mini-row" key={plan.id}><span><strong>{plan.name}</strong><small>{plan.description || 'No description'}</small></span><label>Price (EGP)<input aria-label={`${plan.name} price`} type="number" min="0" step="1" value={plan.price_minor / 100} onChange={e => setPlans(rows => rows.map(row => row.id === plan.id ? { ...row, price_minor: Math.max(0, Math.round(Number(e.target.value || 0) * 100)) } : row))} /></label><label>Duration (days)<input aria-label={`${plan.name} duration in days`} type="number" min="1" max="3650" step="1" value={plan.duration_days} onChange={e => setPlans(rows => rows.map(row => row.id === plan.id ? { ...row, duration_days: Math.max(1, Number(e.target.value || 1)) } : row))} /></label><label>Guests / period<input aria-label={`${plan.name} guest passes`} type="number" min="0" max="100" step="1" value={plan.guest_passes_per_period} onChange={e => setPlans(rows => rows.map(row => row.id === plan.id ? { ...row, guest_passes_per_period: Math.max(0, Number(e.target.value || 0)) } : row))} /></label><label>Freeze days<input aria-label={`${plan.name} freeze days`} type="number" min="0" max="365" step="1" value={plan.freeze_days_per_period} onChange={e => setPlans(rows => rows.map(row => row.id === plan.id ? { ...row, freeze_days_per_period: Math.max(0, Number(e.target.value || 0)) } : row))} /></label><label className="check-label"><input type="checkbox" checked={plan.is_active} onChange={e => setPlans(rows => rows.map(row => row.id === plan.id ? { ...row, is_active: e.target.checked } : row))} /> Active</label><button className="button secondary" disabled={busy} onClick={() => void savePlan(plan)}>Save</button></div>)}
        <form onSubmit={createPlan} className="form-grid"><h3>Create subscription plan</h3><label>Plan name<input required maxLength={100} value={newPlan.name} onChange={e => setNewPlan(v => ({ ...v, name: e.target.value }))} /></label><label>Description<input maxLength={240} value={newPlan.description} onChange={e => setNewPlan(v => ({ ...v, description: e.target.value }))} /></label><label>Price (EGP)<input type="number" min="0" step="1" required value={newPlan.price} onChange={e => setNewPlan(v => ({ ...v, price: Math.max(0, Number(e.target.value || 0)) }))} /></label><label>Duration (days)<input type="number" min="1" max="3650" required value={newPlan.duration_days} onChange={e => setNewPlan(v => ({ ...v, duration_days: Math.max(1, Number(e.target.value || 1)) }))} /></label><label>Guests per period<input type="number" min="0" max="100" required value={newPlan.guest_passes_per_period} onChange={e => setNewPlan(v => ({ ...v, guest_passes_per_period: Math.max(0, Number(e.target.value || 0)) }))} /></label><label>Freeze days per period<input type="number" min="0" max="365" required value={newPlan.freeze_days_per_period} onChange={e => setNewPlan(v => ({ ...v, freeze_days_per_period: Math.max(0, Number(e.target.value || 0)) }))} /></label><button className="button primary" disabled={busy || !branches.length}>{busy ? 'Saving…' : 'Create plan'}</button></form>
      </section></div>}
    {activePage === 'admins' && <div className="settings-grid"><section className="panel table-panel"><h2>Admin accounts</h2><p>Create a phone-and-password owner login. This action is available only after signing in with the current owner account.</p>
        <form onSubmit={createOwnerPhoneLogin} className="form-grid"><label>New owner mobile number<input type="tel" inputMode="tel" autoComplete="tel" required value={newAdminPhone} onChange={e => setNewAdminPhone(e.target.value)} placeholder="01060166400" /></label><label>New owner password<input type="password" autoComplete="new-password" minLength={8} maxLength={72} required value={newAdminPassword} onChange={e => setNewAdminPassword(e.target.value)} placeholder="At least 8 characters" /></label><button className="button primary" disabled={busy}>{busy ? 'Creating…' : 'Create owner phone login'}</button></form>
        <form onSubmit={grantAdmin} className="form-grid"><label>Existing GymOS account mobile number<input type="tel" inputMode="tel" autoComplete="tel" required value={newAdminPhone} onChange={e => setNewAdminPhone(e.target.value)} placeholder="+2010XXXXXXXX" /></label><button className="button secondary" disabled={busy}>{busy ? 'Updating…' : 'Grant owner access to existing account'}</button></form>
      </section><section className="panel table-panel"><h2>Current pilot data</h2><p>All displayed metrics are fetched from Supabase. Seed records are synthetic.</p><div className="mini-row"><span><strong>Supabase project</strong><small>GymOS · Frankfurt</small></span><b>Connected</b></div><div className="mini-row"><span><strong>Branch</strong><small>{branches[0]?.name ?? 'No branch in your scope'}</small></span><b>{branches.length}</b></div></section></div>}
    {activePage === 'operations' && <OperationsPortal branches={branches} members={members} trainers={trainers} plans={plans} userId={session.user.id} />}
    <p className="disclaimer">Dashboard access is enforced by Supabase Auth and row-level security. Counts are live database queries; seeded rows are synthetic examples, not real gym activity.</p>
    </div></section>
  </main>;
}

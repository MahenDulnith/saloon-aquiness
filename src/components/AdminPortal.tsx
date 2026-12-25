import React, { useState, useMemo, useRef, useEffect } from 'react';
import { 
  Calendar as CalendarIcon, 
  Clock, 
  Search, 
  Phone, 
  Check, 
  Sparkles, 
  Lock,
  LogOut, 
  Globe, 
  ChevronRight, 
  ChevronLeft,
  MoreHorizontal, 
  Plus, 
  Camera, 
  Users, 
  Scissors, 
  BarChart3, 
  TrendingUp, 
  X, 
  User, 
  Trash2,
  CalendarDays,
  ListOrdered,
  SlidersHorizontal,
  Mail,
  ShieldCheck,
  CheckCircle2,
  Smartphone,
  AlertTriangle,
  AlertCircle,
  KeyRound,
  Eye,
  EyeOff,
  MessageSquare,
  Share
} from 'lucide-react';
import { sendPasswordResetEmail, updatePassword } from 'firebase/auth';
import { auth, isFirebaseConfigured } from '../firebase/config';
import { Appointment, SalonService, StaffMember, AppointmentStatus, ServiceCategory, CurrentStaffUser } from '../types';
import { StorageService } from '../services/storage';
import { FirebaseService } from '../services/firebaseService';
import { IosInstallModal } from './PWAInstallBanner';
import { 
  getSriLankaTimeParts, 
  getSriLankaTodayIso, 
  addDaysToIso, 
  formatSriLankaDateStr,
  SRI_LANKA_TIMEZONE 
} from '../utils/sriLankaTime';

interface AdminPortalProps {
  currentUser: CurrentStaffUser;
  appointments: Appointment[];
  services: SalonService[];
  staff: StaffMember[];
  onAppointmentsUpdated: () => void;
  onServicesUpdated: () => void;
  onStaffUpdated: () => void;
  onCurrentUserUpdated?: (user: CurrentStaffUser) => void;
  onExitToClientWebsite?: () => void;
  onLockPortal?: () => void;
}

// ---------- Earnings (salon salary split) ----------
// Each stylist keeps STAFF_SHARE_PERCENT of the jobs they complete; the rest goes to the owner.
// The owner keeps 100% of their own jobs plus the remaining share of every other stylist's jobs.
const STAFF_SHARE_PERCENT = 50;
const OWNER_STAFF_ID = 'staff-1';

const calcEarnings = (jobs: Appointment[], knownStaffIds: Set<string>, id: string) => {
  let own = 0;
  let ownCount = 0;
  let team = 0;
  let teamCount = 0;
  for (const a of jobs) {
    if (!knownStaffIds.has(a.staffId)) continue;
    if (a.staffId === id) {
      own += a.servicePrice || 0;
      ownCount++;
    } else if (id === OWNER_STAFF_ID) {
      team += a.servicePrice || 0;
      teamCount++;
    }
  }
  const ownEarned = id === OWNER_STAFF_ID ? own : Math.round((own * STAFF_SHARE_PERCENT) / 100);
  const teamEarned = Math.round((team * (100 - STAFF_SHARE_PERCENT)) / 100);
  return { own, ownCount, ownEarned, team, teamCount, teamEarned, total: ownEarned + teamEarned };
};

export const AdminPortal: React.FC<AdminPortalProps> = ({
  currentUser,
  appointments,
  services,
  staff,
  onAppointmentsUpdated,
  onServicesUpdated,
  onStaffUpdated,
  onCurrentUserUpdated,
  onExitToClientWebsite,
  onLockPortal
}) => {
  // Navigation tabs: 'queue' | 'calendar' | 'clients' | 'settings'
  const [activeTab, setActiveTab] = useState<'queue' | 'calendar' | 'clients' | 'settings'>('queue');

  // Queue sub-filters
  const [queueScope, setQueueScope] = useState<'all' | 'mine'>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Settings subviews: 'root' | 'staff' | 'services' | 'analytics'
  const [settingsSubView, setSettingsSubView] = useState<'root' | 'staff' | 'services' | 'analytics' | 'earnings'>('root');

  // Modals
  const [showStaffModal, setShowStaffModal] = useState<boolean>(false);
  const [editingStaff, setEditingStaff] = useState<StaffMember | null>(null);

  const [showServiceModal, setShowServiceModal] = useState<boolean>(false);
  const [editingService, setEditingService] = useState<SalonService | null>(null);

  const [showProfileMenu, setShowProfileMenu] = useState<boolean>(false);
  const [actionAppointment, setActionAppointment] = useState<Appointment | null>(null);
  const [showInstallGuide, setShowInstallGuide] = useState<boolean>(false);

  // Walk-in / Direct Job Modal State (for villagers and walk-in clients)
  const [showWalkInModal, setShowWalkInModal] = useState<boolean>(false);
  const [walkInCustomerName, setWalkInCustomerName] = useState<string>('');
  const [walkInCustomerPhone, setWalkInCustomerPhone] = useState<string>('');
  const [walkInServiceId, setWalkInServiceId] = useState<string>('');
  const [walkInPrice, setWalkInPrice] = useState<string>('');
  const [walkInStaffId, setWalkInStaffId] = useState<string>('');
  const [walkInStatus, setWalkInStatus] = useState<AppointmentStatus>('completed');
  const [walkInNotes, setWalkInNotes] = useState<string>('');
  const [isSavingWalkIn, setIsSavingWalkIn] = useState<boolean>(false);

  // Modern In-App Confirm & Alert Dialog state
  const [customDialog, setCustomDialog] = useState<{
    isOpen: boolean;
    type: 'confirm' | 'alert';
    variant?: 'danger' | 'warning' | 'info';
    title: string;
    message: string;
    confirmText?: string;
    cancelText?: string;
    onConfirm: () => void | Promise<void>;
    onCancel?: () => void;
  } | null>(null);

  const closeCustomDialog = () => setCustomDialog(null);

  const confirmAction = ({
    title,
    message,
    confirmText = 'Confirm',
    cancelText = 'Cancel',
    variant = 'danger',
    onConfirm
  }: {
    title: string;
    message: string;
    confirmText?: string;
    cancelText?: string;
    variant?: 'danger' | 'warning' | 'info';
    onConfirm: () => void | Promise<void>;
  }) => {
    setCustomDialog({
      isOpen: true,
      type: 'confirm',
      variant,
      title,
      message,
      confirmText,
      cancelText,
      onConfirm: async () => {
        closeCustomDialog();
        await onConfirm();
      },
      onCancel: closeCustomDialog
    });
  };

  const showAlert = ({
    title,
    message,
    confirmText = 'OK',
    variant = 'warning'
  }: {
    title: string;
    message: string;
    confirmText?: string;
    variant?: 'danger' | 'warning' | 'info';
  }) => {
    setCustomDialog({
      isOpen: true,
      type: 'alert',
      variant,
      title,
      message,
      confirmText,
      onConfirm: closeCustomDialog,
      onCancel: closeCustomDialog
    });
  };

  const todayIso = getSriLankaTodayIso();

  // Calendar selected date (strictly Sri Lanka time)
  const [selectedCalendarDate, setSelectedCalendarDate] = useState<string>(() => todayIso);

  // Analytics filter state
  type AnalyticsRange = 'today' | 'yesterday' | 'week' | 'month' | 'all' | 'custom';
  const [analyticsRange, setAnalyticsRange] = useState<AnalyticsRange>('today');
  const [analyticsCustomDate, setAnalyticsCustomDate] = useState<string>(() => todayIso);

  // Live synced current user (keeps profile photo & details in sync immediately)
  const activeUser: CurrentStaffUser = useMemo(() => {
    const matched = staff.find(
      s => s.id === currentUser.id || s.name.toLowerCase() === currentUser.name.toLowerCase()
    );
    if (matched) {
      const cleanMatchedAvatar = matched.avatar && !matched.avatar.includes('unsplash.com') ? matched.avatar : '';
      const cleanUserAvatar = currentUser.avatar && !currentUser.avatar.includes('unsplash.com') ? currentUser.avatar : '';
      const isMatchedAdmin = 
        matched.id === 'staff-1' || 
        matched.name.toLowerCase().includes('didula') ||
        matched.role.toLowerCase().includes('admin') ||
        matched.role.toLowerCase().includes('founder') ||
        matched.role.toLowerCase().includes('owner') ||
        currentUser.role === 'admin';

      return {
        ...currentUser,
        name: matched.name,
        role: isMatchedAdmin ? 'admin' : 'staff',
        avatar: cleanMatchedAvatar || cleanUserAvatar || '',
        title: matched.role || currentUser.title,
        email: matched.email || currentUser.email
      };
    }
    const cleanCurrentAvatar = currentUser.avatar && !currentUser.avatar.includes('unsplash.com') ? currentUser.avatar : '';
    const isCurrentAdmin = 
      currentUser.id === 'staff-1' || 
      currentUser.name.toLowerCase().includes('didula') ||
      currentUser.role === 'admin';

    return {
      ...currentUser,
      role: isCurrentAdmin ? 'admin' : 'staff',
      avatar: cleanCurrentAvatar
    };
  }, [currentUser, staff]);

  // Robust Admin check (Didula or staff with Admin role)
  const isAdmin = useMemo(() => {
    const isMasterDidula = 
      activeUser.id === 'staff-1' || 
      activeUser.name.toLowerCase().includes('didula') ||
      currentUser.id === 'staff-1' ||
      currentUser.name.toLowerCase().includes('didula');
    if (isMasterDidula) return true;

    const matched = staff.find(
      s => s.id === activeUser.id || s.name.toLowerCase() === activeUser.name.toLowerCase()
    );
    if (matched) {
      const roleLower = (matched.role || '').toLowerCase();
      return roleLower.includes('admin') || roleLower.includes('founder') || roleLower.includes('owner');
    }

    return activeUser.role === 'admin' || currentUser.role === 'admin';
  }, [activeUser, currentUser, staff]);

  // Security guard: If a non-admin attempts to access staff management subview, redirect to root
  useEffect(() => {
    if (!isAdmin && settingsSubView !== 'root' && settingsSubView !== 'earnings') {
      setSettingsSubView('root');
    }
  }, [isAdmin, settingsSubView]);

  // Format today's date in Sri Lanka Standard Time (e.g. "Sunday, 18 October 2026")
  const formattedToday = useMemo(() => {
    return formatSriLankaDateStr(todayIso, { showYear: true, longWeekday: true });
  }, [todayIso]);

  // Compute key metrics
  const stats = useMemo(() => {
    const todayAppointments = appointments.filter(a => a.date === todayIso && a.status !== 'cancelled');
    const pendingCount = appointments.filter(a => a.status === 'pending').length;
    const inChairCount = appointments.filter(a => a.status === 'in_progress').length;
    const bookedTodayCount = todayAppointments.length;
    const todayRevenue = todayAppointments
      .filter(a => a.status === 'completed' || a.status === 'confirmed' || a.status === 'in_progress')
      .reduce((sum, a) => sum + a.servicePrice, 0);

    return { pendingCount, inChairCount, bookedTodayCount, todayRevenue };
  }, [appointments, todayIso]);

  // ---------- My Earnings ----------
  const [earningsRange, setEarningsRange] = useState<AnalyticsRange>('today');
  const [earningsCustomDate, setEarningsCustomDate] = useState<string>(() => todayIso);
  const [earningsStaffId, setEarningsStaffId] = useState<string | null>(null);

  // Which staff record is the logged-in user
  const myStaffId = useMemo(() => {
    const m =
      staff.find(s => s.id === activeUser.id) ||
      staff.find(s => s.name.toLowerCase() === activeUser.name.toLowerCase());
    return m ? m.id : activeUser.id;
  }, [staff, activeUser]);

  // Today's earnings for the logged-in user (shown on the Queue card)
  const myTodayEarnings = useMemo(() => {
    const jobs = appointments.filter(a => a.status === 'completed' && a.date === todayIso);
    return calcEarnings(jobs, new Set(staff.map(s => s.id)), myStaffId);
  }, [appointments, staff, todayIso, myStaffId]);

  const earningsData = useMemo(() => {
    const yesterdayIso = addDaysToIso(todayIso, -1);
    const weekAgoIso = addDaysToIso(todayIso, -6);
    const monthPrefix = todayIso.slice(0, 7);

    const inRange = (d: string) => {
      if (earningsRange === 'today') return d === todayIso;
      if (earningsRange === 'yesterday') return d === yesterdayIso;
      if (earningsRange === 'week') return d >= weekAgoIso && d <= todayIso;
      if (earningsRange === 'month') return d.startsWith(monthPrefix);
      if (earningsRange === 'custom') return d === earningsCustomDate;
      return true;
    };

    // Only completed jobs count towards earnings
    const jobs = appointments.filter(a => a.status === 'completed' && inRange(a.date));
    const staffIds = new Set(staff.map(s => s.id));
    const unassigned = jobs.filter(a => !staffIds.has(a.staffId));

    // Non-admins can only ever see their own numbers
    const viewId = isAdmin ? (earningsStaffId || myStaffId) : myStaffId;
    const viewStaff = staff.find(s => s.id === viewId);
    const summary = calcEarnings(jobs, staffIds, viewId);

    // Day-by-day history for the viewed person
    const dayMap = new Map<string, Appointment[]>();
    jobs.forEach(a => {
      if (!staffIds.has(a.staffId)) return;
      if (a.staffId !== viewId && viewId !== OWNER_STAFF_ID) return;
      dayMap.set(a.date, [...(dayMap.get(a.date) || []), a]);
    });
    const daily = Array.from(dayMap.entries())
      .map(([date, list]) => ({ date, ...calcEarnings(list, staffIds, viewId) }))
      .sort((a, b) => (a.date < b.date ? 1 : -1));

    // Per-staff table (admin only)
    const rows = staff.map(s => ({ staff: s, ...calcEarnings(jobs, staffIds, s.id) }));
    const ownerCutFromTeam = rows.reduce(
      (sum, r) => sum + (r.staff.id === OWNER_STAFF_ID ? 0 : r.own - r.ownEarned),
      0
    );

    let rangeLabel = "Today";
    if (earningsRange === 'yesterday') rangeLabel = 'Yesterday';
    else if (earningsRange === 'week') rangeLabel = 'Last 7 Days';
    else if (earningsRange === 'month') rangeLabel = 'This Month';
    else if (earningsRange === 'all') rangeLabel = 'All Time';
    else if (earningsRange === 'custom') rangeLabel = formatSriLankaDateStr(earningsCustomDate, { longWeekday: true });

    return {
      viewId,
      viewName: viewStaff?.name || activeUser.name,
      viewIsOwner: viewId === OWNER_STAFF_ID,
      summary,
      daily,
      rows,
      ownerCutFromTeam,
      unassignedCount: unassigned.length,
      unassignedValue: unassigned.reduce((s, a) => s + (a.servicePrice || 0), 0),
      rangeLabel
    };
  }, [appointments, staff, todayIso, earningsRange, earningsCustomDate, earningsStaffId, isAdmin, myStaffId, activeUser]);

  // Comprehensive Analytics & Revenue computations
  const analyticsData = useMemo(() => {
    const yesterdayIso = addDaysToIso(todayIso, -1);
    const weekAgoIso = addDaysToIso(todayIso, -6);
    const currentMonthPrefix = todayIso.slice(0, 7);

    // Filter appointments for the selected timeframe
    const filtered = appointments.filter(a => {
      if (a.status === 'cancelled') return false;
      if (analyticsRange === 'today') return a.date === todayIso;
      if (analyticsRange === 'yesterday') return a.date === yesterdayIso;
      if (analyticsRange === 'week') return a.date >= weekAgoIso && a.date <= todayIso;
      if (analyticsRange === 'month') return a.date.startsWith(currentMonthPrefix);
      if (analyticsRange === 'custom') return a.date === analyticsCustomDate;
      return true; // 'all'
    });

    const revenueEligible = filtered.filter(a => a.status === 'completed' || a.status === 'confirmed' || a.status === 'in_progress');
    const revenue = revenueEligible.reduce((sum, a) => sum + (a.servicePrice || 0), 0);
    const count = filtered.length;
    const completedCount = filtered.filter(a => a.status === 'completed').length;
    const avgJob = revenueEligible.length > 0 ? Math.round(revenue / revenueEligible.length) : 0;

    // All-time totals for reference
    const allTimeCompleted = appointments.filter(a => a.status === 'completed' || a.status === 'confirmed' || a.status === 'in_progress');
    const allTimeRevenue = allTimeCompleted.reduce((sum, a) => sum + (a.servicePrice || 0), 0);

    // Day-by-day revenue history list (group all non-cancelled appointments by date)
    const dailyMap = new Map<string, { date: string; revenue: number; count: number; completedCount: number }>();
    appointments.forEach(a => {
      if (a.status === 'cancelled') return;
      const existing = dailyMap.get(a.date) || { date: a.date, revenue: 0, count: 0, completedCount: 0 };
      existing.count += 1;
      if (a.status === 'completed' || a.status === 'confirmed' || a.status === 'in_progress') {
        existing.revenue += (a.servicePrice || 0);
      }
      if (a.status === 'completed') {
        existing.completedCount += 1;
      }
      dailyMap.set(a.date, existing);
    });

    // Also ensure today and yesterday exist in dailyMap
    if (!dailyMap.has(todayIso)) {
      dailyMap.set(todayIso, { date: todayIso, revenue: 0, count: 0, completedCount: 0 });
    }
    if (!dailyMap.has(yesterdayIso)) {
      dailyMap.set(yesterdayIso, { date: yesterdayIso, revenue: 0, count: 0, completedCount: 0 });
    }

    // Sort descending by date (newest dates first)
    const dailyHistory = Array.from(dailyMap.values()).sort((a, b) => b.date.localeCompare(a.date));

    // Stylist breakdown for current filtered period
    const stylistStats = staff.map(st => {
      const staffApts = filtered.filter(a =>
        a.staffId === st.id || a.staffName.toLowerCase().includes(st.name.toLowerCase())
      );
      const staffRev = staffApts
        .filter(a => a.status === 'completed' || a.status === 'confirmed' || a.status === 'in_progress')
        .reduce((sum, a) => sum + (a.servicePrice || 0), 0);
      return {
        id: st.id,
        name: st.name,
        role: st.role,
        avatar: st.avatar,
        bookingsCount: staffApts.length,
        revenue: staffRev
      };
    });

    // Dynamic period labels
    let rangeLabel = "Today's Revenue";
    let rangeSubLabel = formatSriLankaDateStr(todayIso, { longWeekday: true });
    if (analyticsRange === 'yesterday') {
      rangeLabel = "Yesterday's Revenue";
      rangeSubLabel = formatSriLankaDateStr(yesterdayIso, { longWeekday: true });
    } else if (analyticsRange === 'week') {
      rangeLabel = "Last 7 Days Revenue";
      rangeSubLabel = `${formatSriLankaDateStr(weekAgoIso)} – ${formatSriLankaDateStr(todayIso)}`;
    } else if (analyticsRange === 'month') {
      const parts = getSriLankaTimeParts();
      rangeLabel = `${parts.monthLong} Revenue`;
      rangeSubLabel = `${parts.monthLong} ${parts.year}`;
    } else if (analyticsRange === 'all') {
      rangeLabel = "All-Time Revenue";
      rangeSubLabel = "Total cumulative salon earnings";
    } else if (analyticsRange === 'custom') {
      rangeLabel = `${formatSriLankaDateStr(analyticsCustomDate, { longWeekday: true })} Revenue`;
      rangeSubLabel = `Date: ${analyticsCustomDate}`;
    }

    return {
      filtered,
      revenue,
      count,
      completedCount,
      avgJob,
      allTimeRevenue,
      dailyHistory,
      stylistStats,
      rangeLabel,
      rangeSubLabel
    };
  }, [appointments, staff, todayIso, analyticsRange, analyticsCustomDate]);

  // Filtered Queue Appointments
  const filteredQueueAppointments = useMemo(() => {
    return appointments.filter(apt => {
      // Exclude cancelled/completed from live active queue unless searched
      if (!searchQuery && (apt.status === 'cancelled' || apt.status === 'completed')) {
        return false;
      }

      // Stylist scope
      if (queueScope === 'mine') {
        const isMine = apt.staffId === activeUser.id || 
          apt.staffName.toLowerCase().includes(activeUser.name.toLowerCase()) ||
          activeUser.name.toLowerCase().includes(apt.staffName.toLowerCase());
        if (!isMine) return false;
      }

      // Search query
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchName = apt.customerName.toLowerCase().includes(q);
        const matchPhone = apt.customerPhone.includes(q);
        const matchService = apt.serviceName.toLowerCase().includes(q);
        const matchStaff = apt.staffName.toLowerCase().includes(q);
        return matchName || matchPhone || matchService || matchStaff;
      }

      return true;
    });
  }, [appointments, queueScope, searchQuery, currentUser]);

  interface ClientRecord {
    id: string;
    name: string;
    phone: string;
    email?: string;
    totalVisits: number;
    totalSpend: number;
    lastVisit: string;
    lastService: string;
    history: Appointment[];
  }

  const [clientSearchQuery, setClientSearchQuery] = useState('');
  const [selectedClientDetail, setSelectedClientDetail] = useState<ClientRecord | null>(null);

  // Unique clients derived from all appointments (online client bookings & walk-ins)
  const clientsList = useMemo<ClientRecord[]>(() => {
    const map = new Map<string, ClientRecord>();

    appointments.forEach(a => {
      // Clean phone number: keep digits only
      const phoneDigits = a.customerPhone ? a.customerPhone.replace(/\D/g, '') : '';
      const hasValidPhone = phoneDigits.length >= 7 && a.customerPhone.toLowerCase() !== 'n/a';
      
      // Deduplicate key: by phone if available; otherwise by normalized customer name
      const key = hasValidPhone 
        ? `phone_${phoneDigits}` 
        : `name_${a.customerName.trim().toLowerCase()}`;

      const isCompleted = a.status === 'completed' || a.status === 'confirmed' || a.status === 'in_progress';
      const cleanPhone = hasValidPhone ? a.customerPhone.trim() : (a.customerPhone === 'N/A' || !a.customerPhone ? '' : a.customerPhone.trim());

      if (!map.has(key)) {
        map.set(key, {
          id: key,
          name: a.customerName,
          phone: cleanPhone,
          email: a.customerEmail,
          totalVisits: 1,
          totalSpend: isCompleted ? (a.servicePrice || 0) : 0,
          lastVisit: a.date,
          lastService: a.serviceName,
          history: [a]
        });
      } else {
        const item = map.get(key)!;
        item.totalVisits += 1;
        if (isCompleted) {
          item.totalSpend += (a.servicePrice || 0);
        }
        // If existing record had default walk-in name but current has a real name, use the real name
        if (a.customerName && a.customerName !== 'Walk-in Client' && item.name === 'Walk-in Client') {
          item.name = a.customerName;
        }
        if (cleanPhone && !item.phone) {
          item.phone = cleanPhone;
        }
        if (a.customerEmail && !item.email) {
          item.email = a.customerEmail;
        }
        if (a.date >= item.lastVisit) {
          item.lastVisit = a.date;
          item.lastService = a.serviceName;
        }
        item.history.push(a);
      }
    });

    return Array.from(map.values()).sort((a, b) => b.totalVisits - a.totalVisits);
  }, [appointments]);

  // Filtered clients based on search query
  const filteredClients = useMemo(() => {
    if (!clientSearchQuery.trim()) return clientsList;
    const q = clientSearchQuery.toLowerCase().trim();
    return clientsList.filter(c => 
      c.name.toLowerCase().includes(q) || 
      c.phone.includes(q) || 
      c.lastService.toLowerCase().includes(q)
    );
  }, [clientsList, clientSearchQuery]);

  // Status updates - synced live to Firestore & localStorage
  const handleUpdateStatus = async (id: string, status: AppointmentStatus) => {
    const current = appointments.find(a => a.id === id);
    // Money safety: once a job is completed only the owner may change it back
    if (current && current.status === 'completed' && status !== 'completed' && !isAdmin) {
      showAlert({
        title: 'Completed Job Locked',
        message: 'A completed job is part of the earnings record. Only the owner can change it.',
        variant: 'warning'
      });
      return;
    }
    try {
      await FirebaseService.updateAppointmentStatus(id, status, { id: myStaffId, name: activeUser.name });
      onAppointmentsUpdated();
    } catch (err: any) {
      showAlert({
        title: 'Not Saved',
        message: err?.message || 'Could not update this job. Please try again.',
        variant: 'danger'
      });
      onAppointmentsUpdated();
    }
  };

  const handleDeleteAppointment = (id: string) => {
    const target = appointments.find(a => a.id === id);
    if (!isAdmin) {
      showAlert({
        title: 'Permission Denied',
        message: 'Only the owner can remove appointment records.',
        variant: 'danger'
      });
      return;
    }
    if (target?.status === 'completed') {
      showAlert({
        title: 'Record Protected',
        message: 'Completed jobs are permanent earnings records and cannot be deleted.',
        variant: 'warning'
      });
      return;
    }
    confirmAction({
      title: 'Remove Appointment',
      message: 'Remove this appointment from the queue? A private copy stays in the permanent record history.',
      confirmText: 'Remove',
      variant: 'danger',
      onConfirm: async () => {
        try {
          await FirebaseService.deleteAppointment(id, activeUser.name);
        } catch (err: any) {
          showAlert({
            title: 'Not Removed',
            message: err?.message || 'Could not remove this job. Please try again.',
            variant: 'danger'
          });
        }
        onAppointmentsUpdated();
        setActionAppointment(null);
      }
    });
  };

  // Helper for image compression to data URL (keeps localStorage compact & fast)
  const compressImageToDataUrl = (file: File): Promise<string> => {
    return new Promise((resolve, reject) => {
      if (!file.type.startsWith('image/')) {
        reject(new Error('Please select an image file (JPG, PNG, WebP).'));
        return;
      }
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Failed to read photo file.'));
      reader.onload = (e) => {
        const img = new Image();
        img.onerror = () => reject(new Error('Failed to process image.'));
        img.onload = () => {
          // Automatic 1:1 center square crop (works with tall iPhone portraits or wide landscapes)
          const cropSize = Math.min(img.width, img.height);
          const offsetX = Math.round((img.width - cropSize) / 2);
          const offsetY = Math.round((img.height - cropSize) / 2);

          const targetSize = 320;
          const canvas = document.createElement('canvas');
          canvas.width = targetSize;
          canvas.height = targetSize;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve(img.src);
            return;
          }
          
          // Crop and scale to perfect 1:1 square
          ctx.drawImage(
            img,
            offsetX,
            offsetY,
            cropSize,
            cropSize,
            0,
            0,
            targetSize,
            targetSize
          );
          resolve(canvas.toDataURL('image/jpeg', 0.85));
        };
        img.src = e.target?.result as string;
      };
      reader.readAsDataURL(file);
    });
  };

  // Staff Form State
  const [staffFormName, setStaffFormName] = useState('');
  const [staffFormPhone, setStaffFormPhone] = useState('');
  const [staffFormEmail, setStaffFormEmail] = useState('');
  const [staffFormRole, setStaffFormRole] = useState<'Stylist' | 'Admin'>('Stylist');
  const [staffFormPin, setStaffFormPin] = useState('1018');
  const [staffFormActive, setStaffFormActive] = useState(true);
  const [staffFormAvatar, setStaffFormAvatar] = useState<string>('');
  const [isProcessingStaffPhoto, setIsProcessingStaffPhoto] = useState<boolean>(false);
  const staffFileInputRef = useRef<HTMLInputElement | null>(null);

  const handleStaffPhotoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      setIsProcessingStaffPhoto(true);
      const compressedDataUrl = await compressImageToDataUrl(file);
      setStaffFormAvatar(compressedDataUrl);
    } catch (err: any) {
      showAlert({
        title: 'Photo Upload Failed',
        message: err?.message || 'Could not load photo. Please try a different image.',
        variant: 'danger'
      });
    } finally {
      setIsProcessingStaffPhoto(false);
      if (e.target) e.target.value = '';
    }
  };

  // Staff Credentials & Security state
  const [showStaffPin, setShowStaffPin] = useState<boolean>(false);
  const [resetEmailSent, setResetEmailSent] = useState<boolean>(false);
  const [resetEmailLoading, setResetEmailLoading] = useState<boolean>(false);
  const [newDirectPassword, setNewDirectPassword] = useState<string>('');
  const [showDirectPassword, setShowDirectPassword] = useState<boolean>(false);
  const [directPasswordLoading, setDirectPasswordLoading] = useState<boolean>(false);
  const [directPasswordStatus, setDirectPasswordStatus] = useState<string | null>(null);

  const handleSendPasswordReset = async (targetEmail: string) => {
    const emailToSend = targetEmail.trim() || 'didula@saloonaquiness.lk';
    
    // Security check: non-admins can ONLY request reset for their own registered email
    if (!isAdmin) {
      const myEmail = (activeUser.email || currentUser.email || '').trim().toLowerCase();
      if (emailToSend.toLowerCase() !== myEmail && myEmail !== '') {
        showAlert({
          title: 'Action Denied',
          message: 'You can only request a password reset for your own registered email address.',
          variant: 'danger'
        });
        return;
      }
    }

    setResetEmailLoading(true);
    try {
      if (isFirebaseConfigured()) {
        await sendPasswordResetEmail(auth, emailToSend);
      }
      setResetEmailSent(true);
      setTimeout(() => setResetEmailSent(false), 6000);
      showAlert({
        title: 'Reset Email Dispatched',
        message: `A password reset link was sent to ${emailToSend}. Please check your inbox and follow the link to set your new password.`,
        variant: 'info'
      });
    } catch (err: any) {
      showAlert({
        title: 'Could Not Send Email',
        message: err?.message || 'Failed to send password reset email. Please ensure Firebase is active.',
        variant: 'danger'
      });
    } finally {
      setResetEmailLoading(false);
    }
  };

  const handleUpdateDirectPassword = async () => {
    const isEditingSelf = 
      !editingStaff || 
      editingStaff.id === activeUser.id || 
      editingStaff.id === currentUser.id ||
      editingStaff.name.toLowerCase() === activeUser.name.toLowerCase() ||
      editingStaff.name.toLowerCase() === currentUser.name.toLowerCase();

    // Security check: non-admins cannot change another staff member's password
    if (!isAdmin && !isEditingSelf) {
      showAlert({
        title: 'Action Denied',
        message: 'You do not have permission to update other staff passwords.',
        variant: 'danger'
      });
      return;
    }

    if (!newDirectPassword || newDirectPassword.length < 6) {
      showAlert({
        title: 'Invalid Password',
        message: 'Password must be at least 6 characters long.',
        variant: 'warning'
      });
      return;
    }
    setDirectPasswordLoading(true);
    setDirectPasswordStatus(null);
    try {
      if (auth.currentUser) {
        await updatePassword(auth.currentUser, newDirectPassword);
        setDirectPasswordStatus('Password updated successfully!');
        setNewDirectPassword('');
        showAlert({
          title: 'Password Updated',
          message: 'Your account password has been updated successfully in Firebase Authentication.',
          variant: 'info'
        });
      } else {
        await handleSendPasswordReset(staffFormEmail || 'didula@saloonaquiness.lk');
      }
    } catch (err: any) {
      if (err.code === 'auth/requires-recent-login') {
        showAlert({
          title: 'Recent Login Required',
          message: 'For security reasons, changing your password directly requires a recent login. A secure reset link has been dispatched to your email instead.',
          variant: 'warning'
        });
        await handleSendPasswordReset(staffFormEmail || 'didula@saloonaquiness.lk');
      } else {
        showAlert({
          title: 'Password Update Failed',
          message: err?.message || 'Could not update password directly. Use the Send Password Reset Link button instead.',
          variant: 'danger'
        });
      }
    } finally {
      setDirectPasswordLoading(false);
    }
  };

  const openNewStaffModal = () => {
    if (!isAdmin) {
      showAlert({
        title: 'Admin Access Required',
        message: 'Only salon administrators can add new staff members.',
        variant: 'warning'
      });
      return;
    }
    setEditingStaff(null);
    setStaffFormName('');
    setStaffFormPhone('');
    setStaffFormEmail('');
    setStaffFormRole('Stylist');
    setStaffFormPin('1018');
    setStaffFormActive(true);
    setStaffFormAvatar('');
    setShowStaffPin(false);
    setResetEmailSent(false);
    setNewDirectPassword('');
    setShowDirectPassword(false);
    setDirectPasswordStatus(null);
    setShowStaffModal(true);
  };

  const openEditStaffModal = (st: StaffMember) => {
    const isSelf = 
      st.id === activeUser.id || 
      st.name.toLowerCase() === activeUser.name.toLowerCase() ||
      st.id === currentUser.id ||
      st.name.toLowerCase() === currentUser.name.toLowerCase();

    // Security check: non-admins cannot edit other staff members
    if (!isAdmin && !isSelf) {
      showAlert({
        title: 'Access Restricted',
        message: 'You only have permission to view and update your own profile and credentials.',
        variant: 'warning'
      });
      return;
    }

    setEditingStaff(st);
    setStaffFormName(st.name);
    setStaffFormPhone(st.phone || '');
    setStaffFormEmail(st.email || '');
    setStaffFormRole(st.role.toLowerCase().includes('admin') || st.role.toLowerCase().includes('founder') ? 'Admin' : 'Stylist');
    setStaffFormPin(st.pin || '1018');
    setStaffFormActive(st.available !== false);
    setStaffFormAvatar(st.avatar || '');
    setShowStaffPin(false);
    setResetEmailSent(false);
    setNewDirectPassword('');
    setShowDirectPassword(false);
    setDirectPasswordStatus(null);
    setShowStaffModal(true);
  };

  const handleSaveStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!staffFormName.trim()) {
      showAlert({
        title: 'Required Field',
        message: 'Please enter staff full name.',
        variant: 'warning'
      });
      return;
    }

    const isEditingSelf = 
      activeUser.id === (editingStaff?.id || '') || 
      currentUser.id === (editingStaff?.id || '') ||
      currentUser.name.toLowerCase() === (editingStaff?.name || '').toLowerCase() ||
      activeUser.name.toLowerCase() === (editingStaff?.name || '').toLowerCase();

    // Security Guard 1: Non-admins cannot create new staff
    if (!isAdmin && !editingStaff) {
      showAlert({
        title: 'Permission Denied',
        message: 'Only salon administrators can add new staff members.',
        variant: 'danger'
      });
      return;
    }

    // Security Guard 2: Non-admins cannot edit other staff members
    if (!isAdmin && editingStaff && !isEditingSelf) {
      showAlert({
        title: 'Permission Denied',
        message: 'You can only update your own profile.',
        variant: 'danger'
      });
      return;
    }

    // Security Guard 3: Non-admins CANNOT promote themselves or anyone to Admin
    let finalRole: 'Admin' | 'Stylist' = staffFormRole;
    if (!isAdmin) {
      const existingIsAdmin = editingStaff?.role.toLowerCase().includes('admin') || editingStaff?.role.toLowerCase().includes('founder');
      finalRole = existingIsAdmin ? 'Admin' : 'Stylist';
    }

    // Security Guard 4: Didula is permanently Admin (cannot be demoted)
    const isDidula = 
      (editingStaff?.id === 'staff-1') || 
      (editingStaff?.name.toLowerCase().includes('didula')) || 
      staffFormName.toLowerCase().includes('didula');
    if (isDidula) {
      finalRole = 'Admin';
    }

    const firstName = staffFormName.trim().split(' ')[0];

    const staffMemberToSave: StaffMember = {
      id: editingStaff ? editingStaff.id : `staff-${Date.now().toString(36)}`,
      name: staffFormName.trim(),
      role: finalRole,
      specialty: editingStaff?.specialty || (finalRole === 'Admin' ? 'Owner & Master Barber' : 'Hair & Beard Styling'),
      rating: editingStaff?.rating ?? 5.0,
      reviewsCount: editingStaff?.reviewsCount ?? 1,
      avatar: staffFormAvatar.trim(),
      email: staffFormEmail.trim() || `${firstName.toLowerCase()}@saloonaquiness.lk`,
      phone: staffFormPhone.trim() || '',
      pin: staffFormPin.trim() || '1018',
      available: staffFormActive,
      workingDays: editingStaff?.workingDays || [1, 2, 3, 4, 5, 6],
      servicesOffered: editingStaff?.servicesOffered || ['all']
    };

    await FirebaseService.addOrUpdateStaff(staffMemberToSave);

    // Sync auth user avatar and details in session if current user edited their own profile
    if (isEditingSelf) {
      const updatedUser: CurrentStaffUser = {
        ...activeUser,
        name: staffMemberToSave.name,
        avatar: staffMemberToSave.avatar,
        title: staffMemberToSave.role,
        role: staffMemberToSave.role === 'Admin' ? 'admin' : 'staff',
        email: staffMemberToSave.email
      };
      if (onCurrentUserUpdated) {
        onCurrentUserUpdated(updatedUser);
      }
      try {
        localStorage.setItem('aquiness_staff_auth', JSON.stringify({
          authenticated: true,
          timestamp: Date.now(),
          user: updatedUser
        }));
      } catch (err) {
        console.error('Error syncing auth session avatar:', err);
      }
    }

    onStaffUpdated();
    setShowStaffModal(false);
  };

  const handleDeleteStaff = async (id: string) => {
    if (!isAdmin) {
      showAlert({
        title: 'Permission Denied',
        message: 'Only salon administrators can remove staff members.',
        variant: 'danger'
      });
      return;
    }

    const isTargetAdmin = 
      id === 'staff-1' || 
      editingStaff?.name.toLowerCase().includes('didula') ||
      editingStaff?.role.toLowerCase().includes('admin') ||
      editingStaff?.role.toLowerCase().includes('founder') ||
      staffFormRole === 'Admin';

    if (isTargetAdmin) {
      showAlert({
        title: 'Action Not Allowed',
        message: 'Cannot delete an admin account.',
        variant: 'warning'
      });
      return;
    }

    confirmAction({
      title: 'Remove Staff Member',
      message: `Are you sure you want to remove ${editingStaff?.name || 'this staff member'} from the salon?`,
      confirmText: 'Remove',
      variant: 'danger',
      onConfirm: async () => {
        await FirebaseService.deleteStaff(id);
        onStaffUpdated();
        setShowStaffModal(false);
      }
    });
  };

  // Service Form State
  const [serviceFormName, setServiceFormName] = useState('');
  const [serviceFormCategory, setServiceFormCategory] = useState<ServiceCategory>('Hair');
  const [serviceFormPrice, setServiceFormPrice] = useState('600');
  const [serviceFormDuration, setServiceFormDuration] = useState('30');
  const [serviceFormDescription, setServiceFormDescription] = useState('');
  const [serviceFormActive, setServiceFormActive] = useState(true);
  const [serviceFormCallForPrice, setServiceFormCallForPrice] = useState(false);
  const [serviceFormIsTodayOffer, setServiceFormIsTodayOffer] = useState(false);
  const [serviceFormOriginalPrice, setServiceFormOriginalPrice] = useState('');
  const [serviceFormImage, setServiceFormImage] = useState<string>('');
  const [isProcessingServicePhoto, setIsProcessingServicePhoto] = useState<boolean>(false);
  const serviceFileInputRef = useRef<HTMLInputElement | null>(null);

  const handleServicePhotoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      setIsProcessingServicePhoto(true);
      const compressedDataUrl = await compressImageToDataUrl(file);
      setServiceFormImage(compressedDataUrl);
    } catch (err: any) {
      showAlert({
        title: 'Photo Upload Failed',
        message: err?.message || 'Could not load photo.',
        variant: 'danger'
      });
    } finally {
      setIsProcessingServicePhoto(false);
      if (e.target) e.target.value = '';
    }
  };

  const openNewServiceModal = () => {
    setEditingService(null);
    setServiceFormName('');
    setServiceFormCategory('Hair');
    setServiceFormPrice('600');
    setServiceFormDuration('30');
    setServiceFormDescription('');
    setServiceFormActive(true);
    setServiceFormCallForPrice(false);
    setServiceFormIsTodayOffer(false);
    setServiceFormOriginalPrice('');
    setServiceFormImage('');
    setShowServiceModal(true);
  };

  const openEditServiceModal = (srv: SalonService) => {
    setEditingService(srv);
    setServiceFormName(srv.name);
    setServiceFormCategory(srv.category || 'Hair');
    setServiceFormPrice(srv.callForPrice && !srv.price ? '' : String(srv.price));
    setServiceFormDuration(String(srv.durationMinutes));
    setServiceFormDescription(srv.description || '');
    setServiceFormActive(srv.active !== false);
    setServiceFormCallForPrice(Boolean(srv.callForPrice));
    setServiceFormIsTodayOffer(Boolean(srv.isTodayOffer));
    setServiceFormOriginalPrice(srv.originalPrice ? String(srv.originalPrice) : '');
    setServiceFormImage(srv.image || '');
    setShowServiceModal(true);
  };

  const handleSaveService = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;
    if (!serviceFormName.trim()) {
      showAlert({
        title: 'Required Field',
        message: 'Please enter service name.',
        variant: 'warning'
      });
      return;
    }

    if (!serviceFormCallForPrice && (!serviceFormPrice || Number(serviceFormPrice) <= 0)) {
      showAlert({
        title: 'Enter Price',
        message: 'Please enter a valid price in Rs., or enable "Price varies (Call Didula)".',
        variant: 'warning'
      });
      return;
    }

    const parsedOriginal = Number(serviceFormOriginalPrice);
    const serviceToSave: SalonService = {
      id: editingService ? editingService.id : `srv-${Date.now().toString(36)}`,
      name: serviceFormName.trim(),
      category: serviceFormCategory,
      price: serviceFormCallForPrice ? (Number(serviceFormPrice) || 0) : (Number(serviceFormPrice) || 600),
      durationMinutes: Number(serviceFormDuration) || 30,
      description: serviceFormDescription.trim(),
      popular: editingService ? editingService.popular : false,
      active: serviceFormActive,
      callForPrice: serviceFormCallForPrice,
      isTodayOffer: serviceFormIsTodayOffer,
      originalPrice: parsedOriginal > 0 ? parsedOriginal : undefined,
      sortOrder: editingService?.sortOrder ?? (services.length + 1),
      offeredBy: (editingService && editingService.offeredBy) ? editingService.offeredBy : ['all'],
      image: serviceFormImage.trim() || ''
    };

    await FirebaseService.addOrUpdateService(serviceToSave);
    onServicesUpdated();
    setShowServiceModal(false);
  };

  const handleToggleServiceActive = async (srvId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!isAdmin) return;
    const target = services.find(s => s.id === srvId);
    if (target) {
      await FirebaseService.addOrUpdateService({
        ...target,
        active: target.active === false ? true : false
      });
    } else {
      StorageService.toggleServiceActive(srvId);
    }
    onServicesUpdated();
  };

  const handleDeleteService = async (srvId: string) => {
    if (!isAdmin) return;
    confirmAction({
      title: 'Delete Service',
      message: `Are you sure you want to remove "${editingService?.name || 'this service'}" from the salon catalog?`,
      confirmText: 'Delete',
      variant: 'danger',
      onConfirm: async () => {
        await FirebaseService.deleteService(srvId);
        onServicesUpdated();
        setShowServiceModal(false);
      }
    });
  };

  // Walk-in / Direct Job Handlers (for villagers and phone-less visitors)
  const activeWalkInServices = useMemo(() => services.filter(s => s.active !== false), [services]);

  const openWalkInModal = () => {
    const firstService = activeWalkInServices.find(s => !s.callForPrice) || activeWalkInServices[0] || services[0] || null;
    setWalkInCustomerName('');
    setWalkInCustomerPhone('');
    setWalkInServiceId(firstService ? firstService.id : '');
    setWalkInPrice(firstService ? (firstService.callForPrice ? '' : String(firstService.price)) : '600');
    // Default to currently logged-in staff member or first available staff
    const myStaffMember = staff.find(s => s.id === activeUser.id) || 
                          staff.find(s => s.name.toLowerCase().includes(activeUser.name.toLowerCase())) ||
                          staff[0];
    setWalkInStaffId(myStaffMember ? myStaffMember.id : 'staff-1');
    setWalkInStatus('completed'); // Default to completed as requested ("after finish the job they can mark done")
    setWalkInNotes('');
    setShowWalkInModal(true);
  };

  const handleWalkInServiceChange = (srvId: string) => {
    setWalkInServiceId(srvId);
    const chosen = services.find(s => s.id === srvId);
    if (chosen) {
      setWalkInPrice(chosen.callForPrice && !chosen.price ? '' : String(chosen.price));
    }
  };

  const handleSaveWalkInJob = async (e: React.FormEvent) => {
    e.preventDefault();
    const chosenService = services.find(s => s.id === walkInServiceId) || activeWalkInServices[0] || services[0];
    if (!chosenService) {
      showAlert({
        title: 'Select Service',
        message: 'Please select a salon service.',
        variant: 'warning'
      });
      return;
    }

    const parsedWalkInPrice = parseFloat(walkInPrice);
    const finalPrice = !isNaN(parsedWalkInPrice) && parsedWalkInPrice > 0
      ? parsedWalkInPrice
      : (!chosenService.callForPrice ? (chosenService.price || 0) : 0);

    if (finalPrice <= 0) {
      showAlert({
        title: 'Enter Price Charged',
        message: `Please enter the exact price charged for ${chosenService.name}.`,
        variant: 'warning'
      });
      return;
    }

    const assignedStaff = staff.find(s => s.id === walkInStaffId) || staff[0];
    const customerNameFinal = walkInCustomerName.trim() || 'Walk-in Client';
    const customerPhoneFinal = walkInCustomerPhone.trim() || 'N/A';

    // Current time formatted in Sri Lanka Standard Time e.g. "11:45 AM"
    const currentTimeSlot = getSriLankaTimeParts().timeString;

    setIsSavingWalkIn(true);
    try {
      const newWalkInApt = {
        customerName: customerNameFinal,
        customerPhone: customerPhoneFinal,
        serviceId: chosenService.id,
        serviceName: chosenService.name,
        servicePrice: finalPrice,
        serviceDuration: chosenService.durationMinutes || 45,
        staffId: assignedStaff.id,
        staffName: assignedStaff.name,
        date: todayIso,
        timeSlot: currentTimeSlot,
        status: walkInStatus,
        notes: walkInNotes.trim() ? `[Walk-in] ${walkInNotes.trim()}` : '[Walk-in Direct Job]',
        isWalkIn: true
      };

      await FirebaseService.createAppointment(newWalkInApt, activeUser.name);
      onAppointmentsUpdated();
      setShowWalkInModal(false);

      showAlert({
        title: walkInStatus === 'completed' ? 'Job Completed & Billed' : 'Walk-in Added to Queue',
        message: walkInStatus === 'completed' 
          ? `Rs. ${finalPrice.toLocaleString()} recorded for ${customerNameFinal} (${chosenService.name}) by ${assignedStaff.name.split(' ')[0]}.`
          : `${customerNameFinal} added to queue for ${assignedStaff.name.split(' ')[0]}.`,
        variant: 'info'
      });
    } catch (err: any) {
      showAlert({
        title: 'Error Saving Job',
        message: err?.message || 'Could not record walk-in job. Please try again.',
        variant: 'danger'
      });
    } finally {
      setIsSavingWalkIn(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#f0f2f6] text-zinc-900 select-none font-sans flex flex-col justify-between">
      
      {/* App Shell Container */}
      <div className="w-full min-h-screen flex flex-col">

        {/* ----------------- TAB 1: QUEUE ----------------- */}
        {activeTab === 'queue' && (
          <div className="flex flex-col w-full animate-fadeIn">
            
            {/* LOCKED TOP HEADER */}
            <header 
              className="sticky top-0 z-30 w-full bg-[#f0f2f6]/95 backdrop-blur-md border-b border-zinc-200/80 shadow-[0_1px_3px_rgba(0,0,0,0.03)] app-header-safe-top"
            >
              <div className="w-full max-w-md mx-auto px-4 pt-1.5 pb-2.5 flex items-center justify-between">
                <div>
                  <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-zinc-900 leading-tight">
                    Queue
                  </h1>
                  <p className="text-xs sm:text-sm font-medium text-zinc-500 mt-0.5">
                    {formattedToday}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  {/* User Avatar Circle */}
                  <button
                    type="button"
                    onClick={() => setShowProfileMenu(true)}
                    className="w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-[#0d6efd] text-white font-extrabold text-base sm:text-lg flex items-center justify-center shadow-md active:scale-95 transition-transform overflow-hidden ring-2 ring-white/80 shrink-0"
                    title={`${activeUser.name} (${activeUser.role})`}
                  >
                    {activeUser.avatar ? (
                      <img
                        src={activeUser.avatar}
                        alt={activeUser.name}
                        className="w-full h-full object-cover"
                        onError={(e) => {
                          (e.currentTarget as HTMLElement).style.display = 'none';
                        }}
                      />
                    ) : null}
                    <span className={activeUser.avatar ? 'sr-only' : 'block'}>
                      {activeUser.name.charAt(0).toUpperCase()}
                    </span>
                  </button>
                </div>
              </div>
            </header>

            {/* SCROLLABLE MAIN CONTENT */}
            <main className="w-full max-w-md mx-auto flex-1 px-4 pt-3.5 pb-28">
              {/* Metrics Card */}
              <div className="bg-white rounded-2xl p-4 shadow-sm border border-zinc-200/60">
              <div className="grid grid-cols-3 text-center">
                <div>
                  <span className="block text-2xl font-black text-amber-600 leading-none">
                    {stats.pendingCount}
                  </span>
                  <span className="text-xs font-semibold text-zinc-500 mt-1 block">
                    Pending
                  </span>
                </div>
                <div>
                  <span className="block text-2xl font-black text-purple-600 leading-none">
                    {stats.inChairCount}
                  </span>
                  <span className="text-xs font-semibold text-zinc-500 mt-1 block">
                    In chair
                  </span>
                </div>
                <div>
                  <span className="block text-2xl font-black text-[#0d6efd] leading-none">
                    {stats.bookedTodayCount}
                  </span>
                  <span className="text-xs font-semibold text-zinc-500 mt-1 block">
                    Booked today
                  </span>
                </div>
              </div>

              {/* My earnings today (everyone) */}
              <div className="border-t border-zinc-100 my-3" />
              <div className="flex items-center justify-between text-sm">
                <span className="text-zinc-600 font-medium">
                  My earnings today <strong className="text-[#198754] font-bold ml-1">Rs. {myTodayEarnings.total.toLocaleString()}</strong>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setEarningsStaffId(null);
                    setActiveTab('settings');
                    setSettingsSubView('earnings');
                  }}
                  className="text-[#0d6efd] font-bold hover:underline flex items-center text-sm"
                >
                  Details ›
                </button>
              </div>

              {/* Revenue Row (Admin Only) */}
              {isAdmin && (
                <>
                  <div className="border-t border-zinc-100 my-3" />
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-zinc-600 font-medium">
                      Revenue today <strong className="text-zinc-900 font-bold ml-1">Rs. {stats.todayRevenue.toLocaleString()}</strong>
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveTab('settings');
                        setSettingsSubView('analytics');
                      }}
                      className="text-[#0d6efd] font-bold hover:underline flex items-center text-sm"
                    >
                      Analytics ›
                    </button>
                  </div>
                </>
              )}
            </div>

            {/* Segmented Control Pill: All staff vs My queue */}
            <div className="w-full bg-[#e2e5eb] p-1 rounded-xl flex items-center mt-3.5">
              <button
                type="button"
                onClick={() => setQueueScope('all')}
                className={`flex-1 py-1.5 rounded-lg text-sm font-bold text-center transition-all ${
                  queueScope === 'all'
                    ? 'bg-white text-zinc-900 shadow-sm'
                    : 'text-zinc-600 hover:text-zinc-900 font-medium'
                }`}
              >
                All staff
              </button>
              <button
                type="button"
                onClick={() => setQueueScope('mine')}
                className={`flex-1 py-1.5 rounded-lg text-sm font-bold text-center transition-all ${
                  queueScope === 'mine'
                    ? 'bg-white text-zinc-900 shadow-sm'
                    : 'text-zinc-600 hover:text-zinc-900 font-medium'
                }`}
              >
                My queue
              </button>
            </div>

            {/* Search Input and Add Job Button Row */}
            <div className="flex items-center gap-2 mt-3">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  placeholder="Search client, phone, service"
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  className="w-full pl-10 pr-4 py-2.5 bg-[#e5e9f0]/70 rounded-xl text-sm placeholder-zinc-500 text-zinc-900 focus:outline-none focus:ring-2 focus:ring-[#0d6efd] transition-all"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-600"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={openWalkInModal}
                className="h-10 px-3.5 bg-[#0d6efd] hover:bg-[#0b5ed7] text-white font-bold text-xs sm:text-sm rounded-xl shrink-0 flex items-center justify-center gap-1.5 shadow-xs active:scale-95 transition-all whitespace-nowrap"
                title="Add Walk-in or Direct Job"
              >
                <Plus className="w-4 h-4 stroke-[2.5]" />
                <span>Add Job</span>
              </button>
            </div>

            {/* Appointment Cards List */}
            <div className="space-y-3 mt-3.5">
              {filteredQueueAppointments.length === 0 ? (
                <div className="bg-white rounded-2xl p-8 text-center text-zinc-400 border border-zinc-200/60 shadow-sm mt-2">
                  <Sparkles className="w-8 h-8 mx-auto text-zinc-300 mb-2" />
                  <p className="font-semibold text-zinc-700">No appointments in this queue</p>
                  <p className="text-xs text-zinc-400 mt-1">New client bookings will arrive here automatically.</p>
                </div>
              ) : (
                filteredQueueAppointments.map(apt => {
                  const isPending = apt.status === 'pending';
                  const isInChair = apt.status === 'in_progress';
                  const isConfirmed = apt.status === 'confirmed';
                  const isCompleted = apt.status === 'completed';

                  return (
                    <div 
                      key={apt.id}
                      className="bg-white rounded-2xl p-4 shadow-sm border border-zinc-200/60 transition-all hover:shadow-md"
                    >
                      {/* Card Header: Client Name & Status Badge */}
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="font-bold text-base text-zinc-900 leading-snug">
                            {apt.customerName}
                          </h3>
                          {apt.isWalkIn && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-200">
                              Walk-in
                            </span>
                          )}
                        </div>

                        {/* Status Badge */}
                        {isPending && (
                          <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-[#fff3cd] text-[#b7791f] whitespace-nowrap">
                            Pending
                          </span>
                        )}
                        {isInChair && (
                          <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-[#efe8fa] text-[#7048e8] whitespace-nowrap">
                            In chair
                          </span>
                        )}
                        {isConfirmed && (
                          <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-[#dbeafe] text-[#1e40af] whitespace-nowrap">
                            Confirmed
                          </span>
                        )}
                        {isCompleted && (
                          <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-[#d1fae5] text-[#065f46] whitespace-nowrap">
                            Completed
                          </span>
                        )}
                      </div>

                      {/* Service & Price */}
                      <div className="flex items-center justify-between mt-1 text-sm">
                        <span className="text-zinc-600 font-medium truncate max-w-[220px]">
                          {apt.serviceName}
                        </span>
                        <span className="font-bold text-zinc-900 ml-2">
                          Rs. {apt.servicePrice.toLocaleString()}
                        </span>
                      </div>

                      {/* Time & Stylist */}
                      <p className="text-xs text-zinc-500 font-medium mt-0.5">
                        {apt.timeSlot} · {apt.staffName.split(' ')[0]}
                      </p>

                      {/* Client Note (if any) */}
                      {apt.notes && (
                        <p className="text-xs italic text-zinc-500 mt-1.5 leading-relaxed bg-zinc-50 p-2 rounded-lg border border-zinc-100">
                          “{apt.notes}”
                        </p>
                      )}

                      {/* Actions Row */}
                      <div className="flex items-center gap-2 mt-3 pt-2.5 border-t border-zinc-100/90">
                        {/* Status Change Buttons */}
                        {isPending && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleUpdateStatus(apt.id, 'confirmed')}
                              className="bg-[#0d6efd] hover:bg-[#0b5ed7] text-white font-bold text-sm px-5 py-2 rounded-full shadow-sm active:scale-95 transition-all"
                            >
                              Confirm
                            </button>
                            <button
                              type="button"
                              onClick={() => handleUpdateStatus(apt.id, 'cancelled')}
                              className="text-red-600 hover:text-red-700 font-bold text-sm px-3 hover:underline"
                            >
                              Decline
                            </button>
                          </>
                        )}

                        {isInChair && (
                          <button
                            type="button"
                            onClick={() => handleUpdateStatus(apt.id, 'completed')}
                            className="bg-[#198754] hover:bg-[#157347] text-white font-bold text-sm px-5 py-2 rounded-full shadow-sm active:scale-95 transition-all"
                          >
                            Complete
                          </button>
                        )}

                        {isConfirmed && (
                          <button
                            type="button"
                            onClick={() => handleUpdateStatus(apt.id, 'in_progress')}
                            className="bg-[#198754] hover:bg-[#157347] text-white font-bold text-sm px-5 py-2 rounded-full shadow-sm active:scale-95 transition-all"
                          >
                            Start
                          </button>
                        )}

                        {isCompleted && (
                          <span className="text-xs font-bold text-emerald-600 flex items-center gap-1 py-1 px-2">
                            <Check className="w-4 h-4 stroke-[2.5]" /> Done
                          </span>
                        )}

                        {/* Right Utility Icons: Call & More */}
                        <div className="flex items-center gap-1.5 ml-auto">
                          {apt.customerPhone && apt.customerPhone !== 'N/A' && apt.customerPhone.trim() !== '' && (
                            <a
                              href={`tel:${apt.customerPhone}`}
                              className="w-9 h-9 rounded-full bg-blue-50 text-[#0d6efd] flex items-center justify-center hover:bg-blue-100 active:scale-95 transition-all"
                              title={`Call ${apt.customerName}`}
                            >
                              <Phone className="w-4 h-4" />
                            </a>
                          )}

                          <button
                            type="button"
                            onClick={() => setActionAppointment(apt)}
                            className="w-9 h-9 rounded-full bg-zinc-100 text-zinc-600 flex items-center justify-center hover:bg-zinc-200 active:scale-95 transition-all"
                            title="More options"
                          >
                            <MoreHorizontal className="w-4 h-4" />
                          </button>
                        </div>
                      </div>

                    </div>
                  );
                })
              )}
            </div>

            </main>
          </div>
        )}

        {/* ----------------- TAB 2: CALENDAR ----------------- */}
        {activeTab === 'calendar' && (
          <div className="flex flex-col w-full animate-fadeIn">
            {/* LOCKED TOP HEADER */}
            <header 
              className="sticky top-0 z-30 w-full bg-[#f0f2f6]/95 backdrop-blur-md border-b border-zinc-200/80 shadow-[0_1px_3px_rgba(0,0,0,0.03)] app-header-safe-top"
            >
              <div className="w-full max-w-md mx-auto px-4 pt-1.5 pb-2.5">
                <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-zinc-900 leading-tight">
                  Calendar
                </h1>
                <p className="text-xs sm:text-sm font-medium text-zinc-500 mt-0.5">
                  Day schedule & time slots
                </p>

                {/* Date Pill Selector in locked header */}
                <div className="flex items-center gap-2 overflow-x-auto pt-2.5 pb-0.5 no-scrollbar">
                  {[-1, 0, 1, 2, 3, 4, 5].map(offset => {
                    const targetIso = addDaysToIso(todayIso, offset);
                    const isSelected = selectedCalendarDate === targetIso;
                    const isToday = offset === 0;

                    const [y, m, d] = targetIso.split('-').map(Number);
                    const dateObj = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
                    const dayName = new Intl.DateTimeFormat('en-US', {
                      timeZone: 'Asia/Colombo',
                      weekday: 'short'
                    }).format(dateObj);
                    const dayNum = d;

                    return (
                      <button
                        key={offset}
                        type="button"
                        onClick={() => setSelectedCalendarDate(targetIso)}
                        className={`flex flex-col items-center justify-center min-w-[54px] py-1.5 px-1.5 rounded-2xl transition-all ${
                          isSelected
                            ? 'bg-[#0d6efd] text-white shadow-md font-bold'
                            : 'bg-white text-zinc-700 border border-zinc-200/60 hover:border-zinc-300'
                        }`}
                      >
                        <span className="text-[11px] uppercase tracking-wider">{dayName}</span>
                        <span className="text-lg font-bold leading-tight">{dayNum}</span>
                        {isToday && (
                          <span className={`w-1.5 h-1.5 rounded-full mt-0.5 ${isSelected ? 'bg-white' : 'bg-[#0d6efd]'}`} />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            </header>

            {/* SCROLLABLE MAIN CONTENT */}
            <main className="w-full max-w-md mx-auto flex-1 px-4 pt-3.5 pb-28">

              {/* Appointments for Selected Date */}
              <div className="space-y-3">
                {appointments.filter(a => a.date === selectedCalendarDate && a.status !== 'cancelled').length === 0 ? (
                  <div className="bg-white rounded-2xl p-8 text-center text-zinc-400 border border-zinc-200/60 shadow-sm mt-3">
                    <CalendarDays className="w-8 h-8 mx-auto text-zinc-300 mb-2" />
                    <p className="font-semibold text-zinc-700">No appointments scheduled</p>
                    <p className="text-xs text-zinc-400 mt-1">This date has no bookings recorded.</p>
                  </div>
                ) : (
                  appointments
                    .filter(a => a.date === selectedCalendarDate && a.status !== 'cancelled')
                    .sort((a, b) => a.timeSlot.localeCompare(b.timeSlot))
                    .map(apt => (
                      <div 
                        key={apt.id}
                        className="bg-white rounded-2xl p-4 shadow-sm border border-zinc-200/60 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-[70px]">
                          <span className="text-sm font-bold text-[#0d6efd] block leading-tight">
                            {apt.timeSlot}
                          </span>
                          <span className="text-xs text-zinc-400 font-medium">
                            {apt.serviceDuration}m
                          </span>
                        </div>

                        <div className="flex-1 min-w-0">
                          <h4 className="font-bold text-sm text-zinc-900 truncate">
                            {apt.customerName}
                          </h4>
                          <p className="text-xs text-zinc-500 truncate">
                            {apt.serviceName} · {apt.staffName.split(' ')[0]}
                          </p>
                        </div>

                        <div className="text-right">
                          <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-zinc-100 text-zinc-700 capitalize">
                            {apt.status.replace('_', ' ')}
                          </span>
                        </div>
                      </div>
                    ))
                )}
              </div>
            </main>
          </div>
        )}

        {/* ----------------- TAB 3: CLIENTS ----------------- */}
        {activeTab === 'clients' && (
          <div className="flex flex-col w-full animate-fadeIn">
            {/* LOCKED TOP HEADER */}
            <header 
              className="sticky top-0 z-30 w-full bg-[#f0f2f6]/95 backdrop-blur-md border-b border-zinc-200/80 shadow-[0_1px_3px_rgba(0,0,0,0.03)] app-header-safe-top"
            >
              <div className="w-full max-w-md mx-auto px-4 pt-1.5 pb-2.5">
                <div className="flex items-center justify-between">
                  <div>
                    <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-zinc-900 leading-tight">
                      Clients
                    </h1>
                    <p className="text-xs sm:text-sm font-medium text-zinc-500 mt-0.5">
                      Client directory & booking history ({clientsList.length})
                    </p>
                  </div>
                  <span className="text-xs font-bold text-[#0d6efd] bg-blue-50 px-2.5 py-1 rounded-full border border-blue-100">
                    {clientsList.length} total
                  </span>
                </div>

                {/* Search Client Bar */}
                <div className="relative mt-2.5">
                  <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    placeholder="Search client by name, phone, or service..."
                    value={clientSearchQuery}
                    onChange={e => setClientSearchQuery(e.target.value)}
                    className="w-full pl-10 pr-9 py-2 bg-[#e5e9f0]/70 rounded-xl text-xs sm:text-sm placeholder-zinc-500 text-zinc-900 focus:outline-none focus:ring-2 focus:ring-[#0d6efd] transition-all"
                  />
                  {clientSearchQuery && (
                    <button
                      type="button"
                      onClick={() => setClientSearchQuery('')}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-600"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            </header>

            {/* SCROLLABLE MAIN CONTENT */}
            <main className="w-full max-w-md mx-auto flex-1 px-4 pt-3.5 pb-28">
              <div className="space-y-3">
                {filteredClients.length === 0 ? (
                  <div className="bg-white rounded-2xl p-8 text-center text-zinc-400 border border-zinc-200/60 shadow-sm mt-3">
                    <Users className="w-8 h-8 mx-auto text-zinc-300 mb-2" />
                    <p className="font-semibold text-zinc-700">No client records found</p>
                    <p className="text-xs text-zinc-400 mt-1">
                      {clientSearchQuery ? 'No client matches your search filter.' : 'Clients will appear once bookings are placed.'}
                    </p>
                  </div>
                ) : (
                  filteredClients.map((client) => {
                    const hasValidPhone = client.phone && client.phone.trim() !== '' && client.phone !== 'N/A';
                    return (
                      <div
                        key={client.id}
                        onClick={() => setSelectedClientDetail(client)}
                        className="bg-white rounded-2xl p-4 shadow-sm border border-zinc-200/60 flex items-center justify-between gap-3 cursor-pointer hover:bg-zinc-50/70 transition-colors group"
                      >
                        <div className="w-10 h-10 rounded-full bg-blue-50 text-[#0d6efd] font-black text-sm flex items-center justify-center shrink-0 border border-blue-100">
                          {client.name.charAt(0).toUpperCase()}
                        </div>

                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-1.5">
                            <h4 className="font-bold text-sm text-zinc-900 truncate group-hover:text-[#0d6efd] transition-colors">
                              {client.name}
                            </h4>
                            {client.totalVisits >= 3 && (
                              <span className="px-1.5 py-0.2 rounded-md bg-amber-50 text-amber-700 border border-amber-200 text-[10px] font-bold">
                                Regular
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-zinc-500 mt-0.5 truncate">
                            {hasValidPhone ? client.phone : 'Walk-in (No Phone)'}
                          </p>
                          <p className="text-[11px] text-zinc-400 mt-0.5 truncate">
                            {client.totalVisits} visit{client.totalVisits > 1 ? 's' : ''} · Spent Rs. {client.totalSpend.toLocaleString()} · Last: {client.lastService}
                          </p>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0" onClick={e => e.stopPropagation()}>
                          {hasValidPhone ? (
                            <a
                              href={`tel:${client.phone}`}
                              className="w-9 h-9 rounded-full bg-blue-50 text-[#0d6efd] flex items-center justify-center hover:bg-blue-100 active:scale-95 transition-all shadow-xs"
                              title={`Call ${client.name}`}
                            >
                              <Phone className="w-4 h-4" />
                            </a>
                          ) : (
                            <span className="w-9 h-9 rounded-full bg-zinc-100 text-zinc-300 flex items-center justify-center">
                              <Phone className="w-4 h-4" />
                            </span>
                          )}
                          <ChevronRight className="w-4 h-4 text-zinc-400 group-hover:text-zinc-600 transition-colors" />
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </main>
          </div>
        )}

        {/* ----------------- TAB 4: SETTINGS ----------------- */}
        {activeTab === 'settings' && (
          <div className="flex flex-col w-full animate-fadeIn">
            
            {/* SUBVIEW 1: SETTINGS ROOT */}
            {settingsSubView === 'root' && (
              <div className="flex flex-col w-full animate-fadeIn">
                {/* LOCKED TOP HEADER */}
                <header 
                  className="sticky top-0 z-30 w-full bg-[#f0f2f6]/95 backdrop-blur-md border-b border-zinc-200/80 shadow-[0_1px_3px_rgba(0,0,0,0.03)] app-header-safe-top"
                >
                  <div className="w-full max-w-md mx-auto px-4 pt-1.5 pb-2.5">
                    <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-zinc-900 leading-tight">
                      Settings
                    </h1>
                    <p className="text-xs sm:text-sm font-medium text-zinc-500 mt-0.5">
                      Salon preferences & portal configuration
                    </p>
                  </div>
                </header>

                {/* SCROLLABLE MAIN CONTENT */}
                <main className="w-full max-w-md mx-auto flex-1 px-4 pt-3.5 pb-28">
                  {/* Profile Card */}
                  <div 
                    onClick={() => {
                      const me = staff.find(s => s.id === activeUser.id || s.name.toLowerCase() === activeUser.name.toLowerCase()) ||
                                 staff.find(s => s.id === currentUser.id || s.name.toLowerCase() === currentUser.name.toLowerCase());
                      if (me) openEditStaffModal(me);
                    }}
                    className="bg-white rounded-2xl p-4 shadow-sm border border-zinc-200/60 mt-1 flex items-center justify-between gap-3 cursor-pointer hover:bg-zinc-50/70 transition-colors group"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-12 h-12 rounded-full bg-[#0d6efd] text-white font-extrabold text-xl flex items-center justify-center shadow-sm shrink-0 overflow-hidden ring-1 ring-zinc-200/80">
                        {activeUser.avatar ? (
                          <img
                            src={activeUser.avatar}
                            alt={activeUser.name}
                            className="w-full h-full object-cover"
                            onError={(e) => {
                              (e.currentTarget as HTMLElement).style.display = 'none';
                            }}
                          />
                        ) : null}
                        <span className={activeUser.avatar ? 'sr-only' : 'block'}>
                          {activeUser.name.charAt(0)}
                        </span>
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <h3 className="font-bold text-base text-zinc-900 truncate">
                            {activeUser.name}
                          </h3>
                          {isAdmin && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800">
                              Owner
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-zinc-500 truncate">
                          {activeUser.title || (isAdmin ? 'Admin' : 'Stylist')} · {activeUser.email}
                        </p>
                      </div>
                    </div>
                    <ChevronRight className="w-5 h-5 text-zinc-400 group-hover:text-zinc-600 transition-colors shrink-0" />
                  </div>

                  {/* Group 0: MY WORK (everyone) */}
                  <span className="text-xs font-bold text-zinc-400 tracking-wider uppercase mt-6 mb-2 block px-1">
                    MY WORK
                  </span>
                  <div className="bg-white rounded-2xl shadow-sm border border-zinc-200/60 overflow-hidden divide-y divide-zinc-100">
                    <button
                      type="button"
                      onClick={() => {
                        setEarningsStaffId(null);
                        setSettingsSubView('earnings');
                      }}
                      className="w-full p-4 flex items-center justify-between text-left hover:bg-zinc-50/60 transition-colors"
                    >
                      <div className="flex items-center gap-3">
                        <TrendingUp className="w-5 h-5 text-[#198754]" />
                        <div>
                          <span className="font-bold text-sm text-zinc-900 block">My Earnings</span>
                          <span className="text-xs text-zinc-500">
                            {isAdmin ? "Your share & every stylist's daily earnings" : 'Today & past days'}
                          </span>
                        </div>
                      </div>
                      <ChevronRight className="w-5 h-5 text-zinc-400" />
                    </button>
                  </div>

                  {/* Group 1: SALON MANAGEMENT */}
                  {isAdmin && (<>
                  <span className="text-xs font-bold text-zinc-400 tracking-wider uppercase mt-6 mb-2 block px-1">
                    SALON MANAGEMENT
                  </span>
                  <div className="bg-white rounded-2xl shadow-sm border border-zinc-200/60 overflow-hidden divide-y divide-zinc-100">
                    
                    {/* Staff Row (Admin Only) */}
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={() => setSettingsSubView('staff')}
                        className="w-full p-4 flex items-center justify-between text-left hover:bg-zinc-50/60 transition-colors"
                      >
                        <div className="flex items-center gap-3">
                          <Users className="w-5 h-5 text-[#0d6efd]" />
                          <div>
                            <span className="font-bold text-sm text-zinc-900 block">Staff</span>
                            <span className="text-xs text-zinc-500">{staff.length} staff members</span>
                          </div>
                        </div>
                        <ChevronRight className="w-5 h-5 text-zinc-400" />
                      </button>
                    )}

                    {/* Services Row (Admin Only) */}
                    {isAdmin && (<button
                      type="button"
                      onClick={() => setSettingsSubView('services')}
                      className="w-full p-4 flex items-center justify-between text-left hover:bg-zinc-50/60 transition-colors"
                    >
                      <div className="flex items-center gap-3">
                        <Scissors className="w-5 h-5 text-[#0d6efd]" />
                        <div>
                          <span className="font-bold text-sm text-zinc-900 block">Services</span>
                          <span className="text-xs text-zinc-500">{services.length} catalog items</span>
                        </div>
                      </div>
                      <ChevronRight className="w-5 h-5 text-zinc-400" />
                    </button>)}

                    {/* Analytics Row (Admin Only) */}
                    {isAdmin && (<button
                      type="button"
                      onClick={() => setSettingsSubView('analytics')}
                      className="w-full p-4 flex items-center justify-between text-left hover:bg-zinc-50/60 transition-colors"
                    >
                      <div className="flex items-center gap-3">
                        <BarChart3 className="w-5 h-5 text-[#0d6efd]" />
                        <div>
                          <span className="font-bold text-sm text-zinc-900 block">Analytics & Performance</span>
                          <span className="text-xs text-zinc-500">Revenue, tickets & trends</span>
                        </div>
                      </div>
                      <ChevronRight className="w-5 h-5 text-zinc-400" />
                    </button>)}

                  </div>
                  </>)}

                  {/* Group 2: PORTAL ACCESS */}
                  <span className="text-xs font-bold text-zinc-400 tracking-wider uppercase mt-6 mb-2 block px-1">
                    PORTAL ACCESS
                  </span>
                  <div className="bg-white rounded-2xl shadow-sm border border-zinc-200/60 overflow-hidden divide-y divide-zinc-100">
                    
                    {/* Change PIN & Password */}
                    <button
                      type="button"
                      onClick={() => {
                        const me = staff.find(s => s.id === activeUser.id || s.name.toLowerCase() === activeUser.name.toLowerCase()) ||
                                   staff.find(s => s.id === currentUser.id || s.name.toLowerCase() === currentUser.name.toLowerCase());
                        if (me) {
                          openEditStaffModal(me);
                        } else {
                          showAlert({
                            title: 'Profile Not Found',
                            message: 'Could not find your staff record to change credentials.',
                            variant: 'warning'
                          });
                        }
                      }}
                      className="w-full p-4 flex items-center justify-between text-left hover:bg-zinc-50/60 transition-colors"
                    >
                      <div className="flex items-center gap-3">
                        <KeyRound className="w-5 h-5 text-[#0d6efd]" />
                        <div>
                          <span className="font-bold text-sm text-zinc-900 block">Change PIN & Password</span>
                          <span className="text-xs text-zinc-500">Update salon quick PIN or reset account password</span>
                        </div>
                      </div>
                      <ChevronRight className="w-5 h-5 text-zinc-400" />
                    </button>

                    {/* Exit to Client Booking Website */}
                    {onExitToClientWebsite && (
                      <button
                        type="button"
                        onClick={onExitToClientWebsite}
                        className="w-full p-4 flex items-center justify-between text-left hover:bg-zinc-50/60 transition-colors"
                      >
                        <div className="flex items-center gap-3">
                          <Globe className="w-5 h-5 text-[#0d6efd]" />
                          <span className="font-bold text-sm text-zinc-900">Client Booking Website</span>
                        </div>
                        <ChevronRight className="w-5 h-5 text-zinc-400" />
                      </button>
                    )}

                    {/* Add to Home Screen / Install App */}
                    <button
                      type="button"
                      onClick={() => setShowInstallGuide(true)}
                      className="w-full p-4 flex items-center justify-between text-left hover:bg-zinc-50/60 transition-colors"
                    >
                      <div className="flex items-center gap-3">
                        <Smartphone className="w-5 h-5 text-[#0d6efd]" />
                        <div>
                          <span className="font-bold text-sm text-zinc-900 block">Add to Home Screen</span>
                          <span className="text-xs text-zinc-500">Install as iPhone (Safari) or Android App</span>
                        </div>
                      </div>
                      <ChevronRight className="w-5 h-5 text-zinc-400" />
                    </button>

                    {/* Lock Portal */}
                    {onLockPortal && (
                      <button
                        type="button"
                        onClick={onLockPortal}
                        className="w-full p-4 flex items-center justify-between text-left hover:bg-zinc-50/60 transition-colors"
                      >
                        <div className="flex items-center gap-3">
                          <Lock className="w-5 h-5 text-zinc-600" />
                          <span className="font-bold text-sm text-zinc-900">Lock Portal (Require PIN)</span>
                        </div>
                        <ChevronRight className="w-5 h-5 text-zinc-400" />
                      </button>
                    )}

                    {/* Log Out */}
                    <button
                      type="button"
                      onClick={() => {
                        confirmAction({
                          title: 'Sign Out',
                          message: 'Are you sure you want to sign out of the staff portal?',
                          confirmText: 'Sign Out',
                          variant: 'danger',
                          onConfirm: () => {
                            localStorage.removeItem('aquiness_staff_auth');
                            if (onLockPortal) onLockPortal();
                          }
                        });
                      }}
                      className="w-full p-4 flex items-center gap-3 text-left hover:bg-red-50/50 transition-colors text-red-600"
                    >
                      <LogOut className="w-5 h-5" />
                      <span className="font-bold text-sm">Sign Out</span>
                    </button>

                  </div>
                </main>
              </div>
            )}

            {/* SUBVIEW 2: STAFF LIST (ADMIN ONLY) */}
            {settingsSubView === 'staff' && isAdmin && (
              <div className="flex flex-col w-full animate-fadeIn">
                {/* LOCKED TOP HEADER */}
                <header 
                  className="sticky top-0 z-30 w-full bg-[#f0f2f6]/95 backdrop-blur-md border-b border-zinc-200/80 shadow-[0_1px_3px_rgba(0,0,0,0.03)] app-header-safe-top"
                >
                  <div className="w-full max-w-md mx-auto px-4 pt-1 pb-2">
                    {/* Back to Settings link */}
                    <button
                      type="button"
                      onClick={() => setSettingsSubView('root')}
                      className="flex items-center gap-1 text-[#0d6efd] font-semibold text-sm hover:underline mb-0.5"
                    >
                      <ChevronLeft className="w-4 h-4 -ml-1 stroke-[2.2]" />
                      Settings
                    </button>

                    {/* Header with + Add */}
                    <div className="flex items-center justify-between">
                      <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-zinc-900 leading-tight">
                        Staff
                      </h1>
                      <button
                        type="button"
                        onClick={openNewStaffModal}
                        className="text-[#0d6efd] font-bold text-base hover:underline flex items-center gap-0.5 py-1 px-2 -mr-2"
                      >
                        + Add
                      </button>
                    </div>
                  </div>
                </header>

                {/* SCROLLABLE MAIN CONTENT */}
                <main className="w-full max-w-md mx-auto flex-1 px-4 pt-3.5 pb-28">
                  {/* Grouped Staff Card */}
                  <div className="bg-white rounded-2xl shadow-sm border border-zinc-200/60 overflow-hidden divide-y divide-zinc-100">
                    {staff.map(member => {
                      const isOwner = member.id === 'staff-1' || member.name.toLowerCase().includes('didula');
                      const initial = member.name.charAt(0).toUpperCase();

                      return (
                        <div
                          key={member.id}
                          onClick={() => openEditStaffModal(member)}
                          className="w-full p-3.5 flex items-center justify-between hover:bg-zinc-50/80 cursor-pointer transition-colors"
                        >
                          <div className="flex items-center gap-3.5 min-w-0">
                            {/* Round Avatar Circle */}
                            <div className="w-11 h-11 rounded-full bg-[#dbeafe] text-[#0d6efd] font-extrabold text-lg flex items-center justify-center shrink-0 overflow-hidden ring-1 ring-zinc-200/80">
                              {member.avatar ? (
                                <img
                                  src={member.avatar}
                                  alt={member.name}
                                  className="w-full h-full object-cover"
                                  onError={(e) => {
                                    (e.currentTarget as HTMLElement).style.display = 'none';
                                  }}
                                />
                              ) : null}
                              <span className={member.avatar ? 'sr-only' : 'block'}>
                                {initial}
                              </span>
                            </div>

                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <h4 className="font-bold text-base text-zinc-900 truncate">
                                  {member.name}
                                </h4>
                                {isOwner && (
                                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#fef3c7] text-[#92400e]">
                                    Owner
                                  </span>
                                )}
                              </div>
                              <span className="text-xs text-zinc-500 font-medium block">
                                {isOwner ? 'Admin' : (member.role || 'Stylist')}
                              </span>
                            </div>
                          </div>

                          <ChevronRight className="w-5 h-5 text-zinc-400 shrink-0 ml-2" />
                        </div>
                      );
                    })}
                  </div>

                  {/* Footer instructions */}
                  <p className="text-xs text-zinc-500 font-medium px-2 mt-3 leading-relaxed">
                    Tap a person to change their role or PIN, or to deactivate them.
                  </p>
                </main>
              </div>
            )}

            {/* SUBVIEW 3: SERVICES LIST (Mockup: media_1792221587304_f638ca86.png) */}
            {settingsSubView === 'services' && (
              <div className="flex flex-col w-full animate-fadeIn">
                {/* LOCKED TOP HEADER */}
                <header 
                  className="sticky top-0 z-30 w-full bg-[#f0f2f6]/95 backdrop-blur-md border-b border-zinc-200/80 shadow-[0_1px_3px_rgba(0,0,0,0.03)] app-header-safe-top"
                >
                  <div className="w-full max-w-md mx-auto px-4 pt-1 pb-2">
                    {/* Back to Settings link */}
                    <button
                      type="button"
                      onClick={() => setSettingsSubView('root')}
                      className="flex items-center gap-1 text-[#0d6efd] font-semibold text-sm hover:underline mb-0.5"
                    >
                      <ChevronLeft className="w-4 h-4 -ml-1 stroke-[2.2]" />
                      Settings
                    </button>

                    {/* Header with + Add */}
                    <div className="flex items-center justify-between">
                      <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-zinc-900 leading-tight">
                        Services
                      </h1>
                      <button
                        type="button"
                        onClick={openNewServiceModal}
                        className="text-[#0d6efd] font-bold text-base hover:underline flex items-center gap-0.5 py-1 px-2 -mr-2"
                      >
                        + Add
                      </button>
                    </div>
                  </div>
                </header>

                {/* SCROLLABLE MAIN CONTENT */}
                <main className="w-full max-w-md mx-auto flex-1 px-4 pt-3.5 pb-28 space-y-4">
                  {/* Today's Offer Quick Selector Card */}
                  <div>
                    <span className="text-xs font-bold text-zinc-400 tracking-wider uppercase block px-1 mb-1.5">
                      TODAY&apos;S OFFER ON CLIENT HOME PAGE
                    </span>
                    <div className="bg-white rounded-2xl shadow-sm border border-zinc-200/60 p-3.5 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <Sparkles className="w-4 h-4 text-amber-500 shrink-0" />
                          <span className="text-sm font-bold text-zinc-900">Featured Offer</span>
                        </div>
                        <select
                          value={services.find(s => s.isTodayOffer && s.active !== false)?.id || ''}
                          onChange={async (e) => {
                            const val = e.target.value || null;
                            await FirebaseService.setTodayOfferService(val);
                            onServicesUpdated();
                          }}
                          className="text-right text-sm font-semibold text-[#0d6efd] bg-blue-50/70 border border-blue-100 rounded-xl px-2.5 py-1.5 focus:outline-none max-w-[210px] truncate cursor-pointer"
                        >
                          <option value="">None (Hide offer card)</option>
                          {services.filter(s => s.active !== false).map(s => (
                            <option key={s.id} value={s.id}>
                              {s.name} ({s.callForPrice ? 'Call for price' : `Rs. ${s.price.toLocaleString()}`})
                            </option>
                          ))}
                        </select>
                      </div>
                      <p className="text-[11px] text-zinc-500 leading-relaxed">
                        Pick any service above to highlight it as <strong>Today&apos;s Offer</strong> on the client website, or select <strong>None</strong> to hide the banner.
                      </p>
                    </div>
                  </div>

                  {/* Grouped Services Card */}
                  <div>
                    <span className="text-xs font-bold text-zinc-400 tracking-wider uppercase block px-1 mb-1.5">
                      ALL SERVICES ({services.length})
                    </span>
                    <div className="bg-white rounded-2xl shadow-sm border border-zinc-200/60 overflow-hidden divide-y divide-zinc-100">
                      {services.map(srv => {
                        const isServiceActive = srv.active !== false;

                        return (
                          <div
                            key={srv.id}
                            onClick={() => openEditServiceModal(srv)}
                            className="w-full p-4 flex items-center justify-between gap-3 hover:bg-zinc-50/80 cursor-pointer transition-colors"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                <h4 className="font-bold text-base text-zinc-900 leading-snug truncate">
                                  {srv.name}
                                </h4>
                                {srv.isTodayOffer && isServiceActive && (
                                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800">
                                    Today&apos;s Offer
                                  </span>
                                )}
                              </div>
                              <p className="text-xs text-zinc-500 font-medium mt-0.5">
                                {srv.category} · {srv.durationMinutes} min ·{' '}
                                {srv.callForPrice ? (
                                  <span className="text-[#0d6efd] font-semibold">Call Didula for price</span>
                                ) : (
                                  <span>Rs. {srv.price.toLocaleString()}</span>
                                )}
                              </p>
                            </div>

                            {/* iOS Toggle Switch */}
                            <button
                              type="button"
                              onClick={(e) => handleToggleServiceActive(srv.id, e)}
                              className={`relative w-12 h-7 rounded-full transition-colors shrink-0 ${
                                isServiceActive ? 'bg-[#198754]' : 'bg-zinc-300'
                              }`}
                            >
                              <span 
                                className={`block w-6 h-6 rounded-full bg-white shadow-md transform transition-transform ${
                                  isServiceActive ? 'translate-x-[22px]' : 'translate-x-0.5'
                                }`}
                              />
                            </button>
                          </div>
                        );
                      })}
                    </div>

                    {/* Footer instructions */}
                    <p className="text-xs text-zinc-500 font-medium px-2 mt-3 leading-relaxed">
                      Tap any service to edit its price, duration, or set &ldquo;Call for price&rdquo;. Switch off to hide from client booking.
                    </p>
                  </div>
                </main>
              </div>
            )}

            {/* SUBVIEW 4: ANALYTICS */}
            {settingsSubView === 'earnings' && (
              <div className="flex flex-col w-full animate-fadeIn">
                <header className="sticky top-0 z-30 w-full bg-[#f0f2f6]/95 backdrop-blur-md border-b border-zinc-200/80 shadow-[0_1px_3px_rgba(0,0,0,0.03)] app-header-safe-top">
                  <div className="w-full max-w-md mx-auto px-4 pt-1 pb-2">
                    <button
                      type="button"
                      onClick={() => {
                        if (isAdmin && earningsStaffId) {
                          setEarningsStaffId(null);
                        } else {
                          setSettingsSubView('root');
                        }
                      }}
                      className="flex items-center gap-1 text-[#0d6efd] font-semibold text-sm hover:underline mb-0.5"
                    >
                      <ChevronLeft className="w-4 h-4 -ml-1 stroke-[2.2]" />
                      {isAdmin && earningsStaffId ? 'All earnings' : 'Settings'}
                    </button>
                    <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-zinc-900 leading-tight">
                      {isAdmin && earningsStaffId ? earningsData.viewName : 'My Earnings'}
                    </h1>
                    <p className="text-xs text-zinc-500 mt-0.5">
                      Completed jobs only · stylists keep {STAFF_SHARE_PERCENT}% of each job
                    </p>
                  </div>
                </header>

                <main className="w-full max-w-md mx-auto flex-1 px-4 pt-3 pb-28 space-y-3.5">
                  {/* Period filter */}
                  <div className="space-y-2">
                    <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
                      {[
                        { id: 'today', label: 'Today' },
                        { id: 'yesterday', label: 'Yesterday' },
                        { id: 'week', label: '7 Days' },
                        { id: 'month', label: 'This Month' },
                        { id: 'all', label: 'All Time' },
                        { id: 'custom', label: 'Pick Day' }
                      ].map(tab => (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setEarningsRange(tab.id as AnalyticsRange)}
                          className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all ${
                            earningsRange === tab.id
                              ? 'bg-[#0d6efd] text-white shadow-sm'
                              : 'bg-white text-zinc-600 hover:text-zinc-900 border border-zinc-200/70'
                          }`}
                        >
                          {tab.label}
                        </button>
                      ))}
                    </div>
                    {earningsRange === 'custom' && (
                      <div className="bg-white p-3 rounded-2xl border border-blue-200 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2">
                          <CalendarDays className="w-4 h-4 text-[#0d6efd]" />
                          <span className="text-xs font-semibold text-zinc-700">Select Date:</span>
                        </div>
                        <input
                          type="date"
                          value={earningsCustomDate}
                          onChange={e => e.target.value && setEarningsCustomDate(e.target.value)}
                          className="px-3 py-1 bg-zinc-100 rounded-lg text-xs font-bold text-zinc-900 border border-zinc-200 focus:outline-none focus:ring-2 focus:ring-[#0d6efd]"
                        />
                      </div>
                    )}
                  </div>

                  {/* Hero card */}
                  <div className="bg-gradient-to-br from-white via-white to-green-50/50 p-4 rounded-2xl shadow-sm border border-zinc-200/80">
                    <span className="text-xs font-bold text-zinc-500 uppercase tracking-wider">
                      {earningsData.viewName} · {earningsData.rangeLabel}
                    </span>
                    <span className="text-3xl sm:text-4xl font-black text-[#198754] tracking-tight block my-2">
                      Rs. {earningsData.summary.total.toLocaleString()}
                    </span>
                    <div className="grid grid-cols-2 gap-2 pt-3 border-t border-zinc-100 text-center">
                      <div className="bg-zinc-50/80 rounded-xl p-2">
                        <span className="text-xs text-zinc-500 font-medium block">Own jobs</span>
                        <span className="text-base font-extrabold text-zinc-900 block mt-0.5">
                          {earningsData.summary.ownCount}
                        </span>
                        <span className="text-[11px] text-zinc-500 block">
                          Rs. {earningsData.summary.own.toLocaleString()} billed
                        </span>
                      </div>
                      <div className="bg-zinc-50/80 rounded-xl p-2">
                        <span className="text-xs text-zinc-500 font-medium block">
                          {earningsData.viewIsOwner ? 'From own jobs' : `Your ${STAFF_SHARE_PERCENT}%`}
                        </span>
                        <span className="text-base font-extrabold text-zinc-900 block mt-0.5">
                          Rs. {earningsData.summary.ownEarned.toLocaleString()}
                        </span>
                      </div>
                    </div>
                    {earningsData.viewIsOwner && (
                      <div className="mt-2 flex items-center justify-between bg-amber-50 border border-amber-100 rounded-xl px-3 py-2">
                        <span className="text-xs font-semibold text-amber-800">
                          Team share ({earningsData.summary.teamCount} jobs)
                        </span>
                        <span className="text-sm font-extrabold text-amber-900">
                          + Rs. {earningsData.summary.teamEarned.toLocaleString()}
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Admin: everyone's earnings */}
                  {isAdmin && !earningsStaffId && (
                    <div>
                      <span className="text-xs font-bold text-zinc-400 tracking-wider uppercase mb-2 block px-1">
                        Team · {earningsData.rangeLabel}
                      </span>
                      <div className="bg-white rounded-2xl shadow-sm border border-zinc-200/60 overflow-hidden divide-y divide-zinc-100">
                        {earningsData.rows.map(r => (
                          <button
                            key={r.staff.id}
                            type="button"
                            onClick={() => setEarningsStaffId(r.staff.id)}
                            className="w-full p-3.5 flex items-center justify-between gap-3 text-left hover:bg-zinc-50/80 transition-colors"
                          >
                            <div className="min-w-0">
                              <span className="font-bold text-sm text-zinc-900 block truncate">{r.staff.name}</span>
                              <span className="text-xs text-zinc-500">
                                {r.ownCount} jobs · Rs. {r.own.toLocaleString()} billed
                              </span>
                            </div>
                            <div className="text-right shrink-0">
                              <span className="font-extrabold text-sm text-[#198754] block">
                                Rs. {r.total.toLocaleString()}
                              </span>
                              {r.staff.id !== OWNER_STAFF_ID && (
                                <span className="text-[11px] text-zinc-400">
                                  owner +Rs. {(r.own - r.ownEarned).toLocaleString()}
                                </span>
                              )}
                            </div>
                          </button>
                        ))}
                      </div>
                      {earningsData.unassignedCount > 0 && (
                        <p className="text-xs text-amber-700 bg-amber-50 border border-amber-100 rounded-xl px-3 py-2 mt-2">
                          {earningsData.unassignedCount} completed job(s) worth Rs. {earningsData.unassignedValue.toLocaleString()} are
                          not assigned to a stylist (booked as “Any”), so they are not counted above.
                        </p>
                      )}
                    </div>
                  )}

                  {/* Daily history */}
                  <div>
                    <span className="text-xs font-bold text-zinc-400 tracking-wider uppercase mb-2 block px-1">
                      Daily history
                    </span>
                    <div className="bg-white rounded-2xl shadow-sm border border-zinc-200/60 overflow-hidden divide-y divide-zinc-100">
                      {earningsData.daily.length === 0 ? (
                        <div className="p-5 text-center text-sm text-zinc-500">No completed jobs in this period.</div>
                      ) : (
                        earningsData.daily.map(d => (
                          <button
                            key={d.date}
                            type="button"
                            onClick={() => {
                              setEarningsCustomDate(d.date);
                              setEarningsRange('custom');
                            }}
                            className="w-full p-3.5 flex items-center justify-between gap-3 text-left hover:bg-zinc-50/80 transition-colors"
                          >
                            <div>
                              <span className="font-bold text-sm text-zinc-900 block">
                                {formatSriLankaDateStr(d.date, { longWeekday: true })}
                              </span>
                              <span className="text-xs text-zinc-500">
                                {d.ownCount} own job{d.ownCount === 1 ? '' : 's'}
                                {earningsData.viewIsOwner && d.teamCount > 0 ? ` · ${d.teamCount} team` : ''}
                              </span>
                            </div>
                            <span className="font-extrabold text-sm text-[#198754]">
                              Rs. {d.total.toLocaleString()}
                            </span>
                          </button>
                        ))
                      )}
                    </div>
                  </div>
                </main>
              </div>
            )}

            {settingsSubView === 'analytics' && isAdmin && (
              <div className="flex flex-col w-full animate-fadeIn">
                {/* LOCKED TOP HEADER */}
                <header 
                  className="sticky top-0 z-30 w-full bg-[#f0f2f6]/95 backdrop-blur-md border-b border-zinc-200/80 shadow-[0_1px_3px_rgba(0,0,0,0.03)] app-header-safe-top"
                >
                  <div className="w-full max-w-md mx-auto px-4 pt-1 pb-2">
                    <div className="flex items-center justify-between mb-0.5">
                      <button
                        type="button"
                        onClick={() => setSettingsSubView('root')}
                        className="flex items-center gap-1 text-[#0d6efd] font-semibold text-sm hover:underline"
                      >
                        <ChevronLeft className="w-4 h-4 -ml-1 stroke-[2.2]" />
                        Settings
                      </button>
                    </div>

                    <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-zinc-900 leading-tight">
                      Analytics & Revenue
                    </h1>
                    <p className="text-xs text-zinc-500 mt-0.5">
                      Filter earnings by day, period, or stylist
                    </p>
                  </div>
                </header>

                {/* SCROLLABLE MAIN CONTENT */}
                <main className="w-full max-w-md mx-auto flex-1 px-4 pt-3 pb-28 space-y-3.5">
                  {/* Period Filter Tabs */}
                  <div className="space-y-2">
                    <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
                      {[
                        { id: 'today', label: 'Today' },
                        { id: 'yesterday', label: 'Yesterday' },
                        { id: 'week', label: '7 Days' },
                        { id: 'month', label: 'This Month' },
                        { id: 'all', label: 'All Time' },
                        { id: 'custom', label: 'Pick Day' }
                      ].map(tab => (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setAnalyticsRange(tab.id as AnalyticsRange)}
                          className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all ${
                            analyticsRange === tab.id
                              ? 'bg-[#0d6efd] text-white shadow-sm'
                              : 'bg-white text-zinc-600 hover:text-zinc-900 border border-zinc-200/70'
                          }`}
                        >
                          {tab.label}
                        </button>
                      ))}
                    </div>

                    {/* Custom Date Input (when 'custom' or 'Pick Day' is selected) */}
                    {analyticsRange === 'custom' && (
                      <div className="bg-white p-3 rounded-2xl border border-blue-200 shadow-xs flex items-center justify-between gap-3 animate-in fade-in duration-200">
                        <div className="flex items-center gap-2">
                          <CalendarDays className="w-4 h-4 text-[#0d6efd]" />
                          <span className="text-xs font-semibold text-zinc-700">Select Date:</span>
                        </div>
                        <input
                          type="date"
                          value={analyticsCustomDate}
                          onChange={e => e.target.value && setAnalyticsCustomDate(e.target.value)}
                          className="px-3 py-1 bg-zinc-100 rounded-lg text-xs font-bold text-zinc-900 border border-zinc-200 focus:outline-none focus:ring-2 focus:ring-[#0d6efd]"
                        />
                      </div>
                    )}
                  </div>

                  {/* Hero Metric Card for Selected Period */}
                  <div className="bg-gradient-to-br from-white via-white to-blue-50/40 p-4 rounded-2xl shadow-sm border border-zinc-200/80">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-zinc-500 uppercase tracking-wider">
                        {analyticsData.rangeLabel}
                      </span>
                      <span className="text-[11px] font-semibold text-[#0d6efd] bg-blue-50 px-2 py-0.5 rounded-full border border-blue-100">
                        {analyticsData.rangeSubLabel}
                      </span>
                    </div>

                    <div className="my-2">
                      <span className="text-3xl sm:text-4xl font-black text-zinc-900 tracking-tight block">
                        Rs. {analyticsData.revenue.toLocaleString()}
                      </span>
                    </div>

                    {/* Sub Metrics Grid */}
                    <div className="grid grid-cols-3 gap-2 pt-3 border-t border-zinc-100 text-center">
                      <div className="bg-zinc-50/80 rounded-xl p-2">
                        <span className="text-xs text-zinc-500 font-medium block">Total Jobs</span>
                        <span className="text-base font-extrabold text-zinc-900 block mt-0.5">
                          {analyticsData.count}
                        </span>
                      </div>
                      <div className="bg-zinc-50/80 rounded-xl p-2">
                        <span className="text-xs text-zinc-500 font-medium block">Completed</span>
                        <span className="text-base font-extrabold text-emerald-600 block mt-0.5">
                          {analyticsData.completedCount}
                        </span>
                      </div>
                      <div className="bg-zinc-50/80 rounded-xl p-2">
                        <span className="text-xs text-zinc-500 font-medium block">Avg / Job</span>
                        <span className="text-base font-extrabold text-zinc-900 block mt-0.5">
                          Rs. {analyticsData.avgJob.toLocaleString()}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* All-time cumulative badge if currently viewing another range */}
                  {analyticsRange !== 'all' && (
                    <div className="bg-white p-3 rounded-2xl border border-zinc-200/60 shadow-xs flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <TrendingUp className="w-4 h-4 text-emerald-500" />
                        <span className="text-xs font-semibold text-zinc-600">All-time Cumulative Revenue:</span>
                      </div>
                      <span className="text-sm font-extrabold text-zinc-900">
                        Rs. {analyticsData.allTimeRevenue.toLocaleString()}
                      </span>
                    </div>
                  )}

                  {/* Daily Revenue Breakdown */}
                  <div>
                    <div className="flex items-center justify-between px-1 mb-2">
                      <span className="text-xs font-bold text-zinc-400 tracking-wider uppercase">
                        DAILY REVENUE HISTORY
                      </span>
                      <span className="text-[11px] text-zinc-500">Tap day to inspect</span>
                    </div>

                    <div className="bg-white rounded-2xl shadow-sm border border-zinc-200/60 overflow-hidden divide-y divide-zinc-100">
                      {analyticsData.dailyHistory.length === 0 ? (
                        <div className="p-6 text-center text-zinc-400 text-xs">
                          No revenue records found yet.
                        </div>
                      ) : (
                        analyticsData.dailyHistory.map(dayItem => {
                          const isToday = dayItem.date === todayIso;
                          const isYesterday = dayItem.date === addDaysToIso(todayIso, -1);
                          const isCurrentCustom = analyticsRange === 'custom' && analyticsCustomDate === dayItem.date;

                          let dayTitle = formatSriLankaDateStr(dayItem.date, { showYear: true });
                          if (isToday) dayTitle = `Today (${formatSriLankaDateStr(dayItem.date)})`;
                          else if (isYesterday) dayTitle = `Yesterday (${formatSriLankaDateStr(dayItem.date)})`;

                          return (
                            <button
                              key={dayItem.date}
                              type="button"
                              onClick={() => {
                                setAnalyticsCustomDate(dayItem.date);
                                setAnalyticsRange('custom');
                              }}
                              className={`w-full p-3.5 flex items-center justify-between text-left transition-colors ${
                                isCurrentCustom ? 'bg-blue-50/60' : 'hover:bg-zinc-50'
                              }`}
                            >
                              <div className="flex items-center gap-3">
                                <div className={`w-9 h-9 rounded-xl flex items-center justify-center font-bold text-xs shrink-0 ${
                                  isToday ? 'bg-[#0d6efd] text-white' : 'bg-zinc-100 text-zinc-700'
                                }`}>
                                  {dayItem.date.split('-')[2]}
                                </div>
                                <div>
                                  <h5 className="font-bold text-sm text-zinc-900 leading-tight">
                                    {dayTitle}
                                  </h5>
                                  <span className="text-xs text-zinc-500">
                                    {dayItem.count} booking{dayItem.count === 1 ? '' : 's'} · {dayItem.completedCount} done
                                  </span>
                                </div>
                              </div>

                              <div className="text-right">
                                <span className="font-black text-sm text-zinc-900 block">
                                  Rs. {dayItem.revenue.toLocaleString()}
                                </span>
                                <span className="text-[10px] text-[#0d6efd] font-bold">
                                  {isCurrentCustom ? 'Selected' : 'View details ›'}
                                </span>
                              </div>
                            </button>
                          );
                        })
                      )}
                    </div>
                  </div>

                  {/* Stylist Breakdown */}
                  <div>
                    <span className="text-xs font-bold text-zinc-400 tracking-wider uppercase mb-2 block px-1">
                      STYLIST BREAKDOWN ({analyticsData.rangeLabel.toUpperCase()})
                    </span>
                    <div className="bg-white rounded-2xl shadow-sm border border-zinc-200/60 overflow-hidden divide-y divide-zinc-100">
                      {analyticsData.stylistStats.map(st => (
                        <div key={st.id} className="p-3.5 flex items-center justify-between">
                          <div className="flex items-center gap-2.5">
                            <div className="w-8 h-8 rounded-full bg-[#0d6efd]/10 text-[#0d6efd] font-bold text-xs flex items-center justify-center shrink-0">
                              {st.name.charAt(0)}
                            </div>
                            <div>
                              <h5 className="font-bold text-sm text-zinc-900">{st.name}</h5>
                              <span className="text-xs text-zinc-500">{st.bookingsCount} booking{st.bookingsCount === 1 ? '' : 's'} in this period</span>
                            </div>
                          </div>
                          <span className="font-extrabold text-sm text-zinc-900">
                            Rs. {st.revenue.toLocaleString()}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Itemized Jobs List for Selected Day/Range */}
                  {(analyticsRange === 'today' || analyticsRange === 'yesterday' || analyticsRange === 'custom') && (
                    <div>
                      <span className="text-xs font-bold text-zinc-400 tracking-wider uppercase mb-2 block px-1">
                        RECORDED JOBS ({analyticsData.filtered.length})
                      </span>

                      <div className="space-y-2.5">
                        {analyticsData.filtered.length === 0 ? (
                          <div className="bg-white rounded-2xl p-6 text-center text-zinc-400 border border-zinc-200/60 text-xs">
                            No appointments or walk-in jobs recorded for this date.
                          </div>
                        ) : (
                          analyticsData.filtered.map(apt => (
                            <div
                              key={apt.id}
                              className="bg-white p-3.5 rounded-2xl border border-zinc-200/60 shadow-xs flex items-center justify-between gap-3"
                            >
                              <div>
                                <div className="flex items-center gap-2">
                                  <h6 className="font-bold text-sm text-zinc-900">{apt.customerName}</h6>
                                  {apt.isWalkIn && (
                                    <span className="px-1.5 py-0.5 rounded-md bg-amber-100 text-amber-800 text-[10px] font-bold">
                                      Walk-in
                                    </span>
                                  )}
                                </div>
                                <p className="text-xs text-zinc-500 mt-0.5">
                                  {apt.serviceName} · {apt.timeSlot} · {apt.staffName.split(' ')[0]}
                                </p>
                              </div>

                              <div className="text-right shrink-0">
                                <span className="font-black text-sm text-zinc-900 block">
                                  Rs. {apt.servicePrice.toLocaleString()}
                                </span>
                                <span className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full inline-block mt-0.5 ${
                                  apt.status === 'completed'
                                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                    : apt.status === 'in_progress'
                                      ? 'bg-amber-50 text-amber-700 border border-amber-200'
                                      : 'bg-blue-50 text-blue-700 border border-blue-200'
                                }`}>
                                  {apt.status === 'in_progress' ? 'In Chair' : apt.status}
                                </span>
                              </div>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  )}
                </main>
              </div>
            )}

          </div>
        )}

      </div>

      {/* ----------------- FIXED BOTTOM NAVIGATION BAR ----------------- */}
      <nav 
        style={{ paddingBottom: 'max(env(safe-area-inset-bottom, 0px), 8px)' }}
        className="fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-zinc-200/80"
      >
        <div className="w-full max-w-md mx-auto grid grid-cols-4 py-2 px-2 text-center select-none">
          
          {/* 1. Queue */}
          <button
            type="button"
            onClick={() => setActiveTab('queue')}
            className={`flex flex-col items-center justify-center py-1 rounded-xl transition-colors ${
              activeTab === 'queue' ? 'text-[#0d6efd]' : 'text-zinc-600 hover:text-zinc-800'
            }`}
          >
            <ListOrdered className="w-5 h-5 stroke-[2.2]" />
            <span className={`text-[11px] mt-1 ${activeTab === 'queue' ? 'font-bold' : 'font-medium'}`}>
              Queue
            </span>
          </button>

          {/* 2. Calendar */}
          <button
            type="button"
            onClick={() => setActiveTab('calendar')}
            className={`flex flex-col items-center justify-center py-1 rounded-xl transition-colors ${
              activeTab === 'calendar' ? 'text-[#0d6efd]' : 'text-zinc-600 hover:text-zinc-800'
            }`}
          >
            <CalendarIcon className="w-5 h-5 stroke-[2.2]" />
            <span className={`text-[11px] mt-1 ${activeTab === 'calendar' ? 'font-bold' : 'font-medium'}`}>
              Calendar
            </span>
          </button>

          {/* 3. Clients */}
          <button
            type="button"
            onClick={() => setActiveTab('clients')}
            className={`flex flex-col items-center justify-center py-1 rounded-xl transition-colors ${
              activeTab === 'clients' ? 'text-[#0d6efd]' : 'text-zinc-600 hover:text-zinc-800'
            }`}
          >
            <Users className="w-5 h-5 stroke-[2.2]" />
            <span className={`text-[11px] mt-1 ${activeTab === 'clients' ? 'font-bold' : 'font-medium'}`}>
              Clients
            </span>
          </button>

          {/* 4. Settings */}
          <button
            type="button"
            onClick={() => {
              setActiveTab('settings');
              setSettingsSubView('root');
            }}
            className={`flex flex-col items-center justify-center py-1 rounded-xl transition-colors ${
              activeTab === 'settings' ? 'text-[#0d6efd]' : 'text-zinc-600 hover:text-zinc-800'
            }`}
          >
            <SlidersHorizontal className="w-5 h-5 stroke-[2.2]" />
            <span className={`text-[11px] mt-1 ${activeTab === 'settings' ? 'font-bold' : 'font-medium'}`}>
              Settings
            </span>
          </button>

        </div>
      </nav>

      {/* ----------------- MODAL: NEW / EDIT STAFF MEMBER (Mockup: media_1792221587301_a0475a0f.png) ----------------- */}
      {showStaffModal && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 animate-fadeIn">
          <div className="bg-[#f0f2f6] w-full max-w-md rounded-t-3xl sm:rounded-3xl shadow-2xl flex flex-col max-h-[92vh] overflow-y-auto">
            
            {/* Modal Header */}
            <div className="flex items-center justify-between px-4 py-3.5 bg-white border-b border-zinc-200/80 sticky top-0 z-10">
              <button
                type="button"
                onClick={() => setShowStaffModal(false)}
                className="text-[#0d6efd] font-semibold text-base hover:underline"
              >
                Cancel
              </button>
              <h3 className="font-bold text-base text-zinc-900">
                {editingStaff ? 'Edit staff member' : 'New staff member'}
              </h3>
              <button
                type="button"
                onClick={handleSaveStaff}
                className="text-[#0d6efd] font-bold text-base hover:underline"
              >
                Save
              </button>
            </div>

            <form onSubmit={handleSaveStaff} className="p-4 space-y-5" style={{ paddingBottom: 'max(env(safe-area-inset-bottom, 0px), 24px)' }}>
              
              {/* Photo Area */}
              <div className="flex flex-col items-center justify-center py-2">
                <input
                  type="file"
                  ref={staffFileInputRef}
                  accept="image/*"
                  className="hidden"
                  onChange={handleStaffPhotoChange}
                />
                <div
                  onClick={() => staffFileInputRef.current?.click()}
                  className="w-20 h-20 rounded-full flex flex-col items-center justify-center font-bold shadow-inner relative group cursor-pointer overflow-hidden transition-transform active:scale-95"
                >
                  {staffFormAvatar ? (
                    <>
                      <img
                        src={staffFormAvatar}
                        alt="Staff avatar"
                        className="w-full h-full object-cover rounded-full"
                      />
                      <div className="absolute inset-0 bg-black/35 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity rounded-full">
                        <Camera className="w-6 h-6 text-white" />
                      </div>
                    </>
                  ) : (
                    <div className="w-full h-full bg-[#dbeafe] text-[#0d6efd] flex flex-col items-center justify-center rounded-full hover:bg-blue-100 transition-colors">
                      {isProcessingStaffPhoto ? (
                        <div className="w-6 h-6 border-2 border-[#0d6efd] border-t-transparent rounded-full animate-spin" />
                      ) : (
                        <Plus className="w-8 h-8 stroke-[2.5]" />
                      )}
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-2 mt-2">
                  <button
                    type="button"
                    onClick={() => staffFileInputRef.current?.click()}
                    className="text-xs font-bold text-[#0d6efd] hover:underline"
                    disabled={isProcessingStaffPhoto}
                  >
                    {isProcessingStaffPhoto ? 'Uploading...' : staffFormAvatar ? 'Change photo' : 'Add photo'}
                  </button>
                  {staffFormAvatar && (
                    <>
                      <span className="text-zinc-300">·</span>
                      <button
                        type="button"
                        onClick={() => setStaffFormAvatar('')}
                        className="text-xs font-bold text-red-500 hover:underline"
                      >
                        Remove
                      </button>
                    </>
                  )}
                </div>
              </div>

              {/* DETAILS GROUP */}
              <div>
                <span className="text-xs font-bold text-zinc-400 tracking-wider uppercase block px-1 mb-1.5">
                  DETAILS
                </span>
                <div className="bg-white rounded-2xl shadow-sm border border-zinc-200/60 overflow-hidden divide-y divide-zinc-100">
                  
                  <div className="p-3.5 flex items-center justify-between">
                    <label className="text-sm font-bold text-zinc-900 w-28">Full name</label>
                    <input
                      type="text"
                      required
                      placeholder="Required"
                      value={staffFormName}
                      onChange={e => setStaffFormName(e.target.value)}
                      className="flex-1 text-right text-sm text-zinc-900 placeholder-zinc-400 focus:outline-none"
                    />
                  </div>

                  <div className="p-3.5 flex items-center justify-between">
                    <label className="text-sm font-bold text-zinc-900 w-28">Phone</label>
                    <input
                      type="tel"
                      placeholder="07x xxx xxxx"
                      value={staffFormPhone}
                      onChange={e => setStaffFormPhone(e.target.value)}
                      className="flex-1 text-right text-sm text-zinc-900 placeholder-zinc-400 focus:outline-none"
                    />
                  </div>

                  <div className="p-3.5 flex items-center justify-between">
                    <label className="text-sm font-bold text-zinc-900 w-28">Email</label>
                    <input
                      type="email"
                      placeholder="For email sign-in"
                      value={staffFormEmail}
                      onChange={e => setStaffFormEmail(e.target.value)}
                      className="flex-1 text-right text-sm text-zinc-900 placeholder-zinc-400 focus:outline-none"
                    />
                  </div>

                </div>
              </div>

              {/* ACCESS GROUP */}
              <div>
                <span className="text-xs font-bold text-zinc-400 tracking-wider uppercase block px-1 mb-1.5">
                  ACCESS
                </span>
                <div className="bg-white rounded-2xl shadow-sm border border-zinc-200/60 overflow-hidden divide-y divide-zinc-100">
                  
                  {/* Role Switch: ONLY ADMINS can change roles; non-admins see a locked badge */}
                  <div className="p-3.5 flex items-center justify-between">
                    <div>
                      <label className="text-sm font-bold text-zinc-900 block">Role</label>
                      {!isAdmin && (
                        <span className="text-[11px] text-zinc-400">Only Admin can change roles</span>
                      )}
                    </div>
                    {isAdmin ? (
                      <div className="bg-[#e2e5eb] p-0.5 rounded-lg flex items-center w-36">
                        <button
                          type="button"
                          disabled={editingStaff?.id === 'staff-1' || Boolean(editingStaff?.name.toLowerCase().includes('didula'))}
                          onClick={() => setStaffFormRole('Stylist')}
                          className={`flex-1 py-1 rounded-md text-xs font-bold text-center transition-all ${
                            staffFormRole === 'Stylist' ? 'bg-white text-zinc-900 shadow-sm' : 'text-zinc-600'
                          } ${(editingStaff?.id === 'staff-1' || Boolean(editingStaff?.name.toLowerCase().includes('didula'))) ? 'opacity-40 cursor-not-allowed' : ''}`}
                        >
                          Stylist
                        </button>
                        <button
                          type="button"
                          onClick={() => setStaffFormRole('Admin')}
                          className={`flex-1 py-1 rounded-md text-xs font-bold text-center transition-all ${
                            staffFormRole === 'Admin' ? 'bg-white text-zinc-900 shadow-sm' : 'text-zinc-600'
                          }`}
                        >
                          Admin
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-1.5 px-3 py-1 bg-zinc-100 rounded-lg border border-zinc-200">
                        <Lock className="w-3.5 h-3.5 text-zinc-400" />
                        <span className="text-xs font-bold text-zinc-700">{staffFormRole}</span>
                      </div>
                    )}
                  </div>

                  {/* PIN */}
                  <div className="p-3.5 space-y-1">
                    <div className="flex items-center justify-between">
                      <div>
                        <label className="text-sm font-bold text-zinc-900 block">Sign-in PIN</label>
                        <span className="text-[11px] text-zinc-500">Quick 4-digit code for salon devices</span>
                      </div>
                      <div className="flex items-center gap-1.5 bg-zinc-50 px-2.5 py-1 rounded-xl border border-zinc-200">
                        <input
                          type={showStaffPin ? 'text' : 'password'}
                          maxLength={4}
                          placeholder="4 digits"
                          value={staffFormPin}
                          onChange={e => setStaffFormPin(e.target.value.replace(/\D/g, ''))}
                          className="w-16 text-center text-sm font-bold text-zinc-900 placeholder-zinc-400 font-mono tracking-widest focus:outline-none bg-transparent"
                        />
                        <button
                          type="button"
                          onClick={() => setShowStaffPin(!showStaffPin)}
                          className="p-1 text-zinc-400 hover:text-zinc-600 transition-colors"
                          title={showStaffPin ? 'Hide PIN' : 'Show PIN'}
                        >
                          {showStaffPin ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Account Password & Security */}
                  <div className="p-3.5 space-y-2.5 bg-zinc-50/80 rounded-2xl mx-1 my-1 border border-zinc-200/80">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <KeyRound className="w-4 h-4 text-[#0d6efd]" />
                        <span className="text-xs font-bold text-zinc-900 uppercase tracking-wider">Account Password</span>
                      </div>
                      <span className="text-[10px] bg-blue-100 text-blue-800 font-bold px-2 py-0.5 rounded-full">Email Login</span>
                    </div>

                    <p className="text-xs text-zinc-600 leading-relaxed">
                      For sign-in with email <strong>{staffFormEmail.trim() || 'didula@saloonaquiness.lk'}</strong>. Send a password reset link to your email or save a new password directly below.
                    </p>

                    <div className="space-y-2 pt-1">
                      <button
                        type="button"
                        disabled={resetEmailLoading}
                        onClick={() => handleSendPasswordReset(staffFormEmail.trim() || 'didula@saloonaquiness.lk')}
                        className="w-full py-2.5 px-3 bg-white border border-zinc-300 hover:border-zinc-400 text-zinc-800 font-bold text-xs rounded-xl shadow-sm flex items-center justify-center gap-2 transition-all active:scale-[0.99] disabled:opacity-50"
                      >
                        <Mail className="w-4 h-4 text-[#0d6efd]" />
                        <span>
                          {resetEmailLoading ? 'Sending link...' : resetEmailSent ? '✓ Reset Link Sent to Email!' : 'Send Password Reset Link to Email'}
                        </span>
                      </button>

                      {/* Direct update input */}
                      <div className="pt-2 border-t border-zinc-200 space-y-2">
                        <div className="flex items-center gap-1.5">
                          <input
                            type={showDirectPassword ? 'text' : 'password'}
                            placeholder="Type new password (min 6 chars)"
                            value={newDirectPassword}
                            onChange={e => setNewDirectPassword(e.target.value)}
                            className="flex-1 bg-white border border-zinc-300 rounded-xl px-3 py-2 text-xs text-zinc-900 placeholder-zinc-400 focus:outline-none focus:ring-1 focus:ring-[#0d6efd]"
                          />
                          <button
                            type="button"
                            onClick={() => setShowDirectPassword(!showDirectPassword)}
                            className="p-2 text-zinc-500 hover:text-zinc-700 bg-white border border-zinc-300 rounded-xl"
                            title={showDirectPassword ? 'Hide password' : 'Show password'}
                          >
                            {showDirectPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                          </button>
                        </div>
                        {newDirectPassword.length > 0 && (
                          <button
                            type="button"
                            disabled={directPasswordLoading || newDirectPassword.length < 6}
                            onClick={handleUpdateDirectPassword}
                            className="w-full py-2 bg-[#0d6efd] text-white font-bold text-xs rounded-xl hover:bg-blue-600 transition-colors disabled:opacity-50 flex items-center justify-center gap-1.5 shadow-sm"
                          >
                            <Check className="w-4 h-4" />
                            <span>{directPasswordLoading ? 'Updating Password...' : 'Save New Password Now'}</span>
                          </button>
                        )}
                        {directPasswordStatus && (
                          <p className="text-[11px] text-emerald-600 font-bold text-center">
                            {directPasswordStatus}
                          </p>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Services offered */}
                  <div className="p-3.5 flex items-center justify-between">
                    <label className="text-sm font-bold text-zinc-900">Services offered</label>
                    <div className="flex items-center gap-1 text-zinc-500 text-sm">
                      <span>All services</span>
                      <ChevronRight className="w-4 h-4 text-zinc-400" />
                    </div>
                  </div>

                  {/* Active Toggle */}
                  <div className="p-3.5 flex items-center justify-between">
                    <label className="text-sm font-bold text-zinc-900">Active</label>
                    <button
                      type="button"
                      onClick={() => setStaffFormActive(!staffFormActive)}
                      className={`relative w-12 h-7 rounded-full transition-colors ${
                        staffFormActive ? 'bg-[#198754]' : 'bg-zinc-300'
                      }`}
                    >
                      <span 
                        className={`block w-6 h-6 rounded-full bg-white shadow-md transform transition-transform ${
                          staffFormActive ? 'translate-x-[22px]' : 'translate-x-0.5'
                        }`}
                      />
                    </button>
                  </div>

                </div>
              </div>

              {/* Delete Button (only for admin deleting non-admin staff) */}
              {isAdmin && editingStaff && !(
                staffFormRole === 'Admin' ||
                editingStaff.id === 'staff-1' ||
                Boolean(editingStaff.role?.toLowerCase().includes('admin')) ||
                Boolean(editingStaff.role?.toLowerCase().includes('founder')) ||
                Boolean(editingStaff.name?.toLowerCase().includes('didula'))
              ) && (
                <div className="pt-2">
                  <button
                    type="button"
                    onClick={() => handleDeleteStaff(editingStaff.id)}
                    className="w-full py-3 bg-red-50 text-red-600 rounded-2xl font-bold text-sm hover:bg-red-100 transition-colors"
                  >
                    Delete staff member
                  </button>
                </div>
              )}

            </form>

          </div>
        </div>
      )}

      {/* ----------------- MODAL: NEW / EDIT SERVICE (Mockup: media_1792221587302_749386f3.png) ----------------- */}
      {showServiceModal && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 animate-fadeIn">
          <div className="bg-[#f0f2f6] w-full max-w-md rounded-t-3xl sm:rounded-3xl shadow-2xl flex flex-col max-h-[92vh] overflow-y-auto">
            
            {/* Modal Header */}
            <div className="flex items-center justify-between px-4 py-3.5 bg-white border-b border-zinc-200/80 sticky top-0 z-10">
              <button
                type="button"
                onClick={() => setShowServiceModal(false)}
                className="text-[#0d6efd] font-semibold text-base hover:underline"
              >
                Cancel
              </button>
              <h3 className="font-bold text-base text-zinc-900">
                {editingService ? 'Edit service' : 'New service'}
              </h3>
              <button
                type="button"
                onClick={handleSaveService}
                className="text-[#0d6efd] font-bold text-base hover:underline"
              >
                Save
              </button>
            </div>

            <form onSubmit={handleSaveService} className="p-4 space-y-5" style={{ paddingBottom: 'max(env(safe-area-inset-bottom, 0px), 24px)' }}>
              
              {/* DETAILS GROUP */}
              <div>
                <span className="text-xs font-bold text-zinc-400 tracking-wider uppercase block px-1 mb-1.5">
                  DETAILS
                </span>
                <div className="bg-white rounded-2xl shadow-sm border border-zinc-200/60 overflow-hidden divide-y divide-zinc-100">
                  
                  <div className="p-3.5 flex items-center justify-between">
                    <label className="text-sm font-bold text-zinc-900 w-28">Name</label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. Only Hair Cut"
                      value={serviceFormName}
                      onChange={e => setServiceFormName(e.target.value)}
                      className="flex-1 text-right text-sm text-zinc-900 placeholder-zinc-400 focus:outline-none"
                    />
                  </div>

                  <div className="p-3.5 flex items-center justify-between">
                    <label className="text-sm font-bold text-zinc-900 w-28">Category</label>
                    <div className="flex items-center gap-1">
                      <select
                        value={serviceFormCategory}
                        onChange={e => setServiceFormCategory(e.target.value as ServiceCategory)}
                        className="bg-transparent text-right text-sm text-zinc-900 font-semibold focus:outline-none cursor-pointer"
                      >
                        <option value="Hair">Hair</option>
                        <option value="Beard & Shave">Beard &amp; Shave</option>
                        <option value="Facials & Skin">Facials &amp; Skin</option>
                        <option value="Spa & Treatments">Spa &amp; Treatments</option>
                        <option value="VIP Packages">VIP Packages</option>
                      </select>
                      <ChevronRight className="w-4 h-4 text-zinc-400 pointer-events-none" />
                    </div>
                  </div>

                  <div className="p-3.5 flex items-center justify-between gap-3">
                    <div>
                      <label className="text-sm font-bold text-zinc-900 block">Price varies (Call Didula)</label>
                      <span className="text-[11px] text-zinc-500">Show phone number instead of fixed price</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setServiceFormCallForPrice(!serviceFormCallForPrice)}
                      className={`relative w-12 h-7 rounded-full transition-colors shrink-0 ${
                        serviceFormCallForPrice ? 'bg-[#0d6efd]' : 'bg-zinc-300'
                      }`}
                    >
                      <span 
                        className={`block w-6 h-6 rounded-full bg-white shadow-md transform transition-transform ${
                          serviceFormCallForPrice ? 'translate-x-[22px]' : 'translate-x-0.5'
                        }`}
                      />
                    </button>
                  </div>

                  {!serviceFormCallForPrice ? (
                    <div className="p-3.5 flex items-center justify-between">
                      <label className="text-sm font-bold text-zinc-900 w-28">Price (Rs.)</label>
                      <input
                        type="number"
                        required={!serviceFormCallForPrice}
                        placeholder="0"
                        value={serviceFormPrice}
                        onChange={e => setServiceFormPrice(e.target.value)}
                        className="flex-1 text-right text-sm font-bold text-zinc-900 placeholder-zinc-400 focus:outline-none"
                      />
                    </div>
                  ) : (
                    <div className="px-3.5 py-2.5 bg-blue-50/70 text-xs text-blue-800 font-medium">
                      When a client selects this service, it will display <strong>070 133 3485</strong> to call Didula for exact pricing.
                    </div>
                  )}

                  <div className="p-3.5 flex items-center justify-between">
                    <label className="text-sm font-bold text-zinc-900 w-28">Duration</label>
                    <div className="flex items-center gap-1">
                      <select
                        value={serviceFormDuration}
                        onChange={e => setServiceFormDuration(e.target.value)}
                        className="bg-transparent text-right text-sm text-zinc-900 font-semibold focus:outline-none cursor-pointer"
                      >
                        <option value="15">15 min</option>
                        <option value="20">20 min</option>
                        <option value="30">30 min</option>
                        <option value="45">45 min</option>
                        <option value="60">60 min (1 hr)</option>
                        <option value="75">75 min (1 hr 15m)</option>
                        <option value="90">90 min (1.5 hr)</option>
                        <option value="120">120 min (2 hr)</option>
                      </select>
                      <ChevronRight className="w-4 h-4 text-zinc-400 pointer-events-none" />
                    </div>
                  </div>

                  <div className="p-3.5 flex items-center justify-between">
                    <label className="text-sm font-bold text-zinc-900 w-28">Description</label>
                    <input
                      type="text"
                      placeholder="Optional"
                      value={serviceFormDescription}
                      onChange={e => setServiceFormDescription(e.target.value)}
                      className="flex-1 text-right text-sm text-zinc-900 placeholder-zinc-400 focus:outline-none"
                    />
                  </div>

                </div>
              </div>

              {/* AVAILABILITY GROUP */}
              <div>
                <span className="text-xs font-bold text-zinc-400 tracking-wider uppercase block px-1 mb-1.5">
                  AVAILABILITY
                </span>
                <div className="bg-white rounded-2xl shadow-sm border border-zinc-200/60 overflow-hidden divide-y divide-zinc-100">
                  
                  <div className="p-3.5 flex items-center justify-between">
                    <label className="text-sm font-bold text-zinc-900">Offered by</label>
                    <div className="flex items-center gap-1 text-zinc-500 text-sm">
                      <span>All staff</span>
                      <ChevronRight className="w-4 h-4 text-zinc-400" />
                    </div>
                  </div>

                  <div className="p-3.5 flex items-center justify-between">
                    <label className="text-sm font-bold text-zinc-900">Show in client booking</label>
                    <button
                      type="button"
                      onClick={() => setServiceFormActive(!serviceFormActive)}
                      className={`relative w-12 h-7 rounded-full transition-colors ${
                        serviceFormActive ? 'bg-[#198754]' : 'bg-zinc-300'
                      }`}
                    >
                      <span 
                        className={`block w-6 h-6 rounded-full bg-white shadow-md transform transition-transform ${
                          serviceFormActive ? 'translate-x-[22px]' : 'translate-x-0.5'
                        }`}
                      />
                    </button>
                  </div>

                  <div className="p-3.5 flex items-center justify-between gap-3">
                    <div>
                      <label className="text-sm font-bold text-zinc-900 block">Feature as Today&apos;s Offer</label>
                      <span className="text-[11px] text-zinc-500">Highlight on client Home page</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setServiceFormIsTodayOffer(!serviceFormIsTodayOffer)}
                      className={`relative w-12 h-7 rounded-full transition-colors shrink-0 ${
                        serviceFormIsTodayOffer ? 'bg-amber-500' : 'bg-zinc-300'
                      }`}
                    >
                      <span 
                        className={`block w-6 h-6 rounded-full bg-white shadow-md transform transition-transform ${
                          serviceFormIsTodayOffer ? 'translate-x-[22px]' : 'translate-x-0.5'
                        }`}
                      />
                    </button>
                  </div>

                  {serviceFormIsTodayOffer && !serviceFormCallForPrice && (
                    <div className="p-3.5 flex items-center justify-between gap-2">
                      <div>
                        <label className="text-sm font-bold text-zinc-900 block">Old Price (Optional)</label>
                        <span className="text-[11px] text-zinc-500">Crossed-out regular price</span>
                      </div>
                      <input
                        type="number"
                        placeholder="e.g. 1500"
                        value={serviceFormOriginalPrice}
                        onChange={e => setServiceFormOriginalPrice(e.target.value)}
                        className="w-28 text-right text-sm text-zinc-900 placeholder-zinc-400 focus:outline-none"
                      />
                    </div>
                  )}

                </div>
              </div>

              {/* Delete Button (if editing) */}
              {editingService && (
                <div className="pt-2">
                  <button
                    type="button"
                    onClick={() => handleDeleteService(editingService.id)}
                    className="w-full py-3 bg-red-50 text-red-600 rounded-2xl font-bold text-sm hover:bg-red-100 transition-colors"
                  >
                    Delete service
                  </button>
                </div>
              )}

            </form>

          </div>
        </div>
      )}

      {/* ----------------- MODAL: WALK-IN / NEW DIRECT JOB (FOR VILLAGERS & QUICK JOBS) ----------------- */}
      {showWalkInModal && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 animate-fadeIn">
          <div className="bg-[#f0f2f6] w-full max-w-md max-h-[92vh] sm:max-h-[85vh] rounded-t-3xl sm:rounded-3xl shadow-2xl flex flex-col overflow-hidden animate-slideUp">
            
            {/* Header */}
            <div className="sticky top-0 z-10 bg-white/95 backdrop-blur-md px-4 py-3.5 border-b border-zinc-200/80 flex items-center justify-between shrink-0">
              <button
                type="button"
                onClick={() => setShowWalkInModal(false)}
                className="text-zinc-600 font-bold text-sm hover:text-zinc-900"
              >
                Cancel
              </button>
              <h3 className="font-extrabold text-base text-zinc-900">
                Walk-in / Direct Job
              </h3>
              <button
                type="submit"
                form="walk-in-form"
                disabled={isSavingWalkIn}
                className="text-[#0d6efd] font-bold text-sm hover:text-blue-700 disabled:opacity-50"
              >
                {isSavingWalkIn ? 'Saving...' : 'Record'}
              </button>
            </div>

            {/* Scrollable Form Body */}
            <form
              id="walk-in-form"
              onSubmit={handleSaveWalkInJob}
              className="p-4 overflow-y-auto space-y-4 flex-1 text-left"
            >
              {/* Quick Info Box */}
              <div className="bg-blue-50 border border-blue-200/80 rounded-2xl p-3 flex items-start gap-2.5">
                <Sparkles className="w-4 h-4 text-[#0d6efd] shrink-0 mt-0.5" />
                <p className="text-xs text-blue-900 leading-relaxed">
                  For villagers or direct walk-ins who didn't book online. Name and phone are optional!
                </p>
              </div>

              {/* SECTION: CLIENT INFO */}
              <div>
                <span className="text-xs font-bold text-zinc-400 tracking-wider uppercase block px-1 mb-1.5">
                  CUSTOMER DETAILS (OPTIONAL)
                </span>
                <div className="bg-white rounded-2xl shadow-sm border border-zinc-200/60 overflow-hidden divide-y divide-zinc-100">
                  
                  {/* Name Input */}
                  <div className="p-3.5 flex items-center justify-between gap-2">
                    <label className="text-sm font-bold text-zinc-900 w-28 shrink-0">Name</label>
                    <input
                      type="text"
                      placeholder="e.g. Kamal (or leave blank)"
                      value={walkInCustomerName}
                      onChange={e => setWalkInCustomerName(e.target.value)}
                      className="flex-1 text-right text-sm text-zinc-900 placeholder-zinc-400 focus:outline-none"
                    />
                  </div>

                  {/* Preset chips */}
                  <div className="px-3 py-2 bg-zinc-50 flex items-center gap-1.5 overflow-x-auto">
                    <span className="text-[11px] text-zinc-400 font-medium shrink-0">Presets:</span>
                    {['Walk-in Client', 'Villager', 'Regular Guest'].map(preset => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setWalkInCustomerName(preset)}
                        className={`text-[11px] px-2 py-0.5 rounded-lg border transition-colors shrink-0 font-medium ${
                          walkInCustomerName === preset
                            ? 'bg-blue-100 border-blue-300 text-blue-800 font-bold'
                            : 'bg-white border-zinc-200 text-zinc-600 hover:bg-zinc-100'
                        }`}
                      >
                        {preset}
                      </button>
                    ))}
                  </div>

                  {/* Phone Input */}
                  <div className="p-3.5 flex items-center justify-between gap-2">
                    <label className="text-sm font-bold text-zinc-900 w-28 shrink-0">Phone</label>
                    <input
                      type="tel"
                      placeholder="Optional (or leave blank)"
                      value={walkInCustomerPhone}
                      onChange={e => setWalkInCustomerPhone(e.target.value)}
                      className="flex-1 text-right text-sm text-zinc-900 placeholder-zinc-400 focus:outline-none"
                    />
                  </div>

                </div>
              </div>

              {/* SECTION: SERVICE & PRICING */}
              <div>
                <span className="text-xs font-bold text-zinc-400 tracking-wider uppercase block px-1 mb-1.5">
                  SERVICE & CHARGES
                </span>
                <div className="bg-white rounded-2xl shadow-sm border border-zinc-200/60 overflow-hidden divide-y divide-zinc-100">
                  
                  {/* Service Dropdown */}
                  <div className="p-3.5 flex items-center justify-between gap-2">
                    <label className="text-sm font-bold text-zinc-900 w-28 shrink-0">Service</label>
                    <select
                      value={walkInServiceId}
                      onChange={e => handleWalkInServiceChange(e.target.value)}
                      className="flex-1 text-right text-sm text-zinc-900 font-semibold focus:outline-none bg-transparent cursor-pointer max-w-[200px] truncate"
                    >
                      {activeWalkInServices.map(s => (
                        <option key={s.id} value={s.id}>
                          {s.name} ({s.callForPrice ? 'Price varies' : `Rs. ${s.price}`})
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Custom / Editable Price */}
                  <div className="p-3.5 flex items-center justify-between gap-2">
                    <div>
                      <label className="text-sm font-bold text-zinc-900 block">Price Charged (Rs.)</label>
                      <span className="text-[11px] text-zinc-400">Can adjust for discounts/extras</span>
                    </div>
                    <div className="flex items-center gap-1">
                      <span className="text-xs font-bold text-zinc-500">Rs.</span>
                      <input
                        type="number"
                        required
                        value={walkInPrice}
                        onChange={e => setWalkInPrice(e.target.value)}
                        className="w-24 text-right text-base font-extrabold text-zinc-900 focus:outline-none bg-zinc-50 border border-zinc-200 px-2 py-1 rounded-lg"
                      />
                    </div>
                  </div>

                  {/* Stylist Dropdown */}
                  <div className="p-3.5 flex items-center justify-between gap-2">
                    <label className="text-sm font-bold text-zinc-900 w-28 shrink-0">Stylist / Barber</label>
                    <select
                      value={walkInStaffId}
                      onChange={e => setWalkInStaffId(e.target.value)}
                      className="flex-1 text-right text-sm text-zinc-900 font-semibold focus:outline-none bg-transparent cursor-pointer max-w-[200px] truncate"
                    >
                      {staff.map(st => (
                        <option key={st.id} value={st.id}>
                          {st.name} {st.id === activeUser.id ? '(You)' : ''}
                        </option>
                      ))}
                    </select>
                  </div>

                </div>
              </div>

              {/* SECTION: JOB STATUS */}
              <div>
                <span className="text-xs font-bold text-zinc-400 tracking-wider uppercase block px-1 mb-1.5">
                  JOB STATUS
                </span>
                <div className="bg-white rounded-2xl p-3 shadow-sm border border-zinc-200/60 space-y-2">
                  <div className="grid grid-cols-3 gap-1.5 p-1 bg-[#e2e5eb] rounded-xl text-xs font-bold">
                    <button
                      type="button"
                      onClick={() => setWalkInStatus('completed')}
                      className={`py-2 px-1 rounded-lg transition-all ${
                        walkInStatus === 'completed'
                          ? 'bg-emerald-600 text-white shadow-sm'
                          : 'text-zinc-700 hover:text-zinc-900'
                      }`}
                    >
                      ✓ Done & Paid
                    </button>
                    <button
                      type="button"
                      onClick={() => setWalkInStatus('in_progress')}
                      className={`py-2 px-1 rounded-lg transition-all ${
                        walkInStatus === 'in_progress'
                          ? 'bg-purple-600 text-white shadow-sm'
                          : 'text-zinc-700 hover:text-zinc-900'
                      }`}
                    >
                      In Chair
                    </button>
                    <button
                      type="button"
                      onClick={() => setWalkInStatus('pending')}
                      className={`py-2 px-1 rounded-lg transition-all ${
                        walkInStatus === 'pending'
                          ? 'bg-amber-600 text-white shadow-sm'
                          : 'text-zinc-700 hover:text-zinc-900'
                      }`}
                    >
                      In Queue
                    </button>
                  </div>
                  <p className="text-[11px] text-zinc-500 text-center">
                    {walkInStatus === 'completed' && 'Immediately counts into today\'s revenue & marks job finished.'}
                    {walkInStatus === 'in_progress' && 'Marks the stylist busy in chair right now.'}
                    {walkInStatus === 'pending' && 'Adds villager to the live waiting queue.'}
                  </p>
                </div>
              </div>

              {/* Notes Input */}
              <div className="bg-white rounded-2xl p-3 shadow-sm border border-zinc-200/60">
                <label className="text-xs font-bold text-zinc-400 tracking-wider uppercase block mb-1">
                  NOTES (OPTIONAL)
                </label>
                <input
                  type="text"
                  placeholder="e.g. Haircut + beard trim, paid cash"
                  value={walkInNotes}
                  onChange={e => setWalkInNotes(e.target.value)}
                  className="w-full text-xs text-zinc-900 placeholder-zinc-400 focus:outline-none"
                />
              </div>

              {/* Big Action Submit Button */}
              <div className="pt-2">
                <button
                  type="submit"
                  disabled={isSavingWalkIn}
                  className="w-full py-3.5 bg-[#0d6efd] hover:bg-blue-600 text-white rounded-2xl font-extrabold text-sm shadow-md active:scale-[0.99] transition-all flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  <Check className="w-4 h-4 stroke-[2.5]" />
                  <span>
                    {isSavingWalkIn 
                      ? 'Recording Job...' 
                      : walkInStatus === 'completed'
                        ? `Record Completed Job (Rs. ${Number(walkInPrice || 0).toLocaleString()})`
                        : `Add to Queue (Rs. ${Number(walkInPrice || 0).toLocaleString()})`
                    }
                  </span>
                </button>
              </div>

            </form>

          </div>
        </div>
      )}

      {/* ----------------- ACTION SHEET: APPOINTMENT MORE OPTIONS ----------------- */}
      {actionAppointment && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 animate-fadeIn">
          <div className="bg-white w-full max-w-sm rounded-t-3xl sm:rounded-3xl shadow-2xl p-4 space-y-3">
            <div className="text-center pb-2 border-b border-zinc-100">
              <h4 className="font-bold text-base text-zinc-900">{actionAppointment.customerName}</h4>
              <p className="text-xs text-zinc-500">{actionAppointment.serviceName} · {actionAppointment.timeSlot}</p>
            </div>

            <div className="space-y-2">
              <a
                href={`tel:${actionAppointment.customerPhone}`}
                className="w-full py-3 px-4 rounded-xl bg-blue-50 text-[#0d6efd] font-bold text-sm flex items-center justify-center gap-2"
              >
                <Phone className="w-4 h-4" /> Call {actionAppointment.customerPhone}
              </a>

              {actionAppointment.status !== 'completed' && (
                <button
                  type="button"
                  onClick={() => {
                    handleUpdateStatus(actionAppointment.id, 'completed');
                    setActionAppointment(null);
                  }}
                  className="w-full py-3 px-4 rounded-xl bg-emerald-50 text-emerald-700 font-bold text-sm flex items-center justify-center gap-2"
                >
                  <Check className="w-4 h-4" /> Mark as Completed
                </button>
              )}

              {isAdmin && actionAppointment.status !== 'completed' && (
              <button
                type="button"
                onClick={() => handleDeleteAppointment(actionAppointment.id)}
                className="w-full py-3 px-4 rounded-xl bg-red-50 text-red-600 font-bold text-sm flex items-center justify-center gap-2"
              >
                <Trash2 className="w-4 h-4" /> Remove appointment
              </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => setActionAppointment(null)}
              className="w-full py-3 bg-zinc-100 text-zinc-700 font-bold text-sm rounded-xl mt-2"
            >
              Close
            </button>
          </div>
        </div>
      )}

      {/* ----------------- ACTION SHEET: TOP PROFILE MENU ----------------- */}
      {showProfileMenu && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 animate-fadeIn">
          <div className="bg-white w-full max-w-sm rounded-t-3xl sm:rounded-3xl shadow-2xl p-5 space-y-4" style={{ paddingBottom: 'max(env(safe-area-inset-bottom, 0px), 24px)' }}>
            <div className="flex items-center gap-3 pb-3 border-b border-zinc-100">
              <div className="w-12 h-12 rounded-full bg-[#0d6efd] text-white font-extrabold text-xl flex items-center justify-center shadow-md overflow-hidden ring-1 ring-zinc-200/80">
                {activeUser.avatar ? (
                  <img
                    src={activeUser.avatar}
                    alt={activeUser.name}
                    className="w-full h-full object-cover"
                    onError={(e) => {
                      (e.currentTarget as HTMLElement).style.display = 'none';
                    }}
                  />
                ) : null}
                <span className={activeUser.avatar ? 'sr-only' : 'block'}>
                  {activeUser.name.charAt(0)}
                </span>
              </div>
              <div className="min-w-0 flex-1">
                <h4 className="font-bold text-base text-zinc-900 truncate">{activeUser.name}</h4>
                <p className="text-xs text-zinc-500 truncate">{activeUser.title || activeUser.role} · {activeUser.email}</p>
              </div>
            </div>

            <div className="space-y-2">
              <button
                type="button"
                onClick={() => {
                  setShowProfileMenu(false);
                  const me = staff.find(s => s.id === activeUser.id || s.name.toLowerCase() === activeUser.name.toLowerCase()) ||
                             staff.find(s => s.id === currentUser.id || s.name.toLowerCase() === currentUser.name.toLowerCase());
                  if (me) openEditStaffModal(me);
                }}
                className="w-full py-3 px-4 rounded-xl bg-blue-50 hover:bg-blue-100 text-[#0d6efd] font-bold text-sm flex items-center gap-3 text-left transition-colors"
              >
                <Camera className="w-4 h-4" /> Edit Profile & Photo
              </button>

              {onExitToClientWebsite && (
                <button
                  type="button"
                  onClick={() => {
                    setShowProfileMenu(false);
                    onExitToClientWebsite();
                  }}
                  className="w-full py-3 px-4 rounded-xl bg-zinc-100 hover:bg-zinc-200 text-zinc-800 font-bold text-sm flex items-center gap-3 text-left transition-colors"
                >
                  <Globe className="w-4 h-4 text-[#0d6efd]" /> Client Booking Website
                </button>
              )}

              {onLockPortal && (
                <button
                  type="button"
                  onClick={() => {
                    setShowProfileMenu(false);
                    onLockPortal();
                  }}
                  className="w-full py-3 px-4 rounded-xl bg-zinc-100 hover:bg-zinc-200 text-zinc-800 font-bold text-sm flex items-center gap-3 text-left transition-colors"
                >
                  <Lock className="w-4 h-4 text-zinc-600" /> Lock Portal (Require PIN)
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  confirmAction({
                    title: 'Sign Out',
                    message: 'Are you sure you want to sign out of the staff portal?',
                    confirmText: 'Sign Out',
                    variant: 'danger',
                    onConfirm: () => {
                      setShowProfileMenu(false);
                      localStorage.removeItem('aquiness_staff_auth');
                      if (onLockPortal) onLockPortal();
                    }
                  });
                }}
                className="w-full py-3 px-4 rounded-xl bg-red-50 hover:bg-red-100 text-red-600 font-bold text-sm flex items-center gap-3 text-left transition-colors"
              >
                <LogOut className="w-4 h-4" /> Sign Out
              </button>
            </div>

            <button
              type="button"
              onClick={() => setShowProfileMenu(false)}
              className="w-full py-3 bg-zinc-100 text-zinc-700 font-bold text-sm rounded-xl mt-1"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* ----------------- CLIENT DETAIL MODAL ----------------- */}
      {selectedClientDetail && (
        <div 
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-200"
          onClick={() => setSelectedClientDetail(null)}
        >
          <div 
            className="bg-white rounded-3xl w-full max-w-md max-h-[88vh] overflow-hidden shadow-2xl flex flex-col border border-zinc-200 animate-in zoom-in-95 duration-200"
            onClick={e => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="p-4 border-b border-zinc-100 flex items-center justify-between bg-zinc-50/50">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-12 h-12 rounded-full bg-[#0d6efd] text-white font-black text-lg flex items-center justify-center shrink-0 shadow-sm">
                  {selectedClientDetail.name.charAt(0).toUpperCase()}
                </div>
                <div className="min-w-0">
                  <h3 className="font-extrabold text-base text-zinc-900 leading-tight truncate">
                    {selectedClientDetail.name}
                  </h3>
                  <p className="text-xs text-zinc-500 mt-0.5 truncate">
                    {selectedClientDetail.phone || 'Walk-in (No Phone Number)'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedClientDetail(null)}
                className="w-8 h-8 rounded-full bg-zinc-200/70 hover:bg-zinc-200 text-zinc-600 flex items-center justify-center transition-colors shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Modal Body: Stats & Booking History */}
            <div className="p-4 overflow-y-auto space-y-4">
              {/* Quick Actions (Call & WhatsApp) */}
              {selectedClientDetail.phone && selectedClientDetail.phone !== 'N/A' && (
                <div className="grid grid-cols-2 gap-2">
                  <a
                    href={`tel:${selectedClientDetail.phone}`}
                    className="py-2.5 px-3 bg-[#0d6efd] hover:bg-[#0b5ed7] text-white font-bold text-xs rounded-xl flex items-center justify-center gap-2 shadow-xs transition-colors"
                  >
                    <Phone className="w-3.5 h-3.5" />
                    <span>Call Client</span>
                  </a>
                  <a
                    href={`https://wa.me/${selectedClientDetail.phone.replace(/\D/g, '')}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="py-2.5 px-3 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl flex items-center justify-center gap-2 shadow-xs transition-colors"
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    <span>WhatsApp</span>
                  </a>
                </div>
              )}

              {/* Lifetime Stats */}
              <div className="grid grid-cols-2 gap-2.5">
                <div className="bg-zinc-50 p-3 rounded-2xl border border-zinc-100 text-center">
                  <span className="text-[11px] font-semibold text-zinc-500 uppercase tracking-wider block">Total Visits</span>
                  <span className="text-xl font-black text-zinc-900 mt-0.5 block">
                    {selectedClientDetail.totalVisits}
                  </span>
                </div>
                <div className="bg-zinc-50 p-3 rounded-2xl border border-zinc-100 text-center">
                  <span className="text-[11px] font-semibold text-zinc-500 uppercase tracking-wider block">Total Spent</span>
                  <span className="text-xl font-black text-zinc-900 mt-0.5 block">
                    Rs. {selectedClientDetail.totalSpend.toLocaleString()}
                  </span>
                </div>
              </div>

              {/* Booking History */}
              <div>
                <span className="text-xs font-bold text-zinc-400 tracking-wider uppercase block mb-2 px-0.5">
                  BOOKING HISTORY ({selectedClientDetail.history.length})
                </span>
                <div className="space-y-2 max-h-[38vh] overflow-y-auto pr-1">
                  {selectedClientDetail.history
                    .slice()
                    .sort((a, b) => (b.date + b.timeSlot).localeCompare(a.date + a.timeSlot))
                    .map(apt => (
                      <div
                        key={apt.id}
                        className="bg-white p-3 rounded-xl border border-zinc-200/70 shadow-xs flex items-center justify-between gap-3"
                      >
                        <div>
                          <div className="flex items-center gap-1.5">
                            <span className="font-bold text-xs text-zinc-900">{apt.serviceName}</span>
                            {apt.isWalkIn && (
                              <span className="px-1.5 py-0.2 rounded text-[9px] font-bold bg-amber-100 text-amber-800">
                                Walk-in
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-zinc-500 mt-0.5">
                            {formatSriLankaDateStr(apt.date)} · {apt.timeSlot} · {apt.staffName.split(' ')[0]}
                          </p>
                        </div>
                        <div className="text-right shrink-0">
                          <span className="font-bold text-xs text-zinc-900 block">
                            Rs. {apt.servicePrice.toLocaleString()}
                          </span>
                          <span className={`text-[9px] font-bold uppercase px-1.5 py-0.5 rounded-full inline-block mt-0.5 ${
                            apt.status === 'completed'
                              ? 'bg-emerald-50 text-emerald-700'
                              : apt.status === 'in_progress'
                                ? 'bg-purple-50 text-purple-700'
                                : apt.status === 'confirmed'
                                  ? 'bg-blue-50 text-blue-700'
                                  : 'bg-zinc-100 text-zinc-600'
                          }`}>
                            {apt.status === 'in_progress' ? 'In Chair' : apt.status}
                          </span>
                        </div>
                      </div>
                    ))}
                </div>
              </div>
            </div>

            {/* Modal Footer */}
            <div className="p-3 border-t border-zinc-100 bg-zinc-50 text-center">
              <button
                type="button"
                onClick={() => setSelectedClientDetail(null)}
                className="w-full py-2.5 bg-zinc-200 hover:bg-zinc-300 text-zinc-800 font-bold text-xs rounded-xl transition-colors"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ----------------- MODERN IN-APP CONFIRM & ALERT MODAL ----------------- */}
      {customDialog && customDialog.isOpen && (
        <div 
          className="fixed inset-0 z-[100] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 animate-fadeIn"
          onClick={closeCustomDialog}
        >
          <div 
            className="bg-white w-full max-w-sm rounded-[28px] shadow-2xl border border-zinc-100 p-6 text-center transform transition-all animate-scaleUp overflow-hidden"
            onClick={e => e.stopPropagation()}
          >
            {/* Top Icon */}
            <div className="flex items-center justify-center mb-4">
              {customDialog.variant === 'danger' && (
                <div className="w-14 h-14 rounded-2xl bg-red-50 text-red-600 flex items-center justify-center ring-8 ring-red-50/60">
                  <Trash2 className="w-7 h-7 stroke-[2.2]" />
                </div>
              )}
              {customDialog.variant === 'warning' && (
                <div className="w-14 h-14 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center ring-8 ring-amber-50/60">
                  <AlertTriangle className="w-7 h-7 stroke-[2.2]" />
                </div>
              )}
              {customDialog.variant === 'info' && (
                <div className="w-14 h-14 rounded-2xl bg-blue-50 text-[#0d6efd] flex items-center justify-center ring-8 ring-blue-50/60">
                  <AlertCircle className="w-7 h-7 stroke-[2.2]" />
                </div>
              )}
            </div>

            {/* Title */}
            <h3 className="text-lg font-extrabold text-zinc-900 tracking-tight leading-snug">
              {customDialog.title}
            </h3>

            {/* Message */}
            <p className="text-sm text-zinc-500 mt-2 leading-relaxed px-2">
              {customDialog.message}
            </p>

            {/* Action Buttons */}
            <div className="mt-6 space-y-2.5">
              {customDialog.type === 'confirm' ? (
                <>
                  <button
                    type="button"
                    onClick={customDialog.onConfirm}
                    className={`w-full py-3.5 px-4 rounded-2xl font-bold text-sm shadow-md active:scale-[0.98] transition-all ${
                      customDialog.variant === 'danger'
                        ? 'bg-red-600 hover:bg-red-700 text-white shadow-red-500/20'
                        : 'bg-[#0d6efd] hover:bg-blue-600 text-white shadow-blue-500/20'
                    }`}
                  >
                    {customDialog.confirmText || 'Confirm'}
                  </button>
                  <button
                    type="button"
                    onClick={customDialog.onCancel}
                    className="w-full py-3 px-4 rounded-2xl bg-zinc-100 hover:bg-zinc-200 text-zinc-700 font-bold text-sm active:scale-[0.98] transition-all"
                  >
                    {customDialog.cancelText || 'Cancel'}
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={customDialog.onConfirm}
                  className="w-full py-3.5 px-4 rounded-2xl bg-zinc-900 hover:bg-zinc-800 text-white font-bold text-sm shadow-md active:scale-[0.98] transition-all"
                >
                  {customDialog.confirmText || 'OK'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ----------------- MODAL: INSTALL DEDICATED STAFF APP ----------------- */}
      {showInstallGuide && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="bg-white rounded-3xl w-full max-w-sm overflow-hidden shadow-2xl p-6 text-zinc-900 border border-zinc-100">
            <div className="flex justify-between items-center pb-3 border-b border-zinc-100">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-full bg-blue-50 text-[#0d6efd] flex items-center justify-center">
                  <Smartphone className="w-4 h-4" />
                </div>
                <h3 className="font-extrabold text-base text-zinc-900">Install Staff Shortcut</h3>
              </div>
              <button 
                type="button" 
                onClick={() => setShowInstallGuide(false)}
                className="w-8 h-8 rounded-full bg-zinc-100 text-zinc-500 hover:text-zinc-800 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* App Preview Card */}
            <div className="mt-4 p-3.5 rounded-2xl bg-zinc-950 text-white flex items-center gap-3.5 shadow-md">
              <img 
                src="/apple-touch-icon-v3.png" 
                alt="Aquiness Staff" 
                className="w-12 h-12 rounded-2xl shadow-sm border border-zinc-800"
              />
              <div className="flex-1 min-w-0">
                <span className="font-bold text-sm block tracking-tight text-white">Aquiness Staff</span>
                <span className="text-xs text-amber-400 font-mono block truncate">saloon-aquiness.web.app/staff</span>
              </div>
              <span className="text-[10px] uppercase font-bold tracking-wider px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/30">
                Staff PWA
              </span>
            </div>

            {/* Step-by-Step Guide */}
            <div className="mt-4 space-y-3 text-xs text-zinc-600">
              <div className="flex items-start gap-3 p-2.5 rounded-xl bg-zinc-50 border border-zinc-100">
                <div className="w-6 h-6 rounded-lg bg-blue-100 text-[#0d6efd] font-bold text-xs flex items-center justify-center flex-shrink-0 mt-0.5">
                  1
                </div>
                <div>
                  <span className="font-bold text-zinc-900 block text-xs">Tap the Safari Share Button</span>
                  Tap the <Share className="w-3.5 h-3.5 inline mx-1 text-blue-600" /> icon at the bottom of your Safari screen.
                </div>
              </div>

              <div className="flex items-start gap-3 p-2.5 rounded-xl bg-zinc-50 border border-zinc-100">
                <div className="w-6 h-6 rounded-lg bg-blue-100 text-[#0d6efd] font-bold text-xs flex items-center justify-center flex-shrink-0 mt-0.5">
                  2
                </div>
                <div>
                  <span className="font-bold text-zinc-900 block text-xs">Choose &quot;Add to Home Screen&quot;</span>
                  Scroll down the share sheet and tap <strong>Add to Home Screen</strong>.
                </div>
              </div>

              <div className="flex items-start gap-3 p-2.5 rounded-xl bg-zinc-50 border border-zinc-100">
                <div className="w-6 h-6 rounded-lg bg-blue-100 text-[#0d6efd] font-bold text-xs flex items-center justify-center flex-shrink-0 mt-0.5">
                  3
                </div>
                <div>
                  <span className="font-bold text-zinc-900 block text-xs">Direct Staff Access</span>
                  The shortcut will name itself <strong>&quot;Aquiness Staff&quot;</strong> and link directly to <strong>/staff</strong>, opening straight to your Queue &amp; Portal!
                </div>
              </div>
            </div>

            {/* Action Button */}
            <div className="mt-5 space-y-2">
              {typeof window !== 'undefined' && !window.location.pathname.includes('/staff') && (
                <button
                  type="button"
                  onClick={() => {
                    window.location.href = '/staff';
                  }}
                  className="w-full py-3 px-4 rounded-xl bg-[#0d6efd] hover:bg-blue-600 text-white font-bold text-xs flex items-center justify-center gap-2 shadow-sm transition-colors"
                >
                  Switch URL to /staff now
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowInstallGuide(false)}
                className="w-full py-3 px-4 rounded-xl bg-zinc-100 hover:bg-zinc-200 text-zinc-800 font-bold text-xs transition-colors"
              >
                Got it
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
};

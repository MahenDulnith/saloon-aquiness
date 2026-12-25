import { SalonService, StaffMember, Appointment, AppointmentStatus } from '../types';
import { INITIAL_SERVICES, INITIAL_STAFF, INITIAL_APPOINTMENTS } from '../data/mockData';

const STORAGE_KEYS = {
  SERVICES: 'didula_services_v1',
  STAFF: 'didula_staff_v1',
  APPOINTMENTS: 'didula_appointments_v1',
};

// Helpers for safe storage access
function getItem<T>(key: string, fallback: T): T {
  try {
    const data = localStorage.getItem(key);
    if (!data) return fallback;
    return JSON.parse(data) as T;
  } catch (e) {
    console.warn(`Error reading localStorage for key ${key}:`, e);
    return fallback;
  }
}

function setItem<T>(key: string, value: T): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    window.dispatchEvent(new Event('didula_storage_update'));
  } catch (e) {
    console.error(`Error saving localStorage for key ${key}:`, e);
  }
}

const LEGACY_DEMO_SERVICE_NAMES = [
  'Executive Precision Haircut & Styling',
  'Fade Craft & Razor Edge Finish',
  'Royal Beard Sculpt & Hot Towel Treatment',
  'Traditional Straight Razor Clean Shave',
  'Deep Cleansing Gold & Charcoal Facial',
  'Express Glow Vitamin C Face Therapy',
  'Ayurvedic Herbal Head & Shoulder Massage',
  'Intensive Keratin & Smooth Protein Treatment',
  'The Gentleman Signature VIP Package',
  'Groom & Best Man Wedding Day Package'
];

export const StorageService = {
  // Services
  getServices(): SalonService[] {
    const list = getItem<SalonService[]>(STORAGE_KEYS.SERVICES, []);
    const cleaned = (list || []).filter(s => !LEGACY_DEMO_SERVICE_NAMES.includes(s.name));
    if (cleaned.length === 0) {
      setItem(STORAGE_KEYS.SERVICES, INITIAL_SERVICES);
      return INITIAL_SERVICES;
    }
    if (cleaned.length !== (list || []).length) {
      setItem(STORAGE_KEYS.SERVICES, cleaned);
    }
    return cleaned;
  },

  setServices(list: SalonService[]): void {
    const cleaned = (list || []).filter(s => !LEGACY_DEMO_SERVICE_NAMES.includes(s.name));
    setItem(STORAGE_KEYS.SERVICES, cleaned.length > 0 ? cleaned : INITIAL_SERVICES);
  },

  addOrUpdateService(service: SalonService): SalonService[] {
    const current = this.getServices();
    const idx = current.findIndex(s => s.id === service.id);
    let updated: SalonService[];
    if (idx >= 0) {
      updated = [...current];
      updated[idx] = service;
    } else {
      updated = [service, ...current];
    }
    setItem(STORAGE_KEYS.SERVICES, updated);
    return updated;
  },

  toggleServiceActive(serviceId: string): SalonService[] {
    const current = this.getServices();
    const updated = current.map(s => 
      s.id === serviceId ? { ...s, active: s.active === false ? true : false } : s
    );
    setItem(STORAGE_KEYS.SERVICES, updated);
    return updated;
  },

  deleteService(serviceId: string): SalonService[] {
    const current = this.getServices();
    const updated = current.filter(s => s.id !== serviceId);
    setItem(STORAGE_KEYS.SERVICES, updated);
    return updated;
  },

  // Staff
  getStaff(): StaffMember[] {
    const list = getItem<StaffMember[]>(STORAGE_KEYS.STAFF, []);
    // Automatically purge legacy demo/mock staff from old device storage
    const cleaned = (list || []).filter(st => {
      const isLegacyMock = ['staff-2', 'staff-3', 'staff-4'].includes(st.id) && 
        (st.name.includes('Kaveen') || st.name.includes('Malith') || st.name.includes('Nuwan'));
      return !isLegacyMock;
    }).map(st => ({
      ...st,
      avatar: st.avatar && !st.avatar.includes('unsplash.com') ? st.avatar : ''
    }));

    if (cleaned.length === 0) {
      setItem(STORAGE_KEYS.STAFF, INITIAL_STAFF);
      return INITIAL_STAFF;
    }
    if (cleaned.length !== (list || []).length) {
      setItem(STORAGE_KEYS.STAFF, cleaned);
    }
    return cleaned;
  },

  setStaff(list: StaffMember[]): void {
    const cleaned = (list || []).filter(st => {
      const isLegacyMock = ['staff-2', 'staff-3', 'staff-4'].includes(st.id) && 
        (st.name.includes('Kaveen') || st.name.includes('Malith') || st.name.includes('Nuwan'));
      return !isLegacyMock;
    }).map(st => ({
      ...st,
      avatar: st.avatar && !st.avatar.includes('unsplash.com') ? st.avatar : ''
    }));
    setItem(STORAGE_KEYS.STAFF, cleaned.length > 0 ? cleaned : INITIAL_STAFF);
  },

  addOrUpdateStaff(staffMember: StaffMember): StaffMember[] {
    const current = this.getStaff();
    const idx = current.findIndex(s => s.id === staffMember.id);
    let updated: StaffMember[];
    if (idx >= 0) {
      updated = [...current];
      updated[idx] = staffMember;
    } else {
      updated = [...current, staffMember];
    }
    setItem(STORAGE_KEYS.STAFF, updated);
    return updated;
  },

  deleteStaff(staffId: string): StaffMember[] {
    const current = this.getStaff();
    const updated = current.filter(s => s.id !== staffId);
    setItem(STORAGE_KEYS.STAFF, updated);
    return updated;
  },

  toggleStaffAvailability(staffId: string): StaffMember[] {
    const current = this.getStaff();
    const updated = current.map(st => 
      st.id === staffId ? { ...st, available: !st.available } : st
    );
    setItem(STORAGE_KEYS.STAFF, updated);
    return updated;
  },

  // Appointments
  getAppointments(): Appointment[] {
    const list = getItem<Appointment[]>(STORAGE_KEYS.APPOINTMENTS, []);
    // Filter out any mock/demo appointments from legacy storage
    const cleaned = (list || []).filter(a => !['apt-101', 'apt-102', 'apt-103'].includes(a.id) && !a.deleted);
    if (cleaned.length !== (list || []).length) {
      setItem(STORAGE_KEYS.APPOINTMENTS, cleaned);
    }
    return cleaned;
  },

  setAppointments(list: Appointment[]): void {
    const cleaned = (list || []).filter(a => !['apt-101', 'apt-102', 'apt-103'].includes(a.id) && !a.deleted);
    setItem(STORAGE_KEYS.APPOINTMENTS, cleaned);
  },

  createAppointment(aptData: Omit<Appointment, 'id' | 'createdAt' | 'status'> & { status?: AppointmentStatus }): Appointment {
    const current = this.getAppointments();
    const newApt: Appointment = {
      ...aptData,
      id: `apt-${Date.now().toString(36)}-${Math.random().toString(36).substring(2, 6)}`,
      status: aptData.status || 'pending',
      createdAt: new Date().toISOString()
    };
    const updated = [newApt, ...current];
    setItem(STORAGE_KEYS.APPOINTMENTS, updated);
    return newApt;
  },

  updateAppointmentStatus(id: string, newStatus: AppointmentStatus): Appointment[] {
    return this.patchAppointment(id, { status: newStatus });
  },

  patchAppointment(id: string, patch: Partial<Appointment>): Appointment[] {
    const current = this.getAppointments();
    const updated = current.map(a => a.id === id ? { ...a, ...patch } : a);
    setItem(STORAGE_KEYS.APPOINTMENTS, updated);
    return updated;
  },

  deleteAppointment(id: string): Appointment[] {
    const current = this.getAppointments();
    const updated = current.filter(a => a.id !== id);
    setItem(STORAGE_KEYS.APPOINTMENTS, updated);
    return updated;
  },

  resetDemoData(): void {
    setItem(STORAGE_KEYS.SERVICES, INITIAL_SERVICES);
    setItem(STORAGE_KEYS.STAFF, INITIAL_STAFF);
    setItem(STORAGE_KEYS.APPOINTMENTS, []);
  }
};

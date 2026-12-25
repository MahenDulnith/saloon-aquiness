import { SalonService, StaffMember, Appointment } from '../types';

export const INITIAL_SERVICES: SalonService[] = [
  {
    id: 'srv-haircut',
    name: 'Only Hair Cut',
    category: 'Hair',
    price: 600,
    durationMinutes: 30,
    description: '',
    popular: true,
    active: true,
    sortOrder: 1
  },
  {
    id: 'srv-school-cut',
    name: 'School Cut',
    category: 'Hair',
    price: 400,
    durationMinutes: 30,
    description: '',
    active: true,
    sortOrder: 2
  },
  {
    id: 'srv-beard',
    name: 'Beard',
    category: 'Beard & Shave',
    price: 500,
    durationMinutes: 30,
    description: '',
    active: true,
    sortOrder: 3
  },
  {
    id: 'srv-1',
    name: 'Hair and beard cut',
    category: 'Hair',
    price: 1000,
    durationMinutes: 60,
    description: '',
    popular: true,
    active: true,
    sortOrder: 4
  },
  {
    id: 'srv-hair-setting-normal',
    name: 'Hair Settings Normal',
    category: 'Hair',
    price: 700,
    durationMinutes: 30,
    description: '',
    active: true,
    sortOrder: 5
  },
  {
    id: 'srv-special-hair-setting',
    name: 'Special Hair Setting',
    category: 'Hair',
    price: 1500,
    durationMinutes: 60,
    description: '',
    active: true,
    sortOrder: 6
  },
  {
    id: 'srv-2',
    name: 'Hair Color',
    category: 'Hair',
    price: 0,
    durationMinutes: 60,
    description: 'Price varies depending on hair color shade. Call Didula for pricing.',
    callForPrice: true,
    active: true,
    sortOrder: 7
  },
  {
    id: 'srv-head-massage',
    name: 'Head Massage Only',
    category: 'Spa & Treatments',
    price: 300,
    durationMinutes: 15,
    description: '',
    active: true,
    sortOrder: 8
  },
  {
    id: 'srv-head-shoulders',
    name: 'Head and Shoulders',
    category: 'Spa & Treatments',
    price: 400,
    durationMinutes: 20,
    description: '',
    active: true,
    sortOrder: 9
  },
  {
    id: 'srv-full-combo',
    name: 'Hair, Beard Cut & Head and Shoulders Massage',
    category: 'VIP Packages',
    price: 1300,
    durationMinutes: 75,
    description: '',
    popular: true,
    isTodayOffer: true,
    active: true,
    sortOrder: 10
  },
  {
    id: 'srv-10',
    name: 'Cleanup',
    category: 'Facials & Skin',
    price: 1500,
    durationMinutes: 30,
    description: 'Clear Skin.',
    active: true,
    sortOrder: 11
  },
  {
    id: 'srv-normal-facial',
    name: 'Normal Facial',
    category: 'Facials & Skin',
    price: 2500,
    durationMinutes: 45,
    description: '',
    active: true,
    sortOrder: 12
  },
  {
    id: 'srv-galvanic-facial',
    name: 'Galvanic Facial',
    category: 'Facials & Skin',
    price: 4000,
    durationMinutes: 90,
    description: '',
    active: true,
    sortOrder: 13
  },
  {
    id: 'srv-gold-facial',
    name: 'Gold Facial',
    category: 'Facials & Skin',
    price: 5000,
    durationMinutes: 60,
    description: '',
    active: true,
    sortOrder: 14
  }
];

export const INITIAL_STAFF: StaffMember[] = [
  {
    id: 'staff-1',
    name: 'Didula Randeni',
    role: 'Founder & Master Stylist',
    specialty: 'Signature Scissor Work & VIP Grooming',
    rating: 5.0,
    reviewsCount: 1,
    avatar: '',
    email: 'didula@saloonaquiness.lk',
    pin: '1018',
    available: true,
    workingDays: [1, 2, 3, 4, 5, 6],
    servicesOffered: ['all']
  }
];

export const TIME_SLOTS = [
  '09:00 AM', '09:45 AM', '10:30 AM', '11:15 AM',
  '12:00 PM', '01:30 PM', '02:15 PM', '03:00 PM',
  '03:45 PM', '04:30 PM', '05:15 PM', '06:00 PM',
  '06:45 PM', '07:30 PM'
];

export const INITIAL_APPOINTMENTS: Appointment[] = [];


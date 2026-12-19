/**
 * ColdLink - Central Data Store & LocalStorage Persistence
 * Follows the project ER Diagram:
 * USER, FACILITY, AVAILABILITY, BOOKING, PAYMENT, TRUCK
 */

(function (window) {
  'use strict';

  const STORAGE_KEYS = {
    INITIALIZED: 'coldlink_db_v1_init',
    USERS: 'coldlink_users',
    FACILITIES: 'coldlink_facilities',
    AVAILABILITY: 'coldlink_availability',
    BOOKINGS: 'coldlink_bookings',
    PAYMENTS: 'coldlink_payments',
    TRUCKS: 'coldlink_trucks',
    CURRENT_USER: 'coldlink_current_user',
    AUTH_TOKEN: 'coldlink_auth_token',
    API_URL: 'coldlink_api_url'
  };

  const SEED_DATA = {
    users: [
      // Farmers / FPOs (5+)
      { user_id: 'FARM01', name: 'Ramesh Kulkarni', phone: '9845123001', role: 'Farmer', district: 'Hubli', password: 'password123' },
      { user_id: 'FARM02', name: 'Basavaraj Patil', phone: '9845123002', role: 'Farmer', district: 'Dharwad', password: 'password123' },
      { user_id: 'FARM03', name: 'Lakshmi Devi FPO', phone: '9845123003', role: 'Farmer', district: 'Belgaum', password: 'password123' },
      { user_id: 'FARM04', name: 'Suresh Gowda', phone: '9845123004', role: 'Farmer', district: 'Gadag', password: 'password123' },
      { user_id: 'FARM05', name: 'Manjunath Desai', phone: '9845123005', role: 'Farmer', district: 'Bagalkot', password: 'password123' },

      // Cold Storage Owners (3)
      { user_id: 'OWN01', name: 'Anand Shetty', phone: '9900112201', role: 'Owner', district: 'Hubli', password: 'password123' },
      { user_id: 'OWN02', name: 'Prakash Angadi', phone: '9900112202', role: 'Owner', district: 'Belgaum', password: 'password123' },
      { user_id: 'OWN03', name: 'Kavita Rao', phone: '9900112203', role: 'Owner', district: 'Bengaluru', password: 'password123' },

      // Transporters (3+)
      { user_id: 'TRN01', name: 'VRL Reefer Logistics', phone: '9740011001', role: 'Transporter', district: 'Hubli', password: 'password123' },
      { user_id: 'TRN02', name: 'Kaveri Cold Haul', phone: '9740011002', role: 'Transporter', district: 'Belgaum', password: 'password123' },
      { user_id: 'TRN03', name: 'Nandi Agro Express', phone: '9740011003', role: 'Transporter', district: 'Bengaluru', password: 'password123' }
    ],

    facilities: [
      {
        facility_id: 'FAC-201',
        name: 'Sahyadri Agro Cold Hub',
        location: 'Hubli',
        latitude: '15.3647',
        longitude: '75.1240',
        capacity_tonnes: 1200,
        temperature_range: '0°C to 4°C',
        price_per_tonne: 140,
        supported_crops: ['Onion', 'Potato', 'Tomato', 'Grapes'],
        owner_id: 'OWN01'
      },
      {
        facility_id: 'FAC-202',
        name: 'Dharwad FreshVault Storage',
        location: 'Dharwad',
        latitude: '15.4589',
        longitude: '75.0078',
        capacity_tonnes: 850,
        temperature_range: '2°C to 8°C',
        price_per_tonne: 125,
        supported_crops: ['Mango', 'Onion', 'Tomato'],
        owner_id: 'OWN01'
      },
      {
        facility_id: 'FAC-203',
        name: 'Belgaum GreenFreeze Logistics',
        location: 'Belgaum',
        latitude: '15.8497',
        longitude: '74.4977',
        capacity_tonnes: 1500,
        temperature_range: '-2°C to 4°C',
        price_per_tonne: 150,
        supported_crops: ['Grapes', 'Potato', 'Onion', 'Mango'],
        owner_id: 'OWN02'
      },
      {
        facility_id: 'FAC-204',
        name: 'Gadag Kisan Cold Chain',
        location: 'Gadag',
        latitude: '15.4315',
        longitude: '75.6355',
        capacity_tonnes: 600,
        temperature_range: '4°C to 10°C',
        price_per_tonne: 110,
        supported_crops: ['Onion', 'Tomato', 'Mango'],
        owner_id: 'OWN02'
      },
      {
        facility_id: 'FAC-205',
        name: 'Bagalkot Grape & Agro Coolers',
        location: 'Bagalkot',
        latitude: '16.1691',
        longitude: '75.6615',
        capacity_tonnes: 950,
        temperature_range: '-1°C to 3°C',
        price_per_tonne: 135,
        supported_crops: ['Grapes', 'Onion', 'Potato'],
        owner_id: 'OWN03'
      },
      {
        facility_id: 'FAC-206',
        name: 'Bengaluru Metro Cold Terminal',
        location: 'Bengaluru',
        latitude: '12.9716',
        longitude: '77.5946',
        capacity_tonnes: 2200,
        temperature_range: '-4°C to 6°C',
        price_per_tonne: 175,
        supported_crops: ['Mango', 'Onion', 'Tomato', 'Potato', 'Grapes'],
        owner_id: 'OWN03'
      }
    ],

    availability: [
      {
        availability_id: 'AVL-301',
        facility_id: 'FAC-201',
        from_date: '2026-12-01',
        to_date: '2027-03-31',
        free_capacity_tonnes: 340
      },
      {
        availability_id: 'AVL-302',
        facility_id: 'FAC-202',
        from_date: '2026-12-01',
        to_date: '2027-02-28',
        free_capacity_tonnes: 210
      },
      {
        availability_id: 'AVL-303',
        facility_id: 'FAC-203',
        from_date: '2026-12-05',
        to_date: '2027-04-15',
        free_capacity_tonnes: 480
      },
      {
        availability_id: 'AVL-304',
        facility_id: 'FAC-204',
        from_date: '2026-12-01',
        to_date: '2027-03-15',
        free_capacity_tonnes: 190
      },
      {
        availability_id: 'AVL-305',
        facility_id: 'FAC-205',
        from_date: '2026-12-01',
        to_date: '2027-03-31',
        free_capacity_tonnes: 260
      },
      {
        availability_id: 'AVL-306',
        facility_id: 'FAC-206',
        from_date: '2026-12-01',
        to_date: '2027-05-30',
        free_capacity_tonnes: 620
      }
    ],

    trucks: [
      {
        truck_id: 'KA-25-TR-4410',
        transporter_id: 'TRN01',
        capacity_tonnes: 12,
        route_from: 'Hubli',
        route_to: 'Bengaluru',
        contact_number: '9740011001',
        is_available: true
      },
      {
        truck_id: 'KA-25-TR-4418',
        transporter_id: 'TRN01',
        capacity_tonnes: 8,
        route_from: 'Dharwad',
        route_to: 'Hubli',
        contact_number: '9740011001',
        is_available: true
      },
      {
        truck_id: 'KA-22-TR-8821',
        transporter_id: 'TRN02',
        capacity_tonnes: 16,
        route_from: 'Belgaum',
        route_to: 'Bengaluru',
        contact_number: '9740011002',
        is_available: true
      },
      {
        truck_id: 'KA-26-TR-1934',
        transporter_id: 'TRN02',
        capacity_tonnes: 10,
        route_from: 'Gadag',
        route_to: 'Hubli',
        contact_number: '9740011002',
        is_available: true
      },
      {
        truck_id: 'KA-01-TR-7740',
        transporter_id: 'TRN03',
        capacity_tonnes: 20,
        route_from: 'Bagalkot',
        route_to: 'Bengaluru',
        contact_number: '9740011003',
        is_available: true
      }
    ],

    bookings: [
      {
        booking_id: 'BKG-401',
        user_id: 'FARM01',
        availability_id: 'AVL-301',
        truck_id: 'KA-25-TR-4410',
        crop: 'Onion',
        quantity_tonnes: 15,
        start_date: '2026-12-05',
        end_date: '2026-12-15',
        status: 'Confirmed'
      },
      {
        booking_id: 'BKG-402',
        user_id: 'FARM01',
        availability_id: 'AVL-302',
        truck_id: null,
        crop: 'Mango',
        quantity_tonnes: 10,
        start_date: '2026-11-15',
        end_date: '2026-11-25',
        status: 'Completed'
      },
      {
        booking_id: 'BKG-403',
        user_id: 'FARM02',
        availability_id: 'AVL-301',
        truck_id: 'KA-25-TR-4418',
        crop: 'Potato',
        quantity_tonnes: 20,
        start_date: '2026-12-10',
        end_date: '2026-12-22',
        status: 'Requested'
      },
      {
        booking_id: 'BKG-404',
        user_id: 'FARM03',
        availability_id: 'AVL-303',
        truck_id: 'KA-22-TR-8821',
        crop: 'Grapes',
        quantity_tonnes: 12,
        start_date: '2026-11-10',
        end_date: '2026-11-18',
        status: 'Completed'
      }
    ],

    payments: [
      {
        payment_id: 'PAY-501',
        booking_id: 'BKG-402',
        bill_date: '2026-11-25',
        amount: 12500, // 10t * 10 days * 125
        payment_method: '',
        payment_status: 'Pending',
        payment_date: null
      },
      {
        payment_id: 'PAY-502',
        booking_id: 'BKG-404',
        bill_date: '2026-11-18',
        amount: 14400, // 12t * 8 days * 150
        payment_method: 'UPI',
        payment_status: 'Paid',
        payment_date: '2026-11-19'
      }
    ]
  };

  function initDB() {
    if (!localStorage.getItem(STORAGE_KEYS.INITIALIZED)) {
      localStorage.setItem(STORAGE_KEYS.USERS, JSON.stringify(SEED_DATA.users));
      localStorage.setItem(STORAGE_KEYS.FACILITIES, JSON.stringify(SEED_DATA.facilities));
      localStorage.setItem(STORAGE_KEYS.AVAILABILITY, JSON.stringify(SEED_DATA.availability));
      localStorage.setItem(STORAGE_KEYS.BOOKINGS, JSON.stringify(SEED_DATA.bookings));
      localStorage.setItem(STORAGE_KEYS.PAYMENTS, JSON.stringify(SEED_DATA.payments));
      localStorage.setItem(STORAGE_KEYS.TRUCKS, JSON.stringify(SEED_DATA.trucks));
      localStorage.setItem(STORAGE_KEYS.INITIALIZED, 'true');
    }
  }

  function readList(key) {
    initDB();
    try {
      return JSON.parse(localStorage.getItem(key)) || [];
    } catch (e) {
      return [];
    }
  }

  function writeList(key, data) {
    localStorage.setItem(key, JSON.stringify(data));
  }

  function generateId(prefix) {
    const rand = Math.floor(100 + Math.random() * 900);
    const ts = String(Date.now()).slice(-3);
    return `${prefix}-${ts}${rand}`;
  }

  initDB();

  window.ColdLinkDB = {
    KEYS: STORAGE_KEYS,

    resetDemoData: function () {
      localStorage.removeItem(STORAGE_KEYS.INITIALIZED);
      localStorage.removeItem(STORAGE_KEYS.CURRENT_USER);
      initDB();
    },

    generateId: generateId,

    // Users
    getUsers: () => readList(STORAGE_KEYS.USERS),
    saveUsers: (list) => writeList(STORAGE_KEYS.USERS, list),
    findUserById: (userId) => readList(STORAGE_KEYS.USERS).find(u => u.user_id.toUpperCase() === String(userId).toUpperCase()),

    // Session
    getCurrentUser: () => {
      try {
        return JSON.parse(localStorage.getItem(STORAGE_KEYS.CURRENT_USER));
      } catch (e) {
        return null;
      }
    },
    setCurrentUser: (user) => {
      if (user) {
        localStorage.setItem(STORAGE_KEYS.CURRENT_USER, JSON.stringify(user));
      } else {
        localStorage.removeItem(STORAGE_KEYS.CURRENT_USER);
        localStorage.removeItem(STORAGE_KEYS.AUTH_TOKEN);
      }
    },

    getAuthToken: () => localStorage.getItem(STORAGE_KEYS.AUTH_TOKEN) || '',
    setAuthToken: (token) => {
      if (token) {
        localStorage.setItem(STORAGE_KEYS.AUTH_TOKEN, token);
      } else {
        localStorage.removeItem(STORAGE_KEYS.AUTH_TOKEN);
      }
    },

    // Facilities
    getFacilities: () => readList(STORAGE_KEYS.FACILITIES),
    saveFacilities: (list) => writeList(STORAGE_KEYS.FACILITIES, list),
    getFacilityById: (id) => readList(STORAGE_KEYS.FACILITIES).find(f => f.facility_id === id),

    // Availability
    getAvailability: () => readList(STORAGE_KEYS.AVAILABILITY),
    saveAvailability: (list) => writeList(STORAGE_KEYS.AVAILABILITY, list),
    getAvailabilityById: (id) => readList(STORAGE_KEYS.AVAILABILITY).find(a => a.availability_id === id),

    // Bookings
    getBookings: () => readList(STORAGE_KEYS.BOOKINGS),
    saveBookings: (list) => writeList(STORAGE_KEYS.BOOKINGS, list),
    getBookingById: (id) => readList(STORAGE_KEYS.BOOKINGS).find(b => b.booking_id === id),

    // Payments
    getPayments: () => readList(STORAGE_KEYS.PAYMENTS),
    savePayments: (list) => writeList(STORAGE_KEYS.PAYMENTS, list),
    getPaymentByBookingId: (bookingId) => readList(STORAGE_KEYS.PAYMENTS).find(p => p.booking_id === bookingId),

    // Trucks
    getTrucks: () => readList(STORAGE_KEYS.TRUCKS),
    saveTrucks: (list) => writeList(STORAGE_KEYS.TRUCKS, list),
    getTruckById: (id) => readList(STORAGE_KEYS.TRUCKS).find(t => t.truck_id === id)
  };

  // ========================================================================
  // Backend API Client (Python + SQLite) with automatic localStorage fallback
  // ========================================================================
  const DEMO_OTP = '1234';
  let backendAvailablePromise = null;

  function getApiBase() {
    if (window.COLDLINK_API_BASE) return String(window.COLDLINK_API_BASE).replace(/\/+$/, '');
    const custom = localStorage.getItem(STORAGE_KEYS.API_URL);
    if (custom) return String(custom).replace(/\/+$/, '');
    return '';
  }

  async function isBackendAvailable() {
    if (backendAvailablePromise) return backendAvailablePromise;
    backendAvailablePromise = (async () => {
      const base = getApiBase();
      if (window.location.protocol === 'file:' && !base) return false;
      try {
        const res = await fetch(`${base}/api/health`, { method: 'GET', cache: 'no-store' });
        if (!res.ok) return false;
        const data = await res.json();
        return Boolean(data && data.ok);
      } catch (e) {
        return false;
      }
    })();
    return backendAvailablePromise;
  }

  async function apiRequest(method, path, body = null) {
    const base = getApiBase();
    const headers = {};
    const token = window.ColdLinkDB.getAuthToken();
    if (token) headers['Authorization'] = `Bearer ${token}`;
    if (body !== null) headers['Content-Type'] = 'application/json';

    const res = await fetch(`${base}${path}`, {
      method,
      headers,
      body: body !== null ? JSON.stringify(body) : undefined
    });

    let data = {};
    try {
      data = await res.json();
    } catch (e) {
      data = {};
    }

    if (!res.ok) {
      if (res.status === 401 && !path.startsWith('/api/auth/')) {
        window.ColdLinkDB.setCurrentUser(null);
        if (window.location.pathname.indexOf('login.html') === -1) {
          window.location.href = 'login.html';
        }
      }
      throw new Error(data.error || `Request failed (${res.status})`);
    }
    return data;
  }

  function daysBetweenLocal(startStr, endStr) {
    if (!startStr || !endStr) return 1;
    const diff = Math.round((new Date(endStr) - new Date(startStr)) / (1000 * 60 * 60 * 24));
    return diff > 0 ? diff : 1;
  }

  window.ColdLinkAPI = {
    isBackendAvailable,

    async resetDemoData() {
      window.ColdLinkDB.resetDemoData();
      if (await isBackendAvailable()) {
        await apiRequest('POST', '/api/demo/reset', {});
      }
    },

    async login({ identifier, password, otp }) {
      if (await isBackendAvailable()) {
        const data = await apiRequest('POST', '/api/auth/login', { identifier, password, otp });
        window.ColdLinkDB.setAuthToken(data.token);
        window.ColdLinkDB.setCurrentUser(data.user);
        return data.user;
      }

      if (otp !== DEMO_OTP) throw new Error(`Invalid OTP. Please enter demo OTP: ${DEMO_OTP}`);
      const users = window.ColdLinkDB.getUsers();
      const user = users.find(u =>
        (u.user_id.toUpperCase() === identifier.toUpperCase() || u.phone === identifier) &&
        u.password === password
      );
      if (!user) throw new Error('Invalid User ID / Phone or Password.');
      window.ColdLinkDB.setCurrentUser(user);
      return user;
    },

    async register(payload) {
      if (await isBackendAvailable()) {
        const data = await apiRequest('POST', '/api/auth/register', payload);
        window.ColdLinkDB.setAuthToken(data.token);
        window.ColdLinkDB.setCurrentUser(data.user);
        return data.user;
      }

      const user_id = String(payload.user_id || '').trim().toUpperCase();
      const name = String(payload.name || '').trim();
      const phone = String(payload.phone || '').trim();
      const { district, role, password, otp } = payload;
      if (!user_id || !name || !phone || !district || !role || !password) {
        throw new Error('Please fill in all required fields.');
      }
      if (otp !== DEMO_OTP) throw new Error(`Invalid OTP. Use Demo OTP: ${DEMO_OTP}`);
      const users = window.ColdLinkDB.getUsers();
      if (users.some(u => u.user_id.toUpperCase() === user_id)) {
        throw new Error(`User ID "${user_id}" is already registered.`);
      }
      if (users.some(u => u.phone === phone)) {
        throw new Error(`Phone number "${phone}" is already registered.`);
      }
      const newUser = { user_id, name, phone, district, role, password };
      users.push(newUser);
      window.ColdLinkDB.saveUsers(users);
      window.ColdLinkDB.setCurrentUser(newUser);
      return newUser;
    },

    async getPublicOverview() {
      if (await isBackendAvailable()) {
        return apiRequest('GET', '/api/public/overview');
      }
      const users = window.ColdLinkDB.getUsers();
      const transporters = {};
      users.filter(u => u.role === 'Transporter').forEach(u => {
        transporters[u.user_id] = { user_id: u.user_id, name: u.name, district: u.district };
      });
      return {
        facilities: window.ColdLinkDB.getFacilities(),
        availability: window.ColdLinkDB.getAvailability(),
        trucks: window.ColdLinkDB.getTrucks(),
        transporters
      };
    },

    async getMyBookings(userId) {
      if (await isBackendAvailable()) {
        const data = await apiRequest('GET', '/api/bookings/my');
        return data.bookings;
      }
      const bookings = window.ColdLinkDB.getBookings().filter(b => b.user_id === userId);
      const availabilities = window.ColdLinkDB.getAvailability();
      const facilities = window.ColdLinkDB.getFacilities();
      const payments = window.ColdLinkDB.getPayments();
      const trucks = window.ColdLinkDB.getTrucks();

      return bookings.map(b => {
        const slot = availabilities.find(a => a.availability_id === b.availability_id) || {};
        const facility = facilities.find(f => f.facility_id === slot.facility_id) || {};
        const payment = payments.find(p => p.booking_id === b.booking_id) || null;
        const truck = b.truck_id ? trucks.find(t => t.truck_id === b.truck_id) : null;
        return {
          ...b,
          facility_name: facility.name || b.facility_name || 'Unknown Facility',
          facility_location: facility.location || b.facility_location || '',
          price_per_tonne: facility.price_per_tonne || b.price_per_tonne || 0,
          payment_status: payment ? payment.payment_status : '—',
          payment_id: payment ? payment.payment_id : null,
          truck_info: truck ? `${truck.truck_id} (${truck.route_from} → ${truck.route_to})` : 'Self / None'
        };
      });
    },

    async createBooking(payload) {
      if (await isBackendAvailable()) {
        const data = await apiRequest('POST', '/api/bookings', payload);
        return data.booking;
      }
      const res = window.ColdLinkBooking.createBookingLocal(payload);
      if (!res.ok) throw new Error(res.error);
      return res.booking;
    },

    async getMyPayments(userId) {
      if (await isBackendAvailable()) {
        const data = await apiRequest('GET', '/api/payments/my');
        return data.bills;
      }
      const bookings = window.ColdLinkDB.getBookings().filter(b => b.user_id === userId);
      const bookingMap = Object.fromEntries(bookings.map(b => [b.booking_id, b]));
      const slots = window.ColdLinkDB.getAvailability();
      const facilities = window.ColdLinkDB.getFacilities();
      const payments = window.ColdLinkDB.getPayments().filter(p => bookingMap[p.booking_id]);

      return payments.map(p => {
        const b = bookingMap[p.booking_id];
        const slot = slots.find(s => s.availability_id === b.availability_id) || {};
        const facility = facilities.find(f => f.facility_id === slot.facility_id) || {};
        const days = daysBetweenLocal(b.start_date, b.end_date);
        const rate = Number(facility.price_per_tonne ?? b.price_per_tonne ?? 0);
        const qty = Number(b.quantity_tonnes || 0);
        return {
          ...p,
          facility_name: facility.name || b.facility_name || 'Cold Storage',
          qty,
          days,
          rate,
          amount: p.amount || (qty * days * rate)
        };
      });
    },

    async payBill(paymentId, paymentMethod) {
      if (await isBackendAvailable()) {
        const data = await apiRequest('POST', `/api/payments/${encodeURIComponent(paymentId)}/pay`, { payment_method: paymentMethod });
        return data.payment;
      }
      const payments = window.ColdLinkDB.getPayments();
      const idx = payments.findIndex(p => p.payment_id === paymentId);
      if (idx === -1) throw new Error('Payment bill not found.');
      payments[idx].payment_method = paymentMethod;
      payments[idx].payment_status = 'Paid';
      payments[idx].payment_date = new Date().toISOString().slice(0, 10);
      window.ColdLinkDB.savePayments(payments);
      return payments[idx];
    },

    async getOwnerDashboard(ownerId) {
      if (await isBackendAvailable()) {
        return apiRequest('GET', '/api/owner/dashboard');
      }
      const facilities = window.ColdLinkDB.getFacilities().filter(f => f.owner_id === ownerId);
      const facIds = new Set(facilities.map(f => f.facility_id));
      const availability = window.ColdLinkDB.getAvailability().filter(a => facIds.has(a.facility_id));
      const slotIds = new Set(availability.map(s => s.availability_id));
      const users = window.ColdLinkDB.getUsers();
      const userMap = Object.fromEntries(users.map(u => [u.user_id, u]));
      const bookings = window.ColdLinkDB.getBookings()
        .filter(b => slotIds.has(b.availability_id))
        .map(b => ({
          ...b,
          farmer_name: (userMap[b.user_id] && userMap[b.user_id].name) || b.user_id,
          farmer_phone: (userMap[b.user_id] && userMap[b.user_id].phone) || ''
        }));
      return { facilities, availability, bookings };
    },

    async saveFacility(facilityId, payload, ownerId) {
      if (await isBackendAvailable()) {
        if (facilityId) {
          const data = await apiRequest('PUT', `/api/facilities/${encodeURIComponent(facilityId)}`, payload);
          return data.facility;
        }
        const data = await apiRequest('POST', '/api/facilities', payload);
        return data.facility;
      }
      const list = window.ColdLinkDB.getFacilities();
      const record = {
        facility_id: facilityId || window.ColdLinkDB.generateId('FAC'),
        ...payload,
        owner_id: ownerId
      };
      if (facilityId) {
        const idx = list.findIndex(f => f.facility_id === facilityId);
        if (idx !== -1) list[idx] = record;
      } else {
        list.unshift(record);
      }
      window.ColdLinkDB.saveFacilities(list);
      return record;
    },

    async deleteFacility(facilityId) {
      if (await isBackendAvailable()) {
        return apiRequest('DELETE', `/api/facilities/${encodeURIComponent(facilityId)}`);
      }
      const slotIds = new Set(window.ColdLinkDB.getAvailability().filter(a => a.facility_id === facilityId).map(a => a.availability_id));
      const hasActiveBooking = window.ColdLinkDB.getBookings().some(b =>
        slotIds.has(b.availability_id) && (b.status === 'Requested' || b.status === 'Confirmed')
      );
      if (hasActiveBooking) throw new Error('Cannot delete facility while it has Requested or Confirmed bookings.');
      window.ColdLinkDB.saveFacilities(window.ColdLinkDB.getFacilities().filter(f => f.facility_id !== facilityId));
      window.ColdLinkDB.saveAvailability(window.ColdLinkDB.getAvailability().filter(a => a.facility_id !== facilityId));
      return { ok: true };
    },

    async addAvailability(payload) {
      if (await isBackendAvailable()) {
        const data = await apiRequest('POST', '/api/availability', payload);
        return data.slot;
      }
      const facility = window.ColdLinkDB.getFacilityById(payload.facility_id);
      if (!facility) throw new Error('Selected facility not found.');
      const freeCap = Number(payload.free_capacity_tonnes);
      if (!freeCap || freeCap <= 0) {
        throw new Error('Free capacity must be greater than 0 MT.');
      }
      if (freeCap > Number(facility.capacity_tonnes)) {
        throw new Error(`Free capacity (${freeCap} MT) cannot exceed facility capacity (${facility.capacity_tonnes} MT).`);
      }
      const slots = window.ColdLinkDB.getAvailability();
      const overlap = slots.find(s =>
        s.facility_id === payload.facility_id &&
        s.from_date <= payload.to_date &&
        s.to_date >= payload.from_date
      );
      if (overlap) {
        throw new Error(`Date range overlaps with existing slot ${overlap.availability_id} (${overlap.from_date} to ${overlap.to_date}).`);
      }
      const slot = { availability_id: window.ColdLinkDB.generateId('AVL'), ...payload };
      slots.unshift(slot);
      window.ColdLinkDB.saveAvailability(slots);
      return slot;
    },

    async deleteAvailability(slotId) {
      if (await isBackendAvailable()) {
        return apiRequest('DELETE', `/api/availability/${encodeURIComponent(slotId)}`);
      }
      const hasActiveBooking = window.ColdLinkDB.getBookings().some(b =>
        b.availability_id === slotId && (b.status === 'Requested' || b.status === 'Confirmed')
      );
      if (hasActiveBooking) throw new Error('Cannot remove slot while it has Requested or Confirmed bookings.');
      window.ColdLinkDB.saveAvailability(window.ColdLinkDB.getAvailability().filter(a => a.availability_id !== slotId));
      return { ok: true };
    },

    async bookingAction(bookingId, action) {
      if (await isBackendAvailable()) {
        return apiRequest('POST', `/api/bookings/${encodeURIComponent(bookingId)}/${action}`, {});
      }
      const bookings = window.ColdLinkDB.getBookings();
      const idx = bookings.findIndex(b => b.booking_id === bookingId);
      if (idx === -1) throw new Error('Booking not found.');
      const booking = bookings[idx];

      if (action === 'confirm') {
        const availabilities = window.ColdLinkDB.getAvailability();
        const slotIdx = availabilities.findIndex(a => a.availability_id === booking.availability_id);
        if (slotIdx !== -1) {
          const freeCap = Number(availabilities[slotIdx].free_capacity_tonnes);
          if (freeCap < Number(booking.quantity_tonnes)) {
            throw new Error(`Insufficient free capacity (${freeCap} MT left) to confirm this booking.`);
          }
          availabilities[slotIdx].free_capacity_tonnes = freeCap - Number(booking.quantity_tonnes);
          window.ColdLinkDB.saveAvailability(availabilities);
        }
        bookings[idx].status = 'Confirmed';
        window.ColdLinkDB.saveBookings(bookings);
        return { ok: true, status: 'Confirmed' };
      }

      if (action === 'decline') {
        bookings[idx].status = 'Declined';
        window.ColdLinkDB.saveBookings(bookings);
        return { ok: true, status: 'Declined' };
      }

      if (action === 'cancel') {
        if (booking.status !== 'Requested' && booking.status !== 'Confirmed') {
          throw new Error('Only Requested or Confirmed bookings can be cancelled.');
        }
        if (booking.status === 'Confirmed') {
          const availabilities = window.ColdLinkDB.getAvailability();
          const slotIdx = availabilities.findIndex(a => a.availability_id === booking.availability_id);
          if (slotIdx !== -1) {
            availabilities[slotIdx].free_capacity_tonnes =
              Number(availabilities[slotIdx].free_capacity_tonnes || 0) + Number(booking.quantity_tonnes || 0);
            window.ColdLinkDB.saveAvailability(availabilities);
          }
        }
        bookings[idx].status = 'Cancelled';
        window.ColdLinkDB.saveBookings(bookings);
        return { ok: true, status: 'Cancelled' };
      }

      booking.status = 'Completed';
      window.ColdLinkDB.saveBookings(bookings);
      const existingPay = window.ColdLinkDB.getPaymentByBookingId(bookingId);
      if (!existingPay) {
        const slot = window.ColdLinkDB.getAvailabilityById(booking.availability_id);
        const facility = slot ? window.ColdLinkDB.getFacilityById(slot.facility_id) : null;
        const days = daysBetweenLocal(booking.start_date, booking.end_date);
        const rate = facility ? Number(facility.price_per_tonne) : Number(booking.price_per_tonne || 120);
        const amount = Number(booking.quantity_tonnes) * days * rate;
        const payments = window.ColdLinkDB.getPayments();
        payments.unshift({
          payment_id: window.ColdLinkDB.generateId('PAY'),
          booking_id: bookingId,
          bill_date: new Date().toISOString().slice(0, 10),
          amount,
          payment_method: '',
          payment_status: 'Pending',
          payment_date: null
        });
        window.ColdLinkDB.savePayments(payments);
        return { ok: true, status: 'Completed', amount };
      }
      return { ok: true, status: 'Completed' };
    },

    async getTransporterTrucks(transporterId) {
      if (await isBackendAvailable()) {
        const data = await apiRequest('GET', '/api/transporter/trucks');
        return data.trucks;
      }
      return window.ColdLinkDB.getTrucks().filter(t => t.transporter_id === transporterId);
    },

    async getTransporterBookings(transporterId) {
      if (await isBackendAvailable()) {
        try {
          const data = await apiRequest('GET', '/api/transporter/bookings');
          return data.bookings || [];
        } catch (err) {
          return [];
        }
      }
      const myTrucks = window.ColdLinkDB.getTrucks().filter(t => t.transporter_id === transporterId);
      const truckMap = Object.fromEntries(myTrucks.map(t => [t.truck_id, t]));
      const slots = window.ColdLinkDB.getAvailability();
      const facilities = window.ColdLinkDB.getFacilities();
      const users = window.ColdLinkDB.getUsers();
      const userMap = Object.fromEntries(users.map(u => [u.user_id, u]));

      return window.ColdLinkDB.getBookings()
        .filter(b => b.truck_id && truckMap[b.truck_id])
        .map(b => {
          const truck = truckMap[b.truck_id];
          const slot = slots.find(s => s.availability_id === b.availability_id) || {};
          const facility = facilities.find(f => f.facility_id === slot.facility_id) || {};
          const farmer = userMap[b.user_id] || {};
          return {
            ...b,
            farmer_name: farmer.name || b.farmer_name || b.user_id,
            farmer_phone: farmer.phone || b.farmer_phone || '',
            facility_name: facility.name || b.facility_name || 'Cold Storage',
            facility_location: facility.location || b.facility_location || '',
            truck_route: `${truck.route_from} → ${truck.route_to}`
          };
        });
    },

    async saveTruck(editId, payload, transporterId) {
      if (await isBackendAvailable()) {
        if (editId) {
          const data = await apiRequest('PUT', `/api/trucks/${encodeURIComponent(editId)}`, payload);
          return data.truck;
        }
        const data = await apiRequest('POST', '/api/trucks', payload);
        return data.truck;
      }
      const list = window.ColdLinkDB.getTrucks();
      if (editId) {
        const idx = list.findIndex(t => t.truck_id === editId);
        if (idx !== -1) list[idx] = { ...list[idx], ...payload };
        window.ColdLinkDB.saveTrucks(list);
        return list[idx];
      }
      if (list.some(t => t.truck_id.toUpperCase() === payload.truck_id.toUpperCase())) {
        throw new Error(`Truck ID "${payload.truck_id}" already exists.`);
      }
      const created = { ...payload, transporter_id: transporterId, is_available: true };
      list.unshift(created);
      window.ColdLinkDB.saveTrucks(list);
      return created;
    },

    async toggleTruckAvailability(truckId) {
      if (await isBackendAvailable()) {
        const data = await apiRequest('PATCH', `/api/trucks/${encodeURIComponent(truckId)}/availability`, {});
        return data.truck;
      }
      const list = window.ColdLinkDB.getTrucks();
      const idx = list.findIndex(t => t.truck_id === truckId);
      if (idx === -1) throw new Error('Truck not found.');
      list[idx].is_available = list[idx].is_available === false;
      window.ColdLinkDB.saveTrucks(list);
      return list[idx];
    },

    async deleteTruck(truckId) {
      if (await isBackendAvailable()) {
        return apiRequest('DELETE', `/api/trucks/${encodeURIComponent(truckId)}`);
      }
      window.ColdLinkDB.saveTrucks(window.ColdLinkDB.getTrucks().filter(t => t.truck_id !== truckId));
      return { ok: true };
    }
  };
})(window);

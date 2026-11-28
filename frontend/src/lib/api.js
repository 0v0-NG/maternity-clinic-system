import axios from 'axios';

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000/api';

const api = axios.create({
  baseURL: API_URL,
  headers: { 'Content-Type': 'application/json' },
});

// Token storage follows API_CONTRACT.md Section 8:
// - access token: sessionStorage (SPA, in-memory lifetime)
// - refresh token: localStorage (secure client-side storage)
let isRefreshing = false;
let refreshSubscribers = [];

const onRefreshed = (token) => {
  refreshSubscribers.forEach((cb) => cb(token));
  refreshSubscribers = [];
};

const addRefreshSubscriber = (cb) => {
  refreshSubscribers.push(cb);
};

// Clear all auth storage and send the user to login
export const clearAuthStorage = () => {
  if (typeof window === 'undefined') return;
  sessionStorage.removeItem('token');
  sessionStorage.removeItem('refreshToken');
  sessionStorage.removeItem('user');
  localStorage.removeItem('token');
  localStorage.removeItem('refreshToken');
  localStorage.removeItem('user');
};

const logoutOnAuthFailure = () => {
  if (typeof window === 'undefined') return;
  clearAuthStorage();
  window.location.href = '/login';
};

// Attach Bearer token to every request
api.interceptors.request.use((config) => {
  if (typeof window !== 'undefined') {
    const sessionToken = sessionStorage.getItem('token');
    const localToken = localStorage.getItem('token');
    const token = (sessionToken && sessionToken !== 'undefined') ? sessionToken : ((localToken && localToken !== 'undefined') ? localToken : null);
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
  }
  return config;
});

// On 401: call refresh-token once, replay the request, otherwise log out.
api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const { config } = error;

    // Never run refresh-and-replay or redirect-to-login logic for auth endpoints
    // (login, register, verify-otp, resend-otp, refresh-token).
    // For those, reject the error directly to caller untouched.
    const url = config?.url || '';
    const isAuthEndpoint =
      url.includes('/auth/login') ||
      url.includes('/auth/register') ||
      url.includes('/auth/verify-otp') ||
      url.includes('/auth/resend-otp') ||
      url.includes('/auth/activate') ||
      url.includes('/auth/refresh-token') ||
      url.endsWith('/login') ||
      url.endsWith('/register') ||
      url.endsWith('/verify-otp') ||
      url.endsWith('/resend-otp') ||
      url.endsWith('/activate') ||
      url.endsWith('/refresh-token');

    if (isAuthEndpoint) {
      return Promise.reject(error);
    }

    if (error.response?.status === 401 && config && !config._retry) {
      if (isRefreshing) {
        return new Promise((resolve) => {
          addRefreshSubscriber((token) => {
            config.headers.Authorization = `Bearer ${token}`;
            resolve(api(config));
          });
        });
      }

      config._retry = true;
      isRefreshing = true;

      try {
        const refreshToken = localStorage.getItem('refreshToken');
        if (!refreshToken || refreshToken === 'undefined') {
          throw new Error('No refresh token available');
        }
        const { data } = await api.post('/auth/refresh-token', { refreshToken });
        const newToken = data?.data?.token;
        if (!newToken) {
          throw new Error('Failed to refresh token');
        }
        sessionStorage.setItem('token', newToken);
        localStorage.setItem('refreshToken', refreshToken);
        onRefreshed(newToken);
        config.headers.Authorization = `Bearer ${newToken}`;
        return api(config);
      } catch (refreshErr) {
        logoutOnAuthFailure();
        return Promise.reject(refreshErr);
      } finally {
        isRefreshing = false;
      }
    }

    return Promise.reject(error);
  }
);

// --- Auth ---
export const authAPI = {
  register: (data) => api.post('/auth/register', data),
  verifyOTP: (data) => api.post('/auth/verify-otp', data),
  resendOTP: (data) => api.post('/auth/resend-otp', data),
  login: (data) => api.post('/auth/login', data),
  activate: (data) => api.post('/auth/activate', data),
  refreshToken: (data) => api.post('/auth/refresh-token', data),
};

// --- Mother ---
export const motherAPI = {
  getProfile: () => api.get('/mothers/profile'),
  updateProfile: (data) => api.put('/mothers/profile', data),
  getPendingVerification: () => api.get('/mothers/pending-verification'),
  verify: (id, data = { id_checked: true }) => api.post(`/mothers/${id}/verify`, data),
  reject: (id, data) => api.post(`/mothers/${id}/reject`, data),
  issueActivationCode: (id) => api.post(`/mothers/${id}/activation-code`),
  getById: (id) => api.get(`/mothers/${id}`),
  search: (query) => api.get('/mothers/search', { params: { q: query } }),
  registerByStaff: (data) => api.post('/mothers', data),
};

// --- Baby ---
export const babyAPI = {
  list: () => api.get('/babies'),
  add: (data) => api.post('/babies', data),
  update: (id, data) => api.put(`/babies/${id}`, data),
  remove: (id) => api.delete(`/babies/${id}`),
};

// --- Clinics ---
export const clinicAPI = {
  list: () => api.get('/clinics'),
  get: (id) => api.get(`/clinics/${id}`),
  getSlots: (id, date) => api.get(`/clinics/${id}/slots?date=${date}`),
  update: (id, data) => api.put(`/clinics/${id}`, data),
};

// --- Clinic Info ---
export const clinicInfoAPI = {
  get: () => api.get('/clinic-info'),
};

// --- Appointments ---
export const appointmentAPI = {
  book: (data) => api.post('/appointments', data),
  list: (params) => api.get('/appointments', { params }),
  get: (id) => api.get(`/appointments/${id}`),
  reschedule: (id, data) => api.put(`/appointments/${id}/reschedule`, data),
  cancel: (id, data) => api.put(`/appointments/${id}/cancel`, data),
  checkIn: (id) => api.post(`/appointments/${id}/checkin`),
  updateStatus: (id, data) => api.put(`/appointments/${id}/status`, data),
  bookFollowUp: (data) => api.post('/appointments/follow-up', data),
};

// --- Queue ---
export const queueAPI = {
  getToday: (clinicId) => api.get(`/queue/today/${clinicId}`),
  getPosition: (appointmentId) => api.get(`/queue/position/${appointmentId}`),
};

// --- Visit Records (Midwife / Doctor only when enabled) ---
export const visitRecordAPI = {
  create: (data) => api.post('/visit-records', data),
  update: (id, data) => api.put(`/visit-records/${id}`, data),
  listByMother: (motherId) => api.get('/visit-records', { params: { mother_id: motherId } }),
  getByAppointment: (appointmentId) => api.get(`/visit-records/by-appointment/${appointmentId}`),
};

// --- Admin ---
export const adminAPI = {
  getAppointmentReport: (params) => api.get('/admin/reports/appointments', { params }),
  getNoShowReport: (params) => api.get('/admin/reports/no-shows', { params }),
  getClinicLoad: (params) => api.get('/admin/reports/clinic-load', { params }),
  getAuditLogs: (params) => api.get('/admin/audit-logs', { params }),
  generateSlots: (data) => api.post('/admin/slots/generate', data),
  blockDate: (data) => api.post('/admin/block-date', data),
  unblockDate: (clinicId, date) => api.delete(`/admin/block-date/${clinicId}/${date}`),
  cancelSession: (data) => api.post('/admin/cancel-session', data),
  listStaff: () => api.get('/admin/staff'),
  createStaff: (data) => api.post('/admin/staff', data),
  updateStaff: (id, data) => api.put(`/admin/staff/${id}`, data),
};

export default api;

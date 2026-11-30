// Date and time formatting utilities in Africa/Lagos timezone (UTC+1).

/**
 * Format a date string (e.g. '2026-11-22' or ISO string) to DD/MM/YYYY in Africa/Lagos.
 */
export function formatDate(dateStr) {
  if (!dateStr) return '';
  if (typeof dateStr === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    const [y, m, d] = dateStr.split('-');
    return `${d}/${m}/${y}`;
  }
  const date = new Date(dateStr);
  if (isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Lagos',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(date);
}

/**
 * Format a time string (e.g. '08:20:00' or ISO timestamp) to 12-hour format with AM/PM in Africa/Lagos.
 */
export function formatTime12(timeStr) {
  if (!timeStr) return '';
  if (typeof timeStr === 'string' && /^\d{1,2}:\d{2}(:\d{2})?$/.test(timeStr)) {
    const [hStr, mStr] = timeStr.split(':');
    let h = parseInt(hStr, 10);
    const m = mStr.padStart(2, '0');
    const ampm = h >= 12 ? 'PM' : 'AM';
    h = h % 12;
    h = h ? h : 12;
    return `${h}:${m} ${ampm}`;
  }
  const date = new Date(timeStr);
  if (isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('en-US', {
    timeZone: 'Africa/Lagos',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(date);
}

/**
 * Format start and end time range (e.g. '8:20 AM – 8:40 AM').
 */
export function formatTimeRange(startTime, endTime) {
  if (!startTime) return '';
  const start = formatTime12(startTime);
  if (!endTime) return start;
  const end = formatTime12(endTime);
  return `${start} – ${end}`;
}

/**
 * Format an ISO timestamp to 'DD/MM/YYYY, h:mm AM/PM' in Africa/Lagos.
 */
export function formatDateTime(isoStr) {
  if (!isoStr) return '';
  const date = new Date(isoStr);
  if (isNaN(date.getTime())) return '';
  const dateFormatted = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Lagos',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(date);
  const timeFormatted = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Africa/Lagos',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(date);
  return `${dateFormatted}, ${timeFormatted}`;
}

/**
 * Get current date in Africa/Lagos as 'YYYY-MM-DD'.
 */
export function getLagosToday() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Lagos',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

/**
 * Get a date N days before today in Africa/Lagos as 'YYYY-MM-DD'.
 */
export function getLagosDaysAgo(days = 7) {
  const todayStr = getLagosToday();
  const [y, m, d] = todayStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d - days));
  return dt.toISOString().split('T')[0];
}

/**
 * Generate the next `count` dates (default 14) starting from today in Africa/Lagos.
 * Returns array of { date: 'YYYY-MM-DD', weekday: 'Mon', dayMonth: '22 Nov', isToday: boolean }.
 */
export function getNextDays(count = 14) {
  const todayStr = getLagosToday();
  const [y, m, d] = todayStr.split('-').map(Number);
  const days = [];
  for (let i = 0; i < count; i++) {
    const dt = new Date(Date.UTC(y, m - 1, d + i));
    const isoDate = dt.toISOString().split('T')[0];
    const weekday = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Lagos', weekday: 'short' }).format(dt);
    const dayMonth = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Lagos', day: 'numeric', month: 'short' }).format(dt);
    days.push({
      date: isoDate,
      weekday,
      dayMonth,
      isToday: i === 0,
    });
  }
  return days;
}

/**
 * Friendly label for who the appointment is for.
 */
export function formatWhoFor(bookingType, babies = []) {
  const babyNames = (babies || []).map((b) => (typeof b === 'object' ? b.name : b)).filter(Boolean);
  const babyLabel = babyNames.length > 0 ? `Baby (${babyNames.join(', ')})` : 'Baby';

  switch (bookingType) {
    case 'baby':
      return babyLabel;
    case 'both':
      return babyNames.length > 0 ? `Mother & Baby (${babyNames.join(', ')})` : 'Mother & Baby';
    case 'mother':
    default:
      return 'Mother';
  }
}

/**
 * Parse a YYYY-MM-DD slot date and HH:MM[:SS] start time in Africa/Lagos (UTC+1, no DST).
 */
export function parseLagosDateTime(slotDate, startTime) {
  if (!slotDate || !startTime) return null;
  const datePart = String(slotDate).trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(datePart)) return null;
  const rawTime = String(startTime).trim();
  const timePart = /^\d{1,2}:\d{2}$/.test(rawTime)
    ? `${rawTime.padStart(5, '0')}:00`
    : /^\d{1,2}:\d{2}:\d{2}$/.test(rawTime)
      ? rawTime.padStart(8, '0')
      : null;
  if (!timePart) return null;
  const dt = new Date(`${datePart}T${timePart}+01:00`);
  return Number.isNaN(dt.getTime()) ? null : dt;
}

/**
 * Parse an API/DB timestamp safely (treats timezone-less SQLite timestamps as UTC).
 */
export function parseTimestamp(value) {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  const str = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(str)) {
    const dt = new Date(str.replace(' ', 'T') + 'Z');
    return Number.isNaN(dt.getTime()) ? null : dt;
  }
  const dt = new Date(str);
  return Number.isNaN(dt.getTime()) ? null : dt;
}

/**
 * Format a Date object or ISO timestamp as YYYY-MM-DD in Africa/Lagos.
 */
export function getLagosDateString(date = new Date()) {
  const dt = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(dt.getTime())) return '';
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Lagos',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(dt);
}

/**
 * Check whether an appointment is upcoming in Africa/Lagos (active status and not prior to today).
 */
export function isUpcomingAppointment(appointment, nowMs = Date.now()) {
  if (!appointment) return false;
  if (['completed', 'cancelled', 'no_show'].includes(appointment.status)) {
    return false;
  }
  const todayLagos = getLagosDateString(new Date(nowMs));
  const slotDateStr = String(appointment.slot_date || '').slice(0, 10);
  if (!slotDateStr) return false;
  return slotDateStr >= todayLagos;
}

/**
 * Build the Home (/dashboard) reminder banner for the nearest upcoming booked appointment
 * starting within 24 hours (Africa/Lagos time). Returns null when none applies.
 */
export function getDashboardReminderBanner(appointments = [], nowMs = Date.now()) {
  if (!Array.isArray(appointments) || appointments.length === 0) return null;

  const candidates = appointments
    .filter((appt) => appt && appt.status === 'booked')
    .map((appt) => ({
      appt,
      startDt: parseLagosDateTime(appt.slot_date, appt.start_time),
    }))
    .filter(({ startDt }) => startDt && startDt.getTime() > nowMs)
    .sort((a, b) => a.startDt.getTime() - b.startDt.getTime());

  if (candidates.length === 0) return null;

  const { appt, startDt } = candidates[0];
  const diffMs = startDt.getTime() - nowMs;
  const twoHoursMs = 2 * 60 * 60 * 1000;
  const twentyFourHoursMs = 24 * 60 * 60 * 1000;

  if (diffMs > twentyFourHoursMs) return null;

  const formattedTime = formatTime12(appt.start_time);

  if (diffMs <= twoHoursMs) {
    const totalMinutes = Math.max(1, Math.round(diffMs / 60000));
    let timeLeftText;
    if (totalMinutes < 60) {
      timeLeftText = `${totalMinutes} ${totalMinutes === 1 ? 'minute' : 'minutes'}`;
    } else {
      const hours = Math.round(totalMinutes / 60);
      timeLeftText = `${hours} ${hours === 1 ? 'hour' : 'hours'}`;
    }

    return {
      appointment: appt,
      urgency: 'urgent',
      message: `Reminder: your appointment is in about ${timeLeftText} at ${formattedTime}. Please arrive on time.`,
    };
  }

  const todayStr = getLagosDateString(new Date(nowMs));
  const [y, m, d] = todayStr.split('-').map(Number);
  const tomorrowStr = new Date(Date.UTC(y, m - 1, d + 1)).toISOString().split('T')[0];
  const apptDateStr = String(appt.slot_date || '').slice(0, 10);
  const dayLabel = apptDateStr === todayStr ? 'today' : apptDateStr === tomorrowStr ? 'tomorrow' : formatDate(appt.slot_date);
  const clinicName = appt.clinic_name || 'the clinic';

  return {
    appointment: appt,
    urgency: 'info',
    message: `Reminder: your appointment is ${dayLabel} at ${formattedTime} at ${clinicName}.`,
  };
}

/**
 * Compute reminder lines for an upcoming appointment card or detail view.
 * Hides lines whose due time has already passed with reminder_*_sent === false.
 */
export function getAppointmentReminders(appointment, nowMs = Date.now()) {
  if (!appointment) return [];
  const startDt = parseLagosDateTime(appointment.slot_date, appointment.start_time);
  if (!startDt) return [];

  const startMs = startDt.getTime();
  const bookedDt = parseTimestamp(appointment.booked_at || appointment.created_at);
  const bookedLessThan24hAhead = bookedDt
    ? (startMs - bookedDt.getTime()) < 24 * 60 * 60 * 1000
    : false;

  const due24h = new Date(startMs - 24 * 60 * 60 * 1000);
  const due2h = new Date(startMs - 2 * 60 * 60 * 1000);

  const lines = [];

  // 24-hour reminder line
  const due24hText = formatDateTime(due24h);
  if (bookedLessThan24hAhead) {
    lines.push({
      key: '24h',
      label: '24 hours before',
      dueText: due24hText,
      statusType: 'na',
      statusText: 'Not applicable (booked less than 24 hours ahead)',
    });
  } else if (Boolean(appointment.reminder_24h_sent)) {
    lines.push({
      key: '24h',
      label: '24 hours before',
      dueText: due24hText,
      statusType: 'sent',
      statusText: 'Sent',
    });
  } else if (due24h.getTime() > nowMs) {
    lines.push({
      key: '24h',
      label: '24 hours before',
      dueText: due24hText,
      statusType: 'scheduled',
      statusText: `Scheduled for ${due24hText}`,
    });
  }

  // 2-hour reminder line
  const due2hText = formatDateTime(due2h);
  if (Boolean(appointment.reminder_2h_sent)) {
    lines.push({
      key: '2h',
      label: '2 hours before',
      dueText: due2hText,
      statusType: 'sent',
      statusText: 'Sent',
    });
  } else if (due2h.getTime() > nowMs) {
    lines.push({
      key: '2h',
      label: '2 hours before',
      dueText: due2hText,
      statusType: 'scheduled',
      statusText: `Scheduled for ${due2hText}`,
    });
  }

  return lines;
}

const db = require('../config/database');
const { generateId, getLagosToday, parseLagosDateTime } = require('../utils/helpers');
const { AppError } = require('../middleware/errorHandler');

const normalizeClinic = (clinic) =>
  clinic
    ? {
        ...clinic,
        has_visit_record: Boolean(clinic.has_visit_record),
      }
    : clinic;

/**
 * List all clinics.
 * GET /api/clinics
 */
const listClinics = async (req, res, next) => {
  try {
    const clinics = await db('clinics').select('*').orderBy('name');
    res.json({ success: true, data: clinics.map(normalizeClinic) });
  } catch (error) {
    next(error);
  }
};

/**
 * Get a single clinic by ID.
 * GET /api/clinics/:id
 */
const getClinic = async (req, res, next) => {
  try {
    const clinic = await db('clinics').where('id', req.params.id).first();
    if (!clinic) throw new AppError('Clinic not found.', 404);

    // Get assigned staff
    const staff = await db('clinic_staff')
      .join('staff', 'clinic_staff.staff_id', 'staff.id')
      .where('clinic_staff.clinic_id', req.params.id)
      .select('staff.id', 'staff.name', 'staff.role');

    res.json({ success: true, data: { ...normalizeClinic(clinic), staff } });
  } catch (error) {
    next(error);
  }
};

/**
 * Create a new clinic (admin only).
 * POST /api/clinics
 */
const createClinic = async (req, res, next) => {
  try {
    const { name, slot_duration_min, walkin_reserve_pct, has_visit_record } = req.body;
    const isAnte = typeof name === 'string' && name.toLowerCase().includes('ante');
    const resolvedHasVisitRecord =
      has_visit_record !== undefined ? Boolean(has_visit_record) : isAnte;

    const id = generateId();
    await db('clinics')
      .insert({
        id,
        name,
        slot_duration_min: slot_duration_min || 20,
        walkin_reserve_pct: walkin_reserve_pct || 0.2,
        has_visit_record: resolvedHasVisitRecord,
        created_at: new Date(),
      });
    const clinic = await db('clinics').where('id', id).first();

    res.status(201).json({
      success: true,
      message: 'Clinic created.',
      data: normalizeClinic(clinic),
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Update a clinic (admin only).
 * PUT /api/clinics/:id
 */
const updateClinic = async (req, res, next) => {
  try {
    const { name, slot_duration_min, walkin_reserve_pct } = req.body;

    await db('clinics')
      .where('id', req.params.id)
      .update({ name, slot_duration_min, walkin_reserve_pct, updated_at: new Date() });

    const clinic = await db('clinics').where('id', req.params.id).first();

    if (!clinic) throw new AppError('Clinic not found.', 404);

    res.json({ success: true, message: 'Clinic updated.', data: normalizeClinic(clinic) });
  } catch (error) {
    next(error);
  }
};

/**
 * Get available slots for a clinic on a given date.
 * GET /api/clinics/:id/slots?date=YYYY-MM-DD
 */
const getAvailableSlots = async (req, res, next) => {
  try {
    const { date } = req.query;
    if (!date) throw new AppError('Date query parameter is required.', 400);

    const today = getLagosToday();
    if (date < today) {
      return res.json({
        success: true,
        data: {
          clinicId: req.params.id,
          date,
          availableSlots: [],
          totalAvailable: 0,
        },
      });
    }

    let query = db('schedule_slots')
      .leftJoin('appointments', function () {
        this.on('schedule_slots.id', 'appointments.slot_id')
          .andOn('appointments.status', '!=', db.raw('?', ['cancelled']));
      })
      .where('schedule_slots.clinic_id', req.params.id)
      .where('schedule_slots.slot_date', date)
      .where('schedule_slots.is_blocked', false)
      .whereNull('appointments.id');

    // Exclude walk-in slots when caller is a mother or unauthenticated.
    // Front desk and admin (staff) can see walk-in slots.
    const isStaff = req.user && ['front_desk', 'admin', 'midwife', 'doctor'].includes(req.user.role);
    if (!isStaff) {
      query = query.where('schedule_slots.is_walkin', false);
    }

    const slots = await query
      .select(
        'schedule_slots.id',
        'schedule_slots.start_time',
        'schedule_slots.end_time',
        'schedule_slots.is_walkin',
        'schedule_slots.staff_id'
      )
      .orderBy('schedule_slots.start_time');

    // Get staff names for the slots
    const staffIds = [...new Set(slots.map((s) => s.staff_id).filter(Boolean))];
    const staffMap = {};
    if (staffIds.length) {
      const staffRows = await db('staff').whereIn('id', staffIds).select('id', 'name');
      staffRows.forEach((s) => (staffMap[s.id] = s.name));
    }

    let enriched = slots.map((s) => ({
      ...s,
      staffName: staffMap[s.staff_id] || null,
    }));

    // If querying today, filter out slots whose start time (mother) or end time (staff) has passed
    if (date === today) {
      const nowMs = Date.now();
      enriched = enriched.filter((s) => {
        if (isStaff) {
          const endTime = parseLagosDateTime(date, s.end_time);
          return endTime.getTime() > nowMs;
        } else {
          const startTime = parseLagosDateTime(date, s.start_time);
          return startTime.getTime() > nowMs;
        }
      });
    }

    res.json({
      success: true,
      data: {
        clinicId: req.params.id,
        date,
        availableSlots: enriched,
        totalAvailable: enriched.length,
      },
    });
  } catch (error) {
    next(error);
  }
};

module.exports = { listClinics, getClinic, createClinic, updateClinic, getAvailableSlots };

const db = require('../config/database');
const { VISIT_RECORD_FIELDS, VISIT_RECORD_FIELD_KEYS } = require('../config/visitRecordFields');
const {
  generateId,
  deriveStaffInitials,
  normalizeDateOnly,
  isValidDateString,
} = require('../utils/helpers');
const { AppError } = require('../middleware/errorHandler');

const ALLOWED_VISIT_STATUSES = ['in_consultation', 'completed'];

function formatVisitRecordRow(row) {
  if (!row) return null;

  const formatted = {
    id: row.id,
    mother_id: row.mother_id,
    appointment_id: row.appointment_id,
    visit_date: normalizeDateOnly(row.visit_date),
    clinic_id: row.clinic_id,
    clinic_name: row.clinic_name,
    recorded_by: row.recorded_by,
    updated_by: row.updated_by,
    recorded_by_initials: deriveStaffInitials(row.recorded_by_name),
    created_at: row.created_at,
    updated_at: row.updated_at,
  };

  for (const field of VISIT_RECORD_FIELDS) {
    if (field.type === 'date') {
      formatted[field.key] = normalizeDateOnly(row[field.key]);
    } else {
      formatted[field.key] = row[field.key] ?? null;
    }
  }

  return formatted;
}

/**
 * Parse and validate clinical visit-record fields using the single config source of truth.
 * Error messages intentionally omit user-entered values to avoid leaking PHI.
 */
function parseAndValidateVisitFields(body, visitDate, { partial = false } = {}) {
  const sanitized = {};

  for (const field of VISIT_RECORD_FIELDS) {
    const hasKey = Object.prototype.hasOwnProperty.call(body, field.key);
    if (partial && !hasKey) continue;

    const raw = body[field.key];
    if (raw === undefined || raw === null) {
      sanitized[field.key] = null;
      continue;
    }

    if (typeof raw !== 'string') {
      throw new AppError(`${field.label} must be text.`, 422, 'VALIDATION_ERROR');
    }

    const trimmed = raw.trim();
    if (!trimmed) {
      sanitized[field.key] = null;
      continue;
    }

    if (field.type === 'date') {
      if (!isValidDateString(trimmed)) {
        throw new AppError(`${field.label} must be a valid YYYY-MM-DD date.`, 422, 'VALIDATION_ERROR');
      }
      if (visitDate && trimmed < visitDate) {
        throw new AppError('Return date must not be before the appointment date.', 422, 'VALIDATION_ERROR');
      }
      sanitized[field.key] = trimmed;
      continue;
    }

    if (field.maxLength && trimmed.length > field.maxLength) {
      throw new AppError(
        `${field.label} must not exceed ${field.maxLength} characters.`,
        422,
        'VALIDATION_ERROR'
      );
    }

    sanitized[field.key] = trimmed;
  }

  return sanitized;
}

function baseVisitRecordQuery() {
  return db('visit_records')
    .join('appointments', 'visit_records.appointment_id', 'appointments.id')
    .join('schedule_slots', 'appointments.slot_id', 'schedule_slots.id')
    .join('clinics', 'appointments.clinic_id', 'clinics.id')
    .leftJoin('staff', 'visit_records.recorded_by', 'staff.id')
    .select(
      'visit_records.*',
      'schedule_slots.slot_date as visit_date',
      'appointments.clinic_id as clinic_id',
      'clinics.name as clinic_name',
      'staff.name as recorded_by_name'
    );
}

/**
 * Create a confidential Med. 88A visit record for an antenatal consultation.
 * POST /api/visit-records
 */
const createVisitRecord = async (req, res, next) => {
  try {
    const { appointment_id } = req.body;
    if (!appointment_id || typeof appointment_id !== 'string' || !appointment_id.trim()) {
      throw new AppError('appointment_id is required.', 422, 'VALIDATION_ERROR');
    }

    const cleanApptId = appointment_id.trim();
    const appointment = await db('appointments')
      .join('clinics', 'appointments.clinic_id', 'clinics.id')
      .join('schedule_slots', 'appointments.slot_id', 'schedule_slots.id')
      .where('appointments.id', cleanApptId)
      .select(
        'appointments.id',
        'appointments.mother_id',
        'appointments.clinic_id',
        'appointments.status',
        'clinics.name as clinic_name',
        'clinics.has_visit_record as clinic_has_visit_record',
        'schedule_slots.slot_date as visit_date'
      )
      .first();

    if (!appointment) {
      throw new AppError('Appointment not found.', 404, 'NOT_FOUND');
    }

    if (!appointment.clinic_has_visit_record) {
      throw new AppError(
        'Visit records are only enabled for antenatal clinics.',
        400,
        'BAD_REQUEST'
      );
    }

    if (!ALLOWED_VISIT_STATUSES.includes(appointment.status)) {
      throw new AppError(
        'Visit records can only be recorded when the appointment is in consultation or completed.',
        400,
        'BAD_REQUEST'
      );
    }

    const existing = await db('visit_records')
      .where('appointment_id', appointment.id)
      .select('id')
      .first();
    if (existing) {
      throw new AppError('A visit record already exists for this appointment.', 409, 'CONFLICT');
    }

    const visitDate = normalizeDateOnly(appointment.visit_date);
    const sanitized = parseAndValidateVisitFields(req.body, visitDate, { partial: false });
    const filledFields = VISIT_RECORD_FIELD_KEYS.filter((key) => sanitized[key] !== null);

    if (filledFields.length === 0) {
      throw new AppError('At least one visit record field must be filled.', 422, 'VALIDATION_ERROR');
    }

    const id = generateId();
    const now = new Date();

    try {
      await db('visit_records').insert({
        id,
        mother_id: appointment.mother_id,
        appointment_id: appointment.id,
        recorded_by: req.user.id,
        updated_by: req.user.id,
        ...sanitized,
        created_at: now,
        updated_at: now,
      });
    } catch (insertErr) {
      const isUnique =
        insertErr.code === '23505' ||
        insertErr.code === 'SQLITE_CONSTRAINT' ||
        insertErr.code === 'SQLITE_CONSTRAINT_UNIQUE' ||
        (insertErr.message && insertErr.message.toLowerCase().includes('unique'));
      if (isUnique) {
        throw new AppError('A visit record already exists for this appointment.', 409, 'CONFLICT');
      }
      throw insertErr;
    }

    await db('audit_logs').insert({
      id: generateId(),
      user_id: req.user.id,
      action: 'CREATE_VISIT_RECORD',
      details: JSON.stringify({
        visitRecordId: id,
        appointmentId: appointment.id,
        motherId: appointment.mother_id,
        fields: filledFields,
      }),
      created_at: now,
    });

    const created = await baseVisitRecordQuery().where('visit_records.id', id).first();

    res.status(201).json({
      success: true,
      message: 'Visit record saved.',
      data: formatVisitRecordRow(created),
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Update an existing visit record.
 * PUT /api/visit-records/:id
 */
const updateVisitRecord = async (req, res, next) => {
  try {
    const existing = await db('visit_records')
      .join('appointments', 'visit_records.appointment_id', 'appointments.id')
      .join('schedule_slots', 'appointments.slot_id', 'schedule_slots.id')
      .join('clinics', 'appointments.clinic_id', 'clinics.id')
      .where('visit_records.id', req.params.id)
      .select(
        'visit_records.*',
        'appointments.status as appointment_status',
        'clinics.has_visit_record as clinic_has_visit_record',
        'schedule_slots.slot_date as visit_date'
      )
      .first();

    if (!existing) {
      throw new AppError('Visit record not found.', 404, 'NOT_FOUND');
    }

    if (!existing.clinic_has_visit_record) {
      throw new AppError('Visit records are only enabled for antenatal clinics.', 400, 'BAD_REQUEST');
    }

    if (!ALLOWED_VISIT_STATUSES.includes(existing.appointment_status)) {
      throw new AppError(
        'Visit records can only be updated when the appointment is in consultation or completed.',
        400,
        'BAD_REQUEST'
      );
    }

    const visitDate = normalizeDateOnly(existing.visit_date);
    const updates = parseAndValidateVisitFields(req.body, visitDate, { partial: true });
    const submittedKeys = Object.keys(updates);

    if (submittedKeys.length === 0) {
      throw new AppError('At least one visit record field must be provided.', 422, 'VALIDATION_ERROR');
    }

    const remainingFilled = VISIT_RECORD_FIELD_KEYS.filter((key) => {
      if (Object.prototype.hasOwnProperty.call(updates, key)) {
        return updates[key] !== null;
      }
      const prev = key === 'return_date' ? normalizeDateOnly(existing[key]) : existing[key];
      return prev !== null && prev !== undefined && String(prev).trim() !== '';
    });

    if (remainingFilled.length === 0) {
      throw new AppError('At least one visit record field must be filled.', 422, 'VALIDATION_ERROR');
    }

    const changedFields = submittedKeys.filter((key) => {
      const oldVal = key === 'return_date' ? normalizeDateOnly(existing[key]) : existing[key] ?? null;
      const newVal = updates[key] ?? null;
      return oldVal !== newVal;
    });

    const now = new Date();
    await db('visit_records')
      .where('id', existing.id)
      .update({
        ...updates,
        updated_by: req.user.id,
        updated_at: now,
      });

    await db('audit_logs').insert({
      id: generateId(),
      user_id: req.user.id,
      action: 'UPDATE_VISIT_RECORD',
      details: JSON.stringify({
        visitRecordId: existing.id,
        appointmentId: existing.appointment_id,
        motherId: existing.mother_id,
        changedFields,
      }),
      created_at: now,
    });

    const updated = await baseVisitRecordQuery().where('visit_records.id', existing.id).first();

    res.json({
      success: true,
      message: 'Visit record updated.',
      data: formatVisitRecordRow(updated),
    });
  } catch (error) {
    next(error);
  }
};

/**
 * List all visit records for a mother, newest first.
 * GET /api/visit-records?mother_id=...
 */
const listVisitRecords = async (req, res, next) => {
  try {
    const { mother_id } = req.query;
    if (!mother_id || typeof mother_id !== 'string' || !mother_id.trim()) {
      throw new AppError('mother_id query parameter is required.', 422, 'VALIDATION_ERROR');
    }

    const cleanMotherId = mother_id.trim();
    const rows = await baseVisitRecordQuery()
      .where('visit_records.mother_id', cleanMotherId)
      .orderBy('schedule_slots.slot_date', 'desc')
      .orderBy('schedule_slots.start_time', 'desc')
      .orderBy('visit_records.created_at', 'desc');

    const records = rows.map(formatVisitRecordRow);

    await db('audit_logs').insert({
      id: generateId(),
      user_id: req.user.id,
      action: 'VIEW_VISIT_RECORDS',
      details: JSON.stringify({
        motherId: cleanMotherId,
        count: records.length,
      }),
      created_at: new Date(),
    });

    res.json({
      success: true,
      data: records,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Fetch a visit record for a single appointment.
 * GET /api/visit-records/by-appointment/:appointmentId
 */
const getVisitRecordByAppointment = async (req, res, next) => {
  try {
    const appointment = await db('appointments')
      .where('id', req.params.appointmentId)
      .select('id', 'mother_id')
      .first();

    if (!appointment) {
      throw new AppError('Appointment not found.', 404, 'NOT_FOUND');
    }

    const row = await baseVisitRecordQuery()
      .where('visit_records.appointment_id', appointment.id)
      .first();

    const formatted = formatVisitRecordRow(row);

    if (formatted) {
      await db('audit_logs').insert({
        id: generateId(),
        user_id: req.user.id,
        action: 'VIEW_VISIT_RECORDS',
        details: JSON.stringify({
          motherId: formatted.mother_id,
          count: 1,
        }),
        created_at: new Date(),
      });
    }

    res.json({
      success: true,
      data: formatted,
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  createVisitRecord,
  updateVisitRecord,
  listVisitRecords,
  getVisitRecordByAppointment,
};

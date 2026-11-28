const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const db = require('../config/database');
const { AppError } = require('../middleware/errorHandler');
const {
  generateId,
  formatPhone,
  generateActivationCode,
  isDuplicateIdNumberError,
  ID_NUMBER_REGEX,
} = require('../utils/helpers');

const MOTHER_PROFILE_FIELDS = [
  'id',
  'name',
  'phone',
  'hospital_id',
  'hmo_number',
  'id_type',
  'id_number',
  'verification_status',
  'verification_note',
  'verified_at',
  'created_at',
];

/**
 * Get the logged-in mother's profile.
 * GET /api/mothers/profile
 */
const getProfile = async (req, res, next) => {
  try {
    const mother = await db('mothers')
      .where('id', req.user.id)
      .select(MOTHER_PROFILE_FIELDS)
      .first();

    if (!mother) {
      throw new AppError('Profile not found.', 404);
    }

    // Get linked babies
    const babies = await db('babies').where('mother_id', req.user.id)
      .select('id', 'name', 'date_of_birth', 'sex', 'created_at');

    res.json({
      success: true,
      data: { ...mother, babies },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Update the logged-in mother's profile.
 * Explicitly ignores id_type, id_number, verification, and activation fields.
 * PUT /api/mothers/profile
 */
const updateProfile = async (req, res, next) => {
  try {
    const { name, hospital_id, hmo_number } = req.body;
    const updates = { updated_at: new Date() };

    if (name !== undefined && typeof name === 'string' && name.trim()) {
      updates.name = name.trim();
    }
    if (hospital_id !== undefined) {
      updates.hospital_id =
        hospital_id && typeof hospital_id === 'string' && hospital_id.trim()
          ? hospital_id.trim()
          : null;
    }
    if (hmo_number !== undefined) {
      updates.hmo_number =
        hmo_number && typeof hmo_number === 'string' && hmo_number.trim()
          ? hmo_number.trim()
          : null;
    }

    await db('mothers').where('id', req.user.id).update(updates);

    const mother = await db('mothers')
      .where('id', req.user.id)
      .select(MOTHER_PROFILE_FIELDS)
      .first();

    res.json({
      success: true,
      message: 'Profile updated successfully.',
      data: mother,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * List mothers awaiting in-person ID verification (front desk and admin only).
 * Newest first, maximum 50.
 * GET /api/mothers/pending-verification
 */
const getPendingVerifications = async (req, res, next) => {
  try {
    const mothers = await db('mothers')
      .where('verification_status', 'pending')
      .orderBy('created_at', 'desc')
      .limit(50)
      .select(
        'id',
        'name',
        'phone',
        'id_type',
        'id_number',
        'hmo_number',
        'hospital_id',
        'created_at'
      );

    res.json({
      success: true,
      data: mothers,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Verify a mother's student or staff ID card in person (front desk and admin only).
 * POST /api/mothers/:id/verify
 */
const verifyMother = async (req, res, next) => {
  try {
    if (req.body?.id_checked !== true) {
      throw new AppError(
        'Confirmation that the original ID card was checked is required.',
        400,
        'BAD_REQUEST'
      );
    }

    const mother = await db('mothers').where('id', req.params.id).first();
    if (!mother) {
      throw new AppError('Mother not found.', 404, 'NOT_FOUND');
    }

    const now = new Date();
    await db('mothers').where('id', mother.id).update({
      verification_status: 'verified',
      verified_by: req.user.id,
      verified_at: now,
      verification_note: null,
      updated_at: now,
    });

    await db('audit_logs').insert({
      id: generateId(),
      user_id: req.user.id,
      action: 'VERIFY_MOTHER',
      details: JSON.stringify({
        staffId: req.user.id,
        motherId: mother.id,
        id_type: mother.id_type || null,
      }),
      created_at: now,
    });

    const updated = await db('mothers')
      .where('id', mother.id)
      .select(MOTHER_PROFILE_FIELDS)
      .first();

    res.json({
      success: true,
      message: 'Mother account verified successfully.',
      data: updated,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Reject a mother's ID verification with a reason (front desk and admin only).
 * POST /api/mothers/:id/reject
 */
const rejectMother = async (req, res, next) => {
  try {
    const cleanReason = req.body.reason.trim();
    const mother = await db('mothers').where('id', req.params.id).first();
    if (!mother) {
      throw new AppError('Mother not found.', 404, 'NOT_FOUND');
    }

    const now = new Date();
    await db('mothers').where('id', mother.id).update({
      verification_status: 'rejected',
      verified_by: req.user.id,
      verified_at: now,
      verification_note: cleanReason,
      activation_code_hash: null,
      activation_expires_at: null,
      activation_attempts: 0,
      updated_at: now,
    });

    await db('audit_logs').insert({
      id: generateId(),
      user_id: req.user.id,
      action: 'REJECT_MOTHER',
      details: JSON.stringify({
        staffId: req.user.id,
        motherId: mother.id,
        reason: cleanReason,
      }),
      created_at: now,
    });

    const updated = await db('mothers')
      .where('id', mother.id)
      .select(MOTHER_PROFILE_FIELDS)
      .first();

    res.json({
      success: true,
      message: 'Mother account verification rejected.',
      data: updated,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Generate a single-use 8-character activation code for a verified mother (front desk and admin only).
 * Code is returned once in the response and never logged anywhere.
 * POST /api/mothers/:id/activation-code
 */
const issueActivationCode = async (req, res, next) => {
  try {
    const mother = await db('mothers').where('id', req.params.id).first();
    if (!mother) {
      throw new AppError('Mother not found.', 404, 'NOT_FOUND');
    }

    if (mother.verification_status !== 'verified') {
      throw new AppError(
        'Only verified mothers can receive an activation code. Please verify her ID first.',
        403,
        'ACCOUNT_NOT_VERIFIED'
      );
    }

    const code = generateActivationCode(8);
    const codeHash = await bcrypt.hash(code, 10);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + 24 * 60 * 60 * 1000);

    await db('mothers').where('id', mother.id).update({
      activation_code_hash: codeHash,
      activation_expires_at: expiresAt.toISOString(),
      activation_attempts: 0,
      updated_at: now,
    });

    // Never store or log the activation code itself
    await db('audit_logs').insert({
      id: generateId(),
      user_id: req.user.id,
      action: 'ISSUE_ACTIVATION_CODE',
      details: JSON.stringify({
        staffId: req.user.id,
        motherId: mother.id,
        expiresAt: expiresAt.toISOString(),
      }),
      created_at: now,
    });

    res.json({
      success: true,
      message:
        'Activation code generated. Give this code to the mother; it is shown only once and expires in 24 hours.',
      data: {
        motherId: mother.id,
        code,
        expiresAt: expiresAt.toISOString(),
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Get a mother's profile by ID (staff only).
 * Includes registered babies and non-clinical visit history (past and upcoming, newest first).
 * GET /api/mothers/:id
 */
const getMotherById = async (req, res, next) => {
  try {
    const mother = await db('mothers')
      .where('id', req.params.id)
      .select(
        'id',
        'name',
        'phone',
        'hospital_id',
        'hmo_number',
        'id_type',
        'id_number',
        'verification_status',
        'verification_note',
        'verified_at',
        'registered_by_staff',
        'created_at'
      )
      .first();

    if (!mother) {
      throw new AppError('Mother not found.', 404);
    }

    const babies = await db('babies').where('mother_id', req.params.id)
      .select('id', 'name', 'date_of_birth', 'sex');

    // Non-clinical past and upcoming visits, newest first
    const rawVisits = await db('appointments')
      .join('schedule_slots', 'appointments.slot_id', 'schedule_slots.id')
      .join('clinics', 'appointments.clinic_id', 'clinics.id')
      .where('appointments.mother_id', req.params.id)
      .select(
        'appointments.id',
        'schedule_slots.slot_date as date',
        'schedule_slots.start_time',
        'schedule_slots.end_time',
        'clinics.id as clinic_id',
        'clinics.name as clinic_name',
        'appointments.status',
        'appointments.booking_type',
        'appointments.late_arrival'
      )
      .orderBy('schedule_slots.slot_date', 'desc')
      .orderBy('schedule_slots.start_time', 'desc');

    const visitIds = rawVisits.map((v) => v.id);
    const babiesByVisitId = {};
    if (visitIds.length > 0) {
      const visitBabies = await db('appointment_babies')
        .join('babies', 'appointment_babies.baby_id', 'babies.id')
        .whereIn('appointment_babies.appointment_id', visitIds)
        .select('appointment_babies.appointment_id', 'babies.id', 'babies.name');

      for (const vb of visitBabies) {
        if (!babiesByVisitId[vb.appointment_id]) {
          babiesByVisitId[vb.appointment_id] = [];
        }
        babiesByVisitId[vb.appointment_id].push({ id: vb.id, name: vb.name });
      }
    }

    const visits = rawVisits.map((v) => ({
      id: v.id,
      date: v.date,
      start_time: v.start_time,
      end_time: v.end_time,
      clinic_id: v.clinic_id,
      clinic_name: v.clinic_name,
      status: v.status,
      booking_type: v.booking_type,
      late_arrival: Boolean(v.late_arrival),
      babies: babiesByVisitId[v.id] || [],
    }));

    // Audit log: staff viewing mother profile
    await db('audit_logs').insert({
      id: generateId(),
      user_id: req.user.id,
      action: 'STAFF_VIEW_MOTHER_PROFILE',
      details: JSON.stringify({ staffId: req.user.id, motherId: req.params.id }),
      created_at: new Date(),
    });

    res.json({
      success: true,
      data: {
        ...mother,
        registered_by_staff: Boolean(mother.registered_by_staff),
        babies,
        visits,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Search mothers by name, phone, NHIS number (hmo_number), or hospital folder ID (front desk and admin only).
 * GET /api/mothers/search?q=
 */
const searchMothers = async (req, res, next) => {
  try {
    const { q } = req.query;

    if (!q || typeof q !== 'string' || q.trim().length < 3) {
      throw new AppError('Search query must be at least 3 characters.', 422, 'VALIDATION_ERROR');
    }

    const cleanQ = q.trim();
    const namePattern = `%${cleanQ.toLowerCase()}%`;
    const digits = cleanQ.replace(/\D/g, '');

    const query = db('mothers')
      .where(function () {
        this.whereRaw('LOWER(mothers.name) LIKE ?', [namePattern]);
        this.orWhereRaw('LOWER(mothers.hmo_number) LIKE ?', [namePattern]);
        this.orWhereRaw('LOWER(mothers.hospital_id) LIKE ?', [namePattern]);
        this.orWhereRaw('LOWER(mothers.id_number) LIKE ?', [namePattern]);
        this.orWhere('mothers.phone', 'LIKE', `%${cleanQ}%`);

        if (digits.length >= 3) {
          this.orWhere('mothers.phone', 'LIKE', `%${digits}%`);
          if (digits.startsWith('0')) {
            const withoutZero = digits.slice(1);
            this.orWhere('mothers.phone', 'LIKE', `%+234${withoutZero}%`);
          } else if (digits.startsWith('234')) {
            const without234 = digits.slice(3);
            this.orWhere('mothers.phone', 'LIKE', `%+234${without234}%`);
          } else {
            this.orWhere('mothers.phone', 'LIKE', `%+234${digits}%`);
          }
        }
      })
      .limit(20)
      .select(
        'id',
        'name',
        'phone',
        'hospital_id',
        'hmo_number',
        'id_type',
        'id_number',
        'verification_status',
        'verification_note',
        'registered_by_staff'
      );

    const mothers = await query;
    const motherIds = mothers.map((m) => m.id);

    let babiesByMotherId = {};
    if (motherIds.length > 0) {
      const babies = await db('babies')
        .whereIn('mother_id', motherIds)
        .select('id', 'mother_id', 'name', 'date_of_birth', 'sex');

      for (const b of babies) {
        if (!babiesByMotherId[b.mother_id]) {
          babiesByMotherId[b.mother_id] = [];
        }
        babiesByMotherId[b.mother_id].push({
          id: b.id,
          name: b.name,
          date_of_birth: b.date_of_birth,
          sex: b.sex,
        });
      }
    }

    const formatted = mothers.map((m) => ({
      id: m.id,
      name: m.name,
      phone: m.phone,
      hospital_id: m.hospital_id,
      hmo_number: m.hmo_number,
      id_type: m.id_type || null,
      id_number: m.id_number || null,
      verification_status: m.verification_status || 'pending',
      verification_note: m.verification_note || null,
      registered_by_staff: Boolean(m.registered_by_staff),
      babies: babiesByMotherId[m.id] || [],
    }));

    // Audit-log the search with the result count only. Never log the search text itself.
    await db('audit_logs').insert({
      id: generateId(),
      user_id: req.user.id,
      action: 'STAFF_SEARCH_MOTHERS',
      details: JSON.stringify({ resultCount: formatted.length }),
      created_at: new Date(),
    });

    res.json({
      success: true,
      data: formatted,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Register a mother in-person at the front desk (front_desk and admin only).
 * POST /api/mothers
 */
const registerMotherByStaff = async (req, res, next) => {
  try {
    const {
      name,
      phone,
      hospital_id,
      hmo_number,
      id_type,
      id_number,
      id_checked,
      consent_confirmed,
    } = req.body;

    if (consent_confirmed !== true) {
      throw new AppError('Patient verbal consent is required for staff registration.', 400, 'CONSENT_REQUIRED');
    }

    if (!name || typeof name !== 'string' || !name.trim()) {
      throw new AppError('Mother name is required.', 422, 'VALIDATION_ERROR');
    }

    if (!phone || typeof phone !== 'string' || !phone.trim()) {
      throw new AppError('Phone number is required.', 422, 'VALIDATION_ERROR');
    }

    if (!['student', 'staff'].includes(id_type)) {
      throw new AppError('ID type must be either student or staff.', 422, 'VALIDATION_ERROR');
    }

    if (!id_number || typeof id_number !== 'string' || !ID_NUMBER_REGEX.test(id_number.trim())) {
      throw new AppError(
        'ID number must be 3 to 30 characters using letters, digits, / and - only.',
        422,
        'VALIDATION_ERROR'
      );
    }

    if (id_checked !== true) {
      throw new AppError(
        'Staff must confirm that the original ID card was checked.',
        400,
        'BAD_REQUEST'
      );
    }

    const formattedPhone = formatPhone(phone.trim());
    const cleanIdNumber = id_number.trim();

    // Check duplicate phone
    const existing = await db('mothers').where('phone', formattedPhone).first();
    if (existing) {
      throw new AppError(
        'A patient with this phone number is already registered. Please search for her instead.',
        409,
        'CONFLICT'
      );
    }

    // Check duplicate ID number (case-insensitive)
    const existingId = await db('mothers')
      .whereRaw('LOWER(id_number) = LOWER(?)', [cleanIdNumber])
      .select('id')
      .first();
    if (existingId) {
      throw new AppError(
        'A patient with this ID number is already registered. Please search for her instead.',
        409,
        'CONFLICT'
      );
    }

    const trimmedHospitalId =
      hospital_id && typeof hospital_id === 'string' && hospital_id.trim() ? hospital_id.trim() : null;
    const trimmedHmoNumber =
      hmo_number && typeof hmo_number === 'string' && hmo_number.trim() ? hmo_number.trim() : null;

    // Create unusable random password hash so account cannot be logged in until activated
    const randomSecret = crypto.randomBytes(32).toString('hex');
    const password_hash = await bcrypt.hash(randomSecret, 10);

    const id = generateId();
    const now = new Date();

    await db('mothers').insert({
      id,
      name: name.trim(),
      phone: formattedPhone,
      hospital_id: trimmedHospitalId,
      hmo_number: trimmedHmoNumber,
      id_type,
      id_number: cleanIdNumber,
      password_hash,
      is_verified: true,
      verification_status: 'verified',
      verified_by: req.user.id,
      verified_at: now,
      consent_at: now,
      registered_by_staff: true,
      created_at: now,
    });

    // Audit log
    await db('audit_logs').insert({
      id: generateId(),
      user_id: req.user.id,
      action: 'CREATE_MOTHER_BY_STAFF',
      details: JSON.stringify({ staffId: req.user.id, motherId: id, id_type }),
      created_at: now,
    });

    res.status(201).json({
      success: true,
      message: 'Patient registered successfully.',
      data: {
        id,
        name: name.trim(),
        phone: formattedPhone,
        hospital_id: trimmedHospitalId,
        hmo_number: trimmedHmoNumber,
        id_type,
        id_number: cleanIdNumber,
        verification_status: 'verified',
        verified_by: req.user.id,
        verified_at: now,
        registered_by_staff: true,
        created_at: now,
      },
    });
  } catch (error) {
    if (isDuplicateIdNumberError(error)) {
      return next(
        new AppError(
          'A patient with this ID number is already registered. Please search for her instead.',
          409,
          'CONFLICT'
        )
      );
    }
    next(error);
  }
};

module.exports = {
  getProfile,
  updateProfile,
  getPendingVerifications,
  verifyMother,
  rejectMother,
  issueActivationCode,
  getMotherById,
  searchMothers,
  registerMotherByStaff,
};

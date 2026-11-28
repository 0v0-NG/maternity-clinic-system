const db = require('../config/database');
const {
  generateId,
  isWithinCutoff,
  generateQueueNumber,
  getLagosToday,
  isWithinCutoffLagos,
  parseLagosDateTime,
} = require('../utils/helpers');
const smsService = require('../services/sms.service');
const config = require('../config');
const { AppError } = require('../middleware/errorHandler');

/**
 * Validate booking type and babies according to clinic rules.
 * - Antenatal Clinic accepts "mother" only.
 * - Postnatal Clinic accepts "mother", "baby", or "both".
 * - Anything else is refused with 400 BOOKING_TYPE_INVALID.
 * - baby_ids must belong to the mother and are required for "baby" and "both".
 */
const validateBookingTypeAndBabies = async (trx, clinic, booking_type, baby_ids, mother_id) => {
  const type = booking_type || 'mother';
  if (!['mother', 'baby', 'both'].includes(type)) {
    throw new AppError('Invalid booking type.', 400, 'BOOKING_TYPE_INVALID');
  }

  const clinicName = (clinic && clinic.name) ? clinic.name.toLowerCase() : '';
  const isPostnatal = clinicName.includes('postnatal') || clinicName.includes('pnc');
  const isAntenatal = clinicName.includes('antenatal') || clinicName.includes('anc');

  if (isAntenatal || !isPostnatal) {
    if (type !== 'mother') {
      throw new AppError('Antenatal Clinic accepts booking_type "mother" only.', 400, 'BOOKING_TYPE_INVALID');
    }
  } else {
    if (!['mother', 'baby', 'both'].includes(type)) {
      throw new AppError('Postnatal Clinic accepts booking_type "mother", "baby", or "both".', 400, 'BOOKING_TYPE_INVALID');
    }
  }

  if (['baby', 'both'].includes(type)) {
    if (!baby_ids || !Array.isArray(baby_ids) || baby_ids.length === 0) {
      throw new AppError('baby_ids are required when booking for "baby" or "both".', 400, 'BOOKING_TYPE_INVALID');
    }

    const validBabies = await trx('babies')
      .whereIn('id', baby_ids)
      .where('mother_id', mother_id)
      .select('id');

    if (validBabies.length !== baby_ids.length) {
      throw new AppError('One or more selected babies do not belong to this mother.', 400, 'BOOKING_TYPE_INVALID');
    }
  }

  return type;
};

/**
 * Ensure a mother's account has completed in-person ID verification before booking/rescheduling.
 */
const assertMotherVerified = (mother, callerRole) => {
  if (!mother) {
    throw new AppError('Mother not found.', 404, 'NOT_FOUND');
  }
  if (mother.verification_status !== 'verified') {
    if (callerRole === 'mother') {
      if (mother.verification_status === 'rejected') {
        const reasonPart = mother.verification_note ? `: ${mother.verification_note}` : '';
        throw new AppError(
          `Your account verification was rejected${reasonPart}. Please visit the clinic registration desk.`,
          403,
          'ACCOUNT_NOT_VERIFIED'
        );
      }
      throw new AppError(
        'Your account is waiting for verification. Please bring your student or staff ID card to the clinic registration desk.',
        403,
        'ACCOUNT_NOT_VERIFIED'
      );
    }
    throw new AppError(
      'This mother account is not verified yet. Please verify her student or staff ID at the front desk first.',
      403,
      'ACCOUNT_NOT_VERIFIED'
    );
  }
};

/**
 * Book a new appointment.
 * POST /api/appointments
 */
const bookAppointment = async (req, res, next) => {
  try {
    const { slot_id, clinic_id, booking_type, baby_ids } = req.body;
    const mother_id = req.user.role === 'mother' ? req.user.id : req.body.mother_id;

    // Use a transaction with row-level locking to prevent double-booking
    const result = await db.transaction(async (trx) => {
      // 1. Lock the mother's row first to serialize concurrent requests from the same mother
      const motherLock = await trx('mothers')
        .where('id', mother_id)
        .forUpdate()
        .first();

      assertMotherVerified(motherLock, req.user.role);

      // 2. Lock the slot row
      const slot = await trx('schedule_slots')
        .where('id', slot_id)
        .forUpdate()
        .first();

      if (!slot) throw new AppError('Slot not found.', 404, 'NOT_FOUND');
      if (slot.is_blocked) throw new AppError('This slot is blocked.', 400, 'BAD_REQUEST');

      // 3. Fetch clinic and validate booking type and babies
      const clinic = await trx('clinics').where('id', clinic_id).first();
      if (!clinic) throw new AppError('Clinic not found.', 404, 'NOT_FOUND');

      const effectiveBookingType = await validateBookingTypeAndBabies(trx, clinic, booking_type, baby_ids, mother_id);

      // Reject mothers attempting to book reserved walk-in slots
      if (slot.is_walkin && req.user.role === 'mother') {
        throw new AppError('This slot is reserved for walk-in patients.', 400, 'SLOT_RESERVED');
      }

      // Reject booking into slots that have already passed in Africa/Lagos time
      const slotStartTime = parseLagosDateTime(slot.slot_date, slot.start_time);
      const slotEndTime = parseLagosDateTime(slot.slot_date, slot.end_time);
      const nowMs = Date.now();

      if (req.user.role === 'mother') {
        if (slotStartTime.getTime() <= nowMs) {
          throw new AppError('Cannot book a slot whose start time has already passed.', 400, 'SLOT_PAST');
        }
      } else {
        // Staff booking (e.g. walk-ins): allowed on today's slots that have not ended
        if (slotEndTime.getTime() <= nowMs) {
          throw new AppError('Cannot book a slot that has already ended.', 400, 'SLOT_PAST');
        }
      }

      // Check if slot is already taken by any non-cancelled appointment
      const existingBooking = await trx('appointments')
        .where('slot_id', slot_id)
        .where('status', '!=', 'cancelled')
        .first();

      if (existingBooking) {
        throw new AppError('This slot is already booked. Please choose another.', 409, 'SLOT_TAKEN');
      }

      // Check if mother already has an overlapping appointment
      const overlapping = await trx('appointments')
        .join('schedule_slots', 'appointments.slot_id', 'schedule_slots.id')
        .where('appointments.mother_id', mother_id)
        .where('schedule_slots.slot_date', slot.slot_date)
        .where('appointments.status', '!=', 'cancelled')
        .where(function () {
          this.where('schedule_slots.start_time', '<', slot.end_time)
            .andWhere('schedule_slots.end_time', '>', slot.start_time);
        })
        .first();

      if (overlapping) {
        throw new AppError('You already have an appointment during this time.', 409, 'OVERLAP');
      }

      // Create the appointment
      const appointmentId = generateId();
      const apptTime = parseLagosDateTime(slot.slot_date, slot.start_time);
      const isLessThan24hAhead = (apptTime.getTime() - Date.now()) < 24 * 60 * 60 * 1000;

      await trx('appointments')
        .insert({
          id: appointmentId,
          mother_id,
          clinic_id,
          staff_id: slot.staff_id,
          slot_id,
          status: 'booked',
          booking_type: effectiveBookingType,
          booked_at: new Date(),
          reminder_24h_sent: isLessThan24hAhead,
          reminder_2h_sent: false,
        });

      const appointment = await trx('appointments').where('id', appointmentId).first();

      // Link babies if booking includes baby
      if (baby_ids && baby_ids.length > 0 && ['baby', 'both'].includes(effectiveBookingType)) {
        const babyLinks = baby_ids.map((babyId) => ({
          appointment_id: appointmentId,
          baby_id: babyId,
        }));
        await trx('appointment_babies').insert(babyLinks);
      }

      return appointment;
    });

    // Send confirmation SMS
    const mother = await db('mothers').where('id', mother_id).first();
    const clinic = await db('clinics').where('id', clinic_id).first();
    const slot = await db('schedule_slots').where('id', slot_id).first();

    try {
      await smsService.sendBookingConfirmation(mother.phone, {
        clinicName: clinic.name,
        date: slot.slot_date,
        time: slot.start_time,
        bookingFor: booking_type,
      });
    } catch (smsErr) {
      console.error('[Appointment] SMS confirmation failed:', smsErr.message);
    }

    // Audit log
    await db('audit_logs').insert({
      id: generateId(),
      user_id: req.user.id,
      action: 'BOOK_APPOINTMENT',
      details: JSON.stringify({ appointmentId: result.id, clinic_id, slot_id }),
      created_at: new Date(),
    });

    res.status(201).json({
      success: true,
      message: 'Appointment booked successfully.',
      data: result,
    });
  } catch (error) {
    if (
      error.code === '23505' ||
      error.code === 'SQLITE_CONSTRAINT' ||
      error.code === 'SQLITE_CONSTRAINT_UNIQUE' ||
      (error.message && (
        error.message.includes('idx_appointments_slot_active') ||
        error.message.includes('appointments.slot_id') ||
        error.message.includes('UNIQUE constraint failed') ||
        error.message.includes('unique constraint')
      ))
    ) {
      return next(new AppError('This slot is already booked. Please choose another.', 409, 'SLOT_TAKEN'));
    }
    next(error);
  }
};

/**
 * Get the logged-in mother's appointments (or staff query).
 * GET /api/appointments?view=upcoming|past
 */
const getMyAppointments = async (req, res, next) => {
  try {
    const userId = req.user.id;
    const { status, upcoming, view, date, clinic_id } = req.query;
    const isStaff = ['front_desk', 'midwife', 'doctor', 'admin'].includes(req.user.role);

    let query = db('appointments')
      .join('schedule_slots', 'appointments.slot_id', 'schedule_slots.id')
      .join('clinics', 'appointments.clinic_id', 'clinics.id')
      .leftJoin('staff', 'appointments.staff_id', 'staff.id');

    if (isStaff) {
      query = query.join('mothers', 'appointments.mother_id', 'mothers.id');
    }

    if (req.user.role === 'mother') {
      query = query.where('appointments.mother_id', userId);
    } else if (req.query.mother_id) {
      query = query.where('appointments.mother_id', req.query.mother_id);
    }

    const selectFields = [
      'appointments.*',
      'schedule_slots.slot_date',
      'schedule_slots.start_time',
      'schedule_slots.end_time',
      'clinics.name as clinic_name',
      'staff.name as staff_name',
    ];

    if (isStaff) {
      selectFields.push(
        'mothers.name as mother_name',
        'mothers.phone as mother_phone',
        'mothers.hospital_id as mother_hospital_id',
        'mothers.hmo_number as mother_hmo_number',
        'mothers.id_number as mother_id_number',
        'mothers.id_type as mother_id_type',
        'mothers.verification_status as mother_verification_status'
      );
    }

    query = query.select(selectFields);

    if (clinic_id) {
      query = query.where('appointments.clinic_id', clinic_id);
    }

    if (date) {
      query = query.where('schedule_slots.slot_date', date);
    } else {
      // Determine view: 'upcoming' (default) vs 'past'
      const isPast = view === 'past' || upcoming === 'false';
      const today = getLagosToday();

      if (isPast) {
        // Past returns attended ('completed'), cancelled, and no-show appointments, or past dates
        query = query.where(function () {
          this.whereIn('appointments.status', ['completed', 'cancelled', 'no_show'])
            .orWhere('schedule_slots.slot_date', '<', today);
        });
      } else {
        // Default: upcoming appointments (active/booked from today forward)
        query = query.where(function () {
          this.whereNotIn('appointments.status', ['completed', 'cancelled', 'no_show'])
            .andWhere('schedule_slots.slot_date', '>=', today);
        });
      }
    }

    if (status) query = query.where('appointments.status', status);

    // Order newest first
    query = query
      .orderBy('schedule_slots.slot_date', 'desc')
      .orderBy('schedule_slots.start_time', 'desc');

    const appointments = await query;

    // Get linked babies for each appointment
    for (const appt of appointments) {
      appt.late_arrival = Boolean(appt.late_arrival);
      appt.babies = await db('appointment_babies')
        .join('babies', 'appointment_babies.baby_id', 'babies.id')
        .where('appointment_babies.appointment_id', appt.id)
        .select('babies.id', 'babies.name');
    }

    res.json({ success: true, data: appointments });
  } catch (error) {
    next(error);
  }
};

/**
 * Get a single appointment by ID.
 * GET /api/appointments/:id
 */
const getAppointment = async (req, res, next) => {
  try {
    const isStaff = ['front_desk', 'midwife', 'doctor', 'admin'].includes(req.user.role);

    let query = db('appointments')
      .join('schedule_slots', 'appointments.slot_id', 'schedule_slots.id')
      .join('clinics', 'appointments.clinic_id', 'clinics.id')
      .leftJoin('staff', 'appointments.staff_id', 'staff.id');

    if (isStaff) {
      query = query.join('mothers', 'appointments.mother_id', 'mothers.id');
    }

    query = query.where('appointments.id', req.params.id);

    const selectFields = [
      'appointments.*',
      'schedule_slots.slot_date',
      'schedule_slots.start_time',
      'schedule_slots.end_time',
      'clinics.name as clinic_name',
      'staff.name as staff_name',
    ];

    if (isStaff) {
      selectFields.push(
        'mothers.name as mother_name',
        'mothers.phone as mother_phone',
        'mothers.hospital_id as mother_hospital_id',
        'mothers.hmo_number as mother_hmo_number',
        'mothers.id_number as mother_id_number',
        'mothers.id_type as mother_id_type',
        'mothers.verification_status as mother_verification_status'
      );
    }

    const appointment = await query.select(selectFields).first();

    if (!appointment) throw new AppError('Appointment not found.', 404, 'NOT_FOUND');

    // Check access: mother can only see her own, staff can see all
    if (req.user.role === 'mother' && appointment.mother_id !== req.user.id) {
      throw new AppError('Access denied.', 403, 'FORBIDDEN');
    }

    appointment.late_arrival = Boolean(appointment.late_arrival);

    appointment.babies = await db('appointment_babies')
      .join('babies', 'appointment_babies.baby_id', 'babies.id')
      .where('appointment_babies.appointment_id', appointment.id)
      .select('babies.id', 'babies.name');

    res.json({ success: true, data: appointment });
  } catch (error) {
    next(error);
  }
};

/**
 * Reschedule an appointment to a new slot.
 * PUT /api/appointments/:id/reschedule
 */
const rescheduleAppointment = async (req, res, next) => {
  try {
    const { new_slot_id } = req.body;

    const appointment = await db('appointments').where('id', req.params.id).first();
    if (!appointment) throw new AppError('Appointment not found.', 404, 'NOT_FOUND');
    if (req.user.role === 'mother' && appointment.mother_id !== req.user.id) {
      throw new AppError('Access denied.', 403, 'FORBIDDEN');
    }

    const motherRecord = await db('mothers').where('id', appointment.mother_id).first();
    assertMotherVerified(motherRecord, req.user.role);

    if (appointment.status !== 'booked') throw new AppError('Only booked appointments can be rescheduled.', 400, 'BAD_REQUEST');

    // Check cutoff
    const slot = await db('schedule_slots').where('id', appointment.slot_id).first();
    if (!isWithinCutoffLagos(slot.slot_date, slot.start_time, config.cancelCutoffHours)) {
      throw new AppError(`Cannot reschedule within ${config.cancelCutoffHours} hours of the appointment.`, 400, 'CUTOFF_PASSED');
    }

    // Book the new slot (with locking)
    await db.transaction(async (trx) => {
      // 1. Lock the mother's row first to serialize concurrent requests
      const motherLock = await trx('mothers').where('id', appointment.mother_id).forUpdate().first();
      assertMotherVerified(motherLock, req.user.role);

      // 2. Lock the new slot row
      const newSlot = await trx('schedule_slots').where('id', new_slot_id).forUpdate().first();
      if (!newSlot) throw new AppError('New slot not found.', 404, 'NOT_FOUND');
      if (newSlot.is_blocked) throw new AppError('This slot is blocked.', 400, 'BAD_REQUEST');
      if (newSlot.is_walkin && req.user.role === 'mother') {
        throw new AppError('This slot is reserved for walk-in patients.', 400, 'SLOT_RESERVED');
      }

      // 3. Fetch target clinic and validate booking type and baby_ids per clinic rules
      const targetClinic = await trx('clinics').where('id', newSlot.clinic_id).first();
      if (!targetClinic) throw new AppError('Clinic not found.', 404, 'NOT_FOUND');

      const targetBookingType = req.body.booking_type || appointment.booking_type;
      let targetBabyIds = req.body.baby_ids;

      if (!targetBabyIds && ['baby', 'both'].includes(targetBookingType)) {
        const existingBabies = await trx('appointment_babies')
          .where('appointment_id', appointment.id)
          .select('baby_id');
        targetBabyIds = existingBabies.map((b) => b.baby_id);
      }

      const effectiveType = await validateBookingTypeAndBabies(
        trx,
        targetClinic,
        targetBookingType,
        targetBabyIds,
        appointment.mother_id
      );

      // Reject rescheduling into slots that have already passed in Africa/Lagos time
      const newSlotStartTime = parseLagosDateTime(newSlot.slot_date, newSlot.start_time);
      const newSlotEndTime = parseLagosDateTime(newSlot.slot_date, newSlot.end_time);
      const nowMs = Date.now();

      if (req.user.role === 'mother') {
        if (newSlotStartTime.getTime() <= nowMs) {
          throw new AppError('Cannot reschedule into a slot whose start time has already passed.', 400, 'SLOT_PAST');
        }
      } else {
        if (newSlotEndTime.getTime() <= nowMs) {
          throw new AppError('Cannot reschedule into a slot that has already ended.', 400, 'SLOT_PAST');
        }
      }

      const taken = await trx('appointments')
        .where('slot_id', new_slot_id)
        .where('status', '!=', 'cancelled')
        .first();
      if (taken) throw new AppError('New slot is already booked.', 409, 'SLOT_TAKEN');

      // Check overlapping appointment on the new slot date/time
      const overlapping = await trx('appointments')
        .join('schedule_slots', 'appointments.slot_id', 'schedule_slots.id')
        .where('appointments.mother_id', appointment.mother_id)
        .where('appointments.id', '!=', req.params.id)
        .where('schedule_slots.slot_date', newSlot.slot_date)
        .where('appointments.status', '!=', 'cancelled')
        .where(function () {
          this.where('schedule_slots.start_time', '<', newSlot.end_time)
            .andWhere('schedule_slots.end_time', '>', newSlot.start_time);
        })
        .first();

      if (overlapping) {
        throw new AppError('You already have an appointment during this time.', 409, 'OVERLAP');
      }

      await trx('appointments')
        .where('id', req.params.id)
        .update({
          slot_id: new_slot_id,
          clinic_id: newSlot.clinic_id,
          booking_type: effectiveType,
          staff_id: newSlot.staff_id,
          reminder_24h_sent: false,
          reminder_2h_sent: false,
          updated_at: new Date(),
        });

      if (req.body.baby_ids && Array.isArray(req.body.baby_ids)) {
        await trx('appointment_babies').where('appointment_id', req.params.id).del();
        if (['baby', 'both'].includes(effectiveType)) {
          const links = req.body.baby_ids.map((bId) => ({
            appointment_id: req.params.id,
            baby_id: bId,
          }));
          await trx('appointment_babies').insert(links);
        }
      }
    });

    // Send confirmation SMS
    const mother = await db('mothers').where('id', appointment.mother_id).first();
    const newSlot = await db('schedule_slots').where('id', new_slot_id).first();
    const clinic = await db('clinics').where('id', appointment.clinic_id).first();

    try {
      await smsService.sendSMS(
        mother.phone,
        `Your ${clinic.name} appointment has been rescheduled to ${newSlot.slot_date} at ${newSlot.start_time}.`
      );
    } catch (smsErr) {
      console.error('[Appointment] Reschedule SMS failed:', smsErr.message);
    }

    // Audit log
    await db('audit_logs').insert({
      id: generateId(),
      user_id: req.user.id,
      action: 'RESCHEDULE_APPOINTMENT',
      details: JSON.stringify({ appointmentId: req.params.id, old_slot_id: appointment.slot_id, new_slot_id }),
      created_at: new Date(),
    });

    res.json({ success: true, message: 'Appointment rescheduled successfully.' });
  } catch (error) {
    if (
      error.code === '23505' ||
      error.code === 'SQLITE_CONSTRAINT' ||
      error.code === 'SQLITE_CONSTRAINT_UNIQUE' ||
      (error.message && (
        error.message.includes('idx_appointments_slot_active') ||
        error.message.includes('appointments.slot_id') ||
        error.message.includes('UNIQUE constraint failed') ||
        error.message.includes('unique constraint')
      ))
    ) {
      return next(new AppError('New slot is already booked.', 409, 'SLOT_TAKEN'));
    }
    next(error);
  }
};

/**
 * Cancel an appointment.
 * PUT /api/appointments/:id/cancel
 */
const cancelAppointment = async (req, res, next) => {
  try {
    const appointment = await db('appointments').where('id', req.params.id).first();
    if (!appointment) throw new AppError('Appointment not found.', 404, 'NOT_FOUND');
    if (req.user.role === 'mother' && appointment.mother_id !== req.user.id) {
      throw new AppError('Access denied.', 403, 'FORBIDDEN');
    }
    if (appointment.status !== 'booked') throw new AppError('Only booked appointments can be cancelled.', 400, 'BAD_REQUEST');

    const slot = await db('schedule_slots').where('id', appointment.slot_id).first();
    if (!isWithinCutoffLagos(slot.slot_date, slot.start_time, config.cancelCutoffHours)) {
      throw new AppError(`Cannot cancel within ${config.cancelCutoffHours} hours of the appointment.`, 400, 'CUTOFF_PASSED');
    }

    await db('appointments')
      .where('id', req.params.id)
      .update({ status: 'cancelled', updated_at: new Date() });

    // Send SMS
    const mother = await db('mothers').where('id', appointment.mother_id).first();
    const clinic = await db('clinics').where('id', appointment.clinic_id).first();
    try {
      await smsService.sendSMS(
        mother.phone,
        `Your ${clinic.name} appointment on ${slot.slot_date} at ${slot.start_time} has been cancelled.`
      );
    } catch (smsErr) {
      console.error('[Appointment] Cancel SMS failed:', smsErr.message);
    }

    // Audit log
    await db('audit_logs').insert({
      id: generateId(),
      user_id: req.user.id,
      action: 'CANCEL_APPOINTMENT',
      details: JSON.stringify({ appointmentId: req.params.id, slot_id: appointment.slot_id }),
      created_at: new Date(),
    });

    res.json({ success: true, message: 'Appointment cancelled.' });
  } catch (error) {
    next(error);
  }
};

/**
 * Check in a patient (front desk).
 * POST /api/appointments/:id/checkin
 */
const checkIn = async (req, res, next) => {
  try {
    const appointment = await db('appointments')
      .join('clinics', 'appointments.clinic_id', 'clinics.id')
      .join('schedule_slots', 'appointments.slot_id', 'schedule_slots.id')
      .where('appointments.id', req.params.id)
      .select(
        'appointments.*',
        'clinics.name as clinic_name',
        'schedule_slots.slot_date',
        'schedule_slots.start_time',
        'schedule_slots.end_time'
      )
      .first();

    if (!appointment) throw new AppError('Appointment not found.', 404, 'NOT_FOUND');

    // On a different date, or if the appointment is cancelled or already checked in: refuse (CHECKIN_NOT_ALLOWED)
    const today = getLagosToday();
    if (appointment.status !== 'booked' || appointment.slot_date !== today) {
      throw new AppError('Check-in is not allowed for this appointment.', 400, 'CHECKIN_NOT_ALLOWED');
    }

    // Determine late arrival: up to start_time + grace is normal, after that is flagged late_arrival = true
    const slotStart = parseLagosDateTime(appointment.slot_date, appointment.start_time);
    const graceMs = config.lateGraceMinutes * 60 * 1000;
    const graceCutoff = slotStart.getTime() + graceMs;
    const now = new Date();
    const isLate = now.getTime() > graceCutoff;

    // Count today's check-ins for this clinic to generate queue number
    // Counts all checked-in appointments today (whereNotNull checked_in_at) so late arrivals always go to the end
    const checkedInCount = await db('appointments')
      .join('schedule_slots', 'appointments.slot_id', 'schedule_slots.id')
      .where('appointments.clinic_id', appointment.clinic_id)
      .where('schedule_slots.slot_date', today)
      .whereNotNull('appointments.checked_in_at')
      .count('* as count')
      .first();

    const prefix = appointment.clinic_name.includes('Antenatal') ? 'ANC' : 'PNC';
    const queueNumber = generateQueueNumber(prefix, parseInt(checkedInCount.count));

    await db('appointments')
      .where('id', req.params.id)
      .update({
        status: 'checked_in',
        queue_number: queueNumber,
        late_arrival: isLate,
        checked_in_at: now.toISOString(),
        updated_at: now.toISOString(),
      });

    // Audit log with late_arrival flag
    await db('audit_logs').insert({
      id: generateId(),
      user_id: req.user.id,
      action: 'CHECKIN_PATIENT',
      details: JSON.stringify({
        appointmentId: req.params.id,
        queueNumber,
        late_arrival: isLate,
      }),
      created_at: now,
    });

    res.json({
      success: true,
      message: 'Patient checked in.',
      data: {
        appointmentId: req.params.id,
        queueNumber,
        status: 'checked_in',
        checked_in_at: now,
        late_arrival: isLate,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Update visit status (midwife/doctor).
 * PUT /api/appointments/:id/status
 */
const updateStatus = async (req, res, next) => {
  try {
    const { status } = req.body;
    const allowedStatuses = ['waiting', 'in_consultation', 'completed', 'no_show'];

    if (!allowedStatuses.includes(status)) {
      throw new AppError(`Status must be one of: ${allowedStatuses.join(', ')}`, 400, 'BAD_REQUEST');
    }

    // Front desk role check: front_desk may only set 'no_show'.
    // Midwife, doctor, and admin can set waiting, in_consultation, completed, and no_show.
    if (req.user.role === 'front_desk' && status !== 'no_show') {
      throw new AppError('Front desk staff can only mark appointments as no-show.', 403, 'FORBIDDEN');
    }

    const appointment = await db('appointments')
      .join('schedule_slots', 'appointments.slot_id', 'schedule_slots.id')
      .where('appointments.id', req.params.id)
      .select('appointments.*', 'schedule_slots.slot_date', 'schedule_slots.start_time')
      .first();

    if (!appointment) throw new AppError('Appointment not found.', 404, 'NOT_FOUND');

    if (status === 'no_show') {
      // Allowed only for appointments never checked in (status must be 'booked')
      if (appointment.status !== 'booked') {
        throw new AppError('Only appointments that were never checked in can be marked as no-show.', 400, 'BAD_REQUEST');
      }

      // Allowed only after start_time + grace in Africa/Lagos
      const slotStart = parseLagosDateTime(appointment.slot_date, appointment.start_time);
      const graceMs = config.lateGraceMinutes * 60 * 1000;
      const graceCutoff = slotStart.getTime() + graceMs;
      const now = new Date();

      if (now.getTime() <= graceCutoff) {
        throw new AppError('Cannot mark appointment as no-show before the grace period has expired.', 400, 'NO_SHOW_TOO_EARLY');
      }
    }

    await db('appointments')
      .where('id', req.params.id)
      .update({ status, updated_at: new Date() });

    // Audit log
    await db('audit_logs').insert({
      id: generateId(),
      user_id: req.user.id,
      action: 'UPDATE_APPOINTMENT_STATUS',
      details: JSON.stringify({ appointmentId: req.params.id, previous_status: appointment.status, status }),
      created_at: new Date(),
    });

    res.json({ success: true, message: `Appointment status updated to ${status}.` });
  } catch (error) {
    next(error);
  }
};

/**
 * Book a follow-up appointment (staff).
 * POST /api/appointments/follow-up
 */
const bookFollowUp = async (req, res, next) => {
  try {
    const { mother_id, clinic_id, slot_id, booking_type, baby_ids } = req.body;

    // Reuse the booking logic
    req.body = { mother_id, clinic_id, slot_id, booking_type, baby_ids };
    return bookAppointment(req, res, next);
  } catch (error) {
    next(error);
  }
};

module.exports = {
  bookAppointment,
  getMyAppointments,
  getAppointment,
  rescheduleAppointment,
  cancelAppointment,
  checkIn,
  updateStatus,
  bookFollowUp,
};

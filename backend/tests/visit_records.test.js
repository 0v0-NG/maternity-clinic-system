const request = require('supertest');
const bcrypt = require('bcryptjs');
const { v4: uuidv4 } = require('uuid');
const app = require('../src/app');
const db = require('../src/config/database');
const { getLagosToday } = require('../src/utils/helpers');

jest.setTimeout(30000);

describe('Confidential Antenatal Visit Records (Med. 88A)', () => {
  const originalFlag = process.env.VISIT_RECORDS_ENABLED;

  let ancClinicId, pncClinicId;
  let midwifeId, doctorId, frontDeskId, adminId;
  let motherId;
  let slot1Id, slot2Id, slotBookedId, slotPncId;
  let ancCompletedApptId, ancInConsultApptId, ancBookedApptId, pncInConsultApptId;
  let createdRecord1Id, createdRecord2Id;

  let midwifeToken, doctorToken, frontDeskToken, adminToken, motherToken;

  const phoneMidwife = `+23489${Math.floor(10000000 + Math.random() * 89999999)}`;
  const phoneDoctor = `+23489${Math.floor(10000000 + Math.random() * 89999999)}`;
  const phoneFrontDesk = `+23489${Math.floor(10000000 + Math.random() * 89999999)}`;
  const phoneAdmin = `+23489${Math.floor(10000000 + Math.random() * 89999999)}`;
  const phoneMother = `+23489${Math.floor(10000000 + Math.random() * 89999999)}`;
  const dummyIdNum = `VR-DUMMY-${Math.floor(1000 + Math.random() * 8999)}`;

  const today = getLagosToday();
  const slot1Date = '2026-12-01';
  const slot2Date = '2026-12-08';

  const sentinelFundalCreate = 'DUMMY_FH_SECRET_28W';
  const sentinelRemarksCreate = 'DUMMY_REMARK_SECRET_INITIAL';
  const sentinelWeightUpdate = 'DUMMY_WT_SECRET_64KG';
  const sentinelRemarksUpdate = 'DUMMY_REMARK_SECRET_UPDATED';
  const sentinelSecondFundal = 'DUMMY_FH_SECRET_30W';

  const loginStaff = async (phone, password = 'password123') => {
    const res = await request(app).post('/api/auth/login').send({ phone, password });
    return res.body.data.token;
  };

  beforeAll(async () => {
    await db.migrate.latest();

    const passwordHash = await bcrypt.hash('password123', 10);

    ancClinicId = uuidv4();
    pncClinicId = uuidv4();
    await db('clinics').insert([
      {
        id: ancClinicId,
        name: 'Antenatal Visit Test Clinic',
        slot_duration_min: 20,
        walkin_reserve_pct: 0.2,
        has_visit_record: true,
      },
      {
        id: pncClinicId,
        name: 'Postnatal Visit Test Clinic',
        slot_duration_min: 30,
        walkin_reserve_pct: 0.2,
        has_visit_record: false,
      },
    ]);

    midwifeId = uuidv4();
    doctorId = uuidv4();
    frontDeskId = uuidv4();
    adminId = uuidv4();
    await db('staff').insert([
      { id: midwifeId, name: 'Nurse Fatima', role: 'midwife', phone: phoneMidwife, password_hash: passwordHash },
      { id: doctorId, name: 'Dr. Adebayo', role: 'doctor', phone: phoneDoctor, password_hash: passwordHash },
      { id: frontDeskId, name: 'Mr. Chukwu', role: 'front_desk', phone: phoneFrontDesk, password_hash: passwordHash },
      { id: adminId, name: 'Admin User', role: 'admin', phone: phoneAdmin, password_hash: passwordHash },
    ]);

    motherId = uuidv4();
    await db('mothers').insert({
      id: motherId,
      phone: phoneMother,
      name: 'Dummy Visit Patient',
      password_hash: passwordHash,
      id_type: 'student',
      id_number: dummyIdNum,
      verification_status: 'verified',
      verified_by: frontDeskId,
      verified_at: new Date(),
      is_verified: true,
      consent_at: new Date(),
      role: 'mother',
    });

    slot1Id = uuidv4();
    slot2Id = uuidv4();
    slotBookedId = uuidv4();
    slotPncId = uuidv4();

    await db('schedule_slots').insert([
      {
        id: slot1Id,
        clinic_id: ancClinicId,
        staff_id: midwifeId,
        slot_date: slot1Date,
        start_time: '09:00',
        end_time: '09:20',
        is_walkin: false,
        is_blocked: false,
      },
      {
        id: slot2Id,
        clinic_id: ancClinicId,
        staff_id: doctorId,
        slot_date: slot2Date,
        start_time: '09:20',
        end_time: '09:40',
        is_walkin: false,
        is_blocked: false,
      },
      {
        id: slotBookedId,
        clinic_id: ancClinicId,
        staff_id: midwifeId,
        slot_date: today,
        start_time: '10:00',
        end_time: '10:20',
        is_walkin: false,
        is_blocked: false,
      },
      {
        id: slotPncId,
        clinic_id: pncClinicId,
        staff_id: doctorId,
        slot_date: today,
        start_time: '11:00',
        end_time: '11:30',
        is_walkin: false,
        is_blocked: false,
      },
    ]);

    ancCompletedApptId = uuidv4();
    ancInConsultApptId = uuidv4();
    ancBookedApptId = uuidv4();
    pncInConsultApptId = uuidv4();

    await db('appointments').insert([
      {
        id: ancCompletedApptId,
        mother_id: motherId,
        clinic_id: ancClinicId,
        staff_id: midwifeId,
        slot_id: slot1Id,
        status: 'completed',
        booking_type: 'mother',
        queue_number: 'ANC-001',
        checked_in_at: new Date(),
      },
      {
        id: ancInConsultApptId,
        mother_id: motherId,
        clinic_id: ancClinicId,
        staff_id: doctorId,
        slot_id: slot2Id,
        status: 'in_consultation',
        booking_type: 'mother',
        queue_number: 'ANC-002',
        checked_in_at: new Date(),
      },
      {
        id: ancBookedApptId,
        mother_id: motherId,
        clinic_id: ancClinicId,
        staff_id: midwifeId,
        slot_id: slotBookedId,
        status: 'booked',
        booking_type: 'mother',
      },
      {
        id: pncInConsultApptId,
        mother_id: motherId,
        clinic_id: pncClinicId,
        staff_id: doctorId,
        slot_id: slotPncId,
        status: 'in_consultation',
        booking_type: 'mother',
        queue_number: 'PNC-001',
        checked_in_at: new Date(),
      },
    ]);

    midwifeToken = await loginStaff(phoneMidwife);
    doctorToken = await loginStaff(phoneDoctor);
    frontDeskToken = await loginStaff(phoneFrontDesk);
    adminToken = await loginStaff(phoneAdmin);
    motherToken = await loginStaff(phoneMother);
  });

  afterAll(async () => {
    if (originalFlag === undefined) {
      delete process.env.VISIT_RECORDS_ENABLED;
    } else {
      process.env.VISIT_RECORDS_ENABLED = originalFlag;
    }

    await db('audit_logs')
      .whereIn('user_id', [midwifeId, doctorId, frontDeskId, adminId, motherId])
      .del();
    await db('visit_records').where('mother_id', motherId).del();
    await db('appointments')
      .whereIn('id', [ancCompletedApptId, ancInConsultApptId, ancBookedApptId, pncInConsultApptId])
      .del();
    await db('schedule_slots')
      .whereIn('id', [slot1Id, slot2Id, slotBookedId, slotPncId])
      .del();
    await db('mothers').where('id', motherId).del();
    await db('staff').whereIn('id', [midwifeId, doctorId, frontDeskId, adminId]).del();
    await db('clinics').whereIn('id', [ancClinicId, pncClinicId]).del();

    await db.destroy();
  });

  describe('1. Feature switch (VISIT_RECORDS_ENABLED)', () => {
    it('returns features.visitRecords=false and 404 FEATURE_DISABLED across all endpoints when switch is off', async () => {
      process.env.VISIT_RECORDS_ENABLED = 'false';

      const infoRes = await request(app).get('/api/clinic-info');
      expect(infoRes.statusCode).toBe(200);
      expect(infoRes.body.data.features).toEqual({ visitRecords: false });

      const endpoints = [
        request(app)
          .post('/api/visit-records')
          .set('Authorization', `Bearer ${midwifeToken}`)
          .send({ appointment_id: ancInConsultApptId, weight: '60kg' }),
        request(app)
          .put(`/api/visit-records/${uuidv4()}`)
          .set('Authorization', `Bearer ${doctorToken}`)
          .send({ weight: '61kg' }),
        request(app)
          .get(`/api/visit-records?mother_id=${motherId}`)
          .set('Authorization', `Bearer ${midwifeToken}`),
        request(app)
          .get(`/api/visit-records/by-appointment/${ancCompletedApptId}`)
          .set('Authorization', `Bearer ${doctorToken}`),
      ];

      const responses = await Promise.all(endpoints);
      for (const res of responses) {
        expect(res.statusCode).toBe(404);
        expect(res.body.error.code).toBe('FEATURE_DISABLED');
      }
    });

    it('returns features.visitRecords=true on /api/clinic-info and exposes has_visit_record on clinics when enabled', async () => {
      process.env.VISIT_RECORDS_ENABLED = 'true';

      const infoRes = await request(app).get('/api/clinic-info');
      expect(infoRes.statusCode).toBe(200);
      expect(infoRes.body.data.features).toEqual({ visitRecords: true });

      const clinicsRes = await request(app).get('/api/clinics');
      expect(clinicsRes.statusCode).toBe(200);
      const anc = clinicsRes.body.data.find((c) => c.id === ancClinicId);
      const pnc = clinicsRes.body.data.find((c) => c.id === pncClinicId);
      expect(anc.has_visit_record).toBe(true);
      expect(pnc.has_visit_record).toBe(false);
    });
  });

  describe('2. Strict Confidentiality & Role Access Control (403 for non-clinical roles)', () => {
    beforeAll(() => {
      process.env.VISIT_RECORDS_ENABLED = 'true';
    });

    it('rejects unauthenticated requests with 401 and front_desk, admin, and mother with 403 FORBIDDEN on every endpoint', async () => {
      const unauth = await request(app).get(`/api/visit-records?mother_id=${motherId}`);
      expect(unauth.statusCode).toBe(401);

      const restrictedTokens = [frontDeskToken, adminToken, motherToken];
      for (const token of restrictedTokens) {
        const postRes = await request(app)
          .post('/api/visit-records')
          .set('Authorization', `Bearer ${token}`)
          .send({ appointment_id: ancInConsultApptId, weight: '62kg' });
        expect(postRes.statusCode).toBe(403);
        expect(postRes.body.error.code).toBe('FORBIDDEN');

        const putRes = await request(app)
          .put(`/api/visit-records/${uuidv4()}`)
          .set('Authorization', `Bearer ${token}`)
          .send({ weight: '63kg' });
        expect(putRes.statusCode).toBe(403);
        expect(putRes.body.error.code).toBe('FORBIDDEN');

        const listRes = await request(app)
          .get(`/api/visit-records?mother_id=${motherId}`)
          .set('Authorization', `Bearer ${token}`);
        expect(listRes.statusCode).toBe(403);
        expect(listRes.body.error.code).toBe('FORBIDDEN');

        const byApptRes = await request(app)
          .get(`/api/visit-records/by-appointment/${ancCompletedApptId}`)
          .set('Authorization', `Bearer ${token}`);
        expect(byApptRes.statusCode).toBe(403);
        expect(byApptRes.body.error.code).toBe('FORBIDDEN');
      }
    });
  });

  describe('3. Business Rules, Validation & Confidentiality', () => {
    beforeAll(() => {
      process.env.VISIT_RECORDS_ENABLED = 'true';
    });

    it('rejects empty fields, wrong appointment status, non-antenatal clinic, over-length fields, and return_date before visit date', async () => {
      const emptyRes = await request(app)
        .post('/api/visit-records')
        .set('Authorization', `Bearer ${midwifeToken}`)
        .send({ appointment_id: ancCompletedApptId, fundal_height: '   ', remarks: '' });
      expect(emptyRes.statusCode).toBe(422);
      expect(emptyRes.body.error.code).toBe('VALIDATION_ERROR');

      const bookedRes = await request(app)
        .post('/api/visit-records')
        .set('Authorization', `Bearer ${midwifeToken}`)
        .send({ appointment_id: ancBookedApptId, weight: '60kg' });
      expect(bookedRes.statusCode).toBe(400);

      const pncRes = await request(app)
        .post('/api/visit-records')
        .set('Authorization', `Bearer ${doctorToken}`)
        .send({ appointment_id: pncInConsultApptId, weight: '60kg' });
      expect(pncRes.statusCode).toBe(400);

      const earlyReturnRes = await request(app)
        .post('/api/visit-records')
        .set('Authorization', `Bearer ${midwifeToken}`)
        .send({
          appointment_id: ancCompletedApptId,
          weight: '60kg',
          return_date: '2026-11-30',
        });
      expect(earlyReturnRes.statusCode).toBe(422);
      expect(earlyReturnRes.body.error.message).toContain('not be before the appointment date');

      const tooLongShort = await request(app)
        .post('/api/visit-records')
        .set('Authorization', `Bearer ${midwifeToken}`)
        .send({
          appointment_id: ancCompletedApptId,
          fundal_height: 'X'.repeat(101),
        });
      expect(tooLongShort.statusCode).toBe(422);

      const tooLongRemarks = await request(app)
        .post('/api/visit-records')
        .set('Authorization', `Bearer ${midwifeToken}`)
        .send({
          appointment_id: ancCompletedApptId,
          remarks: 'Y'.repeat(501),
        });
      expect(tooLongRemarks.statusCode).toBe(422);
    });

    it('allows midwife and doctor to create/read/update, enforces one record per appointment, sorts newest first, logs zero values, and never leaks in other endpoints', async () => {
      const logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
      const errSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

      try {
        // 1. Midwife creates record for completed appointment (2026-12-01)
        const create1 = await request(app)
          .post('/api/visit-records')
          .set('Authorization', `Bearer ${midwifeToken}`)
          .send({
            appointment_id: ancCompletedApptId,
            fundal_height: sentinelFundalCreate,
            presentation_position: 'Cephalic LOA',
            presenting_part: 'Head',
            foetal_heart: '140 bpm',
            pb: '110/70',
            urine: 'Nil',
            weight: '63kg',
            h: '11.5 g/dL',
            remarks: sentinelRemarksCreate,
            return_date: '2026-12-15',
          });

        expect(create1.statusCode).toBe(201);
        expect(create1.body.data.visit_date).toBe(slot1Date);
        expect(create1.body.data.clinic_name).toBe('Antenatal Visit Test Clinic');
        expect(create1.body.data.recorded_by_initials).toBe('NF');
        expect(create1.body.data.fundal_height).toBe(sentinelFundalCreate);
        expect(create1.body.data.return_date).toBe('2026-12-15');
        createdRecord1Id = create1.body.data.id;

        // 2. Duplicate create for same appointment -> 409 CONFLICT
        const duplicateRes = await request(app)
          .post('/api/visit-records')
          .set('Authorization', `Bearer ${doctorToken}`)
          .send({
            appointment_id: ancCompletedApptId,
            weight: '99kg',
          });
        expect(duplicateRes.statusCode).toBe(409);
        expect(duplicateRes.body.error.code).toBe('CONFLICT');

        // 3. Doctor rejects early return_date on update, then updates record with valid data
        const badUpdateRes = await request(app)
          .put(`/api/visit-records/${createdRecord1Id}`)
          .set('Authorization', `Bearer ${doctorToken}`)
          .send({ return_date: '2026-11-29' });
        expect(badUpdateRes.statusCode).toBe(422);

        const updateRes = await request(app)
          .put(`/api/visit-records/${createdRecord1Id}`)
          .set('Authorization', `Bearer ${doctorToken}`)
          .send({
            weight: sentinelWeightUpdate,
            remarks: sentinelRemarksUpdate,
            return_date: slot1Date, // Equal to visit date -> allowed
          });

        expect(updateRes.statusCode).toBe(200);
        expect(updateRes.body.data.weight).toBe(sentinelWeightUpdate);
        expect(updateRes.body.data.remarks).toBe(sentinelRemarksUpdate);
        expect(updateRes.body.data.return_date).toBe(slot1Date);
        expect(updateRes.body.data.recorded_by_initials).toBe('NF');

        // 4. Doctor creates second record on newer in_consultation appointment (2026-12-08)
        const create2 = await request(app)
          .post('/api/visit-records')
          .set('Authorization', `Bearer ${doctorToken}`)
          .send({
            appointment_id: ancInConsultApptId,
            fundal_height: sentinelSecondFundal,
          });

        expect(create2.statusCode).toBe(201);
        expect(create2.body.data.visit_date).toBe(slot2Date);
        expect(create2.body.data.recorded_by_initials).toBe('DA');
        createdRecord2Id = create2.body.data.id;

        // 5. Read by-appointment
        const byApptFound = await request(app)
          .get(`/api/visit-records/by-appointment/${ancCompletedApptId}`)
          .set('Authorization', `Bearer ${midwifeToken}`);
        expect(byApptFound.statusCode).toBe(200);
        expect(byApptFound.body.data.id).toBe(createdRecord1Id);

        const byApptEmpty = await request(app)
          .get(`/api/visit-records/by-appointment/${ancBookedApptId}`)
          .set('Authorization', `Bearer ${midwifeToken}`);
        expect(byApptEmpty.statusCode).toBe(200);
        expect(byApptEmpty.body.data).toBeNull();

        // 6. List by mother_id ordered newest first (2026-12-08 before 2026-12-01)
        const historyRes = await request(app)
          .get(`/api/visit-records?mother_id=${motherId}`)
          .set('Authorization', `Bearer ${midwifeToken}`);

        expect(historyRes.statusCode).toBe(200);
        expect(historyRes.body.data.length).toBe(2);
        expect(historyRes.body.data[0].id).toBe(createdRecord2Id);
        expect(historyRes.body.data[0].visit_date).toBe(slot2Date);
        expect(historyRes.body.data[0].recorded_by_initials).toBe('DA');
        expect(historyRes.body.data[1].id).toBe(createdRecord1Id);
        expect(historyRes.body.data[1].visit_date).toBe(slot1Date);
        expect(historyRes.body.data[1].recorded_by_initials).toBe('NF');

        // 7. Verify audit_logs contain field names / counts ONLY and ZERO field values
        const logs = await db('audit_logs')
          .whereIn('action', ['CREATE_VISIT_RECORD', 'UPDATE_VISIT_RECORD', 'VIEW_VISIT_RECORDS'])
          .whereIn('user_id', [midwifeId, doctorId]);

        const createLog = logs.find(
          (l) => l.action === 'CREATE_VISIT_RECORD' && JSON.stringify(l.details).includes(createdRecord1Id)
        );
        const updateLog = logs.find((l) => l.action === 'UPDATE_VISIT_RECORD');
        const viewLogs = logs.filter((l) => l.action === 'VIEW_VISIT_RECORDS');

        expect(createLog).toBeDefined();
        expect(updateLog).toBeDefined();
        expect(viewLogs.length).toBeGreaterThanOrEqual(1);

        const parseDetails = (d) => (typeof d === 'string' ? JSON.parse(d) : d);
        const updateDetails = parseDetails(updateLog.details);
        expect(updateDetails.changedFields).toEqual(
          expect.arrayContaining(['weight', 'remarks', 'return_date'])
        );

        const viewListLog = viewLogs.find((l) => parseDetails(l.details).count === 2);
        expect(viewListLog).toBeDefined();
        expect(parseDetails(viewListLog.details)).toEqual({ motherId, count: 2 });

        const allLogText = logs.map((l) => JSON.stringify(l)).join(' ');
        const consoleText = [
          ...logSpy.mock.calls.flat(),
          ...errSpy.mock.calls.flat(),
        ].join(' ');

        const sensitiveDummyValues = [
          sentinelFundalCreate,
          sentinelRemarksCreate,
          sentinelWeightUpdate,
          sentinelRemarksUpdate,
          sentinelSecondFundal,
          'Cephalic LOA',
          '140 bpm',
          '110/70',
          '11.5 g/dL',
        ];

        for (const secretVal of sensitiveDummyValues) {
          expect(allLogText).not.toContain(secretVal);
          expect(consoleText).not.toContain(secretVal);
        }

        // 8. Verify NO existing endpoint leaks any visit record fields or values
        const nonAuditEndpoints = await Promise.all([
          request(app).get('/api/appointments').set('Authorization', `Bearer ${frontDeskToken}`),
          request(app).get(`/api/appointments?view=past&mother_id=${motherId}`).set('Authorization', `Bearer ${frontDeskToken}`),
          request(app).get(`/api/appointments/${ancCompletedApptId}`).set('Authorization', `Bearer ${motherToken}`),
          request(app).get('/api/mothers/profile').set('Authorization', `Bearer ${motherToken}`),
          request(app).get(`/api/mothers/${motherId}`).set('Authorization', `Bearer ${frontDeskToken}`),
          request(app).get(`/api/mothers/search?q=${encodeURIComponent(dummyIdNum)}`).set('Authorization', `Bearer ${frontDeskToken}`),
          request(app).get(`/api/queue/today/${ancClinicId}`).set('Authorization', `Bearer ${frontDeskToken}`),
          request(app).get('/api/admin/reports/appointments').set('Authorization', `Bearer ${adminToken}`),
          request(app).get('/api/admin/reports/no-shows').set('Authorization', `Bearer ${adminToken}`),
          request(app).get('/api/admin/reports/clinic-load').set('Authorization', `Bearer ${adminToken}`),
        ]);
        const auditLogsRes = await request(app)
          .get('/api/admin/audit-logs?limit=50')
          .set('Authorization', `Bearer ${adminToken}`);

        const nonAuditSerialized = JSON.stringify(nonAuditEndpoints.map((r) => r.body));
        const allSerialized = JSON.stringify([...nonAuditEndpoints, auditLogsRes].map((r) => r.body));
        for (const secretVal of sensitiveDummyValues) {
          expect(allSerialized).not.toContain(secretVal);
        }
        expect(nonAuditSerialized).not.toContain('fundal_height');
        expect(nonAuditSerialized).not.toContain('foetal_heart');
        expect(nonAuditSerialized).not.toContain('presentation_position');
      } finally {
        logSpy.mockRestore();
        errSpy.mockRestore();
      }
    });
  });
});

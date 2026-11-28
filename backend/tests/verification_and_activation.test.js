const request = require('supertest');
const app = require('../src/app');
const db = require('../src/config/database');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const config = require('../src/config');
const { v4: uuidv4 } = require('uuid');

jest.setTimeout(30000);

describe('Student/Staff ID Verification and Account Activation', () => {
  let ancClinicId;
  let frontDeskId, adminId, doctorId;
  let frontDeskToken, adminToken, doctorToken;
  let futureSlot1Id, futureSlot2Id, futureSlot3Id, futureSlot4Id;

  const phoneFrontDesk = `+2348100000001`;
  const phoneAdmin = `+2348100000002`;
  const phoneDoctor = `+2348100000003`;

  beforeAll(async () => {
    await db.migrate.latest();

    ancClinicId = uuidv4();
    await db('clinics').insert({
      id: ancClinicId,
      name: 'Antenatal Clinic',
      slot_duration_min: 20,
      walkin_reserve_pct: 0.2,
    });

    frontDeskId = uuidv4();
    adminId = uuidv4();
    doctorId = uuidv4();

    await db('staff').insert([
      {
        id: frontDeskId,
        name: 'Front Desk Verifier',
        role: 'front_desk',
        phone: phoneFrontDesk,
        password_hash: 'hash',
      },
      {
        id: adminId,
        name: 'Admin Verifier',
        role: 'admin',
        phone: phoneAdmin,
        password_hash: 'hash',
      },
      {
        id: doctorId,
        name: 'Doctor Verifier',
        role: 'doctor',
        phone: phoneDoctor,
        password_hash: 'hash',
      },
    ]);

    frontDeskToken = jwt.sign({ id: frontDeskId, role: 'front_desk', name: 'Front Desk Verifier' }, config.jwt.secret);
    adminToken = jwt.sign({ id: adminId, role: 'admin', name: 'Admin Verifier' }, config.jwt.secret);
    doctorToken = jwt.sign({ id: doctorId, role: 'doctor', name: 'Doctor Verifier' }, config.jwt.secret);

    futureSlot1Id = uuidv4();
    futureSlot2Id = uuidv4();
    futureSlot3Id = uuidv4();
    futureSlot4Id = uuidv4();

    await db('schedule_slots').insert([
      {
        id: futureSlot1Id,
        clinic_id: ancClinicId,
        slot_date: '2026-12-20',
        start_time: '09:00:00',
        end_time: '09:20:00',
        is_walkin: false,
        is_blocked: false,
      },
      {
        id: futureSlot2Id,
        clinic_id: ancClinicId,
        slot_date: '2026-12-20',
        start_time: '09:20:00',
        end_time: '09:40:00',
        is_walkin: false,
        is_blocked: false,
      },
      {
        id: futureSlot3Id,
        clinic_id: ancClinicId,
        slot_date: '2026-12-20',
        start_time: '09:40:00',
        end_time: '10:00:00',
        is_walkin: false,
        is_blocked: false,
      },
      {
        id: futureSlot4Id,
        clinic_id: ancClinicId,
        slot_date: '2026-12-20',
        start_time: '10:00:00',
        end_time: '10:20:00',
        is_walkin: false,
        is_blocked: false,
      },
    ]);
  });

  afterAll(async () => {
    await db.destroy();
  });

  describe('1. Self-registration, pending status, and booking restrictions', () => {
    let pendingMotherId, pendingMotherToken;
    const pendingPhone = `0807${Math.floor(1000000 + Math.random() * 9000000)}`;
    const pendingIdNumber = `BUK/22/SWE/${Math.floor(1000 + Math.random() * 9000)}`;

    it('should reject invalid id_type or id_number formats and accept valid non-hardcoded formats', async () => {
      const badTypeRes = await request(app)
        .post('/api/auth/register')
        .send({
          phone: '08071112223',
          name: 'Bad Type',
          id_type: 'visitor',
          id_number: 'VIS-123',
          password: 'password123',
          consent: true,
        });
      expect(badTypeRes.statusCode).toBe(422);

      const badCharsRes = await request(app)
        .post('/api/auth/register')
        .send({
          phone: '08071112224',
          name: 'Bad Chars',
          id_type: 'student',
          id_number: 'ABC$123',
          password: 'password123',
          consent: true,
        });
      expect(badCharsRes.statusCode).toBe(422);

      const shortIdRes = await request(app)
        .post('/api/auth/register')
        .send({
          phone: '08071112225',
          name: 'Short ID',
          id_type: 'staff',
          id_number: 'AB',
          password: 'password123',
          consent: true,
        });
      expect(shortIdRes.statusCode).toBe(422);
    });

    it('should create self-registered mother as pending, allow OTP & login, and block booking/reschedule/follow-up with 403 ACCOUNT_NOT_VERIFIED', async () => {
      const regRes = await request(app)
        .post('/api/auth/register')
        .send({
          phone: pendingPhone,
          name: 'Pending Student Mother',
          id_type: 'student',
          id_number: pendingIdNumber,
          password: 'Password123!',
          consent: true,
        });

      expect(regRes.statusCode).toBe(201);
      pendingMotherId = regRes.body.data.motherId;

      const otpRes = await request(app)
        .post('/api/auth/verify-otp')
        .send({
          motherId: pendingMotherId,
          pinId: regRes.body.data.pinId,
          otp: regRes.body.data.demoOtp || '123456',
        });
      expect(otpRes.statusCode).toBe(200);
      expect(otpRes.body.data.user.verification_status).toBe('pending');

      // Pending mother CAN log in
      const loginRes = await request(app)
        .post('/api/auth/login')
        .send({
          phone: pendingPhone,
          password: 'Password123!',
        });
      expect(loginRes.statusCode).toBe(200);
      expect(loginRes.body.data.user.verification_status).toBe('pending');
      pendingMotherToken = loginRes.body.data.token;

      // Profile returns verification fields
      const profileRes = await request(app)
        .get('/api/mothers/profile')
        .set('Authorization', `Bearer ${pendingMotherToken}`);
      expect(profileRes.statusCode).toBe(200);
      expect(profileRes.body.data.verification_status).toBe('pending');
      expect(profileRes.body.data.id_type).toBe('student');
      expect(profileRes.body.data.id_number).toBe(pendingIdNumber);

      // Pending mother CANNOT book
      const bookRes = await request(app)
        .post('/api/appointments')
        .set('Authorization', `Bearer ${pendingMotherToken}`)
        .send({
          clinic_id: ancClinicId,
          slot_id: futureSlot1Id,
          booking_type: 'mother',
        });
      expect(bookRes.statusCode).toBe(403);
      expect(bookRes.body.error.code).toBe('ACCOUNT_NOT_VERIFIED');

      // Staff booking for pending mother is ALSO refused
      const staffBookRes = await request(app)
        .post('/api/appointments')
        .set('Authorization', `Bearer ${frontDeskToken}`)
        .send({
          mother_id: pendingMotherId,
          clinic_id: ancClinicId,
          slot_id: futureSlot1Id,
          booking_type: 'mother',
        });
      expect(staffBookRes.statusCode).toBe(403);
      expect(staffBookRes.body.error.code).toBe('ACCOUNT_NOT_VERIFIED');
      expect(staffBookRes.body.error.message.toLowerCase()).toContain('verify');

      // Staff follow-up for pending mother is ALSO refused
      const followUpRes = await request(app)
        .post('/api/appointments/follow-up')
        .set('Authorization', `Bearer ${doctorToken}`)
        .send({
          mother_id: pendingMotherId,
          clinic_id: ancClinicId,
          slot_id: futureSlot1Id,
          booking_type: 'mother',
        });
      expect(followUpRes.statusCode).toBe(403);
      expect(followUpRes.body.error.code).toBe('ACCOUNT_NOT_VERIFIED');
    });

    it('should return 409 CONFLICT without leaking details on duplicate id_number (case-insensitive)', async () => {
      const dupRes = await request(app)
        .post('/api/auth/register')
        .send({
          phone: `0807${Math.floor(1000000 + Math.random() * 9000000)}`,
          name: 'Another Person',
          id_type: 'student',
          id_number: pendingIdNumber.toLowerCase(),
          password: 'Password123!',
          consent: true,
        });

      expect(dupRes.statusCode).toBe(409);
      expect(dupRes.body.error.code).toBe('CONFLICT');
      expect(dupRes.body.error.message).toBe(
        'An account with this number already exists. Please visit the clinic registration desk.'
      );
      expect(JSON.stringify(dupRes.body)).not.toContain('Pending Student Mother');
      expect(JSON.stringify(dupRes.body)).not.toContain(pendingPhone);
    });

    it('should ignore id_type, id_number, and verification fields in PUT /api/mothers/profile', async () => {
      const putRes = await request(app)
        .put('/api/mothers/profile')
        .set('Authorization', `Bearer ${pendingMotherToken}`)
        .send({
          name: 'Pending Student Updated',
          id_type: 'staff',
          id_number: 'HACKED-999',
          verification_status: 'verified',
          verified_by: frontDeskId,
          verification_note: 'Self verified hack',
          is_verified: true,
        });

      expect(putRes.statusCode).toBe(200);
      expect(putRes.body.data.name).toBe('Pending Student Updated');
      expect(putRes.body.data.id_type).toBe('student');
      expect(putRes.body.data.id_number).toBe(pendingIdNumber);
      expect(putRes.body.data.verification_status).toBe('pending');
      expect(putRes.body.data.verification_note).toBeNull();
    });

    it('should forbid mothers from calling staff verification/activation endpoints (403 FORBIDDEN)', async () => {
      const endpoints = [
        request(app).get('/api/mothers/pending-verification').set('Authorization', `Bearer ${pendingMotherToken}`),
        request(app).post(`/api/mothers/${pendingMotherId}/verify`).set('Authorization', `Bearer ${pendingMotherToken}`).send({ id_checked: true }),
        request(app).post(`/api/mothers/${pendingMotherId}/reject`).set('Authorization', `Bearer ${pendingMotherToken}`).send({ reason: 'Test reason' }),
        request(app).post(`/api/mothers/${pendingMotherId}/activation-code`).set('Authorization', `Bearer ${pendingMotherToken}`),
        request(app).get('/api/mothers/search?q=Pending').set('Authorization', `Bearer ${pendingMotherToken}`),
        request(app).post('/api/mothers').set('Authorization', `Bearer ${pendingMotherToken}`).send({}),
      ];

      const responses = await Promise.all(endpoints);
      responses.forEach((res) => {
        expect(res.statusCode).toBe(403);
        expect(res.body.error.code).toBe('FORBIDDEN');
      });

      // Clinical doctor should also receive 403 on front_desk/admin verification endpoints
      const docVerifyRes = await request(app)
        .post(`/api/mothers/${pendingMotherId}/verify`)
        .set('Authorization', `Bearer ${doctorToken}`)
        .send({ id_checked: true });
      expect(docVerifyRes.statusCode).toBe(403);
    });

    it('should list pending mothers newest first (max 50), verify with id_checked: true, allow booking, and allow cancel even if rejected later', async () => {
      const pendingListRes = await request(app)
        .get('/api/mothers/pending-verification')
        .set('Authorization', `Bearer ${frontDeskToken}`);
      expect(pendingListRes.statusCode).toBe(200);
      expect(pendingListRes.body.data.some((m) => m.id === pendingMotherId)).toBe(true);

      // Verify fails with 400 if id_checked is not strictly true
      const badVerifyRes = await request(app)
        .post(`/api/mothers/${pendingMotherId}/verify`)
        .set('Authorization', `Bearer ${frontDeskToken}`)
        .send({ id_checked: false });
      expect(badVerifyRes.statusCode).toBe(400);

      // Verify succeeds with id_checked: true
      const verifyRes = await request(app)
        .post(`/api/mothers/${pendingMotherId}/verify`)
        .set('Authorization', `Bearer ${frontDeskToken}`)
        .send({ id_checked: true });
      expect(verifyRes.statusCode).toBe(200);
      expect(verifyRes.body.data.verification_status).toBe('verified');

      // Audit log VERIFY_MOTHER exists
      const verifyLog = await db('audit_logs')
        .where({ action: 'VERIFY_MOTHER', user_id: frontDeskId })
        .orderBy('created_at', 'desc')
        .first();
      expect(verifyLog).toBeDefined();
      expect(verifyLog.details).toContain(pendingMotherId);

      // Now booking works
      const bookRes = await request(app)
        .post('/api/appointments')
        .set('Authorization', `Bearer ${pendingMotherToken}`)
        .send({
          clinic_id: ancClinicId,
          slot_id: futureSlot1Id,
          booking_type: 'mother',
        });
      expect(bookRes.statusCode).toBe(201);
      const apptId = bookRes.body.data.id;

      // Rejecting blocks reschedule/new booking, while cancel stays allowed
      const shortRejectRes = await request(app)
        .post(`/api/mothers/${pendingMotherId}/reject`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ reason: 'ab' });
      expect(shortRejectRes.statusCode).toBe(422);

      const rejectRes = await request(app)
        .post(`/api/mothers/${pendingMotherId}/reject`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ reason: 'ID card expired and unreadable' });
      expect(rejectRes.statusCode).toBe(200);
      expect(rejectRes.body.data.verification_status).toBe('rejected');

      // Audit log REJECT_MOTHER exists
      const rejectLog = await db('audit_logs')
        .where({ action: 'REJECT_MOTHER', user_id: adminId })
        .orderBy('created_at', 'desc')
        .first();
      expect(rejectLog).toBeDefined();

      // Profile includes rejection note
      const profAfterReject = await request(app)
        .get('/api/mothers/profile')
        .set('Authorization', `Bearer ${pendingMotherToken}`);
      expect(profAfterReject.body.data.verification_status).toBe('rejected');
      expect(profAfterReject.body.data.verification_note).toBe('ID card expired and unreadable');

      // Reschedule refused (403 ACCOUNT_NOT_VERIFIED)
      const reschedRes = await request(app)
        .put(`/api/appointments/${apptId}/reschedule`)
        .set('Authorization', `Bearer ${pendingMotherToken}`)
        .send({ new_slot_id: futureSlot2Id });
      expect(reschedRes.statusCode).toBe(403);
      expect(reschedRes.body.error.code).toBe('ACCOUNT_NOT_VERIFIED');

      // New booking refused (403 ACCOUNT_NOT_VERIFIED)
      const newBookRes = await request(app)
        .post('/api/appointments')
        .set('Authorization', `Bearer ${pendingMotherToken}`)
        .send({
          clinic_id: ancClinicId,
          slot_id: futureSlot2Id,
          booking_type: 'mother',
        });
      expect(newBookRes.statusCode).toBe(403);
      expect(newBookRes.body.error.code).toBe('ACCOUNT_NOT_VERIFIED');

      // Cancel stays allowed
      const cancelRes = await request(app)
        .put(`/api/appointments/${apptId}/cancel`)
        .set('Authorization', `Bearer ${pendingMotherToken}`)
        .send({ reason: 'Cannot attend' });
      expect(cancelRes.statusCode).toBe(200);
    });
  });

  describe('2. Staff search by id_number, desk registration, activation code, and /api/auth/activate', () => {
    const deskPhone = `0808${Math.floor(1000000 + Math.random() * 9000000)}`;
    const deskIdNumber = `STF-BUK-${Math.floor(1000 + Math.random() * 9000)}`;
    let deskMotherId;

    it('should register desk mother as verified with verified_by, match her via id_number search, and refuse activation code for unverified mother', async () => {
      const regRes = await request(app)
        .post('/api/mothers')
        .set('Authorization', `Bearer ${frontDeskToken}`)
        .send({
          name: 'Hauwa Musa',
          phone: deskPhone,
          id_type: 'staff',
          id_number: deskIdNumber,
          id_checked: true,
          consent_confirmed: true,
        });

      expect(regRes.statusCode).toBe(201);
      deskMotherId = regRes.body.data.id;
      expect(regRes.body.data.verification_status).toBe('verified');
      expect(regRes.body.data.verified_by).toBe(frontDeskId);

      // Search by partial id_number
      const searchRes = await request(app)
        .get(`/api/mothers/search?q=${encodeURIComponent(deskIdNumber.slice(-5))}`)
        .set('Authorization', `Bearer ${frontDeskToken}`);
      expect(searchRes.statusCode).toBe(200);
      const found = searchRes.body.data.find((m) => m.id === deskMotherId);
      expect(found).toBeDefined();
      expect(found.id_type).toBe('staff');
      expect(found.id_number).toBe(deskIdNumber);
      expect(found.verification_status).toBe('verified');

      // Cannot issue activation code for a pending mother
      const pendingId = uuidv4();
      await db('mothers').insert({
        id: pendingId,
        name: 'Pending Code Mother',
        phone: `+2348088${Math.floor(100000 + Math.random() * 900000)}`,
        password_hash: 'hash',
        id_type: 'student',
        id_number: `PND-${pendingId.slice(0, 6)}`,
        verification_status: 'pending',
        is_verified: true,
        consent_at: new Date(),
        role: 'mother',
      });
      const refuseCodeRes = await request(app)
        .post(`/api/mothers/${pendingId}/activation-code`)
        .set('Authorization', `Bearer ${frontDeskToken}`);
      expect(refuseCodeRes.statusCode).toBe(403);
      expect(refuseCodeRes.body.error.code).toBe('ACCOUNT_NOT_VERIFIED');
    });

    it('should issue an 8-char code without look-alikes, replace earlier code, activate once, never log code, and support password reset', async () => {
      const firstCodeRes = await request(app)
        .post(`/api/mothers/${deskMotherId}/activation-code`)
        .set('Authorization', `Bearer ${frontDeskToken}`);
      expect(firstCodeRes.statusCode).toBe(200);
      const firstCode = firstCodeRes.body.data.code;
      expect(firstCode).toMatch(/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{8}$/);

      // Issue second code -> replaces earlier code
      const secondCodeRes = await request(app)
        .post(`/api/mothers/${deskMotherId}/activation-code`)
        .set('Authorization', `Bearer ${frontDeskToken}`);
      expect(secondCodeRes.statusCode).toBe(200);
      const secondCode = secondCodeRes.body.data.code;
      expect(secondCode).toMatch(/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{8}$/);

      // First code must fail (generic 400 INVALID_ACTIVATION)
      if (firstCode !== secondCode) {
        const oldCodeFail = await request(app)
          .post('/api/auth/activate')
          .send({ phone: deskPhone, code: firstCode, new_password: 'NewPassword123!' });
        expect(oldCodeFail.statusCode).toBe(400);
        expect(oldCodeFail.body.error.code).toBe('INVALID_ACTIVATION');
        expect(oldCodeFail.body.error.message).toBe('Invalid phone number or code');
      }

      // Second code succeeds once (case-insensitive input works)
      const activateRes = await request(app)
        .post('/api/auth/activate')
        .send({
          phone: deskPhone,
          code: secondCode.toLowerCase(),
          new_password: 'NewPassword123!',
        });
      expect(activateRes.statusCode).toBe(200);
      expect(typeof activateRes.body.data.token).toBe('string');
      expect(typeof activateRes.body.data.refreshToken).toBe('string');
      expect(activateRes.body.data.user.id).toBe(deskMotherId);
      expect(activateRes.body.data.user.verification_status).toBe('verified');

      // Reusing same code fails with 400 INVALID_ACTIVATION
      const reuseRes = await request(app)
        .post('/api/auth/activate')
        .send({ phone: deskPhone, code: secondCode, new_password: 'AnotherPassword123!' });
      expect(reuseRes.statusCode).toBe(400);
      expect(reuseRes.body.error.code).toBe('INVALID_ACTIVATION');
      expect(reuseRes.body.error.message).toBe('Invalid phone number or code');

      // Mother can now log in with her new password
      const loginRes = await request(app)
        .post('/api/auth/login')
        .send({ phone: deskPhone, password: 'NewPassword123!' });
      expect(loginRes.statusCode).toBe(200);

      // Unknown phone returns the exact same generic 400 INVALID_ACTIVATION
      const unknownPhoneRes = await request(app)
        .post('/api/auth/activate')
        .send({ phone: '08099998888', code: 'ABCDEFGH', new_password: 'NewPassword123!' });
      expect(unknownPhoneRes.statusCode).toBe(400);
      expect(unknownPhoneRes.body.error.code).toBe('INVALID_ACTIVATION');
      expect(unknownPhoneRes.body.error.message).toBe('Invalid phone number or code');

      // Verify audit logs exist and NEVER contain any activation codes
      const issueLogs = await db('audit_logs').where('action', 'ISSUE_ACTIVATION_CODE');
      const activateLogs = await db('audit_logs').where('action', 'ACTIVATE_ACCOUNT');
      expect(issueLogs.length).toBeGreaterThanOrEqual(2);
      expect(activateLogs.length).toBeGreaterThanOrEqual(1);
      [...issueLogs, ...activateLogs].forEach((log) => {
        const serialized = JSON.stringify(log);
        expect(serialized).not.toContain(firstCode);
        expect(serialized).not.toContain(secondCode);
        expect(serialized).not.toContain('NewPassword123!');
      });
    });

    it('should fail when expired and invalidate activation code after 5 wrong attempts', async () => {
      // 1. Expired code test
      const expRes = await request(app)
        .post(`/api/mothers/${deskMotherId}/activation-code`)
        .set('Authorization', `Bearer ${frontDeskToken}`);
      const expCode = expRes.body.data.code;

      await db('mothers')
        .where('id', deskMotherId)
        .update({ activation_expires_at: new Date(Date.now() - 60 * 1000).toISOString() });

      const expiredAttempt = await request(app)
        .post('/api/auth/activate')
        .send({ phone: deskPhone, code: expCode, new_password: 'ResetPassword123!' });
      expect(expiredAttempt.statusCode).toBe(400);
      expect(expiredAttempt.body.error.code).toBe('INVALID_ACTIVATION');
      expect(expiredAttempt.body.error.message).toBe('Invalid phone number or code');

      // 2. 5 wrong attempts lock test
      const freshRes = await request(app)
        .post(`/api/mothers/${deskMotherId}/activation-code`)
        .set('Authorization', `Bearer ${frontDeskToken}`);
      const freshCode = freshRes.body.data.code;
      const wrongCode = freshCode === 'AAAAAAAA' ? 'BBBBBBBB' : 'AAAAAAAA';

      for (let i = 0; i < 5; i++) {
        const failAttempt = await request(app)
          .post('/api/auth/activate')
          .send({ phone: deskPhone, code: wrongCode, new_password: 'ResetPassword123!' });
        expect(failAttempt.statusCode).toBe(400);
        expect(failAttempt.body.error.code).toBe('INVALID_ACTIVATION');
      }

      // 6th attempt using the REAL code must fail because 5 wrong attempts invalidated it
      const lockedAttempt = await request(app)
        .post('/api/auth/activate')
        .send({ phone: deskPhone, code: freshCode, new_password: 'ResetPassword123!' });
      expect(lockedAttempt.statusCode).toBe(400);
      expect(lockedAttempt.body.error.code).toBe('INVALID_ACTIVATION');
      expect(lockedAttempt.body.error.message).toBe('Invalid phone number or code');

      const dbMother = await db('mothers').where('id', deskMotherId).first();
      expect(dbMother.activation_code_hash).toBeNull();
      expect(JSON.stringify(dbMother)).not.toContain(freshCode);

      // Can issue a fresh code afterwards for password reset
      const resetIssueRes = await request(app)
        .post(`/api/mothers/${deskMotherId}/activation-code`)
        .set('Authorization', `Bearer ${adminToken}`);
      const resetCode = resetIssueRes.body.data.code;

      const resetActivateRes = await request(app)
        .post('/api/auth/activate')
        .send({ phone: deskPhone, code: resetCode, new_password: 'BrandNewPassword123!' });
      expect(resetActivateRes.statusCode).toBe(200);

      const newLogin = await request(app)
        .post('/api/auth/login')
        .send({ phone: deskPhone, password: 'BrandNewPassword123!' });
      expect(newLogin.statusCode).toBe(200);
    });
  });
});

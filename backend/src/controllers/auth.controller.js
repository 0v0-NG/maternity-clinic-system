const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const db = require('../config/database');
const config = require('../config');
const smsService = require('../services/sms.service');
const {
  formatPhone,
  generateId,
  parseDbTimestamp,
  isDuplicateIdNumberError,
} = require('../utils/helpers');
const { AppError } = require('../middleware/errorHandler');

const DUPLICATE_ID_MESSAGE =
  'An account with this number already exists. Please visit the clinic registration desk.';
const INVALID_ACTIVATION_MESSAGE = 'Invalid phone number or code';

function buildMotherUserPayload(mother) {
  return {
    id: mother.id,
    name: mother.name,
    phone: mother.phone,
    role: 'mother',
    is_verified: Boolean(mother.is_verified),
    verification_status: mother.verification_status || 'pending',
    id_type: mother.id_type || null,
    id_number: mother.id_number || null,
    verification_note: mother.verification_note || null,
  };
}

/**
 * Register a new mother account.
 * POST /api/auth/register
 */
const register = async (req, res, next) => {
  try {
    const { phone, name, password, consent, hospital_id, hmo_number, id_type, id_number } = req.body;

    if (consent !== true && consent !== 'true') {
      throw new AppError('Consent under the Nigeria Data Protection Act 2023 is required.', 400, 'CONSENT_REQUIRED');
    }

    const formattedPhone = formatPhone(phone);
    const cleanIdNumber = id_number.trim();

    // Check if phone already exists
    const existing = await db('mothers').where('phone', formattedPhone).first();
    if (existing) {
      throw new AppError('An account with this phone number already exists.', 409, 'CONFLICT');
    }

    // Check if ID number already exists (case-insensitive; never reveal details)
    const existingId = await db('mothers')
      .whereRaw('LOWER(id_number) = LOWER(?)', [cleanIdNumber])
      .select('id')
      .first();
    if (existingId) {
      throw new AppError(DUPLICATE_ID_MESSAGE, 409, 'CONFLICT');
    }

    // Hash password
    const salt = await bcrypt.genSalt(12);
    const passwordHash = await bcrypt.hash(password, salt);

    // Format optional hospital_id and hmo_number: trimmed strings, empty becomes null
    const cleanHospitalId = hospital_id && typeof hospital_id === 'string' && hospital_id.trim() ? hospital_id.trim() : null;
    const cleanHmoNumber = hmo_number && typeof hmo_number === 'string' && hmo_number.trim() ? hmo_number.trim() : null;

    // Create mother record as pending ID verification
    const id = generateId();
    await db('mothers').insert({
      id,
      phone: formattedPhone,
      name: name.trim(),
      password_hash: passwordHash,
      hospital_id: cleanHospitalId,
      hmo_number: cleanHmoNumber,
      id_type,
      id_number: cleanIdNumber,
      verification_status: 'pending',
      is_verified: false,
      role: 'mother',
      consent_at: new Date(),
      created_at: new Date(),
    });

    // Send OTP for phone verification
    const otpResult = await smsService.sendOTP(formattedPhone);

    // Log the action
    await db('audit_logs').insert({
      id: generateId(),
      user_id: id,
      action: 'REGISTER',
      details: JSON.stringify({ phone: formattedPhone, id_type }),
      created_at: new Date(),
    });

    res.status(201).json({
      success: true,
      message: 'Registration successful. Please verify your phone number with the OTP sent.',
      data: {
        motherId: id,
        pinId: otpResult.pinId,
        demoOtp: otpResult.otp || null,
      },
    });
  } catch (error) {
    if (isDuplicateIdNumberError(error)) {
      return next(new AppError(DUPLICATE_ID_MESSAGE, 409, 'CONFLICT'));
    }
    next(error);
  }
};

/**
 * Verify phone number with OTP.
 * POST /api/auth/verify-otp
 */
const verifyOTP = async (req, res, next) => {
  try {
    const { pinId, otp, motherId } = req.body;

    const result = await smsService.verifyOTP(pinId, otp);

    if (result.verified === true || result.verified === 'True') {
      await db('mothers').where('id', motherId).update({ is_verified: true });

      // Generate access & refresh tokens matching login
      const mother = await db('mothers').where('id', motherId).first();
      if (!mother) {
        throw new AppError('Mother account not found.', 404, 'NOT_FOUND');
      }
      const role = 'mother';
      const token = generateToken({ ...mother, role });
      const refreshToken = generateRefreshToken({ ...mother, role });

      res.json({
        success: true,
        message: 'Phone number verified successfully.',
        data: {
          token,
          refreshToken,
          user: buildMotherUserPayload({ ...mother, is_verified: true }),
        },
      });
    } else {
      throw new AppError('Invalid or expired OTP. Please try again.', 400, 'OTP_INVALID');
    }
  } catch (error) {
    next(error);
  }
};

/**
 * Resend OTP to mother's phone number.
 * POST /api/auth/resend-otp
 */
const resendOTP = async (req, res, next) => {
  try {
    const { phone } = req.body;
    if (!phone) throw new AppError('Phone number is required.', 400, 'BAD_REQUEST');

    const formattedPhone = formatPhone(phone);
    const mother = await db('mothers').where('phone', formattedPhone).first();
    if (!mother) throw new AppError('Mother account not found.', 404, 'NOT_FOUND');
    if (mother.is_verified) throw new AppError('Account is already verified.', 400, 'BAD_REQUEST');

    const otpResult = await smsService.sendOTP(formattedPhone);

    res.json({
      success: true,
      message: 'OTP resent successfully.',
      data: {
        pinId: otpResult.pinId,
        demoOtp: otpResult.otp || null,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Login with phone and password.
 * POST /api/auth/login
 */
const login = async (req, res, next) => {
  try {
    const { phone, password } = req.body;
    const formattedPhone = formatPhone(phone);

    // Find user (could be mother or staff)
    let user = await db('mothers').where('phone', formattedPhone).first();
    let role = 'mother';

    if (!user) {
      user = await db('staff').where('phone', formattedPhone).first();
      if (user) role = user.role;
    }

    if (!user) {
      await db('audit_logs').insert({
        id: generateId(),
        user_id: null,
        action: 'LOGIN_FAILURE',
        details: JSON.stringify({ phone: formattedPhone, reason: 'User not found' }),
        created_at: new Date(),
      }).catch(() => { });
      throw new AppError('Invalid phone number or password.', 401, 'INVALID_CREDENTIALS');
    }

    // Check password (guard against null/empty hashes)
    if (!user.password_hash) {
      throw new AppError('Invalid phone number or password.', 401, 'INVALID_CREDENTIALS');
    }
    const isMatch = await bcrypt.compare(password, user.password_hash);
    if (!isMatch) {
      await db('audit_logs').insert({
        id: generateId(),
        user_id: user.id,
        action: 'LOGIN_FAILURE',
        details: JSON.stringify({ phone: formattedPhone, role, reason: 'Invalid password' }),
        created_at: new Date(),
      }).catch(() => { });
      throw new AppError('Invalid phone number or password.', 401, 'INVALID_CREDENTIALS');
    }

    // Check if mother phone is OTP-verified (pending/rejected ID verification may still log in)
    if (role === 'mother' && !user.is_verified) {
      throw new AppError('Please verify your phone number before logging in.', 403, 'FORBIDDEN');
    }

    const token = generateToken({ ...user, role });
    const refreshToken = generateRefreshToken({ ...user, role });

    // Log the successful login
    await db('audit_logs').insert({
      id: generateId(),
      user_id: user.id,
      action: 'LOGIN_SUCCESS',
      details: JSON.stringify({ phone: formattedPhone, role }),
      created_at: new Date(),
    });

    const userPayload =
      role === 'mother'
        ? buildMotherUserPayload(user)
        : {
          id: user.id,
          name: user.name,
          phone: user.phone,
          role,
        };

    res.json({
      success: true,
      message: 'Login successful.',
      data: {
        token,
        refreshToken,
        user: userPayload,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Activate a desk-verified mother account (or reset password after desk verification)
 * using a single-use 8-character activation code.
 * POST /api/auth/activate
 */
const activate = async (req, res, next) => {
  try {
    const { phone, code, new_password } = req.body;

    if (
      typeof phone !== 'string' ||
      !phone.trim() ||
      typeof code !== 'string' ||
      !code.trim() ||
      typeof new_password !== 'string' ||
      new_password.length < 6
    ) {
      throw new AppError(INVALID_ACTIVATION_MESSAGE, 400, 'INVALID_ACTIVATION');
    }

    const formattedPhone = formatPhone(phone.trim());
    const normalizedCode = code.trim().toUpperCase();

    const outcome = await db.transaction(async (trx) => {
      const mother = await trx('mothers')
        .where('phone', formattedPhone)
        .forUpdate()
        .first();

      if (
        !mother ||
        mother.verification_status !== 'verified' ||
        !mother.activation_code_hash ||
        !mother.activation_expires_at
      ) {
        return { ok: false };
      }

      const expiresAtDate = parseDbTimestamp(mother.activation_expires_at);
      if (!expiresAtDate || Number.isNaN(expiresAtDate.getTime()) || expiresAtDate.getTime() <= Date.now()) {
        await trx('mothers')
          .where('id', mother.id)
          .update({
            activation_code_hash: null,
            activation_expires_at: null,
            activation_attempts: 0,
            updated_at: new Date(),
          });
        return { ok: false };
      }

      const currentAttempts = parseInt(mother.activation_attempts, 10) || 0;
      if (currentAttempts >= 5) {
        await trx('mothers')
          .where('id', mother.id)
          .update({
            activation_code_hash: null,
            activation_expires_at: null,
            updated_at: new Date(),
          });
        return { ok: false };
      }

      const isCodeMatch = await bcrypt.compare(normalizedCode, mother.activation_code_hash);
      if (!isCodeMatch) {
        const nextAttempts = currentAttempts + 1;
        const failureUpdate = {
          activation_attempts: nextAttempts,
          updated_at: new Date(),
        };
        if (nextAttempts >= 5) {
          failureUpdate.activation_code_hash = null;
          failureUpdate.activation_expires_at = null;
        }
        await trx('mothers').where('id', mother.id).update(failureUpdate);
        return { ok: false };
      }

      const salt = await bcrypt.genSalt(12);
      const passwordHash = await bcrypt.hash(new_password, salt);
      const now = new Date();

      await trx('mothers')
        .where('id', mother.id)
        .update({
          password_hash: passwordHash,
          is_verified: true,
          activation_code_hash: null,
          activation_expires_at: null,
          activation_attempts: 0,
          updated_at: now,
        });

      await trx('audit_logs').insert({
        id: generateId(),
        user_id: mother.id,
        action: 'ACTIVATE_ACCOUNT',
        details: JSON.stringify({ motherId: mother.id, phone: formattedPhone }),
        created_at: now,
      });

      const updatedMother = await trx('mothers').where('id', mother.id).first();
      return { ok: true, mother: updatedMother };
    });

    if (!outcome.ok) {
      throw new AppError(INVALID_ACTIVATION_MESSAGE, 400, 'INVALID_ACTIVATION');
    }

    const token = generateToken({ ...outcome.mother, role: 'mother' });
    const refreshToken = generateRefreshToken({ ...outcome.mother, role: 'mother' });

    res.json({
      success: true,
      message: 'Account activated successfully.',
      data: {
        token,
        refreshToken,
        user: buildMotherUserPayload({ ...outcome.mother, is_verified: true }),
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Refresh an expired access token.
 * POST /api/auth/refresh-token
 */
const refreshToken = async (req, res, next) => {
  try {
    const { refreshToken: token } = req.body;

    if (!token) {
      throw new AppError('Refresh token is required.', 400);
    }

    const decoded = jwt.verify(token, config.jwt.refreshSecret);
    const newToken = generateToken({ id: decoded.id, role: decoded.role, name: decoded.name });

    res.json({
      success: true,
      data: { token: newToken },
    });
  } catch (error) {
    if (error.name === 'JsonWebTokenError' || error.name === 'TokenExpiredError') {
      return res.status(401).json({
        success: false,
        error: {
          code: 'UNAUTHORIZED',
          message: 'Invalid or expired refresh token. Please log in again.',
        },
        message: 'Invalid or expired refresh token. Please log in again.',
      });
    }
    next(error);
  }
};

// --- Helpers ---

function generateToken(user) {
  return jwt.sign(
    { id: user.id, role: user.role, name: user.name },
    config.jwt.secret,
    { expiresIn: config.jwt.expiresIn }
  );
}

function generateRefreshToken(user) {
  return jwt.sign(
    { id: user.id, role: user.role, name: user.name },
    config.jwt.refreshSecret,
    { expiresIn: config.jwt.refreshExpiresIn }
  );
}

module.exports = { register, verifyOTP, resendOTP, login, activate, refreshToken };

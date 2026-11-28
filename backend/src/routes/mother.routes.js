const { Router } = require('express');
const { body } = require('express-validator');
const { authenticate, authorize } = require('../middleware/auth');
const { validate } = require('../middleware/validate');
const motherController = require('../controllers/mother.controller');

const router = Router();

// All routes require authentication
router.use(authenticate);

router.get('/profile', motherController.getProfile);

router.put(
  '/profile',
  validate([
    body('name').optional().trim().notEmpty().withMessage('Name cannot be empty.'),
    body('hospital_id').optional({ nullable: true }).trim(),
    body('hmo_number').optional({ nullable: true }).trim(),
  ]),
  motherController.updateProfile
);

// Staff-only: list pending ID verifications (must be before /:id)
router.get(
  '/pending-verification',
  authorize('front_desk', 'admin'),
  motherController.getPendingVerifications
);

// Staff-only: search mothers by name, phone, NHIS, folder, or ID number (must be before /:id)
router.get(
  '/search',
  authorize('front_desk', 'admin'),
  motherController.searchMothers
);

// Staff-only: register a mother at front desk
router.post(
  '/',
  authorize('front_desk', 'admin'),
  validate([
    body('name').optional().trim(),
    body('phone').optional().trim(),
    body('hospital_id').optional({ nullable: true }).trim().isLength({ max: 50 }).withMessage('Hospital ID must not exceed 50 characters.'),
    body('hmo_number').optional({ nullable: true }).trim().isLength({ max: 50 }).withMessage('NHIS number must not exceed 50 characters.'),
  ]),
  motherController.registerMotherByStaff
);

// Staff-only: verify, reject, or issue activation code
router.post(
  '/:id/verify',
  authorize('front_desk', 'admin'),
  motherController.verifyMother
);

router.post(
  '/:id/reject',
  authorize('front_desk', 'admin'),
  validate([
    body('reason')
      .isString()
      .withMessage('Rejection reason is required.')
      .trim()
      .isLength({ min: 3, max: 200 })
      .withMessage('Rejection reason must be between 3 and 200 characters.'),
  ]),
  motherController.rejectMother
);

router.post(
  '/:id/activation-code',
  authorize('front_desk', 'admin'),
  motherController.issueActivationCode
);

// Staff-only: get a mother by ID
router.get(
  '/:id',
  authorize('admin', 'front_desk', 'midwife', 'doctor'),
  motherController.getMotherById
);

module.exports = router;

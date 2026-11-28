const { Router } = require('express');
const config = require('../config');
const { authenticate, authorize } = require('../middleware/auth');
const visitRecordController = require('../controllers/visitRecord.controller');

const router = Router();

const requireVisitRecordsEnabled = (req, res, next) => {
  if (!config.visitRecordsEnabled) {
    return res.status(404).json({
      success: false,
      error: {
        code: 'FEATURE_DISABLED',
        message: 'Visit records feature is currently disabled.',
      },
      message: 'Visit records feature is currently disabled.',
    });
  }
  return next();
};

router.use(requireVisitRecordsEnabled);
router.use(authenticate, authorize('midwife', 'doctor'));

router.get('/', visitRecordController.listVisitRecords);
router.get('/by-appointment/:appointmentId', visitRecordController.getVisitRecordByAppointment);
router.post('/', visitRecordController.createVisitRecord);
router.put('/:id', visitRecordController.updateVisitRecord);

module.exports = router;

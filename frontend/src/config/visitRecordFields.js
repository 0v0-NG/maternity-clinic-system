/**
 * Med. 88A Antenatal Card — Visit Table field definitions.
 * Mirrored with backend/src/config/visitRecordFields.js so labels pending clinic confirmation
 * (such as P.B. and H) can be updated in one place.
 */
export const VISIT_RECORD_FIELDS = [
  { key: 'fundal_height', label: 'Height of Fundus', type: 'text', maxLength: 100 },
  { key: 'presentation_position', label: 'Presentation and Position', type: 'text', maxLength: 100 },
  { key: 'presenting_part', label: 'Presenting Part', type: 'text', maxLength: 100 },
  { key: 'foetal_heart', label: 'Foetal Heart', type: 'text', maxLength: 100 },
  { key: 'pb', label: 'P.B.', type: 'text', maxLength: 100 },
  { key: 'urine', label: 'Urine', type: 'text', maxLength: 100 },
  { key: 'weight', label: 'Weight', type: 'text', maxLength: 100 },
  { key: 'h', label: 'H', type: 'text', maxLength: 100 },
  { key: 'remarks', label: 'Remarks', type: 'textarea', maxLength: 500 },
  { key: 'return_date', label: 'Ret.', type: 'date', maxLength: null },
];

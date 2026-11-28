/**
 * Migration: Add student/staff ID verification and single-use activation code columns to mothers.
 * Compatible with both PostgreSQL and SQLite.
 */
exports.up = async function (knex) {
  await knex.schema.alterTable('mothers', (table) => {
    table.string('id_type', 20);
    table.string('id_number', 30);
    table.string('verification_status', 20).notNullable().defaultTo('pending');
    table.uuid('verified_by').references('id').inTable('staff').onDelete('SET NULL');
    table.timestamp('verified_at');
    table.string('verification_note', 255);
    table.string('activation_code_hash', 255);
    table.timestamp('activation_expires_at');
    table.integer('activation_attempts').notNullable().defaultTo(0);

    table.index(['verification_status'], 'idx_mothers_verification_status');
  });

  // Case-insensitive uniqueness when id_number is present (works on PostgreSQL and SQLite)
  await knex.raw(`
    CREATE UNIQUE INDEX idx_mothers_id_number_unique
    ON mothers (LOWER(id_number))
    WHERE id_number IS NOT NULL;
  `);

  // Grandfathered existing mothers are marked verified
  await knex('mothers').update({
    verification_status: 'verified',
    verification_note: 'Verified before the verification rule was introduced',
    verified_at: knex.fn.now(),
  });
};

exports.down = async function (knex) {
  await knex.raw('DROP INDEX IF EXISTS idx_mothers_id_number_unique;');
  await knex.raw('DROP INDEX IF EXISTS idx_mothers_verification_status;');

  await knex.schema.alterTable('mothers', (table) => {
    table.dropColumn('activation_attempts');
    table.dropColumn('activation_expires_at');
    table.dropColumn('activation_code_hash');
    table.dropColumn('verification_note');
    table.dropColumn('verified_at');
    table.dropColumn('verified_by');
    table.dropColumn('verification_status');
    table.dropColumn('id_number');
    table.dropColumn('id_type');
  });
};

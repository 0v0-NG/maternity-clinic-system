/**
 * Add clinic visit-record capability flag (clinics.has_visit_record)
 * and the Med. 88A visit_records table (SQLite + PostgreSQL compatible).
 */
exports.up = async function (knex) {
  await knex.schema.alterTable('clinics', (table) => {
    table.boolean('has_visit_record').notNullable().defaultTo(false);
  });

  await knex('clinics')
    .whereRaw('LOWER(name) LIKE ?', ['%ante%'])
    .update({ has_visit_record: true });

  await knex.schema.createTable('visit_records', (table) => {
    table.uuid('id').primary();
    table.uuid('mother_id').notNullable().references('id').inTable('mothers').onDelete('CASCADE');
    table
      .uuid('appointment_id')
      .notNullable()
      .unique()
      .references('id')
      .inTable('appointments')
      .onDelete('CASCADE');
    table.uuid('recorded_by').references('id').inTable('staff').onDelete('SET NULL');
    table.uuid('updated_by').references('id').inTable('staff').onDelete('SET NULL');

    table.string('fundal_height', 100);
    table.string('presentation_position', 100);
    table.string('presenting_part', 100);
    table.string('foetal_heart', 100);
    table.string('pb', 100);
    table.string('urine', 100);
    table.string('weight', 100);
    table.string('h', 100);
    table.string('remarks', 500);
    table.date('return_date');

    table.timestamps(true, true);

    table.index(['mother_id', 'created_at'], 'idx_visit_records_mother_created');
  });
};

exports.down = async function (knex) {
  await knex.schema.dropTableIfExists('visit_records');
  await knex.schema.alterTable('clinics', (table) => {
    table.dropColumn('has_visit_record');
  });
};

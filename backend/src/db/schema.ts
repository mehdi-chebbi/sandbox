import { pgTable, serial, varchar, integer, timestamp } from 'drizzle-orm/pg-core';
import { InferSelectModel, InferInsertModel } from 'drizzle-orm';
import { Pool } from 'pg';
import { config } from '../config';

// ── Users table ──────────────────────────────────────────────

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  email: varchar('email', { length: 255 }).notNull().unique(),
  passwordHash: varchar('password_hash', { length: 255 }).notNull(),
  role: varchar('role', { length: 50 }).default('user').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export type User = InferSelectModel<typeof users>;
export type NewUser = InferInsertModel<typeof users>;

// ── Instances table ──────────────────────────────────────────

export const instances = pgTable('instances', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').references(() => users.id).notNull(),
  containerId: varchar('container_id', { length: 255 }).unique(),
  port: integer('port'),
  status: varchar('status', { length: 50 }).default('running').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  destroyedAt: timestamp('destroyed_at', { withTimezone: true }),
});

export type Instance = InferSelectModel<typeof instances>;
export type NewInstance = InferInsertModel<typeof instances>;

// ── Raw SQL migrations ───────────────────────────────────────

const CREATE_USERS_TABLE = `
  CREATE TABLE IF NOT EXISTS users (
    id SERIAL PRIMARY KEY,
    email VARCHAR(255) NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    role VARCHAR(50) NOT NULL DEFAULT 'user',
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
  );
`;

const CREATE_INSTANCES_TABLE = `
  CREATE TABLE IF NOT EXISTS instances (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id),
    container_id VARCHAR(255) UNIQUE,
    port INTEGER,
    status VARCHAR(50) NOT NULL DEFAULT 'running',
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    destroyed_at TIMESTAMP WITH TIME ZONE
  );
`;

export async function runMigrations(pool: Pool): Promise<void> {
  await pool.query(CREATE_USERS_TABLE);
  await pool.query(CREATE_INSTANCES_TABLE);
  console.log('✅ Migrations complete');
}

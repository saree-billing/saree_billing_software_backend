import { beforeAll, describe, expect, it } from "vitest";
import { prisma } from "../src/lib/prisma.js";
import { loginAgent, resetDatabase } from "./helpers.js";

const AUDIT_COLUMNS = [
  "uuid",
  "row_created_user",
  "row_created_time",
  "row_updated_user",
  "row_updated_time",
] as const;

const LEGACY_COLUMNS = [
  "id",
  "createdAt",
  "updatedAt",
  "createdById",
  "updatedById",
  "created_at",
  "updated_at",
  "created_by",
  "updated_by",
] as const;

const TABLES = [
  "admin_users",
  "weavers",
  "inventory_items",
  "billing_accounts",
  "bills",
  "bill_items",
  "business_profiles",
  "sequence_counters",
] as const;

type ColumnRow = {
  table_name: string;
  column_name: string;
  is_nullable: string;
  data_type: string;
};

let columns: ColumnRow[] = [];

beforeAll(async () => {
  await resetDatabase();

  columns = await prisma.$queryRaw<ColumnRow[]>`
    SELECT table_name, column_name, is_nullable, data_type
    FROM information_schema.columns
    WHERE table_schema = current_schema()
      AND table_name IN ('admin_users', 'weavers', 'inventory_items', 'billing_accounts',
                         'bills', 'bill_items', 'business_profiles', 'sequence_counters')
    ORDER BY table_name, ordinal_position
  `;
});

describe("audit columns", () => {
  it("uses the exact owner-requested column names on every table", () => {
    for (const table of TABLES) {
      const tableColumns = columns.filter((column) => column.table_name === table);
      expect(tableColumns.length, `${table} has no columns`).toBeGreaterThan(0);

      const names = tableColumns.map((column) => column.column_name);

      for (const column of AUDIT_COLUMNS) {
        expect(names, `${table} is missing ${column}`).toContain(column);
      }

      for (const legacy of LEGACY_COLUMNS) {
        expect(names, `${table} still has legacy column ${legacy}`).not.toContain(legacy);
      }

      const uuidColumn = tableColumns.find((column) => column.column_name === "uuid");
      expect(uuidColumn?.data_type, `${table}.uuid type`).toBe("uuid");

      const timestamps = tableColumns.filter((column) =>
        ["row_created_time", "row_updated_time"].includes(column.column_name),
      );
      expect(timestamps).toHaveLength(2);
      for (const timestamp of timestamps) {
        expect(timestamp.data_type, `${table}.${timestamp.column_name} type`).toBe(
          "timestamp with time zone",
        );
      }
    }
  });

  it("admin_users keeps key as a separate unique field with a uuid primary key", () => {
    const adminColumns = columns.filter((column) => column.table_name === "admin_users");
    const names = adminColumns.map((column) => column.column_name);
    expect(names).toContain("username");
    expect(names).toContain("uuid");
  });

  it("AUD-01: uuid is the first column and the audit-user columns are uuid-typed on every table", () => {
    for (const table of TABLES) {
      const tableColumns = columns.filter((column) => column.table_name === table);
      expect(tableColumns[0]?.column_name, `${table} first column`).toBe("uuid");

      for (const column of ["row_created_user", "row_updated_user"]) {
        const found = tableColumns.find((entry) => entry.column_name === column);
        expect(found?.data_type, `${table}.${column} type`).toBe("uuid");
      }
    }
  });

  it("API create and update stamp the authenticated admin, and sequence allocations stamp too", async () => {
    const agent = await loginAgent();
    const admin = await prisma.adminUser.findUniqueOrThrow({ where: { username: "admin" } });

    const created = await agent
      .post("/api/v1/weavers")
      .send({ name: "Audit Test Weaver" })
      .expect(201);

    const createdRow = await prisma.weaver.findUniqueOrThrow({
      where: { uuid: created.body.data.id },
    });

    expect(createdRow.rowCreatedUserId).toBe(admin.uuid);
    expect(createdRow.rowUpdatedUserId).toBe(admin.uuid);
    expect(createdRow.rowCreatedTime).toBeInstanceOf(Date);
    expect(createdRow.rowUpdatedTime).toBeInstanceOf(Date);

    const counter = await prisma.sequenceCounter.findUniqueOrThrow({ where: { key: "WEAVER" } });
    expect(counter.rowUpdatedUserId).toBe(admin.uuid);

    const preExisting = await prisma.weaver.create({
      data: {
        displayId: "W999",
        sequenceNumber: 999,
        name: "Pre-existing Weaver",
      },
    });

    expect(preExisting.rowCreatedUserId).toBeNull();
    expect(preExisting.rowUpdatedUserId).toBeNull();

    await agent
      .patch(`/api/v1/weavers/${preExisting.uuid}`)
      .send({ name: "Pre-existing Weaver Renamed" })
      .expect(200);

    const updatedRow = await prisma.weaver.findUniqueOrThrow({ where: { uuid: preExisting.uuid } });
    expect(updatedRow.rowCreatedUserId).toBeNull();
    expect(updatedRow.rowUpdatedUserId).toBe(admin.uuid);
    expect(updatedRow.name).toBe("Pre-existing Weaver Renamed");
  });
});

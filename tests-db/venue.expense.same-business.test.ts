/// <reference types="bun-types" />
import { beforeAll, expect, test } from 'bun:test';
import { runAsSystem } from '@/lib/ownership/scope';
import { dbDescribe, loadApp, type App } from './helpers/app';

// Acceptance finding F1 (13 Dec 2026): the database itself refuses an expense whose supplier or event is another business's, on
// insert and on update — whatever code path writes. Everything runs inside one transaction that is always rolled back, because
// expenses (by design) can never be deleted: the test leaves nothing behind.
dbDescribe('an expense’s supplier and event are its own business’s (real database)', () => {
  let app: App;
  beforeAll(async () => {
    app = await loadApp();
  });

  class Rollback extends Error {}
  async function inRolledBackTx(fn: (tx: App['prisma']) => Promise<void>) {
    await runAsSystem('test: expense same-business guard (rolled back)', () =>
      app.prisma.$transaction(async (tx) => {
        await fn(tx as unknown as App['prisma']);
        throw new Rollback();
      })
    ).catch((e) => {
      if (!(e instanceof Rollback)) throw e;
    });
  }
  const message = async (tx: App['prisma'], sql: string) => {
    await tx.$executeRawUnsafe('SAVEPOINT s');
    try {
      await tx.$executeRawUnsafe(sql);
      await tx.$executeRawUnsafe('RELEASE SAVEPOINT s');
      return null;
    } catch (e) {
      await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT s');
      return String((e as Error).message);
    }
  };

  test('another business’s supplier or event is refused; its own are accepted', async () => {
    await inRolledBackTx(async (tx) => {
      const a = (await tx.business.create({ data: { name: 'DBTEST Expense A', kind: 'VENDOR', commercialStatus: 'SAAS' } })).id;
      const b = (await tx.business.create({ data: { name: 'DBTEST Expense B', kind: 'VENDOR', commercialStatus: 'SAAS' } })).id;
      await tx.$executeRawUnsafe(`INSERT INTO suppliers (id, name, "updatedAt", "businessId") VALUES ('dbtest-sa', 'DBTEST A', now(), '${a}'), ('dbtest-sb', 'DBTEST B', now(), '${b}')`);
      const insert = (id: string, supplier: string | null) =>
        `INSERT INTO business_expenses (id, "businessId", date, amount, category, method, "updatedAt", "supplierId") VALUES ('${id}', '${a}', current_date, 100, 'OTHER', 'CASH', now(), ${supplier ? `'${supplier}'` : 'NULL'})`;

      expect(await message(tx, insert('dbtest-e1', 'dbtest-sb'))).toContain('The supplier belongs to another business');
      expect(await message(tx, insert('dbtest-e2', 'dbtest-sa'))).toBeNull();
      expect(await message(tx, `UPDATE business_expenses SET "supplierId" = 'dbtest-sb' WHERE id = 'dbtest-e2'`)).toContain('The supplier belongs to another business');

      const other = await tx.wedding.findFirst({ where: { NOT: { businessId: a } }, select: { id: true } });
      if (other) {
        expect(await message(tx, `UPDATE business_expenses SET "weddingId" = '${other.id}' WHERE id = 'dbtest-e2'`)).toContain('The booking belongs to another business');
      }
    });
  });
});

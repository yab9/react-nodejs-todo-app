import mysql from "mysql2/promise";
import { Pool, type PoolClient } from "pg";
import dotenv from "dotenv";

import type { RowDataPacket } from "mysql2/promise";

dotenv.config();

interface SourceUser extends RowDataPacket {
  id: number;
  email: string;
  password: string;
}

interface SourceTodo extends RowDataPacket {
  id: number;
  title: string;
  completed: number | boolean;
  created_at: string;
  user_id: number;
  updated_at: string;
}

async function migrate() {
  const databaseUrl = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  const databaseName = process.env.DB_NAME;

  if (!databaseUrl) {
    throw new Error("Neon接続用のDATABASE_URLまたはPOSTGRES_URLが設定されていません。");
  }

  if (!databaseName) {
    throw new Error("移行元MySQLのDB_NAMEが設定されていません。");
  }

  const source = await mysql.createConnection({
    host: process.env.DB_HOST || "localhost",
    port: Number(process.env.DB_PORT) || 3306,
    user: process.env.DB_USER || "root",
    password: process.env.DB_PASSWORD || "",
    database: databaseName,
  });
  const targetPool = new Pool({ connectionString: databaseUrl, max: 1 });
  let targetClient: PoolClient | undefined;
  let targetTransactionOpen = false;

  try {
    targetClient = await targetPool.connect();
    await targetClient.query("BEGIN");
    targetTransactionOpen = true;

    const targetCounts = await targetClient.query(
      "SELECT (SELECT COUNT(*) FROM users) AS users_count, (SELECT COUNT(*) FROM todos) AS todos_count"
    );
    const counts = targetCounts.rows[0];

    if (!counts || Number(counts.users_count) !== 0 || Number(counts.todos_count) !== 0) {
      throw new Error("Neon側のusers/todosテーブルが空ではありません。移行を中止しました。");
    }

    await source.beginTransaction();
    const [users] = await source.query<SourceUser[]>(
      "SELECT id, email, password FROM users ORDER BY id"
    );
    const [todos] = await source.query<SourceTodo[]>(
      "SELECT id, title, completed, DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at, user_id, DATE_FORMAT(updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at FROM todos ORDER BY id"
    );
    await source.commit();

    for (const user of users) {
      await targetClient.query(
        "INSERT INTO users (id, email, password) VALUES ($1, $2, $3)",
        [user.id, user.email, user.password]
      );
    }

    for (const todo of todos) {
      await targetClient.query(
        "INSERT INTO todos (id, title, completed, created_at, user_id, updated_at) VALUES ($1, $2, $3, $4, $5, $6)",
        [todo.id, todo.title, Boolean(todo.completed), todo.created_at, todo.user_id, todo.updated_at]
      );
    }

    await targetClient.query(
      "SELECT setval(pg_get_serial_sequence('users', 'id'), COALESCE(MAX(id), 1), COUNT(*) > 0) FROM users"
    );
    await targetClient.query(
      "SELECT setval(pg_get_serial_sequence('todos', 'id'), COALESCE(MAX(id), 1), COUNT(*) > 0) FROM todos"
    );

    await targetClient.query("COMMIT");
    targetTransactionOpen = false;
    console.log(`Neonへの移行が完了しました（users: ${users.length}, todos: ${todos.length}）。`);
  } catch (error) {
    if (targetClient && targetTransactionOpen) {
      await targetClient.query("ROLLBACK");
      targetTransactionOpen = false;
    }
    throw error;
  } finally {
    targetClient?.release();
    await Promise.all([source.end(), targetPool.end()]);
  }
}

migrate().catch((error: unknown) => {
  console.error("Neonへのデータ移行に失敗しました。", error);
  process.exitCode = 1;
});

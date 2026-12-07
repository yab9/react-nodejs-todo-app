import { Pool } from "pg";
import dotenv from "dotenv";

// .envファイルを読み込む
dotenv.config();

const connectionString = process.env.DATABASE_URL || process.env.POSTGRES_URL;

if (!connectionString) {
  throw new Error("環境変数DATABASE_URLまたはPOSTGRES_URLが設定されていません。");
}

const pool = new Pool({ connectionString, max: 1 });

// DB接続プールを破棄する関数
export async function closePool() {
  try {
    await pool.end();
    console.log("データベース接続プールを破棄しました。");
  } catch (err) {
    console.error("データベース接続プールの破棄中にエラーが発生しました：", err);
  }
}

// SQL文を実行する関数（SELECT）
export async function query<T = unknown>(sql: string, params: any[] = []) {
  try {
    const result = await pool.query(sql, params);
    return result.rows as T[];
  } catch (err) {
    console.error("SQLの実行中にエラーが発生しました：", err);
    throw err;
  }
}

// SQL文を実行する関数（INSERT、UPDATE、DELETE）
export async function exec(sql: string, params: any[] = []) {
  try {
    const result = await pool.query(sql, params);
    return result.rowCount ?? 0;
  } catch (err) {
    console.error("SQLの実行中にエラーが発生しました：", err);
    throw err;
  }
}
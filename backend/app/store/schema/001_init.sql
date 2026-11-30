-- mirora 数据库初始化
-- 对应 docs/02-数据模型.md
--
-- 约定：
--   1. 所有时间字段用 ISO8601 字符串（2026-11-26T16:03:32+08:00），不用时间戳
--   2. 全部 CREATE ... IF NOT EXISTS，保证可重复执行（迁移幂等）
--   3. 外键顺序：profiles → documents → chunks/qa_items → sessions → turns → turn_scores/reports
--
-- 执行方式由 db.py 控制：整个文件在一个事务里跑，成功后 PRAGMA user_version = 1

PRAGMA foreign_keys = ON;

-- ============================================================
-- 档案：一次求职准备的上下文
-- ============================================================
CREATE TABLE IF NOT EXISTS profiles (
  id            TEXT PRIMARY KEY,              -- uuid
  name          TEXT NOT NULL,
  target_role   TEXT,                          -- 岗位名，从 JD 解析或手填
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL
);

-- ============================================================
-- 文档：用户上传的文件
-- ============================================================
CREATE TABLE IF NOT EXISTS documents (
  id            TEXT PRIMARY KEY,
  profile_id    TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  kind          TEXT NOT NULL CHECK (kind IN ('jd','resume','qa')),
  filename      TEXT NOT NULL,
  mime          TEXT,
  bytes         INTEGER NOT NULL,
  char_count    INTEGER NOT NULL DEFAULT 0,
  chunk_count   INTEGER NOT NULL DEFAULT 0,
  status        TEXT NOT NULL DEFAULT 'pending'
                CHECK (status IN ('pending','parsing','chunking','indexing','ready','failed')),
  error         TEXT,
  created_at    TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_documents_profile ON documents(profile_id, kind);

-- ============================================================
-- 切片：检索的最小单位
-- ============================================================
CREATE TABLE IF NOT EXISTS chunks (
  id            TEXT PRIMARY KEY,
  document_id   TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  profile_id    TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  kind          TEXT NOT NULL,                 -- 冗余存一份，检索时免 join
  ordinal       INTEGER NOT NULL,              -- 在原文里的顺序，用于拼邻居
  text          TEXT NOT NULL,
  char_count    INTEGER NOT NULL,
  term_freqs    TEXT NOT NULL DEFAULT '{}'     -- BM25 预统计：{"词": 频次} 的 JSON
);
CREATE INDEX IF NOT EXISTS idx_chunks_profile ON chunks(profile_id, kind);

-- ============================================================
-- 题库：从 qa 类型文档解析出的题目-答案对
-- ============================================================
CREATE TABLE IF NOT EXISTS qa_items (
  id            TEXT PRIMARY KEY,
  profile_id    TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  document_id   TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  question      TEXT NOT NULL,
  answer        TEXT NOT NULL,
  tags          TEXT NOT NULL DEFAULT '[]',    -- JSON 数组：["mysql","索引"]
  created_at    TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_qa_profile ON qa_items(profile_id);

-- ============================================================
-- 会话：一场面试
-- ============================================================
CREATE TABLE IF NOT EXISTS sessions (
  id             TEXT PRIMARY KEY,
  profile_id     TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  preset         TEXT NOT NULL DEFAULT 'quick' CHECK (preset IN ('quick','standard')),
  followup_level TEXT NOT NULL DEFAULT 'standard'
                 CHECK (followup_level IN ('gentle','standard','pressure')),
  state          TEXT NOT NULL DEFAULT 'created',
  phase          TEXT NOT NULL DEFAULT 'intro',
  started_at     TEXT,
  ended_at       TEXT,
  total_score    REAL,
  model_chat     TEXT,
  model_score    TEXT,
  planned_turns  INTEGER NOT NULL DEFAULT 8,
  created_at     TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_profile ON sessions(profile_id, created_at);

-- ============================================================
-- 轮次：一问一答
-- ============================================================
CREATE TABLE IF NOT EXISTS turns (
  id               TEXT PRIMARY KEY,
  session_id       TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  idx              INTEGER NOT NULL,           -- 第几轮，从 1 开始
  phase            TEXT NOT NULL,
  question         TEXT NOT NULL,
  question_sources TEXT NOT NULL DEFAULT '[]', -- 出题用到的 chunk id 列表（JSON）
  qa_item_id       TEXT,                       -- 命中题库则为 qa_items.id
  answer           TEXT,
  answer_source    TEXT DEFAULT 'voice' CHECK (answer_source IN ('voice','text')),
  followup_depth   INTEGER NOT NULL DEFAULT 0,
  asr_confidence   REAL,
  skipped          INTEGER NOT NULL DEFAULT 0,
  started_at       TEXT,
  answered_at      TEXT,
  UNIQUE(session_id, idx)
);

-- ============================================================
-- 评分：每题四维
-- ============================================================
CREATE TABLE IF NOT EXISTS turn_scores (
  id            TEXT PRIMARY KEY,
  turn_id       TEXT NOT NULL REFERENCES turns(id) ON DELETE CASCADE,
  dimension     TEXT NOT NULL CHECK (dimension IN
                ('accuracy','structure','jd_fit','conciseness')),
  score         REAL NOT NULL,                 -- 0-5
  comment       TEXT NOT NULL,
  evidence      TEXT NOT NULL DEFAULT '[]',    -- JSON: [{quote, source, sourceRef}]
  model         TEXT,
  scored_at     TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_scores_turn ON turn_scores(turn_id);

-- ============================================================
-- 报告：一场面试一份
-- ============================================================
CREATE TABLE IF NOT EXISTS reports (
  id            TEXT PRIMARY KEY,
  session_id    TEXT NOT NULL UNIQUE REFERENCES sessions(id) ON DELETE CASCADE,
  overall       REAL NOT NULL,
  dims          TEXT NOT NULL,                 -- JSON: {accuracy:3.8, structure:4.1, ...}
  coverage      REAL NOT NULL,                 -- 题库命中率 0-1
  md            TEXT NOT NULL,                 -- 渲染好的 Markdown
  payload       TEXT NOT NULL,                 -- 结构化数据，界面渲染用
  created_at    TEXT NOT NULL
);

-- ============================================================
-- 键值设置
-- ============================================================
CREATE TABLE IF NOT EXISTS settings_kv (
  key           TEXT PRIMARY KEY,
  value         TEXT NOT NULL                  -- JSON
);

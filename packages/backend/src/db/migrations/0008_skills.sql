-- 0008: the skill library. Kepler keeps a copy of every skill (a folder with a SKILL.md) installed
-- in the user's coding agents, where each is installed, and every text it has had.
-- Kepler only reads agent folders; nothing here is ever written back to them.
-- Enums (category_source, scope, missing_state) are validated in code, not with CHECK constraints.
-- Times are ISO-8601 UTC text. Every statement is re-runnable (if not exists), as 0007's are.

-- One skill per (namespace, name): the namespace is the plugin id for a plugin's skills, '' otherwise.
-- body is the whole SKILL.md (front matter included), so content_hash is the hash of body;
-- body_hash is the hash of the text after the front matter (renames are matched on it).
-- removed_at is set while no install of it is live ("No longer installed"); the skill itself is kept.
create table if not exists skill (
  id                   text primary key,
  namespace            text not null default '',
  name                 text not null,
  description          text not null default '',
  body                 text not null,
  content_hash         text not null,
  body_hash            text not null,
  category             text,
  category_source      text,             -- model | haiku | user | null (unsorted)
  category_confidence  real,
  reviewed_hash        text,             -- the content_hash the Haiku review read
  summary              text,
  first_seen_at        text not null,
  updated_at           text not null,
  removed_at           text,
  archived             integer not null default 0 check (archived in (0, 1)),
  unique (namespace, name)
);

-- Every text a skill has had, append-only like doc_version. A version is added only for a
-- content_hash the skill has never had, so two agents with different texts never flap.
-- name is the skill's name when the version was added, so a rename keeps the old name in history.
create table if not exists skill_version (
  skill_id      text not null references skill (id) on delete cascade,
  version       integer not null,
  name          text not null,
  body          text not null,
  content_hash  text not null,
  seen_at       text not null,
  primary key (skill_id, version)
);

create index if not exists skill_version_hash on skill_version (skill_id, content_hash);

-- Where a skill is installed: one row per SKILL.md found, keyed on (source, path as found).
-- real_path is where a link points. size and mtime (ms) are the stat cache: a file whose size and
-- modified time match is not read again. missing_state: null (seen) | candidate (not seen once) |
-- missing (still not seen in a later scan at least 10 s after).
create table if not exists skill_install (
  id             integer primary key,
  skill_id       text not null references skill (id) on delete cascade,
  source         text not null,
  agent          text not null,
  scope          text not null,           -- user | project | plugin
  plugin_id      text,
  project_id     text,
  path           text not null,
  real_path      text not null,
  size           integer not null,
  mtime          real not null,
  content_hash   text not null,
  last_seen_at   text not null,
  missing_state  text,
  missing_since  text,
  unique (source, path)
);

create index if not exists skill_install_skill on skill_install (skill_id);

-- Full-text search, as memory_fts in 0002. Only a change to the indexed columns reindexes.
create virtual table if not exists skill_fts using fts5 (
  name, description, body,
  content = 'skill', content_rowid = 'rowid',
  tokenize = 'unicode61 remove_diacritics 2'
);

create trigger if not exists skill_fts_insert after insert on skill begin
  insert into skill_fts (rowid, name, description, body) values (new.rowid, new.name, new.description, new.body);
end;

create trigger if not exists skill_fts_delete after delete on skill begin
  insert into skill_fts (skill_fts, rowid, name, description, body)
    values ('delete', old.rowid, old.name, old.description, old.body);
end;

create trigger if not exists skill_fts_update after update of name, description, body on skill begin
  insert into skill_fts (skill_fts, rowid, name, description, body)
    values ('delete', old.rowid, old.name, old.description, old.body);
  insert into skill_fts (rowid, name, description, body) values (new.rowid, new.name, new.description, new.body);
end;

-- Vectors, as memory_vec in 0003: keyed by skill.rowid (NEVER VACUUM), dropped with their row.
create virtual table if not exists skill_vec using vec0 (embedding float[384] distance_metric=cosine);

create trigger if not exists skill_vec_delete after delete on skill begin
  delete from skill_vec where rowid = old.rowid;
end;

-- Live updates. An install's change is reported under its skill's id, as project_path does.
create trigger if not exists skill_change_insert after insert on skill begin
  insert into change_log (tbl, row_id, op) values ('skill', new.id, 'insert');
end;

create trigger if not exists skill_change_update after update on skill begin
  insert into change_log (tbl, row_id, op) values ('skill', new.id, 'update');
end;

create trigger if not exists skill_change_delete after delete on skill begin
  insert into change_log (tbl, row_id, op) values ('skill', old.id, 'delete');
end;

create trigger if not exists skill_install_change_insert after insert on skill_install begin
  insert into change_log (tbl, row_id, op) values ('skill_install', new.skill_id, 'insert');
end;

create trigger if not exists skill_install_change_update after update on skill_install begin
  insert into change_log (tbl, row_id, op) values ('skill_install', new.skill_id, 'update');
end;

create trigger if not exists skill_install_change_delete after delete on skill_install begin
  insert into change_log (tbl, row_id, op) values ('skill_install', old.skill_id, 'delete');
end;
